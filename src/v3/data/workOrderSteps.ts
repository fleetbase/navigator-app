/**
 * An order step that raises a work order (design section AQ: s202–s204).
 *
 * An order config can say a step raises a work order (`raise_work_order`).
 * Two shapes, as FleetOps reads them (Support/WorkOrderSteps):
 *
 *   - **a step of its own** (A): the step needs no inspection. The driver
 *     raises the work order, filled in from the check before it, or skips it
 *     with a reason;
 *   - **on a failed check** (B): the step also needs an inspection
 *     (`require_inspection`). Only when that check finds problems does the
 *     driver answer what now: a work order and carry on, a work order and stop
 *     here (the waypoint goes to Can't deliver, reason "unsafe"), or fixed on
 *     site. `work_order_answers` says which answers the organisation offers.
 *
 * `work_order_rule` decides whether the step can complete: `raised` once the
 * work order exists, `fixed` only once it is closed (C). The server checks it
 * on the step's update; the app says so before the driver tries.
 *
 * The answer is sent to `POST /v1/orders/{id}/work-orders` through the
 * adapter, so without signal it is saved on the phone and sent with the next
 * signal (the step's own update queues behind it, in order). It is also kept
 * here against the (order, activity) pair, as proof and inspections are, so
 * the order screen knows the step is answered before the server has said so.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from '../api/storage';
import { useFleetbase, isQueuedAck } from '../api';
import { useLiveRefresh } from '../realtime/liveRefresh';
import type { FlowActivity } from './activityFlow';
import { cachedOrderConfig } from './orderConfigCache';
import { orderStore } from './orderStore';
import { orderConfigIdOf } from './accessors';

/* -- The config ----------------------------------------------------------- */

export type WorkOrderRule = 'raised' | 'fixed';
export type WorkOrderAnswer = 'carry_on' | 'stop' | 'fixed_on_site';
export type WorkOrderOutcome = 'raised' | 'stopped' | 'skipped' | 'fixed_on_site';
export type WorkOrderPriority = 'low' | 'medium' | 'high' | 'critical';
export type WorkOrderTarget = 'vehicle' | 'trailer' | 'equipment';
export type SkipReason = 'already_reported' | 'fixed_on_site' | 'nothing_wrong' | 'other';

/** The step's work order fields, as the public order-config resource publishes them. */
export interface WorkOrderStepFields {
    raise_work_order?: boolean;
    work_order_rule?: WorkOrderRule | null;
    work_order_priority?: WorkOrderPriority | null;
    work_order_target?: WorkOrderTarget | null;
    work_order_answers?: WorkOrderAnswer[] | null;
    work_order_assignee_name?: string | null;
}

export interface WorkOrderStepSettings {
    rule: WorkOrderRule;
    priority: WorkOrderPriority;
    target: WorkOrderTarget;
    answers: WorkOrderAnswer[];
    assigneeName?: string;
    /** B: asked only when the step's check fails. A: a step of its own. */
    onFailedCheck: boolean;
}

const ALL_ANSWERS: WorkOrderAnswer[] = ['carry_on', 'stop', 'fixed_on_site'];

export function raisesWorkOrder(activity?: (FlowActivity & WorkOrderStepFields) | null): boolean {
    return Boolean(activity?.raise_work_order);
}

export function workOrderSettingsOf(activity?: (FlowActivity & WorkOrderStepFields) | null): WorkOrderStepSettings | undefined {
    if (!activity || !raisesWorkOrder(activity)) return undefined;
    const answers = Array.isArray(activity.work_order_answers) ? ALL_ANSWERS.filter((a) => activity.work_order_answers?.includes(a)) : ALL_ANSWERS;
    return {
        rule: activity.work_order_rule === 'fixed' ? 'fixed' : 'raised',
        priority: (['low', 'medium', 'high', 'critical'] as const).find((p) => p === activity.work_order_priority) ?? 'medium',
        target: (['vehicle', 'trailer', 'equipment'] as const).find((p) => p === activity.work_order_target) ?? 'vehicle',
        answers: answers.length ? answers : ALL_ANSWERS,
        assigneeName: activity.work_order_assignee_name ?? undefined,
        onFailedCheck: Boolean(activity.require_inspection),
    };
}

/**
 * The step's settings, read from the order and its config as this phone holds
 * them (no fetch): for code outside a screen, such as the inspection's route
 * deciding whether a failed check asks what now.
 */
