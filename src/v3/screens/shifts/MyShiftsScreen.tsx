/**
 * My shifts — design AJ, Shifts idea B (`ShiftB.dc.html`), and the states
 * board's D (changed by dispatch), F (availability sent, then approved) and G
 * (no signal).
 *
 * One week a screen; swipe for the next or the one before. Past days are grey
 * with the hours worked; today is open with where, in what, the planned break
 * and how much work is on it. A shift dispatch changed is marked in amber until
 * the driver has seen it (tap it, then Got it).
 *
 * Below, the hours the driver can work each weekday. Edit opens a sheet: each
 * day from, to, or off. What the driver changes, and time away, go to dispatch
 * as a request; the shifts do not change until dispatch plans them. A waiting
 * request can be taken back.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { ScrollView } from '../../ui/Scroll';
import { Skeleton } from '../../ui/Banner';
import { FailureState } from '../../ui/FailureState';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock } from '../../format';
import { useSync } from '../../shell';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { addDays, dayKeyOf, mondayOf, useAvailability, useShiftWeek, type Shift, type TimeAway, type WeekdayHours } from '../../data/shifts';
import { VehicleHeader } from '../vehicle/parts';
import { FootBar, FootButton } from '../inspection/parts';
import { FactLine, ShiftButton, ShiftIcon, ShiftSheet, StatePill, Stepper } from './parts';
import { compactSpan, dateMonth, dayMonth, dayShort, hm, hoursOf, minutesOf, range, span, timeOf, weekdayName } from './words';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

const STEP_MINUTES = 30;

export interface MyShiftsScreenProps {
    driverId?: string;
    reloadToken?: number;
    /** A shift to open on (a tapped shift-changed push). */
    shiftId?: string;
    onBack?: () => void;
    onMessageDispatch?: () => void;
}

