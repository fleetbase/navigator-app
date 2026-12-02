/**
 * What the vehicle screens read besides the vehicle itself — FleetOps 0.7.4.
 *
 *   GET  /v1/vehicles/{id}/documents              the vehicle's papers, with end dates and files
 *   GET  /v1/vehicles/{id}/maintenance-schedules  when it is next due for service
 *   GET  /v1/vehicles/{id}/activity               its logbook: checks, fill-ups, issues, repairs, trailers
 *   GET  /v1/work-orders?vehicle={id}             the work booked on it (read only for a driver)
 *   GET  /v1/issues?vehicle={id}                  every issue on it, whoever reported it
 *   GET  /v1/trailers                             trailers that could be coupled
 *   POST /v1/trailers/{id}/attach | detach        coupling, to the driver's own vehicle only
 *
 * A driver's own token reaches these for the vehicle they are assigned to and
 * no other, so each is asked only for that vehicle.
 *
 * Papers are also **kept on the phone**: the list is held far longer than an
 * ordinary answer, and each paper's file is downloaded into the app's own
 * documents folder, so "Show to an officer" works at a roadside with no signal.
 * A file is fetched again only when the paper changes.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { readJSON, writeJSON } from '../api/storage';
import { cachedGet, peekCacheEntry, useCachedState } from './responseCache';
import type { IssueRecord } from './useIssues';
import type { TrailerRecord, TrailerConnection } from './useTrailers';

type LoadState = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

const unwrap = (raw: unknown): unknown => (raw as { data?: unknown })?.data ?? raw;
const listOf = <T>(raw: unknown): T[] => {
    const body = unwrap(raw);
    return Array.isArray(body) ? (body as T[]) : [];
};

/* -- Papers ----------------------------------------------------------------- */

export type PaperType = 'insurance' | 'registration' | 'roadworthiness' | 'operator_licence' | 'permit' | 'tax' | 'other';
export type PaperStanding = 'valid' | 'expiring' | 'expired' | 'no_expiry';

/**
 * A paper on file. Since the organisation sets its own kinds of paper, each
 * paper also says which kind it is (`kind_id`), what the organisation calls it
 * (`kind_name`: "Insurance certificate", "Insurance sticker") and what its
 * number is called (`number_label`: "Policy number", "Certificate no."). An
 * older server sends none of these, only the fixed `type`.
 */
export interface VehiclePaper {
    id: string;
    type: PaperType | string;
    title: string;
    kind_id?: string | null;
    kind_name?: string | null;
    number_label?: string | null;
    /** Amber from this many days before the end, when the server sends its kind's setting. */
    warn_days?: number | null;
    number?: string | null;
    issuer?: string | null;
    holder?: string | null;
    issued_at?: string | null;
    /** `YYYY-MM-DD`, or null when the paper does not end. */
    expires_at?: string | null;
    /** The server's word when it was read, worked out with the kind's own amber days. */
    status?: PaperStanding | string | null;
    notes?: string | null;
    updated_at?: string | null;
    file?: { id: string; url?: string | null; original_filename?: string | null; content_type?: string | null; file_size?: number | null } | null;
}

/** A kind of paper the vehicle needs, and the driver carries, with no paper on file. */
export interface MissingPaper {
    kind_id: string;
    name: string;
}

/** Whether the paper came from a server that knows kinds of paper (it names the kind itself). */
export const hasKind = (paper: VehiclePaper) => !!(paper.kind_id || paper.kind_name);

/** Amber from this many days before a paper ends, when the server gives neither its kind's days nor its word. */
export const PAPER_WARNING_DAYS = 30;

const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** The local midnight of a `YYYY-MM-DD`, not UTC's: a paper ends on the driver's own calendar. */
export function paperDate(day?: string | null): Date | undefined {
    if (!day) return undefined;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
    const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(day);
    return Number.isNaN(d.getTime()) ? undefined : d;
}