export function workOrderSettingsFor(orderId?: string, activityCode?: string): WorkOrderStepSettings | undefined {
    if (!orderId || !activityCode) return undefined;
    const order = orderStore.get(orderId);
    const config = cachedOrderConfig(orderConfigIdOf(order));
    const activity = (config?.flow as (FlowActivity & WorkOrderStepFields)[] | undefined)?.find((a) => a.code === activityCode);
    return workOrderSettingsOf(activity);
}

/* -- Urgency and the date it is needed by --------------------------------- */

/** The mockup's three urgencies, and the priority each files as (the issue screens' marks: square, diamond, circle). */
export const WORK_ORDER_URGENCIES: { key: 'urgent' | 'thisWeek' | 'canWait'; priority: WorkOrderPriority }[] = [
    { key: 'urgent', priority: 'critical' },
    { key: 'thisWeek', priority: 'medium' },
    { key: 'canWait', priority: 'low' },
];

/** The urgency a priority reads as: high counts as urgent, medium as this week. */
export function urgencyOfPriority(priority?: string | null): WorkOrderPriority {
    if (priority === 'critical' || priority === 'high') return 'critical';
    if (priority === 'low') return 'low';
    return 'medium';
}

/**
 * The date a work order is needed by, from its urgency: urgent tomorrow, this
 * week the coming Friday (a week on, from Friday to Sunday), can wait in two
 * weeks. The driver can change it.
 */
export function dueDateFor(priority: WorkOrderPriority, now: Date = new Date()): Date {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 0, 0, 0);
    if (priority === 'critical' || priority === 'high') {
        day.setDate(day.getDate() + 1);
        return day;
    }
    if (priority === 'low') {
        day.setDate(day.getDate() + 14);
        return day;
    }
    const weekday = day.getDay(); // 0 Sunday … 5 Friday
    const ahead = weekday < 5 ? 5 - weekday : 12 - weekday;
    day.setDate(day.getDate() + (ahead === 0 ? 7 : ahead));
    return day;
}

/* -- What the check found, kept for the step after it --------------------- */

/**
 * A check that found problems, on an order: kept when the inspection is sent
 * so the work order step (A, which may come later) and the question sheet (B)
 * can be filled in from it. The photos stay with the inspection on the server;
 * only how many there were is kept here.
 */
export interface FailedCheck {
    orderId: string;
    activityCode: string;
    /** The inspection's id, once the server has it. */
    submissionId?: string;
    formName?: string;
    vehicleId?: string;
    vehicleName?: string;
    vehiclePlate?: string;
    unsafe: boolean;
    items: { label: string; comments?: string; photos: number; severity?: string }[];
    at: number;
}

const CHECK_KEY = 'data.workOrderFailedChecks';
let checks: Record<string, FailedCheck> = readJSON<Record<string, FailedCheck>>(CHECK_KEY, {});

export function recordFailedCheck(check: Omit<FailedCheck, 'at'>): void {
    if (!check.orderId || !check.items.length) return;
    checks = { ...checks, [check.orderId]: { ...check, at: Date.now() } };
    writeJSON(CHECK_KEY, checks);
    notify();
}

/** The last failed check of an order, and its id once a queued inspection has sent. */
export function failedCheckFor(orderId?: string): FailedCheck | undefined {
    return orderId ? checks[orderId] : undefined;
}

export function resolveFailedCheck(orderId: string, submissionId: string): void {
    const entry = checks[orderId];
    if (!entry || entry.submissionId === submissionId) return;
    checks = { ...checks, [orderId]: { ...entry, submissionId } };
    writeJSON(CHECK_KEY, checks);
    notify();
}

/* -- The step's answer, on this phone ------------------------------------- */

export interface WorkOrderPhoto {
    id?: string;
    url?: string | null;
    from?: 'work_order' | 'inspection';
}

export interface WorkOrderTrackStep {
    key: 'raised' | 'assigned' | 'in_progress' | 'fixed';
    done: boolean;
    at?: string | null;
    name?: string | null;
    status?: string | null;
    due_at?: string | null;
    canceled?: boolean;
}

export interface StepWorkOrder {
    id: string;
    code?: string | null;
    subject?: string | null;
    instructions?: string | null;
    status?: string | null;
    priority?: string | null;
    due_at?: string | null;
    opened_at?: string | null;
    closed_at?: string | null;
    created_at?: string | null;
    is_fixed?: boolean;
    target?: { id?: string | null; type?: string | null; name?: string | null; plate_number?: string | null } | null;
    assignee_name?: string | null;
    track?: WorkOrderTrackStep[];
    photos?: WorkOrderPhoto[];
}

