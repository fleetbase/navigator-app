/**
 * Manifests — R1 frames s02/s03, R2 frames B1–B3, C4, C6.
 *
 * What the driver-facing API carries, verified in `routes.php` at v0.6.65:
 *
 *   GET   /v1/drivers/{id}/manifests      list, no stops, newest date first;
 *                                         `ensure=today` builds today's from the driver's
 *                                         orders when it has not been yet (FleetOps 0.7.4+;
 *                                         an older server ignores it)
 *   GET   /v1/manifests/{id}              with stops in driving order, place inline
 *   PATCH /v1/manifest-stops/{id}         { status: arrived|completed|skipped, meta? }
 *   POST  /v1/manifests/{id}/optimize     { latitude?, longitude? } — applies at once
 *   POST  /v1/manifests/{id}/optimize?dry_run=1   the server's proposal, nothing stored
 *                                         (FleetOps 0.7.4+; an older server applies at once)
 *   POST  /v1/manifests/{id}/sequence     { stop_ids, revision, source, proposal_token? }
 *                                         409 `revision_changed` when the route moved on
 *
 * A stop update is queueable: arriving in a basement is exactly the mutation
 * the queue exists for, and the status is reflected locally so the driver can
 * carry on. Optimise is **not** queueable — it re-sequences from a position,
 * and replaying that an hour later from wherever the driver was then would
 * reorder a route nobody asked to reorder.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFleetbase, isQueuedAck, useQueue, mutationQueue } from '../api';
import { ApiError } from '../api/NavigatorAdapter';
import { useLiveRefresh } from '../realtime/liveRefresh';
import { dayKey } from './orderStore';
import {
    manifestStore,
    ManifestStore,
    type ManifestRecord,
    type ManifestStopRecord,
    type ManifestStopStatus,
} from './manifestStore';
import { isStopDone, type LatLng } from './routeGeo';
import { isNotDispatchedError, stopAwaitsDispatch } from './dispatchGate';

export type ManifestLoadState = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

function unwrap(raw: unknown): unknown {
    return (raw as { data?: unknown })?.data ?? raw;
}

function rowsOf(raw: unknown): unknown[] {
    const body = unwrap(raw);
    return Array.isArray(body) ? body : [];
}

/* -- Selectors ------------------------------------------------------------ */

function useStoreSelector<T>(store: ManifestStore, select: (s: ManifestStore) => T): T {
    const getSnapshot = useCallback(() => select(store), [store, select]);
    return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}

export function useAllManifests(store: ManifestStore = manifestStore): ManifestRecord[] {
    return useStoreSelector(store, useCallback((s: ManifestStore) => s.all(), []));
}

export function useManifestRecord(id: string | undefined, store: ManifestStore = manifestStore): ManifestRecord | undefined {
    return useStoreSelector(store, useCallback((s: ManifestStore) => (id ? s.get(id) : undefined), [id]));
}

export function useManifestStop(
    manifestId: string | undefined,
    stopId: string | undefined,
    store: ManifestStore = manifestStore
): ManifestStopRecord | undefined {
    return useStoreSelector(
        store,
        useCallback((s: ManifestStore) => (manifestId && stopId ? s.stop(manifestId, stopId) : undefined), [manifestId, stopId])
    );
}

/* -- Derivations ---------------------------------------------------------- */

/**
 * `scheduled_date` is a date cast, serialised as midnight UTC. Reading it back
 * through `Date` in a negative-offset timezone lands on the evening before, so
 * the day is taken from the string when it is there to take.
 */
export function scheduledDayOf(manifest?: Pick<ManifestRecord, 'scheduled_date'> | null): string | undefined {
    const raw = manifest?.scheduled_date;
    if (!raw) return undefined;
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(raw));
    return m ? m[1] : dayKey(String(raw));
}

export type ManifestBucket = 'today' | 'upcoming' | 'past';

/**
 * Today, upcoming, past — R2 B1's three segments. A manifest still in progress
 * belongs to today whatever its date says: yesterday's unfinished route is the
 * one the driver is on.
 */
export function bucketOf(manifest: ManifestRecord, today: string = dayKey()): ManifestBucket {
    if (manifest.status === 'in_progress') return 'today';
    const day = scheduledDayOf(manifest);
    if (!day || day === today) return 'today';
    return day > today ? 'upcoming' : 'past';
}

