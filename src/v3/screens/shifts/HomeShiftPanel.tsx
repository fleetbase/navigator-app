/**
 * The shift on Home — design AJ, Shifts idea A (`ShiftA.dc.html`) and the
 * states board (`ShiftStates.dc.html`) A, B, C, E, G and H.
 *
 * The first thing in the Home sheet while a shift runs:
 *
 *   - **The strip**: today's shift hours, the time left, a bar with the planned
 *     break marked in amber, and where and in what. Tap it for My shifts.
 *     Past the shift's end it stays and counts on in amber (H).
 *   - **Two rings** (online, with the organisation's hours rules): driving
 *     until a break is due, and driving left today. Tap them for My hours.
 *   - **Warnings** over the strip: a break due within 30 minutes (A, again at
 *     15), and a limit reached (B). They never stop the job.
 *   - Offline before today's shift: when it starts (C). No shift today: when
 *     the next one is (E).
 *
 * Organisations that do not plan shifts never see the strip; the rings show
 * only with hours rules, and only while online.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock } from '../../format';
import { useDeviceLocation, useDuty } from '../../shell';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { mondayOf, useHours, useShiftWeek, type Hours, type Shift } from '../../data/shifts';
import { liveHours, reconcileBreak, useDrivingMeter, useLocalBreak } from '../../data/breakStore';
import { hm, hoursOf, dayMonth } from './words';
import { Ring, ShiftButton, ShiftIcon, ShiftMessage } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;

/** A break due within this is said on Home (A); again at the second mark. */
const WARN_FIRST_S = 30 * 60;
const WARN_SECOND_S = 15 * 60;
/** Under these the first ring is amber, then red. */
const AMBER_S = 90 * 60;
const RED_S = 15 * 60;

/** The waypoint the driver asked to break after; the break opens when it is done. */
let breakAfter: string | null = null;

export interface HomeShiftPanelProps {
    driverId?: string;
    /** Online or on a break. */
    onDuty: boolean;
    reloadToken?: number;
    /** The waypoint being headed to, for "after this waypoint" and the warning's sum. */
    next?: { key: string; name?: string; etaSeconds?: number | null };
    /** What is left of the day's work, for past the end of the shift (H). */
    remaining?: { waypoints: number; finishAt?: string | null };
    onTakeBreak?: () => void;
    onOpenShifts?: () => void;
    onOpenHours?: () => void;
}

/** The live clocks: the server's, moved on by the phone every half minute. */
export function useLiveClocks(driverId: string | undefined, enabled: boolean, reloadToken: number | string = 0): { clocks: Hours | null; refresh: () => Promise<void>; failed: boolean } {
    const { hours, fetchedAt, refresh, failed } = useHours(driverId, reloadToken, enabled);
    const position = useDeviceLocation();
    useDrivingMeter(enabled ? position : null);
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (!enabled) return;
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, [enabled]);
    useEffect(() => {
        if (driverId && hours) reconcileBreak(driverId, hours);
    }, [driverId, hours]);
    const clocks = useMemo(() => (enabled ? liveHours(hours, fetchedAt, now) : null), [enabled, hours, fetchedAt, now]);
    return { clocks, refresh, failed };
}