/** A step's answer as the server reads it back (`GET /v1/orders/{id}/work-orders`). */
export interface WorkOrderStepRecord {
    activity: string;
    activity_status?: string | null;
    outcome: WorkOrderOutcome;
    reason?: SkipReason | null;
    note?: string | null;
    rule: WorkOrderRule;
    satisfied: boolean;
    inspection?: string | null;
    created_at?: string | null;
    work_order?: StepWorkOrder | null;
}

/** What this phone knows of a step's answer: sent (and what the server said), or waiting for signal. */
export interface LocalStepAnswer {
    outcome: WorkOrderOutcome;
    rule: WorkOrderRule;
    queued: boolean;
    reason?: SkipReason;
    subject?: string;
    priority?: WorkOrderPriority;
    dueAt?: string;
    step?: WorkOrderStepRecord;
    at: number;
    /** Set when the answer lets the step go on; the order screen advances once, then clears it. */
    autoAdvance: boolean;
}

const LEDGER_KEY = 'data.workOrderSteps';
let ledger: Record<string, LocalStepAnswer> = readJSON<Record<string, LocalStepAnswer>>(LEDGER_KEY, {});
let revision = 0;
const listeners = new Set<() => void>();
const keyOf = (orderId: string, activityCode: string) => `${orderId}::${activityCode}`;

function notify() {
    revision += 1;
    for (const fn of listeners) fn();
}

function commit(next: Record<string, LocalStepAnswer>) {
    ledger = next;
    writeJSON(LEDGER_KEY, ledger);
    notify();
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
        listeners.delete(fn);
    };
}

/** Re-render when an answer or a failed check is recorded. */
export function useWorkOrderLedgerRevision(): number {
    const get = useCallback(() => revision, []);
    return useSyncExternalStore(subscribe, get, get);
}

export function stepAnswerFor(orderId?: string, activityCode?: string): LocalStepAnswer | undefined {
    if (!orderId || !activityCode) return undefined;
    return ledger[keyOf(orderId, activityCode)];
}

export function recordStepAnswer(orderId: string, activityCode: string, answer: Omit<LocalStepAnswer, 'at' | 'autoAdvance'>): void {
    commit({ ...ledger, [keyOf(orderId, activityCode)]: { ...answer, at: Date.now(), autoAdvance: answerLetsStepGo(answer) } });
}

/** The server's reading of a step replaces the phone's (a fix that arrived, a code that came later). */
export function syncStepAnswer(orderId: string, step: WorkOrderStepRecord): void {
    const key = keyOf(orderId, step.activity);
    const held = ledger[key];
    const next: LocalStepAnswer = {
        outcome: step.outcome,
        rule: step.rule,
        queued: false,
        reason: step.reason ?? undefined,
        subject: step.work_order?.subject ?? held?.subject,
        priority: (step.work_order?.priority as WorkOrderPriority | undefined) ?? held?.priority,
        dueAt: step.work_order?.due_at ?? held?.dueAt,
        step,
        at: held?.at ?? Date.now(),
        // A step held for its fix goes on by itself once the fix arrives, if the driver is on the order then.
        autoAdvance: held ? held.autoAdvance || (!answerLetsStepGo(held) && step.satisfied) : false,
    };
    if (held && JSON.stringify(held.step) === JSON.stringify(step) && held.queued === false) return;
    commit({ ...ledger, [key]: next });
}

/** Whether an answer lets the step complete: anything but a stop, and under "fixed", only a fixed work order. */
export function answerLetsStepGo(answer?: Pick<LocalStepAnswer, 'outcome' | 'rule' | 'step'> | null): boolean {
    if (!answer) return false;
    if (answer.step) return answer.step.satisfied;
    if (answer.outcome === 'skipped' || answer.outcome === 'fixed_on_site') return true;
    if (answer.outcome === 'stopped') return false;
    return answer.rule !== 'fixed';
}

const AUTO_ADVANCE_WINDOW_MS = 10 * 60 * 1000;

/** True once per answer that lets the step go: the order screen should take the step now. */
export function takeWorkOrderAutoAdvance(orderId?: string, activityCode?: string, now: number = Date.now()): boolean {
    const entry = stepAnswerFor(orderId, activityCode);
    if (!entry?.autoAdvance || !answerLetsStepGo(entry) || !orderId || !activityCode) return false;
    commit({ ...ledger, [keyOf(orderId, activityCode)]: { ...entry, autoAdvance: false } });
    return now - entry.at <= AUTO_ADVANCE_WINDOW_MS || entry.rule === 'fixed';
}

