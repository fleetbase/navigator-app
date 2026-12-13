/**
 * Add a waypoint, one modal (AZ, s242–s248). It replaces Route's "Add a stop" sheet and the
 * order's "Ask to add a waypoint" sheet: one flow, from either place.
 *
 *   From Route (three steps, What · Details · Where):
 *     1. What are you adding: a waypoint of your own (fuel, break, depot, other), a waypoint
 *        on one of today's orders, or a new order (when drivers may create orders).
 *     2. Details: for an order, the place (Search, Here, Pin, Contact), pickup or drop-off,
 *        the order's items left or collected there and new ones by photo or scan, a note;
 *        for your own, the place (Search, Here, Pin) and a label.
 *     3. Where it goes: the modal lowers to half height over the live route map, every gap
 *        priced for the day, the best fit ticked, gaps that would break the order greyed
 *        with why; tapping a gap moves the dashed preview pin and line on the map.
 *   From an order (two steps, Details · Where): step 1 is skipped, the order is known.
 *
 *   "Add at best fit" skips step 3: the modal closes and the caller shows the toast (Undo,
 *   or Withdraw when it went to dispatch). With approval on, every button that would add
 *   says "Ask dispatch". Without signal the gaps are straight-line estimates and the
 *   waypoint is saved on the phone and sent with signal.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Animated, AccessibilityInfo, Easing, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { useNavigation } from '@react-navigation/native';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Banner';
import { StopBadge, markerKindOf, placeableStops } from '../../ui/RouteMap';
import { colorForId } from '../../ui/routeColors';
import { mapLook } from '../../ui/mapLook';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock, formatMeters } from '../../format';
import { formatLatLng, type ManifestRecord, type ManifestStopRecord } from '../../data';
import { customerNameOf, entityIdOf, entityNameOf, payloadOf, trackingNumberOf } from '../../data/accessors';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { useOrderRecord } from '../../data/useOrderRecord';
import { coordsOfStop, isStopDone, type LatLng } from '../../data/routeGeo';
import { STOP_KINDS, useAddStop, usePlaceSearch, type StopKind, type StopPlace } from '../../data/useRouteStops';
import { gapsOnPhone, nameOfStop, restOf, useAddOrderWaypoint, useGapPrices, useWithdrawRequest, type Gap, type GapPrices, type WaypointRole } from '../../data/useAddWaypoint';
import { useDeviceLocation, useSync } from '../../shell';
import { openPhotoCamera } from '../camera/session';
import { Glyph } from './parts';
import { MapPicker } from '../newOrder/MapPicker';
import { useSettings } from '../../settings';
import { KindIcon } from './StopKinds';
import {
    BestFitButton,
    CameraGlyph,
    ChosenPlace,
    GapRow,
    ItemRow,
    KindTile,
    Lab,
    LabelWithArrow,
    LineGlyph,
    Msg,
    OrderLine,
    OrderPickRow,
    PlaceTabs,
    ResultRow,
    RoleMark,
    RoundIcon,
    ScanGlyph,
    Segments,
    SheetHead,
    StepBar,
    WaypointLine,
    type PlaceTab,
} from './addWaypointParts';
import { useShade } from '../../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

/** What the caller shows once the modal has closed: the toast's lines and its action. */
export interface AddWaypointResult {
    kind: 'added' | 'asked' | 'saved';
    title: string;
    line?: string;
    /** Added at once: takes it off again. */
    undo?: () => Promise<boolean>;
    /** Asked dispatch: takes the request back. */
    withdraw?: { manifestId?: string; requestId?: string };
    stopId?: string;
}

type Target = { kind: StopKind } | { orderId: string };

type View_ = 'what' | 'details' | 'where' | 'scan' | 'sent' | 'saved';

interface Sent {
    requestId?: string;
    manifestId?: string;
    at: string;
    gapLabel: string;
    cost: string;
    name: string;
}

/* -- Helpers ------------------------------------------------------------------------------- */

function minutesOf(seconds?: number | null): number | null {
    return typeof seconds === 'number' && seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : typeof seconds === 'number' ? 0 : null;
}

/** "+4 min · +1.2 km", or "about +1 km" for the phone's own estimate. */
function priceOf(gap: Gap | undefined, units: 'metric' | 'imperial', t: T, measured?: string | null): string {
    if (!gap) return '';
    const km = typeof gap.addedDistanceM === 'number' ? `+${formatMeters(Math.max(0, gap.addedDistanceM), units)}` : null;
    if (measured === 'phone') return km ? t('addWaypoint.about', { value: km }) : '';
    const min = minutesOf(gap.addedDurationS);
    return [min != null ? t('addWaypoint.plusMin', { count: min }) : null, km].filter(Boolean).join(' · ');
}

function shortName(name?: string | null): string {
    return (name ?? '').split(/[\s,]+/)[0] || (name ?? '');
}

/** The orders still open on today's route, with what each has left and whether dispatch locked it. */
function openOrdersOf(stops: ManifestStopRecord[]) {
    const byOrder = new Map<string, { id: string; code: string; color: string; left: number; customer?: string; first?: string; locked: boolean }>();
    for (const stop of stops) {
        const id = stop.order?.id;
        if (!id || isStopDone(stop)) continue;
        const row = byOrder.get(id) ?? { id, code: (stop.order?.tracking_number as string | undefined) ?? id, color: colorForId(id), left: 0, locked: false };
        row.left += 1;
        row.customer ??= ((stop as { customer?: { name?: string } }).customer?.name as string | undefined) ?? undefined;
        row.first ??= nameOfStop(stop) ?? undefined;
        if (stop.locked && (stop as { locked_by?: string }).locked_by === 'dispatch') row.locked = true;
        byOrder.set(id, row);
    }
    return [...byOrder.values()];
}

