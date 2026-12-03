/**
 * Issues — R1 frame s10, R2 frame F3.
 *
 * Two things differ from fuel reports and both matter:
 *
 *   - **`location` is required on create.** `CreateIssueRequest` demands it, so
 *     an issue filed without a fix is rejected by validation. The create screen
 *     therefore has to know whether it has one before it offers to file.
 *   - **The order, the photos and the timeline need FleetOps 0.7.4.** From
 *     there `POST /v1/issues` keeps `order`, the resource returns `order_id`
 *     and `order_tracking_number`, `GET issues/{id}` returns `files`, and
 *     `GET issues/{id}/timeline` exists on the public prefix. An older server
 *     drops the order, returns no files and answers 404 for the timeline, so
 *     all three are read as optional.
 *
 * The scoping trap from fuel-reports repeats exactly: `driver=<public id>`
 * filters, while `driver_uuid` is *ignored* and returns every issue in the
 * company. A test asserts the parameter name.
 *
 * The list resource is flat — `driver_name`, `vehicle_name`, `assignee_name`
 * are strings, not nested objects, unlike the fuel report's `driver`/`vehicle`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import type { GeoPoint } from '../shell/LocationContext';
import { bumpIssueRefresh, primeIssueSeen, useIssueRefresh } from './issueFollow';
import { cachedGet, useCachedState } from './responseCache';

export interface IssueRecord {
    id: string;
    issue_id?: string;
    title?: string | null;
    report?: string | null;
    priority?: string | null;
    type?: string | null;
    category?: string | null;
    status?: string | null;
    tags?: string[] | null;
    driver_name?: string | null;
    vehicle_name?: string | null;
    /** Public id of the vehicle the reporting driver had at the time. */
    vehicle_id?: string | null;
    assignee_name?: string | null;
    reporter_name?: string | null;
    location?: { type?: string; coordinates?: number[] } | null;
    /** Public id of the order the issue is about. */
    order_id?: string | null;
    order_tracking_number?: string | null;
    /** Photos attached to the issue; only on a single read, not in the list. */
    files?: IssueFile[] | null;
    /**
     * The newest note (internal ones excepted) or status change, with who and
     * when (FleetOps 0.7.4): what the list shows as dispatch's latest word.
     */
    latest_update?: IssueLatestUpdate | null;
    resolved_at?: string | null;
    created_at?: string;
    updated_at?: string;
}

export interface IssueLatestUpdate {
    type?: 'note' | 'status' | string;
    text?: string | null;
    from?: string | null;
    to?: string | null;
    actor_name?: string | null;
    /** The driver did it themselves. */
    by_you?: boolean;
    created_at?: string | null;
}

export interface IssueFile {
    id: string;
    url?: string | null;
    original_filename?: string | null;
    content_type?: string | null;
}

/** One entry in an issue's history, as `GET issues/{id}/timeline` returns it. */
export interface IssueTimelineEvent {
    id: string;
    type?: string | null;
    /** The server's own English wording: "Status changed". */
    label?: string | null;
    description?: string | null;
    actor_name?: string | null;
    created_at?: string | null;
    meta?: {
        field?: string;
        from?: unknown;
        to?: unknown;
        file_name?: string;
        file_url?: string;
        file_content_type?: string;
        /** The note's comment id. */
        comment_id?: string;
        /** The driver did it themselves (FleetOps 0.7.4). */
        by_you?: boolean;
    } | null;
}

export type IssueLoadState = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

