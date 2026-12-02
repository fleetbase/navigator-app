/**
 * Waypoint — design round 3, idea A (WaypointA.dc.html, s205) in every state of
 * WaypointStates.dc.html (s209).
 *
 * The map on top shows this leg only: the driver, the waypoint, the one before and the one
 * after, with the console's markers and the road line. One sheet over it, pulled down for more
 * map, carries everything about the waypoint and, at its foot, one big action by state:
 *
 *   pending     Navigate, with I'm here beside it; Do this one next and Can't deliver (a
 *               pickup: Skip) under them. No coordinates: I'm here is the main button.
 *   arrived     the order's next step (Scan 3 items, Next: …), Can't deliver or Skip under it;
 *               several orders here: Start · order 1 of 3.
 *   done        no buttons: when, how long, and what was captured.
 *   own         a fuel, break, depot or other waypoint of no order: Log a fill-up or Start
 *               break, Mark done, Remove (only one the driver added).
 *
 * Who decided the order is always said: pinned by you (Unpin), locked by dispatch, or
 * waiting for dispatch to agree (Withdraw). What the driver does here works without signal
 * and says "saved on phone"; changes dispatch has to see first say they send with signal.
 *
 * Arrival is checked against the waypoint's coordinate before anything is sent. Inside the
 * radius it just happens. Outside it the foot of the screen asks first, and an arrival
 * confirmed from 340 m away is recorded with the position and the distance; with no fix it is
 * recorded as position unknown.
 *
 * The items handled here are listed in the order screen's item rows (tap: the item pager, the
 * app's item screen): to collect at a pickup, to deliver at a drop-off, grouped by order when
 * several orders share the waypoint (waypoint/waypointModel).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Share, View, useWindowDimensions } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { XStack, YStack, useTheme } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Body, Heading, Secondary } from '../ui/Text';
import { StatusPill } from '../ui/StatusPill';
import { Button } from '../ui/Button';
import { Banner, Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { Field } from '../ui/Field';
import { OrderMap, type OrderMapStop } from '../ui/OrderMap';
import { markerKindOf } from '../ui/RouteMap';
import { colorForId } from '../ui/routeColors';
import { sequenceFlow, nextActivity, type FlowActivity } from '../ui/ActivityStepper';
import { describeStatus } from '../theme/status';
import { space } from '../theme/tokens';
import { useTranslation } from '../i18n/useTranslation';
import { useSettings, useResolvedScheme } from '../settings';
import { useSync, useDeviceLocation, toGeoPoint } from '../shell';
import { useFleetbase, useQueue } from '../api';
import {
    useManifest,
    useStopUpdate,
    useOrderRecord,
    useOrder,
    useOrderConfig,
    useOrderProofs,
    useManifestRoute,
    bucketOf,
    checkArrival,
    coordsOfStop,
    coordsOfPoint,
    formatLatLng,
    haversineM,
    isStopDone,
    isOrderFinished,
    ARRIVAL_RADIUS_M,
    orderConfigIdOf,
    orderStops,
    payloadOf,
    proofFor,
    cashOnDeliveryOf,
    customerContactOf,
    displayIdOf,
    entityIdOf,
    placeLines,
    manifestStore,
    stopAwaitsDispatch,
    useNotDispatchedRefusals,
    type ArrivalCheck,
    type ManifestRecord,
    type ManifestStopRecord,
} from '../data';
import { useItemScans, entityScanIdOf } from '../data/useItemScans';
import { useCollectedMark } from '../data/money';
import { proofMethodOf } from '../data/useProofCapture';
import { useNavigatorSettings } from '../data/useNavigatorSettings';
import { lockedByOf, usePinStop } from '../data/useRouteReorder';
import { isOwnStop, stopKindOf, useRemoveStop } from '../data/useRouteStops';
import { stepAnswerFor, useOrderWorkOrders, workOrderSettingsOf } from '../data/workOrderSteps';
import { formatClock, formatDuration, formatMeters, formatMoney } from '../format';
import { MapButton, WaitingNotice } from './orderDetail/OrderSheetParts';
import { ItemRow } from './orderDetail/OrderSections';
import { ItemPagerModal } from './item/ItemPagerModal';
import { Section } from './jobs/parts';
import { HomeIcon } from './home/parts';
import { openFuelScan, useStartBreakHere } from './jobs/StopKinds';
import { Chip, ContactRow, FactRows, GhostButton, MetricGrid, NoteRow, OrderCard, OrderRow, StateCard, type FactRow, type MetricCell } from './waypoint/WaypointParts';
import {
    finishedAtOf,
    firstOpen,
    fromYouOf,
    itemDirectionOf,
    itemsAtStop,
    minutesBetween,
    ordinalKey,
    pendingPinOf,
    roleOf,
    skipReasonOf,
    waypointGroupOf,
    type WaypointRole,
} from './waypoint/waypointModel';

export interface StopDetailScreenProps {
    manifestId: string;
    stopId: string;
    /** Leaves the screen: the round button over the map's top left. */
    onBack?: () => void;
    onNavigate?: (destination: { latitude: number; longitude: number; label?: string }) => void;
    onOpenOrder?: (orderId: string) => void;
    /** Opens the review-before-complete screen (R2 C4), for a waypoint whose order has no step left. */
    onComplete?: (manifestId: string, stopId: string) => void;
    /** Opens "Can't deliver" (failed delivery A + D) for the waypoint's order. */
    onCantDeliver?: (orderId: string, waypoint?: string) => void;
    /** The round button over the map's top right: the whole route on Jobs → Map. */
    onOpenFullMap?: () => void;
    /** A work-order step (s209 K): its form, or the work order it raised. */
    onRaiseWorkOrder?: (request: { orderId: string; activityCode: string }) => void;
    onOpenWorkOrder?: (request: { orderId: string; activityCode: string }) => void;
    /** Injected in tests; defaults to Linking. */
    openUrl?: (url: string) => Promise<unknown>;
}

type Notice = { tone: 'neutral' | 'success' | 'danger'; text: string } | null;

/** How much of the screen the map keeps with the sheet at rest (s205: the sheet starts at 232 of 844). */
const MAP_SHARE = 0.275;
const MAP_BUTTON = 44;
const MAP_BUTTON_GAP = 16;
const GUTTER = 16;
const SHEET_GAP = 10;
const ACTION_HEIGHT = 60;

/** What the item rows open: the item pager over this screen, at one order's items. */
interface PagerState {
    orderId: string;
    entities: Record<string, unknown>[];
    index: number;
}

