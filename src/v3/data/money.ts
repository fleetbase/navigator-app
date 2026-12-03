/**
 * Money (round 3, section AP): cash on delivery the driver holds and hands in
 * at the depot, and the driver's pay.
 *
 *   GET  /v1/drivers/{id}/cash            held cash per order, hand-overs waiting for the depot, the depot's count
 *   GET  /v1/drivers/{id}/cash-receivers  who may take it, at the cash desk today first
 *   GET  /v1/drivers/{id}/earnings        pay per job for a period ({ visible: false } when the organisation hides pay)
 *   GET  /v1/drivers/{id}/payouts         payout weeks
 *   GET  /v1/cash-handovers?driver=       hand-ins (receipts)
 *   POST /v1/cash-handovers               hand in (code, signature, or left for the console)
 *   POST /v1/cash-handovers/{id}/confirm  confirm a waiting one with the code or a signature
 *   POST /v1/orders/{id}/cash-collected   the driver took the cash (with what was tendered)
 *
 * Cash is the company's money and pay is the driver's: they never share a
 * number. Every amount is in minor units, formatted once where it is shown.
 *
 * Offline: a hand-in and a collection go through the adapter, so with no signal
 * they queue and are sent later. Both are also kept here, on the phone, so the
 * screens say "Saved on phone" and the held total does not count the cash twice.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetbase, isQueuedAck, type ApiError } from '../api';
import { readJSON, writeJSON } from '../api/storage';
import { cachedGet, useCachedState } from './responseCache';

/* -- Shapes. ---------------------------------------------------------------- */

export interface CashTotal {
    currency?: string | null;
    amount: number;
    orders: number;
}

export interface HeldOrder {
    id: string;
    tracking_number?: string | null;
    place?: string | null;
    amount: number;
    currency?: string | null;
    collected_at?: string | null;
}

export type HandoverStatus = 'waiting' | 'confirmed' | 'short' | 'over' | 'disputed';
export type HandoverMethod = 'code' | 'signature' | 'console';

export interface CashHandover {
    id: string;
    status: HandoverStatus;
    method: HandoverMethod;
    currency?: string | null;
    amount_expected: number;
    amount_counted?: number | null;
    difference?: number | null;
    orders: HeldOrder[];
    driver?: { id: string; name?: string | null } | null;
    received_by?: { id?: string | null; name?: string | null } | null;
    note?: string | null;
    depot_note?: string | null;
    signature_url?: string | null;
    handed_at?: string | null;
    confirmed_at?: string | null;
    created_at?: string | null;
}

export interface CashSummary {
    held: CashTotal[];
    orders: HeldOrder[];
    waiting: CashHandover[];
    /** What the depot counted for the driver before they confirm. */
    count?: { amount: number; by_name?: string | null; at?: string } | null;
}

export interface CashReceiver {
    id: string;
    name: string;
    avatar_url?: string | null;
    at_desk?: boolean;
}

export type EarningsPeriod = 'today' | 'week' | 'last_week' | 'month';

export interface EarningsJob {
    id: string;
    tracking_number?: string | null;
    place?: string | null;
    finished_at: string;
    status: 'completed' | 'not_delivered' | 'on_hold';
    hold_reason?: string | null;
    currency?: string | null;
    pay: number;
    parts?: { base?: number; extra?: number; extra_waypoints?: number; attempt?: number };
    tip: number;
    payment?: 'cash' | 'card' | null;
    cash_amount?: number | null;
    offer?: boolean;
    /** How the pay was worked out, one line per piece of the driver's pay plan (s257). Absent from servers without pay plans. */
    lines?: PayLine[];
    plan_name?: string | null;
    distance_m?: number | null;
    waypoints?: number | null;
    /** A manual change by dispatch, with its reason. */
    adjusted?: { amount: number; reason?: string | null } | null;
}

/** One piece of a job's pay, in the driver's words: "30% of the delivery fee" / "£40.00 fee · your rate". */
export interface PayLine {
    key: string;
    label: string;
    detail?: string | null;
    amount: number;
}

