/**
 * The v3 tab graph.
 *
 * Structure change from v2: Dash → **Today**, a new **Route** tab (manifests),
 * Chat → **Inbox** (which absorbs the notification list), and Reports folds into
 * **Account** as Fuel log and Issues & defects. Five tabs, same as v2, but the
 * one that was a debug readout is now the home surface and the one that held two
 * report lists is now a real destination.
 *
 * Uses the dynamic navigator API with a custom tab bar. The static API pushed v2
 * into calling hooks from `options` callbacks to get badge counts; a custom bar
 * lets those subscriptions live in a component instead.
 *
 * **Every screen component here is declared at module scope, and nothing is
 * passed to one as a prop.** `component={...}` is identity-compared: a component
 * created during render — `const Orders = () => <OrdersStack driverId={id} />`,
 * or `component={placeholder('Today', P3)}` — is a new type on every parent
 * render, so React unmounts and remounts the entire screen subtree each time.
 * That is invisible in a screenshot but fatal in the hand: scroll position
 * resets, a focused text field loses the keyboard, and a touch that began before
 * the remount never lands. It made the whole content area appear dead to touch
 * while the header and tab bar — which are not remounted — kept working.
 *
 * Screen-scoped values therefore travel by context (`DriverIdContext`), never by
 * closing over a prop.
 */
import { useEffect, useMemo } from 'react';
import { useFleetbase } from '../api';
import { unregisterThisDevice } from '../push/PushRegistration';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useChatChannels, useChatUnreadTotal, setChatUnreadTotal } from '../data';
import {
    useDriverChannel,
    useChatChannelSubscriptions,
    usePushSubscribe,
    parsePush,
    pushToEvent,
    destinationOf,
    applyRealtimeEvent,
} from '../realtime';
import { flushPendingNavigation, openConversation, openDocuments, openHome, openOrder, openOrdersList } from './navigationRef';
import { noteDispatchMessage } from '../realtime/driverSignals';
import { openMyShifts } from './shiftNav';
import { openRoute } from './routeNav';
import { DispatchMessageHost } from '../screens/DispatchMessageSheet';
import { noteIssueUpdate, useIssueNewReplies } from '../data/issueFollow';
import { IssueUpdateHost } from '../screens/IssueUpdateSheet';
import { TabBar, type TabBadges } from './TabBar';
import { tabIcons, type TabIconName } from '../ui/Icon';
import { withHeader } from './withHeader';
import { PhotoCameraRoute } from './routes/camera';
import { FailedDeliveryRoute } from './routes/failedDelivery';
import { FuelScan } from './routes/fuel';
import { NewOrderRoute } from './routes/newOrder';
import { PermissionsPrimer } from './routes/fixed';
import { ActivityRoute, NotificationsRoute } from './routes/notifications';
import { NotificationsWatcher } from '../screens/notifications/NotificationsWatcher';
import {
    DriverIdContext,
    DriverUserIdContext,
    FeaturesContext,
    OrganizationContext,
    SignOutContext,
    type Features,
} from './session';
import { screenSlot } from '../extensions/screens/screen-slot';
import { AppScreenRegistryProvider } from '../extensions/app-screen-registry';
import { customRoutesFor, orderTabs, routeComponent, type CustomTab, type StackRoute } from '../extensions/navigation';
import { customNavigation } from '../extensions/build-navigation';
import { CORE_TABS, type CoreTab } from '../extensions/tabs';
import { getBuildBranding } from '../branding/build-branding';
import { openCashReceipt } from './moneyNav';

// Session values and shared route hooks live in ./session; re-exported so
// existing imports of them from here keep working.
export { useDriverId, useDriverUserId, useSignOut, useFeatures, useOrganization, useHandoffDestination, type Features } from './session';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const screenOptions = { headerShown: false } as const;
const modalOptions = { presentation: 'modal' } as const;
/** The photo camera: no swipe back while photos are being taken (the close button keeps or drops them, as it says). */
const cameraOptions = { gestureEnabled: false } as const;

