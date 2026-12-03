/**
 * Update required (design section AK, s184–s186): the organisation's version
 * policy, checked at launch and every time the app comes back.
 *
 * Three steps, each set by the organisation (GET /public/navigator/app-version,
 * instance-wide with an organisation override): soft (a banner), dated (Home's
 * sheet with Later and the date), forced (the full screen). No signal never
 * creates a block; it only keeps one already known (the last answer is kept on
 * the phone). White-label throughout: the app's own name, the organisation's
 * store or company link — never Fleetbase's.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { getApplicationName, getBuildNumber, getBundleId, getInstallerPackageNameSync, getVersion } from 'react-native-device-info';
import { readJSON, writeJSON } from '../api/storage';

export interface VersionPolicy {
    minimum_version?: string | null;
    latest_version?: string | null;
    /** Y-m-d: from this day the latest version is needed. */
    required_from?: string | null;
    store_url?: string | null;
    /** The company's own link, for phones not installed from a store. */
    install_url?: string | null;
    release_notes?: string[];
    dispatch_phone?: string | null;
    organization_name?: string | null;
}

export type UpdateLevel = 'none' | 'soft' | 'dated' | 'forced';

export interface UpdateState {
    level: UpdateLevel;
    installed: string;
    build: string;
    /** The version to get. */
    target?: string;
    /** Y-m-d when dated. */
    requiredFrom?: string;
    /** Days until it becomes needed: 1 is tomorrow. */
    daysLeft?: number;
    notes: string[];
    /** Where Update now goes; undefined when there is nowhere to send the driver. */
    url?: string;
    /** 'store' names the store on the button; 'link' is the company's own. */
    via?: 'appStore' | 'playStore' | 'link';
    dispatchPhone?: string;
    appName: string;
}

const POLICY_KEY = 'appUpdate.policy';
const LATER_KEY = 'appUpdate.later';
const BANNER_KEY = 'appUpdate.bannerHidden';
const RAN_KEY = 'appUpdate.lastRunVersion';
const DAY_MS = 24 * 60 * 60 * 1000;

/** -1, 0 or 1, comparing dotted numbers ("3.10.0" after "3.9.2"). */
export function compareVersions(a?: string | null, b?: string | null): number {
    const left = String(a ?? '').split('.').map((part) => parseInt(part, 10) || 0);
    const right = String(b ?? '').split('.').map((part) => parseInt(part, 10) || 0);
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const diff = (left[i] ?? 0) - (right[i] ?? 0);
        if (diff) return diff > 0 ? 1 : -1;
    }
    return 0;
}

function today(now = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function daysBetween(fromYmd: string, toYmd: string): number {
    const [fy, fm, fd] = fromYmd.split('-').map(Number);
    const [ty, tm, td] = toYmd.split('-').map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS);
}

function safe<T>(read: () => T, fallback: T): T {
    try {
        return read();
    } catch {
        return fallback;
    }
}

/** Whether this copy came from a store. Unknown counts as a store: the button then names it. */
function fromStore(): boolean {
    const installer = safe(() => getInstallerPackageNameSync(), 'unknown');
    // Unknown, or a development build: count it as a store, so the button names the store.
    if (!installer || installer === 'unknown' || installer === 'SimulatorOrDebug') return true;
    if (Platform.OS === 'ios') return installer === 'AppStore' || installer === 'TestFlight';
    return installer === 'com.android.vending' || installer === 'com.google.android.feedback';
}

/** Where Update now goes: the organisation's store link, the company's link, or the store page this build knows. */
function destination(policy: VersionPolicy): Pick<UpdateState, 'url' | 'via'> {
    const store = Platform.OS === 'ios' ? 'appStore' : 'playStore';
    if (!fromStore() && policy.install_url) return { url: policy.install_url, via: 'link' };
    if (policy.store_url) return { url: policy.store_url, via: store };
    if (Platform.OS === 'android') {
        const id = safe(() => getBundleId(), '');
        if (id) return { url: `market://details?id=${id}`, via: 'playStore' };
    }
    if (policy.install_url) return { url: policy.install_url, via: 'link' };
    return {};
}

