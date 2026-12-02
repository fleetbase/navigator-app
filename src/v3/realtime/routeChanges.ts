/**
 * "Dispatch changed your route" — held until the driver has seen it (route optimisation
 * phase 4).
 *
 * `manifest.changed` arrives on the driver's channel whenever their route's revision moves.
 * The route itself is simply asked for again; this keeps the *notice* when someone other
 * than the driver changed its shape (`notice: true` on the event: dispatch reordered it,
 * locked a waypoint, added or removed a stop), and the answer to a change the driver
 * proposed (`driver.route_proposal`: approved or declined, with dispatch's reason). Jobs ›
 * Route and Home show it as a banner until it is dismissed or goes stale.
 *
 * Newest wins: two changes in a row are one notice with the latest words.
 */
import { useSyncExternalStore } from 'react';

export type RouteNoticeKind = 'changed' | 'approved' | 'declined';

export interface RouteNotice {
    kind: RouteNoticeKind;
    manifestId?: string;
    revision?: number;
    /** The server's own line: "Dispatch reordered your route · 3 waypoints moved". */
    summary?: string;
    movedCount?: number;
    /** `declined`: dispatch's reason, when they gave one. */
    reason?: string;
    /** What was proposed (`order_waypoint`, `stop_added`, `sequence`, `pin`), the place it named, and who decided when (AZ, s248). */
    change?: string;
    place?: string;
    decidedBy?: string;
    decidedAt?: string;
    at: number;
}

/** A notice older than this is not news any more. */
const STALE_AFTER_MS = 30 * 60 * 1000;

let current: RouteNotice | null = null;
let routeRevision = 0;
const listeners = new Set<() => void>();

function emit() {
    for (const fn of listeners) fn();
}

export function noteRouteChange(notice: Omit<RouteNotice, 'at'>): void {
    current = { ...notice, at: Date.now() };
    emit();
}

export function dismissRouteNotice(): void {
    if (!current) return;
    current = null;
    emit();
}

/**
 * Someone else moved the route on: an open preview or a drag drops its draft. Counted
 * separately from the notice, so a dismissed banner still resets a draft opened later.
 */
export function bumpRouteRevision(): void {
    routeRevision += 1;
    emit();
}

export function routeNoticeNow(): RouteNotice | null {
    if (current && Date.now() - current.at > STALE_AFTER_MS) return null;
    return current;
}

/** Resets between tests; not used by the app. */
export function resetRouteChanges(): void {
    current = null;
    routeRevision = 0;
    listeners.clear();
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

/** The notice to show for this route (any route when no id is given). */
export function useRouteNotice(manifestId?: string): RouteNotice | null {
    const notice = useSyncExternalStore(subscribe, routeNoticeNow, routeNoticeNow);
    if (!notice) return null;
    if (manifestId && notice.manifestId && notice.manifestId !== manifestId) return null;
    return notice;
}

/** Moves whenever dispatch (or the system) changed the driver's route under them. */
export function useRouteRevisionSignal(): number {
    return useSyncExternalStore(
        subscribe,
        () => routeRevision,
        () => routeRevision
    );
}
