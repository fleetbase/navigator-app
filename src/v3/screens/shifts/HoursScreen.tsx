/**
 * My hours today — design AJ, Shifts idea C (`ShiftC.dc.html`), with the
 * states board's A and B on top.
 *
 * The rules the driver is held to, each as what is left rather than what is
 * used: driving before a break, driving today, on duty today, and the week.
 * The organisation chooses the rule set (GB/EU, or US FMCSA); another set
 * changes the rows' numbers and words, not the layout. Above them, the day so
 * far as a strip — driving, other work, breaks — so a missing break shows.
 *
 * Driving is worked out from the phone's movement while online. It helps the
 * driver plan and is not a legal record.
 */
import { useState } from 'react';

import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { ScrollView } from '../../ui/Scroll';
import { Skeleton, EmptyState } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock } from '../../format';
import { useDuty } from '../../shell';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import type { Hours } from '../../data/shifts';
import { useLocalBreak } from '../../data/breakStore';
import { VehicleHeader } from '../vehicle/parts';
import { FootBar, FootButton } from '../inspection/parts';
import { Bar, ShiftIcon, ShiftMessage } from './parts';
import { useLiveClocks, limitReached, limitTitle } from './HomeShiftPanel';
import { hm } from './words';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

const AMBER_S = 90 * 60;

export function HoursScreen({ driverId, reloadToken = 0, onBack, onOpenBreak }: { driverId?: string; reloadToken?: number; onBack?: () => void; onOpenBreak?: () => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const settings = useNavigatorSettings();
    const { setDuty, duty, isChanging, breakSupported } = useDuty();
    const onBreak = !!useLocalBreak(driverId);
    const enabled = !!settings.hoursRules;
    const { clocks, refresh, failed } = useLiveClocks(driverId, enabled, reloadToken);
    const [pulled, setPulled] = useState(false);

    const sub = clocks?.on_duty && clocks.duty_started_at ? t('shifts.hours.since', { since: formatClock(clocks.duty_started_at), now: formatClock(new Date().toISOString()) }) : t('shifts.hours.offDuty');

    let body;
    if (!clocks) {
        body = failed ? (
            <EmptyState testID="hours-unavailable" title={t('shifts.hours.unavailableTitle')} body={t('shifts.hours.unavailableBody')} />
        ) : (
            <YStack gap={12}>
                <Skeleton height={80} borderRadius={16} />
                <Skeleton height={60} borderRadius={8} />
                <Skeleton height={300} borderRadius={16} />
            </YStack>
        );
    } else if (!clocks.rules) {
        body = <EmptyState testID="hours-no-rules" title={t('shifts.hours.noRulesTitle')} body={t('shifts.hours.noRulesBody')} />;
    } else {
        body = <Clocks clocks={clocks} t={t} />;
    }

    return (
        <YStack flex={1} backgroundColor="$background" testID="hours">
            <VehicleHeader title={t('shifts.hours.title')} sub={sub} backLabel={t('common.back')} onBack={onBack} topInset={topInset} testID="hours-header" />
            <ScrollView
                style={screen}
                contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 12 }}
                refreshControl={
                    <PullRefresh
                        refreshing={pulled}
                        onRefresh={() => {
                            setPulled(true);
                            void refresh().finally(() => setPulled(false));
                        }}
                    />
                }
            >
                {body}
            </ScrollView>
            {breakSupported && duty !== 'off' ? (
                <FootBar>
                    <FootButton
                        label={onBreak ? t('shifts.hours.backToBreak') : t('shifts.startBreak')}
                        loading={isChanging}
                        onPress={onBreak ? onOpenBreak : () => void setDuty('break')}
                        testID="hours-start-break"
                    />
                </FootBar>
            ) : null}
        </YStack>
    );
}