/** The step went through; the answer is spent on this phone (the server keeps it on the order). */
export function clearStepAnswer(orderId: string, activityCode: string): void {
    const key = keyOf(orderId, activityCode);
    if (!(key in ledger)) return;
    const next = { ...ledger };
    delete next[key];
    commit(next);
}

/* -- Reading the order's work orders -------------------------------------- */

/**
 * The order's answered steps, from the server, kept current by the live
 * refresh (a `work_order.updated` push or socket event asks again). Each one
 * read is folded into the ledger so the order screen sees a fix as it lands.
 */
export function useOrderWorkOrders(orderId?: string | null, reloadToken = 0) {
    const { adapter } = useFleetbase();
    const live = useLiveRefresh();
    const [steps, setSteps] = useState<WorkOrderStepRecord[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [isLoading, setIsLoading] = useState(false);
    const busy = useRef(false);

    const load = useCallback(async () => {
        if (!orderId || busy.current) return;
        busy.current = true;
        setIsLoading(true);
        try {
            const raw = (await adapter.get(`orders/${orderId}/work-orders`)) as { steps?: WorkOrderStepRecord[]; data?: { steps?: WorkOrderStepRecord[] } };
            const list = raw?.steps ?? raw?.data?.steps ?? [];
            setSteps(list);
            setFailed(false);
            for (const step of list) syncStepAnswer(orderId, step);
        } catch {
            setFailed(true);
        } finally {
            busy.current = false;
            setIsLoading(false);
        }
    }, [adapter, orderId]);

    useEffect(() => {
        void load();
    }, [load, live, reloadToken]);

    return { steps: steps ?? [], loaded: steps !== null, failed, isLoading, reload: load };
}

/* -- Answering a step ----------------------------------------------------- */

export interface StepAnswerDraft {
    activity: string;
    outcome: WorkOrderOutcome;
    rule: WorkOrderRule;
    reason?: SkipReason;
    note?: string;
    subject?: string;
    instructions?: string;
    priority?: WorkOrderPriority;
    dueAt?: string;
    target?: string;
    targetType?: WorkOrderTarget;
    inspection?: string;
    /** Bare base64. */
    photos?: string[];
}

export type StepAnswerResult = { kind: 'sent'; step: WorkOrderStepRecord } | { kind: 'queued' } | { kind: 'failed'; message: string };

export function useAnswerWorkOrderStep(orderId?: string | null) {
    const { adapter } = useFleetbase();
    const [isSaving, setIsSaving] = useState(false);

    const answer = useCallback(
        async (draft: StepAnswerDraft): Promise<StepAnswerResult> => {
            if (!orderId) return { kind: 'failed', message: 'missing-order' };
            setIsSaving(true);
            try {
                const body: Record<string, unknown> = { activity: draft.activity, outcome: draft.outcome };
                if (draft.reason) body.reason = draft.reason;
                if (draft.note?.trim()) body.note = draft.note.trim();
                if (draft.subject?.trim()) body.subject = draft.subject.trim();
                if (draft.instructions?.trim()) body.instructions = draft.instructions.trim();
                if (draft.priority) body.priority = draft.priority;
                if (draft.dueAt) body.due_at = draft.dueAt;
                if (draft.target) body.target = draft.target;
                if (draft.targetType) body.target_type = draft.targetType;
                if (draft.inspection) body.inspection = draft.inspection;
                if (draft.photos?.length) body.photos = draft.photos.slice(0, 5);

                const result = await adapter.post(`orders/${orderId}/work-orders`, body);
                const local = { outcome: draft.outcome, rule: draft.rule, reason: draft.reason, subject: draft.subject, priority: draft.priority, dueAt: draft.dueAt };
                if (isQueuedAck(result)) {
                    recordStepAnswer(orderId, draft.activity, { ...local, queued: true });
                    return { kind: 'queued' };
                }
                const raw = result as { step?: WorkOrderStepRecord; data?: { step?: WorkOrderStepRecord } };
                const step = raw?.step ?? raw?.data?.step;
                recordStepAnswer(orderId, draft.activity, { ...local, queued: false, step });
                return step ? { kind: 'sent', step } : { kind: 'queued' };
            } catch (err) {
                return { kind: 'failed', message: (err as Error).message };
            } finally {
                setIsSaving(false);
            }
        },
        [adapter, orderId]
    );

    return { answer, isSaving };
}

/** Resets between tests; not used by the app. */
export function resetWorkOrderSteps(): void {
    checks = {};
    commit({});
}