export function MyShiftsScreen({ driverId, reloadToken = 0, shiftId, onBack, onMessageDispatch }: MyShiftsScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { isOnline } = useSync();
    const thisMonday = mondayOf();
    const [monday, setMonday] = useState(thisMonday);
    const shifts = useShiftWeek(driverId, monday, reloadToken);
    const availability = useAvailability(driverId, reloadToken);
    const [opened, setOpened] = useState<Shift | null>(null);
    // "Got it" waits for the server's mark before the sheet closes: busy meanwhile, and one tap only.
    const [seeing, setSeeing] = useState(false);
    const seeingRef = useRef(false);
    const gotIt = (shift: Shift) => {
        if (seeingRef.current) return;
        seeingRef.current = true;
        setSeeing(true);
        void shifts
            .markSeen(shift.id)
            .then(() => setOpened(null))
            .finally(() => {
                seeingRef.current = false;
                setSeeing(false);
            });
    };
    const [editing, setEditing] = useState<number | null>(null);
    const [addingAway, setAddingAway] = useState(false);
    const [withdrawing, setWithdrawing] = useState<{ kind: 'weekly' } | { kind: 'away'; item: TimeAway } | null>(null);
    const [pulled, setPulled] = useState(false);

    // Opened from a push about one shift: show what changed.
    useEffect(() => {
        if (!shiftId || !shifts.week) return;
        const found = shifts.week.shifts.find((shift) => shift.id === shiftId) ?? (shifts.week.today?.id === shiftId ? shifts.week.today : null) ?? (shifts.week.next?.id === shiftId ? shifts.week.next : null);
        if (found?.changed) setOpened(found);
    }, [shiftId, shifts.week]);

    const swipe = useMemo(
        () =>
            Gesture.Pan()
                .runOnJS(true)
                .activeOffsetX([-30, 30])
                .failOffsetY([-15, 15])
                .onEnd((event) => {
                    if (event.translationX < -60) setMonday((day) => addDays(day, 7));
                    else if (event.translationX > 60) setMonday((day) => addDays(day, -7));
                }),
        []
    );

    const week = shifts.week;
    const today = dayKeyOf(new Date());
    const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

    let weekBody;
    if (shifts.isLoading) {
        weekBody = <Skeleton height={340} borderRadius={16} />;
    } else if (!week) {
        weekBody = <FailureState error={shifts.error as never} isOnline={isOnline} onRetry={shifts.refresh} t={t} testID="shifts-error" />;
    } else {
        weekBody = (
            <YStack gap={12}>
                <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID="shifts-week">
                    {days.map((day, index) => {
                        const shift = week.shifts.find((candidate) => candidate.date === day) ?? null;
                        return day === today && shift ? (
                            <TodayRow key={day} shift={shift} first={index === 0} t={t} onPress={shift.changed ? () => setOpened(shift) : undefined} />
                        ) : (
                            <DayRow key={day} day={day} shift={shift} isToday={day === today} past={day < today} first={index === 0} t={t} onPress={shift?.changed ? () => setOpened(shift) : undefined} />
                        );
                    })}
                </YStack>
                <Secondary fontSize={13} tabular testID="shifts-summary">
                    {[
                        monday === thisMonday ? t('shifts.mine.thisWeek', { count: week.week.shifts }) : t('shifts.mine.thatWeek', { count: week.week.shifts }),
                        week.week.planned_s ? t('shifts.mine.planned', { time: hm(week.week.planned_s) }) : undefined,
                        week.week.worked_s ? t('shifts.mine.worked', { time: hm(week.week.worked_s) }) : undefined,
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </Secondary>
                {!isOnline && shifts.readAt ? (
                    <Secondary fontSize={13} tabular testID="shifts-as-of">
                        {t('shifts.mine.asOf', { time: formatClock(new Date(shifts.readAt).toISOString()) })}
                    </Secondary>
                ) : null}
            </YStack>
        );
    }

    const approved = availability.availability?.weekly ?? [];
    const request = availability.availability?.request ?? null;
    const awayItems = (availability.availability?.time_away ?? []).filter((item) => item.status === 'pending' || (item.to ?? '') >= today);
    const queued = availability.sent?.queued ? availability.sent : null;

    return (
        <YStack flex={1} backgroundColor="$background" testID="my-shifts">
            <VehicleHeader
                topInset={topInset}
                title={t('shifts.mine.title')}
                backLabel={t('common.back')}
                onBack={onBack}
                action={
                    <Secondary fontSize={13} tabular numberOfLines={1} testID="shifts-range">
                        {range(monday, addDays(monday, 6))}
                    </Secondary>
                }
                testID="shifts-header"
            />
            <GestureDetector gesture={swipe}>
                <ScrollView
                    style={screen}
                    contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 12 }}
                    refreshControl={
                        <PullRefresh
                            refreshing={pulled}
                            onRefresh={() => {
                                setPulled(true);
                                void Promise.all([shifts.refresh(), availability.refresh()]).finally(() => setPulled(false));
                            }}
                        />
                    }
                >
                    {weekBody}

                    <XStack alignItems="baseline" justifyContent="space-between" marginTop={4}>
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color="$textSecondary">
                            {t('shifts.mine.whenICanWork').toUpperCase()}
                        </Body>
                        <Body fontSize={13} fontWeight="700" color="$infoText" onPress={() => setEditing(1)} accessibilityRole="button" testID="availability-edit">
                            {t('common.edit')}
                        </Body>
                    </XStack>
                    <XStack gap={5} accessibilityRole="none" testID="availability-days">
                        {(approved.length ? approved : blankWeek()).map((day) => (
                            <AvailabilityTile key={day.day} day={day} onPress={() => setEditing(day.day)} />
                        ))}
                    </XStack>

                    {request ? (
                        <RequestCard
                            title={describeRequest(request.days, approved, t)}
                            sub={request.status === 'rejected' ? [request.reviewed_by ? t('shifts.mine.declinedBy', { name: request.reviewed_by }) : t('shifts.mine.declined'), request.decline_reason].filter(Boolean).join(' · ') : queued?.kind === 'weekly' ? t('shifts.mine.waitingToSend') : sentLine(request.sent_at, t)}
                            pill={request.status === 'rejected' ? { label: t('shifts.mine.pillDeclined'), tone: 'danger' } : { label: t('shifts.mine.pillWaiting'), tone: 'neutral' }}
                            onPress={request.status === 'pending' ? () => setWithdrawing({ kind: 'weekly' }) : undefined}
                            action={request.status === 'rejected' && onMessageDispatch ? { label: t('shifts.mine.messageDispatch'), onPress: onMessageDispatch } : undefined}
                            testID="availability-request"
                        />
                    ) : null}

                    {awayItems.map((item) => (
                        <RequestCard
                            key={item.id}
                            icon
                            title={t('shifts.mine.away', { range: item.from && item.to ? range(item.from, item.to) : '' })}
                            sub={
                                item.status === 'approved'
                                    ? [sentLine(item.sent_at, t), item.reviewed_by ? t('shifts.mine.approvedBy', { name: item.reviewed_by }) : undefined].filter(Boolean).join(' · ')
                                    : item.status === 'rejected'
                                      ? [item.reviewed_by ? t('shifts.mine.declinedBy', { name: item.reviewed_by }) : t('shifts.mine.declined'), item.decline_reason].filter(Boolean).join(' · ')
                                      : item.id.startsWith('local-')
                                        ? t('shifts.mine.waitingToSend')
                                        : sentLine(item.sent_at, t)
                            }
                            pill={item.status === 'approved' ? { label: t('shifts.mine.pillApproved'), tone: 'success' } : item.status === 'rejected' ? { label: t('shifts.mine.pillDeclined'), tone: 'danger' } : { label: t('shifts.mine.pillWaiting'), tone: 'neutral' }}
                            onPress={item.status === 'pending' && !item.id.startsWith('local-') ? () => setWithdrawing({ kind: 'away', item }) : undefined}
                            action={item.status === 'rejected' && onMessageDispatch ? { label: t('shifts.mine.messageDispatch'), onPress: onMessageDispatch } : undefined}
                            testID={`time-away-${item.id}`}
                        />
                    ))}
                </ScrollView>
            </GestureDetector>

            <FootBar>
                <FootButton label={t('shifts.mine.addAway')} onPress={() => setAddingAway(true)} testID="time-away-add" />
            </FootBar>

            <ChangedSheet shift={opened} t={t} onClose={() => setOpened(null)} onGotIt={gotIt} busy={seeing} onMessageDispatch={onMessageDispatch} />
            <HoursSheet
                visible={editing != null}
                startDay={editing ?? 1}
                initial={request?.status === 'pending' ? request.days : approved.length ? approved : blankWeek()}
                busy={availability.busy}
                t={t}
                onClose={() => setEditing(null)}
                onSend={(days) => void availability.requestWeekly(days).then((ok) => ok && setEditing(null))}
            />
            <AwaySheet visible={addingAway} busy={availability.busy} t={t} onClose={() => setAddingAway(false)} onSend={(from, to) => void availability.requestTimeAway(from, to).then((ok) => ok && setAddingAway(false))} />
            <ShiftSheet
                visible={!!withdrawing}
                onClose={() => setWithdrawing(null)}
                dismissLabel={t('common.dismiss')}
                title={t('shifts.mine.withdrawTitle')}
                sub={t('shifts.mine.withdrawBody')}
                testID="request-withdraw"
            >
                <XStack gap={8}>
                    <ShiftButton kind="secondary" label={t('shifts.mine.keep')} onPress={() => setWithdrawing(null)} testID="request-withdraw-keep" />
                    <ShiftButton
                        label={t('shifts.mine.withdraw')}
                        busy={availability.busy}
                        onPress={() => {
                            const target = withdrawing;
                            if (!target) return;
                            void (target.kind === 'weekly' ? availability.withdrawWeekly() : availability.withdrawTimeAway(target.item.id)).then(() => setWithdrawing(null));
                        }}
                        testID="request-withdraw-yes"
                    />
                </XStack>
            </ShiftSheet>
        </YStack>
    );
}

