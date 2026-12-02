/**
 * Optimise preview — R2 frame B3, before / after (Navigator Redesign R2, "Optimise
 * preview — before / after"). Round 3 has no board of its own for it, so B3 is the
 * layout: the saving up top, the current order beside the optimised one with the
 * waypoints that move marked, each column's totals under it, then Keep mine / Use
 * this route.
 *
 * The proposal is the server's (`optimize?dry_run=1`): road distance and drive time
 * before and after, the finish time, which waypoints move (from → to), time windows
 * it misses and the waypoints that cannot move. Nothing is stored until "Use this
 * route", which sends the order with the revision it was made against; "Keep mine"
 * sends nothing.
 *
 * With no signal the on-phone nearest-first walk (routeGeo) stands in, labelled a
 * straight-line estimate, and using it waits for signal.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Svg, { Path } from 'react-native-svg';
import { ScrollView } from '../ui/Scroll';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body, Heading, Micro, Secondary } from '../ui/Text';
import { Button } from '../ui/Button';
import { Banner, EmptyState, Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { space } from '../theme/tokens';
import { useTranslation } from '../i18n/useTranslation';
import { useSettings } from '../settings';
import { useSync, useDeviceLocation } from '../shell';
import {
    useManifest,
    usePlanOptimise,
    useResequence,
    previewOptimise,
    isStopDone,
    type ManifestStopRecord,
    type OptimiseProposal,
} from '../data';
import { formatClock, formatDuration, formatMeters } from '../format';
import { useScreenStyle } from '../ui/useScreenStyle';

export interface OptimisePreviewScreenProps {
    manifestId: string;
    onDone?: () => void;
}

type T = (key: string, options?: Record<string, unknown>) => string;

/** One waypoint as a column shows it. */
interface Row {
    id: string;
    name: string;
    sequence: number;
    /** Moved up (earlier) or down (later) in the optimised order. */
    move?: 'up' | 'down';
    locked?: boolean;
    here?: boolean;
    /** False when the optimised order reaches it after its window closes. */
    windowOk?: boolean | null;
}

/** What each column says under its waypoints. */
interface Totals {
    distanceM?: number | null;
    durationS?: number | null;
    finishAt?: string | null;
    windowsMissed?: number | null;
}

function nameOf(stop: ManifestStopRecord | undefined, t: T): string {
    if (!stop) return '—';
    return (stop.label as string | null) ?? stop.place?.name ?? stop.place?.address ?? t('routeOptimise.unnamed', { sequence: stop.sequence ?? '' });
}