export function HomeShiftPanel({ driverId, onDuty, reloadToken = 0, next, remaining, onTakeBreak, onOpenShifts, onOpenHours }: HomeShiftPanelProps) {
    const { t } = useTranslation();
    const settings = useNavigatorSettings();
    const { week } = useShiftWeek(driverId, mondayOf(), reloadToken, settings.shifts);
    const { clocks } = useLiveClocks(driverId, !!settings.hoursRules && onDuty, reloadToken);
    const onBreak = !!useLocalBreak(driverId);
    const startingBreak = useStartingBreak();
    const [dismissed, setDismissed] = useState<string | null>(null);

    // "Break after this waypoint": once the waypoint is done (the next one is another), the break opens.
    const nextKey = next?.key;
    const previousKey = useRef(nextKey);
    useEffect(() => {
        if (breakAfter && previousKey.current === breakAfter && nextKey !== breakAfter) {
            breakAfter = null;
            onTakeBreak?.();
        }
        previousKey.current = nextKey;
    }, [nextKey, onTakeBreak]);

    const now = Date.now();
    const today = week?.today ?? null;
    const todayEnded = !!today?.end_at && Date.parse(today.end_at) < now;
    const blocks: ReactNode[] = [];

    /* -- Warnings (A, B) ------------------------------------------------------------- */
    if (clocks?.rules && onDuty && !onBreak) {
        const limit = limitReached(clocks);
        const breakLeft = clocks.break?.left_s ?? Infinity;
        const neededMin = Math.round((clocks.break?.needed_s ?? clocks.rules.break_length_s) / 60);
        if (limit) {
            blocks.push(
                <ShiftMessage key="limit" tone="danger" icon="warning" title={limitTitle(limit, clocks, t)} body={limit === 'break' ? t('shifts.home.limitBreakBody', { minutes: neededMin }) : t('shifts.home.limitDayBody')} testID="shift-limit">
                    {onTakeBreak && settings.breaks ? (
                        <XStack gap={8}>
                            <ShiftButton label={t('shifts.startBreak')} busy={startingBreak} onPress={onTakeBreak} testID="shift-limit-break" />
                        </XStack>
                    ) : null}
                </ShiftMessage>
            );
        } else if (breakLeft > 0 && breakLeft <= WARN_FIRST_S) {
            const mark = `${clocks.break?.due_at ?? ''}|${breakLeft <= WARN_SECOND_S ? 2 : 1}`;
            if (dismissed !== mark) {
                const minutes = Math.max(1, Math.ceil(breakLeft / 60));
                const after = next?.name && next.etaSeconds != null && next.etaSeconds < breakLeft ? Math.floor((breakLeft - next.etaSeconds) / 60) : null;
                blocks.push(
                    <ShiftMessage
                        key="due"
                        tone="warning"
                        icon="clock"
                        title={t('shifts.home.dueIn', { minutes })}
                        body={after != null ? t('shifts.home.dueAfter', { place: next?.name, minutes: after }) : t('shifts.home.duePlan', { minutes: neededMin })}
                        testID="shift-break-due"
                    >
                        <XStack gap={8}>
                            <ShiftButton kind="secondary" label={t('shifts.home.later')} onPress={() => setDismissed(mark)} testID="shift-break-later" />
                            {settings.breaks && onTakeBreak ? (
                                next?.key ? (
                                    <ShiftButton
                                        label={t('shifts.home.afterWaypoint')}
                                        onPress={() => {
                                            breakAfter = next.key;
                                            setDismissed(mark);
                                        }}
                                        testID="shift-break-after"
                                    />
                                ) : (
                                    <ShiftButton label={t('shifts.startBreak')} busy={startingBreak} onPress={onTakeBreak} testID="shift-break-now" />
                                )
                            ) : null}
                        </XStack>
                    </ShiftMessage>
                );
            }
        }
    }

    /* -- The strip (A, H), or when the shift starts (C, E) ---------------------------- */
    if (settings.shifts && week) {
        if (today && onDuty && todayEnded) {
            blocks.push(<Overtime key="overtime" shift={today} remaining={remaining} t={t} onPress={onOpenShifts} />);
        } else if (today && onDuty) {
            blocks.push(<Strip key="strip" shift={today} t={t} onPress={onOpenShifts} />);
        } else if (today && !onDuty && !todayEnded) {
            blocks.push(<StartsAt key="starts" shift={today} t={t} onPress={onOpenShifts} />);
        } else if (!today && !onDuty && week.next?.date) {
            blocks.push(
                <YStack key="none" onPress={onOpenShifts} pressStyle={onOpenShifts ? { opacity: 0.85 } : undefined} accessibilityRole={onOpenShifts ? 'button' : undefined}>
                    <ShiftMessage tone="neutral" icon="calendar" title={t('shifts.home.noShift')} body={t('shifts.home.noShiftBody', { day: dayMonth(week.next.date), hours: hoursOf(week.next) })} testID="shift-none-today" />
                </YStack>
            );
        }
    }

    /* -- The rings ------------------------------------------------------------------- */
    if (clocks?.rules && onDuty && clocks.break && clocks.day) {
        const breakLeft = clocks.break.left_s;
        const dayLeft = clocks.day.left_s;
        const breakTone = breakLeft <= RED_S ? 'dangerText' : breakLeft <= AMBER_S ? 'warningText' : 'successText';
        const dayTone = dayLeft <= RED_S ? 'dangerText' : dayLeft <= 60 * 60 ? 'warningText' : 'successText';
        blocks.push(
            <XStack key="rings" gap={8} testID="shift-rings">
                <RingCard share={breakLeft / clocks.break.limit_s} color={breakTone} valueTone={breakTone === 'successText' ? undefined : breakTone} value={hm(breakLeft)} label={t('shifts.home.untilBreak')} onPress={onOpenHours} testID="shift-ring-break" />
                <RingCard share={dayLeft / clocks.day.limit_s} color={dayTone} valueTone={dayTone === 'successText' ? undefined : dayTone} value={hm(dayLeft)} label={t('shifts.home.leftToday')} onPress={onOpenHours} testID="shift-ring-day" />
            </XStack>
        );
    }

    if (!blocks.length) return null;
    return (
        <YStack gap={12} testID="home-shift">
            {blocks}
        </YStack>
    );
}

