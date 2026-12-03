/**
 * Waiting for dispatch — one rule for the order screen and every way into a waypoint.
 *
 * An order that has not been dispatched (nor started) is the console's, not the driver's:
 * the order screen reads "Waiting for dispatch" and offers no step, and nothing is done at
 * its waypoints either: no arrival (a tap, the arrival radius, the Live Activity, a push
 * answer), no completion, no skip. FleetOps 0.7.4+ refuses the same with 409
 * `order_not_dispatched`, and says it per stop in `order.awaiting_dispatch`.
 *
 * A waypoint of no order (fuel, break, depot, other) is never held.
 */
import { useEffect, useMemo } from 'react';
import { useFleetbase, useQueue, type QueuedMutation } from '../api';
import { nextActivity, type FlowActivity } from './activityFlow';
import { orderConfigIdOf } from './accessors';
import { cachedOrderConfig } from './orderConfigCache';
import { isOrderAbandoned } from './orderStatus';
import { orderStore, type OrderRecord } from './orderStore';
import { manifestStore, type ManifestRecord, type ManifestStopRecord } from './manifestStore';

/** The code FleetOps answers with when an order's waypoint is worked before dispatch. */
export const ORDER_NOT_DISPATCHED = 'order_not_dispatched';

/** True once the driver has started the order. */
export function isOrderStarted(order?: Partial<OrderRecord> | null): boolean {
    return Boolean(order?.started_at || (order as { started?: unknown } | undefined)?.started);
}

/** Nothing says the order was dispatched or started (the order screen's "Waiting for dispatch"). */
export function isOrderNotDispatched(order?: Partial<OrderRecord> | null): boolean {
    return !!order && !order.dispatched_at && !(order as { dispatched?: unknown }).dispatched && !isOrderStarted(order);
}

/** The full order record (not a stop's reference to it), which says whether it was dispatched. */
function knowsDispatch(order?: Partial<OrderRecord> | null): order is Partial<OrderRecord> {
    return !!order && ('dispatched_at' in order || 'dispatched' in order || 'started_at' in order || 'started' in order);
}

/**
 * Whether a manifest stop is held until its order is dispatched. The order record, when the
 * phone has it, is the freshest word: once it says dispatched or started nothing is held.
 * Otherwise the server's `awaiting_dispatch` on the stop, else the order's flow (an order
 * type that is never dispatched is not held), else a status of `created`.
 */
export function stopAwaitsDispatch(stop?: ManifestStopRecord | null, order?: Partial<OrderRecord> | null, flow?: FlowActivity[] | null): boolean {
    const ref = stop?.order;
    if (!ref?.id) return false;
    const record = order ?? orderStore.get(ref.id);
    const known = knowsDispatch(record) ? record : undefined;
    if (known && !isOrderNotDispatched(known)) return false;
    if (known && isOrderAbandoned(known as { status?: string })) return false;
    const flagged = (ref as { awaiting_dispatch?: unknown }).awaiting_dispatch;
    if (typeof flagged === 'boolean') return flagged;
    if (known) {
        const steps = flow ?? cachedOrderConfig(orderConfigIdOf(known))?.flow;
        if (steps?.length) return nextActivity(steps, known.status)?.code === 'dispatched';
        return true;
    }
    return String(ref.status ?? '').toLowerCase() === 'created';
}

/** The code of a refusal from the server, when it is the order-not-dispatched one. */
export function isNotDispatchedError(error: unknown): boolean {
    const e = error as { code?: unknown; body?: { code?: unknown }; data?: { code?: unknown } } | null | undefined;
    return e?.code === ORDER_NOT_DISPATCHED || e?.body?.code === ORDER_NOT_DISPATCHED || e?.data?.code === ORDER_NOT_DISPATCHED;
}

/** A waypoint change saved on the phone and refused when it was sent, because its order was not dispatched. */
export function isNotDispatchedRefusal(item: QueuedMutation): boolean {
    return item.status === 'failed' && item.method === 'PATCH' && item.path.startsWith('manifest-stops/') && (item.lastCode === ORDER_NOT_DISPATCHED || (item.lastStatus === 409 && /not been dispatched/i.test(item.lastError ?? '')));
}

/**
 * This route's waypoint changes (an arrival, a completion, a skip) saved without signal and
 * refused because their order was not dispatched. The route is read again once for each, so
 * the waypoint the phone had marked goes back to where the server has it.
 */
export function useNotDispatchedRefusals(manifestId?: string): QueuedMutation[] {
    const snapshot = useQueue();
    const { adapter } = useFleetbase();
    const stopPaths = new Set((manifestId ? (manifestStore.get(manifestId)?.stops ?? []) : []).map((s) => `manifest-stops/${s.id}`));
    const refused = snapshot.items.filter((item) => isNotDispatchedRefusal(item) && stopPaths.has(item.path));
    const key = refused.map((item) => item.id).join(',');
    useEffect(() => {
        if (!key || !manifestId) return;
        adapter
            .get(`manifests/${manifestId}`)
            .then((raw) => {
                const row = ((raw as { data?: unknown })?.data ?? raw) as ManifestRecord;
                if (row?.id) manifestStore.upsert({ ...row, stops: row.stops ?? [] });
            })
            .catch(() => undefined);
    }, [adapter, manifestId, key]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => refused, [key]);
}
