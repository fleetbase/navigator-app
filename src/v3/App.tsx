/**
 * v3 presentation root.
 *
 * Takes plain data props and imports nothing from the v2 tree. That boundary is
 * deliberate: the v2 contexts are untyped and reach for tokens the Waypoint
 * config does not define, so the adaptation lives in App.tsx — outside this
 * tree, where it is obviously temporary — and Phase 2 deletes it rather than
 * untangling it from here.
 */
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PortalHost, PortalProvider } from '@gorhom/portal';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { NavigationContainer } from '@react-navigation/native';
import BootSplash from 'react-native-bootsplash';
import { View } from 'react-native';
import { LaunchCurtain, showsMoonlit } from './launch/LaunchCurtain';
import { getBuildBranding } from './branding';
import { TamaguiProvider, Theme } from 'tamagui';

import waypointConfig, { type SchemeName } from './theme';
import { schemePalettes } from './theme/palette';
import { useResolvedScheme } from './settings';
import { type AuthMethod } from './screens/SignInScreen';
import { PreAuthFlow } from './onboarding/PreAuthFlow';
import { OnboardingFlow } from './onboarding/OnboardingFlow';
import type { InstanceLink } from './connection/instanceLink';
import { DriverShell } from './navigation';
import { SyncProvider, LocationProvider, type TrackingStatus } from './shell';
import { BreakDuty } from './shell/BreakDuty';
import type { TabBadges } from './navigation/TabBar';
import type { Features } from './navigation/DriverTabs';
import { FleetbaseProvider, mutationQueue, useQueue, useReachable, type MutationQueue } from './api';
import { PushRegistration } from './push/PushRegistration';
import { SocketProvider, PushContext, type SocketConfig, type PushSubscribe } from './realtime';
import { navigationRef, flushPendingNavigation } from './navigation/navigationRef';
import { linking } from './navigation/linking';
import { hostedPreview } from './preview/hosted';
import { useActiveOrderCount } from './data';
import { preloadInitialScreens } from './extensions/app-screen-registry';
import { IncomingOfferHost } from './offers/IncomingOffer';
import { LiveHost } from './live/LiveHost';
import { CrashBoundary } from './crash/CrashBoundary';
import { CrashScreen } from './crash/CrashScreen';
import { UpdateHost } from './update/UpdateHost';
import { SessionHost } from './session/SessionHost';
import { asReason, recordSignOut, whereOf } from './session/signedOut';


/**
 * Feeds the shell's connectivity strip from the real queue rather than the
 * Phase 1 stub: the "N queued" count and the failed/retry state now reflect
 * work actually waiting to reach the server.
 */
function QueueBoundSync({ children, isConnected, queue }: { children: React.ReactNode; isConnected?: boolean; queue: MutationQueue }) {
    const { pendingCount, failedCount, isFlushing } = useQueue(queue);
    // Judged from what happened to our own requests. `isConnected` remains an
    // override for a host that genuinely knows better, but nothing was passing
    // it — so the app defaulted to `true` and believed it was online always,
    // which made every offline affordance in the app unreachable.
    const reachable = useReachable();
    return (
        <SyncProvider
            isOnline={isConnected ?? reachable}
            queuedCount={pendingCount + failedCount}
            syncState={failedCount > 0 ? 'failed' : isFlushing ? 'syncing' : 'idle'}
            onRetry={() => {
                queue.retryFailed();
                void queue.flush();
            }}
        >
            {children}
        </SyncProvider>
    );
}

/**
 * Derives tab badges from the order store so the count is live without the
 * navigator's `options` callbacks ever touching a hook.
 */
function DriverSurface(props: {
    organizationName: string;
    subtitle?: string;
    badges?: TabBadges;
    activeStopCount: number;
    driverId?: string;
    driverUserId?: string;
    onSignOut?: () => void;
    organizationId?: string;
    onOrganizationSwitched?: (driver: unknown) => void;
    features?: Features;
}) {
    const activeOrders = useActiveOrderCount();

    // Memoised because this object reaches `DriverTabs`, and an unstable
    // reference there re-renders the navigator on every parent render.
    const badges = React.useMemo(
        () => ({ Orders: activeOrders || undefined, ...props.badges }),
        [activeOrders, props.badges]
    );

    return (
        <DriverShell
            organizationName={props.organizationName}
            subtitle={props.subtitle}
            badges={badges}
            activeStopCount={props.activeStopCount || activeOrders}
            driverId={props.driverId}
            driverUserId={props.driverUserId}
            onSignOut={props.onSignOut}
            organizationId={props.organizationId}
            onOrganizationSwitched={props.onOrganizationSwitched}
            features={props.features}
        />
    );
}

