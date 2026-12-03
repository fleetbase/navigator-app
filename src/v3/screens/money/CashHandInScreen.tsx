/**
 * Cash to hand in — round 3, MoneyA (s198), with the states of MoneyStates
 * (s201): counted short or over, waiting for the depot, no signal.
 *
 * Reached from End of day's "Cash to hand in" row and from Me. The total is
 * every order paid in cash that no hand-over covers yet (the server's count,
 * less hand-ins saved on this phone). The driver picks who at the depot takes
 * it (those at the cash desk today first); that person confirms with the
 * four-digit code on their console cash screen, or by signing on this phone,
 * or later in the console.
 *
 * A count that does not match is recorded, never blocked or settled here: the
 * driver counts again or sends it with a note. With no signal the hand-over is
 * saved on the phone and sent later; a code is checked then, so a wrong one
 * comes back as a "needs you" item in Waiting to send.
 *
 * Done: a receipt with the time, the person, the amount and the orders, kept
 * under Me › Cash hand-ins.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { TextInput, View } from 'react-native';
import { Spinner, XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { BigButton, LinkButton } from '../../onboarding/AuthScaffold';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useTranslation } from '../../i18n/useTranslation';
import { useFleetbase } from '../../api';
import { useSync } from '../../shell';
import { formatClock, formatDateTime } from '../../format';
import { BottomBar, Card, Rule, SmallButton, initialsOf, useColor } from '../me/parts';
import { IssueButton, IssueHeader, IssueMessage } from '../me/issueParts';
import { FuelSheet } from '../fuel/parts';
import { NO_INK, SignaturePad, isSignature, type Ink, type SignaturePadHandle } from '../proof/SignaturePad';
import { confirmHandover, handInCash, useCashReceivers, useDriverCash, type CashHandover, type CashReceiver, type HandInResult } from '../../data/money';
import { DepotCode, FieldLabel, FigureRow, HeldHero, OrderMoneyRow, Segments, money, signedMoney } from './parts';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type Phase =
    | { kind: 'form' }
    | { kind: 'differs'; counted: number; by?: string | null }
    | { kind: 'saved' }
    | { kind: 'done'; handover: CashHandover };

export interface CashHandInScreenProps {
    driverId?: string;
    reloadToken?: number;
    onBack?: () => void;
    /** Me › Cash hand-ins, where the receipts are kept. */
    onOpenHandIns?: () => void;
    onOpenOrder?: (orderId: string) => void;
}

const isToday = (iso?: string | null) => {
    if (!iso) return false;
    const d = new Date(iso);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
};

