/**
 * Stops of the driver's own on today's route: fuel, a break, the depot, another place
 * (route optimisation phase 3). Waypoints on an order: data/useAddWaypoint.
 *
 *   GET    /v1/navigator/places/search?query=&near=lat,lng   places to pick: the organisation's
 *                                                            own (no customer's) and the geocoder's
 *   POST   /v1/manifests/{id}/stops?dry_run=1                where it would fit, nothing stored
 *   POST   /v1/manifests/{id}/stops                          add it (`position: 'best'`)
 *   DELETE /v1/manifest-stops/{id}                           take one the driver added off
 *
 * Adding and removing queue without signal. A stop saved on the phone is shown on the route
 * from the queue itself ("Saved on phone"), where the phone estimates it fits, until it is
 * sent; the route is then read again so the server's own stop replaces it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFleetbase, useQueue, isQueuedAck, mutationQueue } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { manifestStore, type ManifestRecord, type ManifestStopRecord } from './manifestStore';
import { coordsOfStop, haversineM, isStopDone, type LatLng } from './routeGeo';

export type StopKind = 'fuel' | 'break' | 'depot' | 'custom';

export const STOP_KINDS: StopKind[] = ['fuel', 'break', 'depot', 'custom'];

/** Where a new stop is: a place from the search, or a point (the driver's position, a geocoded address). */
export interface StopPlace {
    /** A saved place's id; absent for a point. */
    id?: string | null;
    name?: string | null;
    address?: string | null;
    latitude: number;
    longitude: number;
    distanceM?: number | null;
    source?: 'saved' | 'geocoded' | 'here';
}

export interface StopFit {
    /** Among the waypoints still to do, 0 first. */
    position: number;
    afterStopId?: string | null;
    afterName?: string | null;
    addedDurationS?: number | null;
    addedDistanceM?: number | null;
    /** `road` from the routing engine; `straight_line` (server) or `phone` (worked out here, no signal) are estimates. */
    measured?: string | null;
}

function unwrap(raw: unknown): unknown {
    return (raw as { data?: unknown })?.data ?? raw;
}

/** A stop of no order the driver put on the route themselves: the only kind they may take off. */
export function isOwnStop(stop?: Pick<ManifestStopRecord, 'order' | 'added_by'> | null): boolean {
    return Boolean(stop && !stop.order?.id && stop.added_by === 'driver');
}

/** A stop of no order, by what the server says it is. */
export function stopKindOf(stop?: Pick<ManifestStopRecord, 'kind' | 'order'> | null): StopKind | undefined {
    const kind = stop?.order?.id ? undefined : stop?.kind;
    return kind === 'fuel' || kind === 'break' || kind === 'depot' || kind === 'custom' ? kind : undefined;
}

/* -- Place search ------------------------------------------------------------------------ */

export function usePlaceSearch(query: string, near?: LatLng | null, enabled = true) {
    const { adapter } = useFleetbase();
    const [places, setPlaces] = useState<StopPlace[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [failed, setFailed] = useState(false);
    const nearKey = near ? `${near.latitude.toFixed(3)},${near.longitude.toFixed(3)}` : '';
    const seq = useRef(0);

    useEffect(() => {
        const text = query.trim();
        if (!enabled || (!text && !nearKey)) {
            setPlaces([]);
            setIsSearching(false);
            return undefined;
        }
        const mine = ++seq.current;
        setIsSearching(true);
        setFailed(false);
        const timer = setTimeout(() => {
            const params: Record<string, unknown> = { limit: 8 };
            if (text) params.query = text;
            if (nearKey) params.near = nearKey;
            adapter
                .get('navigator/places/search', params)
                .then((raw) => {
                    if (mine !== seq.current) return;
                    const rows = (unwrap(raw) as unknown[]) ?? [];
                    setPlaces(
                        (Array.isArray(rows) ? rows : [])
                            .map((row) => row as Record<string, unknown>)
                            .filter((row) => Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude)))
                            .map((row) => ({
                                id: typeof row.id === 'string' ? row.id : null,
                                name: typeof row.name === 'string' ? row.name : null,
                                address: typeof row.address === 'string' ? row.address : null,
                                latitude: Number(row.latitude),
                                longitude: Number(row.longitude),
                                distanceM: typeof row.distance_m === 'number' ? row.distance_m : null,
                                source: row.source === 'geocoded' ? 'geocoded' : 'saved',
                            }))
                    );
                })
                .catch(() => {
                    if (mine === seq.current) setFailed(true);
                })
                .finally(() => {
                    if (mine === seq.current) setIsSearching(false);
                });
        }, 300);
        return () => clearTimeout(timer);
    }, [adapter, enabled, nearKey, query]);

    return { places, isSearching, failed };
}

