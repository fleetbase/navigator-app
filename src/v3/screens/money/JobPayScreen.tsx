/**
 * Me › Earnings › Job pay — round 3, PayApp (s257).
 *
 * How one job's pay was worked out, in the driver's words: one line per piece
 * of their pay plan ("30% of the delivery fee", "Distance", "Raised to the
 * £6.00 minimum"), each with its sum, then the total. A manual change by
 * dispatch shows its reason. The weekly target the job counted towards sits
 * underneath. "Something looks wrong?" opens the order's chat with dispatch,
 * the pay lines already typed in so a query starts with the facts.
 *
 * Opened from a job row on Earnings when the server sent the job's lines; a
 * job without them opens the order, as before.
 */
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useTranslation } from '../../i18n/useTranslation';
import { useSettings } from '../../settings';
import { formatClock, formatMeters } from '../../format';
import { Card, SectionLabel } from '../me/parts';
import { IssueButton, IssueHeader } from '../me/issueParts';
import type { EarningsJob, EarningsTarget } from '../../data/money';
import { dayLabel } from '../EarningsScreen';
import { money } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;

export interface JobPayScreenProps {
    job?: EarningsJob | null;
    currency?: string | null;
    target?: EarningsTarget | null;
    onBack?: () => void;
    onOpenOrder?: (orderId: string) => void;
    /** Opens the order's chat with dispatch, with this text in the composer. */
    onMessageDispatch?: (text: string) => void;
    messaging?: boolean;
}

/** The pay lines as plain text, for the message to dispatch. */
export function payLinesText(job: EarningsJob, currency: string | null | undefined, t: T): string {
    const lines = (job.lines ?? []).map((line) => `${line.label}${line.detail ? ` (${line.detail})` : ''}: ${money(line.amount, currency)}`);
    if (job.adjusted) lines.push(`${t('money.jobPay.adjusted')}${job.adjusted.reason ? ` (${job.adjusted.reason})` : ''}: ${money(job.adjusted.amount, currency)}`);
    if (job.tip > 0) lines.push(`${t('money.jobPay.tip')}: ${money(job.tip, currency)}`);
    lines.push(`${t('money.jobPay.total')}: ${money(job.pay + (job.tip ?? 0), currency)}`);
    return `${t('money.jobPay.messageIntro', { tracking: job.tracking_number ?? job.id })}\n${lines.join('\n')}\n`;
}

function Line({ label, detail, amount, tone, first, testID }: { label: string; detail?: string | null; amount: string; tone?: 'success' | 'danger'; first?: boolean; testID?: string }) {
    return (
        <XStack alignItems="flex-start" justifyContent="space-between" gap={12} paddingVertical={10} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" accessibilityRole="text" testID={testID}>
            <YStack flex={1} gap={2} minWidth={0}>
                <Body fontSize={15} lineHeight={20}>
                    {label}
                </Body>
                {detail ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary" tabular>
                        {detail}
                    </Body>
                ) : null}
            </YStack>
            <Body fontSize={15} lineHeight={20} fontWeight="700" tabular tone={tone}>
                {amount}
            </Body>
        </XStack>
    );
}

export function TargetCard({ target, currency, t, testID }: { target: EarningsTarget; currency?: string | null; t: T; testID?: string }) {
    const goal = Math.max(1, target.goal);
    const share = Math.min(1, Math.max(0, target.done / goal));
    const left = Math.max(0, target.goal - target.done);
    const by = target.ends_at ? dayLabel(target.ends_at.slice(0, 10), { weekday: 'long' }) : null;
    const bonus = money(target.bonus, target.currency ?? currency);
    return (
        <Card gap={8} paddingVertical={12} testID={testID}>
            <XStack alignItems="center" gap={8}>
                <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                    {target.name || t('money.jobPay.weeklyTarget')}
                </Body>
                <Body fontSize={14} lineHeight={19} tone="secondary" tabular>
                    {t('money.jobPay.targetCount', { done: target.done, goal: target.goal })}
                </Body>
            </XStack>
            <YStack height={8} borderRadius={4} backgroundColor="$border" overflow="hidden" accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: target.goal, now: target.done }}>
                <YStack height="100%" width={`${Math.round(share * 100)}%`} backgroundColor={left === 0 ? '$success' : '$primary'} />
            </YStack>
            <Body fontSize={13} lineHeight={18} tone="secondary" tabular>
                {left === 0 ? t('money.jobPay.targetMet', { bonus }) : by ? t('money.jobPay.targetLeftBy', { count: left, day: by, bonus }) : t('money.jobPay.targetLeft', { count: left, bonus })}
            </Body>
        </Card>
    );
}

