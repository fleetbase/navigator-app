/**
 * How the vehicle screens put dates, papers and service into words. Shared so
 * My vehicle's rows and the screens they open never word the same thing twice
 * differently.
 */
import { formatClock, formatDay, formatNumber } from '../../format';
import { currentLocale } from '../../i18n';
import type { VehiclePaper } from '../../data/useVehicleRecords';

type T = (key: string, options?: Record<string, unknown>) => string;

export const sameDay = (iso: string | null | undefined, day = new Date()) => {
    if (!iso) return false;
    const at = new Date(iso);
    return at.getFullYear() === day.getFullYear() && at.getMonth() === day.getMonth() && at.getDate() === day.getDate();
};

/** "today 06:40" for today, "Fri 27 Nov" otherwise. */
export function whenWords(iso: string | null | undefined, t: T): string {
    if (!iso) return '';
    return sameDay(iso) ? t('myVehicle.todayAt', { time: formatClock(iso) }) : formatDay(iso, { weekday: true });
}

/** "14 Dec", or "14 Dec 2027" when it is not this year. */
export function paperDay(day?: string | null): string {
    if (!day) return '';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(day);
    if (Number.isNaN(d.getTime())) return '';
    const thisYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
}

/** A paper's short name for a sentence: "Insurance", "MOT"; the title for anything else. */
export function paperShortName(paper: VehiclePaper, t: T): string {
    return t(`myVehicle.papers.short.${paper.type}`, { defaultValue: paper.title });
}

/** "Service A due in 388 km", "Service A due 12 Dec", "Service A due now". */
export function serviceLine(next: { name?: string | null; is_due?: boolean; due_in_distance?: number | null; next_due_date?: string | null; odometer_unit?: string | null }, t: T): string {
    const name = next.name || t('myVehicle.service.default');
    if (next.is_due) return t('myVehicle.service.dueNow', { name });
    if (next.due_in_distance != null && next.due_in_distance >= 0) return t('myVehicle.service.dueIn', { name, distance: `${formatNumber(next.due_in_distance)} ${next.odometer_unit ?? 'km'}` });
    if (next.next_due_date) return t('myVehicle.service.dueOn', { name, date: paperDay(next.next_due_date) });
    return name;
}

/** "Thu 09:00" within the coming week, "3 Dec 09:00" further off: when booked work is. */
export function bookedWhen(iso: string): string {
    const at = new Date(iso);
    if (Number.isNaN(at.getTime())) return '';
    const days = (at.getTime() - Date.now()) / 86400000;
    const day = days >= -1 && days < 6 ? at.toLocaleDateString(currentLocale(), { weekday: 'short' }) : formatDay(iso);
    return `${day} ${formatClock(iso)}`;
}