/** The addresses at a point on the map (a dropped pin), nearest first, from the organisation's geocoder. */
export function usePlaceReverse(point: LatLng | null, enabled = true) {
    const { adapter } = useFleetbase();
    const [places, setPlaces] = useState<StopPlace[]>([]);
    const [isLooking, setIsLooking] = useState(false);
    const [failed, setFailed] = useState(false);
    const key = point ? `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}` : '';
    const seq = useRef(0);

    useEffect(() => {
        if (!enabled || !key) {
            seq.current++;
            setPlaces([]);
            setIsLooking(false);
            return undefined;
        }
        const mine = ++seq.current;
        setIsLooking(true);
        setFailed(false);
        const timer = setTimeout(() => {
            adapter
                .get('navigator/places/reverse', { near: key, limit: 5 })
                .then((raw) => {
                    if (mine !== seq.current) return;
                    const rows = (unwrap(raw) as unknown[]) ?? [];
                    setPlaces(
                        (Array.isArray(rows) ? rows : [])
                            .map((row) => row as Record<string, unknown>)
                            .filter((row) => Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude)))
                            .map((row) => ({
                                id: null,
                                name: typeof row.name === 'string' ? row.name : null,
                                address: typeof row.address === 'string' ? row.address : null,
                                latitude: Number(row.latitude),
                                longitude: Number(row.longitude),
                                distanceM: typeof row.distance_m === 'number' ? row.distance_m : null,
                                source: 'geocoded' as const,
                            }))
                    );
                })
                .catch(() => {
                    if (mine === seq.current) {
                        setPlaces([]);
                        setFailed(true);
                    }
                })
                .finally(() => {
                    if (mine === seq.current) setIsLooking(false);
                });
        }, 150);
        return () => clearTimeout(timer);
    }, [adapter, enabled, key]);

    return { places, isLooking, failed };
}

/* -- Where it fits ----------------------------------------------------------------------- */

/** The waypoints still to do (not done, not the one the driver is at), in their order. */
function restOf(stops: ManifestStopRecord[]): ManifestStopRecord[] {
    return stops.filter((s) => !isStopDone(s) && s.status !== 'arrived');
}

/**
 * Where a stop fits on the phone, with no signal: the cheapest straight-line insertion,
 * never ahead of the waypoint the driver is at or one locked at the head of the route.
 */
export function fitOnPhone(stops: ManifestStopRecord[], point: LatLng, from?: LatLng | null): StopFit {
    const rest = restOf(stops);
    let first = 0;
    while (rest[first]?.locked) first += 1;
    const arrived = stops.find((s) => s.status === 'arrived');
    const origin = (arrived && coordsOfStop(arrived)) ?? from ?? undefined;
    const pointAt = (index: number): LatLng | undefined => {
        for (let i = index; i >= 0; i -= 1) {
            const p = coordsOfStop(rest[i]);
            if (p) return p;
        }
        return origin;
    };
    let best = { position: rest.length, cost: Number.POSITIVE_INFINITY };
    for (let position = first; position <= rest.length; position += 1) {
        const prev = position > 0 ? pointAt(position - 1) : origin;
        const next = rest.slice(position).map(coordsOfStop).find(Boolean);
        const cost = (prev ? haversineM(prev, point) : 0) + (next ? haversineM(point, next) - (prev ? haversineM(prev, next) : 0) : 0);
        if (cost < best.cost - 1e-6) best = { position, cost };
    }
    const after = best.position > 0 ? rest[best.position - 1] : arrived ?? [...stops].reverse().find(isStopDone);
    return {
        position: best.position,
        afterStopId: after?.id ?? null,
        afterName: after ? (after.place?.name as string | undefined) ?? after.label ?? null : null,
        addedDistanceM: Number.isFinite(best.cost) ? Math.round(best.cost) : null,
        measured: 'phone',
    };
}

export interface AddStopInput {
    kind: StopKind;
    place: StopPlace;
    label?: string;
    plannedDurationS?: number | null;
    from?: LatLng | null;
    /** Right after this waypoint (a gap chosen on the route); else where it fits best. */
    afterStopId?: string | null;
}

