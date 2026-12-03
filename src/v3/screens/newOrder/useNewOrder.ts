/**
 * The server side of a new order (FleetOps DriverOrders, 0.7.4+):
 *
 *   GET  /v1/order-configs              the order types, with their proof steps and fields
 *   POST /v1/navigator/order-preview    road distance and time; `optimise` for Best order
 *   POST /v1/orders                     create (queued without signal; Idempotency-Key)
 *
 * Refusals the form answers (s227): 403 `driver_create_not_allowed` (not allowed now),
 * 409 `possible_duplicate` with the order it looks like, 422 `cash_over_limit`,
 * `order_type_needs_fields`, `order_type_not_allowed`.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { isQueuedAck, mutationQueue, useFleetbase, useQueue } from '../../api';
import type { ApiError } from '../../api/NavigatorAdapter';
import { orderStore } from '../../data';
import { haversineM } from '../../data/routeGeo';
import type { DriverCreateOrderSettings } from '../../data/useNavigatorSettings';
import { bodyOf, draftStore, type DraftPlace, type NewOrderDraft, type OrderType } from './model';

function unwrap(raw: unknown): unknown {
    return (raw as { data?: unknown })?.data ?? raw;
}

/* -- Drafts -------------------------------------------------------------------------------- */

export function useDrafts(): NewOrderDraft[] {
    return useSyncExternalStore(draftStore.subscribe, draftStore.all, draftStore.all);
}

/* -- Order types --------------------------------------------------------------------------- */

let typesCache: OrderType[] | null = null;

/**
 * The order types the driver may use, the first being the default: the organisation's
 * choice, or its default type (`system:order-config:transport`) when it chose none.
 */
export function useOrderTypes(options?: DriverCreateOrderSettings) {
    const { adapter } = useFleetbase();
    const [all, setAll] = useState<OrderType[] | null>(typesCache);
    const [failed, setFailed] = useState(false);

    const load = useCallback(() => {
        setFailed(false);
        adapter
            .get('order-configs', { limit: 50 })
            .then((raw) => {
                const rows = unwrap(raw);
                const list = (Array.isArray(rows) ? rows : []) as OrderType[];
                typesCache = list;
                setAll(list);
            })
            .catch(() => setFailed(true));
    }, [adapter]);

    useEffect(() => {
        load();
    }, [load]);

    const types = useMemo<OrderType[]>(() => {
        if (!all) return [];
        const allowed = options?.orderTypes ?? [];
        if (allowed.length) {
            return allowed.map((a) => all.find((c) => c.id === a.id) ?? ({ id: a.id, key: a.key, name: a.name, flow: [] } as OrderType));
        }
        const fallback = all.find((c) => c.namespace === 'system:order-config:transport') ?? all.find((c) => c.key === 'transport');
        return fallback ? [fallback] : [];
    }, [all, options?.orderTypes]);

    return { types, isLoading: all === null && !failed, failed, retry: load };
}

/* -- Route preview ------------------------------------------------------------------------- */

export interface RoutePreview {
    distanceM: number;
    durationS?: number | null;
    measured: 'road' | 'straight_line' | 'phone';
}

