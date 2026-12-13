/**
 * Jobs → Route — the simple Jobs design (JobsSimpleRoute.dc.html).
 *
 * Every waypoint of the day in driving order, whichever order it belongs to,
 * as waypoint cards (card option A): what the place is, its name, when, and a
 * row naming its order that opens that order. The sequence is the manifest's
 * when dispatch built one. When there is none the list is the active orders'
 * own waypoints one order after another, and a line under it says so.
 *
 * What the API does not carry is absent rather than made up:
 *
 *   - legs (distance and minutes from the previous waypoint) and times when
 *     there is no manifest: those are the manifest's numbers, and nothing here
 *     asks a routing service for its own;
 *   - one row for several orders at the same place: the manifest has one stop
 *     per order and place, so each is its own row.
 *
 * Stops of the driver's own (route optimisation phase 3): "Add a stop" beside
 * "Optimise route" opens the add modal (AddWaypointModal); a fuel, break, depot or other stop shows its
 * kind's marker (StopKinds) and, for fuel and a break, a row that opens the fill-up or
 * the break; one the driver added can be swiped away ("Remove", with a confirm), and one
 * saved on the phone shows as "Saved on phone" until it is sent.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body, Secondary } from '../../ui/Text';
import { Banner, EmptyState, Skeleton } from '../../ui/Banner';
import { FailureState } from '../../ui/FailureState';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock, formatDuration, formatMeters } from '../../format';
import {
    useAutoArrive,
    useQueuedResequenceConflict,
    useResequence,
    useStopUpdate,
    stopAwaitsDispatch,
    useNotDispatchedRefusals,
    type ManifestRecord,
    type ManifestStopRecord,
} from '../../data';
import type { ApiError } from '../../api/NavigatorAdapter';
import { toGeoPoint, useDeviceLocation } from '../../shell';
import { StopBadge } from '../../ui/RouteMap';
import { ROUTE_COLOR_PALETTE, colorForId, describeWaypoint } from '../../ui/routeColors';
import { DottedRail } from '../home/parts';
import { haptic } from '../../ui/haptics';
import { CARD_RADIUS, Glyph, GUTTER, ListHeading, Rise, SmallMark } from './parts';
import type { JobWaypoint, RouteCounts } from './model';
import { pendingIds, usePinStop } from '../../data/useRouteReorder';
import { RouteReorderList, RowHandle, type ReorderRowExtras } from './RouteReorder';
import { SheetModal } from '../../ui/SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isOwnStop, useQueuedStops, useRemoveStop, type QueuedStop } from '../../data/useRouteStops';
import { AddWaypointModal, type AddWaypointResult } from './AddWaypointModal';
import { WaypointToast } from './addWaypointParts';
import { isDriversOrderWaypoint, useWithdrawRequest } from '../../data/useAddWaypoint';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { KindBadge, KindIcon, RemoveStopConfirm, openFuelScan, useStartBreakHere } from './StopKinds';
import { PendingProposalBanners, RouteChangeBanner, pendingProposalsOf } from './RouteNotices';
import { useRouteNotice, useRouteRevisionSignal } from '../../realtime/routeChanges';
import { PullRefresh } from '../../ui/PullRefresh';
import { useShade } from '../../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

/** "Dropoff", "Waypoint 1 of 2" — what this place is to its order, when known. */
export function roleLabel(waypoint: Pick<JobWaypoint, 'role' | 'waypointNumber' | 'waypointTotal' | 'isReturn'> & Partial<Pick<JobWaypoint, 'kind'>>, t: T, numbered = false): string | undefined {
    // A stop of no order says what it is: fuel, a break, the depot.
    if (waypoint.kind) return t(`routePlan.kind.${waypoint.kind}`);
    if (waypoint.isReturn) return t('jobs.kind.return');
    if (waypoint.role === 'pickup') return t('jobs.kind.pickup');
    if (waypoint.role === 'dropoff') return t('jobs.kind.dropoff');
    if (waypoint.role === 'waypoint') {
        return numbered && waypoint.waypointNumber && waypoint.waypointTotal && waypoint.waypointTotal > 1
            ? t('jobs.role.waypointOf', { number: waypoint.waypointNumber, total: waypoint.waypointTotal })
            : t('jobs.kind.waypoint');
    }
    return undefined;
}

/**
 * The line over a waypoint's name. The one being headed to leads with that
 * ("Heading here · Pickup"); the others lead with what they are ("Dropoff ·
 * Done", "Waypoint 1 of 2 · by 15:00", "Dropoff · Last one").
 */