/** The 18 px arrow between the two columns, as drawn. */
function ArrowRight({ color }: { color: string }) {
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M4 12 h15 M14 7 L19 12 L14 17" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

/** The small up / down arrow on a waypoint that moved. */
function MoveArrow({ direction, color }: { direction: 'up' | 'down'; color: string }) {
    return (
        <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
            <Path d={direction === 'up' ? 'M12 5 V19 M7 10 L12 5 L17 10' : 'M12 19 V5 M7 14 L12 19 L17 14'} stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

/** A waypoint tile: its number in a rounded square, its name, and what is special about it. */
function Tile({ row, highlight, t, testID }: { row: Row; highlight: boolean; t: T; testID: string }) {
    const theme = useTheme();
    const late = row.windowOk === false;
    return (
        <XStack
            borderRadius={13}
            backgroundColor={highlight ? '$primaryFill' : '$surface'}
            borderWidth={highlight ? 1.5 : 1}
            borderColor={late ? '$warningBorder' : highlight ? '$primary' : '$border'}
            paddingVertical={10}
            paddingHorizontal={11}
            gap={9}
            alignItems="center"
            accessibilityLabel={[`${row.sequence}. ${row.name}`, row.here ? t('routeOptimise.here') : row.locked ? t('routeOptimise.locked') : null, late ? t('routeOptimise.late') : null].filter(Boolean).join(', ')}
            testID={testID}
        >
            <YStack width={24} height={24} borderRadius={8} backgroundColor={highlight ? '$primary' : '$surfaceRaised'} alignItems="center" justifyContent="center" flexShrink={0}>
                <Body fontSize={12} lineHeight={15} fontWeight="800" tabular tone={highlight ? 'onPrimary' : 'secondary'}>
                    {row.sequence}
                </Body>
            </YStack>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={12} lineHeight={16} fontWeight={highlight ? '700' : '600'} numberOfLines={1}>
                    {row.name}
                </Body>
                {row.here || row.locked || late ? (
                    <Micro fontSize={10} lineHeight={13} fontWeight="800" letterSpacing={0.5} tone={late ? 'warning' : 'muted'} numberOfLines={1}>
                        {(late ? t('routeOptimise.late') : row.here ? t('routeOptimise.here') : t('routeOptimise.locked')).toUpperCase()}
                    </Micro>
                ) : null}
            </YStack>
            {highlight && row.move ? <MoveArrow direction={row.move} color={theme.primary?.val as string} /> : null}
        </XStack>
    );
}

function Column({ label, rows, totals, better, proposed, units, t, testID }: { label: string; rows: Row[]; totals: Totals; better?: boolean; proposed?: boolean; units: 'metric' | 'imperial'; t: T; testID: string }) {
    const lines = [
        totals.distanceM != null ? formatMeters(totals.distanceM, units) : null,
        totals.durationS != null ? formatDuration(totals.durationS) : null,
        totals.finishAt ? t('routeOptimise.finish', { time: formatClock(totals.finishAt) }) : null,
        totals.windowsMissed != null ? (totals.windowsMissed > 0 ? t('routeOptimise.windowsAtRisk', { count: totals.windowsMissed }) : t('routeOptimise.windowsMet')) : null,
    ].filter(Boolean) as string[];
    return (
        <YStack flex={1} gap={8} minWidth={0} testID={testID}>
            <Micro fontSize={10} fontWeight="800" letterSpacing={0.8} tone={proposed ? 'brand' : 'muted'}>
                {label}
            </Micro>
            {rows.map((row) => (
                <Tile key={row.id} row={row} highlight={Boolean(proposed && row.move)} t={t} testID={`${testID}-${row.id}`} />
            ))}
            {lines.length ? (
                <YStack marginTop={6} testID={`${testID}-totals`}>
                    {lines.map((line) => (
                        <Body key={line} fontSize={11.5} lineHeight={18} tabular fontWeight={better ? '700' : '400'} tone={better ? 'success' : 'muted'}>
                            {line}
                        </Body>
                    ))}
                </YStack>
            ) : null}
        </YStack>
    );
}

/** One figure in the saving card: big number, small capitals under it. */
function Stat({ value, label, tone, flex = 1, testID }: { value: string; label: string; tone: 'success' | 'danger' | 'primary'; flex?: number; testID?: string }) {
    return (
        <YStack flex={flex} gap={4} testID={testID}>
            <Body fontSize={24} lineHeight={26} fontWeight="800" tabular tone={tone}>
                {value}
            </Body>
            <Micro fontSize={10} fontWeight="800" letterSpacing={0.5} tone={tone === 'primary' ? 'muted' : tone}>
                {label}
            </Micro>
        </YStack>
    );
}

const signed = (n: number, format: (abs: number) => string) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${format(Math.abs(n))}`;

/** The current and optimised columns, from the server's proposal. */
function rowsFromProposal(proposal: OptimiseProposal, stops: ManifestStopRecord[], t: T): { before: Row[]; after: Row[] } {
    const byId = new Map(stops.map((s) => [s.id, s]));
    const pending = proposal.stops.filter((p) => !['completed', 'skipped'].includes(String(p.status ?? byId.get(p.id)?.status ?? '')));
    const after: Row[] = pending.map((p) => {
        const stop = byId.get(p.id);
        const from = p.from_sequence ?? p.to_sequence;
        return {
            id: p.id,
            name: nameOf(stop, t),
            sequence: p.to_sequence,
            move: from === p.to_sequence ? undefined : p.to_sequence < from ? 'up' : 'down',
            locked: Boolean(p.locked) && p.status !== 'arrived',
            here: p.status === 'arrived',
            windowOk: p.window_ok,
        };
    });
    const before: Row[] = [...pending]
        .sort((a, b) => (a.from_sequence ?? 0) - (b.from_sequence ?? 0))
        .map((p) => ({ id: p.id, name: nameOf(byId.get(p.id), t), sequence: p.from_sequence ?? p.to_sequence, locked: Boolean(p.locked) && p.status !== 'arrived', here: p.status === 'arrived' }));
    return { before, after };
}

export function OptimisePreviewScreen({ manifestId, onDone }: OptimisePreviewScreenProps) {
    const { t } = useTranslation();
    const theme = useTheme();
    const screen = useScreenStyle();
    const { units } = useSettings();
    const { isOnline } = useSync();
    const position = useDeviceLocation();
    const { manifest, stops, revision, isLoading, failed, error, retry } = useManifest(manifestId);
    const { plan, proposal, isPlanning, error: planError } = usePlanOptimise(manifestId);
    const { resequence, isSaving } = useResequence(manifestId);
    const [notice, setNotice] = useState<'conflict' | 'failed' | 'pending' | null>(null);
    const [planFailed, setPlanFailed] = useState(false);

    const remaining = stops.filter((s) => !isStopDone(s));
    const canPlan = isOnline && remaining.length >= 3 && Boolean(manifest);

    // Asked once the route is loaded and there is signal, and again when signal comes back.
    const asked = useRef(false);
    const planning = useRef(false);
    const ask = useCallback(async () => {
        // "Plan again" pressed twice asks once.
        if (planning.current) return;
        planning.current = true;
        setPlanFailed(false);
        setNotice((was) => (was === 'conflict' ? null : was));
        const outcome = await plan(position).finally(() => {
            planning.current = false;
        });
        if (outcome.kind === 'applied') onDone?.();
        else if (outcome.kind === 'failed') setPlanFailed(true);
    }, [onDone, plan, position]);
    useEffect(() => {
        if (!canPlan || asked.current) return;
        asked.current = true;
        void ask();
    }, [ask, canPlan]);
    useEffect(() => {
        if (!isOnline) asked.current = false;
    }, [isOnline]);

    /*
     * Dispatch changed the route while the proposal was open (`manifest.changed` refetched it
     * at a newer revision): the proposal no longer applies. The current order shows, with
     * "Dispatch changed your route" and Optimise again.
     */
    const stale = Boolean(proposal && typeof proposal.revision === 'number' && typeof revision === 'number' && revision > proposal.revision && notice !== 'pending');

    /* With no signal: the phone's own straight-line walk, to look at only. */
    const local = useMemo(() => (proposal ? null : previewOptimise(manifest, position ?? undefined)), [manifest, position, proposal]);

    const using = useRef(false);
    const use = useCallback(async () => {
        if (!proposal || using.current) return;
        using.current = true;
        setNotice(null);
        const outcome = await resequence({
            stopIds: proposal.stops.map((s) => s.id),
            revision: proposal.revision ?? revision ?? 0,
            source: 'optimise',
            proposalToken: proposal.proposal_token,
            from: position,
        }).finally(() => {
            using.current = false;
        });
        if (outcome === 'applied' || outcome === 'queued') onDone?.();
        else if (outcome === 'pending') setNotice('pending');
        else if (outcome === 'conflict') {
            setNotice('conflict');
            asked.current = false;
        } else setNotice('failed');
    }, [onDone, position, proposal, resequence, revision]);

    if (isLoading && !stops.length) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} gap={space[3]} testID="optimise-loading">
                <Skeleton height={80} />
                <Skeleton height={240} />
            </YStack>
        );
    }

    if (failed && !stops.length) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} justifyContent="center">
                <FailureState error={error} isOnline={isOnline} onRetry={retry} t={t} testID="optimise-error" />
            </YStack>
        );
    }

    const notAllowed = planError?.code === 'optimise_not_allowed' || planError?.code === 'manifest_not_today';

    /* The calm states: nothing to do, already the best order, or not allowed. */
    const calm =
        remaining.length < 3
            ? { title: t('optimise.tooFewTitle'), body: t('optimise.tooFewBody'), id: 'too-few' }
            : notAllowed
              ? { title: t('routeOptimise.notAllowedTitle'), body: planError?.message ?? t('routeOptimise.notAllowedBody'), id: 'not-allowed' }
              : proposal?.unchanged
                ? { title: t('optimise.unchangedTitle'), body: t('routeOptimise.unchangedBody'), id: 'unchanged' }
                : !proposal && local?.unchanged && !isOnline
                  ? { title: t('optimise.unchangedTitle'), body: t('optimise.unchangedBody'), id: 'unchanged' }
                  : null;

    if (calm) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} gap={space[4]} justifyContent="center" testID={`optimise-${calm.id}`}>
                <EmptyState title={calm.title} body={calm.body} />
                <Button variant="secondary" onPress={onDone} testID="optimise-close">
                    {t('common.done')}
                </Button>
            </YStack>
        );
    }

    if (planFailed && !proposal && isOnline) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} justifyContent="center">
                <FailureState error={planError} isOnline={isOnline} onRetry={() => void ask()} t={t} testID="optimise-plan-error" />
            </YStack>
        );
    }

    if (!proposal && isOnline) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} gap={space[3]} testID="optimise-planning">
                <Heading fontSize={20}>{t('optimise.title')}</Heading>
                <Secondary fontSize={13}>{t('routeOptimise.planning')}</Secondary>
                <Skeleton height={80} />
                <Skeleton height={240} />
            </YStack>
        );
    }

    /* What the screen shows: the server's proposal, or the phone's estimate with no signal. */
    let before: Row[];
    let after: Row[];
    let beforeTotals: Totals;
    let afterTotals: Totals;
    let deltaS: number | undefined;
    let deltaM: number | undefined;
    let moved: number;
    const estimate = !proposal || proposal.matrix === 'haversine' || proposal.after?.measured === 'straight_line';

    if (proposal) {
        ({ before, after } = rowsFromProposal(proposal, stops, t));
        beforeTotals = { distanceM: proposal.before?.distance_m, durationS: proposal.before?.duration_s, finishAt: proposal.before?.finish_at, windowsMissed: proposal.before?.windows_missed };
        afterTotals = { distanceM: proposal.after?.distance_m, durationS: proposal.after?.duration_s, finishAt: proposal.after?.finish_at, windowsMissed: proposal.after?.windows_missed };
        deltaS = proposal.before?.duration_s != null && proposal.after?.duration_s != null ? proposal.after.duration_s - proposal.before.duration_s : undefined;
        deltaM = proposal.before?.distance_m != null && proposal.after?.distance_m != null ? proposal.after.distance_m - proposal.before.distance_m : undefined;
        moved = after.filter((r) => r.move).length;
    } else {
        const pendingBefore = (local?.before ?? []).filter((s) => !isStopDone(s));
        const pendingAfter = (local?.after ?? []).filter((s) => !isStopDone(s));
        const position0 = new Map(pendingBefore.map((s, i) => [s.id, i]));
        const offset = (local?.before.length ?? 0) - pendingBefore.length;
        before = pendingBefore.map((s, i) => ({ id: s.id, name: nameOf(s, t), sequence: offset + i + 1, locked: Boolean(s.locked), here: s.status === 'arrived' }));
        after = pendingAfter.map((s, i) => {
            const was = position0.get(s.id) ?? i;
            return { id: s.id, name: nameOf(s, t), sequence: offset + i + 1, move: was === i ? undefined : i < was ? 'up' : 'down', locked: Boolean(s.locked), here: s.status === 'arrived' };
        });
        beforeTotals = { distanceM: local?.beforeLengthM };
        afterTotals = { distanceM: local?.afterLengthM };
        deltaS = local?.deltaS;
        deltaM = local?.deltaM;
        moved = after.filter((r) => r.move).length;
    }

    const worse = (deltaS ?? deltaM ?? 0) > 0;
    const tone: 'success' | 'danger' = worse ? 'danger' : 'success';
    const shiftEnd = proposal?.violations.find((v) => v.type === 'shift_end');
    const lateCount = proposal?.violations.filter((v) => v.type === 'time_window').length ?? 0;
    const noLocation = proposal?.unassignable.filter((u) => u.reason === 'no_location').length ?? 0;
    const overLimit = proposal?.unassignable.filter((u) => u.reason === 'over_limit').length ?? 0;
    const vroomFellBack = Boolean(proposal?.fallback_reason && /^(vroom_|locked_waypoints)/.test(proposal.fallback_reason));

    const engineNote = !proposal
        ? t('routeOptimise.offlineEstimate')
        : estimate
          ? t('routeOptimise.straightLine')
          : [proposal.engine === 'vroom' ? t('routeOptimise.engineVroom') : t('routeOptimise.engineBuiltin'), vroomFellBack ? t('routeOptimise.vroomFallback') : null].filter(Boolean).join(' ');

    return (
        <YStack flex={1} backgroundColor="$background" testID="optimise-preview">
            <ScrollView style={screen} contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 10, gap: 14, paddingBottom: space[5] }}>
                <YStack gap={4} paddingHorizontal={2}>
                    <Heading fontSize={20}>{t('optimise.title')}</Heading>
                    <Secondary fontSize={12.5}>{t('optimise.subtitle', { count: remaining.length })}</Secondary>
                </YStack>

                <XStack
                    borderRadius={18}
                    backgroundColor={worse ? '$dangerFill' : '$successFill'}
                    borderWidth={1}
                    borderColor={worse ? '$dangerBorder' : '$successBorder'}
                    padding={15}
                    gap={14}
                    alignItems="center"
                    testID="optimise-saving"
                >
                    {deltaS != null ? <Stat value={signed(deltaS, formatDuration)} label={t('optimise.timeSaved')} tone={tone} testID="optimise-time" /> : null}
                    {deltaS != null ? <YStack width={1} height={38} backgroundColor={worse ? '$dangerBorder' : '$successBorder'} /> : null}
                    {deltaM != null ? <Stat value={signed(deltaM, (m) => formatMeters(m, units))} label={t('optimise.distanceSaved')} tone={tone} testID="optimise-distance" /> : null}
                    {deltaM != null ? <YStack width={1} height={38} backgroundColor={worse ? '$dangerBorder' : '$successBorder'} /> : null}
                    <Stat value={String(moved)} label={t('optimise.moved')} tone="primary" flex={0.8} testID="optimise-moved" />
                </XStack>

                {notice === 'conflict' || stale ? (
                    <Banner tone="warning" message={t('routeOptimise.dispatchChanged')} action={{ label: t('routeOptimise.planAgain'), onPress: () => void ask(), busy: isPlanning }} testID="optimise-conflict" />
                ) : null}
                {notice === 'pending' ? <Banner tone="brand" message={t('routeOptimise.sentForApproval')} action={{ label: t('common.done'), onPress: () => onDone?.() }} testID="optimise-pending" /> : null}
                {notice === 'failed' ? <Banner tone="danger" message={t('optimise.failed')} testID="optimise-failed" /> : null}
                {!isOnline ? <Banner tone="neutral" message={t('routeOptimise.needsSignal')} testID="optimise-offline" /> : null}
                {worse ? <Banner tone="warning" message={t('optimise.worse')} testID="optimise-worse" /> : null}
                {lateCount > 0 ? <Banner tone="warning" message={t('routeOptimise.lateWarning', { count: lateCount })} testID="optimise-late" /> : null}
                {shiftEnd ? <Banner tone="warning" message={t('routeOptimise.shiftEnd', { time: formatClock(shiftEnd.shift_end) })} testID="optimise-shift-end" /> : null}
                {noLocation > 0 ? <Banner tone="neutral" message={t('routeOptimise.noLocation', { count: noLocation })} testID="optimise-no-location" /> : null}
                {overLimit > 0 ? <Banner tone="neutral" message={t('routeOptimise.overLimit', { count: overLimit })} testID="optimise-over-limit" /> : null}
                {!position && !proposal ? <Banner tone="neutral" message={t('optimise.noPositionNote')} testID="optimise-no-position" /> : null}

                <XStack gap={10}>
                    <Column label={t('optimise.current')} rows={before} totals={beforeTotals} units={units} t={t} testID="optimise-before" />
                    <YStack width={22} alignItems="center" justifyContent="center" paddingTop={24}>
                        <ArrowRight color={theme.primary?.val as string} />
                    </YStack>
                    <Column label={t('optimise.proposed')} rows={after} totals={afterTotals} better={!worse} proposed units={units} t={t} testID="optimise-after" />
                </XStack>
            </ScrollView>

            <YStack paddingHorizontal={18} paddingTop={12} paddingBottom={space[5]} gap={9} testID="optimise-actions">
                <Micro fontSize={11} lineHeight={16} testID="optimise-engine-note">
                    {engineNote}
                </Micro>
                <XStack gap={9}>
                    <Button flex={1} variant="secondary" onPress={onDone} disabled={isSaving} testID="optimise-discard">
                        {t('routeOptimise.keepMine')}
                    </Button>
                    <Button flex={1.7} onPress={() => void use()} loading={isSaving || (isPlanning && !!proposal)} disabled={!proposal || !isOnline || isPlanning || notice === 'pending' || notice === 'conflict' || stale} testID="optimise-apply">
                        {t('routeOptimise.useThisRoute')}
                    </Button>
                </XStack>
            </YStack>
        </YStack>
    );
}

export default OptimisePreviewScreen;
