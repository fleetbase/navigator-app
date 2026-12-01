/**
 * Waiting for dispatch — design FailD (s173), with the states board's G
 * (dispatch overrides).
 *
 * For organisations that have dispatch decide failed deliveries. The driver
 * gave the reason and proof; this is the attempt as a thread with dispatch,
 * tied to the order. Dispatch answers with an instruction that comes as one
 * big button; the driver can still reply in words (the order's chat). A
 * countdown shows the organisation's fallback: when it runs out the waypoint
 * goes to the end of the route by itself. "Drive on, waiting" leaves the
 * screen, and the answer arrives as a push. "Decide myself" opens the outcome
 * list, and dispatch sees what was chosen.
 *
 * Dispatch's answer for coming back later, the depot or another day is applied
 * by the server at once (the driver may already have driven on); the screen
 * then says what dispatch decided, with an OK.
 */
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { displayIdOf, type OrderRecord } from '../../data';
import { DELIVERED_OUTCOMES, type DeliveryAttempt, type FailOutcome } from '../../data/deliveryAttempts';
import { formatClock } from '../../format';
import { FailIcon, FootAction, RoundButton, StateMessage } from './parts';

export interface FailWaitingProps {
    order: OrderRecord;
    attempt: DeliveryAttempt;
    waypointNumber?: number;
    decideMinutes: number;
    onBack: () => void;
    onDriveOn: () => void;
    onDecideMyself: () => void;
    /** Dispatch said to leave it with a neighbour or in a safe place: the proof step for it. */
    onFollowInstruction: (outcome: FailOutcome) => void;
    /** "Can't do that, reply": the order's chat with dispatch. */
    onReply?: () => void;
    now?: () => Date;
}