/** Which limit is reached, if any: driving with no break, driving today, time on duty. */
export function limitReached(clocks: Hours): 'break' | 'day' | 'duty' | null {
    if (!clocks.rules || !clocks.on_duty) return null;
    if (clocks.break && clocks.break.left_s <= 0) return 'break';
    if (clocks.day && clocks.day.left_s <= 0) return 'day';
    if (clocks.duty && clocks.duty.left_s <= 0) return 'duty';
    return null;
}

export function limitTitle(limit: 'break' | 'day' | 'duty', clocks: Hours, t: T): string {
    if (limit === 'break') return t('shifts.home.limitBreak', { hours: hm(clocks.break?.limit_s) });
    if (limit === 'day') return t('shifts.home.limitDay', { hours: hm(clocks.day?.limit_s) });
    return t('shifts.home.limitDuty', { hours: hm(clocks.duty?.limit_s) });
}

function RingCard({ share, color, valueTone, value, label, onPress, testID }: { share: number; color: string; valueTone?: string; value: string; label: string; onPress?: () => void; testID?: string }) {
    return (
        <XStack
            flex={1}
            minWidth={0}
            alignItems="center"
            gap={10}
            padding={12}
            borderRadius={18}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.85 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={`${value} ${label}`}
            testID={testID}
        >
            <Ring share={share} color={color} />
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={22} lineHeight={26} fontWeight="800" tabular numberOfLines={1} {...(valueTone ? { color: `$${valueTone}` as never } : {})}>
                    {value}
                </Body>
                <Secondary fontSize={12} lineHeight={15}>
                    {label}
                </Secondary>
            </YStack>
        </XStack>
    );
}

/** What the shift is in and where: "Break planned 11:30 · Swanage depot · Sprinter 316 WD68 KXR". */
function ShiftLine({ shift, t, extra }: { shift: Shift; t: T; extra?: string[] }) {
    const parts = [
        ...(extra ?? []),
        shift.break?.start_at ? t('shifts.home.breakPlanned', { time: formatClock(shift.break.start_at) }) : undefined,
        shift.depot?.name,
        shift.vehicle?.name ?? undefined,
    ].filter(Boolean) as string[];
    if (!parts.length && !shift.vehicle?.plate) return null;
    return (
        <Secondary fontSize={12} lineHeight={16} tabular>
            {parts.join(' · ')}
            {shift.vehicle?.plate ? (
                <>
                    {parts.length ? ' ' : ''}
                    <Secondary fontFamily="$mono" fontSize={12}>
                        {shift.vehicle.plate}
                    </Secondary>
                </>
            ) : null}
        </Secondary>
    );
}

