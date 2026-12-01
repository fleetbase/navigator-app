/**
 * Shifts, availability and hours of service: the driver's side of the
 * console's scheduler (FleetOps `DriverShiftController`, v1).
 *
 *   GET  drivers/{id}/shifts?from&to&timezone   the week's shifts, today's and the next
 *   POST drivers/{id}/shifts/{shift}/seen       "Got it" on a shift dispatch changed
 *   GET  drivers/{id}/availability              weekly hours, a request waiting, time away
 *   POST drivers/{id}/availability              ask for weekly hours (a request, not a change)
 *   DELETE drivers/{id}/availability/request    take a waiting request back
 *   POST drivers/{id}/time-away                 ask for days away
 *   DELETE drivers/{id}/time-away/{id}          take a waiting request back
 *   GET  drivers/{id}/hours?timezone            the clocks against the organisation's rules
 *
 * Every answer is kept (responseCache), so the week, the hours and what was
 * asked for open with no signal, said "as of" when they were read. Requests
 * sent with no signal wait in the queue like any other work.
 *
 * Shift changes arrive by socket and push (`driver.shift_changed`); hours
 * warnings by `driver.shift_alert`. Both bump `shiftsVersion`, which every hook
 * here re-reads on.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useFleetbase } from '../api';
import { isQueuedAck } from '../api/NavigatorAdapter';
import { cachedGet, putCache, useCachedState } from './responseCache';

/* -- Types ------------------------------------------------------------------------------- */

export interface Shift {
    id: string;
    start_at?: string | null;
    end_at?: string | null;
    /** YYYY-MM-DD in the driver's timezone. */
    date?: string | null;
    status?: string;
    state: 'done' | 'on_shift' | 'upcoming' | 'cancelled';
    title?: string | null;
    notes?: string | null;
    depot?: { name: string } | null;
    vehicle?: { id?: string; name?: string | null; plate?: string | null } | null;
    break?: { start_at?: string | null; end_at?: string | null; minutes: number } | null;
    /** When the driver came on duty on the shift's day. */
    started_at?: string | null;
    /** Time on duty on the shift's day; null when nothing was recorded. */
    worked_s?: number | null;
    /** Today's work: orders and their waypoints. */
    work?: { orders: number; waypoints: number } | null;
    /** What dispatch changed, until the driver has seen it. */
    changed?: { at?: string | null; by?: string | null; from_start_at?: string | null; from_end_at?: string | null; from_status?: string | null } | null;
}

export interface ShiftWeek {
    timezone: string;
    from: string;
    to: string;
    as_of?: string;
    shifts: Shift[];
    week: { shifts: number; planned_s: number; worked_s: number };
    today: Shift | null;
    next: Shift | null;
}

export interface WeekdayHours {
    /** 1 = Monday … 7 = Sunday. */
    day: number;
    /** null: nothing on record for that day. */
    available: boolean | null;
    from: string | null;
    to: string | null;
}

export interface TimeAway {
    id: string;
    from?: string | null;
    to?: string | null;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled' | string;
    reason?: string | null;
    sent_at?: string | null;
    reviewed_at?: string | null;
    reviewed_by?: string | null;
    decline_reason?: string | null;
}

export interface Availability {
    timezone?: string;
    weekly: WeekdayHours[];
    request: { status: 'pending' | 'rejected'; sent_at?: string | null; reviewed_at?: string | null; reviewed_by?: string | null; decline_reason?: string | null; days: WeekdayHours[] } | null;
    time_away: TimeAway[];
}

export interface HoursRules {
    key: 'eu' | 'us_fmcsa' | string;
    break_after_s: number;
    break_length_s: number;
    break_split_s: [number, number] | null;
    daily_driving_s: number;
    daily_driving_extended_s: number | null;
    extended_days_per_week: number | null;
    duty_window_s: number;
    daily_rest_s: number;
    weekly_s: number;
    weekly_kind: 'driving_week' | 'duty_8_days';
    fortnight_s: number | null;
}