/** A bonus the driver is working towards: "34 of 60 jobs", "+£40 by Sunday". */
export interface EarningsTarget {
    name?: string | null;
    done: number;
    goal: number;
    bonus: number;
    currency?: string | null;
    ends_at?: string | null;
}

export interface Payout {
    date: string;
    from: string;
    to: string;
    jobs: number;
    amount: number;
    currency?: string | null;
    status?: 'upcoming' | 'paid' | 'failed' | null;
    failure_reason?: string | null;
}

export interface FailedPayout {
    amount: number;
    currency?: string | null;
    failure_reason?: string | null;
    at?: string | null;
}

export interface Earnings {
    visible: boolean;
    period?: EarningsPeriod;
    from?: string;
    to?: string;
    currency?: string | null;
    total?: number;
    pay?: number;
    tips?: number;
    jobs_count?: number;
    on_hold?: number;
    seconds_online?: number | null;
    cash_held: CashTotal[];
    bars?: { date: string; amount: number; future?: boolean }[];
    days?: { date: string; jobs: EarningsJob[] }[];
    payout?: Payout | null;
    payout_failed?: FailedPayout | null;
    target?: EarningsTarget | null;
}

/* -- Kept on the phone. ------------------------------------------------------ */

/** A hand-in sent with no signal: queued, and kept here until the server has it. */
export interface PendingHandIn {
    key: string;
    driverId: string;
    orders: string[];
    amount: number;
    currency?: string | null;
    receiverName?: string | null;
    method: HandoverMethod;
    at: string;
}

/** Cash the driver recorded taking, kept until the order itself says so. */
export interface CollectedMark {
    amount: number;
    tendered?: number;
    currency?: string | null;
    at: string;
    queued: boolean;
}

const PENDING_KEY = 'money.pendingHandIns';
const COLLECTED_KEY = 'money.collected';

