/**
 * The phone check's state, shared by Home's card (s188) and the list on the
 * Permissions screen: what was read, when, which one the driver went to fix, and
 * what came of it. Every return to the app re-checks (the states board's J);
 * a fix that worked is thanked (H); one that came back unchanged twice is taken
 * to be locked by the company's profile and stops nagging (I).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { fixHealth, readHealth, type HealthId, type HealthReadings } from './checks';

export interface HealthState {
    readings: HealthReadings;
    /** When the last read finished; null before the first. */
    checkedAt: number | null;
    checking: boolean;
    /** Sent to Settings (or the app's own dialog) for this one; read again on return. */
    fixing: HealthId | null;
    /** Came back fixed from Settings; cleared when the driver moves on. */
    justFixed: HealthId | null;
    /** Came back unchanged from a Fix; "Still set to While Using". */
    unchanged: HealthId | null;
    /** Unchanged after two tries: a managed phone, most likely. */
    locked: Partial<Record<HealthId, boolean>>;
    /** Folded or skipped with Next, for this session. */
    skipped: HealthId[];
    folded: boolean;
}

let state: HealthState = { readings: {}, checkedAt: null, checking: false, fixing: null, justFixed: null, unchanged: null, locked: {}, skipped: [], folded: false };
const tries: Partial<Record<HealthId, number>> = {};
const listeners = new Set<() => void>();

function set(patch: Partial<HealthState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
}

let running: Promise<void> | null = null;

/** Reads every check again; a read already under way is shared. */
export function recheckHealth(): Promise<void> {
    if (running) return running;
    set({ checking: true });
    running = readHealth()
        .then((readings) => {
            const fixing = state.fixing;
            const patch: Partial<HealthState> = { readings, checkedAt: Date.now(), checking: false, fixing: null };
            if (fixing) {
                if (readings[fixing] !== false) {
                    patch.justFixed = fixing;
                    patch.unchanged = null;
                    tries[fixing] = 0;
                } else {
                    tries[fixing] = (tries[fixing] ?? 0) + 1;
                    patch.unchanged = fixing;
                    if ((tries[fixing] ?? 0) >= 2) patch.locked = { ...state.locked, [fixing]: true };
                }
            }
            set(patch);
        })
        .catch(() => set({ checking: false, fixing: null }))
        .finally(() => {
            running = null;
        });
    return running;
}

/** Fix: the app's own dialog or the phone's Settings; read again when it returns. */
export async function startFix(id: HealthId): Promise<void> {
    set({ fixing: id, justFixed: null, unchanged: null });
    await fixHealth(id, state.readings);
    // Android's own dialogs answer without leaving the app, so there is no "active" to wait for.
    // Settings takes a moment to cover the app; a phone that is still here after it was not sent anywhere.
    setTimeout(() => {
        if (AppState.currentState === 'active' && state.fixing === id) void recheckHealth();
    }, 1200);
}

export function skipHealth(id: HealthId) {
    set({ skipped: [...state.skipped.filter((s) => s !== id), id], justFixed: null, unchanged: null });
}

export function setHealthFolded(folded: boolean) {
    set({ folded, justFixed: folded ? null : state.justFixed });
}

export function clearJustFixed() {
    set({ justFixed: null });
}

AppState.addEventListener('change', (next) => {
    if (next === 'active' && listeners.size > 0) void recheckHealth();
});

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** The phone check, read on mount and again each time the app comes back. */
export function useHealth(): HealthState {
    const snapshot = useSyncExternalStore(subscribe, () => state, () => state);
    useEffect(() => {
        if (state.checkedAt === null || Date.now() - state.checkedAt > 60_000) void recheckHealth();
    }, []);
    return snapshot;
}