export function StopDetailScreen({ manifestId, stopId, onBack, onNavigate, onOpenOrder, onComplete, onCantDeliver, onOpenFullMap, onRaiseWorkOrder, onOpenWorkOrder, openUrl = (url: string) => Linking.openURL(url) }: StopDetailScreenProps) {
    const { t, locale } = useTranslation();
    const { units } = useSettings();
    const scheme = useResolvedScheme();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { isOnline } = useSync();
    const position = useDeviceLocation();
    const { adapter } = useFleetbase();
    const queue = useQueue();
    const settings = useNavigatorSettings();
    const { manifest, stops, isLoading, failed, error, retry, refresh } = useManifest(manifestId);
    const { update, isSaving } = useStopUpdate(manifestId);
    const { setPinned, isSaving: isPinning } = usePinStop(manifestId);
    const { remove, isRemoving } = useRemoveStop(manifestId);
    const breakHere = useStartBreakHere();
    // Changes saved without signal and refused because the order was not dispatched.
    const notDispatchedRefusals = useNotDispatchedRefusals(manifestId);

    const stop = useMemo(() => stops.find((s) => s.id === stopId), [stops, stopId]);
    // The orders' waypoints at this same place, next to it in driving order: arrived at once, finished each on its own.
    const group = useMemo(() => waypointGroupOf(stops, stop), [stops, stop]);
    const focus = firstOpen(group) ?? stop;
    const focusOrderId = focus?.order?.id ?? undefined;
    const { order } = useOrderRecord(focusOrderId);
    const { flow } = useOrderConfig(orderConfigIdOf(order));
    const scans = useItemScans(focusOrderId);
    const { proofs } = useOrderProofs(focusOrderId);
    const collectedMark = useCollectedMark(focusOrderId);
    const flowRaisesWorkOrders = useMemo(() => flow.some((activity) => Boolean(workOrderSettingsOf(activity))), [flow]);
    const { steps: workOrderSteps } = useOrderWorkOrders(flowRaisesWorkOrders ? order?.id : undefined);
    const { route } = useManifestRoute(manifestId, stops, { remaining: true });

    const [notice, setNotice] = useState<Notice>(null);
    const [arrival, setArrival] = useState<ArrivalCheck | null>(null);
    const [skipping, setSkipping] = useState(false);
    const [skipReason, setSkipReason] = useState('');
    const [removing, setRemoving] = useState(false);
    const [removeError, setRemoveError] = useState<string | null>(null);
    // A pin sent for approval this visit, and where the waypoint was when it was pinned.
    const [askedAt, setAskedAt] = useState<string | null>(null);
    const [pinnedFrom, setPinnedFrom] = useState<number | null>(null);
    const [withdrawing, setWithdrawing] = useState(false);
    const [pager, setPager] = useState<PagerState | null>(null);

    /*
     * The sheet, as the order screen's: at rest it leaves the top of the map showing, and at
     * its highest it stops under the round buttons.
     */
    const windowHeight = useWindowDimensions().height;
    const [layoutHeight, setLayoutHeight] = useState(0);
    const height = layoutHeight || windowHeight;
    const buttonsTop = Math.max(insets.top, space[4]);
    const restHeight = Math.round(height * (1 - MAP_SHARE));
    const fullHeight = Math.max(restHeight + 1, Math.round(height - (buttonsTop + MAP_BUTTON + MAP_BUTTON_GAP)));
    const snapPoints = useMemo(() => [restHeight, fullHeight], [restHeight, fullHeight]);
    const sheetRef = useRef<BottomSheet>(null);
    const [footerHeight, setFooterHeight] = useState(0);

    const ordinal = useCallback((n: number) => t(`waypointScreen.ordinal.${ordinalKey(n, locale)}`, { n }), [t, locale]);

    const send = useCallback(
        async (target: ManifestStopRecord, input: Parameters<typeof update>[1], keys: { queued: string; sent: string }) => {
            const outcome = await update(target, input);
            if (outcome === 'queued') setNotice({ tone: 'neutral', text: t(keys.queued) });
            else if (outcome === 'sent') setNotice({ tone: 'success', text: t(keys.sent) });
            else if (outcome === 'not-dispatched') setNotice({ tone: 'danger', text: t('dispatchHold.refused') });
            else setNotice({ tone: 'danger', text: t('stopDetail.updateFailed') });
            return outcome;
        },
        [t, update]
    );

    /** Once for every order's waypoint here: the arrival position, the check, the distance. */
    const recordArrival = useCallback(
        async (check: ArrivalCheck) => {
            if (!stop) return;
            setArrival(null);
            const meta: Record<string, unknown> = {
                arrival_position: toGeoPoint(position),
                arrival_check: check.kind,
                ...('distanceM' in check ? { arrival_distance_m: Math.round(check.distanceM) } : {}),
            };
            // An order still waiting for dispatch is not arrived at with the others here.
            const targets = group.filter((s) => !isStopDone(s) && s.status !== 'arrived' && !stopAwaitsDispatch(s));
            for (const target of targets.length ? targets : [stop]) {
                await send(target, { status: 'arrived', meta }, { queued: 'stopDetail.arrivedQueued', sent: 'stopDetail.arrivedSent' });
            }
        },
        [group, position, send, stop]
    );

    const arrive = useCallback(() => {
        const check = checkArrival(stop, position);
        if (check.kind === 'in-range' || check.kind === 'no-stop-location') {
            void recordArrival(check);
            return;
        }
        // Out of range, or no fix: the driver is asked before anything is sent.
        setArrival(check);
    }, [position, recordArrival, stop]);

    const skip = useCallback(async () => {
        if (!focus) return;
        const outcome = await send(
            focus,
            { status: 'skipped', meta: { ...(skipReason.trim() ? { skip_reason: skipReason.trim() } : {}), skipped_at: new Date().toISOString() } },
            { queued: 'stopDetail.skippedQueued', sent: 'stopDetail.skippedNotice' }
        );
        if (outcome !== 'failed') setSkipping(false);
    }, [focus, send, skipReason]);

    // The driver's pin on this waypoint waiting for dispatch, as the manifest's read names it.
    const proposal = pendingPinOf(manifest as Record<string, unknown> | undefined, stopId);
    const listsProposals = Array.isArray((manifest as Record<string, unknown> | undefined)?.pending_proposals);
    useEffect(() => {
        // A server that lists the proposals has the last word: once it no longer lists this one, it was decided or withdrawn.
        if (askedAt && listsProposals && !proposal && !isPinning) setAskedAt(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [manifest?.revision, manifest?.updated_at, proposal?.id, listsProposals]);

    if (!stop) {
        const back = onBack ? <MapButton icon="back" label={t('waypointScreen.back')} onPress={onBack} testID="stop-back" /> : null;
        return (
            <YStack flex={1} backgroundColor="$background" paddingTop={buttonsTop} paddingHorizontal={GUTTER} gap={space[3]} testID={isLoading ? 'stop-loading' : 'stop-detail-missing'}>
                {back}
                {isLoading ? (
                    <>
                        <Skeleton height={96} />
                        <Skeleton height={180} />
                    </>
                ) : (
                    <YStack flex={1} justifyContent="center">
                        <FailureState error={failed ? error : { message: 'not found', status: 404 }} isOnline={isOnline} onRetry={retry} t={t} testID="stop-error" />
                    </YStack>
                )}
            </YStack>
        );
    }

    /* -- What the waypoint is ----------------------------------------------------------- */

    const place = stop.place;
    const point = coordsOfStop(stop);
    const kind = stopKindOf(stop);
    const own = isOwnStop(stop);
    const role: WaypointRole | undefined = roleOf(stop);
    const several = group.length > 1;
    const total = manifest?.stops?.length ?? stops.length;
    const sequence = Number(stop.sequence) || stops.indexOf(stop) + 1;
    const allDone = group.every((s) => isStopDone(s));
    const anyArrived = group.some((s) => s.status === 'arrived');
    const status = allDone ? (group.every((s) => s.status === 'skipped') ? 'skipped' : 'completed') : anyArrived ? 'arrived' : 'pending';
    const done = allDone;
    const arrived = !done && anyArrived;
    const pending = !done && !arrived;
    const isPickup = role === 'pickup';
    const named = placeLines(place as Record<string, unknown> | undefined);
    const title = named.title ?? (stop.label as string | undefined) ?? (kind ? t(`routeStops.kind.${kind}`) : t('route.unnamedStop', { sequence }));
    const address = named.title && named.address && named.address !== named.title ? named.address : undefined;
    const doneAt = done ? finishedAtOf(group[group.length - 1]) : undefined;
    const minutesHere = done ? minutesBetween(stop.actual_arrival, doneAt) : undefined;

    // The line above the place name says what state the waypoint is in.
    const eyebrow = (() => {
        if (done && status === 'skipped') return t('waypointScreen.eyebrow.skipped', { time: formatClock(doneAt) });
        if (done) {
            const word = isPickup ? 'collected' : role === 'dropoff' ? 'delivered' : 'done';
            return minutesHere != null && minutesHere >= 0 ? t(`waypointScreen.eyebrow.${word}`, { time: formatClock(doneAt), minutes: minutesHere }) : t(`waypointScreen.eyebrow.${word}At`, { time: formatClock(doneAt) });
        }
        if (arrived && stop.actual_arrival) return t('waypointScreen.eyebrow.here', { time: formatClock(stop.actual_arrival), sequence, total });
        if (kind) return t(own ? 'waypointScreen.eyebrow.own' : 'waypointScreen.eyebrow.ownDispatch', { kind: t(`routeStops.kind.${kind}`), sequence, total });
        if (several) return t('waypointScreen.eyebrow.orders', { count: group.length, sequence, total });
        if (role && role !== 'waypoint') return t('waypointScreen.eyebrow.pending', { role: t(`waypointScreen.role.${role}`), sequence, total });
        return t('waypointScreen.eyebrow.plain', { sequence, total });
    })();
    const eyebrowTone = done || arrived ? 'success' : kind || several ? 'secondary' : isPickup ? 'success' : role === 'dropoff' ? 'danger' : role === 'return' ? 'warning' : 'brand';

    /* -- ETA · Window · From you ----------------------------------------------------- */

    const eta = stop.estimated_arrival ?? undefined;
    const windowStart = stop.time_window_start ?? undefined;
    const windowEnd = stop.time_window_end ?? undefined;
    const lateBy = eta && windowEnd ? minutesBetween(windowEnd, eta) : undefined;
    const fromYou = fromYouOf(route, stop.id);
    const straightM = position && point ? haversineM(position, point) : undefined;
    const fromYouM = fromYou.distanceM ?? straightM;
    const etaInS = eta ? Math.max(0, (Date.parse(eta) - Date.now()) / 1000) : undefined;
    const fromYouS = fromYou.durationS ?? (etaInS && Number.isFinite(etaInS) ? etaInS : undefined);
    const stale = !isOnline;
    const asOf = stale ? (stop.updated_at ?? manifest?.updated_at) : undefined;
    const metricCells: MetricCell[] = [
        {
            key: 'eta',
            label: t('waypointScreen.metric.eta'),
            value: eta ? formatClock(eta) : t('waypointScreen.metric.none'),
            stale,
            hint: stale && asOf ? t('waypointScreen.metric.asOf', { time: formatClock(asOf) }) : lateBy == null ? undefined : lateBy > 0 ? t('waypointScreen.metric.late', { minutes: lateBy }) : t('waypointScreen.metric.onTime'),
            hintTone: stale ? 'secondary' : lateBy != null && lateBy > 0 ? 'danger' : 'success',
        },
        ...(windowStart || windowEnd
            ? [
                  {
                      key: 'window',
                      wide: true,
                      label: t('waypointScreen.metric.window'),
                      value: windowStart && windowEnd ? `${formatClock(windowStart)}–${formatClock(windowEnd)}` : formatClock(windowEnd ?? windowStart),
                      hint: lateBy != null && lateBy <= 0 ? t('waypointScreen.metric.spare', { count: -lateBy }) : undefined,
                      hintTone: 'secondary' as const,
                  },
              ]
            : []),
        {
            key: 'from',
            label: t('waypointScreen.metric.fromYou'),
            value: fromYouM != null ? `${fromYou.distanceM == null ? '~' : ''}${formatMeters(fromYouM, units)}` : t('waypointScreen.metric.none'),
            hint: fromYouS ? formatDuration(fromYouS) : undefined,
        },
    ];

    /* -- The order here ------------------------------------------------------------------ */

    const orderColor = focusOrderId ? colorForId(focusOrderId) : '#475467';
    const trackingNumber = order ? displayIdOf(order) : (focus?.order?.tracking_number ?? undefined);
    const items = order && focus ? itemsAtStop(order, focus) : [];
    const sequenced = sequenceFlow(flow);
    const statusIndex = sequenced.ordered ? sequenced.steps.findIndex((a) => a.code === order?.status) : -1;
    const stillToCome = order && !isOrderFinished(order) ? (sequenced.ordered ? sequenced.steps.filter((_, index) => index > statusIndex) : flow) : [];
    const proofSteps = stillToCome.filter((activity) => activity.require_pod);
    const cod = cashOnDeliveryOf(order);
    const cashHere = cod && (role === 'dropoff' || (role === 'waypoint' && !payloadOf(order).dropoff)) ? cod : undefined;
    const cashTaken = Boolean(collectedMark) || (cashHere ? !cashHere.toCollect : false);
    const methodWord = (activity: FlowActivity) => t(`waypointScreen.method.${proofMethodOf(activity.pod_method)}`);
    const neededMethods = [...new Set(proofSteps.map(methodWord))];
    const orderLine = [
        t('waypointScreen.order.items', { count: items.length }),
        neededMethods.length ? t('waypointScreen.order.needed', { methods: neededMethods.join(' + ') }) : undefined,
    ]
        .filter(Boolean)
        .join(' · ');

    // Who to ask for: the waypoint's own contact when dispatch set one, else the order's customer, else the place's phone.
    const waypointContact = (stop.customer as { name?: string; phone?: string } | null | undefined) ?? undefined;
    const customer = customerContactOf(order);
    const contact = waypointContact?.name || waypointContact?.phone ? waypointContact : customer?.name || customer?.phone ? customer : place?.phone ? { name: named.title ?? String(place.phone), phone: String(place.phone) } : undefined;
    const contactName = contact?.name ?? contact?.phone ?? '';
    const call = contact?.phone ? () => void openUrl(`tel:${String(contact.phone).replace(/\s+/g, '')}`).catch(() => undefined) : undefined;
    const message = contact?.phone ? () => void openUrl(`sms:${String(contact.phone).replace(/\s+/g, '')}`).catch(() => undefined) : undefined;

    // The waypoint's note: dispatch's, the place's own instructions, the building and the gate code.
    const placeMeta = (place?.meta ?? {}) as Record<string, unknown>;
    const noteText = [stop.notes, typeof placeMeta.instructions === 'string' ? placeMeta.instructions : undefined, typeof place?.instructions === 'string' ? (place.instructions as string) : undefined, place?.building ? t('waypointScreen.note.building', { building: place.building }) : undefined]
        .map((line) => (typeof line === 'string' ? line.trim() : ''))
        .filter((line, index, all) => line && all.indexOf(line) === index)
        .join(' ');
    const gateCode = place?.security_access_code ? String(place.security_access_code) : undefined;

    // How long the waypoint takes (the waypoint's service time); a waypoint of your own says its length in its own row.
    const serviceS = kind ? 0 : Number(stop.service_time ?? stop.planned_duration_s) || 0;

    /* -- Who decided the order ------------------------------------------------------------ */

    const revision = typeof manifest?.revision === 'number' ? manifest.revision : undefined;
    const lockedBy = lockedByOf(stop as ManifestStopRecord & { locked_by?: unknown });
    const reorderable = Boolean(manifest && revision !== undefined && settings.allowDriverReorder === true && bucketOf(manifest as ManifestRecord) === 'today' && manifest.status !== 'cancelled' && manifest.status !== 'completed');
    const waiting = !done && (Boolean(proposal) || Boolean(askedAt)) && lockedBy !== 'driver';
    const pinnable = pending && reorderable && !lockedBy && !waiting && !own;

    const pin = async (locked: boolean) => {
        if (revision === undefined) return;
        setNotice(null);
        const from = sequence;
        const outcome = await setPinned(stop, locked, revision);
        if (outcome.kind === 'applied') {
            setPinnedFrom(locked ? from : null);
            setNotice({ tone: 'success', text: locked ? t('routeReorder.pinnedNextShort') : t('routeReorder.unpinned') });
        } else if (outcome.kind === 'queued') {
            setPinnedFrom(locked ? from : null);
            setNotice({ tone: 'neutral', text: t('routeReorder.savedOnPhone') });
        } else if (outcome.kind === 'pending') {
            setAskedAt(new Date().toISOString());
            void refresh();
        } else if (outcome.kind === 'conflict') setNotice({ tone: 'neutral', text: t('routeOptimise.dispatchChanged') });
        else if (outcome.kind === 'refused') {
            const first = outcome.mustComeFirst ? stops.find((s) => s.id === outcome.mustComeFirst) : undefined;
            setNotice({
                tone: 'danger',
                text:
                    outcome.code === 'precedence'
                        ? roleOf(first) === 'pickup'
                            ? t('routeReorder.pickupFirst')
                            : t('routeReorder.mustComeFirst', { name: first?.place?.name ?? first?.label ?? t('jobs.kind.waypoint') })
                        : outcome.code === 'locked_by_dispatch'
                          ? t('routeReorder.lockedByDispatch')
                          : outcome.code === 'reorder_not_allowed'
                            ? t('routeReorder.notAllowed')
                            : t('routeReorder.failed'),
            });
        } else setNotice({ tone: 'danger', text: t('routeReorder.failed') });
    };

    /** Withdraw a pin waiting for dispatch (`DELETE manifests/{id}/proposals/{proposal}`, FleetOps 0.7.4+). */
    const withdraw = async () => {
        if (!proposal?.id) return;
        setWithdrawing(true);
        try {
            const result = (await adapter.delete(`manifests/${manifestId}/proposals/${proposal.id}`)) as { data?: ManifestRecord } & ManifestRecord;
            const row = (result?.data ?? result) as ManifestRecord;
            if (row?.id && Array.isArray(row.stops)) manifestStore.upsert({ ...row, stops: row.stops });
            else void refresh();
            setAskedAt(null);
            setNotice({ tone: 'neutral', text: t('waypointScreen.waiting.withdrawn') });
        } catch {
            setNotice({ tone: 'danger', text: t('waypointScreen.waiting.withdrawFailed') });
        } finally {
            setWithdrawing(false);
        }
    };

    // The arrival saved on this phone and not sent yet (s209 I).
    const savedArrival = queue.items.find((item) => item.method === 'PATCH' && item.path === `manifest-stops/${stop.id}` && (item.body as { status?: string } | undefined)?.status === 'arrived' && item.status !== 'failed');
    const savedDistance = Number((item => (item?.body as { meta?: { arrival_distance_m?: unknown } } | undefined)?.meta?.arrival_distance_m)(savedArrival));
    // Nothing is done here while the order waits for dispatch (data/dispatchGate, the order screen's rule).
    const held = !kind && !done && stopAwaitsDispatch(focus ?? stop, order, flow);
    const refusedHere = notDispatchedRefusals.find((item) => group.some((s) => item.path === `manifest-stops/${s.id}`));

    const stateCard = (() => {
        if (refusedHere && !done) {
            return (
                <StateCard
                    tone="warning"
                    icon="phone"
                    title={t('dispatchHold.queuedRefusedTitle')}
                    body={t('dispatchHold.queuedRefusedBody', { time: formatClock(new Date(refusedHere.createdAt).toISOString()) })}
                    testID="stop-refused-not-dispatched"
                />
            );
        }
        if (savedArrival && !done) {
            const time = formatClock(new Date(savedArrival.createdAt).toISOString());
            return (
                <StateCard
                    tone="neutral"
                    icon="phone"
                    title={t('waypointScreen.offline.arrivalTitle')}
                    body={Number.isFinite(savedDistance) && savedDistance > 0 ? t('waypointScreen.offline.arrivalBody', { time, distance: formatMeters(savedDistance, units) }) : t('waypointScreen.offline.arrivalBodyPlain', { time })}
                    testID="stop-arrival-saved"
                />
            );
        }
        if (done) return null;
        if (lockedBy === 'dispatch') return <StateCard tone="neutral" icon="lock" title={t('waypointScreen.locked.title')} body={t('waypointScreen.locked.body', { sequence, ordinal: ordinal(sequence) })} testID="stop-locked-by-dispatch" />;
        if (lockedBy === 'driver')
            return <StateCard tone="brand" icon="pin" title={t('waypointScreen.pinned.title')} body={pinnedFrom && pinnedFrom !== sequence ? t('waypointScreen.pinned.body', { from: ordinal(pinnedFrom) }) : t('waypointScreen.pinned.bodyPlain')} testID="stop-pinned" />;
        if (waiting) {
            const at = proposal?.at ?? askedAt;
            return (
                <StateCard
                    tone="warning"
                    icon="clock"
                    title={t('waypointScreen.waiting.title')}
                    body={at ? t('waypointScreen.waiting.body', { time: formatClock(at), ordinal: ordinal(sequence) }) : t('waypointScreen.waiting.bodyNoTime', { ordinal: ordinal(sequence) })}
                    testID="stop-waiting-dispatch"
                />
            );
        }
        return null;
    })();

    /* -- What this state shows under the header ------------------------------------------ */

    // Arrived: the order's steps still to do here, and how many are done (s209 C).
    const stepRows: FactRow[] = [];
    if (arrived && order && !kind) {
        const parts = [...proofSteps.map((activity) => ({ word: methodWord(activity), done: !!proofFor(order.id, activity.code) })), ...(cashHere ? [{ word: t('waypointScreen.method.cash'), done: cashTaken }] : [])];
        if (parts.length) {
            const words = parts.map((part) => part.word);
            const label = words.map((word, index) => (index ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(' · ');
            stepRows.push({ key: 'steps', label, value: t('waypointScreen.steps', { done: parts.filter((part) => part.done).length, total: parts.length }), testID: 'stop-steps' });
        }
    }

    // Done: when, and what was captured (s209 D).
    const doneRows: FactRow[] = [];
    if (done) {
        if (status === 'skipped') {
            const reason = skipReasonOf(stop);
            doneRows.push({ key: 'skipped', label: reason ? t('waypointScreen.done.skipped', { reason }) : t('waypointScreen.done.skippedPlain'), value: formatClock(doneAt), testID: 'stop-done-skipped' });
        } else {
            const scanned = items.map((entity) => scans.scanOf(entityScanIdOf(entity))).filter((scan): scan is NonNullable<typeof scan> => !!scan);
            if (scanned.length) {
                const latest = scanned.map((scan) => scan.at).sort().pop();
                doneRows.push({ key: 'scanned', label: t('waypointScreen.done.scanned', { count: scanned.length }), value: formatClock(latest), testID: 'stop-done-scanned' });
            }
            if (cashHere && cashTaken) {
                doneRows.push({ key: 'cash', label: t('waypointScreen.done.cash', { amount: formatMoney(cashHere.amount, cashHere.currency ?? undefined) }), value: formatClock(collectedMark?.at ?? cashHere.collectedAt), testID: 'stop-done-cash' });
            }
            const captured = (proofs ?? []).filter((proof) => proof.type === 'photo' || proof.type === 'signature');
            if (captured.length) {
                const kinds = [...new Set(captured.map((proof) => t(`waypointScreen.done.${proof.type}`)))];
                const latest = captured.map((proof) => proof.created_at ?? '').sort().pop();
                doneRows.push({ key: 'proof', label: kinds.join(' · '), value: formatClock(latest), testID: 'stop-done-proof' });
            }
            if (!doneRows.length) doneRows.push({ key: 'completed', label: t('waypointScreen.done.completed'), value: formatClock(doneAt), testID: 'stop-done-completed' });
        }
    }

    // A fuel, break, depot or other waypoint still to do: when it is reached (s209 G).
    const ownRows: FactRow[] =
        kind && !done
            ? [
                  {
                      key: 'eta',
                      label: kind === 'break' && stop.planned_duration_s ? t('waypointScreen.own.breakFor', { minutes: Math.round(Number(stop.planned_duration_s) / 60) }) : t('waypointScreen.own.etaAbout'),
                      value: eta ? (fromYouS ? t('waypointScreen.own.etaValue', { time: formatClock(eta), duration: formatDuration(fromYouS) }) : formatClock(eta)) : t('waypointScreen.metric.none'),
                      testID: 'stop-own-eta',
                  },
              ]
            : [];

    // The order's next step here (s209 C, K): what the main button does once arrived.
    const next = order && !isOrderFinished(order) ? nextActivity(flow, order.status) : undefined;
    const workOrder = next && workOrderSettingsOf(next) ? next : undefined;
    const workOrderRecord = workOrder ? workOrderSteps?.find((step) => step.activity === workOrder.code) : undefined;
    const workOrderCode = workOrderRecord?.work_order?.code ?? (workOrder && order ? stepAnswerFor(order.id, workOrder.code)?.step?.work_order?.code : undefined);
    const workOrderIndex = workOrder && sequenced.ordered ? sequenced.steps.findIndex((a) => a.code === workOrder.code) : -1;
    const stepLabel = (activity?: FlowActivity) => {
        if (!activity) return '';
        const d = describeStatus(activity.code);
        return t(d.labelKey, { defaultValue: activity.status ?? d.defaultLabel });
    };
    const openWorkOrder =
        workOrder && order
            ? () => (workOrderCode && onOpenWorkOrder ? onOpenWorkOrder({ orderId: order.id, activityCode: workOrder.code }) : onRaiseWorkOrder?.({ orderId: order.id, activityCode: workOrder.code }))
            : undefined;
    const workOrderRows: FactRow[] =
        workOrder && !done && (onRaiseWorkOrder || onOpenWorkOrder)
            ? [
                  {
                      key: 'work-order',
                      label: workOrderIndex >= 0 ? t('waypointScreen.workOrder.step', { number: workOrderIndex + 1 }) : t('waypointScreen.workOrder.stepPlain'),
                      value: workOrderCode ?? t('waypointScreen.workOrder.open'),
                      action: !workOrderCode,
                      mono: !!workOrderCode,
                      onPress: openWorkOrder,
                      testID: 'stop-work-order',
                  },
                  ...(workOrderIndex > 0 ? [{ key: 'after', label: t('waypointScreen.workOrder.after'), value: stepLabel(sequenced.steps[workOrderIndex - 1]) }] : []),
              ]
            : [];

    /* -- The map -------------------------------------------------------------------------- */

    const index = stops.findIndex((s) => s.id === group[0].id);
    const lastIndex = stops.findIndex((s) => s.id === group[group.length - 1].id);
    const mapStops: OrderMapStop[] = [stops[index - 1], stop, stops[lastIndex + 1]].flatMap((s) => {
        const at = s ? coordsOfPoint(s.place?.location) : undefined;
        return s && at ? [{ id: s.id, point: at, sequence: Number(s.sequence) || undefined, kind: markerKindOf(roleOf(s)), number: Number(s.waypoint_index) || undefined, name: placeLines(s.place as Record<string, unknown> | undefined).title, done: isStopDone(s) || (s.id !== stop.id && s === stops[index - 1]) }] : [];
    });
    const mapRoute = fromYou.leg.length > 1 ? [...fromYou.leg, ...fromYou.beyond] : [];

    /* -- The foot of the screen ------------------------------------------------------------ */

    const navigateTo = point && onNavigate ? () => onNavigate({ ...point, label: title }) : undefined;
    const cantDeliver = !kind && !isPickup && focusOrderId && onCantDeliver ? () => onCantDeliver(focusOrderId, place?.id ? String(place.id) : undefined) : undefined;
    const quiet = isPickup || !cantDeliver ? <GhostButton label={t('waypointScreen.action.skip')} tone="danger" onPress={() => setSkipping(true)} testID="stop-skip" /> : <GhostButton label={t('failedDelivery.order.cantDeliver')} tone="danger" onPress={cantDeliver} testID="stop-cant-deliver" />;
    const onPrimaryInk = theme.onPrimary?.val as string;
    const big = (label: string, onPress: (() => void) | undefined, testID: string, options: { variant?: 'primary' | 'secondary' | 'destructive'; icon?: boolean; flex?: boolean; width?: number; loading?: boolean } = {}) => (
        <Button
            key={testID}
            height={ACTION_HEIGHT}
            borderRadius={16}
            variant={options.variant ?? 'primary'}
            flex={options.flex ? 1 : undefined}
            width={options.width}
            fullWidth={!options.flex && !options.width}
            loading={options.loading}
            disabled={!onPress}
            onPress={onPress}
            icon={options.icon ? <HomeIcon name="navigate" color={onPrimaryInk} size={20} /> : undefined}
            testID={testID}
        >
            <Body fontSize={options.variant && options.variant !== 'primary' ? 17 : 18} lineHeight={23} fontWeight="800" numberOfLines={1} tone={options.variant === 'destructive' ? 'danger' : options.variant === 'secondary' ? 'primary' : 'onPrimary'}>
                {label}
            </Body>
        </Button>
    );

    const pickupSkip = skipping ? (
        <YStack gap={8} testID="stop-skip-confirm">
            <Field label={t('waypointScreen.skip.title', { sequence })} placeholder={t('waypointScreen.skip.placeholder')} value={skipReason} onChangeText={setSkipReason} testID="stop-skip-reason" />
            <XStack gap={8}>
                {big(t('common.cancel'), () => setSkipping(false), 'stop-skip-cancel', { variant: 'secondary', flex: true })}
                {big(t('waypointScreen.skip.confirm', { sequence }), () => void skip(), 'stop-skip-send', { variant: 'destructive', flex: true, loading: isSaving })}
            </XStack>
        </YStack>
    ) : null;

    const geofence = arrival ? (
        <YStack gap={10} testID={`stop-geofence-${arrival.kind}`}>
            {arrival.kind === 'out-of-range' ? (
                <>
                    <Heading fontSize={19} lineHeight={24} fontWeight="800">
                        {t('waypointScreen.geofence.title', { distance: formatMeters(arrival.distanceM, units), sequence })}
                    </Heading>
                    <Secondary fontSize={14} lineHeight={19}>
                        {t('waypointScreen.geofence.body')}
                    </Secondary>
                    <FactRows
                        rows={[
                            { key: 'radius', label: t('waypointScreen.geofence.radius'), value: formatMeters(ARRIVAL_RADIUS_M, units) },
                            { key: 'points', label: t('waypointScreen.geofence.coordinates'), detail: `${formatLatLng(position) ?? '—'} · ${formatLatLng(point) ?? '—'}` },
                        ]}
                        testID="stop-geofence-facts"
                    />
                    {big(t('waypointScreen.geofence.arriveAnyway'), () => void recordArrival(arrival), 'stop-arrive-anyway', { loading: isSaving })}
                </>
            ) : (
                <>
                    <Heading fontSize={19} lineHeight={24} fontWeight="800">
                        {t('waypointScreen.geofence.noFixTitle')}
                    </Heading>
                    <Secondary fontSize={14} lineHeight={19}>
                        {t('waypointScreen.geofence.noFixBody')}
                    </Secondary>
                    {big(t('waypointScreen.geofence.arriveAnyway'), () => void recordArrival(arrival), 'stop-arrive-no-position', { loading: isSaving })}
                </>
            )}
            {big(t('waypointScreen.geofence.keepDriving'), () => setArrival(null), 'stop-keep-driving', { variant: 'secondary' })}
        </YStack>
    ) : null;

    const doRemove = async () => {
        setRemoveError(null);
        const outcome = await remove(stop);
        if (outcome === 'removed' || outcome === 'queued') onBack?.();
        else setRemoveError(outcome === 'refused' ? t('routeStops.remove.refused') : t('routeStops.remove.failed'));
    };
    const removeConfirm = removing ? (
        <YStack gap={8} testID="own-stop-remove-confirm">
            <Heading fontSize={19} lineHeight={24} fontWeight="800">
                {t('waypointScreen.remove.title', { kind: kind ? t(`routeStops.kind.${kind}`).toLowerCase() : '' })}
            </Heading>
            <Secondary fontSize={14} lineHeight={19}>
                {t('waypointScreen.remove.body')}
            </Secondary>
            {removeError ? (
                <Body fontSize={14} lineHeight={18} fontWeight="700" tone="danger" testID="own-stop-remove-error">
                    {removeError}
                </Body>
            ) : null}
            <XStack gap={8}>
                {big(t('common.cancel'), () => setRemoving(false), 'own-stop-remove-cancel', { variant: 'secondary', flex: true })}
                {big(t('waypointScreen.remove.confirm'), () => void doRemove(), 'own-stop-remove-confirm-yes', { variant: 'destructive', flex: true, loading: isRemoving })}
            </XStack>
        </YStack>
    ) : null;

    const markDone = () => void send(stop, { status: 'completed', meta: { completed_at_device: new Date().toISOString() } }, { queued: 'routeStops.detail.doneQueued', sent: 'routeStops.detail.doneSent' });
    const canRemove = own && stop.status === 'pending';
    const signalNote = !isOnline ? (
        <Secondary textAlign="center" fontSize={13} lineHeight={17} testID="stop-sends-with-signal">
            {t('waypointScreen.offline.sendsWithSignal')}
        </Secondary>
    ) : null;

    let actions: React.ReactNode = null;
    if (geofence) actions = geofence;
    else if (removeConfirm) actions = removeConfirm;
    else if (pickupSkip) actions = pickupSkip;
    else if (done) actions = null;
    else if (held) {
        // The order has not been dispatched: no arrival, step, completion or skip, as on the order screen.
        actions = (
            <YStack gap={8} testID="stop-actions-held">
                <WaitingNotice title={t('dispatchHold.title')} body={t('dispatchHold.body')} testID="stop-waiting-for-dispatch" />
                {navigateTo ? big(t('waypointScreen.action.navigate'), navigateTo, 'stop-navigate', { variant: 'secondary', icon: false }) : null}
            </YStack>
        );
    } else if (kind) {
        // Your own waypoint: Log a fill-up or Start break, then Mark done and Remove (s209 G).
        const main =
            kind === 'fuel'
                ? big(t('routeStops.fuel.logFillUp'), openFuelScan, 'own-stop-log-fuel')
                : kind === 'break' && breakHere.available
                  ? big(breakHere.running ? t('routeStops.break.onBreak') : t('routeStops.break.start'), () => void breakHere.start(stop.planned_duration_s), 'own-stop-start-break', { loading: breakHere.busy })
                  : null;
        actions = (
            <YStack gap={8} testID="own-stop-actions">
                {main}
                <XStack gap={8}>
                    {big(t('routeStops.markDone'), markDone, 'own-stop-done', { variant: main ? 'secondary' : 'primary', flex: true, loading: isSaving })}
                    {canRemove ? big(t('routeStops.remove.action'), () => setRemoving(true), 'own-stop-remove', { variant: 'destructive', flex: true }) : null}
                </XStack>
                {canRemove ? signalNote : null}
            </YStack>
        );
    } else if (arrived) {
        // The order's next step, Can't deliver (a pickup: Skip) under it (s209 C, H).
        const openIndex = group.findIndex((s) => s.id === focus?.id);
        let main: React.ReactNode;
        if (several && focusOrderId) {
            main = big(t('waypointScreen.action.start', { index: openIndex + 1, total: group.length }), onOpenOrder ? () => onOpenOrder(focusOrderId) : undefined, 'stop-start-order');
        } else if (next && focusOrderId && !workOrder) {
            const method = next.require_pod ? proofMethodOf(next.pod_method) : undefined;
            const label =
                method === 'scan'
                    ? t('waypointScreen.action.scan', { count: items.length || 1 })
                    : method === 'photo'
                      ? t('waypointScreen.action.photo')
                      : method === 'signature'
                        ? t('waypointScreen.action.signature')
                        : t('waypointScreen.action.next', { step: stepLabel(next) });
            main = big(label, onOpenOrder ? () => onOpenOrder(focusOrderId) : undefined, 'stop-next-step');
        } else if (workOrder && openWorkOrder) {
            main = big(workOrderCode ? t('waypointScreen.workOrder.raised') : t('waypointScreen.workOrder.stepPlain'), openWorkOrder, 'stop-next-work-order');
        } else {
            main = big(t('waypointScreen.action.complete'), onComplete && focus ? () => onComplete(manifestId, focus.id) : undefined, 'stop-complete');
        }
        actions = (
            <YStack gap={8} testID="stop-actions">
                {main}
                <XStack>{quiet}</XStack>
            </YStack>
        );
    } else {
        // Pending: Navigate with I'm here beside it; who decided the order changes the second button (s209 A, E, F, J).
        const here = big(t('waypointScreen.action.here'), arrive, 'stop-arrive', { variant: navigateTo ? 'secondary' : 'primary', width: navigateTo ? 132 : undefined, flex: !navigateTo, loading: isSaving });
        const navigate = navigateTo ? big(t('waypointScreen.action.navigate'), navigateTo, 'stop-navigate', { icon: true, flex: true }) : null;
        const firstRow =
            lockedBy === 'driver' && reorderable ? (
                <>
                    {navigate}
                    {big(t('waypointScreen.action.unpin'), () => void pin(false), 'stop-unpin', { variant: 'secondary', width: navigate ? 120 : undefined, flex: !navigate, loading: isPinning })}
                </>
            ) : waiting ? (
                <>
                    {proposal?.id ? big(t('waypointScreen.action.withdraw'), () => void withdraw(), 'stop-withdraw', { variant: 'secondary', flex: true, loading: withdrawing }) : null}
                    {navigate}
                </>
            ) : (
                <>
                    {navigate}
                    {here}
                </>
            );
        // Unpin and Withdraw take I'm here's place in the first row; it moves to the row under it.
        const hereBelow = (lockedBy === 'driver' && reorderable) || waiting;
        actions = (
            <YStack gap={8} testID="stop-actions">
                <XStack gap={8}>{firstRow}</XStack>
                <XStack>
                    {hereBelow ? <GhostButton label={t('waypointScreen.action.here')} onPress={arrive} busy={isSaving} testID="stop-arrive" /> : null}
                    {pinnable ? <GhostButton label={t('waypointScreen.action.doNext')} icon="pin" onPress={() => void pin(true)} busy={isPinning} testID="stop-do-next" /> : null}
                    {quiet}
                </XStack>
                {pinnable || cantDeliver ? signalNote : null}
            </YStack>
        );
    }

    /* -- The items here ------------------------------------------------------------------- */

    const itemGroups = kind ? [] : group.filter((s) => s.order?.id);

    return (
        <YStack flex={1} backgroundColor="$mapBackground" onLayout={(event) => setLayoutHeight(Math.round(event.nativeEvent.layout.height))} testID="stop-detail">
            {/* Every order here is read, so its items and steps are current. */}
            {group.map((s) => (s.order?.id ? <OrderLoader key={s.id} orderId={s.order.id} /> : null))}

            <YStack position="absolute" top={0} left={0} right={0} bottom={0} testID="stop-map">
                <OrderMap
                    stops={mapStops}
                    route={mapRoute}
                    routeColor={focusOrderId ? colorForId(focusOrderId) : undefined}
                    activeStopId={done ? undefined : stop.id}
                    position={position}
                    dark={scheme !== 'light' && scheme !== 'sunlight'}
                    fill
                    padding={{ top: buttonsTop, bottom: restHeight }}
                    overview={done}
                    testID="stop-order-map"
                />
            </YStack>

            <XStack position="absolute" top={buttonsTop} left={GUTTER} right={GUTTER} alignItems="center" gap={8} pointerEvents="box-none" testID="stop-map-buttons">
                {onBack ? <MapButton icon="back" label={t('waypointScreen.back')} onPress={onBack} testID="stop-back" /> : null}
                <YStack flex={1} pointerEvents="none" />
                {place ? <MapButton icon="share" label={t('waypointScreen.share')} onPress={() => void Share.share({ message: [title, address, formatLatLng(point)].filter(Boolean).join('\n') })} testID="stop-share" /> : null}
                {onOpenFullMap ? <MapButton icon="expand" label={t('waypointScreen.fullMap')} onPress={onOpenFullMap} testID="stop-full-map" /> : null}
            </XStack>

            <BottomSheet
                ref={sheetRef}
                index={0}
                snapPoints={snapPoints}
                enableDynamicSizing={false}
                enablePanDownToClose={false}
                enableOverDrag={false}
                animateOnMount={false}
                backgroundStyle={{ backgroundColor: theme.background?.val as string, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: 1, borderColor: theme.border?.val as string }}
                handleIndicatorStyle={{ backgroundColor: theme.border?.val as string, width: 40, height: 5 }}
                handleStyle={{ paddingTop: 8, paddingBottom: 4 }}
            >
                <BottomSheetScrollView
                    style={{ flex: 1 }}
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                    alwaysBounceVertical={false}
                    overScrollMode="never"
                    keyboardShouldPersistTaps="handled"
                    contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 6, paddingBottom: (actions ? footerHeight : Math.max(insets.bottom, space[3])) + space[4], gap: SHEET_GAP }}
                    testID="stop-sheet"
                >
                    {/* The state in the line above the place name, and the status. */}
                    <YStack gap={3} testID="stop-header">
                        <XStack alignItems="center" gap={8}>
                            <Body flex={1} fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone={eyebrowTone as never} numberOfLines={1} testID="stop-eyebrow">
                                {eyebrow.toUpperCase()}
                            </Body>
                            <StatusPill status={status} size="sm" t={(k, fb) => t(k, { defaultValue: fb })} testID="stop-status" />
                        </XStack>
                        <Heading fontSize={24} lineHeight={29} fontWeight="800" letterSpacing={-0.2} accessibilityRole="header" testID="stop-title">
                            {title}
                        </Heading>
                        {address ? (
                            <Secondary fontSize={14} lineHeight={19} testID="stop-address">
                                {address}
                            </Secondary>
                        ) : null}
                    </YStack>

                    {notice ? <Banner tone={notice.tone} message={notice.text} testID={`stop-notice-${notice.tone}`} /> : null}

                    {stateCard}

                    {pending && !kind ? <MetricGrid cells={metricCells} testID="stop-metrics" /> : null}
                    <FactRows rows={ownRows} testID="stop-own-facts" />
                    <FactRows rows={stepRows} testID="stop-steps-card" />
                    <FactRows rows={doneRows} testID="stop-done" />

                    {/* The order (or orders) here, who to ask for, and the note. A waypoint of your own has none. */}
                    {!kind && (focusOrderId || contact || noteText || gateCode) ? (
                        <OrderCard testID="stop-order">
                            {several
                                ? group.map((s, i) => <GroupOrderRow key={s.id} stop={s} first={i === 0} t={t} onOpenOrder={onOpenOrder} />)
                                : focusOrderId && trackingNumber
                                  ? (
                                        <OrderRow
                                            first
                                            color={orderColor}
                                            trackingNumber={trackingNumber}
                                            line={order ? orderLine : undefined}
                                            onPress={onOpenOrder ? () => onOpenOrder(focusOrderId) : undefined}
                                            label={t('waypointScreen.order.spoken', { number: trackingNumber, line: orderLine })}
                                            testID="stop-open-order"
                                        />
                                    )
                                  : null}
                            {contact ? (
                                <ContactRow
                                    first={!focusOrderId}
                                    name={contactName}
                                    phone={contact.phone && contact.phone !== contactName ? contact.phone : undefined}
                                    messageLabel={t('waypointScreen.contact.message', { name: contactName })}
                                    callLabel={t('waypointScreen.contact.call', { name: contactName })}
                                    onMessage={message}
                                    onCall={call}
                                    testID="stop-contact"
                                />
                            ) : null}
                            {noteText || gateCode ? <NoteRow first={!focusOrderId && !contact} text={noteText || undefined} code={gateCode} codeLabel={t('waypointScreen.note.gateCode')} testID="stop-note" /> : null}
                        </OrderCard>
                    ) : null}

                    {(cashHere && cashHere.toCollect && !cashTaken && !done) || serviceS > 0 ? (
                        <XStack gap={8} flexWrap="wrap" testID="stop-chips">
                            {cashHere && cashHere.toCollect && !cashTaken && !done ? <Chip icon="cash" tone="warning" label={t('waypointScreen.chip.collect', { amount: formatMoney(cashHere.amount, cashHere.currency ?? undefined) })} testID="stop-chip-cash" /> : null}
                            {serviceS > 0 && !done ? <Chip label={t('waypointScreen.chip.serviceTime', { minutes: Math.max(1, Math.round(serviceS / 60)) })} testID="stop-chip-service" /> : null}
                        </XStack>
                    ) : null}

                    <FactRows rows={workOrderRows} testID="stop-work-order-card" />

                    {/* What is collected or delivered here, by order (the addition to s205). */}
                    {itemGroups.map((s) => (
                        <WaypointItems key={s.id} stop={s} grouped={several} t={t} onOpen={(orderId, entities, i) => setPager({ orderId, entities, index: i })} />
                    ))}
                </BottomSheetScrollView>
            </BottomSheet>

            {actions ? (
                <YStack
                    position="absolute"
                    left={0}
                    right={0}
                    bottom={0}
                    paddingHorizontal={GUTTER}
                    paddingTop={12}
                    paddingBottom={Math.max(insets.bottom, 12)}
                    borderTopWidth={1}
                    borderColor="$border"
                    backgroundColor="$background"
                    onLayout={(event) => setFooterHeight(Math.round(event.nativeEvent.layout.height))}
                    testID="stop-footer"
                >
                    {actions}
                </YStack>
            ) : null}

            {pager ? <PagerFor pager={pager} onClose={() => setPager(null)} openUrl={openUrl} /> : null}
        </YStack>
    );
}

export default StopDetailScreen;

/* -- Per order ------------------------------------------------------------------------------- */

type T = (key: string, options?: Record<string, unknown>) => string;

/** Reads an order at the waypoint, so the rows below have it. Draws nothing. */
function OrderLoader({ orderId }: { orderId: string }) {
    useOrderRecord(orderId);
    return null;
}

/** s209 H: one row per order at the waypoint, with what it is here and how many items. */
function GroupOrderRow({ stop, first, t, onOpenOrder }: { stop: ManifestStopRecord; first?: boolean; t: T; onOpenOrder?: (orderId: string) => void }) {
    const order = useOrder(stop.order?.id ?? undefined);
    const orderId = stop.order?.id;
    if (!orderId) return null;
    const role = roleOf(stop);
    const count = itemsAtStop(order, stop).length;
    const items = t('waypointScreen.order.items', { count });
    const aside = role ? t('waypointScreen.order.aside', { role: t(`waypointScreen.role.${role}`), items }) : items;
    const number = order ? displayIdOf(order) : (stop.order?.tracking_number ?? orderId);
    return (
        <OrderRow
            first={first}
            color={colorForId(orderId)}
            trackingNumber={String(number)}
            aside={aside}
            onPress={onOpenOrder ? () => onOpenOrder(orderId) : undefined}
            label={t('waypointScreen.order.spoken', { number, line: aside })}
            testID={`stop-order-${orderId}`}
        />
    );
}

/**
 * The items one order has at this waypoint, in the order screen's item rows: the count, the
 * name, the item's code in full, its weight, its photo, and whether it was scanned. A tap opens
 * the item pager (the item's own screen) at that item.
 */
function WaypointItems({ stop, grouped, t, onOpen }: { stop: ManifestStopRecord; grouped: boolean; t: T; onOpen: (orderId: string, entities: Record<string, unknown>[], index: number) => void }) {
    const orderId = stop.order?.id ?? undefined;
    const order = useOrder(orderId);
    const scans = useItemScans(orderId);
    if (!orderId) return null;
    if (!order) return <Skeleton height={64} testID={`stop-items-loading-${orderId}`} />;
    const items = itemsAtStop(order, stop);
    const direction = itemDirectionOf(roleOf(stop));
    const all = (payloadOf(order).entities ?? []) as unknown[];
    const label = [t(`waypointScreen.items.${direction}`, { count: items.length }), grouped ? displayIdOf(order) : undefined].filter(Boolean).join(' · ');
    return (
        <Section
            label={label}
            aside={
                items.length ? (
                    <Secondary fontSize={13} lineHeight={16} fontWeight="700" numberOfLines={1}>
                        {t('waypointScreen.items.hint')}
                    </Secondary>
                ) : undefined
            }
            testID={`stop-items-${orderId}`}
        >
            {items.length ? (
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                    {items.map((entity, i) => {
                        const rowId = entityIdOf(entity);
                        return (
                            <View key={rowId ?? i}>
                                {i > 0 ? <YStack height={1} backgroundColor="$border" /> : null}
                                <ItemRow entity={entity} entities={all} scan={scans.scanOf(entityScanIdOf(entity))} t={t} showPhoto onPress={rowId ? () => onOpen(orderId, items, i) : undefined} testID={`stop-item-${rowId ?? i}`} />
                            </View>
                        );
                    })}
                </YStack>
            ) : (
                <Secondary fontSize={13} lineHeight={18} testID={`stop-items-none-${orderId}`}>
                    {t('waypointScreen.items.none')}
                </Secondary>
            )}
        </Section>
    );
}

/** The item pager over the waypoint, at one order's items here. */
function PagerFor({ pager, onClose, openUrl }: { pager: PagerState; onClose: () => void; openUrl: (url: string) => Promise<unknown> }) {
    const order = useOrder(pager.orderId);
    const stops = useMemo(() => orderStops(payloadOf(order)), [order]);
    return <ItemPagerModal visible onClose={onClose} orderId={pager.orderId} entities={pager.entities} stops={stops} initialIndex={pager.index} openUrl={openUrl} />;
}