function Strip({ shift, t, onPress }: { shift: Shift; t: T; onPress?: () => void }) {
    const start = Date.parse(shift.start_at ?? '');
    const end = Date.parse(shift.end_at ?? '');
    const now = Date.now();
    const length = end - start;
    const share = length > 0 ? Math.max(0, Math.min(1, (now - start) / length)) : 0;
    const breakAt = shift.break?.start_at ? Date.parse(shift.break.start_at) : NaN;
    const tick = length > 0 && Number.isFinite(breakAt) ? Math.max(0, Math.min(1, (breakAt - start) / length)) : null;
    const started = now >= start;
    return (
        <YStack
            gap={8}
            paddingVertical={12}
            paddingHorizontal={14}
            borderRadius={18}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.85 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            testID="shift-strip"
        >
            <XStack alignItems="center" gap={8}>
                <ShiftIcon name="clock" size={16} color="infoText" />
                <Body flex={1} fontSize={15} fontWeight="800" tabular numberOfLines={1}>
                    {started ? t('shifts.home.onShift', { hours: hoursOf(shift) }) : t('shifts.home.shiftToday', { hours: hoursOf(shift) })}
                </Body>
                <Secondary fontSize={13} tabular numberOfLines={1}>
                    {started ? t('shifts.home.left', { time: hm((end - now) / 1000) }) : t('shifts.home.startsIn', { time: hm((start - now) / 1000) })}
                </Secondary>
                {onPress ? <ShiftIcon name="chevron" size={16} color="textSecondary" strokeWidth={2.6} /> : null}
            </XStack>
            <YStack height={6} borderRadius={3} backgroundColor="$border">
                <YStack position="absolute" left={0} top={0} bottom={0} width={`${share * 100}%`} borderRadius={3} backgroundColor="$primary" />
                {tick != null ? <YStack position="absolute" left={`${tick * 100}%`} top={-3} width={3} height={12} borderRadius={2} backgroundColor="$warningText" /> : null}
            </YStack>
            <ShiftLine shift={shift} t={t} />
        </YStack>
    );
}

/** H: past the end of the shift, the strip stays and counts on in amber. */
function Overtime({ shift, remaining, t, onPress }: { shift: Shift; remaining?: HomeShiftPanelProps['remaining']; t: T; onPress?: () => void }) {
    const start = Date.parse(shift.start_at ?? '');
    const end = Date.parse(shift.end_at ?? '');
    const now = Date.now();
    const over = Math.max(0, now - end);
    const share = end - start + over > 0 ? over / (end - start + over) : 0;
    const left = remaining && remaining.waypoints > 0 ? [t('shifts.home.waypointsLeft', { count: remaining.waypoints }), remaining.finishAt ? t('shifts.home.about', { time: formatClock(remaining.finishAt) }) : undefined].filter(Boolean).join(' · ') : null;
    return (
        <YStack
            gap={8}
            paddingVertical={12}
            paddingHorizontal={14}
            borderRadius={16}
            backgroundColor="$surface"
            borderWidth={1.5}
            borderColor="$warningBorder"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.85 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            testID="shift-overtime"
        >
            <XStack alignItems="center" gap={8}>
                <Body flex={1} fontSize={15} fontWeight="800" tabular numberOfLines={1}>
                    {t('shifts.home.ended', { time: formatClock(shift.end_at) })}
                </Body>
                <Body fontSize={13} fontWeight="800" tabular tone="warning">
                    {t('shifts.home.over', { time: hm(over / 1000) })}
                </Body>
            </XStack>
            <YStack height={6} borderRadius={3} backgroundColor="$primary" overflow="hidden">
                <YStack position="absolute" right={0} top={0} bottom={0} width={`${share * 100}%`} backgroundColor="$warningText" />
            </YStack>
            {left ? (
                <Secondary fontSize={13} tabular>
                    {left}
                </Secondary>
            ) : null}
        </YStack>
    );
}