export interface V3AppProps {
    scheme?: SchemeName;
    organizationName: string;
    subtitle?: string;
    /** Driver's online flag, from the driver resource. */
    isOnline?: boolean;
    onToggleOnline?: (online: boolean) => Promise<unknown>;
    /** Whether a break can be taken; left unset, the organisation's Navigator settings decide. */
    breakSupported?: boolean;
    /**
     * Optional override. Left unset, connectivity is judged from whether our
     * own requests are reaching the API, which is the question the driver
     * actually has — see `NavigatorAdapter.isReachable`.
     */
    isConnected?: boolean;
    /** API host. Required so the single Fleetbase instance can be built. */
    host?: string;
    /**
     * SocketCluster connection. Absent, the app runs without realtime — every
     * screen still works, it just learns about changes when it next asks.
     */
    socket?: SocketConfig;
    /**
     * Bumped by the host whenever a driver session starts or ends. The socket
     * authenticates as the driver (`userToken`) and is rebuilt when this, the
     * token, the driver or the organisation changes — the API can return the
     * same bearer across a sign-in, and the handshake must still be redone.
     */
    socketSession?: string | number;
    /**
     * Push notifications, from the host's notification provider. v3 decides
     * what a push means (refresh, remove a reassigned order, open the order or
     * conversation); the host owns the native registration.
     */
    subscribeToPush?: PushSubscribe;
    /** This phone's push token, from the host's native registration. */
    deviceToken?: string | null;
    platformToken?: string;
    /** Driver Sanctum token. Changing it re-authorises without rebuilding. */
    userToken?: string;
    /** The session ended on the server; `reason` is its code (`password_changed`, …) when it gave one. */
    onUnauthorized?: (reason?: string) => void;
    /** The phone number (or email) the driver signs in with, for the signed-out screen (s191). */
    driverIdentity?: string;
    /** Explicit sign-out from Account, distinct from a 401 forcing one. */
    onSignOut?: () => void;
    /** The organisation the driver is currently working in. */
    organizationId?: string;
    /**
     * Switching organisation returns a new driver with a new token, so the host
     * app re-creates the session; v3 does not own auth.
     */
    onOrganizationSwitched?: (driver: unknown) => void;
    /**
     * Organisation-level switches. Off by default: a surface that is not
     * wired up renders its "not enabled" state rather than a plausible zero.
     */
    features?: Features;
    queue?: MutationQueue;
    badges?: TabBadges;
    activeStopCount?: number;
    /**
     * Gates the driver shell. v2 gated its navigator with `if: useIsAuthenticated`;
     * without an equivalent the shell would render for a signed-out driver.
     * The auth *screens* are Phase 3 / design round 2 — this is just the gate.
     */
    isAuthenticated?: boolean;
    /** Signed-in driver's public id; scopes order queries. */
    driverId?: string;
    /**
     * The driver's *user* id. Chat identifies people by user, not by driver:
     * a channel's participants carry `user`, and sending a message needs the
     * participant record whose `user` is this one.
     */
    driverUserId?: string;
    /**
     * Last known position, from v2's tracking. Required to file an issue, so
     * the screens must be able to tell whether there is a fix.
     */
    location?: unknown;
    /** Whether background tracking is running while the driver is online, and how to turn it on (Settings' banner). */
    tracking?: TrackingStatus;
    /** Resolves on success, rejects with a message to show inline. */
    onSignIn?: (identity: string, password: string) => Promise<void>;
    /** Per-organisation auth alternates. */
    authMethods?: AuthMethod[];
    /** Which sign-in a driver sees first. Phone needs `authMethods` to offer it. */
    defaultAuthMethod?: 'phone' | 'password';
    /**
     * Accepts a verified self-hosted origin. Omit to hide the option entirely —
     * a managed deployment should not offer to point elsewhere.
     */
    onChangeHost?: (host: string) => void;
    /**
     * Saves a link to another server (scanned, opened or typed) and reconnects.
     * Omit to hide linking: a build tied to one deployment should not offer it.
     */
    onLinkInstance?: (link: InstanceLink) => void;
    /** Returns to the server the build shipped with. */
    onUnlinkInstance?: () => void;
    /** The linked server's origin, when the app is linked away from its own. */
    linkedHost?: string;
    /** A link that arrived from outside the app (the Console's URL). */
    openedLink?: InstanceLink | null;
    onOpenedLinkHandled?: () => void;
    /**
     * False until this driver has been through the first-run steps (organisation,
     * location, notifications). The host remembers it; v3 only asks.
     */
    onboardingComplete?: boolean;
    onOnboardingComplete?: () => void;
    /** Completes an OTP sign-in; the host app creates the session. */
    onOtpVerified?: (driver: unknown) => void;
    /** Rendered inside the providers — toasts, portals the host app owns. */
    children?: React.ReactNode;
}