/* -- The week ------------------------------------------------------------------- */

function DayRow({ day, shift, isToday, past, first, t, onPress }: { day: string; shift: Shift | null; isToday: boolean; past: boolean; first: boolean; t: T; onPress?: () => void }) {
    const off = !shift;
    const dim = past || off;
    let note: { text: string; tone?: 'warning' } | null = null;
    if (shift?.changed) note = { text: t('shifts.mine.changed'), tone: 'warning' };
    else if (shift && (past || shift.state === 'done')) note = { text: shift.worked_s ? t('shifts.mine.done', { time: hm(shift.worked_s) }) : t('shifts.mine.doneNoTime') };
    else if (shift?.depot?.name) note = { text: shift.depot.name.replace(/ depot$/i, '') };
    return (
        <XStack
            alignItems="center"
            gap={12}
            height={46}
            paddingHorizontal={14}
            borderTopWidth={first ? 0 : 1}
            borderTopColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            testID={`shift-day-${day}`}
        >
            <Body width={74} flexShrink={0} fontSize={14} fontWeight="800" color={dim ? '$textSecondary' : '$textPrimary'} numberOfLines={1}>
                {isToday ? t('shifts.mine.today') : dayShort(day)}
            </Body>
            <Body flex={1} fontSize={14} tabular numberOfLines={1} color={off ? '$textMuted' : past ? '$textSecondary' : '$textSecondary'}>
                {off ? t('shifts.mine.off') : hoursOf(shift)}
            </Body>
            {note ? (
                <Secondary fontSize={12} numberOfLines={1} {...(note.tone ? { color: '$warningText' } : {})}>
                    {note.text}
                </Secondary>
            ) : null}
        </XStack>
    );
}

