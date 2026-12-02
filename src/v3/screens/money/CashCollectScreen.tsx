/**
 * Collect cash — round 3, s35 (the change calculator, "app work") and s36
 * (collected).
 *
 * Opened from the order's cash on delivery section. The amount owed is large
 * at the top; the driver taps what the customer handed over (Exact, or the
 * notes a customer is likely to give) or types it on the keypad, and sees the
 * change to give back, or what is still owed. "I have the £84.00" records the
 * cash on the order (`POST orders/{id}/cash-collected` with what was tendered;
 * queued with no signal) and shows what was collected and the cash the driver
 * is now carrying, to hand in at the depot.
 *
 * "They can't pay" goes back to the order and on to Can't deliver for it: the
 * order cannot be completed while cash is owed.
 */
import { useMemo, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Spinner, XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { BigButton, LinkButton } from '../../onboarding/AuthScaffold';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useTranslation } from '../../i18n/useTranslation';
import { useFleetbase } from '../../api';
import { formatClock } from '../../format';
import { cashOnDeliveryOf, customerNameOf, payloadOf, trackingNumberOf, useOrderRecord } from '../../data';
import { recordCashCollected, useDriverCash } from '../../data/money';
import { HeaderButton } from '../inspection/parts';
import { Card, useColor } from '../me/parts';
import { FigureRow, money } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

/** Digits after the point for a currency (0 for yen, 2 for most). */
function decimalsOf(currency?: string | null): number {
    try {
        return new Intl.NumberFormat('en', { style: 'currency', currency: currency || 'USD' }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
        return 2;
    }
}

/** The notes a customer is likely to hand over for this amount: the next ten, fifty, and a bit more. */
export function quickAmounts(dueMajor: number): number[] {
    const scale = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, dueMajor))) - 1));
    const up = (step: number) => Math.ceil(dueMajor / (step * scale)) * step * scale;
    const picks = [up(10), up(50), up(100), up(50) + 20 * scale, up(100) + 50 * scale].filter((v) => v > dueMajor);
    return [...new Set(picks)].sort((a, b) => a - b).slice(0, 3);
}

export interface CashCollectScreenProps {
    orderId?: string;
    driverId?: string;
    onBack?: () => void;
    /** "Carry on with the waypoint": back to the order. */
    onDone?: () => void;
    /** "They can't pay": the order's couldn't-deliver path. Back to the order when not given. */
    onCantPay?: () => void;
}