/** C: offline, today's shift has not begun. Going online is Home's own button. */
function StartsAt({ shift, t, onPress }: { shift: Shift; t: T; onPress?: () => void }) {
    const facts = [shift.depot?.name, shift.vehicle?.name ?? undefined].filter(Boolean) as string[];
    const work = shift.work?.waypoints ? t('shifts.home.waypoints', { count: shift.work.waypoints }) : undefined;
    return (
        <YStack
            gap={10}
            padding={14}
            borderRadius={16}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.85 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            testID="shift-starts"
        >
            <XStack alignItems="center" gap={10}>
                <YStack width={10} height={10} borderRadius={5} backgroundColor="$textMuted" />
                <Body fontSize={14} fontWeight="700" color="$textSecondary">
                    {t('shifts.home.offline')}
                </Body>
            </XStack>
            <Body fontSize={22} lineHeight={26} fontWeight="800" tabular>
                {t('shifts.home.startsAt', { time: formatClock(shift.start_at) })}
            </Body>
            {facts.length || shift.vehicle?.plate || work ? (
                <Body fontSize={14} color="$textSecondary" tabular>
                    {facts.join(' · ')}
                    {shift.vehicle?.plate ? (
                        <>
                            {facts.length ? ' ' : ''}
                            <Body fontFamily="$mono" fontSize={14} color="$textSecondary">
                                {shift.vehicle.plate}
                            </Body>
                        </>
                    ) : null}
                    {work ? `${facts.length || shift.vehicle?.plate ? ' · ' : ''}${work}` : ''}
                </Body>
            ) : null}
        </YStack>
    );
}

/** Take a break, next to Navigate (A). On a break, it opens the break screen. */
export function TakeBreakButton({ onPress, onBreak, t, flex }: { onPress?: () => void; onBreak?: boolean; t: T; flex?: number }) {
    const starting = useStartingBreak() && !onBreak;
    return (
        <XStack
            flex={flex}
            flexShrink={0}
            height={56}
            alignItems="center"
            justifyContent="center"
            gap={8}
            paddingHorizontal={18}
            borderRadius={16}
            backgroundColor={onBreak ? '$successFill' : '$surface'}
            borderWidth={1}
            borderColor={onBreak ? '$successBorder' : '$border'}
            onPress={starting ? undefined : onPress}
            pressStyle={onPress && !starting ? { opacity: 0.8 } : undefined}
            accessibilityRole="button"
            accessibilityLabel={onBreak ? t('shifts.onBreak') : t('shifts.takeBreak')}
            accessibilityState={{ busy: starting, disabled: starting }}
            testID="home-take-break"
        >
            {starting ? <Spinner size="small" color={'$textPrimary' as never} /> : <ShiftIcon name="cup" size={18} color={onBreak ? 'successText' : 'textPrimary'} />}
            <Body fontSize={16} fontWeight="700" numberOfLines={1} {...(onBreak ? { tone: 'success' as const } : {})}>
                {onBreak ? t('shifts.onBreak') : t('shifts.takeBreak')}
            </Body>
        </XStack>
    );
}

/**
 * A break is being started: the duty change is under way and heading for a break
 * (the duty is set to it optimistically with the tap). False outside a DutyProvider.
 */
function useStartingBreak(): boolean {
    try {
        const { isChanging, duty } = useDuty();
        return isChanging && duty === 'break';
    } catch {
        return false;
    }
}