function TodayRow({ shift, first, t, onPress }: { shift: Shift; first: boolean; t: T; onPress?: () => void }) {
    const lines = [
        shift.started_at || shift.depot?.name ? [shift.started_at ? t('shifts.mine.started', { time: formatClock(shift.started_at) }) : undefined, shift.depot?.name].filter(Boolean).join(' · ') : undefined,
        shift.break ? (shift.break.start_at ? t('shifts.mine.breakAbout', { minutes: shift.break.minutes, time: formatClock(shift.break.start_at) }) : t('shifts.mine.breakMinutes', { minutes: shift.break.minutes })) : undefined,
        shift.work?.waypoints ? t('shifts.mine.work', { waypoints: shift.work.waypoints, orders: shift.work.orders, count: shift.work.orders }) : undefined,
    ];
    const pill =
        shift.state === 'on_shift'
            ? { label: t('shifts.mine.onShift'), tone: 'success' as const, dot: true }
            : shift.state === 'done'
              ? { label: shift.worked_s ? t('shifts.mine.done', { time: hm(shift.worked_s) }) : t('shifts.mine.doneNoTime'), tone: 'neutral' as const, dot: false }
              : { label: t('shifts.mine.startsAt', { time: formatClock(shift.start_at) }), tone: 'neutral' as const, dot: false };
    return (
        <YStack
            gap={8}
            paddingVertical={12}
            paddingHorizontal={14}
            borderTopWidth={first ? 0 : 1}
            borderTopColor="$border"
            backgroundColor="$primaryFill"
            onPress={onPress}
            accessibilityRole={onPress ? 'button' : undefined}
            testID="shift-today"
        >
            <YStack position="absolute" left={0} top={0} bottom={0} width={3} backgroundColor="$primary" />
            <XStack alignItems="center" gap={12}>
                <Body width={74} flexShrink={0} fontSize={14} fontWeight="800">
                    {t('shifts.mine.today')}
                </Body>
                <Body flex={1} fontSize={18} fontWeight="800" tabular numberOfLines={1}>
                    {hoursOf(shift)}
                </Body>
                {shift.changed ? <StatePill label={t('shifts.mine.changed')} tone="warning" /> : <StatePill label={pill.label} tone={pill.tone} dot={pill.dot} />}
            </XStack>
            <YStack gap={4} paddingLeft={86}>
                {lines[0] ? (
                    <Body fontSize={13} lineHeight={18} color="$textSecondary" tabular>
                        {lines[0]}
                    </Body>
                ) : null}
                {shift.vehicle?.name || shift.vehicle?.plate ? (
                    <Body fontSize={13} lineHeight={18} color="$textSecondary">
                        {shift.vehicle?.name ?? ''}
                        {shift.vehicle?.name && shift.vehicle?.plate ? ' · ' : ''}
                        {shift.vehicle?.plate ? (
                            <Body fontFamily="$mono" fontSize={13} color="$textSecondary">
                                {shift.vehicle.plate}
                            </Body>
                        ) : null}
                    </Body>
                ) : null}
                {lines.slice(1).map((line) =>
                    line ? (
                        <Body key={line} fontSize={13} lineHeight={18} color="$textSecondary" tabular>
                            {line}
                        </Body>
                    ) : null
                )}
            </YStack>
        </YStack>
    );
}