/** Days from today to the paper's end, negative once past; undefined when it does not end. */
export function paperDaysLeft(paper: Pick<VehiclePaper, 'expires_at'>, now = new Date()): number | undefined {
    const end = paperDate(paper.expires_at);
    if (!end) return undefined;
    return Math.round((dayStart(end) - dayStart(now)) / 86400000);
}

/**
 * Ended is worked out on the phone from the end date, not taken from the
 * server's word: papers are read once and shown for weeks without signal, and
 * a paper that was "valid" when it was read can have ended since.
 *
 * Amber is the organisation's: each kind has its own days before the end. With
 * the kind's days on the paper the phone works it out; otherwise it takes the
 * server's word for it. Only an answer with neither (an older server) falls
 * back to 30 days.
 */
export function paperStanding(paper: Pick<VehiclePaper, 'expires_at' | 'status' | 'warn_days'>, now = new Date()): PaperStanding {
    const days = paperDaysLeft(paper, now);
    if (days === undefined) return 'no_expiry';
    if (days < 0) return 'expired';
    if (typeof paper.warn_days === 'number' && paper.warn_days >= 0) return days <= paper.warn_days ? 'expiring' : 'valid';
    // The server's "expired" on a paper that ends today by the phone's calendar: it ends soon, not yet.
    if (paper.status === 'expiring' || paper.status === 'expired') return 'expiring';
    if (paper.status === 'valid') return 'valid';
    return days <= PAPER_WARNING_DAYS ? 'expiring' : 'valid';
}

/** The paper most in need of attention: expired first, then the one ending soonest. */
export function worstPaper(papers: VehiclePaper[], now = new Date()): VehiclePaper | undefined {
    const rank = (p: VehiclePaper) => ({ expired: 0, expiring: 1, valid: 2, no_expiry: 3 })[paperStanding(p, now)];
    return [...papers].sort((a, b) => rank(a) - rank(b) || (paperDaysLeft(a, now) ?? 1e9) - (paperDaysLeft(b, now) ?? 1e9))[0];
}

/** What a summary leads with: an ended paper, then a missing one, then the rest by the worst paper. */
export type PaperAttention = { standing: 'expired' | 'expiring' | 'valid' | 'no_expiry'; paper: VehiclePaper; missing?: undefined } | { standing: 'missing'; missing: MissingPaper; paper?: undefined };

/** The one thing a summary of the papers says first: ended, missing, ends soon, then all in order. */
export function paperAttention(papers: VehiclePaper[], missing: MissingPaper[], now = new Date()): PaperAttention | undefined {
    const worst = worstPaper(papers, now);
    const standing = worst ? paperStanding(worst, now) : undefined;
    if (worst && standing === 'expired') return { standing, paper: worst };
    if (missing[0]) return { standing: 'missing', missing: missing[0] };
    return worst && standing ? { standing, paper: worst } : undefined;
}

/** Papers are shown for this long after they were read: at a roadside, an old copy beats none. */
const PAPERS_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const HELD_KEY = 'vehicle.papers.held';

/**
 * Each paper's file kept on the phone: `{ [fileId]: { name, version, contentType } }`. The name only:
 * iOS moves the app's documents folder on an update, so a full path kept here would go stale.
 */
type HeldPapers = Record<string, { name: string; version: string; contentType?: string | null }>;

const papersDir = (files: NonNullable<ReturnType<typeof fs>>) => `${files.DocumentDirectoryPath}/vehicle-papers`;

const fs = () => {
    try {
        const module = require('react-native-fs');
        return (module.default ?? module) as typeof import('react-native-fs').default;
    } catch {
        return null;
    }
};

const extensionOf = (paper: VehiclePaper) => {
    const type = (paper.file?.content_type ?? '').toLowerCase();
    if (type.includes('pdf')) return 'pdf';
    if (type.includes('png')) return 'png';
    if (type.includes('webp')) return 'webp';
    if (type.includes('heic')) return 'heic';
    const name = paper.file?.original_filename ?? '';
    const ext = /\.([a-z0-9]{2,5})$/i.exec(name)?.[1];
    return ext ? ext.toLowerCase() : 'jpg';
};