export function CashHandInScreen({ driverId, reloadToken = 0, onBack, onOpenHandIns, onOpenOrder }: CashHandInScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { adapter } = useFleetbase();
    const { isOnline } = useSync();
    const cash = useDriverCash(driverId, reloadToken);
    const receivers = useCashReceivers(driverId);

    const [receiver, setReceiver] = useState<CashReceiver | null>(null);
    const [picking, setPicking] = useState(false);
    const [method, setMethod] = useState<'code' | 'signature'>('code');
    const [code, setCode] = useState('');
    const [codeError, setCodeError] = useState<string | null>(null);
    const [ink, setInk] = useState<Ink>(NO_INK);
    const [signature, setSignature] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [sendingVia, setSendingVia] = useState<'form' | 'note' | 'console'>('form');
    const sendingRef = useRef(false);
    const [failure, setFailure] = useState<string | null>(null);
    const [phase, setPhase] = useState<Phase>({ kind: 'form' });
    const [noteOpen, setNoteOpen] = useState(false);
    const [note, setNote] = useState('');
    /** The waiting hand-over being confirmed with a code or a signature after all ("Use her code instead"). */
    const [confirming, setConfirming] = useState<CashHandover | null>(null);
    const pad = useRef<SignaturePadHandle>(null);

    // Whoever is at the cash desk today, until the driver chooses someone else.
    useEffect(() => {
        if (!receiver && receivers.length) setReceiver(receivers.find((r) => r.at_desk) ?? null);
    }, [receivers, receiver]);

    const held = cash.held[0];
    const currency = held?.currency ?? confirming?.currency ?? null;
    const orders = confirming ? confirming.orders : cash.orders.filter((order) => (order.currency ?? null) === (held?.currency ?? null));
    const amount = confirming ? confirming.amount_expected : (held?.amount ?? 0);
    const allToday = orders.every((order) => isToday(order.collected_at));
    const waiting = cash.waiting[0];
    const firstName = (receiver?.name ?? '').split(/\s+/)[0] || receiver?.name || '';

    const onInk = useCallback((next: Ink) => {
        setInk(next);
        if (!isSignature(next.strokes)) {
            setSignature(null);
            return;
        }
        setTimeout(() => {
            void pad.current?.read().then((image) => image && setSignature(image));
        }, 50);
    }, []);

    const ready = Boolean(receiver) && (method === 'code' ? code.length === 4 : Boolean(signature));

    const settle = useCallback(
        (result: HandInResult) => {
            if (result.kind === 'done') {
                setPhase({ kind: 'done', handover: result.handover });
                setConfirming(null);
                void cash.refresh();
            } else if (result.kind === 'saved') {
                setPhase({ kind: 'saved' });
            } else if (result.kind === 'count_differs') {
                // The depot's count is on the server; read it to say what they counted.
                void cash.refresh().then(() => undefined);
                setPhase({ kind: 'differs', counted: cash.count?.amount ?? amount, by: cash.count?.by_name ?? receiver?.name });
            } else if (result.kind === 'wrong_code') {
                setCodeError(t('money.handIn.wrongCode', { name: receiver?.name ?? '' }));
                setCode('');
            } else {
                setFailure(result.message || t('money.handIn.failed'));
            }
        },
        [cash, amount, receiver, t]
    );

    const send = useCallback(
        async (options: { acceptDifference?: boolean; note?: string; console?: boolean } = {}) => {
            if (!driverId || sendingRef.current) return;
            sendingRef.current = true;
            setSendingVia(options.console ? 'console' : options.note !== undefined ? 'note' : 'form');
            setSending(true);
            setFailure(null);
            setCodeError(null);
            try {
                const viaConsole = Boolean(options.console);
                const result = confirming
                    ? await confirmHandover(adapter, confirming.id, { method, receiver, code, signature: signature ?? undefined, note: options.note, acceptDifference: options.acceptDifference })
                    : await handInCash(adapter, {
                          driverId,
                          orders: orders.map((order) => order.id),
                          amount,
                          currency,
                          method: viaConsole ? 'console' : method,
                          receiver,
                          code,
                          signature: signature ?? undefined,
                          note: options.note,
                          acceptDifference: options.acceptDifference,
                      });
                settle(result);
            } finally {
                sendingRef.current = false;
                setSending(false);
            }
        },
        [adapter, driverId, confirming, method, receiver, code, signature, orders, amount, currency, settle]
    );

    const onHandIn = () => {
        // The depot already counted, and it is not what the app says: say so before anything is sent.
        const count = cash.count;
        if (count && count.amount !== amount && phase.kind === 'form') {
            setPhase({ kind: 'differs', counted: count.amount, by: count.by_name ?? receiver?.name });
            return;
        }
        void send();
    };

    const header = <IssueHeader title={t('money.handIn.title')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="cash-handin-header" />;

    /* -- Not asked yet. -- */
    if (!cash.ready && !cash.pending.length) {
        return (
            <YStack style={screen} testID="cash-handin-loading">
                {header}
                <YStack paddingHorizontal={16} gap={12}>
                    <Skeleton height={120} borderRadius={18} />
                    <Skeleton height={200} borderRadius={16} />
                </YStack>
            </YStack>
        );
    }

    /* -- Done: the receipt. -- */
    if (phase.kind === 'done') {
        return <HandInReceipt handover={phase.handover} header={header} t={t} onDone={onBack} onOpenHandIns={onOpenHandIns} testID="cash-handin-receipt" />;
    }

    /* -- Saved on phone (no signal). -- */
    if (phase.kind === 'saved') {
        return (
            <YStack style={screen} testID="cash-handin-saved">
                {header}
                <YStack flex={1} paddingHorizontal={16} gap={12}>
                    <IssueMessage tone="calm" icon="phone" title={t('money.states.savedTitle')} body={t('money.states.savedBody')} testID="cash-handin-saved-message" />
                    <Card flush>
                        <FigureRow first label={t('money.receipt.amount')} value={money(amount, currency)} />
                        {receiver ? <FigureRow label={t('money.receipt.takenBy')} value={receiver.name} /> : null}
                        <FigureRow label={t('money.receipt.orders')} value={String(orders.length)} />
                    </Card>
                </YStack>
                <BottomBar>
                    <BigButton onPress={onBack} testID="cash-handin-saved-done">
                        {t('common.done')}
                    </BigButton>
                </BottomBar>
            </YStack>
        );
    }

    /* -- Counted short or over. -- */
    if (phase.kind === 'differs') {
        // The depot's count as the server has it now (it may have been entered again), else what came back first.
        const counted = cash.count?.amount ?? phase.counted;
        const difference = counted - amount;
        const who = (phase.by ?? receiver?.name ?? '').split(/\s+/)[0] || t('money.handIn.theDepot');
        return (
            <YStack style={screen} testID="cash-handin-differs">
                {header}
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingBottom: 16 }}>
                    <IssueMessage
                        tone="warning"
                        icon="warning"
                        alert
                        title={t('money.states.countedTitle', { name: who, amount: money(counted, currency) })}
                        body={t(difference < 0 ? 'money.states.countedLess' : 'money.states.countedMore', { amount: money(Math.abs(difference), currency) })}
                        testID="cash-handin-differs-message"
                    />
                    <Card flush>
                        <FigureRow first label={t('money.states.appSays')} value={money(amount, currency)} />
                        <FigureRow label={t('money.states.counted')} value={money(counted, currency)} tone="warning" />
                        <FigureRow label={t('money.states.difference')} value={signedMoney(difference, currency)} tone="warning" testID="cash-handin-difference" />
                    </Card>
                    <XStack gap={8}>
                        <IssueButton
                            kind="secondary"
                            label={t('money.states.countAgain')}
                            onPress={() => {
                                setPhase({ kind: 'form' });
                                void cash.refresh();
                            }}
                            testID="cash-handin-count-again"
                        />
                        <IssueButton label={t('money.states.sendWithNote')} onPress={() => setNoteOpen(true)} disabled={sending} busy={sending && sendingVia === 'note'} testID="cash-handin-send-note" />
                    </XStack>
                    {failure ? <IssueMessage tone="danger" icon="warning" title={t('money.handIn.failedTitle')} body={failure} /> : null}
                </ScrollView>
                <FuelSheet visible={noteOpen} onClose={() => setNoteOpen(false)} title={t('money.states.noteTitle')} body={t('money.states.noteBody')} t={t} testID="cash-handin-note-sheet">
                    <NoteInput value={note} onChange={setNote} placeholder={t('money.states.notePlaceholder')} />
                    <BigButton
                        loading={sending}
                        disabled={!note.trim()}
                        onPress={() => {
                            setNoteOpen(false);
                            void send({ acceptDifference: true, note: note.trim() });
                        }}
                        testID="cash-handin-note-send"
                    >
                        {t('money.states.sendIt', { amount: money(counted, currency) })}
                    </BigButton>
                </FuelSheet>
            </YStack>
        );
    }

    /* -- Waiting for the depot (left for the console). -- */
    if (waiting && !confirming && !orders.length) {
        const who = (waiting.received_by?.name ?? '').split(/\s+/)[0];
        return (
            <YStack style={screen} testID="cash-handin-waiting">
                {header}
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 10, paddingBottom: 16 }} refreshControl={<PullRefresh refreshing={cash.loading} onRefresh={cash.refresh} />}>
                    <IssueMessage
                        tone="calm"
                        icon="progress"
                        title={who ? t('money.states.waitingTitle', { name: who }) : t('money.states.waitingTitleNoName')}
                        body={t('money.states.waitingBody', { amount: money(waiting.amount_expected, waiting.currency) })}
                        testID="cash-handin-waiting-message"
                    />
                    <XStack gap={8}>
                        <IssueButton
                            kind="secondary"
                            label={who ? t('money.states.useCode', { name: who }) : t('money.states.useCodeNoName')}
                            onPress={() => {
                                setConfirming(waiting);
                                setMethod('code');
                            }}
                            testID="cash-handin-use-code"
                        />
                    </XStack>
                </ScrollView>
            </YStack>
        );
    }

    /* -- Nothing to hand in. -- */
    if (!orders.length) {
        return (
            <YStack style={screen} testID="cash-handin-empty">
                {header}
                <YStack paddingHorizontal={16} gap={12}>
                    {cash.pending.length ? (
                        <IssueMessage tone="calm" icon="phone" title={t('money.states.savedTitle')} body={t('money.states.savedBody')} testID="cash-handin-pending" />
                    ) : (
                        <IssueMessage tone="success" icon="tick" title={t('money.handIn.nothingTitle')} body={t('money.handIn.nothingBody')} />
                    )}
                    {onOpenHandIns ? <LinkButton onPress={onOpenHandIns}>{t('money.handIn.seeReceipts')}</LinkButton> : null}
                </YStack>
            </YStack>
        );
    }

    /* -- The form (MoneyA). -- */
    return (
        <YStack style={screen} testID="cash-handin-screen">
            {header}
            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 16 }}
                keyboardShouldPersistTaps="handled"
                scrollEnabled
                refreshControl={<PullRefresh refreshing={cash.loading} onRefresh={cash.refresh} />}
            >
                <HeldHero
                    label={t('money.handIn.holding')}
                    amount={money(amount, currency)}
                    sub={t(allToday ? 'money.handIn.fromOrdersToday' : 'money.handIn.fromOrders', { count: orders.length })}
                    testID="cash-handin-total"
                />

                <Card flush accessibilityRole="list" accessibilityLabel={t('money.handIn.ordersLabel')} testID="cash-handin-orders">
                    {orders.map((order, i) => (
                        <OrderMoneyRow key={order.id} first={i === 0} place={order.place ?? t('money.order')} number={order.tracking_number ?? order.id} amount={money(order.amount, order.currency)} onPress={onOpenOrder ? () => onOpenOrder(order.id) : undefined} testID={`cash-handin-order-${order.id}`} />
                    ))}
                </Card>

                <YStack marginTop={2}>
                    <FieldLabel>{t('money.handIn.who')}</FieldLabel>
                </YStack>
                <Card flexDirection="row" alignItems="center" gap={12} paddingVertical={10} borderRadius={16} testID="cash-handin-receiver">
                    {receiver ? (
                        <>
                            <YStack width={36} height={36} borderRadius={18} backgroundColor="$primaryFill" alignItems="center" justifyContent="center" flexShrink={0}>
                                <Body fontSize={14} fontWeight="800" tone="brand">
                                    {initialsOf(receiver.name)}
                                </Body>
                            </YStack>
                            <YStack flex={1} minWidth={0}>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                    {receiver.name}
                                </Body>
                                {receiver.at_desk ? (
                                    <Body fontSize={13} lineHeight={18} tone="secondary" numberOfLines={1}>
                                        {t('money.handIn.atDesk')}
                                    </Body>
                                ) : null}
                            </YStack>
                            <SmallButton label={t('money.handIn.change')} height={32} paddingHorizontal={10} borderRadius={10} backgroundColor="$transparent" onPress={() => setPicking(true)} testID="cash-handin-change" />
                        </>
                    ) : (
                        <>
                            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" tone="secondary">
                                {t('money.handIn.nobodyChosen')}
                            </Body>
                            <SmallButton label={t('money.handIn.choose')} height={32} paddingHorizontal={10} borderRadius={10} backgroundColor="$transparent" onPress={() => setPicking(true)} testID="cash-handin-choose" />
                        </>
                    )}
                </Card>

                <FieldLabel>{t('money.handIn.confirmWith')}</FieldLabel>
                <Segments
                    label={t('money.handIn.confirmWith')}
                    value={method}
                    onChange={(next) => {
                        setMethod(next);
                        setCodeError(null);
                    }}
                    options={[
                        { value: 'code', label: t('money.handIn.theirCode') },
                        { value: 'signature', label: t('money.handIn.theirSignature') },
                    ]}
                    testID="cash-handin-method"
                />
                {method === 'code' ? (
                    <>
                        <DepotCode value={code} onChange={(next) => (setCode(next), setCodeError(null))} label={t('money.handIn.codeLabel', { name: receiver?.name ?? '' })} error={Boolean(codeError)} testID="cash-handin-code" />
                        <Body fontSize={13} lineHeight={18} tone={codeError ? 'danger' : 'secondary'} testID="cash-handin-code-help">
                            {codeError ?? t('money.handIn.codeHelp', { name: firstName || t('money.handIn.theDepot') })}
                        </Body>
                    </>
                ) : (
                    <View style={{ height: 220 }}>
                        <SignaturePad ref={pad} ink={ink} onInk={onInk} variant="upright" hint={t('money.handIn.signHere')} signer={receiver?.name} label={t('money.handIn.signLabel', { name: receiver?.name ?? '' })} testID="cash-handin-signature" />
                    </View>
                )}
                {!isOnline ? (
                    <Body fontSize={13} lineHeight={18} tone="secondary" testID="cash-handin-offline">
                        {t('money.states.offlineNote')}
                    </Body>
                ) : null}
                {failure ? <IssueMessage tone="danger" icon="warning" title={t('money.handIn.failedTitle')} body={failure} testID="cash-handin-failed" /> : null}
                {!confirming && sending && sendingVia === 'console' ? (
                    <YStack height={48} alignItems="center" justifyContent="center" accessibilityState={{ busy: true }} testID="cash-handin-console">
                        <Spinner size="small" color={'$textSecondary' as never} />
                    </YStack>
                ) : !confirming ? (
                    <LinkButton onPress={sending ? undefined : () => void send({ console: true })} testID="cash-handin-console">
                        {receiver ? t('money.handIn.inConsole', { name: firstName }) : t('money.handIn.inConsoleNoName')}
                    </LinkButton>
                ) : null}
            </ScrollView>

            <BottomBar>
                <BigButton onPress={onHandIn} disabled={!ready || sending} loading={sending && sendingVia === 'form'} testID="cash-handin-submit">
                    {t('money.handIn.submit', { amount: money(amount, currency) })}
                </BigButton>
            </BottomBar>

            <FuelSheet visible={picking} onClose={() => setPicking(false)} title={t('money.handIn.pickTitle')} body={t('money.handIn.pickBody')} t={t} testID="cash-handin-picker">
                <Card flush>
                    <ScrollView style={{ maxHeight: 360 }}>
                        {receivers.map((person, i) => (
                            <XStack
                                key={person.id}
                                alignItems="center"
                                gap={12}
                                minHeight={56}
                                paddingHorizontal={14}
                                borderTopWidth={i === 0 ? 0 : 1}
                                borderTopColor="$border"
                                onPress={() => {
                                    setReceiver(person);
                                    setPicking(false);
                                    setCode('');
                                    setCodeError(null);
                                }}
                                pressStyle={{ backgroundColor: '$surfaceRaised' }}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: receiver?.id === person.id }}
                                testID={`cash-handin-person-${person.id}`}
                            >
                                <YStack width={36} height={36} borderRadius={18} backgroundColor="$primaryFill" alignItems="center" justifyContent="center">
                                    <Body fontSize={14} fontWeight="800" tone="brand">
                                        {initialsOf(person.name)}
                                    </Body>
                                </YStack>
                                <YStack flex={1} minWidth={0}>
                                    <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                                        {person.name}
                                    </Body>
                                    {person.at_desk ? (
                                        <Body fontSize={13} lineHeight={18} tone="secondary">
                                            {t('money.handIn.atDesk')}
                                        </Body>
                                    ) : null}
                                </YStack>
                                <YStack width={24} height={24} borderRadius={12} borderWidth={receiver?.id === person.id ? 7 : 1.5} borderColor={receiver?.id === person.id ? '$primary' : '$textMuted'} />
                            </XStack>
                        ))}
                        {!receivers.length ? (
                            <Body padding={14} fontSize={14} tone="secondary">
                                {t('money.handIn.nobodyToPick')}
                            </Body>
                        ) : null}
                    </ScrollView>
                </Card>
            </FuelSheet>
        </YStack>
    );
}

