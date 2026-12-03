/**
 * The v3 tree and its adaptation of the v2 contexts, shared by the native selector
 * (App.tsx) and the web entry (App.web.tsx).
 */
import React, { useMemo } from 'react';
import { Linking } from 'react-native';
import { Toasts } from '@backpackapp-io/react-native-toast';

import V3App from './src/v3/App';
import { isInstanceLinkUrl, parseInstanceLink, type InstanceLink } from './src/v3/connection/instanceLink';
import useStorage from './src/hooks/use-storage';
import { clearResponseCache } from './src/v3/data/responseCache';

import { AuthProvider, useAuth } from './src/contexts/AuthContext';
import { ConfigProvider, useConfig } from './src/contexts/ConfigContext';
import useFleetbaseV2 from './src/hooks/use-fleetbase';
import { LanguageProvider } from './src/contexts/LanguageContext';
import { LocationProvider, useLocation } from './src/contexts/LocationContext';
import { NotificationProvider, useNotification } from './src/contexts/NotificationContext';
import { navigatorConfig } from './src/utils/navigator-config';
import { openSettings, requestPermission } from './src/v3/permissions/permissions';
import { initCrashReporting, setCrashContext } from './src/v3/crash/sentry';
import { CrashBoundary } from './src/v3/crash/CrashBoundary';
import { RootCrashFallback } from './src/v3/crash/RootCrashFallback';
import { AppRestartRoot } from './src/v3/crash/AppRestart';

// Crash reporting starts as early as the v3 tree loads — and only when the build has a SENTRY_DSN.
initCrashReporting();

/**
 * OrderManagerProvider is intentionally absent from the v3 branch: it reads
 * `theme['$red-600']` (OrderManagerContext.tsx:69) from the Tailwind ramp, which
 * the Waypoint config does not carry, so mounting it under the v3 provider
 * throws. Phase 2 replaces it; the screens that need it are Phase 3 and 4b.
 */
