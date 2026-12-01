/**
 * The break the driver is on, and the driving the phone has seen since the
 * server last counted.
 *
 * A break is the phone's first: it starts the moment Take a break is pressed,
 * the timer runs from the phone's clock and survives the app being closed
 * (kept in MMKV), and it works with no signal. The server is told
 * (`POST drivers/{id}/break/start|end`, with the phone's own times so a break
 * sent later still counts from when it was taken); until it has been, the
 * break is "saved on phone". Dispatch sees the driver on a break once it has.
 *
 * The clocks (`useHours`) are counted on the server from what the phone
 * reported. Between two reads, `liveHours` moves them on: time on duty runs,
 * and while the phone is moving at driving speed so does driving time.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { NavigatorAdapter } from '../api';
import { isQueuedAck } from '../api/NavigatorAdapter';
import { readJSON, remove, writeJSON } from '../api/storage';
import type { Hours } from './shifts';
import { bumpShifts } from './shifts';

export interface LocalBreak {
    /** When it started, by the phone's clock (ISO). */
    startedAt: string;
    /** How long it is meant to last. */
    plannedMinutes: number;
    /** Whose break: a break is never carried into another driver's session. */
    driverId: string;
    /** The server has it; false while it waits for signal. */
    sent: boolean;
}

const KEY = 'shifts.break';

let current: LocalBreak | null = readJSON<LocalBreak | null>(KEY, null);
const listeners = new Set<() => void>();

