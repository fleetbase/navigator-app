/**
 * Fuel reports — R1 frame s09, R2 frame F2.
 *
 * Scoping matters more than usual here. `GET /v1/fuel-reports` accepts
 * **`driver=<public id>`**; `driver_uuid` and `driver_assigned` are *ignored*
 * and silently return every driver's reports in the company. Getting that wrong
 * shows one driver another's fuel spend, so the query is built in one place and
 * the parameter name is asserted in a test.
 *
 * What the public resource actually carries (Http/Resources/v1/FuelReport):
 * odometer, amount, currency, volume, metric_unit, type, status, location,
 * vehicle, driver, timestamps, and from FleetOps 0.7.4 what the driver wrote at
 * the pump: `station`, `fuel_type`, `note` and the receipt `files`. `meta`,
 * `source`, `provider` and `fuel_provider_transaction_uuid` are all wrapped in
 * `isInternalRequest()`, so the driver-facing API cannot read them — see
 * FuelLogScreen for what that costs the design.
 *
 * An older server ignores the three new fields on create and returns none of
 * them, so everything that reads them treats them as optional.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFleetbase, useQueue, isQueuedAck, readJSON, writeJSON, type QueuedMutation } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { formatNumber, storedDigits, type DistanceUnit } from '../format';
import { cachedGet, useCachedState } from './responseCache';

export interface FuelReportRecord {
    id: string;
    status?: string;
    type?: string | null;
    odometer?: string | number | null;
    volume?: string | number | null;
    metric_unit?: string | null;
    amount?: string | number | null;
    currency?: string | null;
    location?: { type?: string; coordinates?: number[] } | null;
    vehicle?: { id?: string; name?: string; plate_number?: string | null; make?: string | null; model?: string | null; year?: string | number | null; fuel_capacity?: string | number | null } | null;
    driver?: { id?: string; name?: string } | string | null;
    /** Where the driver filled up, in their own words. */
    station?: string | null;
    /** What went in the tank, in their own words. */
    fuel_type?: string | null;
    note?: string | null;
    /** The receipt photos. */
    files?: FuelReportFile[] | null;
    /** When the fill-up happened, as the receipt said (FleetOps 0.7.4); else it is when the report was made. */
    filled_at?: string | null;
    /** What the app's own checks noticed when it was saved ("odometer_behind", "over_tank", "price_off"). */
    flags?: string[] | null;
    created_at?: string;
    updated_at?: string;
    /** Set only on a fill-up kept on the phone, not yet sent: the queue entry it is. */
    local?: FuelLocal | null;
}

/** A fill-up saved on the phone and waiting for signal. */
export interface FuelLocal {
    queueId: string;
    /** `failed`: the server said no; it stays until the driver tries again or removes it. */
    status: 'pending' | 'syncing' | 'failed';
    /** The receipt, as it will be sent (bare base64). */
    photos: string[];
    lastError?: string;
}

export interface FuelReportFile {
    id: string;
    url?: string | null;
    original_filename?: string | null;
    content_type?: string | null;
}

export type FuelLoadState = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

const num = (v: unknown): number | undefined => {
    if (v == null || v === '') return undefined;
    const n = typeof v === 'string' ? Number(v) : (v as number);
    return Number.isFinite(n) ? n : undefined;
};

/** Litres, however the instance spelled the unit. */
function isLitres(unit?: string | null): boolean {
    return typeof unit === 'string' && /^(l|ltr|litre|liter|litres|liters)$/i.test(unit.trim());
}

export interface Economy {
    /** L/100km for metric records, MPG for gallons. */
    value: number;
    unit: 'L/100km' | 'mpg';
    /** Distance covered since the previous fill, in the odometer's own units. */
    distance: number;
}