export function groupManifests(manifests: ManifestRecord[], today: string = dayKey()): Record<ManifestBucket, ManifestRecord[]> {
    const groups: Record<ManifestBucket, ManifestRecord[]> = { today: [], upcoming: [], past: [] };
    for (const m of manifests) groups[bucketOf(m, today)].push(m);
    // Today and upcoming read forwards in time; past reads backwards.
    const asc = (a: ManifestRecord, b: ManifestRecord) => String(a.scheduled_date ?? '').localeCompare(String(b.scheduled_date ?? ''));
    groups.today.sort(asc);
    groups.upcoming.sort(asc);
    groups.past.sort((a, b) => asc(b, a));
    return groups;
}

/** The stop the driver is at or heading to: an arrived one, else the first pending. */
export function currentManifestStop(stops: ManifestStopRecord[]): ManifestStopRecord | undefined {
    return stops.find((s) => s.status === 'arrived') ?? stops.find((s) => !isStopDone(s) && s.status !== 'arrived');
}

export interface ManifestProgress {
    total: number;
    completed: number;
    pending: number;
    /** Index into the ordered stops of the current stop, for the progress bar. */
    currentIndex?: number;
}

/**
 * Counts from the stops when they are loaded, since an optimistic local
 * update changes them; from the manifest's own counters otherwise.
 */
export function manifestProgress(manifest?: ManifestRecord | null): ManifestProgress {
    const stops = manifest?.stops;
    if (stops?.length) {
        const completed = stops.filter(isStopDone).length;
        const current = currentManifestStop(stops);
        return {
            total: stops.length,
            completed,
            pending: stops.length - completed,
            currentIndex: current ? stops.indexOf(current) : undefined,
        };
    }
    const total = Number(manifest?.stop_count ?? 0) || 0;
    const completed = Number(manifest?.completed_stops ?? 0) || 0;
    return { total, completed, pending: Math.max(0, total - completed) };
}

/* -- Queries -------------------------------------------------------------- */

