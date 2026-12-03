/**
 * Hold Optimise: choose what to optimise (round 3, s251, from idea D s213).
 *
 * Which waypoints (everything left; from a waypoint on, picked with Change; only the next
 * few, with a count), what to aim for (least driving time, fewest km, every window), what
 * stays where it is and who fixed it, and whether the day ends at the depot. Its button
 * starts the same optimising modal with what was chosen.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { ScrollView } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body, Micro } from '../../ui/Text';
import { Button } from '../../ui/Button';
import { colorForId } from '../../ui/routeColors';
import { isStopDone, type ManifestStopRecord } from '../../data';
import { lockedByOf } from '../../data/useRouteReorder';
import type { OptimiseAim, OptimiseScope } from '../../data/useOptimiseRun';
import { LockIcon, PinIcon, RowMark, Tick } from './parts';
import { Glyph } from '../jobs/parts';

type T = (key: string, options?: Record<string, unknown>) => string;

export interface ScopeChoice {
    scope: OptimiseScope;
    aim: OptimiseAim;
    endAtDepot: boolean | null;
}

function Radio({ on }: { on: boolean }) {
    return (
        <YStack width={22} height={22} borderRadius={11} borderWidth={2} borderColor={on ? '$primary' : '$border'} alignItems="center" justifyContent="center" flexShrink={0}>
            {on ? <YStack width={10} height={10} borderRadius={5} backgroundColor="$primary" /> : null}
        </YStack>
    );
}

function Option({ on, first, title, sub, aside, onPress, disabled, testID }: { on: boolean; first?: boolean; title: string; sub: string; aside?: ReactNode; onPress?: () => void; disabled?: boolean; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            gap={12}
            minHeight={56}
            paddingVertical={8}
            paddingHorizontal={12}
            borderTopWidth={first ? 0 : 1}
            borderColor="$border"
            backgroundColor={on ? '$primaryFill' : 'transparent'}
            opacity={disabled ? 0.5 : 1}
            onPress={disabled ? undefined : onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            testID={testID}
        >
            <Radio on={on} />
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} lineHeight={20} fontWeight="800">
                    {title}
                </Body>
                <Body fontSize={12} lineHeight={16} tone="secondary">
                    {sub}
                </Body>
            </YStack>
            {aside}
        </XStack>
    );
}

function Stepper({ value, min, max, onChange, t }: { value: number; min: number; max: number; onChange: (n: number) => void; t: T }) {
    const theme = useTheme();
    const step = (d: number) => onChange(Math.max(min, Math.min(max, value + d)));
    const btn = (d: number, label: string, path: string) => (
        <YStack
            width={36}
            height={36}
            borderRadius={18}
            borderWidth={1}
            borderColor="$border"
            backgroundColor="$surfaceRaised"
            alignItems="center"
            justifyContent="center"
            opacity={(d < 0 ? value <= min : value >= max) ? 0.4 : 1}
            onPress={() => step(d)}
            accessibilityRole="button"
            accessibilityLabel={label}
            hitSlop={4}
        >
            <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
                <Path d={path} stroke={theme.textPrimary?.val as string} strokeWidth={3} strokeLinecap="round" />
            </Svg>
        </YStack>
    );
    return (
        <XStack alignItems="center" gap={8} flexShrink={0} testID="optimise-scope-count">
            {btn(-1, t('optimiseFlow.scope.fewer'), 'M5 12h14')}
            <Body width={18} textAlign="center" fontSize={17} lineHeight={22} fontWeight="800" tabular>
                {value}
            </Body>
            {btn(1, t('optimiseFlow.scope.more'), 'M12 5v14M5 12h14')}
        </XStack>
    );
}

function nameOf(stop: ManifestStopRecord, t: T): string {
    return (stop.place?.name as string | undefined) ?? (stop.label as string | undefined) ?? stop.place?.address ?? t('jobs.kind.waypoint');
}

export function ScopeSheet({
    manifestId,
    stops,
    returnsToDepot,
    initial,
    onClose,
    onStart,
    t,
}: {
    manifestId: string;
    stops: ManifestStopRecord[];
    /** The vehicle's return-to-depot, when the route says. */
    returnsToDepot?: boolean;
    initial?: Partial<ScopeChoice>;
    onClose: () => void;
    onStart: (choice: ScopeChoice) => void;
    t: T;
}) {
    const theme = useTheme();
    const done = stops.filter(isStopDone).length;
    const arrived = stops.some((s) => s.status === 'arrived');
    const pending = useMemo(() => stops.filter((s) => !isStopDone(s) && s.status !== 'arrived'), [stops]);
    // The one being headed to stays first, so it is never a start, and "everything" is the ones after it.
    const after = arrived ? pending : pending.slice(1);
    const startable = after.filter((s) => !s.locked);

    const [kind, setKind] = useState<'all' | 'from' | 'next'>(initial?.scope?.type ?? 'all');
    const [fromId, setFromId] = useState<string | undefined>(initial?.scope?.type === 'from' ? initial.scope.stopId : startable[Math.min(1, startable.length - 1)]?.id);
    const [count, setCount] = useState(initial?.scope?.type === 'next' ? initial.scope.count : Math.min(4, Math.max(2, pending.length - 1)));
    const [aim, setAim] = useState<OptimiseAim>(initial?.aim ?? 'time');
    const depotStop = pending.filter((s) => s.kind === 'depot').pop();
    const showDepot = Boolean(depotStop) || returnsToDepot !== undefined;
    const [endAtDepot, setEndAtDepot] = useState<boolean>(initial?.endAtDepot ?? Boolean(returnsToDepot));
    const [picking, setPicking] = useState(false);

    const fixed = pending.filter((s) => s.locked);
    const fromIndex = pending.findIndex((s) => s.id === fromId);
    const fromStop = fromIndex >= 0 ? pending[fromIndex] : undefined;
    const seqOf = (id: string) => done + (arrived ? 1 : 0) + pending.findIndex((s) => s.id === id) + 1;

    // How many this run can move, for the button.
    const moving = useMemo(() => {
        if (kind === 'from') return fromIndex >= 0 ? pending.slice(fromIndex).filter((s) => !s.locked).length : 0;
        if (kind === 'next') return after.slice(0, Math.max(0, count - (arrived ? 0 : 1))).filter((s) => !s.locked).length;
        return after.filter((s) => !s.locked).length;
    }, [after, arrived, count, fromIndex, kind, pending]);

    const start = () => {
        const scope: OptimiseScope = kind === 'from' && fromId ? { type: 'from', stopId: fromId } : kind === 'next' ? { type: 'next', count } : { type: 'all' };
        onStart({ scope, aim, endAtDepot: showDepot ? endAtDepot : null });
    };

    if (picking) {
        return (
            <YStack flex={1} gap={12} testID="optimise-scope-pick">
                <XStack alignItems="center" gap={10}>
                    <YStack width={40} height={40} borderRadius={20} borderWidth={1} borderColor="$border" backgroundColor="$surface" alignItems="center" justifyContent="center" onPress={() => setPicking(false)} accessibilityRole="button" accessibilityLabel={t('common.back')}>
                        <Glyph name="chevronLeft" size={18} color={theme.textPrimary?.val as string} strokeWidth={2.4} />
                    </YStack>
                    <YStack flex={1} minWidth={0}>
                        <Micro fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="brand">
                            {t('optimiseFlow.scope.fromCaps')}
                        </Micro>
                        <Body fontSize={20} lineHeight={26} fontWeight="800">
                            {t('optimiseFlow.scope.pickTitle')}
                        </Body>
                    </YStack>
                </XStack>
                <Body fontSize={13} lineHeight={18} tone="secondary">
                    {t('optimiseFlow.scope.pickNote')}
                </Body>
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 8 }}>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" accessibilityRole="radiogroup">
                        {pending.map((stop, i) => {
                            const heading = !arrived && i === 0;
                            const by = lockedByOf(stop);
                            const disabled = heading || Boolean(by);
                            const sub = heading ? t('optimiseFlow.scope.headingStays') : by === 'driver' ? t('optimiseFlow.scope.pinnedStays') : by ? t('optimiseFlow.scope.lockedStays') : ((stop.place?.address as string | undefined) ?? '');
                            const color = stop.order?.id ? colorForId(stop.order.id) : (theme.primary?.val as string);
                            const on = stop.id === fromId;
                            return (
                                <XStack
                                    key={stop.id}
                                    alignItems="center"
                                    gap={12}
                                    minHeight={56}
                                    paddingVertical={8}
                                    paddingHorizontal={12}
                                    borderTopWidth={i === 0 ? 0 : 1}
                                    borderColor="$border"
                                    backgroundColor={on ? '$primaryFill' : 'transparent'}
                                    opacity={disabled ? 0.5 : 1}
                                    onPress={disabled ? undefined : () => setFromId(stop.id)}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: on, disabled }}
                                    testID={`optimise-scope-from-${stop.id}`}
                                >
                                    {disabled ? <YStack width={22} /> : <Radio on={on} />}
                                    <RowMark label={String(seqOf(stop.id))} color={color} />
                                    <YStack flex={1} minWidth={0} gap={1}>
                                        <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                            {nameOf(stop, t)}
                                        </Body>
                                        <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                                            {sub}
                                        </Body>
                                    </YStack>
                                </XStack>
                            );
                        })}
                    </YStack>
                </ScrollView>
                <Button marginTop="auto" disabled={!fromStop} onPress={() => setPicking(false)} testID="optimise-scope-pick-done">
                    {fromStop ? t('optimiseFlow.scope.optimiseFrom', { name: nameOf(fromStop, t) }) : t('optimiseFlow.scope.pickTitle')}
                </Button>
            </YStack>
        );
    }

    return (
        <YStack flex={1} gap={12} testID="optimise-scope">
            <XStack alignItems="center" gap={10}>
                <YStack flex={1} minWidth={0}>
                    <Body fontSize={22} lineHeight={28} fontWeight="800">
                        {t('optimiseFlow.scope.title')}
                    </Body>
                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                        {t('optimiseFlow.subtitle', { id: manifestId, count: pending.length + (arrived ? 1 : 0) })}
                    </Body>
                </YStack>
                <YStack width={40} height={40} borderRadius={20} borderWidth={1} borderColor="$border" backgroundColor="$surface" alignItems="center" justifyContent="center" onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} testID="optimise-scope-close">
                    <Glyph name="close" size={16} color={theme.textPrimary?.val as string} strokeWidth={2.8} />
                </YStack>
            </XStack>

            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
                <YStack gap={6}>
                    <Micro fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="secondary">
                        {t('optimiseFlow.scope.which')}
                    </Micro>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" accessibilityRole="radiogroup">
                        <Option first on={kind === 'all'} title={t('optimiseFlow.scope.all')} sub={t('optimiseFlow.scope.allSub', { count: after.length })} onPress={() => setKind('all')} testID="optimise-scope-all" />
                        <Option
                            on={kind === 'from'}
                            title={kind === 'from' && fromStop ? t('optimiseFlow.scope.fromNamed', { name: nameOf(fromStop, t) }) : t('optimiseFlow.scope.from')}
                            sub={
                                kind === 'from' && fromStop
                                    ? t('optimiseFlow.scope.fromSub', { first: seqOf(fromStop.id), last: stops.length, count: fromIndex })
                                    : t('optimiseFlow.scope.fromHint')
                            }
                            disabled={!startable.length}
                            onPress={() => {
                                setKind('from');
                                if (!fromId) setPicking(true);
                            }}
                            aside={
                                kind === 'from' ? (
                                    <Body fontSize={14} lineHeight={18} fontWeight="800" tone="brand" paddingHorizontal={4} onPress={() => setPicking(true)} accessibilityRole="button" testID="optimise-scope-change">
                                        {t('optimiseFlow.scope.change')}
                                    </Body>
                                ) : undefined
                            }
                            testID="optimise-scope-from"
                        />
                        <Option
                            on={kind === 'next'}
                            title={kind === 'next' ? t('optimiseFlow.scope.nextCount', { count }) : t('optimiseFlow.scope.next')}
                            sub={t('optimiseFlow.scope.nextSub')}
                            onPress={() => setKind('next')}
                            aside={kind === 'next' ? <Stepper value={count} min={2} max={Math.min(50, Math.max(2, pending.length))} onChange={setCount} t={t} /> : undefined}
                            testID="optimise-scope-next"
                        />
                    </YStack>
                </YStack>

                <YStack gap={6}>
                    <Micro fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="secondary">
                        {t('optimiseFlow.aim.label')}
                    </Micro>
                    <XStack gap={8} flexWrap="wrap" accessibilityRole="radiogroup">
                        {(['time', 'distance', 'windows'] as const).map((value) => (
                            <XStack
                                key={value}
                                height={40}
                                paddingHorizontal={14}
                                borderRadius={20}
                                alignItems="center"
                                borderWidth={1}
                                borderColor={aim === value ? '$primary' : '$border'}
                                backgroundColor={aim === value ? '$primaryFill' : '$surfaceRaised'}
                                onPress={() => setAim(value)}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: aim === value }}
                                testID={`optimise-aim-${value}`}
                            >
                                <Body fontSize={14} lineHeight={18} fontWeight="700" tone={aim === value ? 'brand' : 'secondary'}>
                                    {t(`optimiseFlow.aim.${value}`)}
                                </Body>
                            </XStack>
                        ))}
                    </XStack>
                </YStack>

                {fixed.length ? (
                    <YStack gap={6}>
                        <Micro fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="secondary">
                            {t('optimiseFlow.scope.stays')}
                        </Micro>
                        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                            {fixed.map((stop, i) => {
                                const by = lockedByOf(stop);
                                return (
                                    <XStack key={stop.id} alignItems="center" gap={10} height={48} paddingHorizontal={12} borderTopWidth={i === 0 ? 0 : 1} borderColor="$border">
                                        {by === 'driver' ? <PinIcon color={theme.primary?.val as string} /> : <LockIcon color={theme.warningText?.val as string} size={16} />}
                                        <Body flex={1} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                            {nameOf(stop, t)}
                                        </Body>
                                        <Body fontSize={12} lineHeight={16} tone={by === 'driver' ? 'brand' : 'warning'}>
                                            {by === 'driver' ? t('optimiseFlow.scope.pinnedByYou') : t('optimiseFlow.scope.dispatch')}
                                        </Body>
                                    </XStack>
                                );
                            })}
                        </YStack>
                    </YStack>
                ) : null}

                {showDepot ? (
                    <XStack
                        alignItems="center"
                        gap={12}
                        minHeight={52}
                        paddingHorizontal={12}
                        borderRadius={16}
                        backgroundColor="$surface"
                        borderWidth={1}
                        borderColor="$border"
                        onPress={() => setEndAtDepot((v) => !v)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: endAtDepot }}
                        testID="optimise-end-at-depot"
                    >
                        <YStack flex={1} paddingVertical={8}>
                            <Body fontSize={15} lineHeight={20} fontWeight="800">
                                {depotStop ? t('optimiseFlow.scope.endAt', { name: nameOf(depotStop, t) }) : t('optimiseFlow.scope.endAtStart')}
                            </Body>
                            <Body fontSize={12} lineHeight={16} tone="secondary">
                                {t('optimiseFlow.scope.endAtSub')}
                            </Body>
                        </YStack>
                        <YStack width={22} height={22} borderRadius={6} borderWidth={2} borderColor={endAtDepot ? '$primary' : '$border'} backgroundColor={endAtDepot ? '$primary' : 'transparent'} alignItems="center" justifyContent="center">
                            {endAtDepot ? <Tick color={theme.onPrimary?.val as string} size={14} width={3.4} /> : null}
                        </YStack>
                    </XStack>
                ) : null}
            </ScrollView>

            <Button marginTop="auto" disabled={moving < 2 && kind !== 'all'} onPress={start} testID="optimise-scope-start">
                {kind === 'next' ? t('optimiseFlow.scope.startNext', { count }) : kind === 'from' && fromStop ? t('optimiseFlow.scope.startCount', { count: moving }) : t('optimiseFlow.scope.startAll', { count: moving })}
            </Button>
        </YStack>
    );
}
