/**
 * Account: the assigned vehicle (design round 3, Vehicle ideas A–D and the
 * states board), what opens from it — repairs, papers and showing them, the
 * logbook, the trailer — and changing vehicle. Each draws its own header.
 */
import { useCallback } from 'react';
import { Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import MyVehicleScreen from '../../screens/MyVehicleScreen';
import TrailerDetailScreen from '../../screens/TrailerDetailScreen';
import ChangeVehicleScreen from '../../screens/ChangeVehicleScreen';
import VehicleRepairsScreen from '../../screens/vehicle/VehicleRepairsScreen';
import VehiclePapersScreen from '../../screens/vehicle/VehiclePapersScreen';
import ShowPapersScreen from '../../screens/vehicle/ShowPapersScreen';
import VehicleHistoryScreen from '../../screens/vehicle/VehicleHistoryScreen';
import VehicleTrailerScreen from '../../screens/vehicle/VehicleTrailerScreen';
import { useCurrentOrganization, useDriver, vehicleOf, vehicleDescription, type TrailerRecord } from '../../data';
import { useShell } from '../DriverShell';
import { useDriverId, useFocusCount, type Nav } from '../session';

/** The assigned vehicle, read again each time a vehicle screen comes to the front (a switch changes it). */
function useMyVehicle() {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    const { driver } = useDriver(driverId, undefined, reloadToken);
    // The driver record already carries the assignment; the screens fetch the
    // full vehicle from it rather than asking dispatch what is assigned.
    const vehicle = vehicleOf(driver);
    return { driverId, driver, vehicle, vehicleId: vehicle?.id, reloadToken };
}

/** Calls dispatch when the organisation has a number, otherwise opens a message to them. */
function useReachDispatch(navigation: Nav) {
    const { organization } = useCurrentOrganization();
    const phone = (organization as { phone?: string | null } | null | undefined)?.phone ?? undefined;
    return {
        canCall: !!phone,
        reach: () => (phone ? void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => undefined) : navigation.navigate('Inbox', { screen: 'NewConversation', initial: false })),
    };
}

export function MyVehicle({ navigation }: { navigation: Nav }) {
    const { driverId, vehicleId, reloadToken } = useMyVehicle();
    // Full bleed: the hero photo runs up under the status bar, so the shell gives up its padding while this is in front.
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    const dispatch = useReachDispatch(navigation);
    return (
        <MyVehicleScreen
            vehicleId={vehicleId}
            driverId={driverId}
            // Refetched on return, so a fill-up or a check done from here shows.
            reloadToken={reloadToken}
            canCallDispatch={dispatch.canCall}
            onBack={() => navigation.goBack()}
            onChangeVehicle={() => navigation.navigate('ChangeVehicle', { currentVehicleId: vehicleId })}
            onChecks={() => navigation.navigate('Inspection', {})}
            onStartCheck={() => navigation.navigate('Inspection', {})}
            // The Issues list, filtered to this vehicle (route param `vehicleId`).
            onIssues={() => navigation.navigate('Issues', { vehicleId })}
            onRepairs={() => navigation.navigate('VehicleRepairs', {})}
            onFuel={() => navigation.navigate('FuelLog', { vehicleId })}
            onPapers={() => navigation.navigate('VehiclePapers', {})}
            onTrailer={() => navigation.navigate('VehicleTrailer', {})}
            onHistory={() => navigation.navigate('VehicleHistory', {})}
            onReportIssue={() => navigation.navigate('IssueCreate', { about: 'vehicle' })}
            onReachDispatch={dispatch.reach}
        />
    );
}

