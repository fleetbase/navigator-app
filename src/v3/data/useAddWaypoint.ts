/**
 * Adding a waypoint, one modal (AZ, s242–s248): the prices of every gap in the day, adding
 * a waypoint to one of the driver's orders (at once, or asking dispatch), and taking either
 * back.
 *
 *   POST   /v1/manifests/{id}/stops?dry_run=1        every gap with its price for the day; with
 *                                                     `order` + `role`, gaps that would break the
 *                                                     order are refused with a reason
 *   POST   /v1/orders/{id}/waypoint-requests          201 added at once (Undo: DELETE manifest-stops/{id}),
 *                                                     202 waiting for dispatch (Withdraw)
 *   DELETE /v1/manifests/{id}/proposals/{request}     withdraw a request dispatch has not answered
 *
 * Without signal the gaps are the phone's straight-line estimates, and the waypoint is saved
 * on the phone and sent with signal (the queue).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { manifestStore, type ManifestRecord, type ManifestStopRecord } from './manifestStore';
import { coordsOfStop, haversineM, isStopDone, type LatLng } from './routeGeo';
import type { StopKind, StopPlace } from './useRouteStops';

export type WaypointRole = 'pickup' | 'dropoff';

/** One gap between two waypoints still to do, priced for the whole day. */
export interface Gap {
    /** Among the waypoints still to do, 0 first. */
    position: number;
    afterStopId?: string | null;
    afterName?: string | null;
    beforeStopId?: string | null;
    addedDurationS?: number | null;
    addedDistanceM?: number | null;
    /** When the day would finish with it here. */
    finishAt?: string | null;
    allowed: boolean;
    best: boolean;
    /** Why it may not be taken: locked (dispatch locked the waypoint ahead), pickup_first, order_ends_there. */
    reason?: string | null;
    reasonStopId?: string | null;
    reasonStopName?: string | null;
}

export interface GapPrices {
    gaps: Gap[];
    best?: Gap;
    /** When the day finishes as it is. */
    finishAt?: string | null;
    /** `road`, `straight_line` (server) or `phone`. */
    measured?: string | null;
    /** Whether adding it goes to dispatch first. */
    needsApproval?: boolean;
    /** The organisation's service area the place is outside of. */
    outsideArea?: string | null;
    orderLocked?: boolean;
}

/** What is being added: a waypoint of the driver's own, or one on an order. */
export interface WaypointDraft {
    kind?: StopKind;
    orderId?: string;
    role?: WaypointRole;
    place: StopPlace;
}

function unwrap(raw: unknown): unknown {
    return (raw as { data?: unknown })?.data ?? raw;
}

function placeBody(place: StopPlace): Record<string, unknown> {
    if (place.id) return { place: place.id };
    const body: Record<string, unknown> = { latitude: place.latitude, longitude: place.longitude };
    if (place.name) body.name = place.name;
    if (place.address) body.address = place.address;
    return body;
}

function gapOf(row: Record<string, unknown>): Gap {
    const num = (v: unknown) => (typeof v === 'number' ? v : null);
    return {
        position: Number(row.position) || 0,
        afterStopId: (row.after_stop_id as string) ?? null,
        afterName: (row.after_name as string) ?? null,
        beforeStopId: (row.before_stop_id as string) ?? null,
        addedDurationS: num(row.added_duration_s),
        addedDistanceM: num(row.added_distance_m),
        finishAt: (row.finish_at as string) ?? null,
        allowed: row.allowed !== false,
        best: row.best === true,
        reason: (row.reason as string) ?? null,
        reasonStopId: (row.reason_stop_id as string) ?? null,
        reasonStopName: (row.reason_stop_name as string) ?? null,
    };
}

/** The waypoints still to do (not done, not the one the driver is at), in their order. */
export function restOf(stops: ManifestStopRecord[]): ManifestStopRecord[] {
    return stops.filter((s) => !isStopDone(s) && s.status !== 'arrived');
}

export function nameOfStop(stop?: ManifestStopRecord | null): string | null {
    if (!stop) return null;
    return (stop.place?.name as string | undefined) ?? (stop.label as string | undefined) ?? (stop.place?.address as string | undefined) ?? null;
}

/**
 * Every gap priced on the phone, with no signal: straight-line metres added, never ahead of
 * a waypoint locked at the head of the route, and for an order's waypoint never before its
 * pickup still to do nor after its drop-off.
 */