export function useManifests(driverId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const [state, setState] = useState<ManifestLoadState>('idle');
    const [error, setError] = useState<ApiError | null>(null);
    const inFlight = useRef(false);
    const loaded = useRef(false);

    const load = useCallback(
        async (mode: 'loading' | 'refreshing' = 'loading') => {
            if (!driverId || inFlight.current) return;
            inFlight.current = true;
            setState(mode);
            setError(null);
            try {
                // Every driver-day has a manifest: today's is made sure of on each read.
                const raw = await adapter.get(`drivers/${driverId}/manifests`, { limit: 30, ensure: 'today' });
                manifestStore.upsertMany(rowsOf(raw) as ManifestRecord[]);
                loaded.current = true;
                setState('ready');
            } catch (err) {
                setError(err as ApiError);
                setState('error');
            } finally {
                inFlight.current = false;
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [adapter, driverId, reloadToken]
    );

    const revision = useLiveRefresh();
    useEffect(() => {
        void load(loaded.current ? 'refreshing' : 'loading');
    }, [load, revision]);

    const manifests = useAllManifests();

    return {
        manifests,
        state,
        error,
        isLoading: state === 'loading' && !manifests.length,
        isRefreshing: state === 'refreshing',
        failed: state === 'error',
        refresh: useCallback(() => load('refreshing'), [load]),
        retry: useCallback(() => load('loading'), [load]),
    };
}

export function useManifest(manifestId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const [state, setState] = useState<ManifestLoadState>('idle');
    const [error, setError] = useState<ApiError | null>(null);
    const inFlight = useRef(false);
    const loaded = useRef(false);

    const load = useCallback(
        async (mode: 'loading' | 'refreshing' = 'loading') => {
            if (!manifestId || inFlight.current) return;
            inFlight.current = true;
            setState(mode);
            setError(null);
            try {
                const raw = unwrap(await adapter.get(`manifests/${manifestId}`)) as ManifestRecord;
                if (raw?.id) manifestStore.upsert({ ...raw, stops: raw.stops ?? [] });
                loaded.current = true;
                setState('ready');
            } catch (err) {
                setError(err as ApiError);
                setState('error');
            } finally {
                inFlight.current = false;
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [adapter, manifestId, reloadToken]
    );

    const revision = useLiveRefresh();
    useEffect(() => {
        void load(loaded.current ? 'refreshing' : 'loading');
    }, [load, revision]);

    const manifest = useManifestRecord(manifestId);

    return {
        manifest,
        /** The server's revision of the stops, for a change that must not overwrite a newer one. */
        revision: typeof manifest?.revision === 'number' ? manifest.revision : undefined,
        stops: manifest?.stops ?? [],
        state,
        error,
        isLoading: state === 'loading' && !manifest?.stops,
        isRefreshing: state === 'refreshing',
        failed: state === 'error',
        refresh: useCallback(() => load('refreshing'), [load]),
        retry: useCallback(() => load('loading'), [load]),
    };
}

/* -- Mutations ------------------------------------------------------------ */

/** `not-dispatched`: the stop's order still waits for dispatch (data/dispatchGate); nothing was sent. */
export type StopUpdateOutcome = 'sent' | 'queued' | 'failed' | 'not-dispatched';

export interface StopUpdateInput {
    status: ManifestStopStatus;
    /** Written to the stop's `meta` — the arrival position, a skip reason. */
    meta?: Record<string, unknown>;
}

/**
 * Arrive, complete or skip a stop. Queued updates are reflected locally so the
 * route keeps moving; the server's row replaces the reflection when it lands.
 */
export function useStopUpdate(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const update = useCallback(
        async (stop: ManifestStopRecord, input: StopUpdateInput): Promise<StopUpdateOutcome> => {
            if (!manifestId) return 'failed';
            // Nothing is done at an order's waypoint before the order is dispatched (the server refuses it too).
            if (stopAwaitsDispatch(stop)) return 'not-dispatched';
            setIsSaving(true);
            setError(null);
            try {
                const body: Record<string, unknown> = { status: input.status };
                if (input.meta) body.meta = { ...(stop.meta ?? {}), ...input.meta };
                const result = await adapter.patch(`manifest-stops/${stop.id}`, body);
                if (isQueuedAck(result)) {
                    manifestStore.updateStop(manifestId, stop.id, {
                        status: input.status,
                        ...(input.status === 'arrived' ? { actual_arrival: new Date().toISOString() } : {}),
                        ...(input.meta ? { meta: body.meta as Record<string, unknown> } : {}),
                    });
                    return 'queued';
                }
                const row = unwrap(result) as ManifestStopRecord;
                manifestStore.updateStop(manifestId, stop.id, row?.id ? row : { status: input.status });
                return 'sent';
            } catch (err) {
                setError((err as Error).message);
                return isNotDispatchedError(err) ? 'not-dispatched' : 'failed';
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, manifestId]
    );

    return { update, isSaving, error };
}

export type OptimiseOutcome = 'applied' | 'failed';

/**
 * Applies the server's own re-sequence. The preview the driver confirmed was
 * computed locally with the same heuristic; the server's answer is what is
 * stored, and it replaces the manifest wholesale.
 */
export function useOptimiseManifest(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isApplying, setIsApplying] = useState(false);
    const [error, setError] = useState<ApiError | null>(null);

    const apply = useCallback(
        async (from?: LatLng | null): Promise<OptimiseOutcome> => {
            if (!manifestId) return 'failed';
            setIsApplying(true);
            setError(null);
            try {
                const body = from ? { latitude: from.latitude, longitude: from.longitude } : {};
                const raw = unwrap(await adapter.post(`manifests/${manifestId}/optimize`, body)) as ManifestRecord;
                if (raw?.id) manifestStore.upsert({ ...raw, stops: raw.stops ?? [] });
                return 'applied';
            } catch (err) {
                setError(err as ApiError);
                return 'failed';
            } finally {
                setIsApplying(false);
            }
        },
        [adapter, manifestId]
    );

    return { apply, isApplying, error };
}

/* -- Optimise with preview (FleetOps 0.7.4+) --------------------------------- */

/** Road distance, drive time and finish of one order of the waypoints still to do. */
export interface RouteSummary {
    distance_m?: number | null;
    duration_s?: number | null;
    finish_at?: string | null;
    windows_missed?: number | null;
    /** `road` from the routing engine; `matrix` and `straight_line` are estimates. */
    measured?: 'road' | 'matrix' | 'straight_line' | string | null;
    provider?: string | null;
}

export interface ProposedStop {
    id: string;
    from_sequence?: number | null;
    to_sequence: number;
    eta?: string | null;
    window_start?: string | null;
    window_end?: string | null;
    /** Null when the waypoint has no window. */
    window_ok?: boolean | null;
    /** Arrived or locked: it does not move. */
    locked?: boolean;
    status?: string;
}

export interface RouteViolation {
    type: 'time_window' | 'shift_end' | 'precedence' | string;
    stop_id?: string;
    eta?: string;
    window_end?: string;
    late_s?: number;
    finish_at?: string;
    shift_end?: string;
    over_s?: number;
}

/** The server's proposal (`POST manifests/{id}/optimize?dry_run=1`). Nothing is stored until it is applied. */
export interface OptimiseProposal {
    revision: number;
    proposal_token?: string | null;
    /** `vroom` or `builtin`. */
    engine: string;
    /** The matrix the solver worked on: valhalla, osrm, google, or `haversine` (straight line). */
    matrix?: string | null;
    fallback_reason?: string | null;
    unchanged: boolean;
    moved: number;
    before: RouteSummary;
    after: RouteSummary;
    stops: ProposedStop[];
    violations: RouteViolation[];
    unassignable: { stop_id: string; reason: string }[];
    shift_end?: string | null;
    warnings?: string[];
}

export type PlanOutcome =
    | { kind: 'proposal'; proposal: OptimiseProposal }
    /** An older server applied its own optimise on the spot; the route now shows what it stored. */
    | { kind: 'applied' }
    | { kind: 'failed'; error: ApiError };

/**
 * Ask the server for a better order without changing anything. Not queueable:
 * the proposal is worked out from where the driver is now, and is only worth
 * anything while they are looking at it (the adapter never queues optimise).
 */
export function usePlanOptimise(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [proposal, setProposal] = useState<OptimiseProposal | null>(null);
    const [isPlanning, setIsPlanning] = useState(false);
    const [error, setError] = useState<ApiError | null>(null);

    const plan = useCallback(
        async (from?: LatLng | null, objective: 'time' | 'distance' = 'time'): Promise<PlanOutcome> => {
            if (!manifestId) return { kind: 'failed', error: new ApiError('No route') };
            setIsPlanning(true);
            setError(null);
            try {
                const body: Record<string, unknown> = { objective };
                if (from) {
                    body.latitude = from.latitude;
                    body.longitude = from.longitude;
                }
                const raw = unwrap(await adapter.post(`manifests/${manifestId}/optimize?dry_run=1`, body)) as OptimiseProposal & ManifestRecord;
                if (raw && typeof (raw as OptimiseProposal).engine === 'string' && Array.isArray((raw as OptimiseProposal).stops)) {
                    setProposal(raw);
                    return { kind: 'proposal', proposal: raw };
                }
                // A server from before the preview ignores dry_run and answers with the manifest it re-ordered.
                if (raw?.id) manifestStore.upsert({ ...raw, stops: raw.stops ?? [] });
                setProposal(null);
                return { kind: 'applied' };
            } catch (err) {
                setError(err as ApiError);
                return { kind: 'failed', error: err as ApiError };
            } finally {
                setIsPlanning(false);
            }
        },
        [adapter, manifestId]
    );

    return { plan, proposal, isPlanning, error, clear: useCallback(() => setProposal(null), []) };
}

export type ResequenceOutcome =
    | 'applied'
    /** Saved on the phone with its revision; sent with signal. */
    | 'queued'
    /** The organisation holds drivers' route changes for dispatch to approve. */
    | 'pending'
    /** The route changed since (409): it has been read again. */
    | 'conflict'
    | 'failed';

export interface ResequenceInput {
    /** Every waypoint still to do, in the new order. */
    stopIds: string[];
    revision: number;
    source: 'optimise' | 'manual';
    proposalToken?: string | null;
    from?: LatLng | null;
}

/** The stops in the given order, renumbered after the ones already done. */
function reorderLocally(stops: ManifestStopRecord[], stopIds: string[]): ManifestStopRecord[] {
    const byId = new Map(stops.map((s) => [s.id, s]));
    const done = stops.filter((s) => isStopDone(s) && !stopIds.includes(s.id));
    const rest = stopIds.map((id) => byId.get(id)).filter(Boolean) as ManifestStopRecord[];
    const left = stops.filter((s) => !done.includes(s) && !rest.includes(s));
    return [...done, ...rest, ...left].map((s, i) => ({ ...s, sequence: i + 1 }));
}

/**
 * Store a new order for the waypoints still to do (`POST manifests/{id}/sequence`).
 * Queueable: it carries the revision it was made against, so a change replayed
 * after dispatch moved the route is refused (409) instead of overwriting it. A 409
 * read now reads the route again and says so.
 */
export function useResequence(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<ApiError | null>(null);
    const [conflict, setConflict] = useState(false);

    const refetch = useCallback(async () => {
        if (!manifestId) return;
        try {
            const raw = unwrap(await adapter.get(`manifests/${manifestId}`)) as ManifestRecord;
            if (raw?.id) manifestStore.upsert({ ...raw, stops: raw.stops ?? [] });
        } catch {
            // The route shown stays until the next read.
        }
    }, [adapter, manifestId]);

    const resequence = useCallback(
        async (input: ResequenceInput): Promise<ResequenceOutcome> => {
            if (!manifestId) return 'failed';
            setIsSaving(true);
            setError(null);
            setConflict(false);
            try {
                const body: Record<string, unknown> = { stop_ids: input.stopIds, revision: input.revision, source: input.source };
                if (input.proposalToken) body.proposal_token = input.proposalToken;
                if (input.from) {
                    body.latitude = input.from.latitude;
                    body.longitude = input.from.longitude;
                }
                const result = await adapter.post(`manifests/${manifestId}/sequence`, body);
                if (isQueuedAck(result)) {
                    // Shown in the new order now; the server's answer replaces it when it lands.
                    const manifest = manifestStore.get(manifestId);
                    if (manifest?.stops) manifestStore.upsert({ ...manifest, stops: reorderLocally(manifest.stops, input.stopIds) });
                    return 'queued';
                }
                const raw = unwrap(result) as ManifestRecord & { pending?: boolean };
                if (raw?.pending) return 'pending';
                if (raw?.id) manifestStore.upsert({ ...raw, stops: raw.stops ?? [] });
                return 'applied';
            } catch (err) {
                const e = err as ApiError;
                setError(e);
                if (e?.status === 409) {
                    setConflict(true);
                    await refetch();
                    return 'conflict';
                }
                return 'failed';
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, manifestId, refetch]
    );

    return { resequence, isSaving, error, conflict, clearConflict: useCallback(() => setConflict(false), []) };
}

/**
 * A new waypoint order saved on the phone and refused when it was sent, because
 * the route had changed since (409). The route is read again and the screen says
 * "Dispatch changed your route" until it is dismissed.
 */
export function useQueuedResequenceConflict(manifestId?: string): { conflict: boolean; dismiss: () => void } {
    const snapshot = useQueue();
    const { adapter } = useFleetbase();
    const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
    // A pin ("Do this one next") on one of this route's waypoints, refused the same way, counts too.
    const stopIds = new Set((manifestId ? manifestStore.get(manifestId)?.stops ?? [] : []).map((s) => `manifest-stops/${s.id}`));
    const refused = manifestId
        ? snapshot.items.find(
              (item) =>
                  item.status === 'failed' &&
                  item.lastStatus === 409 &&
                  (item.path === `manifests/${manifestId}/sequence` || (item.method === 'POST' && stopIds.has(item.path))) &&
                  !dismissed.has(item.id)
          )
        : undefined;

    const refusedId = refused?.id;
    useEffect(() => {
        if (!refusedId || !manifestId) return;
        adapter
            .get(`manifests/${manifestId}`)
            .then((raw) => {
                const row = unwrap(raw) as ManifestRecord;
                if (row?.id) manifestStore.upsert({ ...row, stops: row.stops ?? [] });
            })
            .catch(() => undefined);
    }, [adapter, manifestId, refusedId]);

    return {
        conflict: Boolean(refused),
        dismiss: useCallback(() => {
            if (!refusedId) return;
            // The refused change is dropped from the queue: it was made against a route that no longer exists.
            mutationQueue.discard(refusedId);
            setDismissed((prev) => new Set(prev).add(refusedId));
        }, [refusedId]),
    };
}
