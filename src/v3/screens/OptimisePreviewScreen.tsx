/**
 * Optimise my route — one modal over Route's map (round 3, section BA: s249–s252).
 *
 *   - s249 Optimising: the map keeps the day's route behind the sheet. At once the phone's
 *     own straight-line order fills the list, labelled a first guess and drawn dashed; the
 *     card names the server's steps as it reports them (road times between N places, the
 *     best order with the engine's name, windows and the shift end), with a seconds counter
 *     and a bar that moves a step at a time. Cancel keeps your order.
 *   - s250 The result: the saving strip (distance and time, finish before and after, how
 *     many moved), the road of the new order on the map, and the rows, which the driver can
 *     hold and drag (Route's own RouteReorder drag) where the organisation lets drivers
 *     reorder: the gap says the number it becomes and what it costs the day, each row its
 *     change, the pill the day's finish and windows. No saving shows in grey, with Done.
 *   - s251 Hold Optimise (`choose`): the scope sheet first (ScopeSheet).
 *   - s252 The states: no signal (a straight-line estimate), locks, a late window (Meet every
 *     window / Use it anyway), dispatch changed it meanwhile, over 50, approval, saved on the
 *     phone, an error.
 *
 * The proposal is the server's dry run (`useOptimiseRun`); nothing is stored until Use this
 * route, which sends the order with the revision it was made against (`POST sequence`): as
 * the optimiser's when untouched, as the driver's own change once a row was moved.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LayoutAnimation, StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from '../ui/Scroll';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body, Micro } from '../ui/Text';
import { Button } from '../ui/Button';
import { useTranslation } from '../i18n/useTranslation';
import { useSync, useDeviceLocation } from '../shell';
import { useManifest, useResequence, isStopDone, coordsOfStop, haversineM, type LatLng, type ManifestStopRecord } from '../data';
import { useNavigatorSettings } from '../data/useNavigatorSettings';
import { useOptimiseRun, type OptimiseRunOptions } from '../data/useOptimiseRun';
import { lockedByOf, rankOf } from '../data/useRouteReorder';
import { useRouteNotice } from '../realtime/routeChanges';
import { colorForId, describeWaypoint, type WaypointMarkerKind } from '../ui/routeColors';
import { formatClock, formatMeters } from '../format';
import { useSettings } from '../settings';
import { orderStore } from '../data/orderStore';
import { fromManifest } from './jobs/model';
import { RouteReorderList, type ReorderRowExtras } from './jobs/RouteReorder';
import { Glyph } from './jobs/parts';
import { OptimiseMap, type OptimiseMapMode } from './optimise/OptimiseMap';
import { ScopeSheet, type ScopeChoice } from './optimise/ScopeSheet';
import { firstGuess, heldIds, lineLengthM, simulate } from './optimise/plan';
import { DayPill, DropGap, GuessRow, ListLabel, ProgressCard, ResultRow, RowMark, SavingStrip, StateMessage, type ProgressStep } from './optimise/parts';
import { useShade } from '../ui/shade';

export interface OptimisePreviewScreenProps {
    manifestId: string;
    /** Opened by holding Optimise: choose what to optimise first (s251). */
    choose?: boolean;
    onDone?: () => void;
}

type T = (key: string, options?: Record<string, unknown>) => string;

/** The server caps a run at this many waypoints (ManifestSequencer::MAX_STOPS). */
const MAX_STOPS = 50;

const MIN = 60_000;

function nameOf(stop: ManifestStopRecord | undefined, t: T): string {
    if (!stop) return '—';
    return (stop.place?.name as string | undefined) ?? (stop.label as string | undefined) ?? stop.place?.address ?? t('jobs.kind.waypoint');
}

function kindOf(stop: ManifestStopRecord): WaypointMarkerKind | undefined {
    const role = stop.role ?? stop.type;
    if (role === 'pickup' || role === 'dropoff' || role === 'return') return role;
    return stop.order?.id ? 'waypoint' : undefined;
}

const secondsText = (ms?: number) => (ms == null ? undefined : `${Math.max(0.1, ms / 1000).toFixed(1)} s`);
const minutes = (ms: number) => Math.round(ms / MIN);
const signedMin = (ms: number, t: T) => {
    const m = minutes(ms);
    return m === 0 ? t('optimiseFlow.noChange') : t('optimiseFlow.minutesSigned', { sign: m > 0 ? '+' : '−', count: Math.abs(m) });
};

