/**
 * Following up the issues a driver reported (design round 3, Issues B and D).
 *
 * Three small pieces of state the issue screens share with the rest of the app:
 *
 *   - **What the driver has read.** "New reply" stays on an issue until it is
 *     opened. The server keeps no read mark, so the time of the newest thing
 *     the driver has seen on each issue is kept on the phone. The first time
 *     the list is read on a phone, everything already there counts as read,
 *     so a fresh install does not light up every old issue.
 *   - **How many have a new reply**, for the count on the Me tab.
 *   - **An update that just arrived** (a push or the `issue.updated` socket
 *     event), for the update sheet, and a counter every issue read watches so
 *     the list and an open issue ask the server again.
 */
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from '../api/storage';

const STORAGE_KEY = 'data.issueSeen';

interface SeenState {
    /** Set once the first list has been read on this phone. */
    primed: boolean;
    /** Issue id → the newest update time the driver has seen on it. */
    at: Record<string, string>;
}

function load(): SeenState {
    try {
        const value = readJSON<unknown>(STORAGE_KEY, null);
        if (!value || typeof value !== 'object' || Array.isArray(value)) return { primed: false, at: {} };
        const raw = value as { primed?: unknown; at?: unknown };
        const at: Record<string, string> = {};
        if (raw.at && typeof raw.at === 'object') {
            for (const [id, when] of Object.entries(raw.at as Record<string, unknown>)) if (typeof when === 'string') at[id] = when;
        }
        return { primed: raw.primed === true, at };
    } catch {
        return { primed: false, at: {} };
    }
}

let seen: SeenState | null = null;
const current = (): SeenState => {
    if (!seen) seen = load();
    return seen;
};

const listeners = new Set<() => void>();
let version = 0;
function emit() {
    version += 1;
    for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
const versionNow = () => version;

/** Server times come as "2026-12-01 02:44:31" (UTC) or ISO; both compare as instants. */
export function instantOf(value?: string | null): number {
    if (!value) return NaN;
    const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(value) ? `${value.replace(' ', 'T')}Z` : value;
    return new Date(iso).getTime();
}

/** Whether something that happened at `when` on this issue is newer than what the driver has seen. */
export function isUnseen(issueId: string, when?: string | null): boolean {
    const state = current();
    if (!state.primed) return false;
    const at = instantOf(when);
    if (!Number.isFinite(at)) return false;
    const held = instantOf(state.at[issueId]);
    return !Number.isFinite(held) || at > held;
}

/** The driver has seen this issue as it stands at `when`. */
export function markIssueSeen(issueId: string, when?: string | null): void {
    if (!issueId || !when) return;
    const state = current();
    const held = instantOf(state.at[issueId]);
    const at = instantOf(when);
    if (!Number.isFinite(at) || (Number.isFinite(held) && held >= at)) return;
    state.at = { ...state.at, [issueId]: when };
    writeJSON(STORAGE_KEY, state);
    emit();
}

/** The first list read on this phone: everything in it is already known. */
export function primeIssueSeen(entries: { id: string; when?: string | null }[]): void {
    const state = current();
    if (state.primed) return;
    const at = { ...state.at };
    for (const entry of entries) if (entry.id && entry.when) at[entry.id] = entry.when;
    seen = { primed: true, at };
    writeJSON(STORAGE_KEY, seen);
    emit();
}

/**
 * Dispatch's latest word on the issue is new to the driver: something somebody
 * else did, after what the driver last saw there. Shown as "New reply".
 */
export function hasNewReply(issue?: { id: string; latest_update?: { by_you?: boolean; created_at?: string | null } | null } | null): boolean {
    const update = issue?.latest_update;
    return !!issue && !!update && update.by_you !== true && isUnseen(issue.id, update.created_at);
}

/** Re-renders when what has been seen changes. */
export function useIssueSeenVersion(): number {
    return useSyncExternalStore(subscribe, versionNow, versionNow);
}

/* -- The Me tab's count. ------------------------------------------------------------ */

let newReplies = 0;
const countListeners = new Set<() => void>();
export function setIssueNewReplies(count: number): void {
    if (count === newReplies) return;
    newReplies = count;
    for (const listener of countListeners) listener();
}
function subscribeCount(listener: () => void) {
    countListeners.add(listener);
    return () => {
        countListeners.delete(listener);
    };
}
const countNow = () => newReplies;
export function useIssueNewReplies(): number {
    return useSyncExternalStore(subscribeCount, countNow, countNow);
}

/* -- Updates as they arrive. ---------------------------------------------------------- */

export interface IssueUpdateSignal {
    issueId: string;
    /** `status` or `note`. */
    change?: string;
    /** The push title and body, when it came as a push. */
    title?: string;
    body?: string;
    /** The driver tapped the push: open the sheet now, whatever they are doing. */
    opened?: boolean;
    at: number;
}

let revision = 0;
let latest: IssueUpdateSignal | null = null;
const updateListeners = new Set<() => void>();

/** An issue changed on the server: every issue read asks again, and the update sheet hears of it. */
export function noteIssueUpdate(signal: Omit<IssueUpdateSignal, 'at'>): void {
    revision += 1;
    if (signal.issueId) latest = { ...signal, at: Date.now() };
    for (const listener of updateListeners) listener();
}

/** Ask again, with nothing for the sheet (after the driver's own change). */
export function bumpIssueRefresh(): void {
    revision += 1;
    for (const listener of updateListeners) listener();
}

function subscribeUpdates(listener: () => void) {
    updateListeners.add(listener);
    return () => {
        updateListeners.delete(listener);
    };
}
const revisionNow = () => revision;
const latestNow = () => latest;

/** Include in a read's dependencies: it re-runs when an issue changes on the server. */
export function useIssueRefresh(): number {
    return useSyncExternalStore(subscribeUpdates, revisionNow, revisionNow);
}

export function useLatestIssueUpdate(): IssueUpdateSignal | null {
    return useSyncExternalStore(subscribeUpdates, latestNow, latestNow);
}

/** Resets between tests; not used by the app. */
export function resetIssueFollow(): void {
    seen = { primed: false, at: {} };
    newReplies = 0;
    revision = 0;
    latest = null;
}