function set(next: LocalBreak | null): void {
    current = next;
    if (next) writeJSON(KEY, next);
    else remove(KEY);
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function currentBreak(driverId?: string | null): LocalBreak | null {
    return current && (!driverId || current.driverId === driverId) ? current : null;
}

/** The break running on this phone for this driver, or null. */
export function useLocalBreak(driverId?: string | null): LocalBreak | null {
    const value = useSyncExternalStore(subscribe, () => current, () => current);
    return value && (!driverId || value.driverId === driverId) ? value : null;
}

/** Start a break: here at once, on the server when there is signal. */
export async function startBreak(adapter: NavigatorAdapter, driverId: string, plannedMinutes: number): Promise<LocalBreak> {
    const existing = currentBreak(driverId);
    if (existing) return existing;
    const local: LocalBreak = { startedAt: new Date().toISOString(), plannedMinutes, driverId, sent: false };
    set(local);
    try {
        const answer = await adapter.post(`drivers/${driverId}/break/start`, { started_at: local.startedAt, planned_minutes: plannedMinutes });
        if (!isQueuedAck(answer) && current?.startedAt === local.startedAt) set({ ...local, sent: true });
    } catch {
        // Refused by the server (breaks switched off): the timer still runs here; nothing was told.
    }
    bumpShifts();
    return current ?? local;
}

/** End the break: here at once, on the server when there is signal. */
export async function endBreak(adapter: NavigatorAdapter, driverId: string): Promise<void> {
    const running = currentBreak(driverId);
    set(null);
    try {
        await adapter.post(`drivers/${driverId}/break/end`, { ended_at: new Date().toISOString(), ...(running ? { started_at: running.startedAt } : {}) });
    } catch {
        // The server closes a break left open when the driver goes offline.
    }
    bumpShifts();
}

/**
 * What the server says, against what the phone holds. A break the server has
 * and the phone does not (started on another phone) is taken up; a break the
 * phone sent that the server has ended (the driver went offline) ends here.
 * A break still waiting to send is the phone's to keep.
 */
export function reconcileBreak(driverId: string, hours?: Hours | null): void {
    if (!hours || !hours.rules) return;
    const local = currentBreak(driverId);
    const server = hours.on_break;
    if (server && !local) {
        set({ startedAt: server.started_at, plannedMinutes: server.planned_minutes ?? Math.round((hours.break?.needed_s ?? 2700) / 60), driverId, sent: true });
    } else if (!server && local?.sent && hours.as_of && Date.parse(hours.as_of) > Date.parse(local.startedAt) + 5_000) {
        set(null);
    } else if (server && local && !local.sent) {
        set({ ...local, sent: true });
    }
}

/** The break the phone holds is cleared when the driver signs out or switches. */
export function forgetBreak(): void {
    set(null);
}

/* -- Driving the phone has seen -------------------------------------------------------- */

/** Faster than this between two fixes is driving (9 km/h), as the server counts it. */
const DRIVING_SPEED_MS = 2.5;
const MAX_GAP_S = 300;

let lastFix: { latitude: number; longitude: number; at: number } | null = null;
/** Stretches of driving seen on this phone: [from, to] in ms. Kept for a day. */
let driving: [number, number][] = [];

function metres(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
    const rad = Math.PI / 180;
    const dLat = (b.latitude - a.latitude) * rad;
    const dLng = (b.longitude - a.longitude) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Feed the phone's position in; called by whichever shift view is showing. */
export function noteFix(fix: { latitude: number; longitude: number } | null | undefined): void {
    if (!fix || !Number.isFinite(fix.latitude) || !Number.isFinite(fix.longitude)) return;
    const at = Date.now();
    if (lastFix && (lastFix.latitude !== fix.latitude || lastFix.longitude !== fix.longitude || at - lastFix.at > 30_000)) {
        const gap = (at - lastFix.at) / 1000;
        if (gap > 0 && gap <= MAX_GAP_S && metres(lastFix, fix) / gap >= DRIVING_SPEED_MS) {
            const last = driving[driving.length - 1];
            if (last && lastFix.at - last[1] <= 120_000) last[1] = at;
            else driving.push([lastFix.at, at]);
        }
        lastFix = { ...fix, at };
    } else if (!lastFix) {
        lastFix = { ...fix, at };
    }
    const dayAgo = at - 24 * 60 * 60 * 1000;
    driving = driving.filter(([, end]) => end > dayAgo);
}

/** Seconds of driving the phone saw after a moment. */
export function drivenSince(ms: number): number {
    return Math.round(driving.reduce((sum, [from, to]) => sum + Math.max(0, to - Math.max(from, ms)), 0) / 1000);
}

/** Feeds the device's position to the driving meter while a shift view is on screen. */
export function useDrivingMeter(position: { latitude: number; longitude: number } | null | undefined): void {
    const previous = useRef<string>('');
    useEffect(() => {
        if (!position) return;
        const key = `${position.latitude},${position.longitude}`;
        if (key === previous.current) return;
        previous.current = key;
        noteFix(position);
    }, [position]);
}

/**
 * The server's clocks moved on to now: time on duty runs while on duty,
 * driving runs by what the phone saw since the server counted, and a break
 * running on the phone holds the driving clocks still.
 */
export function liveHours(hours: Hours | null | undefined, fetchedAt: number | undefined, now: number = Date.now()): Hours | null {
    if (!hours || !hours.rules) return hours ?? null;
    const since = fetchedAt ?? now;
    const elapsed = Math.max(0, Math.round((now - since) / 1000));
    const driven = drivenSince(since);
    const live: Hours = { ...hours };
    if (hours.duty && hours.on_duty) {
        live.duty = { ...hours.duty, elapsed_s: hours.duty.elapsed_s + elapsed, left_s: Math.max(0, hours.duty.left_s - elapsed) };
    }
    if (driven > 0) {
        if (hours.break) live.break = { ...hours.break, driven_s: hours.break.driven_s + driven, left_s: Math.max(0, hours.break.left_s - driven) };
        if (hours.day) live.day = { ...hours.day, driven_s: hours.day.driven_s + driven, left_s: Math.max(0, hours.day.left_s - driven) };
        if (hours.week && hours.week.kind === 'driving_week') live.week = { ...hours.week, used_s: hours.week.used_s + driven, left_s: Math.max(0, hours.week.left_s - driven) };
    }
    if (hours.week && hours.week.kind === 'duty_8_days' && hours.on_duty) {
        live.week = { ...hours.week, used_s: hours.week.used_s + elapsed, left_s: Math.max(0, hours.week.left_s - elapsed) };
    }
    return live;
}

/* -- Where the driver goes next (said on the break screen) ----------------------------- */

export interface NextWaypointNote {
    name: string;
    /** The time it is due by, when it has one. */
    dueBy?: string | null;
}

let nextWaypoint: NextWaypointNote | null = null;
const nextListeners = new Set<() => void>();

/** Home says where the driver goes next; the break screen reads it. */
export function noteNextWaypoint(next: NextWaypointNote | null): void {
    if (next?.name === nextWaypoint?.name && next?.dueBy === nextWaypoint?.dueBy) return;
    nextWaypoint = next;
    for (const listener of nextListeners) listener();
}

export function useNextWaypointNote(): NextWaypointNote | null {
    return useSyncExternalStore(
        (listener) => {
            nextListeners.add(listener);
            return () => {
                nextListeners.delete(listener);
            };
        },
        () => nextWaypoint,
        () => nextWaypoint
    );
}
