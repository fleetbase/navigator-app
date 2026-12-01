/**
 * Reordering the day's route by hand, and pinning a waypoint ("Do this one next").
 *
 *   POST /v1/manifests/{id}/sequence   { stop_ids, revision, source: 'manual' }  (useResequence)
 *   POST /v1/manifest-stops/{id}       { locked, revision }                     (FleetOps 0.7.4+)
 *
 * The pin is sent as POST (the server takes PATCH or POST on the same route) so that,
 * saved on the phone, it is named "Waypoint pinned" in the sync queue rather than
 * as an arrival.
 *
 * What the server enforces, and is checked here first so a drop can snap back at once:
 *
 *   - done waypoints and the one the driver is at do not move;
 *   - a locked waypoint keeps its place among those still to do;
 *   - an order's points keep their order: pickup, then its waypoints, then drop-off.
 *
 * The helpers that check this are worklets, so the drag list runs them on the UI
 * thread while a row is held, and the same code runs on the JS thread for the
 * "Move up" / "Move down" accessibility actions and for a pin.
 */
import { useCallback, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { manifestStore, type ManifestRecord, type ManifestStopRecord } from './manifestStore';
import { isStopDone } from './routeGeo';

/* -- Locks ----------------------------------------------------------------------------- */

export type LockedBy = 'driver' | 'dispatch';

/** Who locked a stop, or undefined when it is not locked. A lock nobody claimed is dispatch's. */
export function lockedByOf(stop?: Pick<ManifestStopRecord, 'locked' | 'meta'> & { locked_by?: unknown }): LockedBy | undefined {
    if (!stop?.locked) return undefined;
    const by = stop.locked_by ?? (stop.meta as { locked_by?: unknown } | null | undefined)?.locked_by;
    return by === 'driver' ? 'driver' : 'dispatch';
}

/** A waypoint the driver may drag or pin: still to do, not the one they are at, not locked by dispatch. */
export function isMovableStop(stop: ManifestStopRecord): boolean {
    return !isStopDone(stop) && stop.status !== 'arrived' && !stop.locked;
}

/* -- Precedence ------------------------------------------------------------------------ */

/** What the list knows about one row for precedence: its order, its place among the order's points, done. */
export interface RankInfo {
    /** The order's id; '' for a stop of no order. */
    o: string;
    /** Its place among the order's points; -1 when unknown. */
    r: number;
    /** Done or skipped: it no longer has to come before anything. */
    d: boolean;
}

/** Pickup first, waypoints in their order, drop-off, return last. The server's `position` when it sends one. */
export function rankOf(stop: ManifestStopRecord): number {
    const position = Number(stop.position);
    if (stop.position != null && Number.isFinite(position)) return position;
    const role = stop.role ?? stop.type;
    if (role === 'pickup') return 0;
    if (role === 'waypoint') return 500 + (Number(stop.waypoint_index) || 0);
    if (role === 'dropoff') return 1000;
    if (role === 'return') return 2000;
    return -1;
}

export function rankInfoOf(stops: ManifestStopRecord[]): Record<string, RankInfo> {
    const info: Record<string, RankInfo> = {};
    for (const stop of stops) info[stop.id] = { o: stop.order?.id ?? '', r: stop.order?.id ? rankOf(stop) : -1, d: isStopDone(stop) };
    return info;
}

/**
 * The first pair out of order: [the one that must come first, the one placed ahead of it],
 * or null when every order's points keep their order.
 */
export function firstPrecedenceBreak(keys: string[], info: Record<string, RankInfo>): [string, string] | null {
    'worklet';
    for (let i = 0; i < keys.length; i++) {
        const a = info[keys[i]];
        if (!a || !a.o || a.r < 0 || a.d) continue;
        for (let j = i + 1; j < keys.length; j++) {
            const b = info[keys[j]];
            if (b && b.o === a.o && b.r >= 0 && !b.d && b.r < a.r) return [keys[j], keys[i]];
        }
    }
    return null;
}

/**
 * Move the row at `from` to the movable slot at `to`. Rows that cannot move keep their
 * index; the movable ones close up around the moved one.
 */
export function moveWithin(keys: string[], movable: boolean[], from: number, to: number): string[] {
    'worklet';
    const slots: number[] = [];
    for (let i = 0; i < keys.length; i++) if (movable[i]) slots.push(i);
    const others: string[] = [];
    for (let i = 0; i < slots.length; i++) if (slots[i] !== from) others.push(keys[slots[i]]);
    let at = slots.indexOf(to);
    if (at < 0) at = others.length;
    others.splice(at, 0, keys[from]);
    const result = keys.slice();
    for (let i = 0; i < slots.length; i++) result[slots[i]] = others[i];
    return result;
}

/** The nearest movable index to `index`, looking first in the direction of travel. */
export function nearestMovable(movable: boolean[], index: number, downwards: boolean): number {
    'worklet';
    const n = movable.length;
    const clamped = Math.max(0, Math.min(n - 1, index));
    if (movable[clamped]) return clamped;
    for (let step = 1; step < n; step++) {
        const first = downwards ? clamped - step : clamped + step;
        const second = downwards ? clamped + step : clamped - step;
        if (first >= 0 && first < n && movable[first]) return first;
        if (second >= 0 && second < n && movable[second]) return second;
    }
    return -1;
}

/**
 * The route with `stopId` pinned, as the server does it: done stops, the one the driver is
 * at, then the pinned stop in the first place no dispatch lock holds, then the rest in
 * their order. The driver's earlier pin is unlocked where it stands.
 */
export function pinLocally(stops: ManifestStopRecord[], stopId: string): ManifestStopRecord[] {
    const done = stops.filter((s) => isStopDone(s));
    const arrived = stops.filter((s) => !isStopDone(s) && s.status === 'arrived');
    const rest = stops.filter((s) => !isStopDone(s) && s.status !== 'arrived');
    const target = rest.find((s) => s.id === stopId);
    if (!target) return stops;
    const fixed = rest.map((s) => s.id !== stopId && lockedByOf(s) === 'dispatch');
    const movable = [target, ...rest.filter((s, i) => s.id !== stopId && !fixed[i])].map((s) =>
        s.id !== stopId && lockedByOf(s) === 'driver' ? { ...s, locked: false, locked_by: null } : s
    );
    const next = rest.map((s, i) => (fixed[i] ? s : (movable.shift() as ManifestStopRecord)));
    const pinned = { ...target, locked: true, locked_by: 'driver' };
    return [...done, ...arrived, ...next.map((s) => (s.id === stopId ? pinned : s))].map((s, i) => ({ ...s, sequence: i + 1 }));
}

/** Waypoint ids still to do, in order (what `sequence` is sent). */
export function pendingIds(stops: ManifestStopRecord[]): string[] {
    return stops.filter((s) => !isStopDone(s)).map((s) => s.id);
}

/* -- Pinning --------------------------------------------------------------------------- */

export type PinOutcome =
    | { kind: 'applied' }
    /** Saved on the phone; sent with signal. */
    | { kind: 'queued' }
    /** The organisation holds route changes for dispatch to approve. */
    | { kind: 'pending' }
    /** The route changed since (409); it has been read again. */
    | { kind: 'conflict' }
    /** Refused: `precedence` (with the stop that must come first), `locked_by_dispatch`, `reorder_not_allowed`, … */
    | { kind: 'refused'; code?: string; mustComeFirst?: string }
    | { kind: 'failed' };

export function usePinStop(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);

    const refetch = useCallback(async () => {
        if (!manifestId) return;
        try {
            const raw = (await adapter.get(`manifests/${manifestId}`)) as { data?: ManifestRecord } & ManifestRecord;
            const row = (raw?.data ?? raw) as ManifestRecord;
            if (row?.id) manifestStore.upsert({ ...row, stops: row.stops ?? [] });
        } catch {
            // The route shown stays until the next read.
        }
    }, [adapter, manifestId]);

    const setPinned = useCallback(
        async (stop: ManifestStopRecord, locked: boolean, revision?: number | null): Promise<PinOutcome> => {
            if (!manifestId) return { kind: 'failed' };
            const manifest = manifestStore.get(manifestId);
            const stops = manifest?.stops ?? [];
            if (locked) {
                // Checked here first: a drop-off cannot be pinned ahead of its pickup.
                const next = pinLocally(stops, stop.id);
                const broken = firstPrecedenceBreak(
                    next.map((s) => s.id),
                    rankInfoOf(next)
                );
                if (broken) return { kind: 'refused', code: 'precedence', mustComeFirst: broken[0] };
            }
            setIsSaving(true);
            try {
                const body: Record<string, unknown> = { locked };
                if (typeof revision === 'number') body.revision = revision;
                const result = await adapter.post(`manifest-stops/${stop.id}`, body);
                if (isQueuedAck(result)) {
                    if (manifest) {
                        const nextStops = locked ? pinLocally(stops, stop.id) : stops.map((s) => (s.id === stop.id ? { ...s, locked: false, locked_by: null } : s));
                        manifestStore.upsert({ ...manifest, stops: nextStops });
                    }
                    return { kind: 'queued' };
                }
                const raw = ((result as { data?: unknown })?.data ?? result) as ManifestRecord & { pending?: boolean };
                if (raw?.pending) return { kind: 'pending' };
                if (raw?.id && Array.isArray(raw.stops)) manifestStore.upsert({ ...raw, stops: raw.stops });
                else await refetch();
                return { kind: 'applied' };
            } catch (err) {
                const e = err as ApiError & { body?: { must_come_first?: { id?: string } } };
                if (e?.status === 409) {
                    await refetch();
                    return { kind: 'conflict' };
                }
                if (e?.status === 403 || e?.status === 422) {
                    if (e.code === 'locked_by_dispatch' || e.code === 'stop_not_pending') await refetch();
                    return { kind: 'refused', code: e.code, mustComeFirst: e.body?.must_come_first?.id };
                }
                return { kind: 'failed' };
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, manifestId, refetch]
    );

    return { setPinned, isSaving };
}
