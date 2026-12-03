/**
 * Home tab (route `Today`), and the navigation hand-off shared by every tab
 * that starts a drive: as a sheet over the screen (`useNavigationHandoffSheet`
 * in navigate/, used by Home and the order), and as the `NavigationHandoff` route for the
 * callers that still push a screen.
 */
import NavigationHandoffScreen from '../../screens/NavigationHandoffScreen';
import TodayScreen from '../../screens/TodayScreen';
import type { Destination } from '../../navigate/handoff';
import { useNavigationHandoffSheet } from '../../navigate/useNavigationHandoffSheet';
import { useDriverId, useFocusCount, useHandoffDestination, useLeaveWhenRemoved, type Nav } from '../session';
import { openNewOrder, useCanCreateOrders } from './newOrder';

/*
 * The dashboard is an index of the driver's day, so most of what it opens lives
 * in another tab. `initial: false` keeps that tab's own first screen underneath,
 * so Back from there lands on the tab's home rather than nowhere.
 */
export function TodayHome({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    // Navigate opens the choice of app over Home, not on a screen of its own.
    const handoff = useNavigationHandoffSheet();
    const canCreateOrders = useCanCreateOrders();
    return (
        <>
        <TodayScreen
            driverId={driverId}
            reloadToken={reloadToken}
            onOpenOrder={(orderId) => navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId }, initial: false })}
            onOpenWaypoint={(manifestId, stopId) => navigation.navigate('Orders', { screen: 'StopDetail', params: { manifestId, stopId }, initial: false })}
            onNavigate={(destination, orderId) => handoff.open(destination, orderId)}
            onOpenOffers={() => navigation.navigate('Orders', { screen: 'Offers', initial: false })}
            onOpenSyncQueue={() => navigation.navigate('Account', { screen: 'SyncQueue', initial: false })}
            onOpenInspection={(vehicleId, vehicleName) => navigation.navigate('Account', { screen: 'Inspection', params: { vehicleId, vehicleName }, initial: false })}
            onOpenVehicle={() => navigation.navigate('Account', { screen: 'MyVehicle', initial: false })}
            onOpenChat={() => navigation.navigate('Inbox')}
            onReportIssue={() => navigation.navigate('Account', { screen: 'IssueCreate', params: {}, initial: false })}
            onLogFuel={() => navigation.navigate('Account', { screen: 'FuelScan', params: {}, initial: false })}
            onOpenCash={() => navigation.navigate('Account', { screen: 'CashHandIn', params: {}, initial: false })}
            onOpenNotifications={() => navigation.navigate('Notifications')}
            // The New order tile (s226 C): the form in Jobs, Jobs underneath.
            onNewOrder={canCreateOrders ? () => openNewOrder(navigation, { from: 'home' }) : undefined}
        />
        {handoff.sheet}
        </>
    );
}

export function NavigationHandoff({
    route,
    navigation,
}: {
    route: { params?: { destination?: Destination; orderId?: string } };
    navigation: Nav;
}) {
    useLeaveWhenRemoved(route.params?.orderId, navigation);
    const destination = useHandoffDestination(route.params?.orderId, route.params?.destination);
    return <NavigationHandoffScreen destination={destination} onDone={navigation.goBack} />;
}