export interface HoursSegment {
    kind: 'driving' | 'work' | 'break';
    from: string;
    to: string;
}

export interface Hours {
    rules: HoursRules | null;
    as_of?: string;
    timezone?: string;
    online?: boolean;
    on_duty?: boolean;
    duty_started_at?: string | null;
    on_break?: { started_at: string; planned_minutes?: number | null } | null;
    break?: {
        driven_s: number;
        limit_s: number;
        left_s: number;
        due_at?: string | null;
        needed_s: number;
        split_available: boolean;
        first_part_taken: boolean;
        last?: { started_at: string; ended_at: string; seconds: number; counts: 'full' | 'first_part' | 'second_part' | 'none' } | null;
    };
    day?: { driven_s: number; limit_s: number; left_s: number; extended?: { limit_s: number; per_week: number; used: number } | null };
    duty?: { elapsed_s: number; limit_s: number; left_s: number; ends_at?: string | null; rest_until?: string | null };
    week?: { kind: 'driving_week' | 'duty_8_days'; used_s: number; limit_s: number; left_s: number; fortnight?: { used_s: number; limit_s: number; left_s: number } | null };
    last_rest?: { seconds: number; required_s: number; reduced_s?: number | null; enough: boolean } | null;
    timeline?: { from?: string | null; to?: string; segments: HoursSegment[] };
    shift?: { id: string; start_at?: string | null; end_at?: string | null } | null;
}

/* -- Signals ------------------------------------------------------------------------------ */

let version = 0;
const listeners = new Set<() => void>();

/** Something about the driver's shifts or hours changed on the server: every hook here reads again. */
export function bumpShifts(): void {
    version += 1;
    for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useShiftsVersion(): number {
    return useSyncExternalStore(subscribe, () => version, () => version);
}

/* -- Helpers ------------------------------------------------------------------------------ */

/** The phone's own timezone name, when the runtime can say. */
export function deviceTimezone(): string | undefined {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return typeof zone === 'string' && zone.includes('/') ? zone : undefined;
    } catch {
        return undefined;
    }
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A local day as YYYY-MM-DD. */
export function dayKeyOf(date: Date): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Monday of the week a day is in, as YYYY-MM-DD. */
export function mondayOf(date: Date = new Date()): string {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const offset = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - offset);
    return dayKeyOf(d);
}

/** A YYYY-MM-DD moved by some days. */
export function addDays(day: string, days: number): string {
    const [y, m, d] = day.split('-').map(Number);
    return dayKeyOf(new Date(y, m - 1, d + days));
}

function bodyOf<T>(raw: unknown): T | undefined {
    if (!raw || typeof raw !== 'object' || isQueuedAck(raw)) return undefined;
    return ((raw as { data?: unknown }).data && !Array.isArray((raw as { data?: unknown }).data) ? (raw as { data: unknown }).data : raw) as T;
}

const weekOf = (raw: unknown) => {
    const body = bodyOf<ShiftWeek>(raw);
    return body && Array.isArray(body.shifts) ? body : undefined;
};
const availabilityOf = (raw: unknown) => {
    const body = bodyOf<Availability>(raw);
    return body && Array.isArray(body.weekly) ? body : undefined;
};
const hoursOf = (raw: unknown) => {
    const body = bodyOf<Hours>(raw);
    return body && 'rules' in body ? body : undefined;
};

/* -- The week's shifts ---------------------------------------------------------------- */