function Clocks({ clocks, t }: { clocks: Hours; t: T }) {
    const rules = clocks.rules!;
    const limit = limitReached(clocks);
    const brk = clocks.break!;
    const day = clocks.day!;
    const duty = clocks.duty!;
    const week = clocks.week!;
    const needed = Math.round(brk.needed_s / 60);
    const split = brk.split_available && rules.break_split_s ? rules.break_split_s : null;

    return (
        <>
            {limit ? (
                <ShiftMessage tone="danger" icon="warning" title={limitTitle(limit, clocks, t)} body={limit === 'break' ? t('shifts.home.limitBreakBody', { minutes: needed }) : t('shifts.home.limitDayBody')} testID="hours-limit" />
            ) : clocks.on_duty && brk.left_s <= AMBER_S && brk.due_at ? (
                <ShiftMessage
                    tone="warning"
                    icon="clock"
                    title={t('shifts.hours.dueBy', { time: formatClock(brk.due_at) })}
                    body={split ? t('shifts.hours.dueSplit', { minutes: needed, first: Math.round(split[0] / 60), second: Math.round(split[1] / 60) }) : t('shifts.hours.dueWhole', { minutes: needed })}
                    testID="hours-due"
                />
            ) : null}

            {clocks.timeline?.from ? <DayStrip clocks={clocks} t={t} /> : null}

            <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID="hours-clocks">
                <Row
                    first
                    name={t('shifts.hours.beforeBreak')}
                    left={brk.left_s}
                    limit={brk.limit_s}
                    color={brk.left_s <= 15 * 60 ? 'dangerText' : brk.left_s <= AMBER_S ? 'warningText' : 'primary'}
                    t={t}
                    sub={brk.last && brk.last.counts !== 'full' && brk.last.counts !== 'second_part' ? t('shifts.hours.sinceBreak', { time: hm(brk.driven_s), minutes: Math.round(brk.last.seconds / 60), at: formatClock(brk.last.started_at) }) : brk.last ? t('shifts.hours.sinceFullBreak', { time: hm(brk.driven_s), at: formatClock(brk.last.ended_at) }) : t('shifts.hours.sinceDuty', { time: hm(brk.driven_s) })}
                    testID="hours-row-break"
                />
                <Row
                    name={t('shifts.hours.today')}
                    left={day.left_s}
                    limit={day.limit_s}
                    color={day.left_s <= 0 ? 'dangerText' : 'primary'}
                    t={t}
                    sub={day.extended ? t('shifts.hours.extended', { hours: hm(day.extended.limit_s), count: day.extended.per_week, used: t(`shifts.hours.used.${Math.min(day.extended.used, 3)}`) }) : undefined}
                    testID="hours-row-day"
                />
                <Row
                    name={t('shifts.hours.duty')}
                    left={duty.left_s}
                    limit={duty.limit_s}
                    color={duty.left_s <= 0 ? 'dangerText' : 'stopPickup'}
                    t={t}
                    sub={
                        clocks.shift?.end_at && duty.rest_until
                            ? t('shifts.hours.shiftEnds', { end: formatClock(clocks.shift.end_at), until: formatClock(duty.rest_until) })
                            : t('shifts.hours.restAfter', { hours: hm(rules.daily_rest_s) })
                    }
                    testID="hours-row-duty"
                />
                <Row
                    name={week.kind === 'duty_8_days' ? t('shifts.hours.eightDays') : t('shifts.hours.week')}
                    left={week.left_s}
                    limit={week.limit_s}
                    color={week.left_s <= 0 ? 'dangerText' : 'primary'}
                    t={t}
                    sub={week.fortnight ? t('shifts.hours.fortnight', { used: hm(week.fortnight.used_s), limit: hm(week.fortnight.limit_s) }) : undefined}
                    testID="hours-row-week"
                />
            </YStack>

            {clocks.last_rest ? (
                <XStack alignItems="center" gap={10} paddingVertical={12} paddingHorizontal={14} borderRadius={14} backgroundColor="$surfaceRaised" testID="hours-rest">
                    <ShiftIcon name={clocks.last_rest.enough ? 'tick' : 'warning'} size={18} color={clocks.last_rest.enough ? 'successText' : 'warningText'} strokeWidth={2.6} />
                    <Body flex={1} fontSize={14} color="$textSecondary" tabular>
                        {clocks.last_rest.enough
                            ? t('shifts.hours.restEnough', { time: hm(clocks.last_rest.seconds) })
                            : t('shifts.hours.restShort', { time: hm(clocks.last_rest.seconds), required: hm(clocks.last_rest.required_s) })}
                    </Body>
                </XStack>
            ) : null}

            <Secondary fontSize={12} lineHeight={17} testID="hours-guide">
                {t('shifts.hours.guide')}
            </Secondary>
        </>
    );
}