export function CashCollectScreen({ orderId, driverId, onBack, onDone, onCantPay }: CashCollectScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const insets = useSafeAreaInsets();
    const { adapter } = useFleetbase();
    const { order } = useOrderRecord(orderId);
    const cod = cashOnDeliveryOf(order);
    const currency = cod?.currency ?? null;
    const decimals = decimalsOf(currency);
    const factor = Math.pow(10, decimals);
    const due = cod?.amount ?? 0;
    const dueMajor = due / factor;
    const [given, setGiven] = useState('');
    const [saving, setSaving] = useState(false);
    const [done, setDone] = useState<{ tendered: number; at: string } | null>(null);
    const cash = useDriverCash(driverId, done ? 1 : 0);
    const onSuccessInk = useColor('background');

    const quick = useMemo(() => [{ label: t('money.collect.exact'), value: String(dueMajor) }, ...quickAmounts(dueMajor).map((v) => ({ label: money(Math.round(v * factor), currency).replace(/[.,]00$/, ''), value: String(v) }))], [dueMajor, factor, currency, t]);
    const givenMinor = Math.round((parseFloat(given || '0') || 0) * factor);
    const short = givenMinor < due;
    const difference = Math.abs(givenMinor - due);
    const number = trackingNumberOf(order) ?? order?.public_id ?? orderId ?? '';
    const customer = customerNameOf(order);

    const press = (key: string) => {
        setGiven((current) => {
            if (key === 'del') return current.slice(0, -1);
            if (key === '.') return decimals === 0 || current.includes('.') ? current : (current || '0') + '.';
            if (current.length >= 7) return current;
            const [, fraction] = current.split('.');
            if (fraction !== undefined && fraction.length >= decimals) return current;
            return current === '0' ? key : current + key;
        });
    };

    const savingRef = useRef(false);
    const confirm = async () => {
        if (!orderId || short || savingRef.current) return;
        savingRef.current = true;
        setSaving(true);
        try {
            await recordCashCollected(adapter, orderId, due, givenMinor, currency);
            setDone({ tendered: givenMinor, at: new Date().toISOString() });
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const header = (
        <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={8}>
            <HeaderButton icon="back" label={t('money.collect.back')} onPress={onBack} testID="cash-collect-back" />
            <YStack flex={1} gap={1} minWidth={0}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" accessibilityRole="header">
                    {t('money.collect.title')}
                </Body>
                {number ? (
                    <Body fontFamily="$mono" fontSize={13} lineHeight={17} fontWeight="500" tone="secondary" numberOfLines={1} selectable>
                        {number}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );

    if (!order || !cod) {
        return (
            <YStack style={screen}>
                {header}
                <YStack paddingHorizontal={16} gap={12}>
                    <Skeleton height={130} borderRadius={20} />
                    <Skeleton height={300} borderRadius={16} />
                </YStack>
            </YStack>
        );
    }

    /* -- s36: collected. -- */
    if (done) {
        // What the server counts as held, plus this order if it has not reached the server yet.
        const rows = cash.orders.some((o) => o.id === order.public_id || o.id === orderId) ? cash.orders : [...cash.orders, { id: String(orderId), tracking_number: number, place: payloadOf(order).dropoff?.name ?? customer ?? null, amount: due, currency }];
        const total = rows.filter((o) => (o.currency ?? null) === currency).reduce((sum, o) => sum + o.amount, 0);
        return (
            <YStack style={screen} testID="cash-collected">
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: topInset + 48, gap: 20, paddingBottom: 16 }}>
                    <YStack alignItems="center" gap={12}>
                        <YStack width={76} height={76} borderRadius={38} backgroundColor="$success" alignItems="center" justifyContent="center">
                            <Svg width={38} height={38} viewBox="0 0 24 24" fill="none" stroke={onSuccessInk} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
                                <Path d="M5 12.5l4.5 4.5L19 7.5" />
                            </Svg>
                        </YStack>
                        <Body fontSize={30} lineHeight={34} fontWeight="800" letterSpacing={-0.6} tabular textAlign="center" accessibilityRole="header">
                            {t('money.collect.collectedTitle', { amount: money(due, currency) })}
                        </Body>
                        <Body fontSize={16} lineHeight={24} tone="secondary" textAlign="center">
                            {t('money.collect.collectedBody')}
                        </Body>
                    </YStack>
                    <Card flush borderRadius={18} paddingVertical={4}>
                        <FigureRow first label={t('money.collect.theyGave')} value={money(done.tendered, currency)} />
                        <FigureRow label={t('money.collect.youGaveBack')} value={money(Math.max(0, done.tendered - due), currency)} />
                        <FigureRow label={t('money.collect.recorded')} value={t('money.collect.recordedAt', { time: formatClock(done.at) })} />
                    </Card>
                    <YStack borderRadius={18} backgroundColor="$warningFill" borderWidth={1} borderColor="$warningBorder" padding={16} gap={12} testID="cash-collected-carrying">
                        <XStack alignItems="center" justifyContent="space-between">
                            <YStack gap={2}>
                                <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="warning">
                                    {t('money.collect.carrying').toUpperCase()}
                                </Body>
                                <Body fontSize={34} lineHeight={40} fontWeight="800" tabular>
                                    {money(total, currency)}
                                </Body>
                            </YStack>
                            <Body fontSize={13} lineHeight={18} fontWeight="700" tone="secondary">
                                {t('money.collect.ordersCount', { count: rows.length })}
                            </Body>
                        </XStack>
                        {rows.map((row) => (
                            <XStack key={row.id} alignItems="center" gap={10} paddingTop={10} borderTopWidth={1} borderTopColor="$warningBorder">
                                <YStack flex={1} gap={1} minWidth={0}>
                                    <Body fontSize={14} lineHeight={19} fontWeight="700" numberOfLines={1}>
                                        {row.place ?? t('money.order')}
                                    </Body>
                                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} fontWeight="500" tone="secondary" numberOfLines={1}>
                                        {row.tracking_number ?? row.id}
                                    </Body>
                                </YStack>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" tabular>
                                    {money(row.amount, row.currency)}
                                </Body>
                            </XStack>
                        ))}
                        <Body fontSize={13} lineHeight={19} tone="secondary">
                            {t('money.collect.handItIn')}
                        </Body>
                    </YStack>
                </ScrollView>
                <YStack paddingHorizontal={16} paddingTop={12} paddingBottom={Math.max(insets.bottom, 16) + 12}>
                    <BigButton onPress={onDone ?? onBack} testID="cash-collected-carry-on">
                        {t('money.collect.carryOn')}
                    </BigButton>
                </YStack>
            </YStack>
        );
    }

    /* -- s35: the calculator. -- */
    const owes = customer ? t('money.collect.owes', { name: customer }) : t('money.collect.owesNoName');
    return (
        <YStack style={screen} testID="cash-collect-screen">
            {header}
            <YStack flex={1} paddingHorizontal={16} paddingTop={8} gap={14}>
                <YStack alignItems="center" gap={2} padding={18} borderRadius={20} backgroundColor="$warningFill" borderWidth={1} borderColor="$warningBorder" testID="cash-collect-due">
                    <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="warning" numberOfLines={1}>
                        {owes.toUpperCase()}
                    </Body>
                    <Body fontSize={52} lineHeight={56} fontWeight="800" letterSpacing={-1} tabular numberOfLines={1} adjustsFontSizeToFit>
                        {money(due, currency)}
                    </Body>
                    <Body fontSize={14} lineHeight={19} tone="secondary" textAlign="center">
                        {t('money.collect.countFirst')}
                    </Body>
                </YStack>

                <YStack gap={8}>
                    <Body fontSize={13} lineHeight={18} fontWeight="700" tone="secondary">
                        {t('money.collect.howMuch')}
                    </Body>
                    <XStack gap={8}>
                        {quick.map((q) => {
                            const on = given === q.value || (given !== '' && Number(given) === Number(q.value));
                            return (
                                <XStack
                                    key={q.label}
                                    flex={1}
                                    height={48}
                                    borderRadius={14}
                                    alignItems="center"
                                    justifyContent="center"
                                    backgroundColor={on ? '$primaryFill' : '$surface'}
                                    borderWidth={on ? 1.5 : 1}
                                    borderColor={on ? '$primary' : '$border'}
                                    onPress={() => setGiven(q.value)}
                                    pressStyle={{ opacity: 0.8 }}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: on }}
                                    testID={`cash-collect-quick-${q.value}`}
                                >
                                    <Body fontSize={16} lineHeight={21} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit>
                                        {q.label}
                                    </Body>
                                </XStack>
                            );
                        })}
                    </XStack>
                </YStack>

                <XStack gap={8}>
                    <YStack flex={1} gap={2} paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surface" borderWidth={1.5} borderColor="$primary">
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.5} tone="secondary">
                            {t('money.collect.theyGave').toUpperCase()}
                        </Body>
                        <Body fontSize={28} lineHeight={34} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit testID="cash-collect-given">
                            {money(givenMinor, currency)}
                        </Body>
                    </YStack>
                    <YStack flex={1} gap={2} paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor={short ? '$dangerFill' : '$successFill'} borderWidth={1} borderColor={short ? '$dangerBorder' : '$successBorder'}>
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.5} tone="secondary">
                            {t(short ? 'money.collect.stillOwed' : 'money.collect.giveBack').toUpperCase()}
                        </Body>
                        <Body fontSize={28} lineHeight={34} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit tone={short ? 'danger' : 'success'} testID="cash-collect-change">
                            {money(difference, currency)}
                        </Body>
                    </YStack>
                </XStack>

                <YStack gap={8}>
                    {[
                        ['1', '2', '3'],
                        ['4', '5', '6'],
                        ['7', '8', '9'],
                        [decimals ? '.' : '', '0', 'del'],
                    ].map((row, r) => (
                        <XStack key={r} gap={8}>
                            {row.map((key, k) =>
                                key ? (
                                    <XStack
                                        key={k}
                                        flex={1}
                                        height={54}
                                        borderRadius={14}
                                        alignItems="center"
                                        justifyContent="center"
                                        backgroundColor="$surface"
                                        borderWidth={1}
                                        borderColor="$border"
                                        onPress={() => press(key)}
                                        pressStyle={{ backgroundColor: '$surfaceRaised' }}
                                        accessibilityRole="button"
                                        accessibilityLabel={key === 'del' ? t('money.collect.delete') : key}
                                        testID={`cash-collect-key-${key === '.' ? 'point' : key}`}
                                    >
                                        <Body fontSize={22} lineHeight={28} fontWeight="800" tabular>
                                            {key === 'del' ? '⌫' : key}
                                        </Body>
                                    </XStack>
                                ) : (
                                    <YStack key={k} flex={1} />
                                )
                            )}
                        </XStack>
                    ))}
                </YStack>
            </YStack>

            <YStack paddingHorizontal={16} paddingTop={12} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={8}>
                <XStack
                    height={60}
                    borderRadius={16}
                    alignItems="center"
                    justifyContent="center"
                    backgroundColor={short ? '$surfaceRaised' : '$success'}
                    onPress={short || saving ? undefined : () => void confirm()}
                    pressStyle={{ opacity: 0.85 }}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: short || saving, busy: saving }}
                    testID="cash-collect-confirm"
                >
                    {saving ? (
                        <Spinner size="small" color={'$background' as never} />
                    ) : (
                        <Body fontSize={18} lineHeight={24} fontWeight="800" color={short ? '$textSecondary' : '$background'} numberOfLines={1}>
                            {short ? t('money.collect.notEnough') : t('money.collect.iHave', { amount: money(due, currency) })}
                        </Body>
                    )}
                </XStack>
                <LinkButton onPress={onCantPay ?? onBack} testID="cash-collect-cant-pay">
                    {t('money.collect.cantPay')}
                </LinkButton>
            </YStack>
        </YStack>
    );
}

export default CashCollectScreen;