export function gapsOnPhone(stops: ManifestStopRecord[], point: LatLng, from: LatLng | null | undefined, order?: { id: string; role: WaypointRole }): GapPrices {
    const rest = restOf(stops);
    let lockMin = 0;
    while (rest[lockMin]?.locked) lockMin += 1;
    let min = 0;
    let max = rest.length;
    let minStop: ManifestStopRecord | undefined;
    let maxStop: ManifestStopRecord | undefined;
    if (order) {
        rest.forEach((s, i) => {
            if (s.order?.id !== order.id) return;
            const role = s.role ?? s.type;
            if (role === 'pickup' || (order.role === 'dropoff' && (s.meta as { waypoint_type?: string } | null)?.waypoint_type === 'pickup')) {
                min = i + 1;
                minStop = s;
            }
            if ((role === 'dropoff' || role === 'return') && !maxStop) {
                max = i;
                maxStop = s;
            }
        });
        if (min > max) {
            max = rest.length;
            maxStop = undefined;
        }
    }
    const arrived = stops.find((s) => s.status === 'arrived');
    const origin = (arrived && coordsOfStop(arrived)) ?? from ?? undefined;
    const pointAt = (index: number): LatLng | undefined => {
        for (let i = index; i >= 0; i -= 1) {
            const p = coordsOfStop(rest[i]);
            if (p) return p;
        }
        return origin;
    };
    const lastFixed = arrived ?? [...stops].reverse().find(isStopDone);
    const gaps: Gap[] = [];
    let best: Gap | undefined;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let position = 0; position <= rest.length; position += 1) {
        const prev = position > 0 ? pointAt(position - 1) : origin;
        const next = rest.slice(position).map(coordsOfStop).find(Boolean);
        const cost = (prev ? haversineM(prev, point) : 0) + (next ? haversineM(point, next) - (prev ? haversineM(prev, next) : 0) : 0);
        const reason = position < lockMin ? 'locked' : position < min ? 'pickup_first' : position > max ? 'order_ends_there' : null;
        const because = reason === 'locked' ? rest[lockMin - 1] : reason === 'pickup_first' ? minStop : reason === 'order_ends_there' ? maxStop : undefined;
        const after = position > 0 ? rest[position - 1] : lastFixed;
        const gap: Gap = {
            position,
            afterStopId: after?.id ?? null,
            afterName: nameOfStop(after),
            beforeStopId: rest[position]?.id ?? null,
            addedDistanceM: Math.round(cost),
            addedDurationS: null,
            allowed: !reason,
            best: false,
            reason,
            reasonStopId: because?.id ?? null,
            reasonStopName: nameOfStop(because),
        };
        gaps.push(gap);
        if (!reason && cost < bestCost - 1e-6) {
            bestCost = cost;
            best = gap;
        }
    }
    if (best) best.best = true;
    return { gaps, best, measured: 'phone' };
}