/* -- When the driver can work ------------------------------------------------------- */

function blankWeek(): WeekdayHours[] {
    return [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, available: null, from: null, to: null }));
}

function AvailabilityTile({ day, onPress }: { day: WeekdayHours; onPress?: () => void }) {
    const on = day.available === true;
    return (
        <YStack
            flex={1}
            minWidth={0}
            height={52}
            alignItems="center"
            justifyContent="center"
            gap={2}
            borderRadius={12}
            borderWidth={on ? 1.5 : 1}
            borderColor={on ? '$primary' : '$border'}
            backgroundColor={on ? '$primaryFill' : '$surface'}
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.7 } : undefined}
            accessibilityRole="button"
            accessibilityLabel={`${weekdayName(day.day)} ${on ? span(day.from, day.to) : ''}`}
            testID={`availability-day-${day.day}`}
        >
            <Body fontSize={12} fontWeight="800" color={on ? '$textPrimary' : '$textSecondary'} numberOfLines={1}>
                {weekdayName(day.day)}
            </Body>
            <Body fontSize={10} fontWeight="600" color="$textSecondary" tabular numberOfLines={1}>
                {on ? compactSpan(day.from, day.to) : '—'}
            </Body>
        </YStack>
    );
}

/** "Saturdays 08:00–14:00", "Sundays off": the days a request changes. */
function describeRequest(days: WeekdayHours[], approved: WeekdayHours[], t: T): string {
    const changed = days.filter((day) => {
        if (day.available === null) return false;
        const was = approved.find((candidate) => candidate.day === day.day);
        return !was || was.available !== day.available || was.from !== day.from || was.to !== day.to;
    });
    const list = (changed.length ? changed : days.filter((day) => day.available !== null)).map((day) =>
        day.available ? `${t(`shifts.mine.weekdays.${day.day}`)} ${span(day.from, day.to)}` : t('shifts.mine.daysOff', { days: t(`shifts.mine.weekdays.${day.day}`) })
    );
    return list.length ? list.join(', ') : t('shifts.mine.sameHours');
}

/** "Sent today 10:51", "Sent 18 Nov". */
function sentLine(at: string | null | undefined, t: T): string {
    if (!at) return t('shifts.mine.sent');
    const day = dayKeyOf(new Date(at));
    return day === dayKeyOf(new Date()) ? t('shifts.mine.sentToday', { time: formatClock(at) }) : t('shifts.mine.sentOn', { date: dateMonth(day) });
}

function RequestCard({ title, sub, pill, icon, onPress, action, testID }: { title: string; sub?: string; pill: { label: string; tone: 'success' | 'danger' | 'neutral' }; icon?: boolean; onPress?: () => void; action?: { label: string; onPress: () => void }; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            gap={12}
            paddingVertical={12}
            paddingHorizontal={14}
            borderRadius={16}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.85 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            testID={testID}
        >
            {icon ? <ShiftIcon name="calendar" size={20} color="textSecondary" strokeWidth={2.2} /> : null}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} fontWeight="800" tabular>
                    {title}
                </Body>
                {sub ? (
                    <Secondary fontSize={13} tabular>
                        {sub}
                    </Secondary>
                ) : null}
                {action ? (
                    <Body fontSize={13} fontWeight="800" color="$infoText" onPress={action.onPress} accessibilityRole="button" paddingTop={4}>
                        {action.label}
                    </Body>
                ) : null}
            </YStack>
            {pill.tone === 'neutral' ? (
                <StatePill label={pill.label} />
            ) : (
                <Body fontSize={12} fontWeight="800" tone={pill.tone}>
                    {pill.label}
                </Body>
            )}
        </XStack>
    );
}