function bodyOf(input: AddStopInput): Record<string, unknown> {
    const body: Record<string, unknown> = input.afterStopId ? { kind: input.kind, after_stop_id: input.afterStopId } : { kind: input.kind, position: 'best' };
    if (input.place.id) body.place = input.place.id;
    else {
        body.latitude = input.place.latitude;
        body.longitude = input.place.longitude;
        if (input.place.name) body.name = input.place.name;
        if (input.place.address) body.address = input.place.address;
    }
    if (input.label?.trim()) body.label = input.label.trim();
    if (typeof input.plannedDurationS === 'number') body.planned_duration_s = input.plannedDurationS;
    if (input.from) {
        body.driver_latitude = input.from.latitude;
        body.driver_longitude = input.from.longitude;
    }
    return body;
}

/** Where the server says a stop would go. Not queueable: it is about the route as it is now. */
export function useStopFit(manifestId: string | undefined, input: AddStopInput | null, online: boolean) {
    const { adapter } = useFleetbase();
    const [fit, setFit] = useState<StopFit | null>(null);
    const [isFitting, setIsFitting] = useState(false);
    // Where the driver is moves all the time; only what is being added asks again.
    const key = input ? JSON.stringify(bodyOf({ ...input, label: undefined, from: undefined })) : '';
    const seq = useRef(0);

    useEffect(() => {
        setFit(null);
        if (!manifestId || !input || !online) return undefined;
        const mine = ++seq.current;
        setIsFitting(true);
        const timer = setTimeout(() => {
            adapter
                .post(`manifests/${manifestId}/stops?dry_run=1`, { ...bodyOf(input), dry_run: true })
                .then((raw) => {
                    if (mine !== seq.current) return;
                    const row = unwrap(raw) as Record<string, unknown>;
                    if (typeof row?.position !== 'number') return;
                    setFit({
                        position: row.position,
                        afterStopId: (row.after_stop_id as string) ?? null,
                        afterName: (row.after_name as string) ?? null,
                        addedDurationS: typeof row.added_duration_s === 'number' ? row.added_duration_s : null,
                        addedDistanceM: typeof row.added_distance_m === 'number' ? row.added_distance_m : null,
                        measured: (row.measured as string) ?? null,
                    });
                })
                .catch(() => undefined)
                .finally(() => {
                    if (mine === seq.current) setIsFitting(false);
                });
        }, 250);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [adapter, manifestId, key, online]);

    return { fit, isFitting };
}

/* -- Adding and removing ------------------------------------------------------------------- */

export type AddStopOutcome =
    | { kind: 'added'; stopId?: string; afterStopId?: string | null }
    /** Saved on the phone; sent with signal. */
    | { kind: 'queued' }
    /** The organisation holds route changes for dispatch to approve. */
    | { kind: 'pending' }
    | { kind: 'refused'; code?: string; message?: string }
    | { kind: 'failed' };

/** Where the phone guessed each stop saved on it fits, by queue item: for drawing it until it is sent. */
const queuedHints = new Map<string, { afterStopId?: string | null }>();

export function useAddStop(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);

    const add = useCallback(
        async (input: AddStopInput, fit?: StopFit | null): Promise<AddStopOutcome> => {
            if (!manifestId) return { kind: 'failed' };
            setIsSaving(true);
            try {
                const result = await adapter.post(`manifests/${manifestId}/stops`, bodyOf(input));
                if (isQueuedAck(result)) {
                    queuedHints.set(result.id, { afterStopId: fit?.afterStopId });
                    return { kind: 'queued' };
                }
                const raw = result as { data?: ManifestRecord; added?: { stop_id?: string; after_stop_id?: string } } & ManifestRecord & { pending?: boolean };
                if (raw?.pending) return { kind: 'pending' };
                const manifest = (raw?.data ?? raw) as ManifestRecord;
                if (manifest?.id && Array.isArray(manifest.stops)) manifestStore.upsert({ ...manifest, stops: manifest.stops });
                return { kind: 'added', stopId: raw?.added?.stop_id, afterStopId: raw?.added?.after_stop_id };
            } catch (err) {
                const e = err as ApiError;
                if (e?.status === 403 || e?.status === 422) return { kind: 'refused', code: e.code, message: e.message };
                return { kind: 'failed' };
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, manifestId]
    );

    return { add, isSaving };
}

export type RemoveStopOutcome = 'removed' | 'queued' | 'refused' | 'failed';

export function useRemoveStop(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isRemoving, setIsRemoving] = useState(false);

    const remove = useCallback(
        async (stop: ManifestStopRecord): Promise<RemoveStopOutcome> => {
            if (!manifestId) return 'failed';
            setIsRemoving(true);
            try {
                const result = await adapter.delete(`manifest-stops/${stop.id}`);
                const manifest = manifestStore.get(manifestId);
                if (isQueuedAck(result)) {
                    // Off the route on the phone now; the server's answer replaces it when it lands.
                    if (manifest?.stops) manifestStore.upsert({ ...manifest, stops: manifest.stops.filter((s) => s.id !== stop.id).map((s, i) => ({ ...s, sequence: i + 1 })) });
                    return 'queued';
                }
                const row = unwrap(result) as ManifestRecord;
                if (row?.id && Array.isArray(row.stops)) manifestStore.upsert({ ...row, stops: row.stops });
                else if (manifest?.stops) manifestStore.upsert({ ...manifest, stops: manifest.stops.filter((s) => s.id !== stop.id) });
                return 'removed';
            } catch (err) {
                const e = err as ApiError;
                if (e?.status === 403 || e?.status === 422 || e?.status === 404) {
                    // What the server holds wins: read the route again.
                    adapter
                        .get(`manifests/${manifestId}`)
                        .then((raw) => {
                            const row = unwrap(raw) as ManifestRecord;
                            if (row?.id) manifestStore.upsert({ ...row, stops: row.stops ?? [] });
                        })
                        .catch(() => undefined);
                    return 'refused';
                }
                return 'failed';
            } finally {
                setIsRemoving(false);
            }
        },
        [adapter, manifestId]
    );

    return { remove, isRemoving };
}

