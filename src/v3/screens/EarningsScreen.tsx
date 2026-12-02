/**
 * Me › Earnings — round 3, MoneyB (s199), with the states of MoneyStates
 * (s201): pay hidden, payout failed, no signal, disputed job.
 *
 * Pay is per job, by day: each row is the order, what it pays, its tip, and how
 * the customer paid (cash, card, an offer the driver took). Cash held is shown
 * apart, in amber, because it is the company's money, not pay. A job that could
 * not be delivered shows what the organisation pays for the attempt; a job
 * whose pay is held while dispatch looks at a complaint is struck through and
 * marked On hold.
 *
 * Only shown when the organisation pays drivers per job and says drivers see it
 * (FleetOps → Settings → Navigator App → Driver pay); otherwise Me has no
 * Earnings row, and opened anyway this says pay is not shown. Bank details are
 * never asked for here: a failed payout says where to fix them.
 *
 * Tap a row: how its pay was worked out (Job pay), or the order when the
 * server sent no pay lines. Tap the payout line: the payout history.
 */
import { useMemo, useState } from 'react';
import { RefreshControl } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../ui/Scroll';
import { Body } from '../ui/Text';
import { Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { useScreenStyle } from '../ui/useScreenStyle';
import { useTranslation } from '../i18n/useTranslation';
import { currentLocale } from '../i18n';
import { useSync } from '../shell';
import { formatClock, formatDuration } from '../format';
import { Card, Chip, Chevron, SectionLabel } from './me/parts';
import { IssueButton, IssueHeader, IssueMessage, Sx } from './me/issueParts';
import { useDriverCash, useEarnings, type EarningsJob, type EarningsPeriod, type EarningsTarget, type Payout } from '../data/money';
import { TargetCard } from './money/JobPayScreen';
import { FigureRow, MoneyIcon, MoneyTag, WeekBars, money } from './money/parts';
import { useTopInset } from '../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;

export interface EarningsScreenProps {
    driverId?: string;
    reloadToken?: number;
    organizationName?: string;
    onBack?: () => void;
    onOpenOrder?: (orderId: string) => void;
    /** A job whose pay lines came with it opens Job pay (s257) instead of the order. */
    onOpenJobPay?: (job: EarningsJob, currency?: string | null, target?: EarningsTarget | null) => void;
    onOpenPayouts?: () => void;
    onOpenCash?: () => void;
    onMessageDispatch?: () => void;
}

const PERIODS: EarningsPeriod[] = ['today', 'week', 'last_week', 'month'];

/** A bare day (YYYY-MM-DD) as a local date: midnight UTC would be the day before west of Greenwich. */
export function localDay(day: string): Date {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(day);
}

export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => localDay(day).toLocaleDateString(currentLocale(), options);

export function payoutLine(payout: Payout, t: T): { text: string; tag?: { label: string; tone: 'neutral' | 'success' | 'danger' } } {
    const date = dayLabel(payout.date, { weekday: 'long', day: 'numeric', month: 'short' });
    if (payout.status === 'failed') return { text: t('money.earnings.payoutOn', { date }), tag: { label: t('money.payouts.failed'), tone: 'danger' } };
    if (payout.status === 'paid') return { text: t('money.earnings.paidOutOn', { date }), tag: { label: t('money.payouts.paid'), tone: 'success' } };
    if (payout.status === 'upcoming') return { text: t('money.earnings.paidOutOn', { date }), tag: { label: t('money.payouts.upcoming'), tone: 'neutral' } };
    return { text: t('money.earnings.payoutOn', { date }) };
}

function JobRow({ job, first, t, onPress }: { job: EarningsJob; first?: boolean; t: T; onPress?: () => void }) {
    const failed = job.status === 'not_delivered';
    const held = job.status === 'on_hold';
    const tag = held
        ? null
        : failed
          ? { label: t('money.earnings.couldntDeliver'), tone: 'danger' as const }
          : job.payment === 'cash' && job.cash_amount
            ? { label: t('money.earnings.cashTag', { amount: money(job.cash_amount, job.currency) }), tone: 'cash' as const }
            : job.offer
              ? { label: t('money.earnings.offer'), tone: 'offer' as const }
              : job.payment === 'card'
                ? { label: t('money.earnings.card'), tone: 'neutral' as const }
                : null;
    return (
        <XStack
            alignItems="center"
            gap={10}
            minHeight={60}
            paddingVertical={8}
            paddingHorizontal={14}
            borderTopWidth={first ? 0 : 1}
            borderTopColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined}
            accessibilityRole={onPress ? 'button' : 'text'}
            testID={`earnings-job-${job.id}`}
        >
            <YStack flex={1} gap={2} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1} tone={failed ? 'secondary' : undefined}>
                    {job.place ?? t('money.order')}
                </Body>
                <XStack alignItems="center" gap={6} minWidth={0}>
                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1} flexShrink={1}>
                        {job.tracking_number ?? job.id}
                    </Body>
                    {tag ? <MoneyTag tone={tag.tone}>{tag.label}</MoneyTag> : null}
                </XStack>
            </YStack>
            <YStack alignItems="flex-end" gap={held ? 4 : 0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" tabular tone={failed || held ? 'secondary' : undefined} textDecorationLine={held ? 'line-through' : 'none'}>
                    {money(job.pay, job.currency)}
                </Body>
                {held ? (
                    <Sx fill="$warningFill" color="$warningText" testID={`earnings-job-${job.id}-hold`}>
                        {t('money.earnings.onHold')}
                    </Sx>
                ) : job.tip > 0 ? (
                    <Body fontSize={12} lineHeight={16} tone="success" tabular>
                        {t('money.earnings.tip', { amount: money(job.tip, job.currency) })}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

function Figure({ value, label, cash, onPress, testID }: { value: string; label: string; cash?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <YStack
            flex={1}
            gap={2}
            padding={10}
            borderRadius={12}
            backgroundColor={cash ? '$warningFill' : '$surfaceRaised'}
            borderWidth={cash ? 1 : 0}
            borderColor="$warningBorder"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.8 } : undefined}
            accessibilityRole={onPress ? 'button' : 'text'}
            accessibilityLabel={`${value} ${label}`}
            testID={testID}
        >
            <Body fontSize={17} lineHeight={22} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit tone={cash ? 'warning' : undefined}>
                {value}
            </Body>
            <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                {label}
            </Body>
        </YStack>
    );
}

export function EarningsScreen({ driverId, reloadToken = 0, organizationName, onBack, onOpenOrder, onOpenJobPay, onOpenPayouts, onOpenCash, onMessageDispatch }: EarningsScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { isOnline } = useSync();
    const [period, setPeriod] = useState<EarningsPeriod>('week');
    const { earnings, fetchedAt, loading, failed, refresh } = useEarnings(driverId, period, reloadToken);
    const cash = useDriverCash(driverId, reloadToken);

    const header = <IssueHeader title={t('money.earnings.title')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="earnings-header" />;
    const today = useMemo(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }, []);

    if (!earnings) {
        return (
            <YStack style={screen} testID="earnings-loading">
                {header}
                <YStack paddingHorizontal={16} gap={12} flex={1}>
                    {failed && !loading ? (
                        <FailureState error={failed} isOnline={isOnline} onRetry={refresh} t={t} testID="earnings-error" />
                    ) : (
                        <>
                            <Skeleton height={36} borderRadius={18} />
                            <Skeleton height={220} borderRadius={16} />
                            <Skeleton height={240} borderRadius={16} />
                        </>
                    )}
                </YStack>
            </YStack>
        );
    }

    const heldCash = cash.ready ? cash.held[0] : earnings.cash_held[0];

    /* -- Pay hidden: the organisation does not show drivers their pay (state C). -- */
    if (!earnings.visible) {
        return (
            <YStack style={screen} testID="earnings-hidden">
                {header}
                <YStack paddingHorizontal={16} gap={10}>
                    <Card flush>
                        <FigureRow first label={t('money.earnings.title')} value={t('money.earnings.notShown')} tone="muted" />
                        <XStack onPress={onOpenCash} pressStyle={onOpenCash ? { backgroundColor: '$surfaceRaised' } : undefined}>
                            <YStack flex={1}>
                                <FigureRow label={t('money.handIn.title')} value={money(heldCash?.amount ?? 0, heldCash?.currency)} tone="warning" />
                            </YStack>
                        </XStack>
                    </Card>
                    <Body fontSize={14} lineHeight={19} tone="secondary">
                        {t('money.earnings.hiddenBody')}
                    </Body>
                </YStack>
            </YStack>
        );
    }

    const currency = earnings.currency;
    const range = earnings.from && earnings.to ? (earnings.from === earnings.to ? dayLabel(earnings.from, { weekday: 'short', day: 'numeric', month: 'short' }) : `${dayLabel(earnings.from, { weekday: 'short', day: 'numeric', month: 'short' })} – ${dayLabel(earnings.to, { weekday: 'short', day: 'numeric', month: 'short' })}`) : '';
    const online = earnings.seconds_online ? formatDuration(earnings.seconds_online) : null;
    const sub = online ? t('money.earnings.jobsOnline', { count: earnings.jobs_count ?? 0, time: online }) : t('money.earnings.jobs', { count: earnings.jobs_count ?? 0 });
    const payout = earnings.payout ? payoutLine(earnings.payout, t) : null;
    const failedPayout = earnings.payout_failed;
    const stale = !isOnline && fetchedAt;

    return (
        <YStack style={screen} testID="earnings-screen">
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 32 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} />}>
                <XStack gap={6} accessibilityRole="radiogroup" accessibilityLabel={t('money.earnings.periodLabel')} flexWrap="wrap">
                    {PERIODS.map((value) => (
                        <Chip key={value} label={t(`money.earnings.period.${value}`)} selected={period === value} onPress={() => setPeriod(value)} testID={`earnings-period-${value}`} />
                    ))}
                </XStack>

                {stale ? (
                    <XStack alignSelf="flex-start">
                        <Sx lead={<MoneyIcon name="phone" size={14} color="textSecondary" />} testID="earnings-stale">
                            {t('money.states.asOf', { time: formatClock(new Date(fetchedAt).toISOString()) })}
                        </Sx>
                    </XStack>
                ) : null}

                {failedPayout ? (
                    <YStack gap={8} testID="earnings-payout-failed">
                        <IssueMessage
                            tone="danger"
                            icon="warning"
                            alert
                            title={t('money.states.payoutFailedTitle', { amount: money(failedPayout.amount, failedPayout.currency ?? currency) })}
                            body={t('money.states.payoutFailedBody', { organization: organizationName ?? t('money.states.yourOrganization') })}
                        />
                        {onMessageDispatch ? (
                            <XStack>
                                <IssueButton kind="secondary" label={t('money.states.messageDispatch')} onPress={onMessageDispatch} testID="earnings-message-dispatch" />
                            </XStack>
                        ) : null}
                    </YStack>
                ) : null}

                <Card gap={12} borderRadius={16} testID="earnings-summary">
                    <XStack alignItems="flex-end" justifyContent="space-between" gap={10}>
                        <YStack gap={2} flex={1} minWidth={0}>
                            <SectionLabel>{range}</SectionLabel>
                            <Body fontSize={38} lineHeight={42} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit testID="earnings-total">
                                {money(earnings.total, currency)}
                            </Body>
                            <Body fontSize={13} lineHeight={18} tone="secondary" tabular numberOfLines={1}>
                                {sub}
                            </Body>
                        </YStack>
                        {earnings.bars?.length && earnings.bars.length > 1 ? <WeekBars bars={earnings.bars.map((bar) => ({ ...bar, today: bar.date === today }))} /> : null}
                    </XStack>
                    <XStack gap={8}>
                        <Figure value={money(earnings.pay, currency)} label={t('money.earnings.jobPay')} testID="earnings-pay" />
                        <Figure value={money(earnings.tips, currency)} label={t('money.earnings.tips')} testID="earnings-tips" />
                        <Figure value={money(heldCash?.amount ?? 0, heldCash?.currency ?? currency)} label={t('money.earnings.cashHeld')} cash onPress={heldCash?.amount ? onOpenCash : undefined} testID="earnings-cash" />
                    </XStack>
                    {payout ? (
                        <XStack
                            alignItems="center"
                            gap={10}
                            paddingVertical={10}
                            paddingHorizontal={12}
                            borderRadius={12}
                            backgroundColor="$primaryFill"
                            borderWidth={1}
                            borderColor="$primaryBorder"
                            onPress={onOpenPayouts}
                            pressStyle={onOpenPayouts ? { opacity: 0.8 } : undefined}
                            accessibilityRole={onOpenPayouts ? 'button' : 'text'}
                            testID="earnings-payout"
                        >
                            <MoneyIcon name="calendar" size={18} color="primary" />
                            <Body flex={1} fontSize={14} lineHeight={19} fontWeight="700" tabular numberOfLines={1}>
                                {payout.text}
                            </Body>
                            {payout.tag ? <MoneyTag tone={payout.tag.tone}>{payout.tag.label}</MoneyTag> : null}
                            {onOpenPayouts ? <Chevron /> : null}
                        </XStack>
                    ) : null}
                </Card>

                {earnings.target ? <TargetCard target={earnings.target} currency={currency} t={t} testID="earnings-target" /> : null}

                {(earnings.days ?? []).map((day) => (
                    <YStack key={day.date} gap={10} testID={`earnings-day-${day.date}`}>
                        <SectionLabel>{t('money.earnings.dayHeading', { day: dayLabel(day.date, { weekday: 'long', day: 'numeric', month: 'short' }), count: day.jobs.length })}</SectionLabel>
                        <Card flush borderRadius={16} accessibilityRole="list">
                            {day.jobs.map((job, i) => (
                                <JobRow key={job.id} job={job} first={i === 0} t={t} onPress={job.lines?.length && onOpenJobPay ? () => onOpenJobPay(job, currency, earnings.target ?? null) : onOpenOrder ? () => onOpenOrder(job.id) : undefined} />
                            ))}
                        </Card>
                    </YStack>
                ))}
                {!earnings.days?.length ? (
                    <Body fontSize={14} lineHeight={19} tone="secondary" textAlign="center" paddingVertical={24} testID="earnings-empty">
                        {t('money.earnings.noJobs')}
                    </Body>
                ) : null}
            </ScrollView>
        </YStack>
    );
}

export default EarningsScreen;