let pending: PendingHandIn[] = readJSON<PendingHandIn[]>(PENDING_KEY, []);
let collected: Record<string, CollectedMark> = readJSON<Record<string, CollectedMark>>(COLLECTED_KEY, {});
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function useLocalVersion(): number {
    const [version, setVersion] = useState(0);
    useEffect(() => {
        const listener = () => setVersion((v) => v + 1);
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, []);
    return version;
}

export function pendingHandInsFor(driverId?: string): PendingHandIn[] {
    return driverId ? pending.filter((entry) => entry.driverId === driverId) : [];
}

function addPending(entry: PendingHandIn) {
    pending = [...pending.filter((e) => e.key !== entry.key), entry];
    writeJSON(PENDING_KEY, pending);
    emit();
}

function prunePending(driverId: string, summary: CashSummary) {
    // Once the server no longer counts an order as held, the hand-in that covered it has landed.
    const held = new Set(summary.orders.map((order) => order.id));
    const next = pending.filter((entry) => entry.driverId !== driverId || entry.orders.some((id) => held.has(id)));
    if (next.length !== pending.length) {
        pending = next;
        writeJSON(PENDING_KEY, pending);
        emit();
    }
}

/** The driver took the cash for this order (kept on the phone; the order catches up when it reloads). */
export function markCollected(orderId: string, mark: CollectedMark) {
    collected = { ...collected, [orderId]: mark };
    // Only the recent ones are worth keeping.
    const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
    collected = Object.fromEntries(Object.entries(collected).filter(([, m]) => Date.parse(m.at) > cutoff));
    writeJSON(COLLECTED_KEY, collected);
    emit();
}

export function collectedMarkFor(orderId?: string): CollectedMark | undefined {
    return orderId ? collected[orderId] : undefined;
}

/** Re-renders when a collection is recorded on the phone; returns the mark for the order. */
export function useCollectedMark(orderId?: string): CollectedMark | undefined {
    useLocalVersion();
    return collectedMarkFor(orderId);
}

/* -- Reads. ------------------------------------------------------------------- */

function bodyOf<T>(raw: unknown): T | undefined {
    if (!raw || typeof raw !== 'object' || isQueuedAck(raw)) return undefined;
    return ((raw as { data?: unknown }).data && !Array.isArray((raw as { data?: unknown }).data) ? (raw as { data: T }).data : raw) as T;
}

const summaryOf = (raw: unknown): CashSummary | undefined => {
    const body = bodyOf<CashSummary>(raw);
    return body && Array.isArray(body.held) && Array.isArray(body.orders) ? { ...body, waiting: body.waiting ?? [] } : undefined;
};

/**
 * What the driver holds, with hand-ins saved on the phone taken off. `ready` is
 * false until the server (or a kept answer) has said, so a screen does not show
 * a plausible zero that is really "not asked yet".
 */
export function useDriverCash(driverId?: string, reloadKey: string | number = 0) {
    const { adapter } = useFleetbase();
    const path = driverId ? `drivers/${driverId}/cash` : undefined;
    const [kept, setKept] = useCachedState<{ summary: CashSummary; at: number }>(path, undefined, (raw, at) => {
        const summary = summaryOf(raw);
        return summary ? { summary, at } : undefined;
    });
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(false);
    const version = useLocalVersion();

    const load = useCallback(async () => {
        if (!path || !driverId) return;
        setLoading(true);
        try {
            const summary = summaryOf(await cachedGet(adapter, path));
            if (summary) {
                setKept({ summary, at: Date.now() });
                prunePending(driverId, summary);
                setFailed(false);
            }
        } catch {
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }, [adapter, path, driverId, setKept]);

    useEffect(() => {
        void load();
    }, [load, reloadKey]);

    void version;
    const local = pendingHandInsFor(driverId);
    const sentOffline = new Set(local.flatMap((entry) => entry.orders));
    const server = kept?.summary;
    const orders = (server?.orders ?? []).filter((order) => !sentOffline.has(order.id));
    const held = totalsOf(orders);

    return {
        ready: Boolean(server),
        summary: server ?? null,
        orders,
        held,
        waiting: server?.waiting ?? [],
        count: server?.count ?? null,
        pending: local,
        fetchedAt: kept?.at,
        loading,
        failed,
        refresh: load,
    };
}

export function totalsOf(orders: HeldOrder[]): CashTotal[] {
    const by = new Map<string, CashTotal>();
    for (const order of orders) {
        const key = order.currency ?? '';
        const row = by.get(key) ?? { currency: order.currency ?? null, amount: 0, orders: 0 };
        row.amount += order.amount;
        row.orders += 1;
        by.set(key, row);
    }
    return [...by.values()];
}

export function useCashReceivers(driverId?: string) {
    const { adapter } = useFleetbase();
    const path = driverId ? `drivers/${driverId}/cash-receivers` : undefined;
    const [receivers, setReceivers] = useCachedState<CashReceiver[]>(path, undefined, (raw) => bodyOf<{ receivers?: CashReceiver[] }>(raw)?.receivers ?? undefined);
    useEffect(() => {
        if (!path) return;
        let live = true;
        cachedGet(adapter, path)
            .then((raw) => {
                const list = bodyOf<{ receivers?: CashReceiver[] }>(raw)?.receivers;
                if (live && list) setReceivers(list);
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, [adapter, path, setReceivers]);
    return receivers ?? [];
}

/** The phone's own timezone name, so a week is cut where the driver is. */
function deviceTimezone(): string | undefined {
    try {
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        return typeof zone === 'string' && zone.includes('/') ? zone : undefined;
    } catch {
        return undefined;
    }
}

export function useEarnings(driverId?: string, period: EarningsPeriod = 'week', reloadKey: string | number = 0) {
    const { adapter } = useFleetbase();
    const timezone = deviceTimezone();
    const path = driverId ? `drivers/${driverId}/earnings` : undefined;
    const params = { period, ...(timezone ? { timezone } : {}) };
    const paramsKey = JSON.stringify(params);
    const [kept, setKept] = useCachedState<{ earnings: Earnings; at: number }>(path, params, (raw, at) => {
        const earnings = bodyOf<Earnings>(raw);
        return earnings && typeof earnings.visible === 'boolean' ? { earnings, at } : undefined;
    });
    const [failed, setFailed] = useState<ApiError | Error | null>(null);
    const [loading, setLoading] = useState(false);
    const inFlight = useRef('');

    const load = useCallback(async () => {
        if (!path || inFlight.current === paramsKey) return;
        inFlight.current = paramsKey;
        setLoading(true);
        try {
            const earnings = bodyOf<Earnings>(await cachedGet(adapter, path, JSON.parse(paramsKey)));
            if (earnings && typeof earnings.visible === 'boolean') {
                setKept({ earnings, at: Date.now() });
                setFailed(null);
            }
        } catch (error) {
            setFailed(error as Error);
        } finally {
            inFlight.current = '';
            setLoading(false);
        }
    }, [adapter, path, paramsKey, setKept]);

    useEffect(() => {
        void load();
    }, [load, reloadKey]);

    return { earnings: kept?.earnings ?? null, fetchedAt: kept?.at, loading, failed, refresh: load };
}

export function usePayouts(driverId?: string, reloadKey: string | number = 0) {
    const { adapter } = useFleetbase();
    const timezone = deviceTimezone();
    const path = driverId ? `drivers/${driverId}/payouts` : undefined;
    const params = timezone ? { timezone } : undefined;
    const [kept, setKept] = useCachedState<{ visible: boolean; payouts: Payout[]; payout_failed?: FailedPayout | null; at: number }>(path, params, (raw, at) => {
        const body = bodyOf<{ visible: boolean; payouts: Payout[]; payout_failed?: FailedPayout | null }>(raw);
        return body && Array.isArray(body.payouts) ? { ...body, at } : undefined;
    });
    const [failed, setFailed] = useState(false);
    const paramsKey = JSON.stringify(params ?? null);
    useEffect(() => {
        if (!path) return;
        let live = true;
        cachedGet(adapter, path, JSON.parse(paramsKey) ?? undefined)
            .then((raw) => {
                const body = bodyOf<{ visible: boolean; payouts: Payout[]; payout_failed?: FailedPayout | null }>(raw);
                if (live && body && Array.isArray(body.payouts)) {
                    setKept({ ...body, at: Date.now() });
                    setFailed(false);
                }
            })
            .catch(() => live && setFailed(true));
        return () => {
            live = false;
        };
    }, [adapter, path, paramsKey, setKept, reloadKey]);
    return { payouts: kept?.payouts ?? null, visible: kept?.visible, payoutFailed: kept?.payout_failed ?? null, fetchedAt: kept?.at, failed };
}

export function useCashHandovers(driverId?: string, reloadKey: string | number = 0) {
    const { adapter } = useFleetbase();
    const params = driverId ? { driver: driverId, limit: 50 } : undefined;
    const [kept, setKept] = useCachedState<CashHandover[]>(driverId ? 'cash-handovers' : undefined, params, (raw) => bodyOf<{ cash_handovers?: CashHandover[] }>(raw)?.cash_handovers ?? undefined);
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(false);
    const load = useCallback(async () => {
        if (!driverId) return;
        setLoading(true);
        try {
            const list = bodyOf<{ cash_handovers?: CashHandover[] }>(await cachedGet(adapter, 'cash-handovers', { driver: driverId, limit: 50 }))?.cash_handovers;
            if (list) {
                setKept(list);
                setFailed(false);
            }
        } catch {
            setFailed(true);
        } finally {
            setLoading(false);
        }
    }, [adapter, driverId, setKept]);
    useEffect(() => {
        void load();
    }, [load, reloadKey]);
    return { handovers: kept, loading, failed, refresh: load };
}

/* -- Writes. ----------------------------------------------------------------- */

export interface HandInRequest {
    driverId: string;
    orders: string[];
    amount: number;
    currency?: string | null;
    method: HandoverMethod;
    receiver?: CashReceiver | null;
    code?: string;
    signature?: string;
    note?: string;
    acceptDifference?: boolean;
}

export type HandInResult =
    | { kind: 'done'; handover: CashHandover }
    | { kind: 'saved'; pending: PendingHandIn }
    | { kind: 'count_differs' }
    | { kind: 'wrong_code'; message: string }
    | { kind: 'failed'; message: string };

/** Hand cash in. With no signal it is queued and kept on the phone ("Saved on phone"). */
export async function handInCash(adapter: { post: (path: string, body?: unknown) => Promise<unknown> }, request: HandInRequest): Promise<HandInResult> {
    const body = {
        driver: request.driverId,
        orders: request.orders,
        currency: request.currency ?? undefined,
        method: request.method,
        received_by: request.receiver?.id,
        code: request.method === 'code' ? request.code : undefined,
        signature: request.method === 'signature' ? request.signature : undefined,
        note: request.note || undefined,
        accept_difference: request.acceptDifference || undefined,
        handed_at: new Date().toISOString(),
    };
    try {
        const raw = await adapter.post('cash-handovers', body);
        if (isQueuedAck(raw)) {
            const entry: PendingHandIn = {
                key: raw.id,
                driverId: request.driverId,
                orders: request.orders,
                amount: request.amount,
                currency: request.currency,
                receiverName: request.receiver?.name,
                method: request.method,
                at: body.handed_at,
            };
            addPending(entry);
            return { kind: 'saved', pending: entry };
        }
        const handover = bodyOf<CashHandover>(raw);
        return handover?.id ? { kind: 'done', handover } : { kind: 'failed', message: '' };
    } catch (error) {
        const status = (error as ApiError)?.status;
        const message = (error as Error)?.message ?? '';
        if (status === 409) return { kind: 'count_differs' };
        if (status === 422 && /code/i.test(message)) return { kind: 'wrong_code', message };
        return { kind: 'failed', message };
    }
}

/** Confirm a hand-over left for the console, with the code or a signature after all. */
export async function confirmHandover(
    adapter: { post: (path: string, body?: unknown) => Promise<unknown> },
    id: string,
    request: { method: 'code' | 'signature'; receiver?: CashReceiver | null; code?: string; signature?: string; note?: string; acceptDifference?: boolean }
): Promise<HandInResult> {
    try {
        const raw = await adapter.post(`cash-handovers/${id}/confirm`, {
            method: request.method,
            received_by: request.receiver?.id,
            code: request.method === 'code' ? request.code : undefined,
            signature: request.method === 'signature' ? request.signature : undefined,
            note: request.note || undefined,
            accept_difference: request.acceptDifference || undefined,
        });
        if (isQueuedAck(raw)) return { kind: 'failed', message: '' };
        const handover = bodyOf<CashHandover>(raw);
        return handover?.id ? { kind: 'done', handover } : { kind: 'failed', message: '' };
    } catch (error) {
        const status = (error as ApiError)?.status;
        const message = (error as Error)?.message ?? '';
        if (status === 409) return { kind: 'count_differs' };
        if (status === 422 && /code/i.test(message)) return { kind: 'wrong_code', message };
        return { kind: 'failed', message };
    }
}

/** The driver took the cash: recorded on the order (queued with no signal) and kept on the phone. */
export async function recordCashCollected(adapter: { post: (path: string, body?: unknown) => Promise<unknown> }, orderId: string, amount: number, tendered: number | undefined, currency?: string | null) {
    let queued = false;
    try {
        const raw = await adapter.post(`orders/${orderId}/cash-collected`, { amount, ...(tendered != null ? { tendered } : {}) });
        queued = isQueuedAck(raw);
    } catch {
        // Refused (already recorded, or no cash on it): the driver still has the money in hand.
    }
    markCollected(orderId, { amount, tendered, currency, at: new Date().toISOString(), queued });
}

/**
 * What Me shows about money: cash to hand in (always, when there is any: it is
 * the company's money), whether there are hand-in receipts, and this week's pay
 * when the organisation shows drivers their pay.
 */
export function useMoneyMenu(driverId?: string, reloadKey: string | number = 0, showPay = false) {
    const cash = useDriverCash(driverId, reloadKey);
    const { handovers } = useCashHandovers(driverId, reloadKey);
    const { earnings } = useEarnings(showPay ? driverId : undefined, 'week', reloadKey);
    const held = cash.held[0];
    return {
        cashHeld: held && held.amount > 0 ? held : null,
        waiting: cash.waiting.length > 0 || cash.pending.length > 0,
        hasHandIns: (handovers?.length ?? 0) > 0 || cash.pending.length > 0,
        weekPay: showPay && earnings?.visible ? { amount: earnings.total ?? 0, currency: earnings.currency } : null,
    };
}