/**
 * Economy is derived, not stored — there is no field for it. It needs the
 * *previous* fill on the same vehicle, so the first report of any vehicle
 * legitimately has none, and the screen says so rather than showing a zero.
 *
 * The odometer carries no unit of its own, so it is read as km beside litres and
 * as miles beside gallons. Anything else returns undefined rather than guessing.
 */
export function computeEconomy(previous?: FuelReportRecord | null, current?: FuelReportRecord | null): Economy | undefined {
    if (!previous || !current) return undefined;
    const from = num(previous.odometer);
    const to = num(current.odometer);
    const volume = num(current.volume);
    if (from == null || to == null || volume == null || volume <= 0) return undefined;

    const distance = to - from;
    // A non-advancing odometer means a correction or a re-entry, not 0 economy.
    if (!(distance > 0)) return undefined;

    if (isLitres(current.metric_unit)) {
        return { value: (volume / distance) * 100, unit: 'L/100km', distance };
    }
    if (typeof current.metric_unit === 'string' && /^(gal|gallon|gallons)$/i.test(current.metric_unit.trim())) {
        return { value: distance / volume, unit: 'mpg', distance };
    }
    return undefined;
}

export interface FuelRow {
    report: FuelReportRecord;
    economy?: Economy;
    /** The fill this one is measured against, so detail can show it too. */
    previous?: FuelReportRecord;
}

/** Newest first for display; economy needs the pair either side of each row. */
export function withEconomy(reports: FuelReportRecord[]): FuelRow[] {
    const byVehicle = new Map<string, FuelReportRecord[]>();
    for (const r of reports) {
        const key = r.vehicle?.id ?? r.vehicle?.name ?? '—';
        const list = byVehicle.get(key) ?? [];
        list.push(r);
        byVehicle.set(key, list);
    }

    const economyFor = new Map<string, Economy | undefined>();
    const previousFor = new Map<string, FuelReportRecord | undefined>();
    for (const list of byVehicle.values()) {
        // Ascending odometer within a vehicle, so "previous fill" is meaningful.
        const ordered = [...list].sort((a, b) => (num(a.odometer) ?? 0) - (num(b.odometer) ?? 0));
        ordered.forEach((r, i) => {
            economyFor.set(r.id, computeEconomy(ordered[i - 1], r));
            previousFor.set(r.id, ordered[i - 1]);
        });
    }

    return reports.map((report) => ({
        report,
        economy: economyFor.get(report.id),
        previous: previousFor.get(report.id),
    }));
}

export function formatEconomy(economy?: Economy): string | undefined {
    if (!economy) return undefined;
    return `${economy.value.toFixed(1)} ${economy.unit}`;
}

/** Volume as the record spelled it — "38.5 L". */
export function formatVolume(report?: FuelReportRecord | null): string {
    const v = num(report?.volume);
    if (v == null) return '—';
    return report?.metric_unit ? `${v} ${report.metric_unit}` : String(v);
}

export function formatOdometer(report?: FuelReportRecord | null, units: DistanceUnit = 'metric'): string {
    const v = num(report?.odometer);
    if (v == null) return '—';
    return `${formatNumber(v)} ${units === 'imperial' ? 'mi' : 'km'}`;
}

/**
 * `reloadToken` refetches when it changes. The screen cannot ask navigation
 * whether it is focused without dragging a NavigationContainer into its tests,
 * so the navigator owns that question and passes the answer down: log a fill,
 * come back, and the new row is there rather than the list being a snapshot
 * from whenever the tab was first opened.
 */
function sortReports(raw: unknown): FuelReportRecord[] | undefined {
    const rows = Array.isArray(raw) ? raw : (raw as { data?: unknown[] } | null)?.data;
    if (!Array.isArray(rows)) return undefined;
    return [...(rows as FuelReportRecord[])].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
}

