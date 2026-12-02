/**
 * Live Activity and push actions (design section AN, ideas A and C).
 *
 * Mounted once for a signed-in driver. It:
 *   - keeps the waypoint Live Activity (iOS, s193) in step with what Home says
 *     is next: started when the driver is online with somewhere to go, updated
 *     as the waypoint, the arrival time and the progress change, and ended when
 *     they go offline or the day is done. It is updated from the app while it
 *     runs in the background with location; the server does not push to it;
 *   - acts on "Arrived" pressed on the activity, and on the activity's links;
 *   - asks "Arrived at waypoint 4?" (s195) when the driver enters the next
 *     waypoint's area with the app in the background;
 *   - registers the notification buttons in the driver's language and acts on
 *     the answers (live/pushActions).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform, type AppStateStatus } from 'react-native';
import * as DeviceInfo from 'react-native-device-info';
import { useFleetbase, useReachable } from '../api';
import { haversineM, ARRIVAL_RADIUS_M, manifestStore, stopAwaitsDispatch } from '../data';
import { useDuty, useDeviceLocation } from '../shell';
import { useSettings } from '../settings';
import { useTranslation } from '../i18n/useTranslation';
import { formatClock, formatMeters, formatMoney } from '../format';
import { navigateWhenReady, navigationRef, openOrder } from '../navigation/navigationRef';
import { usePushSubscribe, parsePush } from '../realtime/push';
import { useLiveWaypoint, type LiveWaypoint } from './feed';
import { nativeLive, type LiveActivityState } from './nativeLive';
import { ARRIVAL_TYPE } from './actionIds';
import {
    arrive,
    bindActionSession,
    clearArrivalQuestion,
    drainBufferedActions,
    forgetActionSession,
    performPushAction,
    postArrivalQuestion,
    registerActionCategories,
    setActionPosition,
    setOpenWaypointHandler,
} from './pushActions';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** At most this often for changes that are only the clock or the distance moving on. */
const MIN_UPDATE_MS = 15_000;
/** The minutes left are counted again this often, so "9 min" does not sit still. */
const TICK_MS = 30_000;
/** Leaving the area takes a little more than entering it, so standing at its edge does not ask twice. */
const LEAVE_MARGIN_M = 60;

/* -- Opening things -------------------------------------------------------- */

function openWaypoint(target: { manifestId?: string; stopId?: string; orderId?: string }): void {
    if (target.manifestId && target.stopId) {
        const { manifestId, stopId } = target;
        navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'StopDetail', params: { manifestId, stopId }, initial: false }), 'Orders');
    } else if (target.orderId) {
        openOrder(target.orderId);
    }
}

function openNavigation(waypoint: LiveWaypoint): void {
    if (!waypoint.point) {
        openWaypoint(waypoint);
        return;
    }
    const destination = { ...waypoint.point, label: waypoint.name };
    navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'NavigationHandoff', params: { destination, orderId: waypoint.manifestId ? undefined : waypoint.orderId }, initial: false }), 'Orders');
}

/** The stop a Live Activity key names (`stop:<id>`), found in whichever route holds it. */
function stopFromKey(key: string): { manifestId: string; stopId: string; place?: string } | undefined {
    if (!key.startsWith('stop:')) return undefined;
    const stopId = key.slice('stop:'.length);
    for (const manifest of manifestStore.all()) {
        const stop = manifest.stops?.find((s) => s.id === stopId);
        if (stop) return { manifestId: manifest.id, stopId, place: stop.place?.name ?? undefined };
    }
    return undefined;
}

/* -- The activity's words ---------------------------------------------------- */

function minutesText(t: Translate, seconds: number): string {
    const minutes = Math.max(1, Math.round(seconds / 60));
    if (minutes < 60) return t('liveActivity.minutes', { count: minutes });
    return t('liveActivity.hoursMinutes', { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, '0') });
}

function linkBase(): string {
    let scheme = 'navigator';
    try {
        scheme = DeviceInfo.getBundleId() || scheme;
    } catch {
        // The default scheme is registered as well.
    }
    return `${scheme}://live-activity/`;
}