/*
 * Every overridable screen is a slot (src/v3/extensions): the navigator names a
 * stable screen id, and the registry renders the default, a client override or a
 * selected variant. Declared once at module scope so the component identity is
 * stable — an inline wrapper would remount on every render. Header-wrapped
 * screens wrap the *slot*, so an override keeps the title bar and back control.
 */
const TodayHome = screenSlot('today.home');
const RouteHome = screenSlot('route.home');
const OrdersHome = screenSlot('orders.list');
const InboxHome = screenSlot('inbox.list');
const AccountHome = screenSlot('account.home');

const NavigationHandoffH = withHeader('nav.navigationHandoff', screenSlot('navigation.handoff'));
// The Waypoint screen draws its own back button over its map (round 3, s205), so it takes no title bar.
const StopDetailH = screenSlot('route.stopDetail');
const StopExecutionH = withHeader('nav.stopExecution', screenSlot('route.stopExecution'));
// Optimise is one modal over its own map (round 3, s249–s252): no title bar, and it fades in over Jobs.
const OptimisePreviewH = screenSlot('route.optimise');
const optimiseOptions = { animation: 'fade', gestureEnabled: false } as const;
// The order draws its own back button over its map, so it takes no title bar.
const OrderDetailH = screenSlot('order.detail');
// The conversation draws its own header (who the chat is with), so it is not wrapped in a title bar.
const ConversationH = screenSlot('inbox.conversation');
// New chat is a sheet over the chat list (s271 in s274's sheet): it draws its own, no title bar.
const NewConversationH = screenSlot('inbox.newConversation');
// The fuel log and its form draw their own header (round 3, combined fuel): a round back button, the title, the vehicle.
const FuelLogH = screenSlot('fuel.log');
const FuelReportH = withHeader('nav.fuelReport', screenSlot('fuel.report'));
// The issue screens draw their own header (round 3, Issues A–C): a round way back, and the thread's ••• menu.
const IssuesH = screenSlot('issues.list');
const IssueDetailH = screenSlot('issues.detail');
const IssueCreateH = screenSlot('issues.create');
// The vehicle screens draw their own header (round 3, Vehicle A–D): the photo with its way back, or a back button and the vehicle.
const MyVehicleH = screenSlot('vehicle.mine');
const VehicleRepairsH = screenSlot('vehicle.repairs');
const VehiclePapersH = screenSlot('vehicle.papers');
const VehiclePapersShowH = screenSlot('vehicle.papersShow');
const VehicleHistoryH = screenSlot('vehicle.history');
const VehicleTrailerH = screenSlot('vehicle.trailers');
const TrailerDetailH = withHeader('nav.trailerDetail', screenSlot('vehicle.trailer'));
// The inspection screens draw their own header (round 3, s37–s41): a close or back button and the part or step they are on.
const InspectionH = screenSlot('inspection.start');
const InspectionChecklistH = screenSlot('inspection.checklist');
const InspectionReviewH = screenSlot('inspection.review');
const InspectionResultH = screenSlot('inspection.result');
const InspectionDetailH = withHeader('nav.inspectionDetail', screenSlot('inspection.detail'));
const DocumentsH = withHeader('nav.documents', screenSlot('account.documents'));
// The money screens draw their own header (round 3, MoneyA and MoneyB): a round way back and the title.
const EarningsH = screenSlot('account.earnings');
const CashHandInH = screenSlot('money.handIn');
const CashHandInsH = screenSlot('money.handIns');
const CashReceiptH = screenSlot('money.receipt');
const PayoutsH = screenSlot('money.payouts');
const JobPayH = screenSlot('money.jobPay');
// The cash calculator (s35) draws its own header: the way back, "Collect cash" and the order number.
const CashCollectH = screenSlot('money.collect');
const ProfileEditH = withHeader('nav.profileEdit', screenSlot('account.profile'));
// Not a slot: the permissions primer carries the store-mandated location disclosure.
const PermissionsPrimerH = withHeader('nav.permissions', PermissionsPrimer);
const OrgSwitcherH = withHeader('nav.orgSwitcher', screenSlot('account.orgSwitcher'));
const SettingsScreenH = withHeader('nav.settings', screenSlot('account.settings'));
const HelpH = withHeader('nav.help', screenSlot('account.help'));
/*
 * Proof fills the screen: the camera for scanning and for photos, the signing
 * pad for a signature. Each draws its own close button, so none takes a title
 * bar (as the order does not).
 */