export function useShiftWeek(driverId?: string, from: string = mondayOf(), reloadKey: string | number = 0, enabled = true) {
    const { adapter } = useFleetbase();
    const timezone = deviceTimezone();
    const to = addDays(from, 6);
    const path = driverId && enabled ? `drivers/${driverId}/shifts` : undefined;
    const params = timezone ? { from, to, timezone } : { from, to };
    const [kept, setKept] = useCachedState<{ week: ShiftWeek; at: number }>(path, params, (raw, at) => {
        const week = weekOf(raw);
        return week ? { week, at } : undefined;
    });
    const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
    const [error, setError] = useState<unknown>(null);
    const signal = useShiftsVersion();
    const paramsKey = JSON.stringify(params);

    const load = useCallback(async () => {
        if (!path) return;
        setState('loading');
        try {
            const raw = await cachedGet(adapter, path, JSON.parse(paramsKey));
            const week = weekOf(raw);
            if (week) setKept({ week, at: Date.now() });
            setState('idle');
            setError(null);
        } catch (err) {
            setState('failed');
            setError(err);
        }
    }, [adapter, path, paramsKey, setKept]);

    useEffect(() => {
        void load();
    }, [load, reloadKey, signal]);

    /** "Got it": the mark comes off here at once, and on the server when there is signal. */
    const markSeen = useCallback(
        async (shiftId: string) => {
            if (!driverId) return;
            setKept((previous) => (previous ? { ...previous, week: clearChange(previous.week, shiftId) } : previous));
            try {
                await adapter.post(`drivers/${driverId}/shifts/${shiftId}/seen`, {});
            } catch {
                // An answer the server refused leaves the mark as the next read finds it.
            }
        },
        [adapter, driverId, setKept]
    );

    return {
        week: kept?.week ?? null,
        readAt: kept?.at,
        isLoading: !kept && state === 'loading',
        isRefreshing: !!kept && state === 'loading',
        failed: state === 'failed',
        error,
        refresh: load,
        markSeen,
    };
}

function clearChange(week: ShiftWeek, shiftId: string): ShiftWeek {
    const clear = (shift: Shift | null) => (shift && shift.id === shiftId ? { ...shift, changed: null } : shift);
    return { ...week, shifts: week.shifts.map((shift) => clear(shift) as Shift), today: clear(week.today), next: clear(week.next) };
}

/* -- When the driver can work ------------------------------------------------------------ */

export type SentState = { kind: 'weekly' | 'time_away' | 'withdraw'; at: number; queued: boolean } | null;