interface Frozen {
    arriveText?: string;
    awayText?: string;
    etaShort?: string;
    at: number;
}

function buildState(
    waypoint: LiveWaypoint,
    { t, organizationName, units, reachable, frozen }: { t: Translate; organizationName: string; units: 'metric' | 'imperial'; reachable: boolean; frozen: Frozen | null }
): { state: LiveActivityState; fresh: Frozen } {
    const now = Date.now();
    const etaMs = waypoint.etaAt ? Date.parse(waypoint.etaAt) : NaN;
    const secondsLeft = Number.isFinite(etaMs) ? Math.max(0, (etaMs - now) / 1000) : undefined;
    const distanceM = waypoint.roadM ?? waypoint.straightM;
    const minutes = secondsLeft != null ? minutesText(t, secondsLeft) : undefined;
    const fresh: Frozen = {
        arriveText: waypoint.etaAt ? formatClock(waypoint.etaAt) : undefined,
        awayText: [distanceM != null ? formatMeters(distanceM, units) : undefined, minutes].filter(Boolean).join(' · ') || undefined,
        etaShort: minutes,
        at: now,
    };
    // No signal: the arrival time stays as it last was, grey, with when that was.
    const shown = !reachable && frozen ? frozen : fresh;
    const late = waypoint.etaAt && waypoint.windowEnd ? Date.parse(waypoint.etaAt) > Date.parse(waypoint.windowEnd) : undefined;
    const kind = waypoint.kind ? t(`home.kind.${waypoint.kind}`) : undefined;
    const eyebrow = [waypoint.arrived ? t('liveActivity.arrivedHere') : t('liveActivity.next'), kind].filter(Boolean).join(' · ');
    const detail = [
        waypoint.items > 0 ? t('liveActivity.items', { count: waypoint.items }) : undefined,
        waypoint.collect ? t('liveActivity.collect', { amount: formatMoney(waypoint.collect.amount, waypoint.collect.currency) }) : undefined,
    ]
        .filter(Boolean)
        .join(' · ');
    const base = linkBase();
    const key = encodeURIComponent(waypoint.key);

    const state: LiveActivityState = {
        waypointKey: waypoint.key,
        manifestId: waypoint.manifestId,
        stopId: waypoint.stopId,
        orderId: waypoint.orderId,
        number: waypoint.number,
        markerHex: waypoint.markerHex,
        eyebrow: eyebrow.toLocaleUpperCase(),
        name: waypoint.name,
        identifier: waypoint.trackingNumber,
        detail: detail || undefined,
        arriveText: shown.arriveText,
        awayText: shown.awayText,
        etaShort: shown.etaShort,
        status: late == null ? undefined : late ? t('liveActivity.late') : t('liveActivity.onTime'),
        statusTone: late == null ? 'none' : late ? 'warning' : 'success',
        stale: !reachable,
        staleText: !reachable && frozen ? t('liveActivity.updated', { time: formatClock(new Date(frozen.at).toISOString()) }) : undefined,
        done: waypoint.done,
        total: waypoint.total,
        progressText: [t('liveActivity.progress', { done: waypoint.done, total: waypoint.total }), waypoint.finishAt ? t('liveActivity.finish', { time: formatClock(waypoint.finishAt) }) : undefined]
            .filter(Boolean)
            .join(' · '),
        header: t('liveActivity.header', { organization: organizationName }),
        // A route waypoint is marked arrived from the activity; an order's own waypoint opens instead.
        canArrive: !!waypoint.manifestId && !!waypoint.stopId,
        arrived: waypoint.arrived,
        arrivedLabel: t('liveActivity.arrived'),
        navigateLabel: t('liveActivity.navigate'),
        openLabel: t('liveActivity.openWaypoint'),
        openURL: `${base}open?key=${key}`,
        arriveURL: `${base}arrive?key=${key}`,
        navigateURL: waypoint.point ? `${base}navigate?key=${key}` : undefined,
    };
    return { state, fresh };
}

/* -- The host ---------------------------------------------------------------- */

