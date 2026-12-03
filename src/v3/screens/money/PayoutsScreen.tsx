/**
 * Payouts — from Earnings' payout line (round 3, MoneyC's payout history, which
 * MoneyB's notes send the payout line to): the week being earned, upcoming, and
 * the weeks before it, paid or failed. Nothing about bank details lives here: a
 * failed payout says to fix them with the organisation's office or on the web.
 */
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useTranslation } from '../../i18n/useTranslation';
import { Card } from '../me/parts';
import { IssueButton, IssueHeader, IssueMessage } from '../me/issueParts';
import { usePayouts } from '../../data/money';
import { dayLabel } from '../EarningsScreen';
import { MoneyTag, money } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

export interface PayoutsScreenProps {
    driverId?: string;
    reloadToken?: number;
    organizationName?: string;
    onBack?: () => void;
    onMessageDispatch?: () => void;
}

export function PayoutsScreen({ driverId, reloadToken = 0, organizationName, onBack, onMessageDispatch }: PayoutsScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { payouts, payoutFailed } = usePayouts(driverId, reloadToken);
    const header = <IssueHeader title={t('money.payouts.title')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="payouts-header" />;

    return (
        <YStack style={screen} testID="payouts-screen">
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 32 }}>
                {payoutFailed ? (
                    <YStack gap={8}>
                        <IssueMessage
                            tone="danger"
                            icon="warning"
                            alert
                            title={t('money.states.payoutFailedTitle', { amount: money(payoutFailed.amount, payoutFailed.currency) })}
                            body={t('money.states.payoutFailedBody', { organization: organizationName ?? t('money.states.yourOrganization') })}
                            testID="payouts-failed"
                        />
                        {onMessageDispatch ? (
                            <XStack>
                                <IssueButton kind="secondary" label={t('money.states.messageDispatch')} onPress={onMessageDispatch} />
                            </XStack>
                        ) : null}
                    </YStack>
                ) : null}
                {payouts ? (
                    <Card flush borderRadius={16} accessibilityRole="list" testID="payouts-list">
                        {payouts.map((payout, i) => {
                            const tag =
                                payout.status === 'upcoming'
                                    ? { label: t('money.payouts.upcoming'), tone: 'neutral' as const }
                                    : payout.status === 'paid'
                                      ? { label: t('money.payouts.paid'), tone: 'success' as const }
                                      : payout.status === 'failed'
                                        ? { label: t('money.payouts.failed'), tone: 'danger' as const }
                                        : null;
                            const span = `${dayLabel(payout.from, { day: 'numeric', month: 'short' })} – ${dayLabel(payout.to, { day: 'numeric', month: 'short' })}`;
                            return (
                                <XStack key={payout.date} alignItems="center" gap={12} minHeight={56} paddingVertical={8} paddingHorizontal={14} borderTopWidth={i === 0 ? 0 : 1} borderTopColor="$border" testID={`payout-${payout.date}`}>
                                    <YStack flex={1} minWidth={0} gap={1}>
                                        <Body fontSize={15} lineHeight={20} fontWeight="800" tabular numberOfLines={1}>
                                            {dayLabel(payout.date, { weekday: 'short', day: 'numeric', month: 'short' })}
                                        </Body>
                                        <Body fontSize={12} lineHeight={16} tone="secondary" tabular numberOfLines={1}>
                                            {payout.status === 'upcoming' ? t('money.payouts.spanSoFar', { span, count: payout.jobs }) : t('money.payouts.span', { span, count: payout.jobs })}
                                        </Body>
                                    </YStack>
                                    <Body fontSize={16} lineHeight={21} fontWeight="800" tabular>
                                        {money(payout.amount, payout.currency)}
                                    </Body>
                                    {tag ? (
                                        <MoneyTag size="md" tone={tag.tone}>
                                            {tag.label}
                                        </MoneyTag>
                                    ) : null}
                                </XStack>
                            );
                        })}
                    </Card>
                ) : (
                    <Skeleton height={300} borderRadius={16} />
                )}
                <Body fontSize={13} lineHeight={18} tone="secondary">
                    {t('money.payouts.bankNote', { organization: organizationName ?? t('money.states.yourOrganization') })}
                </Body>
            </ScrollView>
        </YStack>
    );
}

export default PayoutsScreen;