export function waypointTag(waypoint: JobWaypoint, t: T, last = false): string {
    // A waypoint whose role the server did not say is still a waypoint.
    const role = roleLabel(waypoint, t, true) ?? t('jobs.kind.waypoint');
    if (waypoint.state === 'current') return `${t(waypoint.arrived ? 'jobs.state.here' : 'jobs.state.heading')} · ${role}`;
    if (waypoint.state === 'done') return `${role} · ${t('jobs.state.done')}`;
    if (waypoint.state === 'skipped') return `${role} · ${t('jobs.state.skipped')}`;
    return [role, waypoint.windowEnd ? t('jobs.byTime', { time: formatClock(waypoint.windowEnd) }) : undefined, last ? t('jobs.route.lastOne') : undefined].filter(Boolean).join(' · ');
}

/** Distance and minutes from the previous waypoint, as the plan has them. */
function legOf(waypoint: JobWaypoint, units: 'metric' | 'imperial', withDuration: boolean): string {
    return [waypoint.distanceFromPrevM != null ? formatMeters(waypoint.distanceFromPrevM, units) : null, withDuration && waypoint.durationFromPrevS ? formatDuration(waypoint.durationFromPrevS) : null].filter(Boolean).join(' · ');
}

/** The waypoint card, option A (CardOptions.dc.html): the place, when, and a row for its order. */
function WaypointCard({
    waypoint,
    last,
    units,
    onOpen,
    onOpenOrder,
    extras,
    t,
}: {
    waypoint: JobWaypoint;
    last: boolean;
    units: 'metric' | 'imperial';
    onOpen?: () => void;
    onOpenOrder?: () => void;
    /** While the route can be reordered: the grab handle or lock, and the lifted look. */
    extras?: ReorderRowExtras;
    t: T;
}) {
    const shade = useShade();
    const theme = useTheme();
    const done = waypoint.state === 'done' || waypoint.state === 'skipped';
    const current = waypoint.state === 'current';
    const time = done ? waypoint.arrivedAt : waypoint.eta;
    const leg = done ? '' : legOf(waypoint, units, current);
    const tag = waypoint.queuedId
        ? [roleLabel(waypoint, t), t('routeStops.savedOnPhoneShort')].join(' · ')
        : [waypointTag(waypoint, t, last), extras?.lockNote].filter(Boolean).join(' · ');
    const lifted = Boolean(extras?.lifted);
    // A stop of no order with no name of its own is called what it is ("Fuel").
    const title = waypoint.name ?? waypoint.address ?? (waypoint.kind ? t(`routePlan.kind.${waypoint.kind}`) : t('jobs.unnamed', { sequence: waypoint.sequence }));
    const orderColor = waypoint.orderId ? colorForId(waypoint.orderId) : undefined;

    return (
        <XStack gap={12} testID={`jobs-waypoint-${waypoint.key}`}>
            <YStack width={32} alignItems="center">
                {/* The same marker as on the map and in the console: P, D, R or the waypoint's number, in its order's colour. Its frame is wider than the rail, so it is centred over it. */}
                <YStack width={32} height={32} alignItems="center" justifyContent="center">
                    {waypoint.kind ? (
                        <KindBadge kind={waypoint.kind} state={waypoint.state === 'later' ? 'pending' : waypoint.state} saved={Boolean(waypoint.queuedId)} />
                    ) : (
                        <StopBadge kind={waypoint.isReturn ? 'return' : waypoint.role} number={waypoint.waypointNumber ?? waypoint.sequence} color={orderColor} state={waypoint.state === 'later' ? 'pending' : waypoint.state} />
                    )}
                </YStack>
                {last ? null : waypoint.state === 'done' ? <YStack flexGrow={1} width={3} marginVertical={4} borderRadius={1.5} backgroundColor="$success" /> : <DottedRail />}
            </YStack>
            <YStack
                flex={1}
                minWidth={0}
                marginBottom={10}
                padding={12}
                gap={10}
                borderRadius={CARD_RADIUS}
                backgroundColor={current ? '$primaryFill' : '$surface'}
                borderWidth={current ? 1.5 : 1}
                borderColor={current || lifted ? '$primary' : '$border'}
                opacity={done ? 0.7 : 1}
                // Held to be moved: lifted off the list.
                {...(lifted ? { shadowColor: '$shadowColor', shadowOpacity: shade(0.22), shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevationAndroid: 8 } : null)}
            >
                <XStack
                    alignItems="flex-start"
                    gap={10}
                    onPress={onOpen}
                    pressStyle={onOpen ? { opacity: 0.7 } : undefined}
                    accessibilityRole={onOpen ? 'button' : undefined}
                    accessibilityLabel={`${waypoint.sequence}. ${tag}. ${title}`}
                    accessibilityActions={extras?.accessibilityActions}
                    onAccessibilityAction={extras?.onAccessibilityAction}
                    testID={`route-stop-${waypoint.stopId ?? waypoint.key}`}
                >
                    <YStack flex={1} minWidth={0} gap={2}>
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} textTransform="uppercase" tabular tone={waypoint.state === 'done' ? 'success' : current ? 'brand' : 'secondary'} numberOfLines={1}>
                            {tag}
                        </Body>
                        <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                            {title}
                        </Body>
                    </YStack>
                    {time || leg ? (
                        <YStack flexShrink={0} alignItems="flex-end" testID={`jobs-waypoint-time-${waypoint.key}`}>
                            {time ? (
                                <Body fontSize={17} lineHeight={22} fontWeight="800" tabular numberOfLines={1}>
                                    {formatClock(time)}
                                </Body>
                            ) : null}
                            {leg ? (
                                <Secondary fontSize={12} lineHeight={16} tabular numberOfLines={1}>
                                    {leg}
                                </Secondary>
                            ) : null}
                        </YStack>
                    ) : null}
                    {extras?.busy ? <Spinner size="small" color={theme.textSecondary?.val as string} testID={`route-stop-busy-${waypoint.key}`} /> : extras?.handle ? <RowHandle handle={extras.handle} /> : null}
                </XStack>

                {waypoint.orderId && waypoint.trackingNumber ? (
                    <XStack
                        minHeight={36}
                        paddingHorizontal={10}
                        paddingVertical={4}
                        gap={8}
                        alignItems="center"
                        borderRadius={10}
                        backgroundColor="$surfaceRaised"
                        onPress={onOpenOrder}
                        // 36 high as drawn; the touch reaches into the card's own padding.
                        hitSlop={{ top: 5, bottom: 6 }}
                        pressStyle={onOpenOrder ? { opacity: 0.7 } : undefined}
                        accessibilityRole="button"
                        accessibilityLabel={t('jobs.openOrder', { order: waypoint.trackingNumber })}
                        testID={`jobs-waypoint-order-${waypoint.key}`}
                    >
                        {/* The order's colour: the same on its markers and on its line on the map. */}
                        <YStack width={10} height={10} borderRadius={3} backgroundColor={(orderColor ?? theme.textMuted?.val) as never} />
                        {/* In full, never cut short: it is read against a label. */}
                        <Body flex={1} fontFamily="$mono" fontSize={13} lineHeight={18} fontWeight="600">
                            {waypoint.trackingNumber}
                        </Body>
                        <Glyph name="chevron" size={14} color={theme.textSecondary?.val as string} strokeWidth={2.6} />
                    </XStack>
                ) : null}

                {(waypoint.kind === 'fuel' || waypoint.kind === 'break') && !done && !waypoint.queuedId ? <StopKindAction kind={waypoint.kind} plannedS={waypoint.plannedDurationS} t={t} /> : null}

                {current && onOpen ? (
                    <XStack
                        height={52}
                        borderRadius={16}
                        alignItems="center"
                        justifyContent="center"
                        gap={10}
                        paddingHorizontal={12}
                        backgroundColor="$primary"
                        onPress={onOpen}
                        pressStyle={{ opacity: 0.8 }}
                        accessibilityRole="button"
                        testID="route-continue"
                    >
                        <Glyph name="navigate" size={17} color={theme.onPrimary?.val as string} />
                        <Body flexShrink={1} fontSize={17} lineHeight={22} fontWeight="800" tabular tone="onPrimary" numberOfLines={1}>
                            {[t('jobs.current.continue'), leg].filter(Boolean).join(' · ')}
                        </Body>
                    </XStack>
                ) : null}
            </YStack>
        </XStack>
    );
}