/* -- Sheets --------------------------------------------------------------------- */

/** D: what dispatch changed, until the driver has seen it. */
function ChangedSheet({ shift, t, onClose, onGotIt, busy, onMessageDispatch }: { shift: Shift | null; t: T; onClose: () => void; onGotIt: (shift: Shift) => void; busy?: boolean; onMessageDispatch?: () => void }) {
    const change = shift?.changed;
    const was = change?.from_start_at && change?.from_end_at ? hoursOf({ start_at: change.from_start_at, end_at: change.from_end_at }) : null;
    return (
        <ShiftSheet visible={!!shift} onClose={onClose} dismissLabel={t('common.dismiss')} title={shift?.status === 'cancelled' ? t('shifts.mine.cancelledTitle') : t('shifts.mine.changedTitle')} testID="shift-changed">
            {shift ? (
                <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                    <FactLine first label={shift.date ? dayMonth(shift.date) : ''}>
                        <Body fontSize={14} fontWeight="800" tabular numberOfLines={1}>
                            {was && was !== hoursOf(shift) ? (
                                <Body fontSize={14} fontWeight="600" color="$textMuted" textDecorationLine="line-through">
                                    {was}
                                </Body>
                            ) : null}
                            {was && was !== hoursOf(shift) ? '  ' : ''}
                            {hoursOf(shift)}
                        </Body>
                    </FactLine>
                    {shift.depot?.name ? <FactLine label={t('shifts.mine.depot')}>{shift.depot.name.replace(/ depot$/i, '')}</FactLine> : null}
                    {change?.by || change?.at ? <FactLine label={t('shifts.mine.changedBy')}>{[change?.by, change?.at ? formatClock(change.at) : undefined].filter(Boolean).join(' · ')}</FactLine> : null}
                </YStack>
            ) : null}
            <XStack gap={8}>
                {onMessageDispatch ? (
                    <ShiftButton
                        kind="secondary"
                        label={t('shifts.mine.messageDispatch')}
                        onPress={() => {
                            onClose();
                            onMessageDispatch();
                        }}
                        testID="shift-changed-message"
                    />
                ) : null}
                <ShiftButton label={t('shifts.mine.gotIt')} busy={busy} onPress={shift ? () => onGotIt(shift) : undefined} testID="shift-changed-ok" />
            </XStack>
        </ShiftSheet>
    );
}