/** The server's price for every gap. Not queueable: it is about the route as it is now. */
export function useGapPrices(manifestId: string | undefined, draft: WaypointDraft | null, online: boolean, from?: LatLng | null) {
    const { adapter } = useFleetbase();
    const [prices, setPrices] = useState<GapPrices | null>(null);
    const [isPricing, setIsPricing] = useState(false);
    const key = draft ? JSON.stringify({ k: draft.kind, o: draft.orderId, r: draft.role, p: placeBody(draft.place) }) : '';
    const seq = useRef(0);

    useEffect(() => {
        setPrices(null);
        if (!manifestId || !draft || !online) return undefined;
        const mine = ++seq.current;
        setIsPricing(true);
        const timer = setTimeout(() => {
            const body: Record<string, unknown> = { ...placeBody(draft.place), dry_run: true };
            if (draft.orderId) {
                body.order = draft.orderId;
                body.role = draft.role ?? 'dropoff';
            } else body.kind = draft.kind ?? 'custom';
            if (from) {
                body.driver_latitude = from.latitude;
                body.driver_longitude = from.longitude;
            }
            adapter
                .post(`manifests/${manifestId}/stops?dry_run=1`, body)
                .then((raw) => {
                    if (mine !== seq.current) return;
                    const row = unwrap(raw) as Record<string, unknown>;
                    const gaps = Array.isArray(row?.gaps) ? (row.gaps as Record<string, unknown>[]).map(gapOf) : [];
                    const area = row?.service_area as { inside?: boolean; name?: string } | null | undefined;
                    setPrices({
                        gaps,
                        best: gaps.find((g) => g.best) ?? gaps.find((g) => g.position === row?.position && g.allowed),
                        finishAt: (row?.finish_at as string) ?? null,
                        measured: (row?.measured as string) ?? null,
                        needsApproval: row?.needs_approval === true,
                        outsideArea: area && area.inside === false ? area.name ?? '' : null,
                        orderLocked: row?.order_locked === true,
                    });
                })
                .catch(() => undefined)
                .finally(() => {
                    if (mine === seq.current) setIsPricing(false);
                });
        }, 250);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [adapter, manifestId, key, online]);

    return { prices, isPricing };
}

/* -- A waypoint on an order -------------------------------------------------------------------- */

export interface OrderWaypointInput {
    place: StopPlace;
    role: WaypointRole;
    items: string[];
    /** Photographed (bare base64) or scanned (a code) at the waypoint. */
    newItems: { photo?: string; code?: string; name?: string }[];
    /** The order's customer, or one of its waypoints' customers. */
    customerId?: string | null;
    note?: string;
    afterStopId?: string | null;
    /** The manifest it goes on, so a waypoint saved on the phone can be drawn there. */
    manifestId?: string;
}

export type OrderWaypointOutcome =
    | { kind: 'added'; stopId?: string; sequence?: number; afterStopId?: string | null; addedDurationS?: number | null; finishAt?: string | null; wasFinishAt?: string | null }
    | { kind: 'pending'; requestId?: string; manifestId?: string; why?: string | null; at: string }
    | { kind: 'queued' }
    | { kind: 'refused'; code?: string; message?: string; stopId?: string | null }
    | { kind: 'failed' };

export function useAddOrderWaypoint(orderId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);

    const add = useCallback(
        async (input: OrderWaypointInput): Promise<OrderWaypointOutcome> => {
            if (!orderId) return { kind: 'failed' };
            setIsSaving(true);
            try {
                // New items' photos first: the waypoint names them by file.
                const newItems: Record<string, unknown>[] = [];
                for (let i = 0; i < input.newItems.length; i += 1) {
                    const item = input.newItems[i];
                    const row: Record<string, unknown> = {};
                    if (item.code) row.code = item.code;
                    if (item.name) row.name = item.name;
                    if (item.photo) {
                        try {
                            const result = await adapter.post('files/base64', { data: item.photo, file_name: `new-item-${orderId}-${Date.now()}-${i + 1}.jpg`, file_type: 'image', content_type: 'image/jpeg' });
                            const id = isQueuedAck(result) ? undefined : (((result as { data?: { id?: string } })?.data ?? result) as { id?: string })?.id;
                            if (id) row.photo = id;
                        } catch {
                            // The item still goes, without its photo.
                        }
                    }
                    newItems.push(row);
                }
                const body: Record<string, unknown> = { ...placeBody(input.place), role: input.role };
                if (input.items.length) body.items = input.items;
                if (newItems.length) body.new_items = newItems;
                if (input.customerId) body.customer = input.customerId;
                if (input.note?.trim()) body.note = input.note.trim();
                if (input.afterStopId) body.after_stop_id = input.afterStopId;
                if (input.manifestId) body.manifest_hint = input.manifestId;
                const result = await adapter.post(`orders/${orderId}/waypoint-requests`, body);
                if (isQueuedAck(result)) return { kind: 'queued' };
                const raw = result as { data?: ManifestRecord; added?: Record<string, unknown>; pending?: boolean; request_id?: string; manifest_id?: string; why?: string } & ManifestRecord;
                if (raw?.pending) return { kind: 'pending', requestId: raw.request_id, manifestId: raw.manifest_id, why: raw.why ?? null, at: new Date().toISOString() };
                const manifest = (raw?.data ?? raw) as ManifestRecord;
                if (manifest?.id && Array.isArray(manifest.stops)) manifestStore.upsert({ ...manifest, stops: manifest.stops });
                const added = (raw?.added ?? {}) as Record<string, unknown>;
                return {
                    kind: 'added',
                    stopId: added.stop_id as string | undefined,
                    sequence: typeof added.sequence === 'number' ? added.sequence : undefined,
                    afterStopId: (added.after_stop_id as string) ?? null,
                    addedDurationS: typeof added.added_duration_s === 'number' ? added.added_duration_s : null,
                    finishAt: (added.finish_at as string) ?? null,
                    wasFinishAt: (added.was_finish_at as string) ?? null,
                };
            } catch (err) {
                const e = err as ApiError;
                if (e?.status === 403 || e?.status === 422 || e?.status === 409) {
                    return { kind: 'refused', code: e.code, message: e.message, stopId: ((e.data as Record<string, unknown> | undefined)?.stop_id as string) ?? null };
                }
                return { kind: 'failed' };
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, orderId]
    );

    return { add, isSaving };
}

/** Take back a request dispatch has not answered yet. */
export function useWithdrawRequest() {
    const { adapter } = useFleetbase();
    const [isWithdrawing, setIsWithdrawing] = useState(false);
    const withdraw = useCallback(
        async (manifestId: string | undefined, requestId: string | undefined): Promise<'withdrawn' | 'queued' | 'decided' | 'failed'> => {
            if (!manifestId || !requestId) return 'failed';
            setIsWithdrawing(true);
            try {
                const result = await adapter.delete(`manifests/${manifestId}/proposals/${requestId}`);
                if (isQueuedAck(result)) return 'queued';
                const row = unwrap(result) as ManifestRecord;
                if (row?.id && Array.isArray(row.stops)) manifestStore.upsert({ ...row, stops: row.stops });
                return 'withdrawn';
            } catch (err) {
                return (err as ApiError)?.status === 409 ? 'decided' : 'failed';
            } finally {
                setIsWithdrawing(false);
            }
        },
        [adapter]
    );
    return { withdraw, isWithdrawing };
}

/** A waypoint the driver added to one of their orders at once: theirs to take off again until they arrive. */
export function isDriversOrderWaypoint(stop?: Pick<ManifestStopRecord, 'order' | 'added_by' | 'meta'> | null): boolean {
    return Boolean(stop?.order?.id && stop.added_by === 'driver' && (stop.meta as { driver_added?: boolean } | null | undefined)?.driver_added);
}