/** The phone's copy of a paper's file, when it has one. */
export function heldPaperFile(paper: VehiclePaper): { path: string; contentType?: string | null } | undefined {
    const files = fs();
    const held = readJSON<HeldPapers>(HELD_KEY, {});
    const entry = paper.file?.id ? held[paper.file.id] : undefined;
    return files && entry?.name ? { path: `${papersDir(files)}/${entry.name}`, contentType: entry.contentType } : undefined;
}

/**
 * Downloads every paper's file the phone does not hold yet (or holds an older
 * copy of), and drops the files of papers no longer listed. Signed URLs last
 * about two hours, so this runs straight after a fresh read.
 */
async function keepPapers(papers: VehiclePaper[]): Promise<void> {
    const files = fs();
    if (!files) return;
    const dir = papersDir(files);
    const held = readJSON<HeldPapers>(HELD_KEY, {});
    const next: HeldPapers = {};
    try {
        if (!(await files.exists(dir))) await files.mkdir(dir);
    } catch {
        return;
    }
    for (const paper of papers) {
        const fileId = paper.file?.id;
        const url = paper.file?.url;
        if (!fileId || !url) continue;
        const version = paper.updated_at ?? fileId;
        const kept = held[fileId];
        if (kept?.name && kept.version === version && (await files.exists(`${dir}/${kept.name}`).catch(() => false))) {
            next[fileId] = kept;
            continue;
        }
        const name = `${fileId}.${extensionOf(paper)}`;
        try {
            const result = await files.downloadFile({ fromUrl: url, toFile: `${dir}/${name}` }).promise;
            if (result.statusCode >= 200 && result.statusCode < 300) next[fileId] = { name, version, contentType: paper.file?.content_type };
            else if (kept) next[fileId] = kept;
        } catch {
            if (kept) next[fileId] = kept;
        }
    }
    for (const [fileId, entry] of Object.entries(held)) {
        if (!next[fileId] && entry?.name) await files.unlink(`${dir}/${entry.name}`).catch(() => undefined);
    }
    writeJSON(HELD_KEY, next);
}

type PapersOnFile = { papers: VehiclePaper[]; missing: MissingPaper[] };

const papersOf = (raw: unknown): PapersOnFile | null => {
    const body = unwrap(raw) as { documents?: unknown; missing?: unknown } | null;
    if (!Array.isArray(body?.documents)) return null;
    const papers = body!.documents as VehiclePaper[];
    // A kind with a paper on file is never missing, whatever an answer says.
    const onFile = new Set(papers.map((paper) => paper.kind_id).filter(Boolean));
    const missing = (Array.isArray(body!.missing) ? (body!.missing as Partial<MissingPaper>[]) : []).filter((entry): entry is MissingPaper => !!entry && typeof entry.name === 'string' && !!entry.name.trim() && !onFile.has(entry.kind_id));
    return { papers, missing };
};

const NOTHING: MissingPaper[] = [];

export function useVehiclePapers(vehicleId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const path = vehicleId ? `vehicles/${vehicleId}/documents` : undefined;
    // The whole answer is held, so a missing paper stays missing with no signal too.
    const [onFile, setOnFile] = useCachedState<PapersOnFile>(path, undefined, papersOf, { maxAgeMs: PAPERS_MAX_AGE_MS });
    const [state, setState] = useState<LoadState>('idle');
    const [error, setError] = useState<ApiError | null>(null);
    const [heldVersion, setHeldVersion] = useState(0);

    const load = useCallback(async () => {
        if (!vehicleId) return;
        setState((s) => (s === 'ready' ? 'refreshing' : 'loading'));
        setError(null);
        try {
            const raw = await cachedGet(adapter, `vehicles/${vehicleId}/documents`);
            const next = papersOf(raw) ?? { papers: [], missing: [] };
            setOnFile(next);
            setState('ready');
            void keepPapers(next.papers).then(() => setHeldVersion((n) => n + 1));
        } catch (err) {
            setError(err as ApiError);
            setState('error');
        }
    }, [adapter, vehicleId, setOnFile]);

    useEffect(() => {
        void load();
    }, [load, reloadToken]);

    const readAt = path ? peekCacheEntry(path, undefined, { maxAgeMs: PAPERS_MAX_AGE_MS })?.at : undefined;

    return {
        papers: onFile?.papers ?? [],
        /** Kinds the vehicle needs, that the driver carries, with no paper on file (`[]` from an older server). */
        missing: onFile?.missing ?? NOTHING,
        /** Whether the list has ever been read on this phone. */
        known: onFile !== null,
        /** When the list on screen was read, for "as of" when it could not be read again. */
        readAt,
        heldVersion,
        state,
        error,
        isLoading: state === 'loading' && onFile === null,
        /** The server has no papers endpoint (an older FleetOps): say nothing rather than "none". */
        notSupported: (error as ApiError | null)?.status === 404 && onFile === null,
        failed: state === 'error',
        retry: load,
    };
}