/** A few lines of the driver's own words, in the theme's field look. */
function NoteInput({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
    const border = useColor('border');
    const fill = useColor('background');
    const ink = useColor('textPrimary');
    const muted = useColor('textMuted');
    return (
        <TextInput
            value={value}
            onChangeText={onChange}
            multiline
            placeholder={placeholder}
            placeholderTextColor={muted}
            style={{ minHeight: 96, borderRadius: 14, borderWidth: 1, borderColor: border, backgroundColor: fill, color: ink, padding: 12, fontSize: 16, textAlignVertical: 'top' }}
            testID="cash-handin-note"
        />
    );
}

/** The receipt of one hand-in: time, person, amount and the orders. */
export function HandInReceipt({ handover, header, t, onDone, onOpenHandIns, testID }: { handover: CashHandover; header?: ReactNode; t: (k: string, o?: Record<string, unknown>) => string; onDone?: () => void; onOpenHandIns?: () => void; testID?: string }) {
    const screen = useScreenStyle();
    const counted = handover.amount_counted ?? handover.amount_expected;
    const who = handover.received_by?.name ?? '';
    const tone = handover.status === 'confirmed' ? 'success' : handover.status === 'waiting' ? 'calm' : 'warning';
    const title =
        handover.status === 'waiting'
            ? t('money.receipt.waitingTitle', { amount: money(handover.amount_expected, handover.currency) })
            : handover.status === 'disputed'
              ? t('money.receipt.disputedTitle')
              : t('money.receipt.doneTitle', { amount: money(counted, handover.currency) });
    const body =
        handover.status === 'waiting'
            ? t('money.receipt.waitingBody')
            : handover.status === 'short' || handover.status === 'over'
              ? t('money.receipt.differenceBody', { amount: signedMoney(handover.difference ?? 0, handover.currency) })
              : handover.status === 'disputed'
                ? (handover.depot_note ?? t('money.receipt.disputedBody'))
                : who
                  ? t('money.receipt.doneBody', { name: who })
                  : undefined;
    return (
        <YStack style={screen} testID={testID}>
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 16 }}>
                <IssueMessage tone={tone} icon={tone === 'success' ? 'tick' : tone === 'calm' ? 'progress' : 'warning'} title={title} body={body} testID="cash-receipt-message" />
                <Card flush>
                    <FigureRow first label={t('money.receipt.when')} value={handover.confirmed_at ? formatDateTime(handover.confirmed_at) : formatDateTime(handover.handed_at)} />
                    {who ? <FigureRow label={t('money.receipt.takenBy')} value={who} /> : null}
                    <FigureRow label={t('money.receipt.how')} value={t(`money.receipt.method.${handover.method}`)} />
                    <FigureRow label={t('money.states.appSays')} value={money(handover.amount_expected, handover.currency)} />
                    {handover.amount_counted != null ? <FigureRow label={t('money.states.counted')} value={money(handover.amount_counted, handover.currency)} tone={handover.difference ? 'warning' : undefined} /> : null}
                    {handover.difference ? <FigureRow label={t('money.states.difference')} value={signedMoney(handover.difference, handover.currency)} tone="warning" /> : null}
                </Card>
                {handover.note ? (
                    <Card>
                        <Body fontSize={14} lineHeight={20} tone="secondary">
                            {handover.note}
                        </Body>
                    </Card>
                ) : null}
                <Card flush accessibilityRole="list">
                    {handover.orders.map((order, i) => (
                        <OrderMoneyRow key={order.id} first={i === 0} place={order.place ?? t('money.order')} number={order.tracking_number ?? order.id} amount={money(order.amount, order.currency)} />
                    ))}
                </Card>
                {handover.handed_at ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary" textAlign="center">
                        {t('money.receipt.handedAt', { time: formatClock(handover.handed_at) })}
                    </Body>
                ) : null}
                <Rule />
                {onOpenHandIns ? <LinkButton onPress={onOpenHandIns}>{t('money.handIn.seeReceipts')}</LinkButton> : null}
            </ScrollView>
            {onDone ? (
                <BottomBar>
                    <BigButton onPress={onDone} testID="cash-receipt-done">
                        {t('common.done')}
                    </BigButton>
                </BottomBar>
            ) : null}
        </YStack>
    );
}

export default CashHandInScreen;