const ProofCaptureH = screenSlot('order.proof');
const DestinationH = withHeader('nav.destination', screenSlot('order.destination'));
// The work order an order's step raises (s202–s204): each draws its own header; the failed-check sheet rises over the screen that opened it.
const WorkOrderStepH = screenSlot('order.workOrderStep');
const WorkOrderChoiceH = screenSlot('order.workOrderChoice');
const WorkOrderH = screenSlot('order.workOrder');
const sheetOverOptions = { presentation: 'transparentModal', animation: 'none', gestureEnabled: false } as const;
const ChangeVehicleH = screenSlot('vehicle.change');
// No title bar: the Offers screen is a map to its top edge, with the way back floating on it.
const OffersH = screenSlot('offers.list');
const SyncQueueH = withHeader('nav.syncQueue', screenSlot('account.syncQueue'));
const EditPayloadItemH = withHeader('nav.editItem', screenSlot('order.editPayloadItem'));
const FuelReportCreateH = screenSlot('fuel.create');
// Shifts and hours draw their own header (design AJ); On break fills the screen.
const MyShiftsH = screenSlot('shifts.mine');
const HoursH = screenSlot('shifts.hours');
const OnBreakH = screenSlot('shifts.break');

/** A build's custom routes, per stack (src/v3/extensions/navigation.tsx). */
const customRoutes = (stack: string): StackRoute[] => customRoutesFor(stack, customNavigation.routes);
const TODAY_ROUTES = customRoutes('Today');
const ROUTE_ROUTES = customRoutes('Route');
const ORDERS_ROUTES = customRoutes('Orders');
const INBOX_ROUTES = customRoutes('Inbox');
const ACCOUNT_ROUTES = customRoutes('Account');

function TodayStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="TodayHome" component={TodayHome} />
            {/* Take a break on Home opens the timer over it (shifts idea D). */}
            <Stack.Screen name="OnBreak" component={OnBreakH} options={cameraOptions} />
            {/* The bell's list, pushed over Home (notifications idea A). */}
            <Stack.Screen name="Notifications" component={NotificationsRoute} />
            {/* Registered here as well as under Orders — `navigate` resolves
                within the current stack, so a shared route needs both. */}
            <Stack.Screen name="NavigationHandoff" component={NavigationHandoffH} />
            {TODAY_ROUTES.map((route) => (
                <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
            ))}
        </Stack.Navigator>
    );
}

function RouteStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="RouteHome" component={RouteHome} />
            <Stack.Screen name="StopDetail" component={StopDetailH} />
            <Stack.Screen name="StopExecution" component={StopExecutionH} />
            <Stack.Screen name="OptimisePreview" component={OptimisePreviewH} options={optimiseOptions} />
            {/* Shared with Today and Orders — `navigate` resolves within the stack. */}
            <Stack.Screen name="NavigationHandoff" component={NavigationHandoffH} />
            {ROUTE_ROUTES.map((route) => (
                <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
            ))}
        </Stack.Navigator>
    );
}

function OrdersStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="OrdersHome" component={OrdersHome} />
            {/* The route lives inside Jobs now, so its screens are reachable from this stack too. */}
            <Stack.Screen name="StopDetail" component={StopDetailH} />
            <Stack.Screen name="StopExecution" component={StopExecutionH} />
            <Stack.Screen name="OptimisePreview" component={OptimisePreviewH} options={optimiseOptions} />
            <Stack.Screen name="OrderDetail" component={OrderDetailH} />
            <Stack.Screen name="Offers" component={OffersH} />
            <Stack.Screen name="CashCollect" component={CashCollectH} />
            <Stack.Screen name="EditPayloadItem" component={EditPayloadItemH} options={modalOptions} />
            <Stack.Screen name="NavigationHandoff" component={NavigationHandoffH} />
            <Stack.Screen name="ProofCapture" component={ProofCaptureH} />
            {/* The photo camera, full screen: an inspection's problem and photo fields open it (screens/camera/session). */}
            <Stack.Screen name="PhotoCamera" component={PhotoCameraRoute} options={cameraOptions} />
            {/* A step of an order can need an inspection: its checklist opens over the order, and returns to it. */}
            <Stack.Screen name="InspectionChecklist" component={InspectionChecklistH} />
            <Stack.Screen name="InspectionReview" component={InspectionReviewH} />
            <Stack.Screen name="InspectionResult" component={InspectionResultH} />
            <Stack.Screen name="Destination" component={DestinationH} />
            {/* Can't deliver: a sheet over the map, from an order or a route stop (failed delivery A + D). */}
            <Stack.Screen name="FailedDelivery" component={FailedDeliveryRoute} />
            <Stack.Screen name="WorkOrderStep" component={WorkOrderStepH} />
            <Stack.Screen name="WorkOrderChoice" component={WorkOrderChoiceH} options={sheetOverOptions} />
            <Stack.Screen name="WorkOrder" component={WorkOrderH} />
            {/* A new order the driver makes (s222): from Jobs' +, Route's add menu and Home's tile (routes/newOrder). */}
            <Stack.Screen name="NewOrder" component={NewOrderRoute} />
            {ORDERS_ROUTES.map((route) => (
                <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
            ))}
        </Stack.Navigator>
    );
}

function InboxStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="InboxHome" component={InboxHome} />
            <Stack.Screen name="Conversation" component={ConversationH} />
            <Stack.Screen name="NewConversation" component={NewConversationH} options={sheetOverOptions} />
            {INBOX_ROUTES.map((route) => (
                <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
            ))}
        </Stack.Navigator>
    );
}

function AccountStack() {
    return (
        <Stack.Navigator screenOptions={screenOptions}>
            <Stack.Screen name="AccountHome" component={AccountHome} />
            {/* Reports moved here from their own tab. */}
            <Stack.Screen name="FuelLog" component={FuelLogH} />
            <Stack.Screen name="FuelReport" component={FuelReportH} />
            {/* The receipt camera, full screen, then the form over it (its back button returns to the camera). */}
            <Stack.Screen name="FuelScan" component={FuelScan} options={cameraOptions} />
            <Stack.Screen name="FuelReportCreate" component={FuelReportCreateH} />
            <Stack.Screen name="Issues" component={IssuesH} />
            <Stack.Screen name="IssueDetail" component={IssueDetailH} />
            {/*
              * Pushed, not presented as a native modal. This screen's selects
              * open a bottom sheet through `MainPortal`, and that host lives
              * beside NavigationContainer — a native modal sits *above* it, so
              * the sheet would render behind the form and never be seen.
              */}
            <Stack.Screen name="IssueCreate" component={IssueCreateH} />
            <Stack.Screen name="MyVehicle" component={MyVehicleH} />
            <Stack.Screen name="TrailerDetail" component={TrailerDetailH} />
            <Stack.Screen name="ChangeVehicle" component={ChangeVehicleH} />
            <Stack.Screen name="VehicleRepairs" component={VehicleRepairsH} />
            <Stack.Screen name="VehiclePapers" component={VehiclePapersH} />
            {/* Show to an officer: full screen, and no swipe back mid-inspection by an officer (Close is the way out). */}
            <Stack.Screen name="VehiclePapersShow" component={VehiclePapersShowH} options={cameraOptions} />
            <Stack.Screen name="VehicleHistory" component={VehicleHistoryH} />
            <Stack.Screen name="VehicleTrailer" component={VehicleTrailerH} />
            <Stack.Screen name="Inspection" component={InspectionH} />
            <Stack.Screen name="InspectionChecklist" component={InspectionChecklistH} />
            <Stack.Screen name="InspectionReview" component={InspectionReviewH} />
            <Stack.Screen name="InspectionResult" component={InspectionResultH} />
            <Stack.Screen name="InspectionDetail" component={InspectionDetailH} />
            <Stack.Screen name="PhotoCamera" component={PhotoCameraRoute} options={cameraOptions} />
            <Stack.Screen name="Documents" component={DocumentsH} />
            <Stack.Screen name="Earnings" component={EarningsH} />
            <Stack.Screen name="CashHandIn" component={CashHandInH} />
            <Stack.Screen name="CashHandIns" component={CashHandInsH} />
            <Stack.Screen name="CashReceipt" component={CashReceiptH} />
            <Stack.Screen name="JobPay" component={JobPayH} />
            <Stack.Screen name="Payouts" component={PayoutsH} />
            <Stack.Screen name="ProfileEdit" component={ProfileEditH} />
            <Stack.Screen name="Permissions" component={PermissionsPrimerH} />
            <Stack.Screen name="OrgSwitcher" component={OrgSwitcherH} />
            <Stack.Screen name="Settings" component={SettingsScreenH} />
            <Stack.Screen name="Help" component={HelpH} />
            <Stack.Screen name="SyncQueue" component={SyncQueueH} />
            {/* Me › My shifts and My hours (shifts ideas B and C). */}
            <Stack.Screen name="MyShifts" component={MyShiftsH} />
            <Stack.Screen name="Hours" component={HoursH} />
            {/* Me › Activity: the same notifications filed by order and issue (notifications idea C). */}
            <Stack.Screen name="Activity" component={ActivityRoute} />
            {ACCOUNT_ROUTES.map((route) => (
                <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
            ))}
        </Stack.Navigator>
    );
}

