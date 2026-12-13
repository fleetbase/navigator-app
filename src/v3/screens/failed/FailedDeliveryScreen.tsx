/**
 * Can't deliver — design section AH: FailA (s170) with FailD (s173) and the
 * states board (s174).
 *
 * A sheet over the map; the waypoint stays visible above it. Three numbered
 * parts on one screen — why, show you tried, what happens to the parcel — each
 * ticks when done, and the button names the outcome. It replaces what the app
 * did before (an issue report, or skipping a route stop with a reason) with a
 * structured attempt the server acts on: FleetOps `POST orders/{id}/fail`.
 *
 *   - The outcomes offered depend on the reason and on the organisation's
 *     rules: refused and damaged parcels are not left anywhere, an unsafe
 *     place offers only coming back later or the depot, cash on delivery is
 *     never left, and neighbours and safe places can be turned off. What is
 *     not allowed is not shown.
 *   - Neighbour and safe place are "it's gone": a short proof step (name, house
 *     and signature; a photo of where) and the waypoint is done. Later, depot
 *     and another day move the parcel, and the route says so straight away.
 *   - When the organisation has dispatch decide (FleetOps → Settings →
 *     Navigator App), part 3 is replaced by "send to dispatch", and the attempt
 *     becomes a thread with dispatch (FailWaiting) with a countdown to the
 *     organisation's fallback. "Decide myself" brings part 3 back.
 *   - Without signal nothing is blocked: the attempt is kept on the phone and
 *     sent with signal, the route moves at once, and dispatch's thread falls
 *     straight to its fallback (try later).
 *   - Several orders at one waypoint are all ticked, one reason and outcome
 *     for all; any can be unticked.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { OrderMap, type OrderMapStop } from '../../ui/OrderMap';
import { markerKindOf } from '../../ui/RouteMap';
import { colorForId } from '../../ui/routeColors';
import { useTranslation } from '../../i18n/useTranslation';
import { useResolvedScheme } from '../../settings';
import { useDeviceLocation, useSync } from '../../shell';
import {
    useOrderRecord,
    useActiveOrders,
    useOrdersOnDay,
    useManifests,
    useManifest,
    orderStore,
    payloadOf,
    orderStops,
    currentDestination,
    displayIdOf,
    customerContactOf,
    dropoffContactOf,
    deliveryInstructionsOf,
    cashOnDeliveryOf,
    coordsOfPoint,
    haversineM,
    isOrderFinished,
    type OrderRecord,
} from '../../data';
import { placeLines } from '../../data/placeText';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { FAIL_REASONS, allowedOutcomes, awaitingAttempt, attemptsOf, useFailDelivery, type CallAttempt, type DeliveryAttempt, type FailOutcome, type FailReason, type FailRequest } from '../../data/deliveryAttempts';
import { buildDay, pickTodayManifest, type HomeDay } from '../home/homeModel';
import { Chip } from '../me/parts';
import { photoUri } from '../camera/library';
import type { PhotoCameraOptions } from '../camera/PhotoCamera';
import { SignaturePad, NO_INK, type Ink, type SignaturePadHandle } from '../proof/SignaturePad';
import { formatClock } from '../../format';
import { BoxInput, CardRow, EvidenceTile, FailIcon, FootAction, OutcomeRow, PartLabel, RoundButton, StateMessage } from './parts';
import { FailWaiting } from './FailWaiting';
import { useShade } from '../../ui/shade';

export interface FailedDeliveryScreenProps {
    orderId: string;
    /** The place id of the waypoint that failed, on an order with several; else the order's current one. */
    waypoint?: string;
    /** Pre-picked: a work order raised on the step ("Raise it and stop here" is unsafe; "Leave and come back" is try later). */
    initialReason?: FailReason;
    initialOutcome?: FailOutcome;
    /** The work order raised on the order's step, sent with the attempt as part of its evidence. */
    workOrder?: string;
    /** The driver, for the day's route (the waypoint's number, and where it moves to). */
    driverId?: string;
    /** Back to where it was opened from, nothing sent. */
    onClose: () => void;
    /** Done: back to the route or the order. */
    onDone: () => void;
    onOpenCamera?: (options: PhotoCameraOptions, onDone: (photos: string[]) => void) => void;
    /** The order's chat with dispatch ("Can't do that, reply"). */
    onOpenChat?: () => void;
    /** Injected in tests; defaults to Linking. */
    openUrl?: (url: string) => Promise<unknown>;
    /** Injected in tests. */
    now?: () => Date;
}

type Phase = 'form' | 'neighbour' | 'safe' | 'sent';
type Sent = { outcome: FailOutcome | 'dispatch'; queued: boolean; before?: number; names: string[] };

