/**
 * An issue's history as the driver reads it (Issues C): one thread, oldest at
 * the top — the report and its photos, status and urgency changes, dispatch's
 * notes and the driver's replies — built from `GET issues/{id}/timeline`.
 *
 * Changes the driver has no use for (who it was assigned to, the record's
 * links) are left out; the console shows them.
 */
import type { IssueRecord, IssueTimelineEvent } from '../../data/useIssues';
import { instantOf } from '../../data/issueFollow';
import { groupOf, isUntouchedStatus, type IssueGroup } from './issueTaxonomy';

export type ThreadItem =
    | { kind: 'report'; id: string; at?: string | null; text: string; photos: string[] }
    | { kind: 'note'; id: string; at?: string | null; mine: boolean; actor?: string | null; text: string }
    | { kind: 'photos'; id: string; at?: string | null; mine: boolean; actor?: string | null; urls: string[] }
    | { kind: 'status'; id: string; at?: string | null; mine: boolean; actor?: string | null; to: string; from?: string | null }
    | { kind: 'priority'; id: string; at?: string | null; mine: boolean; actor?: string | null; to: string }
    | { kind: 'removed'; id: string; at?: string | null; mine: boolean; actor?: string | null };

/** The driver did it: the server says so (0.7.4); before that, their own name on it is the best sign. */
export function isMine(event: IssueTimelineEvent, driverName?: string | null): boolean {
    if (typeof event.meta?.by_you === 'boolean') return event.meta.by_you;
    return !!driverName && !!event.actor_name && event.actor_name === driverName;
}

const isPhoto = (event: IssueTimelineEvent) => event.type === 'document_uploaded' && !!event.meta?.file_url && (!event.meta.file_content_type || String(event.meta.file_content_type).startsWith('image/'));
const near = (a?: string | null, b?: string | null, ms = 5 * 60_000) => Math.abs(instantOf(a) - instantOf(b)) <= ms;

export function buildThread(issue: IssueRecord, events: IssueTimelineEvent[], driverName?: string | null): ThreadItem[] {
    const items: ThreadItem[] = [];
    const opened = events.find((event) => event.type === 'issue_opened');
    const reportAt = opened?.created_at ?? issue.created_at;
    // The photos sent with the report sit under it, as they were sent with it.
    const withReport = new Set(events.filter((event) => isPhoto(event) && isMine(event, driverName) && near(event.created_at, reportAt)).map((event) => event.id));

    items.push({ kind: 'report', id: 'report', at: reportAt, text: (issue.report ?? '').trim(), photos: events.filter((event) => withReport.has(event.id)).map((event) => String(event.meta?.file_url)) });

    for (const event of events) {
        const mine = isMine(event, driverName);
        const base = { id: event.id, at: event.created_at, mine, actor: event.actor_name };
        if (event.type === 'issue_opened' || withReport.has(event.id)) continue;
        if (event.type === 'correspondence_added') {
            if (event.description) items.push({ ...base, kind: 'note', text: event.description });
            continue;
        }
        if (isPhoto(event)) {
            const last = items[items.length - 1];
            // Several photos at once read as one row.
            if (last?.kind === 'photos' && last.mine === mine && last.actor === event.actor_name && near(last.at, event.created_at, 2 * 60_000)) {
                last.urls.push(String(event.meta?.file_url));
                last.at = event.created_at;
            } else {
                items.push({ ...base, kind: 'photos', urls: [String(event.meta?.file_url)] });
            }
            continue;
        }
        if (event.type === 'document_removed') {
            items.push({ ...base, kind: 'removed' });
            continue;
        }
        if (event.meta?.field === 'status' && typeof event.meta.to === 'string') {
            items.push({ ...base, kind: 'status', to: event.meta.to, from: typeof event.meta.from === 'string' ? event.meta.from : null });
            continue;
        }
        if (event.meta?.field === 'priority' && typeof event.meta.to === 'string') {
            items.push({ ...base, kind: 'priority', to: event.meta.to });
        }
    }
    return items;
}

/** Whether somebody in the office has looked at it: a status past "filed", or anything they did. */
export function isSeen(issue: IssueRecord, events: IssueTimelineEvent[], driverName?: string | null): boolean {
    if (!isUntouchedStatus(issue.status)) return true;
    return events.some((event) => event.type !== 'issue_opened' && !isMine(event, driverName));
}

/** The newest thing dispatch did, for the update sheet and the resolved card. */
export function latestFromDispatch(items: ThreadItem[]): Extract<ThreadItem, { kind: 'note' | 'status' }> | undefined {
    for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i];
        if ((item.kind === 'note' || item.kind === 'status') && !item.mine) return item;
    }
    return undefined;
}

/** Dispatch's newest note. */
export function latestNoteFromDispatch(items: ThreadItem[]): Extract<ThreadItem, { kind: 'note' }> | undefined {
    for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i];
        if (item.kind === 'note' && !item.mine) return item;
    }
    return undefined;
}

/** The status change that brought it to where it is now, if the history has it. */
export function lastStatusChange(items: ThreadItem[], group: IssueGroup): Extract<ThreadItem, { kind: 'status' }> | undefined {
    for (let i = items.length - 1; i >= 0; i -= 1) {
        const item = items[i];
        if (item.kind === 'status') return groupOf(item.to) === group ? item : undefined;
    }
    return undefined;
}

/** The newest time on the issue, for "seen up to here". */
export function newestAt(issue: IssueRecord, events: IssueTimelineEvent[]): string | undefined {
    let best: string | undefined = issue.latest_update?.created_at ?? undefined;
    for (const event of events) if (event.created_at && (!best || instantOf(event.created_at) > instantOf(best))) best = event.created_at;
    return best;
}

/** A clock time said in a note ("Booked for 09:00") — the update sheet's "Can't make 09:00". */
export function clockIn(text?: string | null): string | undefined {
    const match = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/.exec(text ?? '');
    return match ? `${match[1].padStart(2, '0')}:${match[2]}` : undefined;
}