export function VehicleRepairs({ navigation }: { navigation: Nav }) {
    const { vehicleId, driver, reloadToken } = useMyVehicle();
    return (
        <VehicleRepairsScreen
            vehicleId={vehicleId}
            driverName={driver?.name ?? undefined}
            reloadToken={reloadToken}
            onBack={() => navigation.goBack()}
            onChangeVehicle={() => navigation.navigate('ChangeVehicle', { currentVehicleId: vehicleId })}
            onOpenIssue={(issue) => navigation.navigate('IssueDetail', { issueId: issue.id, issue })}
            onReportIssue={() => navigation.navigate('IssueCreate', { about: 'vehicle' })}
        />
    );
}

export function VehiclePapers({ navigation }: { navigation: Nav }) {
    const { vehicleId, reloadToken } = useMyVehicle();
    return (
        <VehiclePapersScreen
            vehicleId={vehicleId}
            reloadToken={reloadToken}
            onBack={() => navigation.goBack()}
            onShow={(startAt) => navigation.navigate('VehiclePapersShow', { startAt })}
            // A paper not on file: a new message to dispatch, as the app's other "Message dispatch" buttons.
            onMessageDispatch={() => navigation.navigate('Inbox', { screen: 'NewConversation', initial: false })}
        />
    );
}

/** Show to an officer: full screen, to the top edge (the shell gives up its padding while it is in front). */
export function VehiclePapersShow({ route, navigation }: { route: { params?: { startAt?: string } }; navigation: Nav }) {
    const { vehicleId } = useMyVehicle();
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    return <ShowPapersScreen vehicleId={vehicleId} startAt={route.params?.startAt} onClose={() => navigation.goBack()} />;
}

export function VehicleHistory({ navigation }: { navigation: Nav }) {
    const { vehicleId, reloadToken } = useMyVehicle();
    return (
        <VehicleHistoryScreen
            vehicleId={vehicleId}
            reloadToken={reloadToken}
            onBack={() => navigation.goBack()}
            onChangeVehicle={() => navigation.navigate('ChangeVehicle', { currentVehicleId: vehicleId })}
            onOpenCheck={(submission) => navigation.navigate('InspectionDetail', { submissionId: submission.id, submission })}
            onOpenFill={(report) => navigation.navigate('FuelReport', { report })}
            onOpenIssue={(issue) => navigation.navigate('IssueDetail', { issueId: issue.id, issue })}
            onOpenRepairs={() => navigation.navigate('VehicleRepairs', {})}
            onOpenTrailer={() => navigation.navigate('VehicleTrailer', {})}
            onStartCheck={() => navigation.navigate('Inspection', {})}
            onLogFill={() => navigation.navigate('FuelScan', { vehicleId })}
            onReportIssue={() => navigation.navigate('IssueCreate', { about: 'vehicle' })}
        />
    );
}

export function VehicleTrailer({ navigation }: { navigation: Nav }) {
    const { vehicleId, reloadToken } = useMyVehicle();
    return <VehicleTrailerScreen vehicleId={vehicleId} reloadToken={reloadToken} onBack={() => navigation.goBack()} onOpenTrailer={(trailer) => navigation.navigate('TrailerDetail', { trailerId: trailer.id, trailer })} />;
}

export function TrailerDetail({ route }: { route: { params?: { trailerId?: string; trailer?: TrailerRecord } } }) {
    return <TrailerDetailScreen trailerId={String(route.params?.trailerId ?? '')} seed={route.params?.trailer} />;
}

export function ChangeVehicle({ route, navigation }: { route: { params?: { currentVehicleId?: string } }; navigation: Nav }) {
    // Opened from a check with no vehicle named, the one assigned now is still the one to detach trailers from.
    const { driverId, vehicleId } = useMyVehicle();
    return (
        <ChangeVehicleScreen
            driverId={driverId}
            currentVehicleId={route.params?.currentVehicleId ?? vehicleId}
            onBack={() => navigation.goBack()}
            onDone={() => navigation.goBack()}
            onAssigned={(vehicle) => navigation.navigate('Inspection', { vehicleId: vehicle.id, vehicleName: vehicleDescription(vehicle) ?? vehicle.name ?? undefined, afterSwap: true })}
        />
    );
}