/**
 * Reads the driver's theme preference so the whole tree re-themes live.
 * `scheme` remains overridable for tests and screenshots.
 */
function ThemedRoot({ scheme, children }: { scheme?: SchemeName; children: (s: SchemeName) => React.JSX.Element }) {
    const resolved = useResolvedScheme();

    // react-native-bootsplash needs an explicit hide(). v2 did it in BootScreen,
    // which the v3 tree does not mount — without this the app sits on the splash
    // forever.
    //
    // The first screens, component overrides and custom routes load before the
    // splash goes (they load through `import()`, see src/v3/extensions), so the
    // first frame a driver sees is never a blank loading frame. Capped, so a slow
    // device still leaves the splash.
    //
    // Navigator's own build plays its launch (the moonlit road, LaunchCurtain) over
    // the app while that happens: the phone's launch screen goes as soon as the
    // curtain is on screen, and the curtain goes when the screens are ready. A
    // client build with its own launch colour goes straight from the splash to the app.
    const ready = React.useMemo(() => Promise.race([preloadInitialScreens(), new Promise((resolve) => setTimeout(resolve, 1500))]), []);
    const [curtain, setCurtain] = React.useState(() => showsMoonlit(getBuildBranding().branding.boot));
    React.useEffect(() => {
        if (!curtain) void ready.then(() => BootSplash.hide({ fade: true }).catch(() => {}));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    // The root paints the theme's background, so nothing behind a screen (the area
    // under the keyboard's rounded corners, a sheet's gap) ever shows the native white.
    const active = scheme ?? resolved;
    return (
        <View style={{ flex: 1, backgroundColor: schemePalettes[active]?.background ?? schemePalettes.dark.background }}>
            {children(active)}
            {curtain ? <LaunchCurtain ready={ready} onShown={() => void BootSplash.hide({ fade: true }).catch(() => {})} onGone={() => setCurtain(false)} /> : null}
        </View>
    );
}

export function V3App({
    socket,
    socketSession,
    subscribeToPush,
    deviceToken,
    scheme,
    organizationName,
    subtitle,
    isOnline = false,
    onToggleOnline,
    breakSupported,
    isConnected,
    host = 'https://api.fleetbase.io',
    platformToken,
    userToken,
    onUnauthorized,
    onSignOut,
    organizationId,
    onOrganizationSwitched,
    features,
    queue = mutationQueue,
    badges,
    activeStopCount = 0,
    isAuthenticated = false,
    driverId,
    driverUserId,
    location,
    tracking,
    onSignIn,
    authMethods,
    defaultAuthMethod = 'phone',
    onLinkInstance,
    onUnlinkInstance,
    linkedHost,
    openedLink,
    onOpenedLinkHandled,
    onboardingComplete = true,
    onOnboardingComplete,
    onOtpVerified,
    driverIdentity,
    children,
}: V3AppProps): React.JSX.Element {
    /*
     * The server ended the session (s191): remember why and where the driver was
     * before the host signs out, so the next screen can say so and signing back
     * in returns there. The queue is left as it is — it is the driver's work.
     */
    const handleUnauthorized = React.useCallback(
        (reason?: string) => {
            if (isAuthenticated) {
                const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
                const orderId = (route?.params as { orderId?: unknown } | undefined)?.orderId;
                recordSignOut({
                    reason: asReason(reason),
                    at: new Date().toISOString(),
                    driverId,
                    identity: driverIdentity,
                    organizationName,
                    orderId: typeof orderId === 'string' ? orderId : undefined,
                    where: typeof orderId === 'string' ? whereOf(orderId) : undefined,
                });
            }
            onUnauthorized?.(reason);
        },
        [isAuthenticated, driverId, driverIdentity, organizationName, onUnauthorized]
    );
    // A link opened while a driver is signed in still has to be confirmed: it
    // replaces the session, so it takes over the screen until answered.
    const linkWaiting = !!openedLink && !!onLinkInstance;
    const finishOnboarding = React.useCallback(() => onOnboardingComplete?.(), [onOnboardingComplete]);
    return (
        <PortalProvider>
            <ThemedRoot scheme={scheme}>
                {(active) => (
            <TamaguiProvider config={waypointConfig} defaultTheme={active}>
                <Theme name={active}>
                    <GestureHandlerRootView style={{ flex: 1 }}>
                        <SafeAreaProvider>
                            {/* A crash anywhere below shows CrashScreen in the app's own look; "Try again" remounts from here (back to the first screen). */}
                            <CrashBoundary name="screen" fallback={CrashScreen}>
                            <BottomSheetModalProvider>
                                <FleetbaseProvider
                                    host={host}
                                    platformToken={platformToken}
                                    userToken={userToken}
                                    driverId={driverId}
                                    organizationId={organizationId}
                                    onUnauthorized={handleUnauthorized}
                                    queue={queue}
                                    isConnected={isConnected}
                                >
                                    <SocketProvider
                                        config={socket}
                                        enabled={!!socket?.hostname}
                                        // Signed out, there is no token and the socket connects anonymously.
                                        auth={{
                                            host,
                                            authToken: userToken,
                                            session: `${socketSession ?? ''}|${driverId ?? ''}|${organizationId ?? ''}`,
                                        }}
                                    >
                                    <PushContext.Provider value={subscribeToPush}>
                                    <QueueBoundSync isConnected={isConnected} queue={queue}>
                                        <PushRegistration driverId={isAuthenticated ? driverId : undefined} deviceToken={deviceToken} />
                                        <BreakDuty isOnline={isOnline} onToggleOnline={onToggleOnline} breakSupported={breakSupported}>
                                            <LocationProvider location={location} tracking={tracking}>
                                            <NavigationContainer ref={navigationRef} onReady={flushPendingNavigation} documentTitle={{ enabled: false }} linking={hostedPreview ? undefined : linking}>
                                                {isAuthenticated && !linkWaiting ? (
                                                    onboardingComplete ? (
                                                        <DriverSurface
                                                            organizationName={organizationName}
                                                            subtitle={subtitle}
                                                            badges={badges}
                                                            activeStopCount={activeStopCount}
                                                            driverId={driverId}
                                                            driverUserId={driverUserId}
                                                            onSignOut={onSignOut}
                                                            organizationId={organizationId}
                                                            onOrganizationSwitched={onOrganizationSwitched}
                                                            features={features}
                                                        />
                                                    ) : (
                                                        <OnboardingFlow
                                                            driverId={driverId}
                                                            organizationId={organizationId}
                                                            onOrganizationSwitched={onOrganizationSwitched}
                                                            onDone={finishOnboarding}
                                                        />
                                                    )
                                                ) : (
                                                    <PreAuthFlow
                                                        organizationName={organizationName}
                                                        host={host}
                                                        linkedHost={linkedHost}
                                                        authMethods={authMethods}
                                                        defaultAuthMethod={defaultAuthMethod}
                                                        onSignIn={onSignIn}
                                                        onOtpVerified={onOtpVerified}
                                                        onLinkInstance={onLinkInstance}
                                                        onUnlinkInstance={onUnlinkInstance}
                                                        openedLink={openedLink}
                                                        onOpenedLinkHandled={onOpenedLinkHandled}
                                                    />
                                                )}
                                            </NavigationContainer>
                                            {children}
                                            <PortalHost name="MainPortal" />
                                            <PortalHost name="BottomSheetPanelPortal" />
                                            {/* A job offered to this driver rises over whatever screen is in front. Last, so it is above the tabs, the toasts and the portals. */}
                                            {isAuthenticated && !linkWaiting && onboardingComplete ? <IncomingOfferHost driverId={driverId} organizationName={organizationName} /> : null}
                                            {/* The Live Activity and the answers given from notifications (design AN). */}
                                            {isAuthenticated && !linkWaiting && onboardingComplete ? <LiveHost driverId={driverId} host={host} organizationName={organizationName} /> : null}
                                            {/* Links into the app and signing back in (design AM). */}
                                            <SessionHost isAuthenticated={isAuthenticated && !linkWaiting && onboardingComplete} driverId={driverId} />
                                            {/* Update required (design AK): over everything once it is needed. */}
                                            <UpdateHost host={host} organizationId={isAuthenticated ? organizationId : undefined} organizationName={organizationName} onSignOut={isAuthenticated ? onSignOut : undefined} />
                                            </LocationProvider>
                                        </BreakDuty>
                                    </QueueBoundSync>
                                    </PushContext.Provider>
                                    </SocketProvider>
                                </FleetbaseProvider>
                            </BottomSheetModalProvider>
                            </CrashBoundary>
                        </SafeAreaProvider>
                    </GestureHandlerRootView>
                </Theme>
            </TamaguiProvider>
                )}
            </ThemedRoot>
        </PortalProvider>
    );
}

export default V3App;
