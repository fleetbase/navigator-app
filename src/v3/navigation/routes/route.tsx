/** Manifests and their waypoints. Reached from Jobs, and from the Route tab on a build that has one. */
import RouteScreen from '../../screens/RouteScreen';
import StopDetailScreen from '../../screens/StopDetailScreen';
import StopExecutionScreen from '../../screens/StopExecutionScreen';
import OptimisePreviewScreen from '../../screens/OptimisePreviewScreen';
import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useDriverId, useFocusCount, type Nav } from '../session';
import { useShell } from '../DriverShell';
import { useNavigationHandoffSheet } from '../../navigate/useNavigationHandoffSheet';

type StopParams = { route: { params?: { manifestId?: string; stopId?: string } }; navigation: Nav };

/** Orders live in their own tab; a stop's order is opened there. */
const openOrderFrom = (navigation: Nav) => (orderId: string) =>
    navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId } });

export function RouteHome({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return (
        <RouteScreen
            driverId={driverId}
            reloadToken={reloadToken}
            onOpenStop={(manifestId, stopId) => navigation.navigate('StopDetail', { manifestId, stopId })}
            onOptimise={(manifestId) => navigation.navigate('OptimisePreview', { manifestId })}
            onNavigate={(destination) => navigation.navigate('NavigationHandoff', { destination })}
        />
    );
}

export function StopDetail({ route, navigation }: StopParams) {
    /*
     * The waypoint's map runs to the very top of the screen, under the status bar, as the
     * order's does (round 3, s205): the shell gives up its status-bar padding while it is in front.
     */
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    // Navigate opens the choice of app as a sheet over the waypoint, as on the order screen.
    const handoff = useNavigationHandoffSheet();
    return (
        <>
            <StopDetailScreen
                manifestId={String(route.params?.manifestId ?? '')}
                stopId={String(route.params?.stopId ?? '')}
                onBack={() => navigation.goBack()}
                onNavigate={(destination) => handoff.open(destination)}
                onOpenOrder={openOrderFrom(navigation)}
                onComplete={(manifestId, stopId) => navigation.navigate('StopExecution', { manifestId, stopId })}
                // Can't deliver lives in the Jobs stack (routes/failedDelivery), whichever stack the stop is in.
                onCantDeliver={(orderId, waypoint) => navigation.navigate('Orders', { screen: 'FailedDelivery', params: { orderId, waypoint }, initial: false })}
                // The whole route: Jobs → Map.
                onOpenFullMap={() => navigation.navigate('Orders', { screen: 'OrdersHome', params: { mode: 'map' } })}
                // A work-order step (s209 K): the step's form, or the work order it raised (Jobs stack).
                onRaiseWorkOrder={({ orderId, activityCode }) => navigation.navigate('Orders', { screen: 'WorkOrderStep', params: { orderId, activityCode, mode: 'step' }, initial: false })}
                onOpenWorkOrder={({ orderId, activityCode }) => navigation.navigate('Orders', { screen: 'WorkOrder', params: { orderId, activityCode }, initial: false })}
            />
            {handoff.sheet}
        </>
    );
}

export function StopExecution({ route, navigation }: StopParams) {
    return (
        <StopExecutionScreen
            manifestId={String(route.params?.manifestId ?? '')}
            stopId={String(route.params?.stopId ?? '')}
            onOpenOrder={openOrderFrom(navigation)}
            onNavigate={(destination) => navigation.navigate('NavigationHandoff', { destination })}
            // Back to the root of whichever stack this was opened from: the
            // Jobs home, or the Route tab on a build that still has one.
            onDone={() => (navigation.popToTop ? navigation.popToTop() : navigation.goBack())}
        />
    );
}

export function OptimisePreview({ route, navigation }: { route: { params?: { manifestId?: string; choose?: boolean } }; navigation: Nav }) {
    // The modal's map runs under the status bar, as the waypoint's does.
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    // Holding Optimise (`choose`) opens the choice of what to optimise first (s251).
    return <OptimisePreviewScreen manifestId={String(route.params?.manifestId ?? '')} choose={Boolean(route.params?.choose)} onDone={navigation.goBack} />;
}