/** One choice in a row of them: a weekday, or "I can work" / "Off". */
function Pick({ label, selected, onPress, tall, testID }: { label: string; selected?: boolean; onPress?: () => void; tall?: boolean; testID?: string }) {
    return (
        <YStack
            flex={1}
            minWidth={0}
            height={tall ? 48 : 40}
            alignItems="center"
            justifyContent="center"
            borderRadius={12}
            borderWidth={selected ? 1.5 : 1}
            borderColor={selected ? '$primary' : '$border'}
            backgroundColor={selected ? '$primaryFill' : '$surface'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityState={{ selected: !!selected }}
            testID={testID}
        >
            <Body fontSize={tall ? 15 : 12} fontWeight="800" color={selected ? '$textPrimary' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </YStack>
    );
}

/** Each day from, to, or off: sent to dispatch as one request. */
function HoursSheet({ visible, startDay, initial, busy, t, onClose, onSend }: { visible: boolean; startDay: number; initial: WeekdayHours[]; busy?: boolean; t: T; onClose: () => void; onSend: (days: WeekdayHours[]) => void }) {
    const [draft, setDraft] = useState<WeekdayHours[]>(initial);
    const [day, setDay] = useState(startDay);
    useEffect(() => {
        if (visible) {
            setDraft(initial.map((d) => ({ ...d })));
            setDay(startDay);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);
    const current = draft.find((d) => d.day === day) ?? { day, available: null, from: null, to: null };
    const from = current.from ?? '07:00';
    const to = current.to ?? '16:00';
    const update = (patch: Partial<WeekdayHours>) => setDraft((all) => all.map((d) => (d.day === day ? { ...d, from, to, ...patch } : d)));
    const fromM = minutesOf(from);
    const toM = minutesOf(to);
    return (
        <ShiftSheet visible={visible} onClose={onClose} dismissLabel={t('common.dismiss')} title={t('shifts.mine.editTitle')} sub={t('shifts.mine.editBody')} testID="availability-sheet">
            <XStack gap={5}>
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                    <Pick key={n} label={weekdayName(n)} selected={n === day} onPress={() => setDay(n)} testID={`availability-sheet-day-${n}`} />
                ))}
            </XStack>
            <XStack gap={8}>
                <Pick tall label={t('shifts.mine.canWork')} selected={current.available === true} onPress={() => update({ available: true })} testID="availability-sheet-on" />
                <Pick tall label={t('shifts.mine.off')} selected={current.available === false} onPress={() => update({ available: false })} testID="availability-sheet-off" />
            </XStack>
            {current.available ? (
                <YStack>
                    <Stepper
                        label={t('shifts.mine.from')}
                        value={from}
                        lessLabel={t('shifts.mine.earlier')}
                        moreLabel={t('shifts.mine.later')}
                        onLess={fromM - STEP_MINUTES >= 0 ? () => update({ from: timeOf(fromM - STEP_MINUTES) }) : undefined}
                        onMore={fromM + STEP_MINUTES < toM ? () => update({ from: timeOf(fromM + STEP_MINUTES) }) : undefined}
                        testID="availability-sheet-from"
                    />
                    <Stepper
                        label={t('shifts.mine.to')}
                        value={to}
                        lessLabel={t('shifts.mine.earlier')}
                        moreLabel={t('shifts.mine.later')}
                        onLess={toM - STEP_MINUTES > fromM ? () => update({ to: timeOf(toM - STEP_MINUTES) }) : undefined}
                        onMore={toM + STEP_MINUTES <= 23 * 60 + 30 ? () => update({ to: timeOf(toM + STEP_MINUTES) }) : undefined}
                        testID="availability-sheet-to"
                    />
                </YStack>
            ) : null}
            <XStack gap={8}>
                <ShiftButton label={t('shifts.mine.sendToDispatch')} busy={busy} onPress={() => onSend(draft)} testID="availability-sheet-send" />
            </XStack>
        </ShiftSheet>
    );
}

/** Days away, from one day to another: sent to dispatch as a request. */
function AwaySheet({ visible, busy, t, onClose, onSend }: { visible: boolean; busy?: boolean; t: T; onClose: () => void; onSend: (from: string, to: string) => void }) {
    const today = dayKeyOf(new Date());
    const [from, setFrom] = useState(addDays(today, 1));
    const [to, setTo] = useState(addDays(today, 1));
    useEffect(() => {
        if (visible) {
            setFrom(addDays(today, 1));
            setTo(addDays(today, 1));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);
    return (
        <ShiftSheet visible={visible} onClose={onClose} dismissLabel={t('common.dismiss')} title={t('shifts.mine.awayTitle')} sub={t('shifts.mine.awayBody')} testID="time-away-sheet">
            <YStack>
                <Stepper
                    label={t('shifts.mine.from')}
                    value={dayMonth(from)}
                    lessLabel={t('shifts.mine.dayBefore')}
                    moreLabel={t('shifts.mine.dayAfter')}
                    onLess={from > today ? () => setFrom(addDays(from, -1)) : undefined}
                    onMore={() => {
                        const next = addDays(from, 1);
                        setFrom(next);
                        if (to < next) setTo(next);
                    }}
                    testID="time-away-from"
                />
                <Stepper label={t('shifts.mine.to')} value={dayMonth(to)} lessLabel={t('shifts.mine.dayBefore')} moreLabel={t('shifts.mine.dayAfter')} onLess={to > from ? () => setTo(addDays(to, -1)) : undefined} onMore={() => setTo(addDays(to, 1))} testID="time-away-to" />
            </YStack>
            <XStack gap={8}>
                <ShiftButton label={t('shifts.mine.sendToDispatch')} busy={busy} onPress={() => onSend(from, to)} testID="time-away-send" />
            </XStack>
        </ShiftSheet>
    );
}

export default MyShiftsScreen;