/** "billing_discrepancies" → "Billing discrepancies". */
export function humanizeTerm(value?: string | null): string | undefined {
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const words = value.trim().replace(/[_-]+/g, ' ').toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The API stores snake_case; the pickers offer Title Case. */
export function toApiTerm(value?: string | null): string | undefined {
    if (typeof value !== 'string' || !value.trim()) return undefined;
    return value.trim().toLowerCase().replace(/[\s/]+/g, '_');
}

/**
 * What to lead the row and the detail header with.
 *
 * An issue filed from the app has no title and no category — the public create
 * endpoint sets neither — so falling back to a generic word printed "Issue"
 * above the report, and again as the header. When there is nothing better, the
 * driver's own words are the heading, and the caller omits the separate body.
 */
export function headingOf(issue?: IssueRecord | null): { heading: string; usedReport: boolean } {
    const title = typeof issue?.title === 'string' && issue.title.trim() ? issue.title.trim() : undefined;
    if (title) return { heading: title, usedReport: false };

    const category = humanizeTerm(issue?.category);
    if (category) return { heading: category, usedReport: false };

    const report = typeof issue?.report === 'string' ? issue.report.trim() : '';
    if (report) return { heading: report, usedReport: true };

    return { heading: '', usedReport: false };
}

function sortIssues(raw: unknown): IssueRecord[] | undefined {
    const rows = Array.isArray(raw) ? raw : (raw as { data?: unknown[] } | null)?.data;
    if (!Array.isArray(rows)) return undefined;
    return [...(rows as IssueRecord[])].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
}

function issueOf(raw: unknown): IssueRecord | undefined {
    const body = ((raw as { data?: unknown } | null)?.data ?? raw) as IssueRecord | null;
    return body && typeof body === 'object' && !Array.isArray(body) && body.id ? body : undefined;
}

const NO_EVENTS: IssueTimelineEvent[] = [];

function eventsOf(raw: unknown): IssueTimelineEvent[] | undefined {
    const rows = (raw as { events?: unknown } | null)?.events;
    if (!Array.isArray(rows)) return undefined;
    return (rows as IssueTimelineEvent[]).filter((e) => !!e?.id).sort((a, b) => String(a.created_at ?? '').localeCompare(String(b.created_at ?? '')));
}

export function useIssues(driverId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    // An issue changed on the server (a push or the socket): ask again.
    const live = useIssueRefresh();
    // Opens on the last list kept on this phone, then asks again in the background.
    const listParams = driverId ? { driver: driverId, sort: '-created_at', limit: 100 } : undefined;
    const [issues, setIssues] = useCachedState<IssueRecord[]>(driverId ? 'issues' : undefined, listParams, (raw) => sortIssues(raw));
    const [state, setState] = useState<IssueLoadState>('idle');
    const [error, setError] = useState<ApiError | null>(null);
    const inFlight = useRef(false);

    const load = useCallback(
        async (mode: 'loading' | 'refreshing' | 'quiet' = 'loading') => {
            if (!driverId || inFlight.current) return;
            inFlight.current = true;
            // Quiet: a kept list is on screen, so no spinner while it is checked.
            setState(mode === 'quiet' ? 'ready' : mode);
            setError(null);
            try {
                // `driver`, never `driver_uuid` — see the note at the top.
                const sorted = sortIssues(await cachedGet(adapter, 'issues', { driver: driverId, sort: '-created_at', limit: 100 })) ?? [];
                setIssues(sorted);
                // The first list on this phone: what is already there has been read.
                primeIssueSeen(sorted.map((issue) => ({ id: issue.id, when: issue.latest_update?.created_at })));
                setState('ready');
            } catch (err) {
                setError(err as ApiError);
                setState('error');
            } finally {
                inFlight.current = false;
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [adapter, driverId, reloadToken, live]
    );

    useEffect(() => {
        void load(issues ? 'quiet' : 'loading');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]);

    return {
        issues,
        state,
        error,
        isLoading: state === 'loading' && !issues,
        isRefreshing: state === 'refreshing',
        failed: state === 'error',
        refresh: useCallback(() => load('refreshing'), [load]),
        retry: useCallback(() => load('loading'), [load]),
    };
}

export interface NewIssue {
    report: string;
    type?: string;
    category?: string;
    priority?: string;
    location: GeoPoint;
    /** Public id of the order the issue is about. */
    order?: string;
    /**
     * Photos, bare base64. They travel in the report's own body (FleetOps
     * 0.7.4 files them on the issue), so a report kept on the phone for want
     * of signal still arrives with them.
     */
    photos?: string[];
}

export function useCreateIssue(driverId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);
    const [queued, setQueued] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const create = useCallback(
        async (draft: NewIssue): Promise<IssueRecord | null> => {
            if (!driverId) {
                setError('missing-driver');
                return null;
            }
            setIsSaving(true);
            setError(null);
            try {
                const body: Record<string, unknown> = {
                    driver: driverId,
                    report: draft.report.trim(),
                    // Required by CreateIssueRequest — never omitted.
                    location: draft.location,
                };
                if (draft.type) body.type = toApiTerm(draft.type);
                if (draft.category) body.category = toApiTerm(draft.category);
                if (draft.priority) body.priority = toApiTerm(draft.priority);
                if (draft.order) body.order = draft.order;
                if (draft.photos?.length) body.photos = draft.photos.slice(0, 5);

                const result = await adapter.post('issues', body);
                if (isQueuedAck(result)) {
                    setQueued(true);
                    return null;
                }
                return ((result as { data?: unknown })?.data ?? result) as IssueRecord;
            } catch (err) {
                setError((err as Error).message);
                return null;
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, driverId]
    );

    return { create, isSaving, queued, error };
}

/**
 * Attaches photos to an issue that already exists.
 *
 * The issue endpoints take no files, but the core file endpoint does the job:
 * `POST /v1/files/base64` with `subject_type: fleet-ops:issue` and
 * `subject_id: <issue public id>` stores the image and points it at the issue
 * (File::setSubjectFromRequest resolves the public id inside the session's
 * company), which is the relation the console reads (`Issue::files`).
 *
 * `subject_id`, not `subject_uuid`: the latter is written to the column as
 * given, and a public id there matches nothing.
 *
 * For photos added to an issue after it was reported (the thread's camera,
 * the update sheet's Photo). Photos sent with the report itself travel in its
 * body instead (`useCreateIssue`).
 */
export function useAttachIssuePhotos() {
    const { adapter } = useFleetbase();
    const [isUploading, setIsUploading] = useState(false);

    /**
     * Sends each photo in turn, saying how far it has got. A photo the queue
     * kept for want of signal counts as on its way, not as failed: the issue
     * exists, so it reaches it later. Returns the photos that did not.
     */
    const attach = useCallback(
        async (issueId: string, photos: string[], onProgress?: (sent: number, total: number) => void): Promise<string[]> => {
            if (!issueId || !photos.length) return [];
            setIsUploading(true);
            const failed: string[] = [];
            try {
                for (let i = 0; i < photos.length; i += 1) {
                    onProgress?.(i, photos.length);
                    try {
                        const result = await adapter.post('files/base64', {
                            data: photos[i],
                            file_name: `issue-${issueId}-${Date.now()}-${i + 1}.jpg`,
                            file_type: 'image',
                            content_type: 'image/jpeg',
                            subject_type: 'fleet-ops:issue',
                            subject_id: issueId,
                        });
                        if (!isQueuedAck(result) && !((result as { data?: { id?: string } })?.data ?? (result as { id?: string }))?.id) failed.push(photos[i]);
                    } catch {
                        failed.push(photos[i]);
                    }
                }
                onProgress?.(photos.length, photos.length);
            } finally {
                setIsUploading(false);
                bumpIssueRefresh();
            }
            return failed;
        },
        [adapter]
    );

    return { attach, isUploading };
}

/**
 * One issue read on its own, with its history.
 *
 * The list row has no photos (the list does not load them) and no history, so
 * the detail screen reads both. Neither read is allowed to cost the screen
 * anything: the row it was opened with is shown meanwhile and stays if a read
 * fails, and a server with no public timeline simply yields no events.
 *
 * The history is oldest first: the thread reads down to the newest, as a
 * conversation does. Read again whenever the issue changes on the server.
 */
export function useIssueDetail(id?: string, seed?: IssueRecord | null, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const live = useIssueRefresh();
    const [issue, setIssue] = useCachedState<IssueRecord>(id ? `issues/${id}` : undefined, undefined, (raw) => issueOf(raw), { fallback: seed ?? null });
    const [keptEvents, setEvents] = useCachedState<IssueTimelineEvent[]>(id ? `issues/${id}/timeline` : undefined, undefined, (raw) => eventsOf(raw));
    // One empty list, not a new one each render: screens key effects on it.
    const events = keptEvents ?? NO_EVENTS;
    // A kept thread is already the answer to show while the server is asked again.
    const [loaded, setLoaded] = useState(keptEvents != null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!id) return;
        let alive = true;
        (async () => {
            try {
                const body = issueOf(await cachedGet(adapter, `issues/${id}`));
                if (alive && body) {
                    setIssue(body);
                    setFailed(false);
                }
            } catch {
                // The row passed in is still true.
                if (alive) setFailed(true);
            }
        })();
        (async () => {
            try {
                const rows = eventsOf(await cachedGet(adapter, `issues/${id}/timeline`)) ?? [];
                if (alive) setEvents(rows);
            } catch {
                // An older server has no public timeline; the two dates on the record are shown instead.
            } finally {
                if (alive) setLoaded(true);
            }
        })();
        return () => {
            alive = false;
        };
    }, [adapter, id, reloadToken, live, setIssue, setEvents]);

    return { issue: issue ?? seed ?? null, events, loaded, failed };
}

export type IssueSendOutcome = 'sent' | 'queued' | 'failed';

/**
 * What the driver can do to an issue they reported: write a note (a comment on
 * the issue, which dispatch reads in the console), and close or reopen it.
 * Both go through the queue when there is no signal.
 */
export function useIssueActions(issueId?: string) {
    const { adapter } = useFleetbase();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const addNote = useCallback(
        async (text: string): Promise<IssueSendOutcome> => {
            const content = text.trim();
            if (!issueId || !content) return 'failed';
            setBusy(true);
            setError(null);
            try {
                const result = await adapter.post('comments', { subject: { type: 'fleet-ops:issue', id: issueId }, content });
                if (isQueuedAck(result)) return 'queued';
                bumpIssueRefresh();
                return 'sent';
            } catch (err) {
                setError((err as Error).message);
                return 'failed';
            } finally {
                setBusy(false);
            }
        },
        [adapter, issueId]
    );

    /** `closed` or `re_opened`; the server refuses anything else from a driver, and says why. */
    const setStatus = useCallback(
        async (status: 'closed' | 're_opened'): Promise<IssueSendOutcome> => {
            if (!issueId) return 'failed';
            setBusy(true);
            setError(null);
            try {
                const result = await adapter.put(`issues/${issueId}`, { status });
                if (isQueuedAck(result)) return 'queued';
                bumpIssueRefresh();
                return 'sent';
            } catch (err) {
                setError((err as Error).message);
                return 'failed';
            } finally {
                setBusy(false);
            }
        },
        [adapter, issueId]
    );

    return { addNote, setStatus, busy, error };
}