export function FailWaiting({ order, attempt, waypointNumber, decideMinutes, onBack, onDriveOn, onDecideMyself, onFollowInstruction, onReply, now = () => new Date() }: FailWaitingProps) {
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const [clock, setClock] = useState(() => now().getTime());
    const waiting = attempt.status === 'awaiting_dispatch';
    useEffect(() => {
        if (!waiting) return;
        const timer = setInterval(() => setClock(now().getTime()), 1000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waiting]);

    const instruction = attempt.instruction;
    const deadline = attempt.decide_by ? Date.parse(attempt.decide_by) : NaN;
    const left = Number.isFinite(deadline) ? Math.max(0, Math.round((deadline - clock) / 1000)) : undefined;
    const total = Math.max(1, decideMinutes * 60);
    const counting = waiting && !instruction && left != null;
    const timedOut = counting && left === 0;

    const calls = attempt.calls?.length ?? 0;
    const photos = attempt.photos?.length ?? 0;
    const evidence = [calls ? t('failedDelivery.thread.calls', { count: calls }) : undefined, photos ? t('failedDelivery.thread.photos', { count: photos }) : undefined].filter(Boolean).join(' · ');
    const reasonLabel = t(`failedDelivery.reason.${attempt.reason}`, { defaultValue: attempt.reason_label ?? attempt.reason });
    const dispatcher = instruction?.by_name?.split(/\s+/)[0];
    const instructionLabel = (outcome: FailOutcome) => t(`failedDelivery.thread.do.${outcome}`);

    // What dispatch (or the fallback) decided, once it is no longer waiting.
    let decided: { title: string; body?: string } | undefined;
    if (!waiting) {
        const outcome = attempt.outcome ?? undefined;
        const what = outcome ? t(`failedDelivery.thread.decided.${outcome}`) : '';
        decided =
            attempt.decided_by === 'fallback'
                ? { title: t('failedDelivery.thread.fallbackTitle'), body: t('failedDelivery.thread.fallbackBody', { number: waypointNumber ?? '' }) }
                : attempt.decided_by === 'dispatch'
                  ? { title: t('failedDelivery.thread.changedTitle', { what }), body: instruction?.message ? `${dispatcher ? `${dispatcher}: ` : ''}"${instruction.message}"` : undefined }
                  : { title: t('failedDelivery.thread.doneTitle', { what }) };
    }

    const mm = left != null ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    const share = left != null ? Math.min(1, left / total) : 0;

    return (
        <YStack flex={1} backgroundColor="$background" testID="fail-waiting">
            <XStack alignItems="center" gap={12} paddingTop={Math.max(insets.top, 16) + 8} paddingHorizontal={16} paddingBottom={12} borderBottomWidth={1} borderColor="$border">
                <RoundButton icon="back" label={t('failedDelivery.thread.back')} onPress={onBack} testID="fail-waiting-back" />
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                        {waiting ? t('failedDelivery.thread.title') : t('failedDelivery.thread.titleDecided')}
                    </Body>
                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                        {[displayIdOf(order), waypointNumber ? t('failedDelivery.thread.waypoint', { number: waypointNumber }) : undefined].filter(Boolean).join(' · ')}
                    </Body>
                </YStack>
            </XStack>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingVertical: 14, gap: 10 }}>
                <XStack alignItems="center" gap={10} paddingVertical={10} paddingHorizontal={12} borderRadius={14} backgroundColor="$dangerFill" borderWidth={1} borderColor="$dangerBorder" testID="fail-waiting-reason">
                    <FailIcon name="blocked" size={18} color={theme.dangerText?.val as string} strokeWidth={2.4} />
                    <Body flex={1} fontSize={14} lineHeight={19} fontWeight="700" numberOfLines={1}>
                        {reasonLabel}
                    </Body>
                    {evidence ? (
                        <Body fontSize={12} lineHeight={16} tone="secondary">
                            {evidence}
                        </Body>
                    ) : null}
                </XStack>

                <SystemLine>{t('failedDelivery.thread.sent', { time: formatClock(attempt.recorded_at ?? attempt.occurred_at) })}</SystemLine>
                {attempt.note ? (
                    <YStack alignSelf="flex-end" maxWidth="84%" paddingVertical={10} paddingHorizontal={12} borderTopLeftRadius={16} borderTopRightRadius={16} borderBottomLeftRadius={16} borderBottomRightRadius={4} backgroundColor="$primary">
                        <Body fontSize={14} lineHeight={19} color="$onPrimary">
                            {attempt.note}
                        </Body>
                    </YStack>
                ) : null}

                {instruction ? (
                    <YStack alignSelf="flex-start" maxWidth="88%" padding={12} gap={10} borderTopLeftRadius={16} borderTopRightRadius={16} borderBottomRightRadius={16} borderBottomLeftRadius={4} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fail-waiting-instruction">
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} tone="brand">
                            {[dispatcher, t('failedDelivery.thread.dispatch'), instruction.at ? formatClock(instruction.at) : undefined].filter(Boolean).join(' · ').toUpperCase()}
                        </Body>
                        <Body fontSize={14} lineHeight={19}>
                            {instruction.message || t(`failedDelivery.thread.do.${instruction.outcome}`)}
                        </Body>
                        {waiting && DELIVERED_OUTCOMES.includes(instruction.outcome) ? (
                            <YStack gap={6}>
                                <OptionButton primary label={instructionLabel(instruction.outcome)} onPress={() => onFollowInstruction(instruction.outcome)} testID="fail-waiting-follow" />
                                {onReply ? <OptionButton label={t('failedDelivery.thread.reply')} onPress={onReply} testID="fail-waiting-reply" /> : null}
                            </YStack>
                        ) : null}
                    </YStack>
                ) : null}

                {decided ? <StateMessage tone="brand" icon="chat" title={decided.title} body={decided.body} testID="fail-waiting-decided" /> : null}

                {counting ? (
                    <YStack marginTop="auto" gap={8} padding={12} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fail-waiting-countdown">
                        <XStack alignItems="center" justifyContent="space-between">
                            <Body fontSize={14} lineHeight={19} fontWeight="800">
                                {timedOut ? t('failedDelivery.thread.noAnswer') : t('failedDelivery.thread.ifNoAnswer')}
                            </Body>
                            {!timedOut ? (
                                <Body fontSize={20} lineHeight={25} fontWeight="800" tabular color="$warningText" accessibilityLabel={t('failedDelivery.thread.timeLeft', { time: mm })}>
                                    {mm}
                                </Body>
                            ) : null}
                        </XStack>
                        <YStack height={5} borderRadius={3} backgroundColor="$border" accessibilityElementsHidden>
                            <YStack height={5} width={`${Math.round(share * 100)}%`} borderRadius={3} backgroundColor="$warning" />
                        </YStack>
                        <Body fontSize={13} lineHeight={18} tone="secondary">
                            {t('failedDelivery.thread.fallback')}
                        </Body>
                    </YStack>
                ) : null}
            </ScrollView>

            <XStack gap={8} paddingHorizontal={16} paddingTop={12} paddingBottom={Math.max(insets.bottom, 12) + 4}>
                {waiting ? (
                    <>
                        <FootAction kind="secondary" height={56} label={t('failedDelivery.thread.decideMyself')} onPress={onDecideMyself} testID="fail-waiting-decide" />
                        <FootAction height={56} label={t('failedDelivery.thread.driveOn')} onPress={onDriveOn} testID="fail-waiting-drive-on" />
                    </>
                ) : (
                    <FootAction height={52} label={t('failedDelivery.done.ok')} onPress={onDriveOn} testID="fail-waiting-ok" />
                )}
            </XStack>
        </YStack>
    );
}

function SystemLine({ children }: { children: string }) {
    return (
        <YStack alignSelf="center" paddingVertical={4} paddingHorizontal={10} borderRadius={10} backgroundColor="$surface">
            <Body fontSize={12} lineHeight={16} fontWeight="700" tone="secondary" tabular>
                {children}
            </Body>
        </YStack>
    );
}

function OptionButton({ label, primary, onPress, testID }: { label: string; primary?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <XStack height={44} borderRadius={12} alignItems="center" justifyContent="center" paddingHorizontal={12} borderWidth={1} borderColor={primary ? '$primary' : '$textMuted'} backgroundColor={primary ? '$primary' : '$surfaceRaised'} onPress={onPress} pressStyle={{ opacity: 0.8 }} accessibilityRole="button" testID={testID}>
            <Body fontSize={14} lineHeight={19} fontWeight="800" color={primary ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

export default FailWaiting;