/* -- Service --------------------------------------------------------------- */

export interface ServiceSchedule {
    id: string;
    name?: string | null;
    type?: string | null;
    next_due_date?: string | null;
    next_due_odometer?: number | null;
    next_due_engine_hours?: number | null;
    odometer?: number | null;
    odometer_unit?: string | null;
    due_in_days?: number | null;
    due_in_distance?: number | null;
    is_due?: boolean;
    interval_method?: string | null;
}

export function useServiceSchedule(vehicleId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const path = vehicleId ? `vehicles/${vehicleId}/maintenance-schedules` : undefined;
    const [next, setNext] = useCachedState<ServiceSchedule | false>(path, undefined, (raw) => ((unwrap(raw) as { next?: ServiceSchedule | null })?.next ?? false));
    const [state, setState] = useState<LoadState>('idle');

    useEffect(() => {
        if (!vehicleId) return;
        let gone = false;
        setState('loading');
        cachedGet(adapter, `vehicles/${vehicleId}/maintenance-schedules`)
            .then((raw) => {
                if (gone) return;
                setNext(((unwrap(raw) as { next?: ServiceSchedule | null })?.next ?? false) as ServiceSchedule | false);
                setState('ready');
            })
            .catch(() => !gone && setState('error'));
        return () => {
            gone = true;
        };
    }, [adapter, vehicleId, reloadToken, setNext]);

    return { next: next || undefined, known: next !== null, state };
}

/* -- Work orders ------------------------------------------------------------- */

export interface WorkOrderRecord {
    id: string;
    code?: string | null;
    subject?: string | null;
    category?: string | null;
    status?: string | null;
    priority?: string | null;
    instructions?: string | null;
    assignee_name?: string | null;
    target_name?: string | null;
    opened_at?: string | null;
    due_at?: string | null;
    closed_at?: string | null;
    is_overdue?: boolean;
    meta?: Record<string, unknown> | null;
    /** The issue it was raised for (FleetOps 0.7.4). */
    issue?: { id?: string; title?: string | null; type?: string | null; category?: string | null; status?: string | null; priority?: string | null } | null;
    created_at?: string | null;
}

const CLOSED_WORK = new Set(['closed', 'completed', 'complete', 'done', 'canceled', 'cancelled', 'resolved']);

/** Work that is still to happen: not closed, completed or cancelled. */
export const isBookedWork = (order: WorkOrderRecord) => !CLOSED_WORK.has(String(order.status ?? '').toLowerCase()) && !order.closed_at;