export function useAvailability(driverId?: string, reloadKey: string | number = 0, enabled = true) {
    const { adapter } = useFleetbase();
    const timezone = deviceTimezone();
    const path = driverId && enabled ? `drivers/${driverId}/availability` : undefined;
    const params = timezone ? { timezone } : undefined;
    const [kept, setKept] = useCachedState<{ availability: Availability; at: number }>(path, params, (raw, at) => {
        const availability = availabilityOf(raw);
        return availability ? { availability, at } : undefined;
    });
    const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle');
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState<SentState>(null);
    const [error, setError] = useState<unknown>(null);
    const signal = useShiftsVersion();
    const paramsKey = JSON.stringify(params ?? null);

    const load = useCallback(async () => {
        if (!path) return;
        setState('loading');
        try {
            const raw = await cachedGet(adapter, path, JSON.parse(paramsKey) ?? undefined);
            const availability = availabilityOf(raw);
            if (availability) setKept({ availability, at: Date.now() });
            setState('idle');
        } catch {
            setState('failed');
        }
    }, [adapter, path, paramsKey, setKept]);

    useEffect(() => {
        void load();
    }, [load, reloadKey, signal]);

    const send = useCallback(
        async (kind: NonNullable<SentState>['kind'], method: 'post' | 'delete', url: string, body: Record<string, unknown>, optimistic?: (a: Availability) => Availability) => {
            if (!driverId) return false;
            setBusy(true);
            setError(null);
            try {
                const raw = method === 'post' ? await adapter.post(url, { ...body, ...(timezone ? { timezone } : {}) }) : await adapter.delete(timezone ? `${url}?timezone=${encodeURIComponent(timezone)}` : url);
                const answer = availabilityOf(raw);
                if (answer) {
                    setKept({ availability: answer, at: Date.now() });
                    if (path) putCache(path, params, raw);
                    setSent({ kind, at: Date.now(), queued: false });
                } else {
                    // No signal: it waits in the queue; the screen shows what was asked for as waiting to send.
                    setKept((previous) => (previous && optimistic ? { ...previous, availability: optimistic(previous.availability) } : previous));
                    setSent({ kind, at: Date.now(), queued: isQueuedAck(raw) });
                }
                return true;
            } catch (err) {
                setError(err);
                return false;
            } finally {
                setBusy(false);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [adapter, driverId, path, paramsKey, setKept, timezone]
    );

    const requestWeekly = useCallback(
        (days: WeekdayHours[]) =>
            send('weekly', 'post', `drivers/${driverId}/availability`, { days: days.filter((d) => d.available !== null).map((d) => ({ day: d.day, available: d.available, from: d.from, to: d.to })) }, (a) => ({
                ...a,
                request: { status: 'pending', sent_at: new Date().toISOString(), days },
            })),
        [driverId, send]
    );
    const withdrawWeekly = useCallback(() => send('withdraw', 'delete', `drivers/${driverId}/availability/request`, {}, (a) => ({ ...a, request: null })), [driverId, send]);
    const requestTimeAway = useCallback(
        (from: string, to: string, reason?: string) =>
            send('time_away', 'post', `drivers/${driverId}/time-away`, { from, to, ...(reason ? { reason } : {}) }, (a) => ({
                ...a,
                time_away: [...a.time_away, { id: `local-${Date.now()}`, from, to, status: 'pending', reason, sent_at: new Date().toISOString() }],
            })),
        [driverId, send]
    );
    const withdrawTimeAway = useCallback(
        (id: string) => send('withdraw', 'delete', `drivers/${driverId}/time-away/${id}`, {}, (a) => ({ ...a, time_away: a.time_away.filter((item) => item.id !== id) })),
        [driverId, send]
    );

    return {
        availability: kept?.availability ?? null,
        readAt: kept?.at,
        isLoading: !kept && state === 'loading',
        failed: state === 'failed' && !kept,
        busy,
        sent,
        error,
        refresh: load,
        requestWeekly,
        withdrawWeekly,
        requestTimeAway,
        withdrawTimeAway,
    };
}

/* -- Hours ---------------------------------------------------------------------------- */

/** How often the clocks are read again while a screen showing them is open. */
const HOURS_EVERY_MS = 60_000;

export function useHours(driverId?: string, reloadKey: string | number = 0, enabled = true) {
    const { adapter } = useFleetbase();
    const timezone = deviceTimezone();
    const path = driverId && enabled ? `drivers/${driverId}/hours` : undefined;
    const params = timezone ? { timezone } : undefined;
    const [kept, setKept] = useCachedState<{ hours: Hours; at: number }>(
        path,
        params,
        (raw, at) => {
            const hours = hoursOf(raw);
            return hours ? { hours, at } : undefined;
        },
        // Clocks from yesterday say nothing about today.
        { maxAgeMs: 12 * 60 * 60 * 1000 }
    );
    const [failed, setFailed] = useState(false);
    const signal = useShiftsVersion();
    const inFlight = useRef(false);
    const paramsKey = JSON.stringify(params ?? null);

    const load = useCallback(async () => {
        if (!path || inFlight.current) return;
        inFlight.current = true;
        try {
            const raw = await cachedGet(adapter, path, JSON.parse(paramsKey) ?? undefined);
            const hours = hoursOf(raw);
            if (hours) setKept({ hours, at: Date.now() });
            setFailed(false);
        } catch {
            setFailed(true);
        } finally {
            inFlight.current = false;
        }
    }, [adapter, path, paramsKey, setKept]);

    useEffect(() => {
        void load();
        if (!path) return;
        const timer = setInterval(() => void load(), HOURS_EVERY_MS);
        return () => clearInterval(timer);
    }, [load, path, reloadKey, signal]);

    return { hours: kept?.hours ?? null, fetchedAt: kept?.at, failed, refresh: load };
}