/** Distance and time through the waypoints in their order: the routing engine with signal, a straight line without. */
export function useRoutePreview(points: DraftPlace[], online: boolean): RoutePreview | null {
    const { adapter } = useFleetbase();
    const key = points.map((p) => `${p.latitude.toFixed(5)},${p.longitude.toFixed(5)}`).join('|');
    const [server, setServer] = useState<{ key: string; preview: RoutePreview } | null>(null);
    const seq = useRef(0);

    useEffect(() => {
        if (!online || points.length < 2) return undefined;
        const mine = ++seq.current;
        const timer = setTimeout(() => {
            adapter
                .post('navigator/order-preview', { points: points.map((p) => ({ latitude: p.latitude, longitude: p.longitude })) })
                .then((raw) => {
                    if (mine !== seq.current || isQueuedAck(raw)) return;
                    const row = unwrap(raw) as Record<string, unknown>;
                    if (typeof row?.distance_m !== 'number') return;
                    setServer({ key, preview: { distanceM: row.distance_m, durationS: typeof row.duration_s === 'number' ? row.duration_s : null, measured: row.measured === 'road' ? 'road' : 'straight_line' } });
                })
                .catch(() => undefined);
        }, 400);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [adapter, key, online]);

    if (points.length < 2) return null;
    if (server?.key === key) return server.preview;
    let distanceM = 0;
    for (let i = 1; i < points.length; i += 1) distanceM += haversineM(points[i - 1], points[i]);
    return { distanceM: Math.round(distanceM), durationS: null, measured: 'phone' };
}

/** Best order: the routing engine's quickest order, the pickup kept first. Null when it could not be asked. */
export function useBestOrder() {
    const { adapter } = useFleetbase();
    const [isSolving, setIsSolving] = useState(false);
    const solve = useCallback(
        async (points: DraftPlace[]): Promise<number[] | null> => {
            if (points.length < 3) return null;
            setIsSolving(true);
            try {
                const raw = await adapter.post('navigator/order-preview', { optimise: true, points: points.map((p) => ({ latitude: p.latitude, longitude: p.longitude })) });
                const row = unwrap(raw) as { order?: unknown };
                return Array.isArray(row?.order) && row.order.length === points.length ? (row.order as number[]) : null;
            } catch {
                return null;
            } finally {
                setIsSolving(false);
            }
        },
        [adapter]
    );
    return { solve, isSolving };
}

/* -- Create -------------------------------------------------------------------------------- */

export interface Duplicate {
    id: string;
    trackingNumber?: string | null;
    customerName?: string | null;
    dropoffName?: string | null;
}

export interface Placed {
    manifestId?: string | null;
    stopId?: string | null;
    position?: number | null;
    stopCount?: number | null;
    eta?: string | null;
    day?: string | null;
    review: boolean;
    trackingTextSent: boolean;
}

export type CreateOutcome =
    | { kind: 'created'; orderId: string; trackingNumber?: string | null; placed: Placed }
    /** Saved on the phone; sent with signal. */
    | { kind: 'queued' }
    | { kind: 'duplicate'; duplicate: Duplicate }
    | { kind: 'notAllowed' }
    | { kind: 'cashLimit'; limit?: number | null; currency?: string | null }
    | { kind: 'needsFields'; fields: { name: string; label: string }[] }
    | { kind: 'refused'; message?: string }
    | { kind: 'failed' };

export function useCreateOrder() {
    const { adapter } = useFleetbase();
    const [isCreating, setIsCreating] = useState(false);
    const busy = useRef(false);

    const create = useCallback(
        async (draft: NewOrderDraft, options: { currency?: string; confirmDuplicate?: boolean; textTrackingAllowed?: boolean }): Promise<CreateOutcome> => {
            if (busy.current) return { kind: 'failed' };
            busy.current = true;
            setIsCreating(true);
            try {
                const result = await adapter.post('orders', bodyOf(draft, options));
                if (isQueuedAck(result)) {
                    draftStore.save({ ...draft, queueId: result.id });
                    return { kind: 'queued' };
                }
                const row = unwrap(result) as Record<string, unknown> & { driver_order?: Record<string, unknown> };
                const placedRaw = (row?.driver_order ?? (result as { driver_order?: Record<string, unknown> })?.driver_order ?? {}) as Record<string, unknown>;
                const orderId = String(row?.id ?? '');
                if (orderId) {
                    orderStore.upsert(row as never);
                    draftStore.remove(draft.id);
                }
                const tracking = row?.tracking_number as { tracking_number?: string } | string | undefined;
                return {
                    kind: 'created',
                    orderId,
                    trackingNumber: typeof tracking === 'string' ? tracking : (tracking?.tracking_number ?? null),
                    placed: {
                        manifestId: (placedRaw.manifest_id as string) ?? null,
                        stopId: (placedRaw.stop_id as string) ?? null,
                        position: typeof placedRaw.position === 'number' ? placedRaw.position : null,
                        stopCount: typeof placedRaw.stop_count === 'number' ? placedRaw.stop_count : null,
                        eta: (placedRaw.eta as string) ?? null,
                        day: (placedRaw.day as string) ?? null,
                        review: placedRaw.review === true,
                        trackingTextSent: placedRaw.tracking_text_sent === true,
                    },
                };
            } catch (err) {
                const e = err as ApiError;
                const data = (e?.data ?? {}) as Record<string, unknown>;
                if (e?.code === 'driver_create_not_allowed') return { kind: 'notAllowed' };
                if (e?.code === 'possible_duplicate') {
                    const d = (data.duplicate ?? {}) as Record<string, unknown>;
                    return { kind: 'duplicate', duplicate: { id: String(d.id ?? ''), trackingNumber: (d.tracking_number as string) ?? null, customerName: (d.customer_name as string) ?? null, dropoffName: (d.dropoff_name as string) ?? null } };
                }
                if (e?.code === 'cash_over_limit') return { kind: 'cashLimit', limit: typeof data.limit === 'number' ? data.limit : null, currency: (data.currency as string) ?? null };
                if (e?.code === 'order_type_needs_fields') return { kind: 'needsFields', fields: Array.isArray(data.fields) ? (data.fields as { name: string; label: string }[]) : [] };
                if (typeof e?.status === 'number' && e.status >= 400 && e.status < 500) return { kind: 'refused', message: e.message };
                return { kind: 'failed' };
            } finally {
                busy.current = false;
                setIsCreating(false);
            }
        },
        [adapter]
    );

    return { create, isCreating };
}

/* -- Orders saved offline ------------------------------------------------------------------ */

/**
 * The creates waiting in the queue, and how far sending them has got ("Sending 2 orders
 * you made offline · 1 of 2"). A draft whose create has been sent is let go, and the
 * driver's orders are read again so the new one shows.
 */
export function useQueuedOrders() {
    const snapshot = useQueue();
    const items = useMemo(() => snapshot.items.filter((item) => item.method === 'POST' && item.path.replace(/^\/+/, '') === 'orders'), [snapshot.items]);
    const pending = items.filter((item) => item.status !== 'failed');
    const failed = items.filter((item) => item.status === 'failed');

    // How many were waiting when this sending began, for "1 of 2".
    const batch = useRef(0);
    if (!pending.length) batch.current = 0;
    else if (pending.length > batch.current) batch.current = pending.length;
    const sending = snapshot.isFlushing && pending.length > 0;
    const index = Math.min(batch.current, batch.current - pending.length + 1);

    const seen = useRef<Set<string>>(new Set());
    useEffect(() => {
        const now = new Set(items.map((item) => item.id));
        const gone = [...seen.current].filter((id) => !now.has(id));
        seen.current = now;
        if (!gone.length) return;
        for (const draft of draftStore.all()) {
            if (draft.queueId && gone.includes(draft.queueId)) draftStore.remove(draft.id);
        }
    }, [items]);

    return { pending: pending.length, failed: failed.length, sending, index, total: batch.current, discard: (id: string) => mutationQueue.discard(id) };
}

/* -- The pickup where the driver is --------------------------------------------------------- */

/** "Here": the organisation's own place the driver is at (within 80 m) when there is one, else the point. */
export function hereOf(position: { latitude: number; longitude: number } | null, nearby: DraftPlace[]): DraftPlace | null {
    if (!position) return null;
    const at = nearby.find((p) => haversineM(position, p) <= 80);
    return at ? { ...at, source: 'here' } : { latitude: position.latitude, longitude: position.longitude, source: 'here' };
}