function DriverBridge(): React.JSX.Element {
    const { driver, isOnline, toggleOnline, organizations, isAuthenticated, authToken, sessionEpoch, logout, createDriverSession } = useAuth();
    const { fleetbase } = useFleetbaseV2();
    const { resolveConnectionConfig, setInstanceLinkConfig, clearInstanceLinkConfig, instanceLinkConfig } = useConfig();
    const { addNotificationListener, removeNotificationListener, deviceToken } = useNotification();
    // v2 already runs background geolocation for the whole app; v3 reads its
    // last fix rather than starting a second consumer of the same hardware.
    const { location, isTracking, hasLocationPermission, permissionStatus, refreshPermissionStatus, startTracking } = useLocation();

    /*
     * Background tracking, for Settings' "tracking is off" banner: it only has
     * to run while the driver is on duty, and then it is off when the location
     * permission is missing or the tracker has not started. Turning it on asks
     * for the permission (or opens Settings once it can no longer be asked);
     * with the permission in place the provider starts tracking by itself.
     */
    const trackingEnabled = !isAuthenticated || !isOnline || (!!hasLocationPermission && !!isTracking);
    const enableTracking = React.useCallback(async () => {
        if (permissionStatus === 'blocked') {
            await openSettings().catch(() => {});
            return;
        }
        if (!hasLocationPermission) {
            const outcome = await requestPermission('location');
            await refreshPermissionStatus?.();
            if (outcome.state === 'blocked') await openSettings().catch(() => {});
            return;
        }
        startTracking?.();
    }, [permissionStatus, hasLocationPermission, refreshPermissionStatus, startTracking]);
    const tracking = useMemo(() => ({ enabled: trackingEnabled, onEnable: enableTracking }), [trackingEnabled, enableTracking]);

    // Crash reports carry the organisation's id (never a name); cleared on sign-out.
    const crashOrganizationId = isAuthenticated ? ((driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('company') as string | undefined) : undefined;
    React.useEffect(() => setCrashContext({ organizationId: crashOrganizationId ?? null }), [crashOrganizationId]);

    const organizationName = useMemo(() => {
        const current = Array.isArray(organizations) ? organizations[0] : undefined;
        return current?.name ?? driver?.getAttribute?.('company_name') ?? 'Navigator';
    }, [organizations, driver]);

    // Password sign-in. The SDK's driver store already implements it; v2's
    // AuthContext only wires the SMS path, so call it directly and hand the
    // result to createDriverSession, which persists the token the adapter reads.
    const handleSignIn = React.useCallback(
        async (identity, password) => {
            const result = await fleetbase.drivers.login(identity, password);
            await createDriverSession(result);
        },
        [fleetbase, createDriverSession]
    );

    /*
     * The same SocketCluster connection config v2's SocketClusterProvider
     * builds — env defaults, overridden by a linked self-hosted instance.
     * Without it v3 mounted its SocketProvider disabled and never heard a
     * single event. Memoised on the primitives so the socket is not torn
     * down and rebuilt on every render.
     */
    const socketHost = resolveConnectionConfig('SOCKETCLUSTER_HOST');
    const socketPort = resolveConnectionConfig('SOCKETCLUSTER_PORT');
    const socketPath = resolveConnectionConfig('SOCKETCLUSTER_PATH');
    const socketSecure = resolveConnectionConfig('SOCKETCLUSTER_SECURE');
    const socket = useMemo(
        () =>
            socketHost
                ? {
                      hostname: String(socketHost),
                      port: socketPort ? Number(socketPort) : undefined,
                      path: socketPath ? String(socketPath) : undefined,
                      secure: socketSecure === undefined ? undefined : Boolean(socketSecure),
                  }
                : undefined,
        [socketHost, socketPort, socketPath, socketSecure]
    );

    /*
     * v2's NotificationProvider owns the native listeners; v3 subscribes.
     * Its add/remove functions are recreated on every provider render but act
     * on one stable list, so they are read through a ref — a subscribe whose
     * identity changed per render would re-register v3's listener constantly.
     */
    const notificationApi = React.useRef({ add: addNotificationListener, remove: removeNotificationListener });
    notificationApi.current = { add: addNotificationListener, remove: removeNotificationListener };
    const subscribeToPush = React.useCallback(
        (listener: (notification: { payload?: Record<string, unknown> | null }, action: 'received' | 'opened') => void) => {
            notificationApi.current.add(listener);
            return () => notificationApi.current.remove(listener);
        },
        []
    );

    /*
     * Linking to another server. The Console hands over one link (as a QR code or
     * a URL) carrying the server's address, its access key and where its live
     * updates are served. Scanned and typed links arrive from v3's own screens;
     * an opened one arrives here, from the OS, and waits for the driver to
     * confirm it. Saving a link ends the current session: its token belongs to
     * the server being left.
     */
    const [openedLink, setOpenedLink] = React.useState<InstanceLink | null>(null);
    React.useEffect(() => {
        const take = (url?: string | null) => {
            if (!isInstanceLinkUrl(url)) return;
            const link = parseInstanceLink(url);
            if (link) setOpenedLink(link);
        };
        void Linking.getInitialURL().then(take).catch(() => {});
        const subscription = Linking.addEventListener('url', ({ url }) => take(url));
        return () => subscription.remove();
    }, []);

    const linkInstance = React.useCallback(
        (link: InstanceLink) => {
            setInstanceLinkConfig('FLEETBASE_HOST', link.host);
            setInstanceLinkConfig('FLEETBASE_KEY', link.key);
            setInstanceLinkConfig('SOCKETCLUSTER_HOST', link.socketHost);
            setInstanceLinkConfig('SOCKETCLUSTER_PORT', link.socketPort);
            setInstanceLinkConfig('SOCKETCLUSTER_SECURE', link.socketSecure === undefined ? undefined : String(link.socketSecure));
            setOpenedLink(null);
            // What was kept for the old server is no use on the new one. Signing out clears it too; this covers a driver who was not signed in.
            clearResponseCache();
            if (isAuthenticated) logout();
        },
        [setInstanceLinkConfig, isAuthenticated, logout]
    );
    const unlinkInstance = React.useCallback(() => {
        clearInstanceLinkConfig();
        setOpenedLink(null);
        clearResponseCache();
        if (isAuthenticated) logout();
    }, [clearInstanceLinkConfig, isAuthenticated, logout]);
    const linkedHost = (instanceLinkConfig?.FLEETBASE_HOST as string | undefined) || undefined;

    /*
     * First-run steps (organisation, location, notifications) are shown once per
     * person on this phone. Keyed on the user, not the driver: switching
     * organisation makes a new driver and must not start them over.
     */
    const personId = ((driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('user') as string | undefined) ?? driver?.id;
    const [onboarded, setOnboarded] = useStorage<Record<string, boolean>>('V3_ONBOARDED', {});
    const onboardingComplete = !personId || !!onboarded?.[personId];
    const completeOnboarding = React.useCallback(() => {
        if (personId) setOnboarded({ ...(onboarded ?? {}), [personId]: true });
    }, [personId, onboarded, setOnboarded]);

    // Organisation switches, read once: the config module is not reactive.
    const features = useMemo(() => ({ earnings: Boolean(navigatorConfig('features.earnings', false)) }), []);

    return (
        <V3App
            onSignIn={handleSignIn}
            features={features}
            // One Fleetbase instance for the app; the adapter takes credentials
            // without being rebuilt, so a login or org switch no longer
            // invalidates every consumer the way v2's did.
            host={resolveConnectionConfig('FLEETBASE_HOST')}
            socket={socket}
            // The socket authenticates as the driver with `userToken`; this
            // re-handshakes it on every sign-in, sign-out and org switch.
            socketSession={sessionEpoch}
            subscribeToPush={subscribeToPush}
            deviceToken={deviceToken as string | null | undefined}
            // What the app presents until a driver signs in: the instance's
            // platform token, which only opens the sign-in routes. A build tied
            // to one organisation may still use that organisation's API key.
            platformToken={resolveConnectionConfig('FLEETBASE_SIGN_IN_CREDENTIAL')}
            userToken={authToken ?? undefined}
            onUnauthorized={logout}
            // Whose session ended, for the signed-out screen: the number (or email) they sign in with.
            driverIdentity={((driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('phone') as string | undefined) || ((driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('email') as string | undefined)}
            onSignOut={logout}
            // Moving to another server takes that server's own link (address,
            // access key and live-update settings together), never a bare host.
            onLinkInstance={linkInstance}
            onUnlinkInstance={unlinkInstance}
            linkedHost={linkedHost}
            openedLink={openedLink}
            onOpenedLinkHandled={() => setOpenedLink(null)}
            onboardingComplete={onboardingComplete}
            onOnboardingComplete={completeOnboarding}
            // The code route returns the same driver payload as a password
            // sign-in, so the session is created in exactly the same way.
            onOtpVerified={createDriverSession}
            // Offer signing in with a code; v2 kept it behind a separate screen.
            authMethods={['phone']}
            organizationId={(driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('company') as string | undefined}
            onOrganizationSwitched={createDriverSession}
            organizationName={organizationName}
            subtitle={driver?.getAttribute?.('name')}
            isAuthenticated={!!isAuthenticated}
            driverId={driver?.id}
            // `Resource` defines a getter for `id` only — every other attribute
            // lives in `attributes` and needs getAttribute(). `driver.user` is
            // silently undefined, which read as "I am in no conversation".
            driverUserId={(driver as { getAttribute?: (k: string) => unknown })?.getAttribute?.('user') as string | undefined}
            location={location}
            tracking={tracking}
            isOnline={!!isOnline}
            onToggleOnline={(next) => toggleOnline(next)}
            // Breaks are offered when the organisation lets drivers take them (its Navigator settings).
            // The Inbox badge is v3's own now (chat-channels unread counts,
            // kept live by the chat channels' events) rather than v2's
            // ChatContext, which counted from a different source.
        >
            <Toasts extraInsets={{ bottom: 80 }} />
        </V3App>
    );
}

/*
 * Only the v2 providers v3 still reads from. ChatProvider (it fetched the chat
 * channels v3 fetches for itself), TempStoreProvider and v2's
 * SocketClusterProvider (v3 runs its own SocketProvider) are not mounted.
 * `askOnLaunch={false}`: the notification prompt belongs to v3's onboarding.
 */
function AppV3(): React.JSX.Element {
    // The outer catch: a crash in the v2 providers or above Tamagui gets a plain
    // React Native screen whose one button remounts the whole tree.
    return (
        <AppRestartRoot>
            <CrashBoundary name="root" fallback={RootCrashFallback}>
                <ConfigProvider>
                    <NotificationProvider askOnLaunch={false}>
                        <LanguageProvider>
                            <AuthProvider>
                                <LocationProvider>
                                    <DriverBridge />
                                </LocationProvider>
                            </AuthProvider>
                        </LanguageProvider>
                    </NotificationProvider>
                </ConfigProvider>
            </CrashBoundary>
        </AppRestartRoot>
    );
}

export default AppV3;