export function LiveHost({ driverId, host, organizationName }: { driverId?: string; host?: string; organizationName: string }) {
    const { adapter } = useFleetbase();
    const { t, locale } = useTranslation();
    const { units } = useSettings();
    const { duty } = useDuty();
    const reachable = useReachable();
    const position = useDeviceLocation();
    const waypoint = useLiveWaypoint();
    const subscribe = usePushSubscribe();
    const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);

    useEffect(() => {
        const subscription = AppState.addEventListener('change', setAppState);
        return () => subscription.remove();
    }, []);

    /* The session answers are sent as. */
    const hadDriver = useRef(false);
    useEffect(() => {
        if (driverId) {
            hadDriver.current = true;
            bindActionSession({ adapter, driverId }, host);
            return () => bindActionSession(null);
        }
        if (hadDriver.current) forgetActionSession();
        return undefined;
    }, [adapter, driverId, host]);

    useEffect(() => {
        setActionPosition(position);
    }, [position]);

    /* The buttons, in the driver's language. */
    useEffect(() => {
        registerActionCategories();
    }, [locale]);

    /* Opening a waypoint from a notification needs the screens. */
    useEffect(() => {
        setOpenWaypointHandler((data) => {
            const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
            openWaypoint({ manifestId: str(data.manifest), stopId: str(data.stop), orderId: str(data.order) });
        });
        return () => setOpenWaypointHandler(null);
    }, []);

    /* Answers from the notification (iOS), and a tap on the arrival question. */
    useEffect(() => {
        if (!subscribe) return;
        return subscribe((notification, action, response) => {
            const payload = (notification?.payload ?? notification ?? {}) as Record<string, unknown>;
            if (action === 'action' && response?.identifier) {
                // The native buffer kept a copy for a cold start; taking it now keeps it from being answered twice later.
                return performPushAction({ actionId: response.identifier, text: response.text, data: payload, notificationId: (notification as { identifier?: string }).identifier }).then(() => drainBufferedActions());
            }
            if (action === 'opened' && parsePush(notification).type === ARRIVAL_TYPE) {
                const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
                const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
                openWaypoint({ manifestId: str(data.manifest), stopId: str(data.stop), orderId: str(data.order) });
            }
            return undefined;
        });
    }, [subscribe]);

    /* Answers given while the app was being launched in the background (iOS). */
    useEffect(() => {
        if (!driverId) return;
        void drainBufferedActions();
    }, [driverId]);

    /* "Arrived" pressed on the Live Activity (iOS 17), kept until the route is known. */
    const pendingArrivals = useRef<string[]>([]);
    const takeArrivals = useCallback(async () => {
        const taken = await nativeLive.takePendingActions();
        for (const action of taken) if (action.kind === 'arrived' && action.waypointKey) pendingArrivals.current.push(action.waypointKey);
        const waiting = pendingArrivals.current.splice(0);
        for (const key of waiting) {
            const stop = stopFromKey(key);
            if (!stop) {
                // The route has not loaded yet (a cold start): tried again when it has.
                pendingArrivals.current.push(key);
                continue;
            }
            await arrive({ manifest: stop.manifestId, stop: stop.stopId, place: stop.place }, 'live_activity');
        }
    }, []);
    useEffect(() => {
        if (!driverId || !nativeLive.available) return;
        void takeArrivals();
        return nativeLive.onPendingActions(() => void takeArrivals());
    }, [driverId, takeArrivals]);
    useEffect(() => {
        if (appState === 'active' || waypoint) void takeArrivals();
    }, [appState, waypoint, takeArrivals]);

    /* The activity's links. */
    const waypointRef = useRef(waypoint);
    waypointRef.current = waypoint;
    useEffect(() => {
        const handle = (url?: string | null) => {
            if (!url) return;
            const match = /:\/\/live-activity\/(open|arrive|navigate)\?key=([^&]+)/.exec(url);
            if (!match) return;
            const [, what, rawKey] = match;
            const key = decodeURIComponent(rawKey);
            const current = waypointRef.current;
            const target = current && current.key === key ? current : undefined;
            const stop = stopFromKey(key);
            if (what === 'navigate' && target) {
                openNavigation(target);
                return;
            }
            if (what === 'arrive' && stop) {
                // iOS 16 (no App Intents): the button opens the app, which marks the waypoint and shows it.
                void arrive({ manifest: stop.manifestId, stop: stop.stopId, place: stop.place }, 'live_activity');
            }
            if (stop) openWaypoint(stop);
            else if (target) openWaypoint(target);
        };
        Linking.getInitialURL().then(handle).catch(() => {});
        const subscription = Linking.addEventListener('url', ({ url }) => handle(url));
        return () => subscription.remove();
    }, []);

    /* The Live Activity itself. */
    const online = !!driverId && duty !== 'off';
    const frozen = useRef<Frozen | null>(null);
    const last = useRef<{ json: string; key: string; arrived: boolean; stale: boolean; at: number; running: boolean }>({ json: '', key: '', arrived: false, stale: false, at: 0, running: false });
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!online || !waypoint || !nativeLive.available) return;
        const timer = setInterval(() => setTick((n) => n + 1), TICK_MS);
        return () => clearInterval(timer);
    }, [online, waypoint]);

    useEffect(() => {
        if (!nativeLive.available) return;
        if (!online || !waypoint) {
            if (last.current.running) {
                last.current = { json: '', key: '', arrived: false, stale: false, at: 0, running: false };
                frozen.current = null;
                void nativeLive.end();
            }
            return;
        }
        const { state, fresh } = buildState(waypoint, { t, organizationName, units: units === 'imperial' ? 'imperial' : 'metric', reachable, frozen: frozen.current });
        if (reachable) frozen.current = fresh;
        const json = JSON.stringify(state);
        const previous = last.current;
        if (previous.running && json === previous.json) return;
        // The waypoint changing, or arriving, goes at once; the clock and the distance moving on wait their turn.
        const urgent = !previous.running || previous.key !== state.waypointKey || previous.arrived !== state.arrived || previous.stale !== state.stale;
        if (!urgent && Date.now() - previous.at < MIN_UPDATE_MS) return;
        // An activity can only be started with the app in front; it starts when the driver next opens it.
        if (!previous.running && appState !== 'active') return;
        last.current = { json, key: state.waypointKey, arrived: state.arrived, stale: state.stale, at: Date.now(), running: previous.running };
        void (async () => {
            const ok = previous.running ? await nativeLive.update(state) : await nativeLive.start(driverId as string, state);
            // Not started (the driver has Live Activities off, or the app went to the background first): tried again later.
            last.current = { ...last.current, running: ok || previous.running, json: ok ? json : '' };
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [online, waypoint, reachable, t, organizationName, units, tick, appState, driverId]);

    // Signing out ends it whatever else is going on.
    useEffect(() => () => void nativeLive.end(), []);

    /* "Arrived at waypoint 4?" on entering the waypoint's area with the app in the background. */
    const inside = useRef<{ key: string; inside: boolean } | null>(null);
    useEffect(() => {
        if (!online || !waypoint?.point || !position) return;
        const distance = haversineM(position, waypoint.point);
        const was = inside.current?.key === waypoint.key ? inside.current.inside : false;
        const now = was ? distance <= ARRIVAL_RADIUS_M + LEAVE_MARGIN_M : distance <= ARRIVAL_RADIUS_M;
        inside.current = { key: waypoint.key, inside: now };
        // Asked once per entry: "Not yet" asks again only after leaving and coming back.
        // Not asked at a waypoint whose order still waits for dispatch: it cannot be arrived at yet.
        const ref = stopFromKey(waypoint.key);
        const held = ref ? stopAwaitsDispatch(manifestStore.stop(ref.manifestId, ref.stopId)) : false;
        if (now && !was && !waypoint.arrived && !held && appState !== 'active' && Platform.OS !== 'web') postArrivalQuestion(waypoint);
    }, [online, waypoint, position, appState]);

    // Answered on the screen, or no longer the next waypoint: the question goes.
    const asked = useRef<string | null>(null);
    useEffect(() => {
        const key = waypoint && !waypoint.arrived ? waypoint.key : null;
        if (asked.current && asked.current !== key) clearArrivalQuestion(asked.current);
        asked.current = key;
    }, [waypoint]);

    return null;
}

export default LiveHost;
