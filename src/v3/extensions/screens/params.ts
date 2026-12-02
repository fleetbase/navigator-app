import type { ScreenId } from './screen-ids';
import type { Destination } from '../../navigate/handoff';
import type {
    ChatChannelRecord,
    FuelReportRecord,
    InspectionFormRecord,
    InspectionOrderContext,
    InspectionSubmissionRecord,
    IssueRecord,
    TrailerRecord,
} from '../../data';
import type { EarningsJob, EarningsTarget } from '../../data/money';

type None = Record<string, never> | undefined;

type InspectionRouteParams = { formId?: string; vehicleId?: string; vehicleName?: string; vehiclePlate?: string; form?: InspectionFormRecord; afterSwap?: boolean; order?: InspectionOrderContext; editField?: string; editNonce?: number };

/**
 * Route params per screen id. Part of the public contract: an override reads
 * `route.params` through this map, so changing a field here is a breaking change
 * for client builds and belongs in the release notes.
 */
export type ScreenParamMap = {
    'today.home': None;
    'navigation.handoff': { destination?: Destination; orderId?: string };
    'route.home': None;
    'route.stopDetail': { manifestId?: string; stopId?: string };
    'route.stopExecution': { manifestId?: string; stopId?: string };
    'route.optimise': { manifestId?: string; choose?: boolean };
    'orders.list': None;
    'order.detail': { orderId?: string };
    'order.entityDetail': { orderId?: string; entityId?: string; entity?: Record<string, unknown> };
    'order.editPayloadItem': { orderId?: string; entity?: { id: string } };
    'order.timeline': { orderId?: string };
    'order.proof': { orderId?: string; activityCode?: string; activityLabel?: string; podMethod?: string | null; expected?: string[] };
    'order.destination': { orderId?: string };
    'order.workOrderStep': { orderId?: string; activityCode?: string; mode?: 'step' | 'carry_on' | 'stop' | 'fixed' };
    'order.workOrderChoice': { orderId?: string; activityCode?: string };
    'order.workOrder': { orderId?: string; activityCode?: string };
    'offers.list': None;
    'inbox.list': None;
    'inbox.conversation': { channel?: ChatChannelRecord; channelId?: string; /** Put in the composer, unsent. */ text?: string };
    'inbox.newConversation': None;
    'account.home': None;
    'account.profile': None;
    'account.orgSwitcher': None;
    'account.settings': None;
    'account.help': None;
    'account.syncQueue': None;
    'account.documents': None;
    'account.earnings': None;
    'money.handIn': None;
    'money.handIns': None;
    'money.receipt': { handoverId?: string };
    'money.payouts': None;
    'money.jobPay': { job: EarningsJob; currency?: string | null; target?: EarningsTarget | null };
    'money.collect': { orderId?: string };
    'fuel.log': { vehicleId?: string } | undefined;
    'fuel.report': { report?: FuelReportRecord; previous?: FuelReportRecord };
    /** `scan`: the receipt camera's photo and reading, kept under an id (screens/fuel/session); `editing`: Edit on a fill-up. */
    'fuel.create': { scan?: string; fromScan?: boolean; vehicleId?: string; editing?: FuelReportRecord; currency?: string } | undefined;
    /** `vehicleId`: My vehicle's Issues row asks for this vehicle's issues only. */
    'issues.list': { vehicleId?: string } | undefined;
    'issues.detail': { issueId?: string; issue?: IssueRecord };
    'issues.create': None;
    'vehicle.mine': None;
    'vehicle.trailer': { trailerId?: string; trailer?: TrailerRecord };
    'vehicle.change': { currentVehicleId?: string };
    'vehicle.repairs': None;
    'vehicle.papers': None;
    'vehicle.papersShow': { startAt?: string };
    'vehicle.history': None;
    'vehicle.trailers': None;
    'inspection.start': InspectionRouteParams;
    'inspection.checklist': InspectionRouteParams;
    'inspection.review': InspectionRouteParams;
    'inspection.result': { submission?: InspectionSubmissionRecord; vehicleName?: string; unsafe?: boolean; order?: InspectionOrderContext; unsafeItems?: string[]; photos?: number };
    'inspection.detail': { submissionId?: string; submission?: InspectionSubmissionRecord };
    /** `shiftId`: a shift to open on (a tapped shift-changed push). */
    'shifts.mine': { shiftId?: string } | undefined;
    'shifts.hours': None;
    'shifts.break': None;
};

type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Fails to compile when a screen id has no params entry, or an entry has no id. */
export const PARAM_MAP_COVERS_ALL_SCREENS: Exact<keyof ScreenParamMap, ScreenId> = true;