export function OptimisePreviewScreen({ manifestId, choose, onDone }: OptimisePreviewScreenProps) {
    const shade = useShade();
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const { units } = useSettings();
    const { isOnline } = useSync();
    const position = useDeviceLocation();
    const { allowDriverReorder } = useNavigatorSettings();
    const { manifest, stops, revision, isLoading } = useManifest(manifestId);
    const runner = useOptimiseRun(manifestId);
    const { resequence, isSaving } = useResequence(manifestId);
    const routeNotice = useRouteNotice(manifestId);

    const [view, setView] = useState<'scope' | 'run'>(choose ? 'scope' : 'run');
    const [choice, setChoice] = useState<ScopeChoice | null>(null);
    const [overLimitOk, setOverLimitOk] = useState(false);
    const [estimateOnly, setEstimateOnly] = useState(false);
    const [notice, setNotice] = useState<'conflict' | 'pending' | 'queued' | 'failed' | null>(null);
    /** The driver's own order of the waypoints still to do, after a drag. */
    const [draft, setDraft] = useState<string[] | null>(null);
    const [preview, setPreview] = useState<{ keys: string[]; held: string } | null>(null);
    const [dragging, setDragging] = useState(false);
    const [toast, setToast] = useState<string | null>(null);

    const doneCount = stops.filter(isStopDone).length;
    const pending = useMemo(() => stops.filter((s) => !isStopDone(s)), [stops]);
    const arrived = stops.some((s) => s.status === 'arrived');
    const stopById = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);
    const overLimit = pending.length > MAX_STOPS && !overLimitOk && !choice;

    /* -- The phone's first guess (s249) ------------------------------------------------------ */

    // Worked out from where the driver was when the modal opened, not on every position tick.
    const startPoint = useRef(position);
    if (!startPoint.current && position) startPoint.current = position;
    const guess = useMemo(() => {
        const begun = Date.now();
        const held = heldIds(stops, { keepNext: true, scope: choice?.scope ?? { type: 'all' } });
        const order = firstGuess(stops, held, startPoint.current);
        return { order, ms: Date.now() - begun, beforeM: lineLengthM(stops, startPoint.current), afterM: lineLengthM(order, startPoint.current) };
    }, [choice, stops]);

    /* -- Running ------------------------------------------------------------------------------ */

    const options = useCallback(
        (over?: Partial<OptimiseRunOptions>): OptimiseRunOptions => ({
            aim: choice?.aim ?? 'time',
            scope: choice?.scope ?? { type: 'all' },
            endAtDepot: choice?.endAtDepot ?? null,
            from: position,
            ...over,
        }),
        [choice, position]
    );
    const start = useCallback(
        (over?: Partial<OptimiseRunOptions>) => {
            setDraft(null);
            setPreview(null);
            setNotice(null);
            setEstimateOnly(false);
            void runner.run(options(over));
        },
        [options, runner]
    );
    const asked = useRef(false);
    const enough = pending.length - (arrived ? 1 : 0) >= 2 && pending.length >= 3;
    useEffect(() => {
        if (view !== 'run' || asked.current || !manifest || !isOnline || !enough || overLimit) return;
        asked.current = true;
        start();
    }, [enough, isOnline, manifest, overLimit, start, view]);
    useEffect(() => {
        // Signal back: the estimate is replaced by the server's answer before anything can change.
        if (!isOnline && runner.state !== 'done') asked.current = false;
    }, [isOnline, runner.state]);
    useEffect(() => {
        if (runner.appliedByServer) onDone?.();
    }, [onDone, runner.appliedByServer]);

    // The seconds counter.
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (runner.state !== 'running') return;
        const id = setInterval(() => setNow(Date.now()), 250);
        return () => clearInterval(id);
    }, [runner.state]);
    // When the server said it started solving, for the bar's honest bound (the solver's time limit).
    const solveSince = useRef<number | null>(null);
    useEffect(() => {
        if (runner.progress?.phase === 'solve' && solveSince.current == null) solveSince.current = Date.now();
        if (runner.progress?.phase !== 'solve') solveSince.current = null;
    }, [runner.progress?.phase]);

    const proposal = runner.proposal;
    const stale = Boolean(proposal && typeof revision === 'number' && revision > proposal.revision && notice !== 'pending' && notice !== 'queued');
    useEffect(() => {
        // Dispatch changed the route under a drag: the drag is dropped.
        if (stale) {
            setDraft(null);
            setPreview(null);
        }
    }, [stale]);
    useEffect(() => {
        if (!toast) return;
        const id = setTimeout(() => setToast(null), 3500);
        return () => clearTimeout(id);
    }, [toast]);

    const close = useCallback(() => {
        runner.cancel();
        onDone?.();
    }, [onDone, runner]);

    /* -- The result's order and its figures (s250) ------------------------------------------- */

    const proposedOrder = useMemo(() => (proposal ? proposal.stops.map((s) => s.id) : []), [proposal]);
    const pendingOrder = useMemo(() => proposedOrder.filter((id) => stopById.get(id) && !isStopDone(stopById.get(id) as ManifestStopRecord)), [proposedOrder, stopById]);
    const baseOrder = draft ?? pendingOrder;
    const shownOrder = preview?.keys ?? baseOrder;
    const propSim = useMemo(() => simulate(pendingOrder, proposal), [pendingOrder, proposal]);
    const baseSim = useMemo(() => (draft ? simulate(draft, proposal) : propSim), [draft, proposal, propSim]);
    const shownSim = useMemo(() => (preview ? simulate(preview.keys, proposal) : baseSim), [baseSim, preview, proposal]);
    const proposedEta = useMemo(() => new Map((proposal?.stops ?? []).map((s) => [s.id, s.eta ? Date.parse(s.eta) : NaN])), [proposal]);
    /** A row's arrival in the order shown: the server's for its order, moved by what the matrix says the change costs. */
    const etaOf = useCallback(
        (id: string, sim = shownSim) => {
            const base = proposedEta.get(id);
            if (base == null || !Number.isFinite(base)) return undefined;
            if (!sim || !propSim) return base;
            const a = sim.eta.get(id);
            const b = propSim.eta.get(id);
            return a != null && b != null ? base + (a - b) : base;
        },
        [propSim, proposedEta, shownSim]
    );
    const finishOf = (sim: typeof propSim) => {
        const base = proposal?.after?.finish_at ? Date.parse(proposal.after.finish_at) : NaN;
        if (!Number.isFinite(base)) return undefined;
        return sim && propSim ? base + (sim.finish - propSim.finish) : base;
    };

    const finishBefore = proposal?.before?.finish_at ? Date.parse(proposal.before.finish_at) : undefined;
    const finishShown = finishOf(shownSim);
    const driveDeltaS = (() => {
        if (proposal?.before?.duration_s == null || proposal.after?.duration_s == null) return undefined;
        const extra = baseSim && propSim ? (baseSim.finish - propSim.finish) / 1000 : 0;
        return proposal.after.duration_s - proposal.before.duration_s + extra;
    })();
    const distDeltaM = (() => {
        if (proposal?.before?.distance_m == null || proposal.after?.distance_m == null) return undefined;
        const extra = baseSim && propSim ? baseSim.distanceM - propSim.distanceM : 0;
        return proposal.after.distance_m - proposal.before.distance_m + extra;
    })();
    const fromSeq = useMemo(() => new Map((proposal?.stops ?? []).map((s) => [s.id, s.from_sequence ?? s.to_sequence])), [proposal]);
    const firstSeq = doneCount + 1;
    const movedCount = baseOrder.filter((id, i) => fromSeq.get(id) !== firstSeq + i).length;
    const lateShown = useMemo(() => {
        const late = new Set<string>();
        for (const s of proposal?.stops ?? []) {
            const eta = etaOf(s.id);
            const closes = s.window_end ? Date.parse(s.window_end) : NaN;
            if (eta != null && Number.isFinite(closes) && eta > closes) late.add(s.id);
        }
        return late;
    }, [etaOf, proposal]);

    /* -- Use it ---------------------------------------------------------------------------------- */

    const using = useRef(false);
    const use = useCallback(async () => {
        if (!proposal || using.current) return;
        using.current = true;
        setNotice(null);
        // Done and arrived first as the server has them, then the waypoints in the order shown.
        const front = proposedOrder.filter((id) => !baseOrder.includes(id));
        const outcome = await resequence({
            stopIds: [...front, ...baseOrder],
            revision: proposal.revision ?? revision ?? 0,
            source: draft ? 'manual' : 'optimise',
            proposalToken: draft ? undefined : proposal.proposal_token,
            from: position,
        }).finally(() => {
            using.current = false;
        });
        if (outcome === 'applied') onDone?.();
        else setNotice(outcome === 'queued' ? 'queued' : outcome === 'pending' ? 'pending' : outcome === 'conflict' ? 'conflict' : 'failed');
    }, [baseOrder, draft, onDone, position, proposal, proposedOrder, resequence, revision]);

    /* -- The drag: Route's own, on rows of this modal ------------------------------------------- */

    const held = useMemo(() => new Set((proposal?.stops ?? []).filter((s) => s.held_by || s.locked).map((s) => s.id)), [proposal]);
    const dragStops = useMemo(
        () =>
            baseOrder
                .map((id, i) => {
                    const s = stopById.get(id);
                    // Held by this run (the one headed to, the scope) behaves as a lock in the drag.
                    return s ? { ...s, sequence: firstSeq + i, locked: s.locked || held.has(id) } : undefined;
                })
                .filter(Boolean) as ManifestStopRecord[],
        [baseOrder, firstSeq, held, stopById]
    );
    const dragWaypoints = useMemo(() => fromManifest(manifestId, dragStops, (id) => orderStore.get(id)), [dragStops, manifestId]);
    const canDrag = Boolean(allowDriverReorder === true && proposal && !proposal.unchanged && !stale && notice !== 'pending' && notice !== 'queued');

    const liftedNote = useCallback(
        (id: string) => {
            const stop = stopById.get(id);
            const was = fromSeq.get(id);
            const prefix = was ? t('optimiseFlow.wasN', { n: was }) : '';
            let why = t('optimiseFlow.why.own');
            if (stop?.order?.id) {
                const earlier = stops.filter((s) => s.order?.id === stop.order?.id && s.id !== id && rankOf(s) < rankOf(stop));
                why = earlier.length && earlier.every(isStopDone) ? t('optimiseFlow.why.pickupDone') : earlier.length ? t('optimiseFlow.why.afterPickup') : t('optimiseFlow.why.first');
            }
            return [prefix, why].filter(Boolean).join(' · ');
        },
        [fromSeq, stopById, stops, t]
    );

    const renderResultRow = (id: string, index: number, extras?: ReorderRowExtras) => {
        const stop = stopById.get(id);
        const ps = proposal?.stops.find((s) => s.id === id);
        const seq = firstSeq + index;
        const color = stop?.order?.id ? colorForId(stop.order.id) : (theme.primary?.val as string);
        const heading = index === 0;
        const label = heading && stop ? describeWaypoint(kindOf(stop), seq, color).label : String(seq);
        const eta = etaOf(id);
        const baseEta = preview ? etaOf(id, baseSim) : undefined;
        const delta = preview && eta != null && baseEta != null && id !== preview.held ? eta - baseEta : undefined;
        const late = lateShown.has(id);
        const sub = heading ? t('optimiseFlow.headingHere') : ps?.window_end ? t('jobs.byTime', { time: formatClock(ps.window_end) }) : ((stop?.place?.address as string | undefined) ?? '');
        const by = stop ? lockedByOf(stop) : undefined;
        return (
            <ResultRow
                key={id}
                was={fromSeq.get(id) !== seq ? fromSeq.get(id) : undefined}
                mark={<RowMark label={label} color={color} heading={heading} />}
                name={nameOf(stop, t)}
                sub={by === 'driver' ? t('routeReorder.pinned') : by === 'dispatch' ? t('routeReorder.lockedByDispatch') : sub}
                eta={eta != null ? formatClock(new Date(eta).toISOString()) : undefined}
                tag={heading ? t('optimiseFlow.headingCaps') : late ? t('optimiseFlow.lateCaps') : ps?.window_end ? t('optimiseFlow.inWindowCaps') : undefined}
                tagTone={heading ? 'brand' : late ? 'warning' : 'success'}
                delta={delta != null ? signedMin(delta, t) : undefined}
                deltaTone={delta == null || minutes(delta) === 0 ? 'neutral' : delta > 0 ? 'warning' : 'success'}
                handle={extras?.handle === 'grip' ? 'grip' : extras?.handle === 'lock' || held.has(id) ? 'lock' : 'none'}
                heading={heading}
                lifted={extras?.lifted}
                liftedNote={liftedNote(id)}
                accessibilityActions={extras?.accessibilityActions?.filter((a) => a.name === 'moveUp' || a.name === 'moveDown')}
                onAccessibilityAction={extras?.onAccessibilityAction}
                testID={`optimise-row-${id}`}
            />
        );
    };

    /* -- What the sheet shows -------------------------------------------------------------------- */

    const progress = runner.progress;
    const phaseIndex = { waiting: 0, matrix: 1, solve: 2, measure: 3, done: 4, failed: 0 }[String(progress?.phase ?? 'waiting')] ?? 0;
    const finished = new Map((progress?.phases ?? []).map((p) => [p.key, p]));
    const engineName = (engine?: string) => (engine === 'vroom' ? 'VROOM' : engine ? t('optimiseFlow.engineBuiltin') : undefined);
    const stepState = (i: number): ProgressStep['state'] => (!runner.reportsProgress ? 'wait' : phaseIndex > i ? 'ok' : phaseIndex === i ? 'now' : 'wait');
    const matrixDone = finished.get('matrix');
    const solveDone = finished.get('solve');
    const measureDone = finished.get('measure');
    const places = matrixDone?.places ?? progress?.places ?? pending.length + 1;
    const pairs = matrixDone?.pairs ?? progress?.pairs;
    const steps: ProgressStep[] = [
        { key: 'guess', label: t('optimiseFlow.step.guess'), state: 'ok', value: secondsText(guess.ms) },
        {
            key: 'matrix',
            label: t('optimiseFlow.step.matrix', { count: places }),
            state: stepState(1),
            value: [pairs ? t('optimiseFlow.pairs', { count: pairs }) : undefined, secondsText(matrixDone?.ms)].filter(Boolean).join(' · ') || undefined,
        },
        { key: 'solve', label: t('optimiseFlow.step.solve'), state: stepState(2), value: [engineName(solveDone?.engine ?? progress?.engine), secondsText(solveDone?.ms)].filter(Boolean).join(' · ') || undefined },
        { key: 'measure', label: t('optimiseFlow.step.measure'), state: stepState(3), value: measureDone ? secondsText(measureDone.ms) : phaseIndex === 3 ? t('optimiseFlow.onTheRoads') : undefined },
    ];
    const solveFraction = phaseIndex === 2 && solveSince.current && progress?.timeLimitS ? Math.min(0.9, (now - solveSince.current) / (progress.timeLimitS * 1000)) : 0;
    // The phone's guess is a step done; each step the server reports done adds a quarter. Solving
    // moves towards the solver's own time limit, which the server states; nothing runs on a timer.
    const fraction = runner.reportsProgress ? (Math.max(1, Math.min(phaseIndex, 4)) + solveFraction) / 4 : 0.25;
    const title =
        !runner.reportsProgress || phaseIndex === 0
            ? t('optimiseFlow.title.sending')
            : phaseIndex === 1
              ? t('optimiseFlow.step.matrix', { count: places })
              : phaseIndex === 2
                ? t('optimiseFlow.title.solving')
                : t('optimiseFlow.step.measure');
    const seconds = runner.startedAt ? Math.max(0, Math.floor((now - runner.startedAt) / 1000)) : 0;

    const error = runner.error;
    const notAllowed = error?.code === 'optimise_not_allowed' || error?.code === 'manifest_not_today';
    const violations = proposal?.violations ?? [];
    const lateViolation = violations.find((v) => v.type === 'time_window');
    const shiftEnd = violations.find((v) => v.type === 'shift_end');
    const mapMode: OptimiseMapMode = view === 'scope' ? 'current' : proposal && !proposal.unchanged ? (draft ? 'draft' : 'road') : runner.state === 'running' || !isOnline || estimateOnly ? 'guess' : 'current';
    const mapOrder = useMemo(() => {
        if (proposal && !proposal.unchanged) {
            const front = stops.filter(isStopDone);
            return [...front, ...(shownOrder.map((id) => stopById.get(id)).filter(Boolean) as ManifestStopRecord[])];
        }
        return mapMode === 'guess' ? guess.order : stops;
    }, [guess.order, mapMode, proposal, shownOrder, stopById, stops]);

    const openTop = Math.round(height * (view === 'scope' ? 0.16 : proposal?.unchanged || error || notAllowed || !enough ? 0.46 : 0.38));
    const footerSpace = Math.max(insets.bottom, 16) + 12;

    // Pulled down, the sheet keeps only its title and buttons and the map takes the rest of
    // the screen; pulled up (or the handle tapped), the list is back. Pulling never closes it:
    // the close button and Keep mine do. The scope choice stays up: it is a form.
    const [lowered, setLowered] = useState(false);
    const [headerH, setHeaderH] = useState(0);
    const [footerH, setFooterH] = useState(0);
    const canLower = view !== 'scope' && headerH > 0;
    const loweredTop = Math.max(openTop, height - (headerH + 20 + footerH));
    const sheetTop = lowered && canLower ? loweredTop : openTop;
    const [fitNonce, setFitNonce] = useState(0);
    const drag = useSharedValue(0);
    const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }));
    const settle = useCallback(
        (lower: boolean) => {
            // The sheet's resting place moves while the finger's offset eases out: one glide.
            LayoutAnimation.configureNext(LayoutAnimation.create(220, 'easeInEaseOut', 'opacity'));
            drag.value = withTiming(0, { duration: 220 });
            setLowered(lower);
            setFitNonce((n) => n + 1);
        },
        [drag]
    );
    const swipe = useMemo(
        () =>
            Gesture.Pan()
                .enabled(canLower)
                .activeOffsetY([-12, 12])
                .failOffsetX([-30, 30])
                .runOnJS(true)
                .onUpdate((e) => {
                    // Follows the finger down; up only a little past where it rests.
                    drag.value = Math.max(e.translationY, -24);
                })
                .onEnd((e) => {
                    const down = e.translationY > 60 || e.velocityY > 600;
                    const up = e.translationY < -40 || e.velocityY < -600;
                    if (!lowered && down) settle(true);
                    else if (lowered && up) settle(false);
                    else drag.value = withTiming(0, { duration: 180 });
                }),
        [canLower, drag, lowered, settle]
    );

    // What the lowered sheet keeps: the current view's header and buttons, as they last rendered.
    let shownHeader: ReactNode = null;
    let shownFooter: ReactNode = null;
    const keepHeader = (node: ReactNode) => {
        shownHeader = node;
        return node;
    };
    const keepFooter = (node: ReactNode) => {
        shownFooter = node;
        return node;
    };

    const header = (sub: string) => keepHeader(
        <GestureDetector gesture={swipe}>
            <YStack gap={10} onLayout={(e) => setHeaderH(Math.round(e.nativeEvent.layout.height))}>
                <YStack
                    alignSelf="center"
                    width={96}
                    height={22}
                    alignItems="center"
                    justifyContent="center"
                    onPress={canLower ? () => settle(!lowered) : undefined}
                    accessibilityRole={canLower ? 'button' : undefined}
                    accessibilityLabel={canLower ? (lowered ? t('optimiseFlow.sheet.raise') : t('optimiseFlow.sheet.lower')) : undefined}
                    testID="optimise-handle"
                >
                    <YStack width={40} height={5} borderRadius={3} backgroundColor="$border" />
                </YStack>
                <XStack alignItems="center" gap={10}>
                    <YStack flex={1} minWidth={0}>
                        <Micro fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="brand" numberOfLines={1}>
                            {sub}
                        </Micro>
                        <Body fontSize={20} lineHeight={26} fontWeight="800" numberOfLines={1}>
                            {t('optimiseFlow.title.main')}
                        </Body>
                        <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                            {t('optimiseFlow.subtitle', { id: manifest?.id ?? manifestId, count: pending.length })}
                        </Body>
                    </YStack>
                    <YStack width={40} height={40} borderRadius={20} borderWidth={1} borderColor="$border" backgroundColor="$surface" alignItems="center" justifyContent="center" onPress={close} accessibilityRole="button" accessibilityLabel={t('common.close')} testID="optimise-close">
                        <Glyph name="close" size={16} color={theme.textPrimary?.val as string} strokeWidth={2.8} />
                    </YStack>
                </XStack>
            </YStack>
        </GestureDetector>
    );

    const footer = (children: ReactNode) => keepFooter(
        <XStack gap={8} paddingTop={12} paddingBottom={footerSpace} marginHorizontal={-16} paddingHorizontal={16} borderTopWidth={1} borderColor="$border" backgroundColor="$background" onLayout={(e) => setFooterH(Math.round(e.nativeEvent.layout.height))} testID="optimise-actions">
            {children}
        </XStack>
    );

    const pair = (a: { label: string; onPress?: () => void; testID: string; flex?: number }, b: { label: string; onPress?: () => void; testID: string; disabled?: boolean; loading?: boolean; variant?: 'primary' | 'secondary' }) =>
        footer(
            <>
                <Button variant="secondary" flex={a.flex} flexShrink={0} onPress={a.onPress} testID={a.testID}>
                    {a.label}
                </Button>
                <Button flex={1} variant={b.variant ?? 'primary'} onPress={b.onPress} disabled={b.disabled} loading={b.loading} testID={b.testID}>
                    {b.label}
                </Button>
            </>
        );

    let body: ReactNode;

    if (view === 'scope') {
        body = (
            <YStack flex={1} paddingTop={18} paddingBottom={footerSpace}>
                <ScopeSheet
                    manifestId={manifest?.id ?? manifestId}
                    stops={stops}
                    returnsToDepot={typeof manifest?.returns_to_depot === 'boolean' ? (manifest.returns_to_depot as boolean) : undefined}
                    initial={choice ?? undefined}
                    onClose={close}
                    onStart={(picked) => {
                        setChoice(picked);
                        setView('run');
                        asked.current = false;
                    }}
                    t={t}
                />
            </YStack>
        );
    } else if (isLoading && !stops.length) {
        body = (
            <>
                {header(t('optimiseFlow.caps.optimising'))}
                <Body tone="secondary">{t('optimiseFlow.loading')}</Body>
            </>
        );
    } else if (!enough) {
        body = (
            <>
                {header(t('optimiseFlow.caps.result'))}
                <StateMessage tone="neutral" icon="list" title={t('optimise.tooFewTitle')} body={t('optimise.tooFewBody')} testID="optimise-too-few" />
                <YStack flex={1} />
                {footer(
                    <Button flex={1} variant="secondary" onPress={close} testID="optimise-done">
                        {t('common.done')}
                    </Button>
                )}
            </>
        );
    } else if (overLimit) {
        // s252 E: more than the solver takes, said before running.
        body = (
            <>
                {header(t('optimiseFlow.caps.optimise'))}
                <StateMessage tone="neutral" icon="list" title={t('optimiseFlow.overLimit.title', { count: pending.length, max: MAX_STOPS })} body={t('optimiseFlow.overLimit.body', { count: pending.length - MAX_STOPS })} testID="optimise-over-limit" />
                <YStack flex={1} />
                {pair(
                    { label: t('common.cancel'), onPress: close, testID: 'optimise-cancel' },
                    {
                        label: t('optimiseFlow.overLimit.action', { max: MAX_STOPS }),
                        onPress: () => {
                            setOverLimitOk(true);
                            setChoice({ scope: { type: 'next', count: MAX_STOPS }, aim: 'time', endAtDepot: null });
                        },
                        testID: 'optimise-over-limit-run',
                    }
                )}
            </>
        );
    } else if (notAllowed) {
        body = (
            <>
                {header(t('optimiseFlow.caps.result'))}
                <StateMessage tone="neutral" icon="list" title={t('routeOptimise.notAllowedTitle')} body={error?.message ?? t('routeOptimise.notAllowedBody')} testID="optimise-not-allowed" />
                <YStack flex={1} />
                {footer(
                    <Button flex={1} variant="secondary" onPress={close} testID="optimise-done">
                        {t('common.done')}
                    </Button>
                )}
            </>
        );
    } else if (runner.state === 'failed' && !estimateOnly && isOnline) {
        // s252 H.
        body = (
            <>
                {header(t('optimiseFlow.caps.result'))}
                <StateMessage tone="danger" icon="error" title={t('optimiseFlow.error.title')} body={t('optimiseFlow.error.body')} testID="optimise-error" />
                <Body fontSize={13} lineHeight={18} tone="secondary">
                    {t('optimiseFlow.error.note')}
                </Body>
                <YStack flex={1} />
                {pair({ label: t('optimiseFlow.error.straightLine'), onPress: () => setEstimateOnly(true), testID: 'optimise-straight-line', flex: 1 }, { label: t('optimiseFlow.error.retry'), onPress: () => start(), testID: 'optimise-retry' })}
            </>
        );
    } else if (!proposal) {
        // s249 Optimising, or with no signal s252 A: the phone's guess.
        const guessRows = guess.order.filter((s) => !isStopDone(s));
        const savedM = guess.beforeM != null && guess.afterM != null ? guess.beforeM - guess.afterM : undefined;
        const offline = !isOnline || estimateOnly;
        let cursor: LatLng | undefined = startPoint.current ?? undefined;
        body = (
            <>
                {header(offline ? t('optimiseFlow.caps.estimate') : t('optimiseFlow.caps.optimising'))}
                {offline ? (
                    <StateMessage
                        tone="neutral"
                        icon="signal"
                        title={t('optimiseFlow.offline.title')}
                        body={savedM != null && savedM > 0 ? t('optimiseFlow.offline.bodySaved', { distance: formatMeters(savedM, units) }) : t('optimiseFlow.offline.body')}
                        testID="optimise-offline"
                    />
                ) : (
                    <ProgressCard title={title} seconds={seconds} fraction={fraction} steps={steps} note={runner.reportsProgress ? undefined : t('optimiseFlow.noSteps')} t={t} />
                )}
                <ListLabel label={t('optimiseFlow.guessCaps')} aside={savedM != null && savedM > 0 ? t('optimiseFlow.aboutShorter', { distance: formatMeters(savedM, units) }) : undefined} />
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
                    <YStack borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID="optimise-guess">
                        {guessRows.map((stop, i) => {
                            const seq = firstSeq + i;
                            const color = stop.order?.id ? colorForId(stop.order.id) : (theme.primary?.val as string);
                            const heading = i === 0;
                            const point = coordsOfStop(stop);
                            const legM = cursor && point ? haversineM(cursor, point) : undefined;
                            if (point) cursor = point;
                            const was = stop.sequence;
                            return (
                                <GuessRow
                                    key={stop.id}
                                    first={i === 0}
                                    mark={<RowMark label={heading ? describeWaypoint(kindOf(stop), seq, color).label : String(seq)} color={color} heading={heading} />}
                                    name={nameOf(stop, t)}
                                    sub={heading ? t('optimiseFlow.headingStays') : was && was !== seq ? t('optimiseFlow.wasN', { n: was }) : t('optimiseFlow.staysN')}
                                    value={heading ? undefined : legM != null ? `~${formatMeters(legM, units)}` : undefined}
                                    valueTone="muted"
                                    tag={heading ? t('optimiseFlow.headingCaps') : undefined}
                                    tagTone="brand"
                                    locked={heading || Boolean(stop.locked)}
                                    testID={`optimise-guess-${stop.id}`}
                                />
                            );
                        })}
                    </YStack>
                </ScrollView>
                {pair({ label: offline ? t('routeOptimise.keepMine') : t('common.cancel'), onPress: close, testID: 'optimise-cancel' }, { label: offline ? t('optimiseFlow.useWithSignal') : t('optimiseFlow.useChecking'), disabled: true, testID: 'optimise-apply' })}
            </>
        );
    } else if (proposal.unchanged) {
        // s250, no saving.
        const fixedCount = pending.filter((s) => s.locked).length;
        const pins = pending.filter((s) => lockedByOf(s) === 'driver').length;
        body = (
            <>
                {header(t('optimiseFlow.caps.result'))}
                <SavingStrip tone="neutral" title={t('optimiseFlow.saving.none', { distance: formatMeters(0, units) })} sub={proposal.before?.finish_at ? t('optimiseFlow.saving.finishStays', { time: formatClock(proposal.before.finish_at) }) : t('optimiseFlow.saving.nothingMoved')} testID="optimise-saving" />
                <StateMessage
                    tone="success"
                    icon="tick"
                    title={t('optimiseFlow.unchanged.title')}
                    body={fixedCount >= pending.length - 1 && fixedCount > 0 ? t('optimiseFlow.unchanged.nothingCanMove', { pinned: pins, locked: fixedCount - pins }) : t('optimiseFlow.unchanged.body')}
                    testID="optimise-unchanged"
                />
                <YStack flex={1} />
                {footer(
                    <Button flex={1} variant="secondary" onPress={close} testID="optimise-done">
                        {t('common.done')}
                    </Button>
                )}
            </>
        );
    } else {
        // s250 The result, and the states that sit on it.
        const shorterS = driveDeltaS != null ? -driveDeltaS : undefined;
        const shorterM = distDeltaM != null ? -distDeltaM : undefined;
        const savesTime = shorterS != null && shorterS >= 60;
        const savesDist = shorterM != null && shorterM >= 100;
        const longer = (shorterS ?? 0) < -60;
        const stripTitle =
            savesTime && savesDist
                ? t('optimiseFlow.saving.both', { distance: formatMeters(shorterM as number, units), count: Math.round((shorterS as number) / 60) })
                : savesTime
                  ? t('optimiseFlow.saving.time', { count: Math.round((shorterS as number) / 60) })
                  : savesDist
                    ? t('optimiseFlow.saving.distance', { distance: formatMeters(shorterM as number, units) })
                    : longer
                      ? t('optimiseFlow.saving.longer', { count: Math.round(-(shorterS as number) / 60) })
                      : t('optimiseFlow.saving.none', { distance: formatMeters(0, units) });
        const finishText = finishOf(baseSim);
        const stripSub = [
            draft ? t('optimiseFlow.saving.withChange') : null,
            finishText && finishBefore ? t('optimiseFlow.saving.finish', { time: formatClock(new Date(finishText).toISOString()), was: formatClock(new Date(finishBefore).toISOString()) }) : null,
            !draft ? t('optimiseFlow.saving.moved', { count: movedCount }) : null,
        ]
            .filter(Boolean)
            .join(' · ');
        const lateStop = lateViolation?.stop_id ? stopById.get(lateViolation.stop_id) : undefined;
        const lateWindow = proposal.stops.find((s) => s.id === lateViolation?.stop_id);
        const showConflict = Boolean(lateViolation && proposal.objective !== 'windows' && !draft && !stale && !notice);
        const windowsOk = lateShown.size === 0;
        const heldKey = preview?.held;
        const gapText = (key: string, keys: string[]) => {
            const n = firstSeq + keys.indexOf(key);
            const cost = shownSim && baseSim ? shownSim.finish - baseSim.finish : 0;
            return t('optimiseFlow.dropHere', { n, cost: signedMin(cost, t) });
        };
        const dayText = finishShown ? t('optimiseFlow.day', { time: formatClock(new Date(finishShown).toISOString()), change: signedMin(finishShown - (finishOf(propSim) ?? finishShown), t) }) : '';

        body = (
            <>
                {header(
                    proposal.after?.measured === 'road'
                        ? t('optimiseFlow.caps.resultEngine', { engine: proposal.engine === 'vroom' ? 'VROOM' : t('optimiseFlow.engineBuiltin').toUpperCase() })
                        : proposal.after?.measured === 'matrix'
                          ? t('optimiseFlow.caps.resultMatrix')
                          : t('optimiseFlow.caps.resultEstimate')
                )}
                <SavingStrip tone={longer ? 'warning' : savesTime || savesDist ? 'success' : 'neutral'} title={stripTitle} sub={stripSub} testID="optimise-saving" />
                {stale || notice === 'conflict' ? (
                    <StateMessage tone="brand" icon="swap" title={t('routeOptimise.dispatchChanged')} body={[routeNotice?.summary, t('optimiseFlow.staleBody')].filter(Boolean).join(' · ')} testID="optimise-conflict" />
                ) : notice === 'pending' ? (
                    <StateMessage tone="warning" icon="send" title={t('optimiseFlow.pending.title')} body={t('optimiseFlow.pending.body')} testID="optimise-pending" />
                ) : notice === 'queued' ? (
                    <StateMessage tone="neutral" icon="phone" title={t('optimiseFlow.queued.title')} body={t('optimiseFlow.queued.body')} testID="optimise-queued" />
                ) : notice === 'failed' ? (
                    <StateMessage tone="danger" icon="error" title={t('optimiseFlow.error.title')} body={t('optimise.failed')} testID="optimise-failed" />
                ) : showConflict && lateStop ? (
                    <StateMessage
                        tone="warning"
                        icon="clock"
                        title={t('optimiseFlow.late.title', { name: nameOf(lateStop, t), count: Math.max(1, Math.round((lateViolation?.late_s ?? 0) / 60)) })}
                        body={lateWindow?.window_end && lateWindow.eta ? t('optimiseFlow.late.body', { window: [lateWindow.window_start ? formatClock(lateWindow.window_start) : null, formatClock(lateWindow.window_end)].filter(Boolean).join('–'), eta: formatClock(lateWindow.eta) }) : undefined}
                        testID="optimise-late"
                    />
                ) : shiftEnd && !draft ? (
                    <StateMessage tone="warning" icon="clock" title={t('optimiseFlow.shiftEnd', { finish: formatClock(shiftEnd.finish_at), end: formatClock(shiftEnd.shift_end) })} testID="optimise-shift-end" />
                ) : null}
                <ListLabel
                    label={heldKey ? t('optimiseFlow.movingCaps', { name: nameOf(stopById.get(heldKey), t).toUpperCase() }) : canDrag ? t('optimiseFlow.newOrderDragCaps') : t('optimiseFlow.newOrderCaps')}
                    aside={heldKey ? t('optimiseFlow.dropToPlace') : windowsOk ? t('optimiseFlow.windowsMet') : t('optimiseFlow.windowsMissed', { count: lateShown.size })}
                    asideTone={heldKey ? 'secondary' : windowsOk ? 'success' : 'warning'}
                />
                <ScrollView style={{ flex: 1 }} scrollEnabled={!dragging} contentContainerStyle={{ paddingBottom: dragging ? 56 : 12 }} showsVerticalScrollIndicator={false} testID="optimise-result">
                    {canDrag ? (
                        <RouteReorderList
                            // A new answer, or dispatch's change, starts the list again.
                            key={`${proposal.proposal_token ?? proposal.revision}`}
                            waypoints={dragWaypoints}
                            stops={dragStops}
                            enabled
                            renderCard={(w, index, extras) => renderResultRow(w.stopId ?? w.key, index, extras)}
                            onCommit={async (keys) => {
                                setDraft(keys);
                            }}
                            onRefused={(first) => {
                                const a = stopById.get(first);
                                setToast(a?.role === 'pickup' || a?.type === 'pickup' ? t('routeReorder.pickupFirst') : t('routeReorder.mustComeFirst', { name: nameOf(a, t) }));
                            }}
                            onPin={() => undefined}
                            onDragging={setDragging}
                            onPreview={(keys, heldId) => setPreview(keys && heldId ? { keys, held: heldId } : null)}
                            renderGap={(key, keys) => <DropGap text={gapText(key, keys)} />}
                            t={t}
                        />
                    ) : (
                        baseOrder.map((id, index) => renderResultRow(id, index))
                    )}
                </ScrollView>
                {dragging && dayText ? (
                    <YStack position="absolute" left={16} right={16} bottom={footerSpace + 80}>
                        <DayPill text={dayText} windows={windowsOk ? t('optimiseFlow.windowsMet') : t('optimiseFlow.windowsMissed', { count: lateShown.size })} ok={windowsOk} />
                    </YStack>
                ) : null}
                {toast ? (
                    <XStack position="absolute" left={16} right={16} bottom={footerSpace + 80} minHeight={52} alignItems="center" paddingHorizontal={16} paddingVertical={10} borderRadius={16} backgroundColor="$textPrimary" accessibilityLiveRegion="polite" testID="optimise-toast">
                        <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" color="$background" numberOfLines={2}>
                            {toast}
                        </Body>
                    </XStack>
                ) : null}
                {stale || notice === 'conflict'
                    ? pair({ label: t('routeOptimise.keepMine'), onPress: close, testID: 'optimise-discard' }, { label: t('routeOptimise.planAgain'), onPress: () => start(), testID: 'optimise-again', loading: runner.state === 'running' })
                    : notice === 'pending' || notice === 'queued'
                      ? footer(
                            <Button flex={1} variant="secondary" onPress={onDone} testID="optimise-done">
                                {t('common.done')}
                            </Button>
                        )
                      : showConflict
                        ? footer(
                              <YStack flex={1} gap={8}>
                                  <Button onPress={() => start({ aim: 'windows' })} testID="optimise-meet-windows">
                                      {t('optimiseFlow.late.meetEvery')}
                                  </Button>
                                  <Button variant="secondary" onPress={() => void use()} loading={isSaving} testID="optimise-use-anyway">
                                      {savesTime ? t('optimiseFlow.late.useAnywaySaves', { count: Math.round((shorterS as number) / 60) }) : t('optimiseFlow.late.useAnyway')}
                                  </Button>
                              </YStack>
                          )
                        : pair({ label: t('routeOptimise.keepMine'), onPress: close, testID: 'optimise-discard' }, { label: t('routeOptimise.useThisRoute'), onPress: () => void use(), loading: isSaving, testID: 'optimise-apply' })}
            </>
        );
    }

    return (
        <YStack flex={1} backgroundColor="$mapBackground" testID="optimise-preview">
            <OptimiseMap
                manifestId={manifestId}
                stops={stops}
                shown={mapOrder}
                mode={mapMode}
                afterRoute={proposal?.after_route}
                position={position}
                coveredBottom={height - sheetTop}
                coveredTop={insets.top + 44}
                fitNonce={fitNonce}
                highlightId={preview?.held}
            />
            {/* The map stays readable behind the sheet: only a light dim. */}
            <YStack position="absolute" top={0} left={0} right={0} bottom={0} backgroundColor="rgba(5,8,13,0.35)" pointerEvents="none" />
            {mapMode !== 'current' ? (
                <XStack position="absolute" top={insets.top + 8} left={16} height={30} paddingHorizontal={12} borderRadius={15} alignItems="center" gap={6} backgroundColor="$background" borderWidth={1} borderColor="$border" opacity={0.92} testID="optimise-map-chip">
                    <Body fontSize={12} lineHeight={16} fontWeight="700" tone="secondary">
                        {mapMode === 'guess' ? t('optimiseFlow.map.straight') : mapMode === 'draft' ? t('optimiseFlow.map.draft') : t('optimiseFlow.map.roads')}
                    </Body>
                </XStack>
            ) : null}
            {view !== 'scope' ? (
                <XStack
                    position="absolute"
                    top={insets.top + 8}
                    right={16}
                    height={40}
                    paddingHorizontal={12}
                    gap={6}
                    borderRadius={20}
                    alignItems="center"
                    backgroundColor="$background"
                    borderWidth={1}
                    borderColor="$border"
                    opacity={0.94}
                    onPress={() => setFitNonce((n) => n + 1)}
                    pressStyle={{ opacity: 0.7 }}
                    accessibilityRole="button"
                    testID="optimise-fit"
                >
                    <Glyph name="fit" size={16} color={theme.textPrimary?.val as string} />
                    <Body fontSize={13} lineHeight={16} fontWeight="700" numberOfLines={1}>
                        {t('optimiseFlow.map.fit')}
                    </Body>
                </XStack>
            ) : null}
            <Animated.View style={[styles.sheetFrame, { top: sheetTop }, sheetStyle]}>
            <YStack
                flex={1}
                borderTopLeftRadius={26}
                borderTopRightRadius={26}
                backgroundColor="$background"
                borderTopWidth={1}
                borderColor="$border"
                paddingHorizontal={16}
                gap={10}
                overflow="hidden"
                shadowColor="$shadowColor"
                shadowOpacity={shade(0.5)}
                shadowRadius={36}
                shadowOffset={{ width: 0, height: -14 }}
                elevationAndroid={16}
                accessibilityViewIsModal
                testID="optimise-sheet"
            >
                {lowered && canLower && shownHeader ? (
                    <>
                        {shownHeader}
                        <YStack flex={1} />
                        {shownFooter}
                    </>
                ) : (
                    body
                )}
            </YStack>
            </Animated.View>
        </YStack>
    );
}

const styles = StyleSheet.create({ sheetFrame: { position: 'absolute', left: 0, right: 0, bottom: 0 } });

export default OptimisePreviewScreen;