export function JobPayScreen({ job, currency: fallbackCurrency, target, onBack, onOpenOrder, onMessageDispatch, messaging }: JobPayScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { units } = useSettings();

    const header = <IssueHeader title={t('money.jobPay.title')} sub={job?.tracking_number ?? job?.id} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="job-pay-header" />;
    if (!job) {
        return (
            <YStack style={screen} testID="job-pay-missing">
                {header}
                <Body paddingHorizontal={16} fontSize={14} lineHeight={19} tone="secondary">
                    {t('money.jobPay.missing')}
                </Body>
            </YStack>
        );
    }

    const currency = job.currency ?? fallbackCurrency;
    const finished = job.finished_at ? `${dayLabel(job.finished_at.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short' })} · ${t('money.jobPay.finishedAt', { time: formatClock(job.finished_at) })}` : '';
    const facts = [
        job.waypoints ? t('money.jobPay.waypoints', { count: job.waypoints }) : null,
        job.distance_m ? formatMeters(job.distance_m, units) : null,
        job.plan_name ? t('money.jobPay.plan', { name: job.plan_name }) : null,
    ].filter(Boolean);
    const held = job.status === 'on_hold';
    const total = job.pay + (job.tip ?? 0);
    const lines = job.lines ?? [];

    return (
        <YStack style={screen} testID="job-pay-screen">
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 32 }}>
                <Card gap={4} borderRadius={16} testID="job-pay-total">
                    {finished ? <SectionLabel>{finished}</SectionLabel> : null}
                    <Body fontSize={40} lineHeight={44} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit tone={held || job.status === 'not_delivered' ? 'secondary' : undefined} textDecorationLine={held ? 'line-through' : 'none'}>
                        {money(total, currency)}
                    </Body>
                    {facts.length ? (
                        <Body fontSize={14} lineHeight={19} tone="secondary" tabular>
                            {facts.join(' · ')}
                        </Body>
                    ) : null}
                    {held ? (
                        <Body fontSize={13} lineHeight={18} tone="warning">
                            {job.hold_reason ? t('money.jobPay.heldBecause', { reason: job.hold_reason }) : t('money.jobPay.held')}
                        </Body>
                    ) : null}
                </Card>

                <SectionLabel>{t('money.jobPay.howHeading')}</SectionLabel>
                <Card flush borderRadius={16} accessibilityRole="list" testID="job-pay-lines">
                    {lines.map((line, i) => (
                        <Line key={`${line.key}-${i}`} first={i === 0} label={line.label} detail={line.detail} amount={money(line.amount, currency)} tone={line.amount < 0 ? 'danger' : undefined} testID={`job-pay-line-${line.key}`} />
                    ))}
                    {job.adjusted ? <Line label={t('money.jobPay.adjusted')} detail={job.adjusted.reason} amount={money(job.adjusted.amount, currency)} tone={job.adjusted.amount < 0 ? 'danger' : undefined} first={!lines.length} testID="job-pay-adjusted" /> : null}
                    {job.tip > 0 ? <Line label={t('money.jobPay.tip')} detail={t('money.jobPay.tipDetail')} amount={money(job.tip, currency)} tone="success" first={!lines.length && !job.adjusted} testID="job-pay-tip" /> : null}
                    <XStack justifyContent="space-between" gap={12} paddingVertical={10} paddingHorizontal={14} borderTopWidth={1} borderTopColor="$border" backgroundColor="$surfaceRaised">
                        <Body fontSize={15} lineHeight={20} fontWeight="800">
                            {t('money.jobPay.total')}
                        </Body>
                        <Body fontSize={15} lineHeight={20} fontWeight="800" tabular>
                            {money(total, currency)}
                        </Body>
                    </XStack>
                </Card>

                {target ? <TargetCard target={target} currency={currency} t={t} testID="job-pay-target" /> : null}

                {onMessageDispatch ? (
                    <XStack>
                        <IssueButton kind="secondary" label={t('money.jobPay.somethingWrong')} busy={messaging} onPress={() => onMessageDispatch(payLinesText(job, currency, t))} testID="job-pay-message" />
                    </XStack>
                ) : null}
                {onOpenOrder ? (
                    <XStack>
                        <IssueButton kind="secondary" label={t('money.jobPay.openOrder')} onPress={() => onOpenOrder(job.id)} testID="job-pay-order" />
                    </XStack>
                ) : null}
            </ScrollView>
        </YStack>
    );
}

export default JobPayScreen;
