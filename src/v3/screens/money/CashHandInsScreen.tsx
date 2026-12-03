/**
 * Me › Cash hand-ins: the receipts of cash handed in at the depot (round 3,
 * MoneyA's notes: "a receipt with time, person, amount and the orders, kept
 * under Me › Cash hand-ins"), newest first, with any hand-in still saved on
 * the phone at the top. A row opens its receipt.
 */

import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useTranslation } from '../../i18n/useTranslation';
import { formatDateTime } from '../../format';
import { Card, Chevron } from '../me/parts';
import { IssueHeader, IssueMessage } from '../me/issueParts';
import { useCashHandovers, useDriverCash, type CashHandover } from '../../data/money';
import { HandInReceipt } from './CashHandInScreen';
import { MoneyTag, money } from './parts';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

const TONE: Record<CashHandover['status'], 'neutral' | 'success' | 'cash' | 'danger'> = { waiting: 'neutral', confirmed: 'success', short: 'cash', over: 'cash', disputed: 'danger' };

export function CashHandInsScreen({ driverId, reloadToken = 0, onBack, onOpen }: { driverId?: string; reloadToken?: number; onBack?: () => void; onOpen?: (id: string) => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { handovers, loading, refresh } = useCashHandovers(driverId, reloadToken);
    const cash = useDriverCash(driverId, reloadToken);
    const header = <IssueHeader title={t('money.handIns.title')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="cash-handins-header" />;

    return (
        <YStack style={screen} testID="cash-handins-screen">
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 32 }} refreshControl={<PullRefresh refreshing={loading} onRefresh={refresh} />}>
                {cash.pending.map((entry) => (
                    <IssueMessage key={entry.key} tone="calm" icon="phone" title={t('money.handIns.savedTitle', { amount: money(entry.amount, entry.currency) })} body={t('money.states.savedBody')} />
                ))}
                {handovers ? (
                    handovers.length ? (
                        <Card flush borderRadius={16} accessibilityRole="list">
                            {handovers.map((handover, i) => (
                                <HandInRow key={handover.id} handover={handover} first={i === 0} t={t} onPress={onOpen ? () => onOpen(handover.id) : undefined} />
                            ))}
                        </Card>
                    ) : (
                        <Body fontSize={14} lineHeight={19} tone="secondary" textAlign="center" paddingVertical={24}>
                            {t('money.handIns.empty')}
                        </Body>
                    )
                ) : (
                    <Skeleton height={240} borderRadius={16} />
                )}
            </ScrollView>
        </YStack>
    );
}

function HandInRow({ handover, first, t, onPress }: { handover: CashHandover; first?: boolean; t: T; onPress?: () => void }) {
    const amount = handover.amount_counted ?? handover.amount_expected;
    return (
        <XStack alignItems="center" gap={12} minHeight={60} paddingVertical={8} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" onPress={onPress} pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined} accessibilityRole={onPress ? 'button' : 'text'} testID={`cash-handin-${handover.id}`}>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" tabular numberOfLines={1}>
                    {formatDateTime(handover.confirmed_at ?? handover.handed_at)}
                </Body>
                <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                    {[handover.received_by?.name, t('money.handIns.orders', { count: handover.orders.length })].filter(Boolean).join(' · ')}
                </Body>
            </YStack>
            <Body fontSize={16} lineHeight={21} fontWeight="800" tabular>
                {money(amount, handover.currency)}
            </Body>
            <MoneyTag size="md" tone={TONE[handover.status]}>
                {t(`money.handIns.status.${handover.status}`)}
            </MoneyTag>
            {onPress ? <Chevron /> : null}
        </XStack>
    );
}

/** One receipt, opened from the list (or a push saying the depot confirmed). */
export function CashReceiptScreen({ driverId, handoverId, reloadToken = 0, onBack }: { driverId?: string; handoverId?: string; reloadToken?: number; onBack?: () => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { handovers } = useCashHandovers(driverId, reloadToken);
    const handover = handovers?.find((h) => h.id === handoverId);
    const header = <IssueHeader title={t('money.receipt.title')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="cash-receipt-header" />;
    if (!handover) {
        return (
            <YStack style={screen}>
                {header}
                <YStack paddingHorizontal={16}>
                    <Skeleton height={260} borderRadius={16} />
                </YStack>
            </YStack>
        );
    }
    return <HandInReceipt handover={handover} header={header} t={t} testID="cash-receipt-screen" />;
}

export default CashHandInsScreen;