/** How close two orders' drop-offs must be to be "the same waypoint". */
const SAME_PLACE_M = 30;

export function FailedDeliveryScreen({ orderId, waypoint, initialReason, initialOutcome, workOrder, driverId, onClose, onDone, onOpenCamera, onOpenChat, openUrl = (url) => Linking.openURL(url), now = () => new Date() }: FailedDeliveryScreenProps) {
    const shade = useShade();
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const scheme = useResolvedScheme();
    const { height: windowHeight } = useWindowDimensions();
    const { isOnline } = useSync();
    const position = useDeviceLocation();
    const settings = useNavigatorSettings();
    const rules = settings.failedDelivery;
    const { order } = useOrderRecord(orderId);
    const { send, isSending } = useFailDelivery();

    /* -- The day, for the waypoint's number and where it goes ------------------ */
    const [reload, setReload] = useState(0);
    const activeOrders = useActiveOrders();
    const dayOrders = useOrdersOnDay();
    const manifests = useManifests(driverId, reload);
    const manifestId = useMemo(() => pickTodayManifest(manifests.manifests)?.id, [manifests.manifests]);
    const { manifest } = useManifest(manifestId, reload);
    const day: HomeDay = useMemo(() => buildDay({ manifest, activeOrders, dayOrders }), [manifest, activeOrders, dayOrders]);

    const payload = payloadOf(order);
    const stops = orderStops(payload);
    const failedStop = (waypoint ? stops.find((s) => s.id === waypoint) : undefined) ?? currentDestination(payload) ?? stops[stops.length - 1];
    const failedPoint = coordsOfPoint(failedStop?.location);
    const placeName = placeLines(failedStop as Record<string, unknown> | undefined).title ?? '';
    const dayWaypoint = day.waypoints.find((w) => w.orderId === orderId && !w.done && (!failedStop?.id || w.placeId === failedStop.id || w.kind === 'dropoff'));
    const waypointNumber = dayWaypoint?.number ?? (failedStop ? stops.indexOf(failedStop) + 1 : undefined);
    const lastNumber = day.waypoints.length;
    const items = (payload.entities ?? []).length;
    const trackingNumber = order ? displayIdOf(order) : '';

    /* -- Several orders at this waypoint (states F) ----------------------------- */
    const others = useMemo(() => {
        if (!failedPoint) return [] as OrderRecord[];
        const seen = new Set<string>([orderId]);
        return day.waypoints
            .filter((w) => !w.done && w.orderId && !seen.has(w.orderId) && w.kind !== 'pickup' && ((w.placeId && w.placeId === failedStop?.id) || (w.point && haversineM(w.point, failedPoint) <= SAME_PLACE_M)))
            .flatMap((w) => {
                seen.add(w.orderId!);
                const other = orderStore.get(w.orderId!);
                return other && !isOrderFinished(other) ? [other] : [];
            });
    }, [day.waypoints, failedPoint, failedStop?.id, orderId]);
    const [unticked, setUnticked] = useState<Set<string>>(new Set());
    const included = useMemo(() => [orderId, ...others.map((o) => o.id).filter((id) => !unticked.has(id))], [orderId, others, unticked]);

    /* -- What the driver says --------------------------------------------------- */
    const [reason, setReason] = useState<FailReason | undefined>(initialReason && FAIL_REASONS.includes(initialReason) ? initialReason : undefined);
    const [outcome, setOutcome] = useState<FailOutcome | undefined>(initialOutcome);
    const [calls, setCalls] = useState<CallAttempt[]>([]);
    const [photos, setPhotos] = useState<string[]>([]);
    const [note, setNote] = useState('');
    const [noteOpen, setNoteOpen] = useState(false);
    const [decideMyself, setDecideMyself] = useState(false);
    const [neighbourName, setNeighbourName] = useState('');
    const [neighbourHouse, setNeighbourHouse] = useState('');
    const [ink, setInk] = useState<Ink>(NO_INK);
    const pad = useRef<SignaturePadHandle>(null);
    const [safePhotos, setSafePhotos] = useState<string[]>([]);
    const [safePlace, setSafePlace] = useState('');
    const [phase, setPhase] = useState<Phase>('form');
    const [sent, setSent] = useState<Sent | null>(null);
    const [error, setError] = useState<string | null>(null);
    // The attempt dispatch is answering, when the driver carries out (or overrides) dispatch's answer.
    const [settling, setSettling] = useState<DeliveryAttempt | null>(null);

    const cod = !!cashOnDeliveryOf(order);
    const offered = useMemo(() => allowedOutcomes(reason, { cashOnDelivery: cod, settings }), [reason, cod, settings]);
    // A reason that takes an outcome away takes the choice with it.
    useEffect(() => {
        if (outcome && !offered.includes(outcome) && settling?.instruction?.outcome !== outcome) setOutcome(undefined);
    }, [offered, outcome, settling]);

    const contact = customerContactOf(order) ?? dropoffContactOf(order);
    const phone = contact?.phone?.replace(/\s+/g, '');
    const firstName = contact?.name?.trim().split(/\s+/)[0];
    // The organisation asks for a call first; an unsafe place skips the rule.
    const callNeeded = rules.callFirst && reason !== 'unsafe' && calls.length === 0 && !settling;
    // Dispatch decides, unless the driver chose to, or there is no signal to ask with (it falls straight to the fallback).
    const dispatchDecides = rules.dispatchDecides && !decideMyself && isOnline && !settling;

    /* -- Calling from the app --------------------------------------------------- */
    const callStarted = useRef<number | null>(null);
    useEffect(() => {
        // The phone knows a call it started, not how it ended; on Android the time away is close to its length.
        const sub = AppState.addEventListener('change', (state) => {
            if (state !== 'active' || callStarted.current == null) return;
            const seconds = Math.round((Date.now() - callStarted.current) / 1000);
            callStarted.current = null;
            if (Platform.OS !== 'android') return;
            setCalls((list) => list.map((call, index) => (index === list.length - 1 ? { ...call, duration_s: seconds } : call)));
        });
        return () => sub.remove();
    }, []);
    const call = useCallback(() => {
        if (!phone) return;
        const at = now().toISOString();
        callStarted.current = Date.now();
        setCalls((list) => [...list, { at }]);
        void openUrl(`tel:${phone}`).catch(() => undefined);
    }, [now, openUrl, phone]);

    const takePhotos = useCallback(
        (forSafePlace = false) => {
            onOpenCamera?.(
                {
                    eyebrow: forSafePlace ? t('failedDelivery.camera.safeEyebrow') : t('failedDelivery.camera.eyebrow', { number: waypointNumber ?? '' }),
                    code: trackingNumber,
                    place: placeName,
                    instruction: forSafePlace ? t('failedDelivery.camera.safeInstruction') : t('failedDelivery.camera.instruction'),
                    minimum: forSafePlace ? 1 : 0,
                    maximum: 3,
                    initialPhotos: forSafePlace ? safePhotos : photos,
                    limitOf: 'step',
                    closeLabel: t('failedDelivery.camera.close'),
                },
                (taken) => (forSafePlace ? setSafePhotos(taken) : setPhotos(taken))
            );
        },
        [onOpenCamera, photos, placeName, safePhotos, t, trackingNumber, waypointNumber]
    );

    /* -- Sending ----------------------------------------------------------------- */
    const recordedAt = useRef(now().toISOString());
    const evidence = (): FailRequest => ({
        reason,
        note: note.trim() || undefined,
        calls,
        photos,
        occurred_at: recordedAt.current,
        ...(workOrder ? { work_order: workOrder } : {}),
        ...(position ? { latitude: position.latitude, longitude: position.longitude } : {}),
    });

    /*
     * Busy from the tap until the last order's answer (or its queued ack), the
     * signature read included: `isSending` drops between the orders of a
     * waypoint with several, and a second tap before the first render would
     * send the attempt twice.
     */
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const submit = useCallback(
        async (chosen: FailOutcome | 'dispatch', details: Partial<FailRequest> = {}) => {
            busyRef.current = true;
            setBusy(true);
            try {
                await submitNow(chosen, details);
            } finally {
                busyRef.current = false;
                setBusy(false);
            }
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [order, orderId, included, send, settling, waypoint, waypointNumber, reason, note, calls, photos, position]
    );
    const submitNow = async (chosen: FailOutcome | 'dispatch', details: Partial<FailRequest> = {}) => {
        if (!order) return;
        setError(null);
        const before = waypointNumber;
        const ids = settling ? [orderId] : included;
        const names: string[] = [];
        let queued = false;
        for (const id of ids) {
            const target = orderStore.get(id) ?? (id === orderId ? order : undefined);
            const body: FailRequest = settling
                ? { attempt: settling.id, outcome: chosen as FailOutcome, ...details }
                : {
                      ...evidence(),
                      ...(chosen === 'dispatch' ? { ask_dispatch: true } : { outcome: chosen }),
                      // The waypoint, on an order with several: the one that failed here.
                      ...(id === orderId && waypoint ? { waypoint } : {}),
                      ...details,
                  };
            const result = await send(id, body);
            if (result.outcome === 'failed') {
                setError(result.message);
                return;
            }
            if (result.outcome === 'queued') queued = true;
            if (target) names.push(displayIdOf(target));
        }
        setReload((n) => n + 1);
        // Sent to dispatch: the thread with dispatch takes over (idea D). Queued, it fell straight to trying later.
        if (chosen === 'dispatch' && !queued) {
            setPhase('form');
            return;
        }
        setSent({ outcome: chosen, queued, before, names });
        setPhase('sent');
    };

    const proceed = () => {
        if (busyRef.current) return;
        if (dispatchDecides) return void submit('dispatch');
        if (!outcome) return;
        if (outcome === 'neighbour') return setPhase('neighbour');
        if (outcome === 'safe_place') return setPhase('safe');
        void submit(outcome);
    };

    const leaveWithNeighbour = async () => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        let signature: string | null | undefined = null;
        try {
            signature = ink.strokes.length ? await pad.current?.read() : null;
        } catch {
            signature = null;
        }
        void submit('neighbour', { neighbour_name: neighbourName.trim(), neighbour_house: neighbourHouse.trim(), ...(signature ? { signature } : {}) });
    };
    const leaveInSafePlace = () => {
        if (busyRef.current) return;
        void submit('safe_place', { safe_place: safePlace.trim() || undefined, safe_place_photos: safePhotos });
    };

    /* -- An attempt already waiting for dispatch: the thread (idea D) ------------ */
    const waiting = awaitingAttempt(order);
    /*
     * The thread stays on screen once it has been seen, so dispatch's answer (or
     * the fallback) is read there rather than the screen falling back to an
     * empty form when the attempt stops waiting.
     */
    const threadId = useRef<string | undefined>(undefined);
    if (waiting && !waiting.reschedule_asked) threadId.current = waiting.id;
    const threadAttempt = threadId.current ? attemptsOf(order).find((a) => a.id === threadId.current) : undefined;
    const showThread = !!threadAttempt && !settling && phase === 'form';

    /* -- Layout: the map behind, the sheet from just under the top ----------------- */
    const sheetTop = Math.max(insets.top, 16) + 48;
    const mapStops = useMemo<OrderMapStop[]>(() => {
        let n = 0;
        return stops.flatMap((stop, index) => {
            const point = coordsOfPoint(stop.location);
            return point ? [{ id: stop.id ?? String(index), point, sequence: index + 1, kind: markerKindOf(stop.type), ...(stop.type === 'waypoint' ? { number: ++n } : {}), name: placeLines(stop as Record<string, unknown>).title }] : [];
        });
    }, [stops]);

    if (!order) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={16} paddingTop={sheetTop} gap={12} testID="fail-loading">
                <Skeleton height={80} />
                <Skeleton height={200} />
            </YStack>
        );
    }

    if (showThread && threadAttempt) {
        const waitingAttempt = threadAttempt;
        return (
            <FailWaiting
                order={order}
                attempt={waitingAttempt}
                waypointNumber={waypointNumber}
                decideMinutes={rules.decideMinutes}
                onBack={onClose}
                onDriveOn={onDone}
                onDecideMyself={() => {
                    setSettling(waitingAttempt);
                    setReason(waitingAttempt.reason);
                    setDecideMyself(true);
                }}
                onFollowInstruction={(instruction) => {
                    setSettling(waitingAttempt);
                    setReason(waitingAttempt.reason);
                    setOutcome(instruction);
                    if (instruction === 'neighbour') setPhase('neighbour');
                    else if (instruction === 'safe_place') setPhase('safe');
                }}
                onReply={onOpenChat}
                now={now}
            />
        );
    }

    const reasonDone = !!reason;
    const triedDone = calls.length > 0 || photos.length > 0 || !!note.trim();
    const outcomeLabel = (o: FailOutcome) => t(`failedDelivery.outcome.${o}`);
    const outcomeDetail = (o: FailOutcome): string | undefined => {
        switch (o) {
            case 'try_later':
                return waypointNumber && lastNumber > waypointNumber ? t('failedDelivery.outcome.tryLaterDetail', { number: waypointNumber, last: lastNumber }) : t('failedDelivery.outcome.tryLaterDetailPlain');
            case 'neighbour':
                return t('failedDelivery.outcome.neighbourDetail');
            case 'safe_place':
                return t('failedDelivery.outcome.safePlaceDetail');
            case 'depot': {
                const depot = placeLines(((payload as Record<string, unknown>).return ?? payload.pickup) as Record<string, unknown> | undefined).title;
                return depot ? t('failedDelivery.outcome.depotDetail', { depot }) : t('failedDelivery.outcome.depotDetailPlain');
            }
            case 'reschedule':
                return t('failedDelivery.outcome.rescheduleDetail');
        }
    };
    const buttonLabel = callNeeded
        ? t('failedDelivery.callFirst.button')
        : dispatchDecides
          ? t('failedDelivery.action.dispatch')
          : outcome
            ? t(`failedDelivery.action.${outcome}`)
            : t('failedDelivery.action.choose');
    const buttonOff = !reason || callNeeded || (!dispatchDecides && !outcome);

    /* -- The sheet's body for each phase ------------------------------------------ */
    let body: React.ReactNode;
    let foot: React.ReactNode;
    if (phase === 'sent' && sent) {
        ({ body, foot } = sentView());
    } else if (phase === 'neighbour') {
        const street = placeLines(failedStop as Record<string, unknown> | undefined).address ?? placeName;
        body = (
            <YStack gap={10} testID="fail-neighbour">
                <XStack gap={8}>
                    <BoxInput flex={2} label={t('failedDelivery.neighbour.name')} value={neighbourName} onChangeText={setNeighbourName} testID="fail-neighbour-name" />
                    <BoxInput flex={1} label={t('failedDelivery.neighbour.house')} value={neighbourHouse} onChangeText={setNeighbourHouse} keyboardType="numbers-and-punctuation" autoCapitalize="none" focused={!!neighbourName && !neighbourHouse} testID="fail-neighbour-house" />
                </XStack>
                {street ? <BoxInput label={t('failedDelivery.neighbour.street')} value={t('failedDelivery.neighbour.sameStreet', { street })} readOnly /> : null}
                <YStack height={150} borderRadius={16} overflow="hidden" borderWidth={1} borderColor="$border" backgroundColor="$surface">
                    <SignaturePad
                        ref={pad}
                        ink={ink}
                        onInk={setInk}
                        variant="upright"
                        hint={neighbourName.trim() ? t('failedDelivery.neighbour.signatureOf', { name: neighbourName.trim() }) : t('failedDelivery.neighbour.signature')}
                        label={t('failedDelivery.neighbour.signature')}
                        testID="fail-neighbour-signature"
                    />
                </YStack>
                <Body fontSize={14} lineHeight={19} tone="secondary">
                    {t('failedDelivery.neighbour.note')}
                </Body>
            </YStack>
        );
        const ready = !!neighbourName.trim() && !!neighbourHouse.trim() && ink.strokes.length > 0;
        foot = (
            <FootAction
                height={52}
                label={ready ? t('failedDelivery.neighbour.done', { house: neighbourHouse.trim() }) : t('failedDelivery.neighbour.needed')}
                off={!ready}
                busy={busy || isSending}
                onPress={() => void leaveWithNeighbour()}
                testID="fail-neighbour-done"
            />
        );
    } else if (phase === 'safe') {
        const said = deliveryInstructionsOf(order)?.trim();
        body = (
            <YStack gap={10} testID="fail-safe-place">
                {said ? <StateMessage tone="neutral" title={t('failedDelivery.safe.customerSaid')} body={`"${said}"`} /> : null}
                <XStack gap={12} alignItems="center">
                    <YStack
                        width={96}
                        height={96}
                        borderRadius={14}
                        overflow="hidden"
                        backgroundColor="$surfaceRaised"
                        borderWidth={safePhotos.length ? 0 : 1.5}
                        borderStyle="dashed"
                        borderColor="$textMuted"
                        alignItems="center"
                        justifyContent="center"
                        onPress={() => takePhotos(true)}
                        pressStyle={{ opacity: 0.7 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('failedDelivery.safe.photo')}
                        testID="fail-safe-photo"
                    >
                        {safePhotos.length ? (
                            <Image source={{ uri: photoUri(safePhotos[0]) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
                        ) : (
                            <FailIcon name="camera" size={24} color={theme.textSecondary?.val as string} />
                        )}
                    </YStack>
                    <YStack flex={1} minWidth={0} gap={6}>
                        <BoxInput label={t('failedDelivery.safe.where')} value={safePlace} onChangeText={setSafePlace} placeholder={t('failedDelivery.safe.wherePlaceholder')} autoCapitalize="sentences" testID="fail-safe-where" />
                    </YStack>
                </XStack>
                <Body fontSize={14} lineHeight={19} tone="secondary">
                    {t('failedDelivery.safe.note')}
                </Body>
            </YStack>
        );
        foot = <FootAction height={52} label={safePhotos.length ? t('failedDelivery.safe.done') : t('failedDelivery.safe.photoFirst')} off={!safePhotos.length} busy={busy || isSending} onPress={leaveInSafePlace} testID="fail-safe-done" />;
    } else {
        body = formView();
        foot = <FootAction label={buttonLabel} off={buttonOff} busy={busy || isSending} onPress={proceed} testID="fail-submit" />;
    }

    const eyebrow =
        phase === 'neighbour'
            ? t('failedDelivery.neighbour.eyebrow')
            : phase === 'safe'
              ? t('failedDelivery.safe.eyebrow')
              : waypointNumber
                ? t('failedDelivery.eyebrow', { number: waypointNumber })
                : t('failedDelivery.eyebrowPlain');

    return (
        <YStack flex={1} backgroundColor="$mapBackground" testID="failed-delivery">
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} pointerEvents="none">
                <OrderMap
                    stops={mapStops}
                    activeStopId={failedStop?.id}
                    routeColor={colorForId(order.id)}
                    position={position}
                    dark={scheme !== 'light' && scheme !== 'sunlight'}
                    fill
                    // Only the strip above the sheet shows: the waypoint is framed there.
                    padding={{ top: Math.max(insets.top, 8), bottom: Math.max(0, windowHeight - sheetTop) }}
                />
            </View>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, paddingTop: sheetTop }}>
                <YStack
                    flex={1}
                    backgroundColor="$background"
                    borderTopLeftRadius={26}
                    borderTopRightRadius={26}
                    borderTopWidth={1}
                    borderColor="$border"
                    shadowColor="$shadowColor"
                    shadowOpacity={shade(0.5)}
                    shadowRadius={36}
                    shadowOffset={{ width: 0, height: -14 }}
                    testID="fail-sheet"
                >
                    <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} />
                    <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={12}>
                        <YStack flex={1} minWidth={0} gap={2}>
                            <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} color="$dangerText" numberOfLines={1} testID="fail-eyebrow">
                                {eyebrow.toUpperCase()}
                            </Body>
                            <Body fontSize={20} lineHeight={25} fontWeight="800" numberOfLines={1} accessibilityRole="header" testID="fail-title">
                                {phase === 'neighbour' || phase === 'safe' ? placeName || trackingNumber : placeName || trackingNumber}
                            </Body>
                            <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                                {[trackingNumber, items ? t('failedDelivery.items', { count: items }) : undefined].filter(Boolean).join(' · ')}
                            </Body>
                        </YStack>
                        <RoundButton
                            icon={phase === 'neighbour' || phase === 'safe' ? 'back' : 'close'}
                            label={phase === 'neighbour' || phase === 'safe' ? t('common.back') : t('common.close')}
                            onPress={phase === 'neighbour' || phase === 'safe' ? () => setPhase('form') : phase === 'sent' ? onDone : onClose}
                            testID="fail-close"
                        />
                    </XStack>
                    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 16, gap: 12 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                        {error ? <StateMessage tone="warning" icon="blocked" title={t('failedDelivery.failed')} body={error} testID="fail-error" /> : null}
                        {body}
                    </ScrollView>
                    <XStack gap={8} paddingHorizontal={16} paddingTop={8} paddingBottom={Math.max(insets.bottom, 12) + 4}>
                        {foot}
                    </XStack>
                </YStack>
            </KeyboardAvoidingView>
        </YStack>
    );

    /* -- Idea A's three parts ---------------------------------------------------------- */
    function formView() {
        const callLine = calls.length
            ? t('failedDelivery.tried.calls', {
                  calls: calls.map((c) => (c.duration_s != null ? `${formatClock(c.at)} (${Math.floor(c.duration_s / 60)}:${String(c.duration_s % 60).padStart(2, '0')})` : formatClock(c.at))).join(' · '),
              })
            : undefined;
        const distance = position && failedPoint ? Math.round(haversineM(position, failedPoint)) : undefined;
        const sentWith = t(distance != null ? 'failedDelivery.tried.sentWithNear' : 'failedDelivery.tried.sentWith', { time: formatClock(recordedAt.current), metres: distance });
        return (
            <YStack gap={12} testID="fail-form">
                {settling ? <StateMessage tone="brand" icon="chat" title={t('failedDelivery.thread.decideTitle')} body={t('failedDelivery.thread.decideBody')} /> : null}

                {others.length && !settling ? (
                    <YStack gap={8} testID="fail-orders-here">
                        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                            {t('failedDelivery.here.title', { count: others.length + 1 })}
                        </Body>
                        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                            {[order, ...others].map((o, index) => {
                                const on = o!.id === orderId || !unticked.has(o!.id);
                                return (
                                    <CardRow
                                        key={o!.id}
                                        first={index === 0}
                                        onPress={o!.id === orderId ? undefined : () => setUnticked((set) => {
                                            const next = new Set(set);
                                            if (next.has(o!.id)) next.delete(o!.id);
                                            else next.add(o!.id);
                                            return next;
                                        })}
                                        left={
                                            <Body fontFamily="$mono" fontSize={14} fontWeight="600" numberOfLines={1} flexShrink={1}>
                                                {displayIdOf(o!)}
                                            </Body>
                                        }
                                        right={
                                            <Body fontSize={14} fontWeight="800" color={on ? '$dangerText' : '$textSecondary'} numberOfLines={1}>
                                                {on ? t('failedDelivery.here.cant') : t('failedDelivery.here.anyway')}
                                            </Body>
                                        }
                                        testID={`fail-order-${o!.id}`}
                                    />
                                );
                            })}
                        </YStack>
                        <Body fontSize={12} lineHeight={16} tone="secondary">
                            {t('failedDelivery.here.note')}
                        </Body>
                    </YStack>
                ) : null}

                {!settling ? (
                    <>
                        <PartLabel number={1} done={reasonDone} testID="fail-part-why">
                            {t('failedDelivery.part.why')}
                        </PartLabel>
                        <XStack flexWrap="wrap" gap={6} accessibilityRole="radiogroup" accessibilityLabel={t('failedDelivery.part.why')} testID="fail-reasons">
                            {FAIL_REASONS.map((r) => (
                                <Chip key={r} label={t(`failedDelivery.reason.${r}`)} selected={reason === r} onPress={() => setReason(r)} testID={`fail-reason-${r}`} />
                            ))}
                        </XStack>

                        <PartLabel number={2} done={triedDone && !callNeeded} testID="fail-part-tried">
                            {t('failedDelivery.part.tried')}
                        </PartLabel>
                        {rules.callFirst && reason !== 'unsafe' ? (
                            <StateMessage
                                tone={calls.length ? 'neutral' : 'warning'}
                                icon="phone"
                                title={firstName ? t('failedDelivery.callFirst.title', { name: firstName }) : t('failedDelivery.callFirst.titlePlain')}
                                body={t('failedDelivery.callFirst.body')}
                                testID="fail-call-first"
                            />
                        ) : null}
                        <XStack gap={8}>
                            <EvidenceTile
                                icon="phone"
                                label={calls.length ? t('failedDelivery.tried.called', { count: calls.length }) : t('failedDelivery.tried.call')}
                                done={calls.length > 0}
                                onPress={phone ? call : undefined}
                                testID="fail-call"
                            />
                            <EvidenceTile icon="camera" label={photos.length ? t('failedDelivery.tried.photos', { count: photos.length }) : t('failedDelivery.tried.photo')} done={photos.length > 0} onPress={onOpenCamera ? () => takePhotos(false) : undefined} testID="fail-photo" />
                            <EvidenceTile icon="pencil" label={note.trim() ? t('failedDelivery.tried.noted') : t('failedDelivery.tried.note')} done={!!note.trim()} onPress={() => setNoteOpen((open) => !open)} testID="fail-note" />
                        </XStack>
                        <Body fontSize={12} lineHeight={16} tone="secondary" tabular marginTop={-4} testID="fail-tried-line">
                            {[callLine, sentWith, workOrder ? t('failedDelivery.tried.workOrder', { id: workOrder }) : undefined].filter(Boolean).join(' ')}
                        </Body>
                        {noteOpen ? (
                            <BoxInput label={t('failedDelivery.tried.noteLabel')} value={note} onChangeText={setNote} placeholder={t('failedDelivery.tried.notePlaceholder')} autoCapitalize="sentences" testID="fail-note-input" />
                        ) : null}
                    </>
                ) : null}

                {dispatchDecides ? (
                    <StateMessage tone="neutral" icon="chat" title={t('failedDelivery.dispatch.title')} body={t('failedDelivery.dispatch.body', { minutes: rules.decideMinutes })} testID="fail-dispatch-decides" />
                ) : (
                    <>
                        <PartLabel number={settling ? 1 : 3} done={!!outcome} testID="fail-part-outcome">
                            {t('failedDelivery.part.outcome')}
                        </PartLabel>
                        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" accessibilityRole="radiogroup" accessibilityLabel={t('failedDelivery.part.outcome')} testID="fail-outcomes">
                            {offered.map((o, index) => (
                                <OutcomeRow key={o} first={index === 0} title={outcomeLabel(o)} detail={outcomeDetail(o)} selected={outcome === o} onPress={() => setOutcome(o)} testID={`fail-outcome-${o}`} />
                            ))}
                        </YStack>
                        {!isOnline && outcome && (outcome === 'depot' || outcome === 'reschedule') ? (
                            <Body fontSize={13} lineHeight={18} tone="secondary" testID="fail-waits-for-signal">
                                {t('failedDelivery.offline.waits')}
                            </Body>
                        ) : null}
                    </>
                )}
            </YStack>
        );
    }

    /* -- After: route updated, saved on phone, left (states B and E) ------------------- */
    function sentView(): { body: React.ReactNode; foot: React.ReactNode } {
        const s = sent!;
        const after = day.waypoints.find((w) => w.orderId === orderId && !w.done && w.attempt);
        const nextUp = day.next;
        const depotRow = day.waypoints.find((w) => w.orderId === orderId && w.returning);
        let message: React.ReactNode;
        if (s.queued) {
            message = (
                <StateMessage
                    tone="neutral"
                    icon="device"
                    title={t('failedDelivery.saved.title')}
                    body={s.outcome === 'depot' || s.outcome === 'reschedule' ? t('failedDelivery.saved.bodyWaits') : s.outcome === 'neighbour' || s.outcome === 'safe_place' ? t('failedDelivery.saved.bodyLeft') : t('failedDelivery.saved.body', { number: s.before ?? '' })}
                    testID="fail-saved"
                />
            );
        } else if (s.outcome === 'dispatch') {
            message = <StateMessage tone="brand" icon="chat" title={t('failedDelivery.dispatch.sentTitle')} body={t('failedDelivery.dispatch.sentBody', { minutes: rules.decideMinutes })} testID="fail-sent-dispatch" />;
        } else if (s.outcome === 'neighbour') {
            message = <StateMessage tone="success" title={t('failedDelivery.done.neighbour', { name: neighbourName.trim(), house: neighbourHouse.trim() })} body={t('failedDelivery.done.neighbourBody')} testID="fail-left" />;
        } else if (s.outcome === 'safe_place') {
            message = <StateMessage tone="success" title={t('failedDelivery.done.safePlace')} body={safePlace.trim() || undefined} testID="fail-left" />;
        } else if (s.outcome === 'reschedule') {
            message = <StateMessage tone="neutral" icon="chat" title={t('failedDelivery.done.rescheduleTitle')} body={t('failedDelivery.done.rescheduleBody')} testID="fail-reschedule" />;
        } else {
            const parts = [
                after && s.before ? t('failedDelivery.done.movedTo', { from: s.before, to: after.number }) : t('failedDelivery.done.moved'),
                depotRow ? t('failedDelivery.done.depotAdded', { depot: depotRow.name ?? '', count: items || 1 }) : undefined,
            ].filter(Boolean);
            message = <StateMessage tone="success" title={t('failedDelivery.done.routeUpdated')} body={parts.join(' ')} testID="fail-route-updated" />;
        }
        const rows = [nextUp && nextUp.orderId !== orderId ? { w: nextUp, label: t('failedDelivery.done.next'), tag: undefined } : undefined, after ? { w: after, label: t('failedDelivery.done.tryAgain'), tag: t('failedDelivery.done.attempt', { count: after.attempt }) } : undefined, depotRow ? { w: depotRow, label: t('failedDelivery.done.return'), tag: undefined } : undefined].filter(
            (r): r is { w: NonNullable<typeof nextUp>; label: string; tag: string | undefined } => !!r
        );
        const body = (
            <YStack gap={10} testID="fail-sent">
                {message}
                {s.names.length > 1 ? (
                    <Body fontSize={13} lineHeight={18} tone="secondary" fontFamily="$mono">
                        {s.names.join(' · ')}
                    </Body>
                ) : null}
                {rows.length && s.outcome !== 'neighbour' && s.outcome !== 'safe_place' ? (
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" paddingHorizontal={14} testID="fail-route-rows">
                        {rows.map(({ w, label, tag }, index) => (
                            <XStack key={w.key} height={40} alignItems="center" gap={10} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border">
                                <YStack
                                    width={24}
                                    height={24}
                                    borderRadius={w.returning ? 6 : 12}
                                    borderWidth={2}
                                    borderColor="$white"
                                    alignItems="center"
                                    justifyContent="center"
                                    backgroundColor={w.returning ? '$textMuted' : tag ? '$warning' : '$stopDropoff'}
                                >
                                    <Body fontSize={11} lineHeight={13} fontWeight="800" color="$white">
                                        {w.returning ? 'D' : String(w.number)}
                                    </Body>
                                </YStack>
                                <Body flex={1} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                    {`${w.name ?? w.address ?? ''} · ${label}`}
                                </Body>
                                {tag ? (
                                    <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} color="$warningText">
                                        {tag.toUpperCase()}
                                    </Body>
                                ) : w.returning && w.trackingNumber ? (
                                    <Body fontFamily="$mono" fontSize={11} tone="secondary">
                                        {w.trackingNumber}
                                    </Body>
                                ) : null}
                            </XStack>
                        ))}
                    </YStack>
                ) : null}
            </YStack>
        );
        return { body, foot: <FootAction height={52} label={t('failedDelivery.done.ok')} onPress={onDone} testID="fail-done" /> };
    }
}

export default FailedDeliveryScreen;