export function useFuelReports(driverId?: string, reloadToken = 0) {
    const { adapter } = useFleetbase();
    // Opens on the last list kept on this phone, then asks again in the background.
    const listParams = driverId ? { driver: driverId, sort: '-created_at', limit: 50 } : undefined;
    const [reports, setReports] = useCachedState<FuelReportRecord[]>(driverId ? 'fuel-reports' : undefined, listParams, (raw) => sortReports(raw));
    const [state, setState] = useState<FuelLoadState>('idle');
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
                const raw = (await cachedGet(adapter, 'fuel-reports', { driver: driverId, sort: '-created_at', limit: 50 })) as unknown;
                setReports(sortReports(raw) ?? []);
                setState('ready');
            } catch (err) {
                setError(err as ApiError);
                setState('error');
            } finally {
                inFlight.current = false;
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [adapter, driverId, reloadToken]
    );

    useEffect(() => {
        void load(reports ? 'quiet' : 'loading');
        // `load` already closes over reloadToken; reports is read, not tracked.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]);

    const rows = useMemo(() => (reports ? withEconomy(reports) : []), [reports]);

    return {
        reports,
        rows,
        state,
        error,
        isLoading: state === 'loading' && !reports,
        isRefreshing: state === 'refreshing',
        failed: state === 'error',
        refresh: useCallback(() => load('refreshing'), [load]),
        retry: useCallback(() => load('loading'), [load]),
    };
}

export interface NewFuelReport {
    odometer: string;
    volume: string;
    metricUnit: string;
    amount?: string;
    currency?: string;
    location?: { type: 'Point'; coordinates: [number, number] } | null;
    station?: string;
    fuelType?: string;
    note?: string;
}

/**
 * Creates a report. Goes through the adapter, so losing signal at a pump queues
 * it with its idempotency key rather than failing.
 *
 * `amount` is sent in **minor units** — the API stores and returns money that
 * way ("7325" SGD is $73.25), so the driver's "73.25" is multiplied here rather
 * than being written a hundredfold too small.
 */
export function useCreateFuelReport(driverId?: string) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);
    const [queued, setQueued] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const create = useCallback(
        async (draft: NewFuelReport): Promise<FuelReportRecord | null> => {
            if (!driverId) {
                setError('missing-driver');
                return null;
            }
            setIsSaving(true);
            setError(null);
            try {
                const body: Record<string, unknown> = {
                    driver: driverId,
                    odometer: draft.odometer,
                    volume: draft.volume,
                    metric_unit: draft.metricUnit,
                    status: 'draft',
                };
                const major = num(draft.amount);
                if (major != null) {
                    body.amount = String(Math.round(major * 100));
                    body.currency = draft.currency ?? 'USD';
                }
                if (draft.location) body.location = draft.location;
                if (draft.station?.trim()) body.station = draft.station.trim();
                if (draft.fuelType?.trim()) body.fuel_type = draft.fuelType.trim();
                if (draft.note?.trim()) body.note = draft.note.trim();

                const result = await adapter.post('fuel-reports', body);
                if (isQueuedAck(result)) {
                    setQueued(true);
                    return null;
                }
                return ((result as { data?: unknown })?.data ?? result) as FuelReportRecord;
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
 * One report, read on its own.
 *
 * The list is cached on the server and a receipt uploaded a moment ago does not
 * clear that cache, so the row a detail screen is opened with can be missing a
 * photo the driver just took. Reading the report itself is never stale. The row
 * is shown meanwhile, and stays if the read fails.
 */
function reportOf(raw: unknown): FuelReportRecord | undefined {
    const body = ((raw as { data?: unknown } | null)?.data ?? raw) as FuelReportRecord | null;
    return body && typeof body === 'object' && !Array.isArray(body) && body.id ? body : undefined;
}

export function useFuelReport(id?: string, seed?: FuelReportRecord | null) {
    const { adapter } = useFleetbase();
    const [report, setReport] = useCachedState<FuelReportRecord>(id ? `fuel-reports/${id}` : undefined, undefined, (raw) => reportOf(raw), { fallback: seed ?? null });

    useEffect(() => {
        if (!id) return;
        let live = true;
        (async () => {
            try {
                const body = reportOf(await cachedGet(adapter, `fuel-reports/${id}`));
                if (live && body) setReport(body);
            } catch {
                // The row passed in is still true; it only lacks what the list did not carry.
            }
        })();
        return () => {
            live = false;
        };
    }, [adapter, id, setReport]);

    return report ?? seed ?? null;
}

/**
 * Attaches receipt photos to a report that already exists.
 *
 * The same route an issue's photos take: `POST /v1/files/base64` with the
 * report as the file's subject, which is the relation the report's `files`
 * reads. The subject type is spelled `fleet-ops:fuel_report`, underscore and
 * all: the server turns the part after the colon straight into a table name,
 * and `fuel-report` names a table that does not exist.
 *
 * Needs the report's id, so it cannot run for a fill-up that was queued
 * offline. Returns how many did not upload.
 */
export function useAttachFuelReceipts() {
    const { adapter } = useFleetbase();
    const [isUploading, setIsUploading] = useState(false);

    const attach = useCallback(
        async (reportId: string, photos: string[]): Promise<number> => {
            if (!reportId || !photos.length) return 0;
            setIsUploading(true);
            let failed = 0;
            try {
                for (let i = 0; i < photos.length; i += 1) {
                    try {
                        const result = await adapter.post('files/base64', {
                            data: photos[i],
                            file_name: `fuel-receipt-${reportId}-${i + 1}.jpg`,
                            file_type: 'image',
                            content_type: 'image/jpeg',
                            subject_type: 'fleet-ops:fuel_report',
                            subject_id: reportId,
                        });
                        if (isQueuedAck(result) || !((result as { data?: { id?: string } })?.data ?? (result as { id?: string }))?.id) failed += 1;
                    } catch {
                        failed += 1;
                    }
                }
            } finally {
                setIsUploading(false);
            }
            return failed;
        },
        [adapter]
    );

    return { attach, isUploading };
}

/* -- Saving, changing and removing a fill-up (design round 3, combined fuel). -- */

/** What a fill-up form sends. Money is in the currency's major units, as typed. */
export interface FuelDraft {
    odometer: string;
    volume: string;
    metricUnit: string;
    amount?: string;
    currency?: string;
    location?: { type: 'Point'; coordinates: [number, number] } | null;
    station?: string;
    fuelType?: string;
    note?: string;
    /** The vehicle filled up (public id); the driver's assigned one when not given. */
    vehicleId?: string;
    /** When it happened, ISO 8601: the receipt's time, or now. */
    filledAt?: string;
    /** What the app's checks noticed and the driver saved anyway. */
    flags?: string[];
    /** The receipt photo(s), bare base64. Sent with the report, so a fill-up kept for signal keeps them. */
    photos?: string[];
}

/** What the vehicle is called, kept beside a fill-up waiting for signal (the queued body only has its id). */
interface LocalLabel {
    vehicleName?: string;
    plate?: string | null;
}

const LABELS_KEY = 'data.fuelLocalLabels';

function readLabels(): Record<string, LocalLabel> {
    const value = readJSON<unknown>(LABELS_KEY, {});
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, LocalLabel>) : {};
}

function keepLabel(queueId: string, label: LocalLabel | undefined, live: string[]): void {
    const was = readLabels();
    const next: Record<string, LocalLabel> = {};
    // Labels for entries that have gone (sent or removed) are dropped on the way.
    for (const id of live) if (was[id]) next[id] = was[id];
    if (label) next[queueId] = label;
    writeJSON(LABELS_KEY, next);
}

/** Digits of a currency's minor unit, as the API stores money: 0 for yen, won..., 2 for the rest. */
export const minorDigits = storedDigits;

/** The body the API takes. `amount` goes in minor units, as the API keeps money. */
export function fuelBody(draft: FuelDraft, driverId?: string): Record<string, unknown> {
    const body: Record<string, unknown> = {
        odometer: draft.odometer.trim(),
        volume: draft.volume.trim(),
        metric_unit: draft.metricUnit,
    };
    if (driverId) body.driver = driverId;
    const major = num(draft.amount);
    if (major != null) {
        body.amount = String(Math.round(major * 10 ** minorDigits(draft.currency)));
        body.currency = (draft.currency ?? 'USD').toUpperCase();
    }
    if (draft.location) body.location = draft.location;
    // Sent empty to clear, so an edit that takes the station out does take it out.
    body.station = draft.station?.trim() ?? '';
    body.fuel_type = draft.fuelType?.trim() ?? '';
    body.note = draft.note?.trim() ?? '';
    if (draft.vehicleId) body.vehicle = draft.vehicleId;
    if (draft.filledAt) body.filled_at = draft.filledAt;
    body.flags = draft.flags ?? [];
    if (draft.photos) body.photos = draft.photos;
    return body;
}

/** A queued fill-up as a row of the log. */
function recordFromQueued(item: QueuedMutation, label?: LocalLabel): FuelReportRecord {
    const body = (item.body ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null);
    return {
        id: `queued:${item.id}`,
        status: 'recorded',
        odometer: (body.odometer as string) ?? null,
        volume: (body.volume as string) ?? null,
        metric_unit: str(body.metric_unit),
        amount: (body.amount as string) ?? null,
        currency: str(body.currency),
        location: (body.location as FuelReportRecord['location']) ?? null,
        station: str(body.station),
        fuel_type: str(body.fuel_type),
        note: str(body.note),
        filled_at: str(body.filled_at),
        flags: Array.isArray(body.flags) ? (body.flags as string[]) : null,
        vehicle: body.vehicle || label?.vehicleName ? { id: str(body.vehicle) ?? undefined, name: label?.vehicleName, plate_number: label?.plate ?? null } : null,
        created_at: new Date(item.createdAt).toISOString(),
        local: { queueId: item.id, status: item.status, photos: Array.isArray(body.photos) ? (body.photos as string[]) : [], lastError: item.lastError },
    };
}

const reportIdOf = (path: string) => path.replace(/^\/+/, '').match(/^fuel-reports\/([^/?]+)/)?.[1];

/**
 * The log as the driver should see it: fill-ups still on the phone first (new
 * ones from the queue), changes and removals not yet sent laid over the ones
 * the server has. Nothing here is guessed: a queued change is what the driver
 * typed, and it is what the server will have once it is sent.
 */
export function withQueued(reports: FuelReportRecord[] | null, items: QueuedMutation[], driverId?: string): FuelReportRecord[] | null {
    // Only this driver's: a handset that changed hands keeps the last driver's work, unsent.
    const fuel = items.filter((item) => /^\/?fuel-reports(\/|$)/.test(item.path) && (!driverId || !(item.body as { driver?: string } | undefined)?.driver || (item.body as { driver?: string }).driver === driverId));
    if (!fuel.length) return reports;
    const labels = readLabels();
    const removed = new Set<string>();
    const changes = new Map<string, Record<string, unknown>>();
    const created: FuelReportRecord[] = [];
    for (const item of fuel) {
        const id = reportIdOf(item.path);
        if (item.method === 'POST' && !id) created.push(recordFromQueued(item, labels[item.id]));
        else if (item.method === 'DELETE' && id) removed.add(id);
        else if (item.method === 'PUT' && id) changes.set(id, { ...(changes.get(id) ?? {}), ...((item.body ?? {}) as Record<string, unknown>) });
    }
    const server = (reports ?? [])
        .filter((report) => !removed.has(report.id))
        .map((report) => {
            const change = changes.get(report.id);
            if (!change) return report;
            const { photos: _photos, vehicle: _vehicle, driver: _driver, note, ...fields } = change;
            return { ...report, ...(fields as Partial<FuelReportRecord>), note: (note as string) ?? report.note };
        });
    return [...created.reverse(), ...server];
}

export type FuelSaveOutcome = { kind: 'sent'; report: FuelReportRecord } | { kind: 'queued' } | { kind: 'failed'; message: string };

/**
 * Saving, changing and removing the driver's own fill-ups.
 *
 * Every write goes through the adapter, so one made with no signal is kept in
 * the queue with its idempotency key and sent later, receipt and all (the
 * photo travels inside the report's body). A fill-up still in the queue is
 * changed in the queue and removed from it: it has never reached the server.
 */
export function useFuelWrites(driverId?: string) {
    const { adapter, queue } = useFleetbase();
    const [busy, setBusy] = useState(false);

    const save = useCallback(
        async (draft: FuelDraft, existing?: FuelReportRecord | null, label?: LocalLabel): Promise<FuelSaveOutcome> => {
            if (!driverId) return { kind: 'failed', message: 'missing-driver' };
            setBusy(true);
            try {
                // Still on the phone: change what will be sent.
                if (existing?.local) {
                    // A receipt not taken again stays as it was.
                    const ok = queue.amend(existing.local.queueId, fuelBody({ ...draft, photos: draft.photos ?? existing.local.photos }, driverId));
                    if (!ok) return { kind: 'failed', message: 'sending' };
                    keepLabel(existing.local.queueId, label, queue.snapshot().items.map((i) => i.id));
                    return { kind: 'queued' };
                }
                const body = fuelBody(draft, driverId);
                if (!existing) body.status = 'recorded';
                const result = existing ? await adapter.put(`fuel-reports/${existing.id}`, body) : await adapter.post('fuel-reports', body);
                if (isQueuedAck(result)) {
                    if (!existing) keepLabel(result.id, label, queue.snapshot().items.map((i) => i.id));
                    return { kind: 'queued' };
                }
                return { kind: 'sent', report: ((result as { data?: unknown })?.data ?? result) as FuelReportRecord };
            } catch (err) {
                return { kind: 'failed', message: (err as Error)?.message ?? 'failed' };
            } finally {
                setBusy(false);
            }
        },
        [adapter, queue, driverId]
    );

    const remove = useCallback(
        async (report: FuelReportRecord): Promise<FuelSaveOutcome> => {
            setBusy(true);
            try {
                if (report.local) {
                    queue.discard(report.local.queueId);
                    return { kind: 'queued' };
                }
                const result = await adapter.delete(`fuel-reports/${report.id}`);
                if (isQueuedAck(result)) return { kind: 'queued' };
                return { kind: 'sent', report };
            } catch (err) {
                return { kind: 'failed', message: (err as Error)?.message ?? 'failed' };
            } finally {
                setBusy(false);
            }
        },
        [adapter, queue]
    );

    return { save, remove, busy };
}

/** The fill-ups the queue holds, laid over the loaded ones; re-read whenever the queue changes. */
export function useFuelLog(driverId?: string, reloadToken = 0) {
    const { queue } = useFleetbase();
    const loaded = useFuelReports(driverId, reloadToken);
    const snapshot = useQueue(queue);
    const mine = useMemo(() => snapshot.items, [snapshot]);
    const pendingFuel = mine.filter((item) => /^\/?fuel-reports(\/|$)/.test(item.path)).length;

    // Something of ours was sent: read the list again, so the row says Sent.
    const sentBefore = useRef(pendingFuel);
    const { refresh } = loaded;
    useEffect(() => {
        if (pendingFuel < sentBefore.current) void refresh();
        sentBefore.current = pendingFuel;
    }, [pendingFuel, refresh]);

    const reports = useMemo(() => withQueued(loaded.reports, mine, driverId), [loaded.reports, mine, driverId]);
    const rows = useMemo(() => (reports ? withEconomy(reports) : []), [reports]);
    return { ...loaded, reports, rows };
}