/* -- Stops saved on the phone ------------------------------------------------------------------ */

export interface QueuedStop {
    /** The queue item. */
    queueId: string;
    kind: StopKind;
    name?: string;
    address?: string;
    point?: LatLng;
    label?: string;
    /** The stop the phone guessed it follows. */
    afterStopId?: string | null;
    failed: boolean;
}

/**
 * The stops added to this route while there was no signal, from the queue. When one of
 * them has been sent, the route is read again so the server's stop takes its place.
 */
export function useQueuedStops(manifestId?: string): { stops: QueuedStop[]; discard: (queueId: string) => void } {
    const snapshot = useQueue();
    const { adapter } = useFleetbase();
    const path = manifestId ? `manifests/${manifestId}/stops` : '';
    const items = useMemo(() => (path ? snapshot.items.filter((item) => item.method === 'POST' && item.path === path) : []), [path, snapshot.items]);

    const seen = useRef<Set<string>>(new Set());
    useEffect(() => {
        const now = new Set(items.map((item) => item.id));
        const sent = [...seen.current].some((id) => !now.has(id));
        seen.current = now;
        if (sent && manifestId) {
            adapter
                .get(`manifests/${manifestId}`)
                .then((raw) => {
                    const row = unwrap(raw) as ManifestRecord;
                    if (row?.id) manifestStore.upsert({ ...row, stops: row.stops ?? [] });
                })
                .catch(() => undefined);
        }
    }, [adapter, items, manifestId]);

    const stops = useMemo<QueuedStop[]>(
        () =>
            items.map((item) => {
                const body = (item.body ?? {}) as Record<string, unknown>;
                const lat = Number(body.latitude);
                const lng = Number(body.longitude);
                const kind = (STOP_KINDS as string[]).includes(String(body.kind)) ? (body.kind as StopKind) : 'custom';
                return {
                    queueId: item.id,
                    kind,
                    name: typeof body.name === 'string' ? body.name : undefined,
                    address: typeof body.address === 'string' ? body.address : undefined,
                    point: Number.isFinite(lat) && Number.isFinite(lng) && body.latitude != null ? { latitude: lat, longitude: lng } : undefined,
                    label: typeof body.label === 'string' ? body.label : undefined,
                    afterStopId: queuedHints.get(item.id)?.afterStopId,
                    failed: item.status === 'failed',
                };
            }),
        [items]
    );

    const discard = useCallback((queueId: string) => {
        mutationQueue.discard(queueId);
        queuedHints.delete(queueId);
    }, []);

    return { stops, discard };
}