/**
 * The stack behind a custom tab: its own route first, then the build's other
 * routes for that tab, and the hand-off every tab that starts a drive needs.
 * Built once per tab at module scope, so its identity is stable.
 */
function customTabStack(name: string, tab: CustomTab) {
    // The tab's own route always opens it, whatever that route's `tabs` say.
    const initial: StackRoute = { name: tab.initialRoute, component: routeComponent(tab.initialRoute, customNavigation.routes[tab.initialRoute]) };
    const others = customRoutes(name).filter((route) => route.name !== tab.initialRoute);
    function CustomTabStack() {
        return (
            <Stack.Navigator screenOptions={screenOptions} initialRouteName={tab.initialRoute}>
                {[initial, ...others].map((route) => (
                    <Stack.Screen key={route.name} name={route.name} component={route.component} options={route.options} />
                ))}
                <Stack.Screen name="NavigationHandoff" component={NavigationHandoffH} />
            </Stack.Navigator>
        );
    }
    CustomTabStack.displayName = `CustomTabStack(${name})`;
    return CustomTabStack;
}

/**
 * Label *keys*. The bar resolves them through `t()` at render, so the labels
 * follow a language change; `tabBarLabel` itself would be baked in English
 * at module load.
 */
const TAB_LABELS: Record<CoreTab, string> = {
    Today: 'nav.tabs.today',
    Route: 'nav.tabs.route',
    Orders: 'nav.tabs.orders',
    Inbox: 'nav.tabs.inbox',
    Account: 'nav.tabs.account',
};

const CORE_STACKS: Record<CoreTab, React.ComponentType<any>> = {
    Today: TodayStack,
    Route: RouteStack,
    Orders: OrdersStack,
    Inbox: InboxStack,
    Account: AccountStack,
};

type TabEntry = { name: string; component: React.ComponentType<any>; options: { tabBarLabel?: string; title?: string; tabBarIcon?: (p: { focused: boolean; color: string; size: number }) => React.ReactNode } };

/**
 * The tab bar this build shows, worked out once: branding's `navigation.tabs`
 * (order, and which core tabs appear), the build's custom tabs, and branding's
 * per-tab icon and label overrides. Options are static objects — no hooks,
 * nothing recomputed per navigation state change.
 */