/** The order's contacts with an address: its customer, and its waypoints' customers. */
function contactsOf(order: Record<string, unknown> | undefined): { id: string; name: string; initials: string; place: StopPlace; line?: string }[] {
    if (!order) return [];
    const payload = payloadOf(order) as Record<string, unknown>;
    const points = [payload.pickup, ...(((payload.waypoints as unknown[]) ?? []) as unknown[]), payload.dropoff].filter(Boolean) as Record<string, unknown>[];
    const out: { id: string; name: string; initials: string; place: StopPlace; line?: string }[] = [];
    const seen = new Set<string>();
    const add = (contact: Record<string, unknown> | undefined, fallback?: Record<string, unknown>) => {
        const id = typeof contact?.id === 'string' ? contact.id : undefined;
        if (!id || seen.has(id)) return;
        const where = (contact?.place as Record<string, unknown> | undefined) ?? fallback;
        const loc = where?.location as { coordinates?: [number, number] } | undefined;
        const lat = Number(where?.latitude ?? loc?.coordinates?.[1]);
        const lng = Number(where?.longitude ?? loc?.coordinates?.[0]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
        seen.add(id);
        const name = String(contact?.name ?? '');
        out.push({
            id,
            name,
            initials: name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join(''),
            place: { id: typeof where?.id === 'string' ? where.id : null, name: (where?.name as string) ?? (where?.street1 as string) ?? null, address: (where?.address as string) ?? null, latitude: lat, longitude: lng, source: 'saved' },
            line: (where?.address as string) ?? undefined,
        });
    };
    add(order.customer as Record<string, unknown> | undefined, points.find((p) => (p.customer as { id?: string } | undefined)?.id === (order.customer as { id?: string } | undefined)?.id) ?? (payload.dropoff as Record<string, unknown> | undefined));
    for (const point of points) add(point.customer as Record<string, unknown> | undefined, point);
    return out;
}

/* -- The scanner, loaded only when a new item is scanned ------------------------------------ */

const lazyScanner = () =>
    require('../../../components/QrCodeScanner').QrCodeScanner as ComponentType<{
        onScan: (code: string | { value?: string }) => void;
        frame?: boolean;
        scanCooldown?: number;
    }>;

/* -- The modal ----------------------------------------------------------------------------- */

export interface AddWaypointModalProps {
    visible: boolean;
    onClose: () => void;
    /** From an order's screen: that order, and the flow is two steps. */
    orderId?: string;
    manifest?: ManifestRecord | null;
    stops: ManifestStopRecord[];
    isOnline: boolean;
    units: 'metric' | 'imperial';
    onDone: (result: AddWaypointResult) => void;
    /** "A new order": leaves for the new-order flow. Given only when drivers may create orders. */
    onNewOrder?: () => void;
}

export function AddWaypointModal({ visible, onClose, orderId: fixedOrderId, manifest, stops, isOnline, units, onDone, onNewOrder }: AddWaypointModalProps) {
    const shade = useShade();
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { height: screenH } = useWindowDimensions();
    const navigation = useNavigation();
    const settings = useNavigatorSettings();
    const position = useDeviceLocation();
    const here: LatLng | null = position ? { latitude: position.latitude, longitude: position.longitude } : null;

    const fromOrder = Boolean(fixedOrderId);
    const canOwn = !fromOrder && settings.allowDriverAddStops === true;
    const canOrder = settings.allowDriverAddOrderWaypoints === true;
    const steps = fromOrder ? [t('addWaypoint.step.details'), t('addWaypoint.step.where')] : [t('addWaypoint.step.what'), t('addWaypoint.step.details'), t('addWaypoint.step.where')];

    const [view, setView] = useState<View_>(fromOrder ? 'details' : 'what');
    const [target, setTarget] = useState<Target | null>(fixedOrderId ? { orderId: fixedOrderId } : null);
    const [tab, setTab] = useState<PlaceTab>('search');
    const [query, setQuery] = useState('');
    const [place, setPlace] = useState<StopPlace | null>(null);
    const [label, setLabel] = useState('');
    const [role, setRole] = useState<WaypointRole>('dropoff');
    const [items, setItems] = useState<string[]>([]);
    const [newItems, setNewItems] = useState<{ photo?: string; code?: string }[]>([]);
    const [note, setNote] = useState('');
    const [customerId, setCustomerId] = useState<string | null>(null);
    const [picked, setPicked] = useState<number | null>(null);
    const [broken, setBroken] = useState<Gap | null>(null);
    const [lockedNote, setLockedNote] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sent, setSent] = useState<Sent | null>(null);
    const [away, setAway] = useState(false);
    const busy = useRef(false);
    const [saving, setSaving] = useState(false);

    // A fresh modal each time it opens.
    useEffect(() => {
        if (!visible) return;
        setView(fixedOrderId ? 'details' : 'what');
        setTarget(fixedOrderId ? { orderId: fixedOrderId } : null);
        setTab('search');
        setQuery('');
        setPlace(null);
        setLabel('');
        setRole('dropoff');
        setItems([]);
        setNewItems([]);
        setNote('');
        setCustomerId(null);
        setPicked(null);
        setBroken(null);
        setLockedNote(null);
        setError(null);
        setSent(null);
        setAway(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    const orderId = target && 'orderId' in target ? target.orderId : undefined;
    const kind = target && 'kind' in target ? target.kind : undefined;
    const { order } = useOrderRecord(orderId ?? null);
    const orderRec = order as unknown as Record<string, unknown> | undefined;
    const orderCode = trackingNumberOf(order) ?? orderId ?? '';
    const customer = customerNameOf(order);
    const orderColor = colorForId(orderId ?? '');
    const entities = useMemo(() => ((payloadOf(order).entities ?? []) as Record<string, unknown>[]).filter((e) => e && typeof e === 'object'), [order]);
    const contacts = useMemo(() => contactsOf(orderRec), [orderRec]);
    const openOrders = useMemo(() => openOrdersOf(stops), [stops]);

    // The gaps and their prices: the server's with signal, the phone's without.
    const draft = useMemo(() => (place && target ? { kind, orderId, role, place } : null), [kind, orderId, place, role, target]);
    const wantPrices = visible && (view === 'details' || view === 'where');
    const { prices: serverPrices, isPricing } = useGapPrices(manifest?.id, wantPrices ? draft : null, isOnline, here);
    const phonePrices = useMemo<GapPrices | null>(() => (place && wantPrices ? gapsOnPhone(stops, { latitude: place.latitude, longitude: place.longitude }, here, orderId ? { id: orderId, role } : undefined) : null), [here?.latitude, here?.longitude, orderId, place, role, stops, wantPrices]); // eslint-disable-line react-hooks/exhaustive-deps
    const prices = isOnline ? serverPrices : phonePrices;
    const best = prices?.best;
    const chosen = prices?.gaps.find((g) => g.position === (picked ?? best?.position)) ?? best;

    // Whether adding it goes to dispatch: the organisation's answer, or the server's for this place and order.
    const needsApproval = orderId ? (prices?.needsApproval ?? settings.orderWaypointsNeedApproval !== false) : (prices?.needsApproval ?? settings.routeChangesNeedApproval === true);

    const rest = useMemo(() => restOf(stops), [stops]);
    const gapLabel = useCallback(
        (gap?: Gap) => {
            if (!gap) return '';
            if (gap.position === 0 && !gap.afterName) return t('addWaypoint.gap.first', { name: nameOfStop(rest[0]) ?? '' });
            return t('addWaypoint.gap.after', { name: gap.afterName ?? '' });
        },
        [rest, t]
    );

    /* -- Adding ---------------------------------------------------------------------------- */

    const { add: addOwn } = useAddStop(manifest?.id);
    const { add: addToOrder } = useAddOrderWaypoint(orderId);

    const finishTimes = useCallback(
        (finishAt?: string | null) => (finishAt && prices?.finishAt ? t('addWaypoint.finish', { time: formatClock(finishAt), was: formatClock(prices.finishAt) }) : undefined),
        [prices?.finishAt, t]
    );

    const submit = useCallback(
        async (gap: Gap | undefined, how: 'best' | 'gap') => {
            if (!place || busy.current) return;
            busy.current = true;
            setSaving(true);
            setError(null);
            const cost = priceOf(gap, units, t, prices?.measured);
            const minutes = minutesOf(gap?.addedDurationS);
            const where = gapLabel(gap);
            const name = place.name ?? place.address ?? formatLatLng(place) ?? '';
            try {
                if (kind) {
                    const outcome = await addOwn({ kind, place, label, from: here, afterStopId: how === 'gap' ? gap?.afterStopId ?? null : null }, gap ? { position: gap.position, afterStopId: gap.afterStopId, afterName: gap.afterName } : null);
                    const kindName = t(`routeStops.kind.${kind}`);
                    if (outcome.kind === 'added') {
                        onDone({
                            kind: 'added',
                            title: minutes ? t('addWaypoint.toast.ownAdded', { kind: kindName, where, minutes }) : t('addWaypoint.toast.ownAddedPlain', { kind: kindName, where }),
                            line: finishTimes(gap?.finishAt),
                            stopId: outcome.stopId,
                        });
                    } else if (outcome.kind === 'queued') {
                        if (how === 'gap') setView('saved');
                        else onDone({ kind: 'saved', title: t('routeStops.savedOnPhone'), line: t('addWaypoint.savedLine') });
                    } else if (outcome.kind === 'pending') {
                        onDone({ kind: 'asked', title: t('addWaypoint.toast.asked', { where }), line: t('addWaypoint.toast.askedLine') });
                    } else if (outcome.kind === 'refused') setError(outcome.message ?? t('addWaypoint.failed'));
                    else setError(t('addWaypoint.failed'));
                    return;
                }
                const outcome = await addToOrder({ place, role, items, newItems, customerId, note, afterStopId: gap?.afterStopId ?? null, manifestId: manifest?.id });
                if (outcome.kind === 'added') {
                    onDone({
                        kind: 'added',
                        title: minutes ? t('addWaypoint.toast.added', { where, minutes }) : t('addWaypoint.toast.addedPlain', { where }),
                        line: [outcome.sequence ? t('addWaypoint.toast.waypoint', { n: outcome.sequence }) : null, outcome.finishAt && outcome.wasFinishAt ? t('addWaypoint.finishLower', { time: formatClock(outcome.finishAt), was: formatClock(outcome.wasFinishAt) }) : null].filter(Boolean).join(' · ') || undefined,
                        stopId: outcome.stopId,
                    });
                } else if (outcome.kind === 'pending') {
                    if (how === 'gap') {
                        setSent({ requestId: outcome.requestId, manifestId: outcome.manifestId ?? manifest?.id, at: outcome.at, gapLabel: where, cost, name });
                        setView('sent');
                    } else onDone({ kind: 'asked', title: t('addWaypoint.toast.asked', { where }), line: t('addWaypoint.toast.askedLine'), withdraw: { manifestId: outcome.manifestId ?? manifest?.id, requestId: outcome.requestId } });
                } else if (outcome.kind === 'queued') {
                    if (how === 'gap') setView('saved');
                    else onDone({ kind: 'saved', title: t('routeStops.savedOnPhone'), line: t('addWaypoint.savedLine') });
                } else if (outcome.kind === 'refused') {
                    setError(outcome.code === 'precedence' ? t('addWaypoint.broken.pickupFirst') : outcome.code === 'waypoint_requests_off' ? t('addWaypoint.off') : (outcome.message ?? t('addWaypoint.failed')));
                } else setError(t('addWaypoint.failed'));
            } finally {
                busy.current = false;
                setSaving(false);
            }
        },
        [addOwn, addToOrder, customerId, finishTimes, gapLabel, here, items, kind, label, manifest?.id, newItems, note, onDone, place, prices?.measured, role, t, units]
    );

    /* -- New items: a photo from the camera route, a code from the scanner ------------------- */

    const photograph = useCallback(() => {
        setAway(true);
        try {
            openPhotoCamera(navigation as unknown as { navigate: (name: string, params?: object) => void }, {
                options: { eyebrow: t('addWaypoint.cameraEyebrow'), code: orderCode, title: t('addWaypoint.newItem'), minimum: 1, maximum: 1, closeLabel: t('addWaypoint.close') },
                onDone: (photos) => {
                    if (photos[0]) setNewItems((list) => [...list, { photo: photos[0] }]);
                    setAway(false);
                },
                onCancel: () => setAway(false),
            });
        } catch {
            setAway(false);
        }
    }, [navigation, orderCode, t]);

    /* -- The sheet's frame ----------------------------------------------------------------- */

    const progress = useRef(new Animated.Value(0)).current;
    const [mounted, setMounted] = useState(visible);
    const shown = visible && !away;
    useEffect(() => {
        let cancelled = false;
        if (shown) setMounted(true);
        AccessibilityInfo.isReduceMotionEnabled()
            .catch(() => false)
            .then((reduced) => {
                if (cancelled) return;
                if (reduced) {
                    progress.setValue(shown ? 1 : 0);
                    if (!shown) setMounted(false);
                    return;
                }
                Animated.timing(progress, { toValue: shown ? 1 : 0, duration: shown ? 350 : 180, easing: shown ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
                    if (finished && !shown && !cancelled) setMounted(false);
                });
            });
        return () => {
            cancelled = true;
        };
    }, [shown, progress]);

    const atWhere = view === 'where';
    const top = view === 'what' ? insets.top + 84 : atWhere ? Math.round(screenH * 0.39) : view === 'sent' || view === 'saved' ? Math.round(screenH * 0.45) : insets.top + 8;
    const stepAt = view === 'what' ? 0 : view === 'details' || view === 'scan' ? (fromOrder ? 0 : 1) : fromOrder ? 1 : 2;
    const eyebrow = (name: string) => t('addWaypoint.stepOf', { n: stepAt + 1, of: steps.length, name });

    const back = view === 'details' && !fromOrder ? () => setView('what') : view === 'where' ? () => { setBroken(null); setView('details'); } : view === 'scan' ? () => setView('details') : undefined;

    const orderSub = orderId ? <OrderLine color={orderColor} code={orderCode} customer={customer} /> : null;
    const ownSub = kind ? (
        <XStack alignItems="center" gap={6}>
            <YStack width={20} height={20} borderRadius={10} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                <KindIcon name={kind} size={12} color={theme.textSecondary?.val as string} strokeWidth={2.6} />
            </YStack>
            <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={1}>
                {t('addWaypoint.ownLine')}
            </Body>
        </XStack>
    ) : null;
    const placeName = place ? (place.name ?? place.address ?? (place.source === 'here' ? t('addWaypoint.whereYouAre') : formatLatLng(place)) ?? '') : '';
    const whatLine = [placeName, orderId ? t(`addWaypoint.role.${role}`) : null, orderId && items.length + newItems.length ? t('addWaypoint.itemsCount', { count: items.length + newItems.length }) : null].filter(Boolean).join(' · ');
    const whereSub = (
        <XStack alignItems="center" gap={6} minWidth={0}>
            {orderId ? <RoleMark role={role} size={18} dashed /> : kind ? <KindIcon name={kind} size={14} color={theme.textSecondary?.val as string} /> : null}
            <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={1} flexShrink={1}>
                {whatLine}
            </Body>
        </XStack>
    );

    const bestDetail = best ? [t('addWaypoint.gap.afterShort', { name: shortName(best.afterName) }), priceOf(best, units, t, prices?.measured).split(' · ')[0]].filter(Boolean).join(' · ') : undefined;

    /* -- The views ------------------------------------------------------------------------- */

    const footer = (children: React.ReactNode) => (
        <YStack marginHorizontal={-16} marginTop="auto" paddingTop={12} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 12} gap={8} borderTopWidth={1} borderColor="$border" backgroundColor="$background">
            {error ? (
                <Body fontSize={14} lineHeight={18} fontWeight="700" tone="danger" testID="add-waypoint-error">
                    {error}
                </Body>
            ) : null}
            {children}
        </YStack>
    );

    let body: React.ReactNode = null;

    if (view === 'what') {
        body = (
            <>
                <SheetHead eyebrow={eyebrow(t('addWaypoint.step.what'))} title={t('addWaypoint.whatTitle')} onClose={onClose} t={t} />
                <StepBar steps={steps} at={0} />
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: Math.max(insets.bottom, 16) + 16 }} showsVerticalScrollIndicator={false}>
                    {canOwn ? (
                        <>
                            <Lab>{t('addWaypoint.ownGroup')}</Lab>
                            <XStack gap={8}>
                                {STOP_KINDS.map((k) => (
                                    <KindTile key={k} kind={k} label={t(`routeStops.kind.${k}`)} onPress={() => { setTarget({ kind: k }); setTab('search'); setView('details'); }} />
                                ))}
                            </XStack>
                        </>
                    ) : null}
                    {canOrder && openOrders.length ? (
                        <>
                            <Lab>{t('addWaypoint.orderGroup')}</Lab>
                            <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                                {openOrders.map((o, i) => (
                                    <OrderPickRow
                                        key={o.id}
                                        first={i === 0}
                                        color={o.color}
                                        code={o.code}
                                        line={[o.customer ?? o.first, t('addWaypoint.left', { count: o.left })].filter(Boolean).join(' · ')}
                                        locked={o.locked}
                                        lockedLabel={t('addWaypoint.locked')}
                                        onPress={() => {
                                            if (o.locked) {
                                                setLockedNote(t('addWaypoint.lockedNote'));
                                                return;
                                            }
                                            setLockedNote(null);
                                            setTarget({ orderId: o.id });
                                            setTab('search');
                                            setView('details');
                                        }}
                                        testID={`add-waypoint-order-${o.id}`}
                                    />
                                ))}
                            </YStack>
                            {lockedNote ? <Msg tone="warning" icon={<Glyph name="lock" size={18} color={theme.warningText?.val as string} strokeWidth={2.6} />} heading={t('addWaypoint.locked')} line={lockedNote} testID="add-waypoint-locked" /> : null}
                        </>
                    ) : null}
                    {onNewOrder ? (
                        <XStack height={48} borderRadius={14} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" gap={8} onPress={onNewOrder} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="add-waypoint-new-order">
                            <LineGlyph name="plus" color={theme.textPrimary?.val as string} />
                            <Body fontSize={15} lineHeight={20} fontWeight="800">
                                {t('addWaypoint.newOrder')}
                            </Body>
                            <LineGlyph name="arrow" size={14} color={theme.textSecondary?.val as string} />
                        </XStack>
                    ) : null}
                </ScrollView>
            </>
        );
    } else if (view === 'details' || view === 'scan') {
        const tabs: PlaceTab[] = orderId ? ['search', 'here', 'pin', 'contact'] : ['search', 'here', 'pin'];
        const title = kind ? t(`routeStops.kind.${kind}`) : t('addWaypoint.addTitle');
        const askLabel = needsApproval ? t('addWaypoint.askBestFit') : t('addWaypoint.addBestFit');
        body = (
            <>
                <SheetHead eyebrow={eyebrow(t('addWaypoint.step.details'))} title={title} sub={orderSub ?? ownSub} onBack={back} onClose={onClose} t={t} />
                <StepBar steps={steps} at={stepAt} />
                {view === 'scan' ? (
                    <NewItemScanner
                        onCode={(code) => {
                            setNewItems((list) => [...list, { code }]);
                            setView('details');
                        }}
                        t={t}
                    />
                ) : (
                    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 16 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                            {place ? (
                                <ChosenPlace
                                    mark={orderId ? <RoleMark role={role} size={30} dashed /> : <KindIcon name={kind ?? 'custom'} size={22} color={theme.textPrimary?.val as string} />}
                                    title={placeName}
                                    line={[place.address && place.address !== placeName ? place.address : null, best?.afterName ? t('addWaypoint.fromNearest', { name: best.afterName }) : null].filter(Boolean).join(' · ') || undefined}
                                    changeLabel={t('addWaypoint.change')}
                                    onChange={() => {
                                        setPlace(null);
                                        setCustomerId(null);
                                        setPicked(null);
                                    }}
                                />
                            ) : (
                                <>
                                    <PlaceTabs tabs={tabs} value={tab} onChange={(next) => { setTab(next); if (next === 'here' && here) setPlace({ ...here, source: 'here' }); }} t={t} />
                                    <PlaceFinder tab={tab} query={query} onQuery={setQuery} here={here} isOnline={isOnline} visible={visible} units={units} contacts={contacts} onPlace={(p, contactId) => { setPlace(p); setCustomerId(contactId ?? null); setPicked(null); }} t={t} />
                                </>
                            )}
                            {prices?.outsideArea != null && place ? (
                                <Msg tone="warning" icon={<Glyph name="pin" size={18} color={theme.warningText?.val as string} />} heading={t('addWaypoint.outside', { place: shortName(placeName), area: prices.outsideArea || t('addWaypoint.yourArea') })} line={t('addWaypoint.outsideLine')} testID="add-waypoint-outside" />
                            ) : null}
                            {orderId ? (
                                <>
                                    <YStack gap={6}>
                                        <Lab>{t('addWaypoint.whatHappens')}</Lab>
                                        <Segments
                                            role="radio"
                                            label={t('addWaypoint.whatHappens')}
                                            value={role}
                                            onChange={(r) => { setRole(r); setPicked(null); }}
                                            testID="add-waypoint-role"
                                            options={[
                                                { value: 'pickup' as WaypointRole, label: t('addWaypoint.role.pickupCap'), icon: <RoleMark role="pickup" /> },
                                                { value: 'dropoff' as WaypointRole, label: t('addWaypoint.role.dropoffCap'), icon: <RoleMark role="dropoff" /> },
                                            ]}
                                        />
                                    </YStack>
                                    <YStack gap={6}>
                                        <Lab>{role === 'pickup' ? t('addWaypoint.itemsCollected') : t('addWaypoint.itemsLeft')}</Lab>
                                        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                                            {entities.map((e, i) => {
                                                const id = entityIdOf(e) ?? String(i);
                                                const on = items.includes(id);
                                                return <ItemRow key={id} first={i === 0} name={entityNameOf(e) ?? t('addWaypoint.item')} code={(e.internal_id as string) ?? (e.sku as string) ?? undefined} checked={on} onPress={() => setItems((list) => (on ? list.filter((x) => x !== id) : [...list, id]))} testID={`add-waypoint-item-${i}`} />;
                                            })}
                                            {newItems.map((item, i) => (
                                                <ItemRow key={`new-${i}`} first={!entities.length && i === 0} name={item.code ? t('addWaypoint.scannedItem') : t('addWaypoint.photographedItem')} code={item.code} checked onPress={() => setNewItems((list) => list.filter((_, j) => j !== i))} testID={`add-waypoint-new-item-${i}`} />
                                            ))}
                                            <XStack alignItems="center" gap={12} minHeight={52} paddingHorizontal={12} borderTopWidth={entities.length || newItems.length ? 1 : 0} borderColor="$border">
                                                <Body flex={1} fontSize={14} lineHeight={19} tone="secondary">
                                                    {t('addWaypoint.newItem')}
                                                </Body>
                                                <RoundIcon label={t('addWaypoint.photographItem')} onPress={photograph} testID="add-waypoint-photo-item">
                                                    <CameraGlyph color={theme.textPrimary?.val as string} />
                                                </RoundIcon>
                                                <RoundIcon label={t('addWaypoint.scanItem')} onPress={() => setView('scan')} testID="add-waypoint-scan-item">
                                                    <ScanGlyph color={theme.textPrimary?.val as string} />
                                                </RoundIcon>
                                            </XStack>
                                        </YStack>
                                    </YStack>
                                    <YStack gap={6}>
                                        <Lab>{t('addWaypoint.noteLabel')}</Lab>
                                        <TextInput
                                            value={note}
                                            onChangeText={setNote}
                                            multiline
                                            maxLength={1000}
                                            placeholder={t('addWaypoint.notePlaceholder')}
                                            placeholderTextColor={theme.textMuted?.val as string}
                                            style={[styles.textArea, { backgroundColor: theme.surface?.val as string, borderColor: theme.border?.val as string, color: theme.textPrimary?.val as string }]}
                                            testID="add-waypoint-note"
                                        />
                                    </YStack>
                                </>
                            ) : (
                                <YStack gap={6}>
                                    <Lab>{t('addWaypoint.labelLabel')}</Lab>
                                    <TextInput
                                        value={label}
                                        onChangeText={setLabel}
                                        maxLength={120}
                                        placeholder={t('routeStops.add.labelPlaceholder')}
                                        placeholderTextColor={theme.textMuted?.val as string}
                                        style={[styles.input, { backgroundColor: theme.surface?.val as string, borderColor: theme.border?.val as string, color: theme.textPrimary?.val as string }]}
                                        testID="add-waypoint-label"
                                    />
                                </YStack>
                            )}
                        </ScrollView>
                        {footer(
                            <>
                                <Button onPress={() => { setPicked(null); setBroken(null); setView('where'); }} disabled={!place} testID="add-waypoint-next">
                                    <LabelWithArrow label={t('addWaypoint.next')} color={theme.onPrimary?.val as string} />
                                </Button>
                                <BestFitButton
                                    label={askLabel}
                                    icon={needsApproval ? 'clock' : 'check'}
                                    detail={place ? (isPricing && !best ? '…' : bestDetail) : undefined}
                                    disabled={!place || !best || saving}
                                    onPress={() => void submit(best, 'best')}
                                    testID="add-waypoint-best-fit"
                                />
                            </>
                        )}
                    </KeyboardAvoidingView>
                )}
            </>
        );
    } else if (view === 'where') {
        const gaps = prices?.gaps ?? [];
        const pickedGap = chosen;
        const firstAllowedAfter = (g: Gap) => gaps.find((x) => x.allowed && x.position > g.position);
        body = (
            <>
                <SheetHead eyebrow={eyebrow(t('addWaypoint.step.where'))} title={t('addWaypoint.whereTitle')} sub={whereSub} onBack={back} onClose={onClose} t={t} />
                <StepBar steps={steps} at={stepAt} />
                {!isOnline ? (
                    <XStack alignItems="center" gap={8} height={36} paddingHorizontal={12} borderRadius={12} backgroundColor="$surface" borderWidth={1} borderColor="$textMuted" testID="add-waypoint-no-signal">
                        <LineGlyph name="signal" size={15} color={theme.textSecondary?.val as string} />
                        <Body fontSize={13} lineHeight={17} fontWeight="700" color="$textSecondary">
                            {t('addWaypoint.noSignalCosts')}
                        </Body>
                    </XStack>
                ) : (
                    <Lab>{t('addWaypoint.tapGap')}</Lab>
                )}
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
                    {!gaps.length ? (
                        <YStack gap={8}>
                            <Skeleton height={36} borderRadius={12} />
                            <Skeleton height={48} borderRadius={14} />
                            <Skeleton height={36} borderRadius={12} />
                        </YStack>
                    ) : (
                        gaps.map((gap) => {
                            const stop = rest[gap.position];
                            const isPicked = pickedGap?.position === gap.position;
                            const state = !gap.allowed ? 'no' : isPicked ? 'picked' : gap.best ? 'best' : 'open';
                            const becomes = isPicked ? (stop?.sequence ?? (rest[gap.position - 1]?.sequence ?? 0) + 1) : null;
                            const label = [gapLabel(gap), isPicked && gap.best ? t('addWaypoint.gap.bestFit') : null, becomes ? t('addWaypoint.gap.becomes', { n: becomes }) : null].filter(Boolean).join(' · ');
                            const reason = gap.reason === 'pickup_first' ? t('addWaypoint.gap.reasonPickup', { what: items.length || newItems.length ? t('addWaypoint.gap.theItems') : t('addWaypoint.gap.theOrder') }) : gap.reason === 'order_ends_there' ? t('addWaypoint.gap.reasonEnds') : gap.reason === 'locked' ? t('addWaypoint.gap.reasonLocked') : undefined;
                            return (
                                <YStack key={`g-${gap.position}`}>
                                    <GapRow
                                        label={gap.allowed ? label : gap.position === 0 || !gap.afterName ? t('addWaypoint.gap.before', { name: nameOfStop(stop) ?? '' }) : gapLabel(gap)}
                                        price={priceOf(gap, units, t, prices?.measured)}
                                        state={state}
                                        reason={reason}
                                        bestTag={t('addWaypoint.gap.bestTag')}
                                        onPress={() => {
                                            if (!gap.allowed) {
                                                setBroken(gap);
                                                return;
                                            }
                                            setBroken(null);
                                            setPicked(gap.position);
                                        }}
                                        testID={`add-waypoint-gap-${gap.position}`}
                                    />
                                    {stop ? <WaypointLine mark={<StopNumber stop={stop} />} name={nameOfStop(stop) ?? ''} time={stop.estimated_arrival ? formatClock(stop.estimated_arrival as string) : undefined} /> : null}
                                </YStack>
                            );
                        })
                    )}
                    {broken ? (
                        <YStack gap={8} paddingTop={8}>
                            <Msg
                                tone="danger"
                                icon={<Body fontSize={18} fontWeight="800" tone="danger">!</Body>}
                                heading={broken.reason === 'locked' ? t('addWaypoint.broken.lockedTitle') : broken.reason === 'order_ends_there' ? t('addWaypoint.broken.endsTitle') : t('addWaypoint.broken.pickupFirst')}
                                line={
                                    broken.reason === 'pickup_first'
                                        ? t('addWaypoint.broken.pickupLine', { n: (rest.find((s) => s.id === broken.reasonStopId)?.sequence as number | undefined) ?? '' })
                                        : broken.reason === 'order_ends_there'
                                          ? t('addWaypoint.broken.endsLine', { name: broken.reasonStopName ?? '' })
                                          : t('addWaypoint.broken.lockedLine')
                                }
                                testID="add-waypoint-broken"
                            />
                            {broken.reason === 'pickup_first' && orderId ? (
                                <XStack gap={8}>
                                    <XStack flex={1} height={48} borderRadius={14} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" onPress={() => { setRole('pickup'); setBroken(null); setView('details'); }} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="add-waypoint-make-pickup">
                                        <Body fontSize={15} fontWeight="800">{t('addWaypoint.broken.makePickup')}</Body>
                                    </XStack>
                                    {firstAllowedAfter(broken) ? (
                                        <XStack flex={1} height={48} borderRadius={14} backgroundColor="$primary" alignItems="center" justifyContent="center" onPress={() => { const g = firstAllowedAfter(broken); if (g) setPicked(g.position); setBroken(null); }} pressStyle={{ opacity: 0.8 }} accessibilityRole="button" testID="add-waypoint-after-pickup">
                                            <Body fontSize={16} fontWeight="800" color="$onPrimary">
                                                {t('addWaypoint.broken.afterN', { n: (rest.find((s) => s.id === broken.reasonStopId)?.sequence as number | undefined) ?? '' })}
                                            </Body>
                                        </XStack>
                                    ) : null}
                                </XStack>
                            ) : null}
                        </YStack>
                    ) : null}
                </ScrollView>
                {footer(
                    <Button onPress={() => void submit(pickedGap, 'gap')} disabled={!pickedGap || !pickedGap.allowed} loading={saving} icon={isOnline && needsApproval ? <Glyph name="clock" size={18} color={theme.onPrimary?.val as string} strokeWidth={2.6} /> : undefined} testID="add-waypoint-submit">
                        {!isOnline ? t('addWaypoint.saveOnPhone') : needsApproval ? t('addWaypoint.askDispatch') : t('addWaypoint.addWaypoint')}
                    </Button>
                )}
            </>
        );
    } else if (view === 'sent' && sent) {
        body = (
            <SentView sent={sent} orderSub={orderSub} onClose={onClose} onWithdrawn={onClose} bottom={Math.max(insets.bottom, 16) + 12} t={t} />
        );
    } else if (view === 'saved') {
        body = (
            <>
                <SheetHead eyebrow={t('addWaypoint.savedEyebrow')} title={t('routeStops.savedOnPhone')} sub={whereSub} onClose={onClose} t={t} />
                <Msg tone="neutral" icon={<Glyph name="check" size={18} />} heading={t('routeStops.savedOnPhone')} line={t('addWaypoint.savedBody', { n: chosen ? (rest[chosen.position]?.sequence ?? chosen.position + 1) : '' })} testID="add-waypoint-saved" />
                {footer(
                    <Button onPress={() => onDone({ kind: 'saved', title: t('routeStops.savedOnPhone'), line: t('addWaypoint.savedLine') })} testID="add-waypoint-saved-done">
                        {t('common.done')}
                    </Button>
                )}
            </>
        );
    }

    if (!mounted) return null;
    return (
        <Modal visible transparent animationType="none" onRequestClose={back ?? onClose} statusBarTranslucent>
            <View style={StyleSheet.absoluteFill} testID="add-waypoint-modal">
                {atWhere ? (
                    <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
                        <WhereMap stops={stops} place={place} gap={chosen} here={here} t={t} />
                    </Animated.View>
                ) : (
                    <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: progress }]} pointerEvents="none" />
                )}
                <Animated.View
                    accessibilityViewIsModal
                    style={[styles.sheet, { top, backgroundColor: theme.background?.val as string, borderColor: theme.border?.val as string, shadowColor: theme.shadowColor?.val as string, shadowOpacity: shade(0.5), opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }] }]}
                >
                    <YStack flex={1} paddingHorizontal={16} gap={view === 'where' ? 10 : 12}>
                        {body}
                    </YStack>
                </Animated.View>
            </View>
        </Modal>
    );
}