export function useVehicleWorkOrders(vehicleId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const params = vehicleId ? { vehicle: vehicleId, sort: 'due_at', limit: 50 } : undefined;
    const [orders, setOrders] = useCachedState<WorkOrderRecord[]>(vehicleId ? 'work-orders' : undefined, params, (raw) => listOf<WorkOrderRecord>(raw));
    const [state, setState] = useState<LoadState>('idle');
    const key = JSON.stringify(params ?? null);

    useEffect(() => {
        const query = JSON.parse(key) as Record<string, unknown> | null;
        if (!query) return;
        let gone = false;
        setState('loading');
        cachedGet(adapter, 'work-orders', query)
            .then((raw) => {
                if (gone) return;
                setOrders(listOf<WorkOrderRecord>(raw));
                setState('ready');
            })
            .catch(() => !gone && setState('error'));
        return () => {
            gone = true;
        };
    }, [adapter, key, reloadToken, setOrders]);

    const booked = useMemo(() => (orders ?? []).filter(isBookedWork), [orders]);
    return { orders: orders ?? [], booked, known: orders !== null, state, isLoading: state === 'loading' && orders === null, failed: state === 'error' && orders === null };
}

/* -- Issues on the vehicle ----------------------------------------------------- */

/** Every issue filed against the vehicle, by anyone, newest first. */
export function useVehicleIssues(vehicleId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const params = vehicleId ? { vehicle: vehicleId, sort: '-created_at', limit: 50 } : undefined;
    const [issues, setIssues] = useCachedState<IssueRecord[]>(vehicleId ? 'issues' : undefined, params, (raw) => listOf<IssueRecord>(raw));
    const [state, setState] = useState<LoadState>('idle');
    const key = JSON.stringify(params ?? null);

    useEffect(() => {
        const query = JSON.parse(key) as Record<string, unknown> | null;
        if (!query) return;
        let gone = false;
        setState('loading');
        cachedGet(adapter, 'issues', query)
            .then((raw) => {
                if (gone) return;
                // The filter is the server's; a row on another vehicle is still not shown as this one's.
                setIssues(listOf<IssueRecord>(raw).filter((issue) => !issue.vehicle_id || issue.vehicle_id === query.vehicle));
                setState('ready');
            })
            .catch(() => !gone && setState('error'));
        return () => {
            gone = true;
        };
    }, [adapter, key, reloadToken, setIssues]);

    return { issues: issues ?? [], known: issues !== null, state, isLoading: state === 'loading' && issues === null, failed: state === 'error' && issues === null };
}

/* -- The logbook ------------------------------------------------------------------ */

export type VehicleEventKind = 'check' | 'fuel' | 'issue' | 'repair' | 'trailer';

export interface VehicleEvent {
    id: string;
    kind: VehicleEventKind;
    /** passed / failed, filled, reported, booked / completed, attached / detached. */
    action: string;
    at: string;
    by?: { name?: string | null; you?: boolean } | null;
    record: Record<string, unknown> & { id?: string };
}

export function useVehicleActivity(vehicleId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const params = vehicleId ? { limit: 50 } : undefined;
    const path = vehicleId ? `vehicles/${vehicleId}/activity` : undefined;
    const [events, setEvents] = useCachedState<VehicleEvent[]>(path, params, (raw) => ((unwrap(raw) as { events?: VehicleEvent[] })?.events ?? null) as VehicleEvent[] | null);
    const [next, setNext] = useState<string | null>(null);
    const [state, setState] = useState<LoadState>('idle');
    const [error, setError] = useState<ApiError | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);

    const load = useCallback(
        async (mode: 'loading' | 'refreshing' = 'loading') => {
            if (!vehicleId) return;
            setState(mode);
            setError(null);
            try {
                const body = unwrap(await cachedGet(adapter, `vehicles/${vehicleId}/activity`, { limit: 50 })) as { events?: VehicleEvent[]; next?: string | null };
                setEvents(body?.events ?? []);
                setNext(body?.next ?? null);
                setState('ready');
            } catch (err) {
                setError(err as ApiError);
                setState('error');
            }
        },
        [adapter, vehicleId, setEvents]
    );

    const loadMore = useCallback(async () => {
        if (!vehicleId || !next || loadingMore) return;
        setLoadingMore(true);
        try {
            const body = unwrap(await adapter.get(`vehicles/${vehicleId}/activity`, { limit: 50, before: next })) as { events?: VehicleEvent[]; next?: string | null };
            setEvents((previous) => [...(previous ?? []), ...(body?.events ?? [])]);
            setNext(body?.next ?? null);
        } catch {
            // The page already shown stays; the end of the list just does not grow.
        } finally {
            setLoadingMore(false);
        }
    }, [adapter, vehicleId, next, loadingMore, setEvents]);

    useEffect(() => {
        void load();
    }, [load, reloadToken]);

    return {
        events: events ?? [],
        known: events !== null,
        state,
        error,
        isLoading: state === 'loading' && events === null,
        isRefreshing: state === 'refreshing',
        failed: state === 'error' && events === null,
        hasMore: !!next,
        loadingMore,
        loadMore,
        refresh: useCallback(() => load('refreshing'), [load]),
        retry: useCallback(() => load('loading'), [load]),
    };
}

