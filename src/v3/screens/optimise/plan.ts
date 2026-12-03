/**
 * The arithmetic behind the optimise modal (round 3, s249–s250).
 *
 *   - `firstGuess`: the phone's own straight-line order, shown the moment Optimise is
 *     tapped (s249). Waypoints that cannot move keep their places; the others are filled
 *     in nearest first, never a drop-off before its own pickup.
 *   - `simulate`: how an order of the waypoints drives on the road times the server solved
 *     on (the dry run's `durations`), with waiting for windows and each stop's service
 *     time, as the server measures it. The drag in the result (s250) prices a hand-made
 *     order against the server's own with it, so its figures are road times, not guesses.
 */
import { coordsOfStop, haversineM, isStopDone, type LatLng, type ManifestStopRecord } from '../../data';
import { rankOf } from '../../data/useRouteReorder';
import type { OptimiseRunProposal } from '../../data/useOptimiseRun';

/** Which waypoints stay where they are in a run, by id. */
export function heldIds(stops: ManifestStopRecord[], opts: { keepNext: boolean; scope: { type: 'all' } | { type: 'from'; stopId: string } | { type: 'next'; count: number } }): Set<string> {
    const pending = stops.filter((s) => !isStopDone(s) && s.status !== 'arrived');
    const held = new Set<string>();
    pending.forEach((s, i) => {
        if (s.locked) held.add(s.id);
        if (opts.keepNext && i === 0 && !stops.some((x) => x.status === 'arrived')) held.add(s.id);
        if (opts.scope.type === 'from') {
            const at = pending.findIndex((x) => x.id === (opts.scope as { stopId: string }).stopId);
            if (at > 0 && i < at) held.add(s.id);
        }
        if (opts.scope.type === 'next' && i >= opts.scope.count) held.add(s.id);
    });
    return held;
}

/**
 * The phone's straight-line order of the waypoints still to do. Done and arrived ones keep
 * the front; held ones keep their slots; the rest go nearest first from where the driver is.
 */
export function firstGuess(stops: ManifestStopRecord[], held: Set<string>, from?: LatLng | null): ManifestStopRecord[] {
    const front = stops.filter((s) => isStopDone(s) || s.status === 'arrived');
    const pending = stops.filter((s) => !front.includes(s));
    const free = pending.filter((s) => !held.has(s.id));
    const out: ManifestStopRecord[] = [];
    let cursor: LatLng | undefined = (from ?? undefined) || coordsOfStop(front[front.length - 1]) || coordsOfStop(pending[0]);
    const placed = new Set<string>([...front.map((s) => s.id)]);

    // An order's point is free to place once every earlier point of its order is placed (or held later, which the server repairs).
    const ready = (s: ManifestStopRecord) => {
        const orderId = s.order?.id;
        if (!orderId) return true;
        return !pending.some((o) => o.order?.id === orderId && o.id !== s.id && !placed.has(o.id) && !held.has(o.id) && rankOf(o) < rankOf(s));
    };

    for (const slot of pending) {
        if (held.has(slot.id)) {
            out.push(slot);
            placed.add(slot.id);
            cursor = coordsOfStop(slot) ?? cursor;
            continue;
        }
        const candidates = free.filter((s) => !placed.has(s.id) && ready(s));
        const pool = candidates.length ? candidates : free.filter((s) => !placed.has(s.id));
        let best = pool[0];
        let bestM = Infinity;
        for (const s of pool) {
            const at = coordsOfStop(s);
            const m = at && cursor ? haversineM(cursor, at) : Infinity;
            if (m < bestM) {
                bestM = m;
                best = s;
            }
        }
        if (!best) continue;
        out.push(best);
        placed.add(best.id);
        cursor = coordsOfStop(best) ?? cursor;
    }
    return [...front, ...out];
}

/** Straight-line length of the order still to do, from a point. */
export function lineLengthM(stops: ManifestStopRecord[], from?: LatLng | null): number | undefined {
    let cursor: LatLng | undefined = from ?? undefined;
    let total = 0;
    let legs = 0;
    for (const s of stops) {
        if (isStopDone(s) || s.status === 'arrived') continue;
        const at = coordsOfStop(s);
        if (!at) continue;
        if (cursor) {
            total += haversineM(cursor, at);
            legs += 1;
        }
        cursor = at;
    }
    return legs ? total : undefined;
}

export interface Simulation {
    /** Arrival at each waypoint the matrix covers, unix ms. */
    eta: Map<string, number>;
    finish: number;
    distanceM: number;
    late: Set<string>;
}

/** How an order drives on the dry run's road times. Null when the answer carried no matrix. */
export function simulate(order: string[], proposal: OptimiseRunProposal | null): Simulation | null {
    if (!proposal?.matrix_ids || !proposal.durations || !proposal.start_at) return null;
    const index = new Map(proposal.matrix_ids.map((id, i) => [id, i]));
    const byId = new Map(proposal.stops.map((s) => [s.id, s]));
    const durations = proposal.durations;
    const distances = proposal.distances;
    let time = Date.parse(proposal.start_at);
    if (!Number.isFinite(time)) return null;
    let prev = 0;
    let distanceM = 0;
    const eta = new Map<string, number>();
    const late = new Set<string>();
    for (const id of order) {
        const to = index.get(id);
        const stop = byId.get(id);
        if (to === undefined || !stop || ['completed', 'skipped', 'arrived'].includes(String(stop.status))) continue;
        time += (durations[prev]?.[to] ?? 0) * 1000;
        distanceM += distances?.[prev]?.[to] ?? 0;
        const opens = stop.window_start ? Date.parse(stop.window_start) : NaN;
        if (Number.isFinite(opens) && time < opens) time = opens;
        eta.set(id, time);
        const closes = stop.window_end ? Date.parse(stop.window_end) : NaN;
        if (Number.isFinite(closes) && time > closes) late.add(id);
        time += (stop.service_s ?? 0) * 1000;
        prev = to;
    }
    if (proposal.return_to_start && proposal.end_at?.kind === 'start') time += (durations[prev]?.[0] ?? 0) * 1000;
    return { eta, finish: time, distanceM, late };
}
