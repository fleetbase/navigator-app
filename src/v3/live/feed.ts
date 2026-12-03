/**
 * The waypoint the driver is heading to, as Home works it out, for the Live
 * Activity (design s193) and the arrival prompt (s195).
 *
 * Home already loads the day (manifest, orders, the tracker's ETA) and decides
 * which waypoint is next; this lets it publish that answer instead of the Live
 * Activity asking the server for everything a second time. Home publishes
 * `null` whenever there is nowhere to drive to (offline, nothing assigned, the
 * day done), which ends the activity.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { describeWaypoint, colorForId } from '../ui/routeColors';
import { cashOnDeliveryOf, haversineM, payloadOf, type ChosenEta, type ManifestRecord, type OrderRecord, type LatLng } from '../data';
import type { HomeDay } from '../screens/home/homeModel';

export interface LiveWaypoint {
    key: string;
    manifestId?: string;
    stopId?: string;
    orderId?: string;
    number: number;
    markerHex: string;
    kind?: 'pickup' | 'dropoff' | 'waypoint';
    name: string;
    trackingNumber?: string;
    point?: LatLng;
    items: number;
    /** Cash on delivery still to collect here, in minor units. */
    collect?: { amount: number; currency?: string };
    /** Proof has to be captured at this waypoint. */
    proofNeeded: boolean;
    /** Already marked arrived (a route waypoint). */
    arrived: boolean;
    /** The tracker's live arrival time, ISO. */
    etaAt?: string;
    /** The manifest's planned arrival, when there is no live one. */
    plannedAt?: string;
    /** The end of the waypoint's window, to say on time or late. */
    windowEnd?: string;
    roadM?: number;
    straightM?: number;
    done: number;
    total: number;
    finishAt?: string;
}

type Listener = () => void;

let current: LiveWaypoint | null = null;
const listeners = new Set<Listener>();

export const liveWaypointStore = {
    get: () => current,
    set(next: LiveWaypoint | null) {
        if (same(current, next)) return;
        current = next;
        listeners.forEach((listener) => listener());
    },
    subscribe(listener: Listener) {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    },
};

function same(a: LiveWaypoint | null, b: LiveWaypoint | null): boolean {
    if (a === b) return true;
    if (!a || !b) return false;
    return JSON.stringify(a) === JSON.stringify(b);
}

export function useLiveWaypoint(): LiveWaypoint | null {
    return useSyncExternalStore(liveWaypointStore.subscribe, liveWaypointStore.get, liveWaypointStore.get);
}

/**
 * Called by Home with what it already holds. Publishes the next waypoint while
 * the driver is online and has one, and `null` otherwise.
 */
export function useLiveActivityFeed({
    day,
    manifest,
    ordersById,
    eta,
    etaAt,
    position,
    roadM,
    finishAt,
    onDuty,
}: {
    day: HomeDay;
    manifest?: ManifestRecord;
    ordersById: Map<string, OrderRecord>;
    eta: ChosenEta;
    etaAt?: string;
    position?: LatLng | null;
    roadM?: number | null;
    finishAt?: string;
    onDuty: boolean;
}): void {
    const next = day.next;
    const snapshot = useMemo<LiveWaypoint | null>(() => {
        if (!onDuty || !next || day.allDone) return null;
        const order = next.orderId ? ordersById.get(next.orderId) : undefined;
        const stop = next.stopId ? manifest?.stops?.find((s) => s.id === next.stopId) : undefined;
        const cash = cashOnDeliveryOf(order);
        const straightM = position && next.point ? haversineM(position, next.point) : undefined;
        return {
            key: next.key,
            manifestId: next.manifestId,
            stopId: next.stopId,
            orderId: next.orderId,
            number: next.number,
            // The marker's colour on the map: pickup green, drop-off red, otherwise the order's own colour.
            markerHex: describeWaypoint(next.kind, next.number, colorForId(next.orderId ?? '')).color,
            kind: next.kind,
            name: next.name ?? next.address ?? '',
            trackingNumber: next.trackingNumber,
            point: next.point,
            items: order ? (payloadOf(order).entities?.length ?? 0) : 0,
            collect: cash?.toCollect && next.kind !== 'pickup' ? { amount: cash.amount, currency: cash.currency } : undefined,
            proofNeeded: stop ? !!stop.pod_required : !!order?.pod_required,
            arrived: stop?.status === 'arrived',
            etaAt: eta.kind === 'live' ? etaAt : undefined,
            plannedAt: next.plannedAt ?? undefined,
            windowEnd: next.windowEnd ?? undefined,
            roadM: roadM != null && Number.isFinite(Number(roadM)) ? Number(roadM) : undefined,
            // Rounded, so the activity is not rewritten for every metre the driver moves.
            straightM: straightM != null ? Math.round(straightM / 50) * 50 : undefined,
            done: day.done,
            total: day.total,
            finishAt,
        };
    }, [onDuty, next, day.allDone, day.done, day.total, ordersById, manifest, eta.kind, etaAt, position, roadM, finishAt]);

    useEffect(() => {
        liveWaypointStore.set(snapshot);
    }, [snapshot]);

    // Home going away (sign-out, a build without Home) leaves nothing to show.
    useEffect(() => () => liveWaypointStore.set(null), []);
}
