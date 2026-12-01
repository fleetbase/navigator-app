/**
 * Failed deliveries: the driver could not deliver, says why, shows they tried,
 * and says what happens to the parcel (FleetOps `POST orders/{id}/fail`).
 *
 * FleetOps keeps each attempt as a record of its own and lists the order's in
 * the order resource, as `delivery_attempts` (oldest first), so every screen
 * that holds the order has them: the route puts a waypoint to try again at its
 * end, the order says it is waiting for dispatch, and so on. An order cached
 * from an older server may still carry them in `meta.delivery_attempts`, which
 * is read when the order has no list of its own.
 *
 * An attempt moves the order through statuses of its own, in every flow:
 * `attempt_failed` while dispatch decides (or another day waits for a date),
 * back to the step it was at to try again later, `returning` on the way back
 * to the depot, and `returned` once the parcel is handed in.
 *
 * Sending goes through the adapter, so without signal it is kept on the phone
 * and sent later. The phone then writes the attempt into the order itself
 * (marked `local`), with the status the server would give it, so the route
 * moves at once ("Saved on phone"); the server's copy replaces it once sent.
 */
import { useCallback, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import { orderStore, type OrderRecord } from './orderStore';
import type { NavigatorSettings } from './useNavigatorSettings';

export type FailReason = 'not_home' | 'refused' | 'damaged' | 'wrong_address' | 'no_access' | 'unsafe' | 'other';
export type FailOutcome = 'try_later' | 'neighbour' | 'safe_place' | 'depot' | 'reschedule';

export const FAIL_REASONS: FailReason[] = ['not_home', 'refused', 'damaged', 'wrong_address', 'no_access', 'unsafe', 'other'];
export const FAIL_OUTCOMES: FailOutcome[] = ['try_later', 'neighbour', 'safe_place', 'depot', 'reschedule'];
/** Outcomes that leave the parcel: the waypoint is done rather than moved. */
export const DELIVERED_OUTCOMES: FailOutcome[] = ['neighbour', 'safe_place'];

export interface CallAttempt {
    at: string;
    duration_s?: number | null;
}

export interface DeliveryInstruction {
    outcome: FailOutcome;
    message?: string | null;
    date?: string | null;
    by?: string | null;
    by_name?: string | null;
    at?: string;
}

export interface DeliveryAttempt {
    id: string;
    number: number;
    waypoint?: string | null;
    waypoint_name?: string | null;
    reason: FailReason;
    reason_label?: string;
    note?: string | null;
    calls?: CallAttempt[];
    photos?: { id: string; url?: string | null; safe_place?: boolean }[];
    location?: { latitude: number; longitude: number } | null;
    distance_m?: number | null;
    occurred_at?: string;
    recorded_at?: string;
    driver_name?: string | null;
    outcome?: FailOutcome | null;
    status: 'awaiting_dispatch' | 'applied' | 'returned';
    outcome_label?: string | null;
    /** The order's public id. */
    order?: string;
    proof?: string | null;
    proof_url?: string | null;
    applied_at?: string | null;
    returned_at?: string | null;
    decided_by?: 'driver' | 'dispatch' | 'fallback' | null;
    /** When the organisation's fallback applies to an attempt left to dispatch. */
    decide_by?: string | null;
    instruction?: DeliveryInstruction | null;
    overridden?: { from: FailOutcome; at: string; by_name?: string | null } | null;
    neighbour?: { name?: string | null; house?: string | null } | null;
    safe_place?: string | null;
    depot?: { id?: string; name?: string } | null;
    reschedule_date?: string | null;
    reschedule_asked?: boolean;
    /** Written on the phone while the attempt waits for signal. */
    local?: boolean;
}

/** What the driver sends. Photos and the signature are base64, without a data: prefix. */
export interface FailRequest {
    reason?: FailReason;
    outcome?: FailOutcome;
    ask_dispatch?: boolean;
    /** Settles an attempt that was left to dispatch. */
    attempt?: string;
    note?: string;
    calls?: CallAttempt[];
    photos?: string[];
    latitude?: number;
    longitude?: number;
    occurred_at?: string;
    waypoint?: string;
    /** A work order raised on the order's step, that this attempt follows from. */
    work_order?: string;
    neighbour_name?: string;
    neighbour_house?: string;
    signature?: string;
    safe_place?: string;
    safe_place_photos?: string[];
}

export type FailSendResult = { outcome: 'sent'; attempt?: DeliveryAttempt } | { outcome: 'queued'; attempt: DeliveryAttempt } | { outcome: 'failed'; message: string };

type Rec = Record<string, unknown>;

export function attemptsOf(order?: Partial<OrderRecord> | null): DeliveryAttempt[] {
    const own = (order as Rec | null | undefined)?.delivery_attempts;
    const meta = (order as Rec | null | undefined)?.meta as Rec | undefined;
    const list = Array.isArray(own) ? own : meta?.delivery_attempts;
    return Array.isArray(list) ? (list.filter((a) => a && typeof a === 'object' && typeof (a as Rec).id === 'string') as DeliveryAttempt[]) : [];
}

export function latestAttempt(order?: Partial<OrderRecord> | null): DeliveryAttempt | undefined {
    const list = attemptsOf(order);
    return list[list.length - 1];
}

/** The attempt still waiting for dispatch's answer, if there is one. */
export function awaitingAttempt(order?: Partial<OrderRecord> | null): DeliveryAttempt | undefined {
    return [...attemptsOf(order)].reverse().find((a) => a.status === 'awaiting_dispatch');
}

/**
 * The order's waypoint comes round again later: its latest attempt moved it to
 * the end of the route and nothing has delivered it since.
 */
export function triesLater(order?: Partial<OrderRecord> | null): boolean {
    const latest = latestAttempt(order);
    if (!latest) return false;
    if (latest.status === 'awaiting_dispatch') return true;
    return latest.status === 'applied' && (latest.outcome === 'try_later' || (latest.outcome === 'reschedule' && !latest.reschedule_date));
}

/** The order's parcel is on its way back to the depot. */
export function returningToDepot(order?: Partial<OrderRecord> | null): DeliveryAttempt | undefined {
    const latest = latestAttempt(order);
    return latest?.status === 'applied' && latest.outcome === 'depot' ? latest : undefined;
}

/**
 * What the driver may do with the parcel. Mirrors the server: refused and
 * damaged parcels are not left anywhere; an unsafe place offers only coming
 * back later or the depot; cash on delivery is never left; the organisation
 * can turn neighbours and safe places off. What is not allowed is not shown.
 */
export function allowedOutcomes(reason: FailReason | undefined, options: { cashOnDelivery?: boolean; settings: Pick<NavigatorSettings, 'failedDelivery'> }): FailOutcome[] {
    let outcomes = [...FAIL_OUTCOMES];
    const leaveOff = () => (outcomes = outcomes.filter((o) => !DELIVERED_OUTCOMES.includes(o)));
    if (reason === 'refused' || reason === 'damaged') leaveOff();
    if (reason === 'unsafe') outcomes = ['try_later', 'depot'];
    if (options.cashOnDelivery) leaveOff();
    if (!options.settings.failedDelivery.allowNeighbour) outcomes = outcomes.filter((o) => o !== 'neighbour');
    if (!options.settings.failedDelivery.allowSafePlace) outcomes = outcomes.filter((o) => o !== 'safe_place');
    return outcomes;
}

/** The attempt as the phone would have it, for the order while the request waits for signal. */
function localAttempt(order: OrderRecord | undefined, body: FailRequest): DeliveryAttempt {
    const previous = attemptsOf(order);
    const existing = body.attempt ? previous.find((a) => a.id === body.attempt) : undefined;
    return {
        ...(existing ?? {
            id: `local_${Date.now()}`,
            number: previous.filter((a) => (a.waypoint ?? null) === (body.waypoint ?? null)).length + 1,
            waypoint: body.waypoint ?? null,
            reason: body.reason ?? 'other',
            note: body.note ?? null,
            calls: body.calls ?? [],
            photos: [],
            occurred_at: body.occurred_at ?? new Date().toISOString(),
        }),
        outcome: body.outcome ?? null,
        // Offline, dispatch cannot be asked: the attempt falls straight to trying later.
        status: body.outcome === 'reschedule' ? 'awaiting_dispatch' : 'applied',
        decided_by: 'driver',
        neighbour: body.outcome === 'neighbour' ? { name: body.neighbour_name, house: body.neighbour_house } : (existing?.neighbour ?? null),
        safe_place: body.outcome === 'safe_place' ? (body.safe_place ?? null) : (existing?.safe_place ?? null),
        reschedule_asked: body.outcome === 'reschedule' || undefined,
        local: true,
    } as DeliveryAttempt;
}

/** The order with the attempt written into its list: the server's answer, or the phone's own copy. */
function withAttempt(order: OrderRecord, attempt: DeliveryAttempt): OrderRecord {
    const list = attemptsOf(order).filter((a) => a.id !== attempt.id && !(a.local && attempt.local));
    return { ...order, delivery_attempts: [...list, attempt] } as OrderRecord;
}

/**
 * The order's status once the server has the attempt, as far as the phone can
 * tell: left with someone is done, back to the depot is on its way back,
 * another day waits at `attempt_failed`, and trying later stays where it was.
 */
function localStatus(order: OrderRecord, outcome?: FailOutcome): string | undefined {
    if (outcome && DELIVERED_OUTCOMES.includes(outcome)) return 'completed';
    if (outcome === 'depot') return 'returning';
    if (outcome === 'reschedule') return 'attempt_failed';
    return order.status as string | undefined;
}

export function useFailDelivery() {
    const { adapter } = useFleetbase();
    const [isSending, setIsSending] = useState(false);

    /** Sends one order's attempt (several orders at a waypoint are one call each). */
    const send = useCallback(
        async (orderId: string, body: FailRequest): Promise<FailSendResult> => {
            setIsSending(true);
            try {
                const result = await adapter.post(`orders/${orderId}/fail`, body as Rec);
                const current = orderStore.get(orderId);
                if (isQueuedAck(result)) {
                    const attempt = localAttempt(current, body);
                    if (current) {
                        const next = withAttempt(current, attempt);
                        orderStore.upsert({ ...next, status: localStatus(current, body.outcome) } as OrderRecord);
                    }
                    return { outcome: 'queued', attempt };
                }
                const data = ((result as Rec)?.data ?? result) as { attempt?: DeliveryAttempt; order?: OrderRecord };
                if (data?.order?.id) orderStore.upsert(data.order);
                return { outcome: 'sent', attempt: data?.attempt };
            } catch (err) {
                return { outcome: 'failed', message: (err as Error)?.message ?? 'failed' };
            } finally {
                setIsSending(false);
            }
        },
        [adapter]
    );

    /** The parcel of a "back to the depot" attempt is handed in. */
    const returned = useCallback(
        async (orderId: string, position?: { latitude: number; longitude: number } | null): Promise<FailSendResult> => {
            setIsSending(true);
            try {
                const result = await adapter.post(`orders/${orderId}/returned`, position ? { latitude: position.latitude, longitude: position.longitude } : {});
                if (isQueuedAck(result)) {
                    const current = orderStore.get(orderId);
                    const latest = latestAttempt(current);
                    if (current && latest) orderStore.upsert({ ...withAttempt(current, { ...latest, status: 'returned', local: true }), status: 'returned' } as OrderRecord);
                    return { outcome: 'queued', attempt: latest as DeliveryAttempt };
                }
                const data = ((result as Rec)?.data ?? result) as { attempt?: DeliveryAttempt; order?: OrderRecord };
                if (data?.order?.id) orderStore.upsert(data.order);
                return { outcome: 'sent', attempt: data?.attempt };
            } catch (err) {
                return { outcome: 'failed', message: (err as Error)?.message ?? 'failed' };
            } finally {
                setIsSending(false);
            }
        },
        [adapter]
    );

    return { send, returned, isSending };
}