/**
 * On a fuel or break stop's card: "Log a fill-up" (the receipt camera) or "Start break"
 * (the On break screen), in the order row's look: 36 high, raised, a chevron.
 */
function StopKindAction({ kind, plannedS, t }: { kind: 'fuel' | 'break'; plannedS?: number; t: T }) {
    const theme = useTheme();
    const breakHere = useStartBreakHere();
    if (kind === 'break' && !breakHere.available) return null;
    const label = kind === 'fuel' ? t('routeStops.fuel.logFillUp') : breakHere.running ? t('routeStops.break.onBreak') : t('routeStops.break.start');
    return (
        <XStack
            minHeight={36}
            paddingHorizontal={10}
            paddingVertical={4}
            gap={8}
            alignItems="center"
            borderRadius={10}
            backgroundColor="$surfaceRaised"
            onPress={kind === 'fuel' ? openFuelScan : breakHere.busy ? undefined : () => void breakHere.start(plannedS)}
            hitSlop={{ top: 5, bottom: 6 }}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy: kind === 'break' && breakHere.busy }}
            testID={`route-stop-action-${kind}`}
        >
            <KindIcon name={kind} size={16} color={theme.textSecondary?.val as string} />
            <Body flex={1} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                {label}
            </Body>
            {kind === 'break' && breakHere.busy ? <Spinner size="small" color={theme.textSecondary?.val as string} /> : <Glyph name="chevron" size={14} color={theme.textSecondary?.val as string} strokeWidth={2.6} />}
        </XStack>
    );
}