export function decide(policy: VersionPolicy | null, installed: string, now = new Date()): Omit<UpdateState, 'build' | 'appName'> {
    const base = { installed, notes: (policy?.release_notes ?? []).filter(Boolean).slice(0, 3) };
    if (!policy) return { ...base, level: 'none' };
    const extra = { ...destination(policy), dispatchPhone: policy.dispatch_phone ?? undefined };
    if (policy.minimum_version && compareVersions(installed, policy.minimum_version) < 0) {
        return { ...base, ...extra, level: 'forced', target: policy.minimum_version };
    }
    const latest = policy.latest_version;
    if (!latest || compareVersions(installed, latest) >= 0) return { ...base, level: 'none' };
    if (policy.required_from) {
        const daysLeft = daysBetween(today(now), policy.required_from);
        if (daysLeft <= 0) return { ...base, ...extra, level: 'forced', target: latest, requiredFrom: policy.required_from };
        return { ...base, ...extra, level: 'dated', target: latest, requiredFrom: policy.required_from, daysLeft };
    }
    return { ...base, ...extra, level: 'soft', target: latest };
}

/* -- The store ---------------------------------------------------------------------------------- */

let policy: VersionPolicy | null = readJSON<VersionPolicy | null>(POLICY_KEY, null);
let checkedOnline = false;
let snapshot: UpdateState = compute();
const listeners = new Set<() => void>();

function compute(): UpdateState {
    const installed = safe(() => getVersion(), '0');
    return { ...decide(policy, installed), build: safe(() => getBuildNumber(), ''), appName: safe(() => getApplicationName(), '') };
}

function publish() {
    snapshot = compute();
    for (const listener of listeners) listener();
}

let source: { host?: string; organization?: string } = {};
let inflight: Promise<void> | null = null;

/** Asks the server for the policy; offline, the last answer stands. */
export function checkForUpdate(): Promise<void> {
    if (!source.host) return Promise.resolve();
    if (inflight) return inflight;
    const query = [`platform=${Platform.OS === 'ios' ? 'ios' : 'android'}`, source.organization ? `organization=${encodeURIComponent(source.organization)}` : ''].filter(Boolean).join('&');
    const url = `${source.host.replace(/\/+$/, '')}/public/navigator/app-version?${query}`;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 10_000);
    inflight = fetch(url, { headers: { Accept: 'application/json' }, signal: abort.signal })
        .then(async (response) => {
            if (!response.ok) return;
            const json = (await response.json()) as VersionPolicy;
            if (!json || typeof json !== 'object') return;
            policy = json;
            checkedOnline = true;
            writeJSON(POLICY_KEY, json);
            publish();
        })
        .catch(() => undefined)
        .finally(() => {
            clearTimeout(timer);
            inflight = null;
        });
    return inflight;
}

/** Set by the host whenever the server or the organisation changes. */
export function configureUpdateCheck(next: { host?: string; organization?: string }) {
    if (next.host === source.host && next.organization === source.organization) return;
    source = next;
    void checkForUpdate();
}

AppState.addEventListener('change', (state) => {
    if (state === 'active') {
        publish();
        void checkForUpdate();
    }
});

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useUpdateState(): UpdateState {
    return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}

/** Whether the last check reached the server this session (the store button says "Needs signal" otherwise). */
export function hasCheckedOnline(): boolean {
    return checkedOnline;
}

/* -- Later, the banner's ×, and "Updated to" ------------------------------------------------------- */

/** Later hides the sheet for a day, per version. */
export function sheetHidden(target?: string): boolean {
    const later = readJSON<{ version?: string; until?: number }>(LATER_KEY, {});
    return !!target && later.version === target && (later.until ?? 0) > Date.now();
}

export function hideSheetForADay(target?: string) {
    writeJSON(LATER_KEY, { version: target, until: Date.now() + DAY_MS });
    publish();
}

/** The banner's × hides it for today. */
export function bannerHidden(target?: string): boolean {
    const hidden = readJSON<{ version?: string; day?: string }>(BANNER_KEY, {});
    return !!target && hidden.version === target && hidden.day === today();
}

export function hideBannerForToday(target?: string) {
    writeJSON(BANNER_KEY, { version: target, day: today() });
    publish();
}

/**
 * The version this phone ran last time, then remembers this one. A newer one
 * now is the first open after an update (the states board's G).
 */
export function takeJustUpdated(): string | null {
    const installed = safe(() => getVersion(), '');
    const last = readJSON<string | null>(RAN_KEY, null);
    if (last !== installed) writeJSON(RAN_KEY, installed);
    return last && installed && compareVersions(installed, last) > 0 ? installed : null;
}

/** For the effect hook in the host: run the check while mounted. */
export function useUpdateCheck(host?: string, organization?: string) {
    useEffect(() => {
        configureUpdateCheck({ host, organization });
    }, [host, organization]);
}