function buildTabs(): { tabs: TabEntry[]; initialTab: string } {
    const navigation = getBuildBranding().branding.navigation;
    const custom = Object.entries(customNavigation.tabs);
    const available = new Set<string>([...CORE_TABS, ...custom.map(([name]) => name)]);
    const order = orderTabs(navigation.tabs, custom, available);
    if (order.length > 5 && typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn(`[navigation] ${order.length} tabs; the tab bar is designed for at most 5. Hide a core tab with branding navigation.tabs.`);
    }

    const tabs = order.map((name): TabEntry => {
        const customTab = customNavigation.tabs[name];
        if (customTab) {
            return { name, component: customTabStack(name, customTab), options: { tabBarLabel: customTab.labelKey, title: customTab.label ?? name, tabBarIcon: customTab.icon } };
        }
        const core = name as CoreTab;
        const override = navigation.tabOverrides[core];
        const Icon = override?.icon ? tabIcons[override.icon as TabIconName] : undefined;
        return {
            name,
            component: CORE_STACKS[core],
            options: {
                tabBarLabel: override?.labelKey ?? TAB_LABELS[core],
                ...(Icon ? { tabBarIcon: ({ color, size }: { color: string; size: number }) => <Icon size={size} color={color} /> } : {}),
            },
        };
    });

    const initial = custom.find(([name, tab]) => tab.initial && order.includes(name))?.[0];
    const initialTab = initial ?? (order.includes(navigation.defaultTab) ? navigation.defaultTab : order[0]);
    return { tabs, initialTab };
}

const { tabs: TABS, initialTab: INITIAL_TAB } = buildTabs();

/** Branding's feature switches; the host may turn one on too, never off. */
const BRAND_FEATURES = getBuildBranding().branding.features;

/**
 * Subscribes to the driver's own realtime channel for as long as they are
 * signed in. Renders nothing — it exists so the subscription's lifetime is the
 * session's, rather than any one screen's.
 */
function DriverChannel({ driverId }: { driverId?: string }) {
    useDriverChannel(driverId);
    return null;
}

/**
 * Push notifications for the session. A push in the foreground is treated as
 * the socket event it duplicates (refresh, or remove a reassigned order); a
 * tapped one also opens what it is about. Navigation goes through the root
 * ref, so this works from whichever tab the driver is on.
 */
function PushRouter() {
    const subscribe = usePushSubscribe();
    /*
     * A push tapped while the app was closed, or before the driver's tabs were
     * up (sign-in, onboarding), is held — by the host until this listener
     * subscribes, and by navigationRef until the tab it opens exists. The tabs
     * mount in this same commit, so the held navigation is run on the next tick.
     */
    useEffect(() => {
        const timer = setTimeout(flushPendingNavigation, 0);
        return () => clearTimeout(timer);
    }, []);
    useEffect(() => {
        if (!subscribe) return;
        return subscribe((notification, action) => {
            const push = parsePush(notification);
            const event = pushToEvent(push);
            // A button answered on the notification (live/pushActions) is that answer, not news: an accepted offer must not rise again.
            if (event && action !== 'action') applyRealtimeEvent(event);
            if (action !== 'opened') return;
            const destination = destinationOf(push);
            if (destination?.kind === 'order') openOrder(destination.orderId);
            else if (destination?.kind === 'orders') openOrdersList();
            else if (destination?.kind === 'conversation') openConversation(destination.channelId);
            // An issue update opens its sheet over whatever is on screen (Issues D).
            else if (destination?.kind === 'issue') noteIssueUpdate({ issueId: destination.issueId, title: destination.title, body: destination.body, opened: true });
            // Dispatch's message opens in a sheet over whatever is on screen (there is no notifications list yet).
            else if (destination?.kind === 'message') noteDispatchMessage({ title: destination.title, body: destination.body ?? '', sentBy: destination.sentBy, opened: true });
            else if (destination?.kind === 'documents') openDocuments();
            else if (destination?.kind === 'cashReceipt') openCashReceipt(destination.handoverId);
            else if (destination?.kind === 'home') openHome();
            else if (destination?.kind === 'shifts') openMyShifts(destination.shiftId);
            else if (destination?.kind === 'route') openRoute();
        });
    }, [subscribe]);
    return null;
}

/**
 * The driver's chat channels for the session: their unread total feeds the
 * Inbox badge (v3's own count, no longer v2's ChatContext), and each channel
 * is followed on the socket so a new message refreshes the list, the badge and
 * any open conversation without waiting for a pull-to-refresh.
 */
function ChatWatcher({ enabled }: { enabled: boolean }) {
    const { channels, unreadTotal } = useChatChannels(0, { enabled });
    useChatChannelSubscriptions(useMemo(() => (channels ?? []).map((c) => c.id), [channels]));
    useEffect(() => {
        setChatUnreadTotal(unreadTotal);
    }, [unreadTotal]);
    return null;
}

