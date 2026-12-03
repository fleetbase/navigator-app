/**
 * The work order on the order — design round 3, s204 (idea C).
 *
 * After it is raised (from the step, or from the failed-check sheet), the
 * work order is something the driver can follow: its code in full, who has
 * it, and a four-step track — Raised, Assigned, In progress, Fixed — that
 * moves as dispatch and the technician move it (a `work_order.updated` push or
 * socket event asks the server again).
 *
 * The order decides what the step needs. Under "raised" the waypoint goes on
 * (green: "This waypoint can finish now"). Under "fixed" it waits: the card is
 * amber, "Waiting for the fix", with Leave and come back (the waypoint moves to
 * the end of the route) or Can't deliver. Once the fix lands the card turns
 * green and the step can be taken.
 *
 * Saved on the phone without signal, the screen says so and the code arrives
 * with the signal.
 *
 * Where it differs from the mockup, and why:
 *
 *   - **Message opens the order's chat with dispatch.** Work orders have no
 *     thread a driver can write in; dispatch reads the order's.
 *   - **"Updates arrive here"**, not "under Issues": a work order is not an
 *     issue, and the driver is told of each move by a notification.
 */
import { useMemo } from 'react';
import { Spinner, XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { answerLetsStepGo, failedCheckFor, stepAnswerFor, useOrderWorkOrders, useWorkOrderLedgerRevision, type WorkOrderTrackStep } from '../../data/workOrderSteps';
import { FootBar } from '../inspection/parts';
import { IssueButton, IssueHeader, IssueIcon, IssueMessage } from '../me/issueParts';
import { StepLine, Track, dueText, stageOf, useStepContext, whenOf } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

export interface WorkOrderScreenProps {
    orderId: string;
    activityCode: string;
    reloadToken?: number;
    onBack?: () => void;
    /** The order's chat with dispatch. */
    onMessage?: () => void;
    messageBusy?: boolean;
    /** The step can be taken: back to the order, which takes it. */
    onNext?: () => void;
    /** Under "fixed", while it waits: the waypoint goes to the end of the route. */
    onLeaveAndComeBack?: () => void;
    /** Under "fixed", while it waits: Can't deliver. */
    onCantDeliver?: () => void;
}

export function WorkOrderScreen({ orderId, activityCode, reloadToken = 0, onBack, onMessage, messageBusy, onNext, onLeaveAndComeBack, onCantDeliver }: WorkOrderScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    useWorkOrderLedgerRevision();
    const ctx = useStepContext(orderId, activityCode);
    const { steps, loaded } = useOrderWorkOrders(orderId, reloadToken);
    const local = stepAnswerFor(orderId, activityCode);
    const step = steps.find((s) => s.activity === activityCode) ?? local?.step;
    const workOrder = step?.work_order ?? undefined;
    const queued = !step && !!local?.queued;
    const rule = step?.rule ?? local?.rule ?? ctx.settings?.rule ?? 'raised';
    const canFinish = step ? step.satisfied : answerLetsStepGo(local);
    const check = failedCheckFor(orderId);

    // Without the server's track (saved on the phone), the track is raised and nothing more.
    const track = useMemo<WorkOrderTrackStep[]>(
        () =>
            workOrder?.track ?? [
                { key: 'raised', done: true, at: local ? new Date(local.at).toISOString() : null },
                { key: 'assigned', done: false, name: ctx.settings?.assigneeName ?? null },
                { key: 'in_progress', done: false },
                { key: 'fixed', done: false, due_at: local?.dueAt ?? null },
            ],
        [workOrder?.track, local, ctx.settings?.assigneeName]
    );
    const stage = stageOf(track);
    const subject = workOrder?.subject ?? local?.subject ?? '';
    const target = workOrder?.target;
    const raisedNote = check?.formName ? t('workOrder.fromCheck', { check: check.formName }) : ctx.previous ? t('workOrder.fromCheck', { check: ctx.label(ctx.previous) }) : undefined;

    if (!loaded && !local) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="work-order-loading">
                <IssueHeader title={t('workOrder.title')} backLabel={t('workOrderStep.backToWaypoint')} onBack={onBack} topInset={topInset} />
                <YStack padding={16} gap={12}>
                    <Skeleton height={48} />
                    <Skeleton height={180} />
                    <Skeleton height={72} />
                </YStack>
            </YStack>
        );
    }

    const pill =
        stage === 'fixed'
            ? { fill: '$successFill', border: '$successBorder', ink: '$successText' }
            : stage === 'canceled'
              ? { fill: '$surfaceRaised', border: '$border', ink: '$textSecondary' }
              : { fill: '$infoFill', border: '$infoBorder', ink: '$infoText' };

    return (
        <YStack flex={1} backgroundColor="$background" testID="work-order">
            <IssueHeader
                topInset={topInset}
                title={t('workOrder.title')}
                sub={workOrder?.code ?? (queued ? t('workOrder.codeComing') : undefined)}
                backLabel={t('workOrderStep.backToWaypoint')}
                onBack={onBack}
                aside={
                    <XStack height={30} paddingHorizontal={10} alignItems="center" borderRadius={15} backgroundColor={pill.fill as never} borderWidth={1} borderColor={pill.border as never} flexShrink={0} testID="work-order-stage">
                        <Body fontSize={12} lineHeight={16} fontWeight="800" color={pill.ink as never} numberOfLines={1}>
                            {queued ? t('workOrder.savedOnPhone') : t(`workOrder.stage.${stage}`)}
                        </Body>
                    </XStack>
                }
            />
            <YStack height={1} backgroundColor="$border" />
            <ScrollView style={screen} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 12 }}>
                <YStack gap={3}>
                    <Body fontSize={20} lineHeight={24} fontWeight="800" accessibilityRole="header" testID="work-order-subject">
                        {subject}
                    </Body>
                    {target?.name || target?.plate_number ? (
                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                            {target?.name ?? ''}
                            {target?.name && target?.plate_number ? ' · ' : ''}
                            {target?.plate_number ? (
                                <Body fontFamily="$mono" fontSize={13} tone="secondary">
                                    {target.plate_number}
                                </Body>
                            ) : null}
                        </Body>
                    ) : null}
                </YStack>

                {queued ? <IssueMessage tone="calm" icon="phone" title={t('workOrder.queuedTitle')} body={t('workOrder.queuedBody')} testID="work-order-queued" /> : null}

                <Track steps={track} t={t} raisedNote={raisedNote} testID="work-order-track" />

                {stage === 'canceled' ? (
                    <IssueMessage tone="warning" icon="warning" title={t('workOrder.canceledTitle')} body={t('workOrder.canceledBody')} testID="work-order-canceled" />
                ) : canFinish ? (
                    <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor="$successFill" borderWidth={1} borderColor="$successBorder" accessible testID="work-order-can-finish">
                        <YStack marginTop={1}>
                            <IssueIcon name="tick" size={20} strokeWidth={2.6} color="successText" />
                        </YStack>
                        <YStack flex={1} minWidth={0} gap={2}>
                            <Body fontSize={15} lineHeight={20} fontWeight="800" tone="success">
                                {t('workOrder.canFinishTitle')}
                            </Body>
                            <Body fontSize={13} lineHeight={18} color="$textSecondary">
                                {rule === 'fixed' ? t('workOrder.canFinishFixed') : t('workOrder.canFinishRaised')}
                            </Body>
                        </YStack>
                    </XStack>
                ) : (
                    <YStack gap={10} padding={14} borderRadius={16} backgroundColor="$warningFill" borderWidth={1.5} borderColor="$warningBorder" testID="work-order-waiting">
                        <XStack alignItems="flex-start" gap={12}>
                            <YStack marginTop={1}>
                                <IssueIcon name="progress" size={20} strokeWidth={2.4} color="warningText" />
                            </YStack>
                            <YStack flex={1} minWidth={0} gap={2}>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" tone="warning">
                                    {t('workOrder.waitingTitle')}
                                </Body>
                                <Body fontSize={13} lineHeight={18} color="$textSecondary">
                                    {workOrder?.due_at ? t('workOrder.waitingBodyDue', { date: dueText(workOrder.due_at) }) : t('workOrder.waitingBody')}
                                </Body>
                            </YStack>
                        </XStack>
                        <XStack gap={8}>
                            {onLeaveAndComeBack ? <IssueButton kind="secondary" label={t('workOrder.leaveAndComeBack')} onPress={onLeaveAndComeBack} testID="work-order-leave" /> : null}
                            {onCantDeliver ? <IssueButton kind="secondary" label={t('workOrder.cantDeliver')} onPress={onCantDeliver} testID="work-order-cant-deliver" /> : null}
                        </XStack>
                    </YStack>
                )}

                <StepLine state="done" number={ctx.stepNumber} title={ctx.label(ctx.step) || t('workOrderStep.title')} aside={workOrder?.code ?? (queued ? t('workOrder.codeComingShort') : undefined)} mono testID="work-order-step-done" />
                {ctx.next ? <StepLine state="todo" number={ctx.nextNumber} title={ctx.label(ctx.next)} highlight={canFinish} testID="work-order-step-next" /> : null}
                {workOrder?.created_at && !queued ? (
                    <Body fontSize={12} lineHeight={16} tone="muted" center>
                        {t('workOrder.raisedAt', { when: whenOf(workOrder.created_at, t) })}
                    </Body>
                ) : null}
            </ScrollView>
            <FootBar row>
                {onMessage ? (
                    <XStack height={56} paddingHorizontal={18} alignItems="center" justifyContent="center" borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" opacity={messageBusy ? 0.6 : 1} onPress={messageBusy ? undefined : onMessage} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('workOrder.message')} accessibilityState={{ busy: !!messageBusy, disabled: !!messageBusy }} testID="work-order-message">
                        {messageBusy ? (
                            <Spinner size="small" color={'$textPrimary' as never} />
                        ) : (
                            <Body fontSize={16} lineHeight={21} fontWeight="700" numberOfLines={1}>
                                {t('workOrder.message')}
                            </Body>
                        )}
                    </XStack>
                ) : null}
                <XStack flex={1} height={56} alignItems="center" justifyContent="center" borderRadius={16} backgroundColor={canFinish ? '$primary' : '$surfaceRaised'} onPress={onNext} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" testID="work-order-next">
                    <Body fontSize={18} lineHeight={23} fontWeight="800" color={canFinish ? '$onPrimary' : '$textSecondary'} numberOfLines={1}>
                        {canFinish && ctx.next ? t('workOrder.next', { step: ctx.label(ctx.next).toLowerCase() }) : t('workOrder.backToOrder')}
                    </Body>
                </XStack>
            </FootBar>
        </YStack>
    );
}

export default WorkOrderScreen;