/** A stop saved on the phone, drawn where the phone guessed it fits (else last), until it is sent. */
function withQueued(waypoints: JobWaypoint[], queued: QueuedStop[], manifestId?: string): JobWaypoint[] {
    if (!queued.length) return waypoints;
    const out = [...waypoints];
    for (const q of queued) {
        const row: JobWaypoint = {
            key: `queued:${q.queueId}`,
            sequence: out.length + 1,
            state: 'later',
            kind: q.kind,
            name: q.label ?? q.name,
            address: q.address,
            point: q.point,
            manifestId,
            queuedId: q.queueId,
        };
        const at = q.afterStopId ? out.findIndex((w) => w.stopId === q.afterStopId) : -1;
        if (at >= 0) out.splice(at + 1, 0, row);
        else out.push(row);
    }
    return out;
}

/** What the markers mean, under the list. */
function MarkerKey({ t }: { t: T }) {
    const keys = [
        { ...describeWaypoint('pickup', undefined), word: t('jobs.kind.pickup') },
        { ...describeWaypoint('dropoff', undefined), word: t('jobs.kind.dropoff') },
        { ...describeWaypoint('waypoint', 1, ROUTE_COLOR_PALETTE[1]), word: t('jobs.kind.waypoint') },
    ];
    return (
        <XStack alignItems="center" justifyContent="space-between" gap={10} paddingTop={6} accessibilityLabel={t('jobs.route.keyLabel')} testID="jobs-route-key">
            {keys.map((key) => (
                <XStack key={key.word} alignItems="center" gap={7}>
                    <SmallMark label={key.label} color={key.color} size={22} />
                    <Body fontSize={15} lineHeight={20} fontWeight="700" tone="secondary" numberOfLines={1}>
                        {key.word}
                    </Body>
                </XStack>
            ))}
        </XStack>
    );
}

export interface JobsRouteProps {
    manifest?: ManifestRecord;
    /** The manifest's own stops, for the arrival geofence. Empty without a manifest. */
    stops: ManifestStopRecord[];
    waypoints: JobWaypoint[];
    counts: RouteCounts;
    units: 'metric' | 'imperial';
    isOnline: boolean;
    isLoading: boolean;
    error?: ApiError | null;
    isRefreshing: boolean;
    onRefresh: () => void;
    onRetry: () => void;
    onOpenWaypoint?: (waypoint: JobWaypoint) => void;
    onOpenOrder?: (orderId: string) => void;
    /** Opens the optimise preview. Given only when the organisation lets drivers optimise today's route. */
    onOptimise?: () => void;
    /** Holding Optimise: choose what to optimise first (round 3, s251). */
    onOptimiseChoose?: () => void;
    /**
     * Whether the driver may drag waypoints into a new order and pin one ("Do this one next"):
     * today's route, and the organisation allows it (allowDriverReorder).
     */
    canReorder?: boolean;
    /** Whether the driver may add stops of their own (allowDriverAddStops) to this route: today's. */
    canAddStops?: boolean;
    /** "A new order" in the add modal: leaves for the new-order flow. Given when drivers may create orders. */
    onNewOrder?: () => void;
    /** Room for the floating tab bar. */
    bottomSpace: number;
}