/* -- Finding the place --------------------------------------------------------------------- */

function PlaceFinder({ tab, query, onQuery, here, isOnline, visible, units, contacts, onPlace, t }: { tab: PlaceTab; query: string; onQuery: (q: string) => void; here: LatLng | null; isOnline: boolean; visible: boolean; units: 'metric' | 'imperial'; contacts: ReturnType<typeof contactsOf>; onPlace: (place: StopPlace, contactId?: string) => void; t: T }) {
    const theme = useTheme();
    const search = usePlaceSearch(tab === 'search' ? query : '', here, visible && isOnline && tab === 'search');
    if (tab === 'here') {
        return here ? (
            <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                <ResultRow first title={t('addWaypoint.whereYouAre')} line={formatLatLng(here) ?? ''} onPress={() => onPlace({ ...here, source: 'here' })} testID="add-waypoint-here" />
            </YStack>
        ) : (
            <Msg tone="neutral" icon={<Glyph name="locate" size={18} />} heading={t('routeStops.add.noPosition')} />
        );
    }
    if (tab === 'pin') return <PinPicker here={here} onPlace={onPlace} t={t} />;
    if (tab === 'contact') {
        return contacts.length ? (
            <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                {contacts.map((c, i) => (
                    <XStack key={c.id} alignItems="center" gap={12} minHeight={58} paddingHorizontal={12} paddingVertical={8} borderTopWidth={i === 0 ? 0 : 1} borderColor="$border" onPress={() => onPlace(c.place, c.id)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" testID={`add-waypoint-contact-${i}`}>
                        <YStack width={30} height={30} borderRadius={15} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$textMuted" alignItems="center" justifyContent="center">
                            <Body fontSize={12} fontWeight="800">{c.initials}</Body>
                        </YStack>
                        <YStack flex={1} minWidth={0}>
                            <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>{c.place.name ?? c.name}</Body>
                            <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>{[t('addWaypoint.contactsAddress', { name: c.name }), c.line].filter(Boolean).join(' · ')}</Body>
                        </YStack>
                    </XStack>
                ))}
            </YStack>
        ) : (
            <Msg tone="neutral" icon={<Glyph name="message" size={18} />} heading={t('addWaypoint.noContacts')} />
        );
    }
    const text = query.trim();
    return (
        <YStack gap={12}>
            <XStack alignItems="center" gap={10} height={52} paddingHorizontal={14} borderRadius={16} backgroundColor="$surface" borderWidth={1.5} borderColor="$primary">
                <Glyph name="search" size={18} color={theme.textSecondary?.val as string} />
                <TextInput value={query} onChangeText={onQuery} placeholder={t('routeStops.add.searchPlaceholder')} placeholderTextColor={theme.textMuted?.val as string} autoCapitalize="words" style={[styles.search, { color: theme.textPrimary?.val as string }]} accessibilityLabel={t('addWaypoint.searchLabel')} testID="add-waypoint-search" />
            </XStack>
            {!isOnline ? (
                <Msg tone="neutral" icon={<Glyph name="search" size={18} />} heading={t('routeStops.add.searchNeedsSignal')} />
            ) : search.isSearching && !search.places.length ? (
                <Skeleton height={58} borderRadius={16} />
            ) : text && !search.places.length && !search.failed ? (
                <Msg tone="warning" icon={<Glyph name="pin" size={18} color={theme.warningText?.val as string} />} heading={t('addWaypoint.noMatch', { query: text })} line={t('addWaypoint.noMatchLine')} testID="add-waypoint-no-match" />
            ) : search.places.length ? (
                <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                    {search.places.slice(0, 5).map((p, i) => (
                        <ResultRow key={`${p.id ?? 'g'}:${p.latitude},${p.longitude}`} first={i === 0} title={p.name ?? p.address ?? formatLatLng(p) ?? ''} line={[p.name ? p.address : null, p.source === 'saved' ? t('addWaypoint.savedPlace') : null].filter(Boolean).join(' · ')} distance={p.distanceM != null ? formatMeters(p.distanceM, units) : undefined} onPress={() => onPlace(p)} testID={`add-waypoint-result-${i}`} />
                    ))}
                </YStack>
            ) : null}
        </YStack>
    );
}

/** Pin: the map picker (as the new order's): the map moves under a fixed pin and the addresses there are listed. */
function PinPicker({ here, onPlace, t }: { here: LatLng | null; onPlace: (place: StopPlace) => void; t: T }) {
    const theme = useTheme();
    const { isOnline } = useSync();
    const { units } = useSettings();
    const [open, setOpen] = useState(true);
    return (
        <YStack gap={8}>
            <XStack alignItems="center" gap={12} minHeight={64} paddingHorizontal={14} paddingVertical={10} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" onPress={() => setOpen(true)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" testID="add-waypoint-pin-open">
                <YStack width={36} height={36} borderRadius={18} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                    <Glyph name="pin" size={18} color={theme.primary?.val as string} />
                </YStack>
                <YStack flex={1} minWidth={0}>
                    <Body fontSize={16} lineHeight={21} fontWeight="800">
                        {t('newOrder.place.onMap')}
                    </Body>
                    <Body fontSize={13} lineHeight={17} tone="secondary">
                        {t('newOrder.place.onMapLine')}
                    </Body>
                </YStack>
            </XStack>
            <MapPicker
                visible={open}
                title={t('addWaypoint.pinTitle')}
                start={here}
                here={here}
                isOnline={isOnline}
                units={units}
                onPick={(place) => {
                    setOpen(false);
                    onPlace({ name: place.name, address: place.address, latitude: place.latitude, longitude: place.longitude, source: 'geocoded' });
                }}
                onBack={() => setOpen(false)}
                t={t}
            />
        </YStack>
    );
}

function Svg24Pin({ color }: { color: string }) {
    return (
        <YStack width={24} height={30} alignItems="center">
            <YStack width={22} height={22} borderRadius={11} backgroundColor={color as never} borderWidth={3} borderColor="#FFFFFF" />
            <YStack width={3} height={8} backgroundColor="#FFFFFF" />
        </YStack>
    );
}

/** Scanning a new item's label: the camera, a frame, Cancel. */
function NewItemScanner({ onCode, t }: { onCode: (code: string) => void; t: T }) {
    const Scanner = useMemo(() => {
        try {
            return lazyScanner();
        } catch {
            return null;
        }
    }, []);
    const done = useRef(false);
    return (
        <YStack flex={1} gap={12} paddingBottom={24}>
            <YStack flex={1} borderRadius={20} overflow="hidden" backgroundColor="#05080D">
                {Scanner ? (
                    <Scanner
                        frame
                        scanCooldown={1500}
                        onScan={(raw) => {
                            const code = typeof raw === 'string' ? raw : raw?.value;
                            if (!code || done.current) return;
                            done.current = true;
                            onCode(code);
                        }}
                    />
                ) : (
                    <Body padding={16} tone="secondary">{t('addWaypoint.noCamera')}</Body>
                )}
            </YStack>
            <Body fontSize={14} lineHeight={19} tone="secondary" center>
                {t('addWaypoint.scanHint')}
            </Body>
        </YStack>
    );
}

/* -- Step 3's map: the live route, the driver, the numbers, the preview pin and line --------- */

function WhereMap({ stops, place, gap, here, t }: { stops: ManifestStopRecord[]; place: StopPlace | null; gap?: Gap; here: LatLng | null; t: T }) {
    const theme = useTheme();
    const ref = useRef<MapView>(null);
    const placed = useMemo(() => placeableStops(stops), [stops]);
    const line = useMemo(() => {
        const pts = placed.filter(({ stop }) => !isStopDone(stop)).map(({ point }) => point);
        return here ? [here, ...pts] : pts;
    }, [here, placed]);
    const point = place ? { latitude: place.latitude, longitude: place.longitude } : null;
    const prev = gap?.afterStopId ? coordsOfStop(stops.find((s) => s.id === gap.afterStopId)) : here ?? undefined;
    const next = gap?.beforeStopId ? coordsOfStop(stops.find((s) => s.id === gap.beforeStopId)) : undefined;
    const preview = point ? ([prev, point, next].filter(Boolean) as LatLng[]) : [];

    useEffect(() => {
        const coords = [...placed.map((p) => p.point), ...(point ? [point] : []), ...(here ? [here] : [])];
        if (coords.length) ref.current?.fitToCoordinates(coords, { edgePadding: { top: 110, right: 48, bottom: 48, left: 48 }, animated: false });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [placed, point?.latitude, point?.longitude]);

    const first = point ?? placed[0]?.point ?? here ?? { latitude: 0, longitude: 0 };
    return (
        <View style={{ flex: 1, backgroundColor: theme.mapBackground?.val as string }}>
            <View style={{ height: '42%' }}>
                <MapView ref={ref} style={{ flex: 1 }} initialRegion={{ ...first, latitudeDelta: 0.1, longitudeDelta: 0.1 }} {...mapLook(true)} showsUserLocation showsCompass={false} toolbarEnabled={false} testID="add-waypoint-map">
                    {line.length > 1 ? <Polyline coordinates={line} strokeColor={theme.primary?.val as string} strokeWidth={4} /> : null}
                    {preview.length > 1 ? <Polyline coordinates={preview} strokeColor="#FFFFFF" strokeWidth={3} lineDashPattern={[8, 6]} /> : null}
                    {placed.map(({ stop, point: p }) => {
                        const state = stop.status === 'skipped' ? 'skipped' : isStopDone(stop) ? 'done' : 'pending';
                        return (
                            <Marker key={`${stop.id}:${state}`} coordinate={p} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
                                <StopBadge kind={markerKindOf(stop.type)} number={stop.sequence} color={colorForId(stop.order?.id ?? '')} state={state} />
                            </Marker>
                        );
                    })}
                    {point ? (
                        <Marker key={`new:${point.latitude},${point.longitude}`} coordinate={point} anchor={{ x: 0.5, y: 1 }} tracksViewChanges={false} testID="add-waypoint-preview-pin">
                            <Svg24Pin color={theme.primary?.val as string} />
                        </Marker>
                    ) : null}
                </MapView>
                <XStack position="absolute" left={16} top={52} alignItems="center" gap={6} height={30} paddingHorizontal={12} borderRadius={15} backgroundColor="rgba(10,15,23,0.9)" borderWidth={1} borderColor="$border">
                    <Glyph name="check" size={12} color={theme.successText?.val as string} strokeWidth={3} />
                    <Body fontSize={12} lineHeight={16} fontWeight="700" color="$textSecondary">
                        {t('addWaypoint.routeLive')}
                    </Body>
                </XStack>
            </View>
        </View>
    );
}

/** A waypoint's number in its order's colour, as on the route. */
function StopNumber({ stop }: { stop: ManifestStopRecord }) {
    return (
        <YStack width={26} height={26} borderRadius={13} borderWidth={2} borderColor="#FFFFFF" backgroundColor={colorForId(stop.order?.id ?? '') as never} alignItems="center" justifyContent="center">
            <Body fontSize={11} lineHeight={14} fontWeight="800" color="#FFFFFF">
                {String(stop.sequence ?? '')}
            </Body>
        </YStack>
    );
}

/* -- Sent for approval: the modal's last view (s248 A) ---------------------------------------- */

function SentView({ sent, orderSub, onClose, onWithdrawn, bottom, t }: { sent: Sent; orderSub: React.ReactNode; onClose: () => void; onWithdrawn: () => void; bottom: number; t: T }) {
    const theme = useTheme();
    const { withdraw, isWithdrawing } = useWithdrawRequest();
    const [failed, setFailed] = useState(false);
    return (
        <YStack flex={1} gap={12}>
            <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" marginTop={8} />
            <XStack alignItems="center" gap={10}>
                <YStack flex={1} minWidth={0}>
                    <Lab tone="info">{t('addWaypoint.sent.eyebrow')}</Lab>
                    <Body fontSize={18} lineHeight={24} fontWeight="800" numberOfLines={1} accessibilityRole="header">
                        {t('addWaypoint.sent.title')}
                    </Body>
                    {orderSub}
                </YStack>
            </XStack>
            <Msg tone="warning" icon={<Glyph name="clock" size={18} color={theme.warningText?.val as string} />} heading={t('addWaypoint.sent.askedAt', { time: formatClock(sent.at) })} line={t('addWaypoint.sent.line', { where: sent.gapLabel, cost: sent.cost })} testID="add-waypoint-sent" />
            <XStack alignItems="center" gap={10} height={48} paddingHorizontal={12} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderStyle="dashed" borderColor="$warningBorder">
                <YStack width={26} height={26} borderRadius={13} borderWidth={2} borderStyle="dashed" borderColor="$warningText" alignItems="center" justifyContent="center">
                    <Body fontSize={11} fontWeight="800" tone="warning">?</Body>
                </YStack>
                <Body flex={1} fontSize={14} fontWeight="700" numberOfLines={1}>{sent.name}</Body>
                <Lab tone="warning">{t('addWaypoint.asked')}</Lab>
            </XStack>
            {failed ? <Body fontSize={14} fontWeight="700" tone="danger">{t('addWaypoint.withdrawFailed')}</Body> : null}
            <XStack gap={8} marginTop="auto" paddingBottom={bottom}>
                <XStack flex={1} height={48} borderRadius={14} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" opacity={isWithdrawing ? 0.6 : 1} onPress={isWithdrawing ? undefined : async () => { const r = await withdraw(sent.manifestId, sent.requestId); if (r === 'withdrawn' || r === 'queued') onWithdrawn(); else setFailed(true); }} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="add-waypoint-withdraw">
                    <Body fontSize={15} fontWeight="800">{t('addWaypoint.withdraw')}</Body>
                </XStack>
                <XStack flex={1} height={48} borderRadius={14} backgroundColor="$primary" alignItems="center" justifyContent="center" onPress={onClose} pressStyle={{ opacity: 0.8 }} accessibilityRole="button" testID="add-waypoint-done">
                    <Body fontSize={16} fontWeight="800" color="$onPrimary">{t('common.done')}</Body>
                </XStack>
            </XStack>
        </YStack>
    );
}

const styles = StyleSheet.create({
    dim: { backgroundColor: 'rgba(5,8,13,0.6)' },
    sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopLeftRadius: 26, borderTopRightRadius: 26, borderTopWidth: 1, overflow: 'hidden', shadowColor: '#000000', shadowOpacity: 0.5, shadowRadius: 18, shadowOffset: { width: 0, height: -14 }, elevation: 16 },
    search: { flex: 1, fontSize: 16, paddingVertical: 0 },
    input: { height: 48, borderRadius: 14, borderWidth: 1, fontSize: 15, paddingHorizontal: 14 },
    textArea: { minHeight: 72, borderRadius: 14, borderWidth: 1, fontSize: 15, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
});

export default AddWaypointModal;