/** The tab bar with the live Inbox count merged in. */
function BadgedTabBar(props: React.ComponentProps<typeof TabBar>) {
    const unread = useChatUnreadTotal();
    // Me carries how many of the driver's issues have a new reply from dispatch (Issues B).
    const issueReplies = useIssueNewReplies();
    const badges = useMemo(() => ({ ...props.badges, Inbox: props.badges?.Inbox ?? (unread || undefined), Account: props.badges?.Account ?? (issueReplies || undefined) }), [props.badges, unread, issueReplies]);
    return <TabBar {...props} badges={badges} />;
}

export function DriverTabs({
    badges,
    driverId,
    driverUserId,
    onSignOut,
    organizationId,
    onOrganizationSwitched,
    features,
}: {
    badges?: TabBadges;
    driverId?: string;
    driverUserId?: string;
    onSignOut?: () => void;
    organizationId?: string;
    onOrganizationSwitched?: (driver: unknown) => void;
    features?: Features;
}) {
    // Signing out first tells the server this phone is no longer the driver's, while their token still works.
    const { adapter } = useFleetbase();
    const signOut = useMemo(
        () =>
            onSignOut
                ? // Returns when signed out, so the control that was pressed can show a spinner until then.
                  // The unregister is given three seconds at most: signing out must not wait on it.
                  (): Promise<void> =>
                      Promise.race([unregisterThisDevice(adapter), new Promise<void>((resolve) => setTimeout(resolve, 3000))])
                          .catch(() => undefined)
                          .then(() => onSignOut())
                : undefined,
        [adapter, onSignOut]
    );
    const featuresValue = useMemo<Features>(() => ({ ...features, earnings: Boolean(BRAND_FEATURES.earnings || features?.earnings) }), [features]);
    // `tabBar` is a render prop, not `component`, so re-creating it re-renders
    // the bar rather than remounting it — which is why the badges may close
    // over `badges` while the screens above may not.
    const organizationValue = useMemo(
        () => ({ id: organizationId, onSwitched: onOrganizationSwitched }),
        [organizationId, onOrganizationSwitched]
    );

    const renderTabBar = useMemo(
        () =>
            function renderTabBar(props: React.ComponentProps<typeof TabBar>) {
                return <BadgedTabBar {...props} badges={badges} />;
            },
        [badges]
    );

    return (
        <AppScreenRegistryProvider>
        <DriverIdContext.Provider value={driverId}>
          <FeaturesContext.Provider value={featuresValue}>
            {/*
              * One subscription for the whole session. Order events bump the
              * live-refresh signal, so whatever is on screen refetches; geofence
              * crossings and offers are held for the surfaces that show them.
              */}
            <DriverChannel driverId={driverId} />
            <PushRouter />
            <ChatWatcher enabled={!!driverUserId} />
            {/* The driver's notifications: the bell's count and Me › Activity, kept current from socket and push. */}
            <NotificationsWatcher driverId={driverId} />
            <DriverUserIdContext.Provider value={driverUserId}>
                <SignOutContext.Provider value={signOut}>
                    <OrganizationContext.Provider value={organizationValue}>
            <Tab.Navigator
                screenOptions={screenOptions}
                tabBar={renderTabBar}
                initialRouteName={INITIAL_TAB}
            >
                {TABS.map((tab) => (
                    <Tab.Screen key={tab.name} name={tab.name} component={tab.component} options={tab.options} />
                ))}
            </Tab.Navigator>
            {/* Updates on the driver's issues: a banner, then a sheet over whatever is in front (Issues D). After the tabs, so above them. */}
            <IssueUpdateHost driverId={driverId} />
            {/* A message from dispatch: a banner, then the whole message in a sheet. */}
            <DispatchMessageHost />
                    </OrganizationContext.Provider>
                </SignOutContext.Provider>
            </DriverUserIdContext.Provider>
          </FeaturesContext.Provider>
        </DriverIdContext.Provider>
        </AppScreenRegistryProvider>
    );
}

export default DriverTabs;
