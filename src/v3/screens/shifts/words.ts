/**
 * How shifts and hours are written: "4 h 50", "45 min", "07:00–15:30",
 * "Mon 30", "Thu 3 Dec", "30 Nov – 6 Dec".
 */
import { currentLocale } from '../../i18n';
import { formatClock } from '../../format';
import type { Shift } from '../../data/shifts';

/** "4 h 50", "1 h 05", "9 h", "45 min", "0 min". Hours and minutes, never seconds. */
export function hm(seconds?: number | null): string {
    const minutes = Math.max(0, Math.floor((seconds ?? 0) / 60));
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/** "07:00–15:30". */
export function hoursOf(shift?: Pick<Shift, 'start_at' | 'end_at'> | null): string {
    if (!shift) return '';
    return `${formatClock(shift.start_at)}–${formatClock(shift.end_at)}`;
}

/** "07:00–15:30" from two times written as HH:MM. */
export function span(from?: string | null, to?: string | null): string {
    return `${from ?? ''}–${to ?? ''}`;
}

function dateOf(day: string): Date {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d);
}

/** "Mon 30". */
export function dayShort(day: string): string {
    const date = dateOf(day);
    return `${date.toLocaleDateString(currentLocale(), { weekday: 'short' })} ${date.getDate()}`;
}

/** "Thu 3 Dec". */
export function dayMonth(day: string): string {
    const date = dateOf(day);
    return `${date.toLocaleDateString(currentLocale(), { weekday: 'short' })} ${date.getDate()} ${date.toLocaleDateString(currentLocale(), { month: 'short' })}`;
}

/** "24 Dec". */
export function dateMonth(day: string): string {
    const date = dateOf(day);
    return `${date.getDate()} ${date.toLocaleDateString(currentLocale(), { month: 'short' })}`;
}

/** "30 Nov – 6 Dec", or "24 – 28 Dec" inside one month. */
export function range(from: string, to: string): string {
    const a = dateOf(from);
    const b = dateOf(to);
    const month = (d: Date) => d.toLocaleDateString(currentLocale(), { month: 'short' });
    if (from === to) return `${b.getDate()} ${month(b)}`;
    return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear() ? `${a.getDate()} – ${b.getDate()} ${month(b)}` : `${a.getDate()} ${month(a)} – ${b.getDate()} ${month(b)}`;
}

/** "Mon", "Tue" … for a weekday number, 1 = Monday. */
export function weekdayName(day: number): string {
    // 2001-01-01 was a Monday.
    return new Date(2001, 0, day).toLocaleDateString(currentLocale(), { weekday: 'short' });
}

/** "07–16" for the availability tiles: whole hours, minutes only when there are some. */
export function compactSpan(from?: string | null, to?: string | null): string {
    const short = (time?: string | null) => (time ? (time.endsWith(':00') ? time.slice(0, 2) : time) : '');
    return `${short(from)}–${short(to)}`;
}

/** Minutes from midnight of an HH:MM, and back. */
export function minutesOf(time?: string | null): number {
    if (!time) return 0;
    const [h, m] = time.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
}

export function timeOf(minutes: number): string {
    const clamped = Math.max(0, Math.min(23 * 60 + 59, minutes));
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}