/** One rule: its name, what is left of the limit, a bar of what is used, and a line under it. */
function Row({ name, left, limit, color, sub, first, t, testID }: { name: string; left: number; limit: number; color: string; sub?: string; first?: boolean; t: T; testID?: string }) {
    const tinted = color === 'warningText' || color === 'dangerText';
    return (
        <YStack gap={6} paddingVertical={12} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" testID={testID}>
            <XStack alignItems="baseline" justifyContent="space-between" gap={10}>
                <Body flex={1} fontSize={14} fontWeight="700" color="$textSecondary" numberOfLines={1}>
                    {name}
                </Body>
                <Body fontSize={20} fontWeight="800" tabular numberOfLines={1} {...(tinted ? { color: `$${color}` as never } : {})}>
                    {hm(left)}{' '}
                    <Body fontSize={13} fontWeight="600" color="$textSecondary">
                        {t('shifts.hours.leftOf', { limit: hm(limit) })}
                    </Body>
                </Body>
            </XStack>
            <Bar share={limit > 0 ? 1 - left / limit : 0} color={color} />
            {sub ? (
                <Secondary fontSize={12} tabular>
                    {sub}
                </Secondary>
            ) : null}
        </YStack>
    );
}

const SEGMENT_COLOR = { driving: '$primary', work: '$stopPickup', break: '$success' } as const;

/** The day so far: driving, other work and breaks, from coming on duty to the end of the shift. */
function DayStrip({ clocks, t }: { clocks: Hours; t: T }) {
    const now = Date.now();
    const start = Math.min(Date.parse(clocks.timeline!.from!), clocks.shift?.start_at ? Date.parse(clocks.shift.start_at) : Infinity);
    const end = Math.max(now, clocks.shift?.end_at ? Date.parse(clocks.shift.end_at) : now);
    const span = Math.max(1, end - start);
    const segments = clocks.timeline!.segments;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => formatClock(new Date(start + span * share).toISOString()));
    const toNow = Math.min(1, (Math.min(now, end) - start) / span);
    return (
        <YStack gap={6} testID="hours-strip">
            <XStack height={22} borderRadius={6} overflow="hidden" backgroundColor="$surfaceRaised">
                {segments.map((segment, index) => {
                    const from = Math.max(start, Date.parse(segment.from));
                    const to = Math.min(end, Date.parse(segment.to));
                    const share = Math.max(0, to - from) / span;
                    const offset = (from - start) / span;
                    return <YStack key={`${segment.from}-${index}`} position="absolute" top={0} bottom={0} left={`${offset * 100}%`} width={`${share * 100}%`} backgroundColor={SEGMENT_COLOR[segment.kind] as never} />;
                })}
                {toNow < 1 ? (
                    <XStack position="absolute" top={0} bottom={0} left={`${toNow * 100}%`} right={0} overflow="hidden">
                        {Array.from({ length: 60 }, (_, i) => (
                            <YStack key={i} width={2} marginLeft={6} backgroundColor="$border" />
                        ))}
                    </XStack>
                ) : null}
            </XStack>
            <XStack justifyContent="space-between">
                {ticks.map((tick, index) => (
                    <Secondary key={`${tick}-${index}`} fontSize={11} tabular>
                        {tick}
                    </Secondary>
                ))}
            </XStack>
            <XStack gap={14}>
                {(['driving', 'work', 'break'] as const).map((kind) => (
                    <XStack key={kind} alignItems="center" gap={5}>
                        <YStack width={10} height={10} borderRadius={3} backgroundColor={SEGMENT_COLOR[kind] as never} />
                        <Body fontSize={12} color="$textSecondary">
                            {t(`shifts.hours.legend.${kind}`)}
                        </Body>
                    </XStack>
                ))}
            </XStack>
        </YStack>
    );
}

export default HoursScreen;