/* -- Trailers: coupling ------------------------------------------------------------- */

/** The organisation's trailers, for "Attach another". */
export function useTrailerList(enabled: boolean) {
    const { adapter } = useFleetbase();
    const [trailers, setTrailers] = useCachedState<TrailerRecord[]>(enabled ? 'trailers' : undefined, { limit: 100 }, (raw) => listOf<TrailerRecord>(raw));
    const [state, setState] = useState<LoadState>('idle');

    useEffect(() => {
        if (!enabled) return;
        let gone = false;
        setState('loading');
        cachedGet(adapter, 'trailers', { limit: 100 })
            .then((raw) => {
                if (gone) return;
                setTrailers(listOf<TrailerRecord>(raw));
                setState('ready');
            })
            .catch(() => !gone && setState('error'));
        return () => {
            gone = true;
        };
    }, [adapter, enabled, setTrailers]);

    return { trailers: trailers ?? [], state, isLoading: state === 'loading' && trailers === null, failed: state === 'error' && trailers === null };
}

export type CouplingOutcome = 'done' | 'queued' | 'refused' | 'failed';

/**
 * Attach and detach. Both go through the adapter, so one made without signal
 * is sent later; the server refuses a vehicle that is not the driver's own
 * (403) and a trailer already behind another vehicle (409), and both are said.
 */
export function useTrailerCoupling() {
    const { adapter } = useFleetbase();
    const [busy, setBusy] = useState<string | null>(null);
    const [outcome, setOutcome] = useState<{ kind: CouplingOutcome; message?: string } | null>(null);

    const run = useCallback(
        async (key: string, path: string, body: Record<string, unknown>): Promise<CouplingOutcome> => {
            setBusy(key);
            setOutcome(null);
            try {
                const raw = await adapter.post(path, body);
                const kind: CouplingOutcome = isQueuedAck(raw) ? 'queued' : 'done';
                setOutcome({ kind });
                return kind;
            } catch (err) {
                const status = (err as ApiError).status;
                const kind: CouplingOutcome = status === 403 || status === 409 ? 'refused' : 'failed';
                setOutcome({ kind, message: (err as Error).message });
                return kind;
            } finally {
                setBusy(null);
            }
        },
        [adapter]
    );

    const attach = useCallback((trailerId: string, vehicleId: string) => run(`attach:${trailerId}`, `trailers/${trailerId}/attach`, { vehicle: vehicleId, source: 'driver_app' }), [run]);
    const detach = useCallback((trailerId: string) => run(`detach:${trailerId}`, `trailers/${trailerId}/detach`, {}), [run]);

    return { attach, detach, busy, outcome, clear: useCallback(() => setOutcome(null), []) };
}

/** When a trailer was coupled to the vehicle it is behind now. */
export const coupledAt = (trailer?: TrailerRecord | null): string | undefined => (trailer?.current_connection as TrailerConnection | null | undefined)?.connected_at ?? trailer?.attached_at ?? undefined;

/* -- When the vehicle was last read ------------------------------------------------- */

/** When the vehicle record on screen was read, for the no-signal line. */
export function vehicleReadAt(vehicleId?: string): number | undefined {
    return vehicleId ? peekCacheEntry(`vehicles/${vehicleId}`)?.at : undefined;
}
