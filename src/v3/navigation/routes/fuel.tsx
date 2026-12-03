/**
 * Fuel (design round 3, combined fuel): the log, the receipt camera, the form
 * and one fill-up, in the Account stack.
 *
 * Log a fill-up opens the receipt camera (FuelScan); its shutter, or "Type it
 * in", opens the form (FuelReportCreate) on top of it, so the form's back
 * button returns to the camera. Saving goes back to the log, or to wherever
 * the camera was opened from when the log is not under it (Home, My vehicle).
 */
import { useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import FuelLogScreen from '../../screens/FuelLogScreen';
import FuelReportScreen from '../../screens/FuelReportScreen';
import FuelReportCreateScreen from '../../screens/FuelReportCreateScreen';
import { FuelScanScreen } from '../../screens/fuel/FuelScanScreen';
import { canReadText } from '../../screens/fuel/recognize';
import { finishRetake, keepScan, openRetake, scanOf } from '../../screens/fuel/session';
import { useCurrentOrganization, useFuelLog, useVehicle, vehicleDescription, type FuelReportRecord } from '../../data';
import { useShell } from '../DriverShell';
import { useAssignedVehicle, useDriverId, useFocusCount, type Nav } from '../session';

type StackNav = Nav & {
    popTo?: (name: string, params?: object) => void;
    pop?: (count?: number) => void;
    canGoBack?: () => boolean;
    getState?: () => { routes: { name: string }[] };
};

/** Back to the log when it is under the form; else as far back as the camera came from. */
function leaveForm(navigation: StackNav) {
    const routes = navigation.getState?.().routes ?? [];
    if (routes.some((r) => r.name === 'FuelLog') && navigation.popTo) {
        navigation.popTo('FuelLog');
        return;
    }
    const depth = routes.length >= 2 && routes[routes.length - 2]?.name === 'FuelScan' ? 2 : 1;
    if (navigation.pop) navigation.pop(depth);
    else navigation.goBack();
}

export function FuelLog({ route, navigation }: { route?: { params?: { vehicleId?: string } }; navigation: StackNav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return (
        <FuelLogScreen
            driverId={driverId}
            // My vehicle's Fuel row: only the fill-ups on that vehicle.
            vehicleId={route?.params?.vehicleId}
            reloadToken={reloadToken}
            onBack={navigation.canGoBack?.() ? () => navigation.goBack() : undefined}
            onOpenReport={({ report, previous }) => navigation.navigate('FuelReport', { report, previous })}
            // The receipt camera first; a phone that cannot read text goes straight to the form.
            onCreate={({ vehicleId }) => navigation.navigate(canReadText ? 'FuelScan' : 'FuelReportCreate', { vehicleId })}
        />
    );
}

export function FuelReport({ route, navigation }: { route: { params?: { report?: FuelReportRecord; previous?: FuelReportRecord } }; navigation: StackNav }) {
    const report = route.params?.report;
    if (!report) return null;
    return (
        <FuelReportScreen
            report={report}
            previous={route.params?.previous}
            onEdit={(current) => navigation.navigate('FuelReportCreate', { editing: current })}
            onRemoved={() => navigation.goBack()}
            onMessageDispatch={() => navigation.navigate('Inbox', { screen: 'NewConversation', initial: false })}
        />
    );
}

/** The vehicle a fill-up is for: the one named (My vehicle, the log narrowed to one), else the assigned one. */
function useFillVehicle(vehicleId?: string) {
    const { driverId, driver, vehicleId: assignedId, vehicleName, vehiclePlate } = useAssignedVehicle();
    const assigned = assignedId ? { id: assignedId, name: vehicleName ?? undefined, plate: vehiclePlate ?? null } : undefined;
    const other = vehicleId && vehicleId !== assignedId ? vehicleId : undefined;
    const { vehicle: record } = useVehicle(other);
    const named = other ? { id: other, name: record?.name || vehicleDescription(record) || undefined, plate: record?.plate_number ?? null } : undefined;
    // The last fallback, for an older server that leaves the driver's currency empty.
    const { organization } = useCurrentOrganization();
    const orgCurrency = organization?.currency || undefined;
    return { driverId, driver, vehicle: named ?? assigned, orgCurrency };
}

export function FuelScan({ route, navigation }: { route: { params?: { vehicleId?: string; retake?: string } }; navigation: StackNav }) {
    const { driver, vehicle, orgCurrency } = useFillVehicle(route.params?.vehicleId);
    const retake = route.params?.retake;
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    // Left without a photo (Android's back, the swipe): the form's retake gets nothing.
    useEffect(() => () => finishRetake(retake, null), [retake]);
    // A phone that cannot read text (the web build) types it in.
    useEffect(() => {
        if (canReadText || retake) return;
        const nav = navigation as StackNav & { replace?: (name: string, params?: object) => void };
        if (nav.replace) nav.replace('FuelReportCreate', { vehicleId: route.params?.vehicleId });
    }, [navigation, retake, route.params?.vehicleId]);
    return (
        <FuelScanScreen
            vehicle={vehicle}
            currency={driver?.currency ?? orgCurrency ?? undefined}
            retake={!!retake}
            onClose={() => navigation.goBack()}
            onDone={(scan) => {
                if (retake) {
                    finishRetake(retake, scan);
                    navigation.goBack();
                    return;
                }
                navigation.navigate('FuelReportCreate', { scan: keepScan(scan), fromScan: true, vehicleId: route.params?.vehicleId });
            }}
        />
    );
}

export function FuelReportCreate({ route, navigation }: { route: { params?: { scan?: string; fromScan?: boolean; vehicleId?: string; editing?: FuelReportRecord; currency?: string } }; navigation: StackNav }) {
    const { driverId, driver, vehicle, orgCurrency } = useFillVehicle(route.params?.vehicleId);
    const { reports } = useFuelLog(driverId);
    const editing = route.params?.editing;
    return (
        <FuelReportCreateScreen
            driverId={driverId}
            // The driver's currency (the server falls back to their country's, then the organisation's); another can be chosen on the form.
            currency={route.params?.currency ?? driver?.currency ?? orgCurrency ?? undefined}
            organizationCurrency={orgCurrency}
            vehicle={vehicle}
            reports={reports}
            scan={scanOf(route.params?.scan)}
            fromScan={!!route.params?.fromScan}
            editing={editing}
            onBack={() => navigation.goBack()}
            onRetake={(done) => navigation.navigate('FuelScan', { retake: openRetake(done), vehicleId: route.params?.vehicleId })}
            onSaved={() => {
                if (editing) {
                    // Back past the fill-up (it shows the old values) to the log.
                    const routes = navigation.getState?.().routes ?? [];
                    if (routes.some((r) => r.name === 'FuelLog') && navigation.popTo) navigation.popTo('FuelLog');
                    else navigation.goBack();
                    return;
                }
                leaveForm(navigation);
            }}
        />
    );
}