export function JobsRoute({
    manifest,
    stops,
    waypoints,
    counts,
    units,
    isOnline,
    isLoading,
    error,
    isRefreshing,
    onRefresh,
    onRetry,
    onOpenWaypoint,
    onOpenOrder,
    onOptimise,
    onOptimiseChoose,
    canReorder,
    canAddStops,
    onNewOrder,
    bottomSpace,
}: JobsRouteProps) {
    const { t } = useTranslation();
    const theme = useTheme();
    const position = useDeviceLocation();

    /*
     * Inside the arrival radius the waypoint is marked arrived by itself after
     * a ten-second undo, exactly as the old Route tab did. The arrival is
     * recorded with `arrival_check: 'auto'` so dispatch can tell it from a tap.
     */
    const currentStop = stops.find((s) => s.id === waypoints[counts.currentIndex]?.stopId);
    const { update: updateStop } = useStopUpdate(manifest?.id);
    // A waypoint change saved without signal and refused because its order was not dispatched: the route is read again.
    useNotDispatchedRefusals(manifest?.id);
    const [autoArrivedId, setAutoArrivedId] = useState<string | undefined>();
    const autoArrive = useAutoArrive(
        // Not a waypoint whose order still waits for dispatch: nothing is done there yet.
        currentStop?.status === 'pending' && !stopAwaitsDispatch(currentStop) ? currentStop : undefined,
        position,
        async (stop) => {
            const outcome = await updateStop(stop, { status: 'arrived', meta: { arrival_check: 'auto', arrival_position: toGeoPoint(position) } });
            if (outcome === 'sent' || outcome === 'queued') setAutoArrivedId(stop.id);
        },
        { enabled: Boolean(manifest) && manifest?.status !== 'cancelled' }
    );
    const [, tick] = useState(0);
    useEffect(() => {
        if (autoArrive.state.kind !== 'pending') return;
        const id = setInterval(() => tick((n) => n + 1), 1000);
        return () => clearInterval(id);
    }, [autoArrive.state.kind]);

    const current = counts.currentIndex >= 0 ? waypoints[counts.currentIndex] : undefined;

    // The plan's own length. Without a manifest there is no figure, and none is worked out here.
    const totalM = typeof manifest?.total_distance_m === 'number' && manifest.total_distance_m > 0 ? manifest.total_distance_m : undefined;

    // A new order saved on the phone that the server refused because the route had moved on.
    const resequenceConflict = useQueuedResequenceConflict(manifest?.id);
    /*
     * Reordering by hand, and "Do this one next". Only on a route the server keeps a
     * revision for (FleetOps 0.7.4+), with two or more waypoints still to do.
     */
    const revision = typeof manifest?.revision === 'number' ? manifest.revision : undefined;
    const reorderable = Boolean(canReorder && manifest && revision !== undefined && manifest.status !== 'cancelled' && manifest.status !== 'completed' && counts.left >= 2);
    const { resequence, conflict: liveConflict, clearConflict } = useResequence(manifest?.id);
    const { setPinned } = usePinStop(manifest?.id);
    const [pinConflict, setPinConflict] = useState(false);
    const [dragging, setDragging] = useState(false);
    // Moves when someone other than the driver changed the route; a drag in progress is let go.
    const dispatchRevision = useRouteRevisionSignal();
    const routeNotice = useRouteNotice(manifest?.id);
    useEffect(() => {
        setDragging(false);
    }, [dispatchRevision]);
    const [toast, setToast] = useState<string | null>(null);
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(id);
    }, [toast]);
    const stopById = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);
    const nameOf = useCallback(
        (stopId: string) => {
            const w = waypoints.find((x) => x.stopId === stopId);
            return w?.name ?? w?.address ?? roleLabel(w ?? {}, t, true) ?? t('jobs.kind.waypoint');
        },
        [t, waypoints]
    );
    const refusedMessage = useCallback(
        (first: string, ahead: string) => {
            const a = stopById.get(first);
            const b = stopById.get(ahead);
            const role = (s?: ManifestStopRecord) => s?.role ?? s?.type;
            return role(a) === 'pickup' && (role(b) === 'dropoff' || role(b) === 'return') ? t('routeReorder.pickupFirst') : t('routeReorder.mustComeFirst', { name: nameOf(first) });
        },
        [nameOf, stopById, t]
    );
    const commitOrder = useCallback(
        async (keys: string[]) => {
            if (revision === undefined) return;
            const ordered = keys.map((k) => stopById.get(k)).filter(Boolean) as ManifestStopRecord[];
            const outcome = await resequence({ stopIds: pendingIds(ordered), revision, source: 'manual' });
            if (outcome === 'queued') setToast(t('routeReorder.savedOnPhone'));
            else if (outcome === 'pending') setToast(t('routeReorder.sentForApproval'));
            else if (outcome === 'failed') setToast(t('routeReorder.failed'));
        },
        [resequence, revision, stopById, t]
    );
    // The stop whose pin is being sent: a spinner on its row, and no second pin until it answers.
    const [pinningId, setPinningId] = useState<string | undefined>();
    const pinning = useRef(false);
    const pin = useCallback(
        async (stopId: string, pinned: boolean) => {
            const stop = stopById.get(stopId);
            if (!stop || pinning.current) return;
            pinning.current = true;
            setPinningId(stopId);
            let outcome: Awaited<ReturnType<typeof setPinned>>;
            try {
                outcome = await setPinned(stop, pinned, revision);
            } catch {
                outcome = { kind: 'failed' } as Awaited<ReturnType<typeof setPinned>>;
            } finally {
                pinning.current = false;
                setPinningId(undefined);
            }
            if (outcome.kind === 'queued') setToast(t('routeReorder.savedOnPhone'));
            else if (outcome.kind === 'pending') setToast(t('routeReorder.sentForApproval'));
            else if (outcome.kind === 'conflict') setPinConflict(true);
            else if (outcome.kind === 'refused') {
                haptic('rejected');
                setToast(
                    outcome.code === 'precedence'
                        ? outcome.mustComeFirst
                            ? refusedMessage(outcome.mustComeFirst, stopId)
                            : t('routeReorder.pickupFirst')
                        : outcome.code === 'locked_by_dispatch'
                          ? t('routeReorder.lockedByDispatch')
                          : outcome.code === 'reorder_not_allowed'
                            ? t('routeReorder.notAllowed')
                            : t('routeReorder.failed')
                );
            } else if (outcome.kind === 'failed') setToast(t('routeReorder.failed'));
            else if (pinned) setToast(t('routeReorder.pinnedNext', { name: nameOf(stopId) }));
        },
        [nameOf, refusedMessage, revision, setPinned, stopById, t]
    );
    const dispatchChanged = resequenceConflict.conflict || liveConflict || pinConflict;
    const dismissDispatchChanged = useCallback(() => {
        resequenceConflict.dismiss();
        clearConflict();
        setPinConflict(false);
    }, [clearConflict, resequenceConflict]);

    // Worth offering only with three or more waypoints still to do.
    const canOptimise = Boolean(manifest && onOptimise) && counts.left >= 3 && manifest?.status !== 'cancelled';

    // Stops of the driver's own: added from the sheet, saved on the phone without signal, taken off by swipe.
    const insets = useSafeAreaInsets();
    // The one add modal (AZ): your own waypoints (allowDriverAddStops) and waypoints on today's orders (allowDriverAddOrderWaypoints).
    const navigatorSettings = useNavigatorSettings();
    const addable = Boolean((canAddStops || navigatorSettings.allowDriverAddOrderWaypoints) && manifest && revision !== undefined && manifest.status !== 'cancelled');
    const [added, setAdded] = useState<AddWaypointResult | null>(null);
    useEffect(() => {
        if (!added) return undefined;
        const id = setTimeout(() => setAdded(null), 10_000);
        return () => clearTimeout(id);
    }, [added]);
    const { withdraw } = useWithdrawRequest();
    const [adding, setAdding] = useState(false);
    const queued = useQueuedStops(manifest?.id);
    const rows = useMemo(() => withQueued(waypoints, queued.stops, manifest?.id), [manifest?.id, queued.stops, waypoints]);
    const { remove, isRemoving } = useRemoveStop(manifest?.id);
    const [removing, setRemoving] = useState<JobWaypoint | null>(null);
    const [removeError, setRemoveError] = useState<string | null>(null);
    const removingRef = useRef(false);
    const canRemove = useCallback(
        (w: JobWaypoint) => Boolean(w.queuedId) || ((w.state === 'later' || w.state === 'current') && !w.arrived && Boolean(w.stopId) && (isOwnStop(stopById.get(w.stopId as string)) || isDriversOrderWaypoint(stopById.get(w.stopId as string)))),
        [stopById]
    );
    const confirmRemove = useCallback(async () => {
        const target = removing;
        if (!target) return;
        setRemoveError(null);
        if (target.queuedId) {
            queued.discard(target.queuedId);
            setRemoving(null);
            setToast(t('routeStops.remove.removed'));
            return;
        }
        const stop = target.stopId ? stopById.get(target.stopId) : undefined;
        if (!stop || removingRef.current) return;
        removingRef.current = true;
        const outcome = await remove(stop).finally(() => {
            removingRef.current = false;
        });
        if (outcome === 'removed' || outcome === 'queued') {
            setRemoving(null);
            setToast(outcome === 'queued' ? t('routeStops.savedOnPhone') : t('routeStops.remove.removed'));
        } else setRemoveError(outcome === 'refused' ? t('routeStops.remove.refused') : t('routeStops.remove.failed'));
    }, [queued, remove, removing, stopById, t]);

    const banners = [
        // Dispatch changed the route, or answered a change the driver proposed (route optimisation phase 4).
        routeNotice ? <RouteChangeBanner key="route-change" manifestId={manifest?.id} testID="route-change-notice" /> : null,
        pendingProposalsOf(manifest).length ? <PendingProposalBanners key="route-pending" manifest={manifest} testID="route-pending" /> : null,
        dispatchChanged ? (
            <Banner key="dispatch-changed" tone="warning" message={t('routeOptimise.dispatchChanged')} action={{ label: t('common.ok'), onPress: dismissDispatchChanged }} testID="route-dispatch-changed" />
        ) : null,
        manifest?.status === 'draft' ? <Banner key="draft" tone="neutral" message={t('jobs.route.draft')} testID="route-draft" /> : null,
        manifest?.status === 'cancelled' ? <Banner key="cancelled" tone="neutral" message={t('jobs.route.cancelled')} testID="route-cancelled" /> : null,
        autoArrive.state.kind === 'pending' && current ? (
            <Banner
                key="auto-arrive"
                tone="brand"
                message={t('jobs.route.autoArriveTitle', { sequence: current.sequence })}
                meta={t('jobs.route.autoArriveBody', { seconds: Math.max(0, Math.ceil((autoArrive.state.endsAt - Date.now()) / 1000)) })}
                action={{ label: t('jobs.route.undo'), onPress: autoArrive.undo }}
                testID="route-auto-arrive"
            />
        ) : autoArrivedId && autoArrivedId === current?.stopId ? (
            <Banner key="auto-arrived" tone="success" message={t('jobs.route.autoArrived')} testID="route-auto-arrived" />
        ) : null,
        counts.total > 0 && counts.left === 0 ? <Banner key="all-done" tone="success" message={t('jobs.route.allDone')} testID="route-all-done" /> : null,
    ].filter(Boolean);

    if (isLoading && !rows.length) {
        return (
            <YStack flex={1} paddingHorizontal={GUTTER} paddingTop={18} gap={12} testID="route-loading">
                <Skeleton height={26} borderRadius={8} />
                <Skeleton height={120} borderRadius={CARD_RADIUS} />
                <Skeleton height={120} borderRadius={CARD_RADIUS} />
            </YStack>
        );
    }

    const renderCard = (waypoint: JobWaypoint, index: number, extras?: ReorderRowExtras) => (
        <Rise key={waypoint.key} index={index}>
            <WaypointCard
                waypoint={waypoint}
                last={index === rows.length - 1}
                units={units}
                onOpen={onOpenWaypoint && !waypoint.queuedId ? () => onOpenWaypoint(waypoint) : undefined}
                onOpenOrder={onOpenOrder && waypoint.orderId ? () => onOpenOrder(waypoint.orderId as string) : undefined}
                extras={extras}
                t={t}
            />
        </Rise>
    );

    return (
        <YStack flex={1}>
        <ScrollView
            style={{ flex: 1 }}
            scrollEnabled={!dragging}
            contentContainerStyle={{ paddingHorizontal: GUTTER, paddingBottom: bottomSpace, flexGrow: 1 }}
            refreshControl={<PullRefresh refreshing={isRefreshing} onRefresh={onRefresh} tintColor={theme.primary?.val as string} />}
            showsVerticalScrollIndicator={false}
            testID="route-list-view"
        >
            {error && !rows.length ? (
                <YStack paddingTop={16}>
                    <FailureState error={error} isOnline={isOnline} onRetry={onRetry} t={t} testID="route-error" />
                </YStack>
            ) : !rows.length ? (
                <YStack paddingTop={16}>
                    <EmptyState title={t('jobs.route.emptyTitle')} body={t('jobs.route.emptyBody')} testID="route-empty-today" />
                </YStack>
            ) : (
                <YStack>
                    <YStack paddingTop={18} paddingBottom={12} gap={10} testID="jobs-route-summary">
                        <ListHeading title={t('jobs.route.title')} aside={[t('jobs.route.doneOf', { done: counts.done, total: counts.total }), totalM ? formatMeters(totalM, units) : null].filter(Boolean).join(' · ')} />
                        {canOptimise || addable ? (
                        <XStack gap={8} flexWrap="wrap">
                        {canOptimise ? (
                            <XStack
                                alignSelf="flex-start"
                                height={40}
                                paddingHorizontal={14}
                                borderRadius={20}
                                alignItems="center"
                                gap={8}
                                backgroundColor="$primaryFill"
                                borderWidth={1}
                                borderColor="$primaryBorder"
                                onPress={onOptimise}
                                onLongPress={onOptimiseChoose}
                                pressStyle={{ opacity: 0.7 }}
                                accessibilityRole="button"
                                accessibilityLabel={t('routeOptimise.entryHint')}
                                testID="jobs-route-optimise"
                            >
                                <Glyph name="reorder" size={17} color={theme.primary?.val as string} strokeWidth={2.6} />
                                <Body fontSize={15} lineHeight={20} fontWeight="800" tone="brand" numberOfLines={1}>
                                    {t('routeOptimise.entry')}
                                </Body>
                            </XStack>
                        ) : null}
                        {addable ? (
                            // The same pill as Optimise route, beside it.
                            <XStack
                                alignSelf="flex-start"
                                height={40}
                                paddingHorizontal={14}
                                borderRadius={20}
                                alignItems="center"
                                gap={8}
                                backgroundColor="$primaryFill"
                                borderWidth={1}
                                borderColor="$primaryBorder"
                                onPress={() => setAdding(true)}
                                pressStyle={{ opacity: 0.7 }}
                                accessibilityRole="button"
                                accessibilityLabel={t('routeStops.entryHint')}
                                testID="jobs-route-add-stop"
                            >
                                <Glyph name="pin" size={17} color={theme.primary?.val as string} strokeWidth={2.6} />
                                <Body fontSize={15} lineHeight={20} fontWeight="800" tone="brand" numberOfLines={1}>
                                    {t('routeStops.entry')}
                                </Body>
                            </XStack>
                        ) : null}
                        </XStack>
                        ) : null}
                    </YStack>

                    {banners.length ? (
                        <YStack gap={8} paddingBottom={12}>
                            {banners}
                        </YStack>
                    ) : null}

                    {reorderable ? (
                        <Secondary paddingBottom={10} fontSize={14} lineHeight={20} testID="jobs-route-reorder-hint">
                            {t('routeReorder.hint')}
                        </Secondary>
                    ) : null}

                    <YStack accessibilityLabel={t('jobs.route.listLabel', { count: counts.total })}>
                        {reorderable || (manifest && (addable || rows.some((w) => w.addedBy === 'driver' || w.queuedId))) ? (
                            <RouteReorderList
                                // Dispatch changed the route under a drag: the draft goes, the new order shows.
                                key={`reorder-${dispatchRevision}`}
                                waypoints={rows}
                                stops={stops}
                                enabled={reorderable}
                                renderCard={renderCard}
                                onCommit={commitOrder}
                                onRefused={(first, ahead) => setToast(refusedMessage(first, ahead))}
                                onPin={(stopId, pinned) => void pin(stopId, pinned)}
                                busyStopId={pinningId}
                                onDragging={setDragging}
                                canRemove={canRemove}
                                onRemove={(w) => {
                                    setRemoveError(null);
                                    setRemoving(w);
                                }}
                                t={t}
                            />
                        ) : (
                            rows.map((waypoint, index) => renderCard(waypoint, index))
                        )}
                    </YStack>

                    <MarkerKey t={t} />

                    {manifest ? null : (
                        <Secondary paddingTop={14} fontSize={14} lineHeight={20} testID="jobs-route-derived-note">
                            {t('jobs.route.derivedNote')}
                        </Secondary>
                    )}
                </YStack>
            )}
        </ScrollView>
        {manifest && addable ? (
            <AddWaypointModal
                visible={adding}
                onClose={() => setAdding(false)}
                manifest={manifest}
                stops={stops}
                isOnline={isOnline}
                units={units}
                onNewOrder={
                    onNewOrder && navigatorSettings.allowDriverCreateOrders
                        ? () => {
                              setAdding(false);
                              onNewOrder();
                          }
                        : undefined
                }
                onDone={(result) => {
                    setAdding(false);
                    setToast(null);
                    setAdded(result);
                }}
            />
        ) : null}
        <SheetModal visible={Boolean(removing)} onClose={() => setRemoving(null)} dismissLabel={t('common.dismiss')} testID="route-remove-sheet">
            <YStack paddingHorizontal={GUTTER} paddingBottom={Math.max(insets.bottom, 16) + 8}>
                {removing ? (
                    <RemoveStopConfirm
                        stop={{ kind: removing.kind, label: removing.name, place: null, order: null }}
                        t={t}
                        busy={isRemoving}
                        error={removeError}
                        onConfirm={() => void confirmRemove()}
                        onCancel={() => setRemoving(null)}
                    />
                ) : null}
            </YStack>
        </SheetModal>
        {added ? (
            // What the add modal did (s247): where it went and what it cost, Undo or Withdraw, for ten seconds.
            <WaypointToast
                icon={added.kind === 'asked' ? 'clock' : 'check'}
                title={added.title}
                line={added.line}
                action={added.kind === 'added' && added.stopId ? t('addWaypoint.undo') : added.kind === 'asked' && added.withdraw?.requestId ? t('addWaypoint.withdraw') : undefined}
                onAction={() => {
                    const done = added;
                    setAdded(null);
                    if (done.withdraw) void withdraw(done.withdraw.manifestId, done.withdraw.requestId);
                    else {
                        const stop = done.stopId ? stopById.get(done.stopId) : undefined;
                        if (stop) void remove(stop);
                    }
                }}
                bottom={bottomSpace + 8}
            />
        ) : null}
        {toast ? (
            // Over the list, above the tab bar, for a few seconds: what happened to a move or a pin.
            <XStack
                position="absolute"
                left={GUTTER}
                right={GUTTER}
                bottom={bottomSpace + 8}
                minHeight={52}
                alignItems="center"
                paddingHorizontal={16}
                paddingVertical={10}
                borderRadius={16}
                backgroundColor="$textPrimary"
                accessibilityLiveRegion="polite"
                testID="route-reorder-toast"
            >
                <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" color="$background" numberOfLines={2}>
                    {toast}
                </Body>
            </XStack>
        ) : null}
        </YStack>
    );
}

export default JobsRoute;
