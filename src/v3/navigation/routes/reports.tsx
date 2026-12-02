/** Account: fuel log and issues. */
import IssuesScreen from '../../screens/IssuesScreen';
import IssueDetailScreen from '../../screens/IssueDetailScreen';
import IssueCreateScreen from '../../screens/IssueCreateScreen';
import { Linking } from 'react-native';
import { useActiveOrders, trackingNumberOf, useCurrentOrganization, type IssueRecord } from '../../data';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { useAssignedVehicle, useDriverId, useFocusCount, type Nav } from '../session';
import { openPhotoCamera } from '../../screens/camera/session';
import type { IssuePrefill } from '../../screens/IssueCreateScreen';

// Fuel (design round 3, combined fuel) lives in ./fuel: the log, the receipt camera, the form, one fill-up.
export { FuelLog, FuelReport, FuelReportCreate, FuelScan } from './fuel';

/*
 * Issues (design round 3, Issues A–D). Each screen draws its own header, as
 * the mockups do; the photo camera opens over them (navigation/routes/camera).
 */
export function Issues({ route, navigation }: { route?: { params?: { vehicleId?: string } }; navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    const vehicleId = route?.params?.vehicleId;
    return (
        <IssuesScreen
            driverId={driverId}
            vehicleId={vehicleId}
            reloadToken={reloadToken}
            onBack={() => navigation.goBack()}
            onOpenIssue={(issue) => navigation.navigate('IssueDetail', { issueId: issue.id, issue })}
            onCreate={() => navigation.navigate('IssueCreate', vehicleId ? { about: 'vehicle' } : {})}
        />
    );
}

/** `issueId` opens it from anywhere (an update, an inspection); `issue` is the list's row, shown while it is read. */
export function IssueDetail({ route, navigation }: { route: { params?: { issueId?: string; issue?: IssueRecord } }; navigation: Nav }) {
    const { driver } = useAssignedVehicle();
    const { allowDriverCloseIssues, allowDriverReopenIssues } = useNavigatorSettings();
    const issueId = route.params?.issueId ?? route.params?.issue?.id;
    if (!issueId) return null;
    return (
        <IssueDetailScreen
            issueId={issueId}
            seed={route.params?.issue}
            driverName={driver?.name}
            canClose={allowDriverCloseIssues}
            canReopen={allowDriverReopenIssues}
            onBack={() => navigation.goBack()}
            onOpenOrder={(orderId) => navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId }, initial: false })}
            onOpenCamera={(options, onDone) => openPhotoCamera(navigation, { options, onDone })}
            // It came back: a new report on the same thing, saying which one it follows.
            onReportAgain={(issue) =>
                navigation.navigate('IssueCreate', {
                    prefill: { type: issue.type ?? undefined, category: issue.category ?? undefined, report: issue.issue_id ? `${issue.issue_id}: ${issue.report ?? ''}`.trim() : (issue.report ?? undefined) },
                    order: issue.order_id ?? undefined,
                    orderLabel: issue.order_tracking_number ?? undefined,
                })
            }
        />
    );
}

/**
 * `order` is the public id of the order the issue is about and `orderLabel` its
 * tracking number; a screen that opens this from an order passes both. Opened
 * from anywhere else, the order the driver is on goes with it (it can be
 * unlinked). `prefill` comes from a problem in an inspection, or an issue
 * reported again.
 */
export function IssueCreate({ route, navigation }: { route: { params?: { about?: string; order?: string; orderLabel?: string; prefill?: IssuePrefill } }; navigation: Nav }) {
    const { driverId, vehicleName, vehiclePlate } = useAssignedVehicle();
    const active = useActiveOrders();
    const { organization } = useCurrentOrganization();
    const phone = (organization as { phone?: string | null } | undefined)?.phone ?? undefined;
    // The order the driver is on: started, and not finished.
    const onOrder = route.params?.order ? undefined : active.find((order) => (order as { started?: boolean }).started === true);
    return (
        <IssueCreateScreen
            driverId={driverId}
            initialType={route.params?.about}
            prefill={route.params?.prefill}
            vehicleName={vehicleName}
            vehiclePlate={vehiclePlate}
            orderId={route.params?.order ?? onOrder?.id}
            orderLabel={route.params?.orderLabel ?? (onOrder ? trackingNumberOf(onOrder) : undefined)}
            canCallDispatch={!!phone}
            onBack={() => navigation.goBack()}
            onOpenCamera={(options, onDone) => openPhotoCamera(navigation, { options, onDone })}
            // Sent: the issue opens at "Reported", in place of the form.
            onSent={(issue) => {
                const nav = navigation as Nav & { replace?: (name: string, params?: object) => void };
                if (nav.replace) nav.replace('IssueDetail', { issueId: issue.id, issue });
                else nav.navigate('IssueDetail', { issueId: issue.id, issue });
            }}
            onCallDispatch={() => (phone ? void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => undefined) : navigation.navigate('Inbox', { screen: 'NewConversation', initial: false }))}
            onDone={() => navigation.goBack()}
        />
    );
}
