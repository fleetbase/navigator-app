/**
 * Work order step — design round 3, s202 (idea A), and the confirm screen
 * after the failed-check question (s203, idea B).
 *
 * A step of the waypoint, filled in from the check before it: the asset, what
 * needs doing (the failed items and what the driver wrote about them), how
 * urgent, the date it is needed by and the check's photos. The driver reads
 * it, changes what is wrong and raises it. "Nothing needs fixing" skips it
 * with a reason, which goes to dispatch with the order.
 *
 * The same screen is the short confirm after the question sheet: `carry_on`
 * and `stop` raise the work order (the second then hands the waypoint to Can't
 * deliver, reason "unsafe"); `fixed` asks what the driver did and an after
 * photo instead, and raises nothing.
 *
 * Sent, it opens the work order (s204). With no signal it is saved on the
 * phone and sent with the next signal; under the "raised" rule the step counts
 * as done meanwhile, and the work order's code arrives later.
 *
 * Where it differs from the mockup, and why:
 *
 *   - **The asset is the vehicle** (or the trailer) the step names: the
 *     driver app files checks against vehicles, so "Display chiller ·
 *     ASSET-KFS-0042" reads as the vehicle's name and plate.
 *   - **The title is the failed items' names**; with no failed check before
 *     the step, the driver's first line of "What needs doing?" is the title.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Image, type ScrollView as RNScrollView } from 'react-native';
import { Spinner, XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body } from '../../ui/Text';
import { SheetModal } from '../../ui/SheetModal';
import { useTranslation } from '../../i18n/useTranslation';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { useInspectionSubmission } from '../../data/useInspections';
import { inspectionFor } from '../../data/inspectionLedger';
import {
    WORK_ORDER_URGENCIES,
    dueDateFor,
    failedCheckFor,
    urgencyOfPriority,
    useAnswerWorkOrderStep,
    useWorkOrderLedgerRevision,
    type SkipReason,
    type StepAnswerResult,
    type WorkOrderPriority,
} from '../../data/workOrderSteps';
import { photoUri } from '../camera/library';
import type { PhotoCameraOptions } from '../camera/PhotoCamera';
import { FootBar, FootButton, InlineInput, KeyboardFrame, RevealInput, keyboardScrollProps, useKeyboardReveal } from '../inspection/parts';
import { DateInput, formatPicked } from '../inspection/DateInput';
import { IssueHeader, IssueIcon, IssueMessage, PriorityMark, priorityTone } from '../me/issueParts';
import { FactLine, NowCard, StepLine, dueText, useStepContext, waypointTitle } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

const MAX_PHOTOS = 5;
const SKIP_REASONS: SkipReason[] = ['already_reported', 'fixed_on_site', 'nothing_wrong'];

export type WorkOrderStepMode = 'step' | 'carry_on' | 'stop' | 'fixed';

export interface WorkOrderStepScreenProps {
    orderId: string;
    activityCode: string;
    /** `step`: the step of its own (A). The others: the answer chosen on the failed-check sheet (B). */
    mode?: WorkOrderStepMode;
    /** The driver's vehicle, which a work order on "the vehicle" is raised against. */
    vehicleId?: string;
    vehicleName?: string;
    vehiclePlate?: string;
    onBack?: () => void;
    onOpenCamera?: (options: PhotoCameraOptions, onDone: (photos: string[]) => void) => void;
    /** Raised (or saved on the phone): open the work order. */
    onRaised?: (result: StepAnswerResult) => void;
    /** Raised, and the waypoint stops here: hand over to Can't deliver. */
    onStopped?: (result: StepAnswerResult) => void;
    /** Skipped with a reason, or fixed on site: back to the order, which takes the step. */
    onAnswered?: (result: StepAnswerResult) => void;
    now?: () => Date;
}

export function WorkOrderStepScreen({ orderId, activityCode, mode = 'step', vehicleId, vehicleName, vehiclePlate, onBack, onOpenCamera, onRaised, onStopped, onAnswered, now = () => new Date() }: WorkOrderStepScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const scroll = useRef<RNScrollView>(null);
    const { reveal, onScroll } = useKeyboardReveal(scroll);
    useWorkOrderLedgerRevision();
    const ctx = useStepContext(orderId, activityCode);
    const settings = ctx.settings;
    const { answer, isSaving } = useAnswerWorkOrderStep(orderId);

    // What the check before the step found: its items fill the work order in.
    const check = failedCheckFor(orderId);
    // A check that was queued has its id once the queue has sent it; the order screen records it against the step.
    const checkId = check?.submissionId ?? inspectionFor(orderId, check?.activityCode)?.submissionId;
    const { submission } = useInspectionSubmission(checkId);
    const checkPhotos = useMemo(
        () =>
            (submission?.files ?? [])
                .filter((file) => !!file.url && (file.content_type ?? '').startsWith('image/') && file.type !== 'inspection_signature' && file.type !== 'signature')
                .map((file) => file.url as string)
                .slice(0, 4),
        [submission?.files]
    );
    const checkPhotoCount = check?.items.reduce((n, item) => n + item.photos, 0) ?? 0;

    const fixing = mode === 'fixed';
    const seededTitle = check?.items.length ? check.items.map((item) => item.label).join(', ') : '';
    const seededText = check?.items.map((item) => item.comments?.trim()).filter(Boolean).join(' ') ?? '';
    const startPriority = urgencyOfPriority(settings?.priority);
    const [priority, setPriority] = useState<WorkOrderPriority>(startPriority);
    const [due, setDue] = useState<string>(() => formatPicked(dueDateFor(startPriority, now()), false));
    const [dueTouched, setDueTouched] = useState(false);
    const [changingDue, setChangingDue] = useState(false);
    const [text, setText] = useState(fixing ? '' : seededText);
    const [photos, setPhotos] = useState<string[]>([]);
    const [skipOpen, setSkipOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const pickPriority = (level: WorkOrderPriority) => {
        setPriority(level);
        // The date follows the urgency until the driver picks one.
        if (!dueTouched) setDue(formatPicked(dueDateFor(level, now()), false));
    };

    const title = seededTitle || text.trim().split('\n')[0]?.slice(0, 80) || '';
    const assetName = settings?.target === 'trailer' ? undefined : (check?.vehicleName ?? vehicleName);
    const assetPlate = settings?.target === 'trailer' ? undefined : (check?.vehiclePlate ?? vehiclePlate);
    const canSend = fixing ? text.trim().length >= 3 : title.trim().length >= 3;

    const addPhotos = useCallback(() => {
        onOpenCamera?.(
            {
                eyebrow: fixing ? t('workOrderStep.cameraFixed') : t('workOrderStep.cameraEyebrow'),
                code: ctx.trackingNumber,
                title: title || undefined,
                place: ctx.place,
                instruction: fixing ? t('workOrderStep.cameraFixedInstruction') : t('workOrderStep.cameraInstruction'),
                minimum: 0,
                maximum: MAX_PHOTOS,
                initialPhotos: photos,
                limitOf: 'problem',
                closeLabel: t('workOrderStep.cameraClose'),
            },
            (taken) => setPhotos(taken.slice(0, MAX_PHOTOS))
        );
    }, [onOpenCamera, fixing, t, ctx.trackingNumber, ctx.place, title, photos]);

    // One answer at a time: the ref stops a second tap before the busy render; `skipping` puts the spinner on the reason pressed.
    const answering = useRef(false);
    const [skipping, setSkipping] = useState<SkipReason | null>(null);
    const send = useCallback(async () => {
        if (!settings || !canSend || answering.current) return;
        answering.current = true;
        setError(null);
        const outcome = fixing ? 'fixed_on_site' : mode === 'stop' ? 'stopped' : 'raised';
        const result = await answer({
            activity: activityCode,
            outcome,
            rule: settings.rule,
            reason: fixing ? 'fixed_on_site' : undefined,
            note: fixing ? text : undefined,
            subject: fixing ? undefined : title,
            instructions: fixing ? undefined : text,
            priority: fixing ? undefined : priority,
            dueAt: fixing ? undefined : due,
            target: !fixing && settings.target === 'vehicle' && !check?.vehicleId ? vehicleId : undefined,
            targetType: fixing ? undefined : settings.target,
            inspection: checkId,
            photos,
        }).finally(() => (answering.current = false));
        if (result.kind === 'failed') {
            setError(result.message);
            return;
        }
        if (fixing) onAnswered?.(result);
        else if (mode === 'stop') onStopped?.(result);
        else onRaised?.(result);
    }, [settings, canSend, fixing, mode, answer, activityCode, text, title, priority, due, vehicleId, check?.vehicleId, checkId, photos, onAnswered, onStopped, onRaised]);

    const skip = useCallback(
        async (reason: SkipReason) => {
            if (!settings || answering.current) return;
            answering.current = true;
            setSkipping(reason);
            setError(null);
            const result = await answer({ activity: activityCode, outcome: reason === 'fixed_on_site' ? 'fixed_on_site' : 'skipped', rule: settings.rule, reason, note: reason === 'fixed_on_site' ? t('workOrderStep.skip.fixedNote') : undefined, inspection: checkId }).finally(() => {
                answering.current = false;
                setSkipping(null);
            });
            setSkipOpen(false);
            if (result.kind === 'failed') setError(result.message);
            else onAnswered?.(result);
        },
        [settings, answer, activityCode, checkId, onAnswered, t]
    );

    const failedCount = check?.items.length ?? 0;
    const header = (
        <IssueHeader
            title={waypointTitle(t, ctx)}
            sub={ctx.trackingNumber}
            backLabel={t('workOrderStep.backToOrder')}
            onBack={onBack}
            aside={
                ctx.waypointNumber && ctx.waypointCount > 1 ? (
                    <Body fontSize={13} lineHeight={17} tone="secondary" tabular flexShrink={0}>
                        {t('workOrderStep.waypointOf', { number: ctx.waypointNumber, total: ctx.waypointCount })}
                    </Body>
                ) : undefined
            }
            topInset={topInset}
            testID="work-order-step-header"
        />
    );

    const eyebrow = fixing ? t('workOrderStep.nowFixed') : t('workOrderStep.now');
    const cardTitle = fixing ? (seededTitle || ctx.label(ctx.step)) : title || t('workOrderStep.untitled');
    const cardBody = fixing ? t('workOrderStep.fixedBody') : check?.items.length ? t('workOrderStep.filledIn') : t('workOrderStep.notFilledIn');
    const primaryLabel = fixing ? t('workOrderStep.sendFixed') : mode === 'stop' ? t('workOrderStep.raiseAndStop') : mode === 'carry_on' ? t('workOrderStep.raiseAndCarryOn') : t('workOrderStep.raise');

    return (
        <YStack flex={1} backgroundColor="$background" testID="work-order-step">
            {header}
            <YStack height={1} backgroundColor="$border" />
            <KeyboardFrame>
                <RevealInput value={reveal}>
                    <ScrollView ref={scroll} style={screen} onScroll={onScroll} {...keyboardScrollProps} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 10 }}>
                        {ctx.previous ? (
                            <StepLine
                                state="done"
                                number={ctx.previousNumber}
                                title={ctx.label(ctx.previous)}
                                aside={failedCount ? t('workOrderStep.failedCount', { count: failedCount }) : undefined}
                                asideTone="danger"
                                testID="work-order-step-previous"
                            />
                        ) : null}

                        <NowCard number={ctx.stepNumber || 1} eyebrow={eyebrow} title={cardTitle} body={cardBody} testID="work-order-step-now">
                            {!fixing ? (
                                <YStack borderRadius={14} backgroundColor="$background" borderWidth={1} borderColor="$border" testID="work-order-step-facts">
                                    {assetName || assetPlate ? (
                                        <FactLine icon="asset" first testID="work-order-step-asset">
                                            <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                                {assetName}
                                                {assetName && assetPlate ? ' · ' : ''}
                                                {assetPlate ? (
                                                    <Body fontFamily="$mono" fontSize={14} fontWeight="500">
                                                        {assetPlate}
                                                    </Body>
                                                ) : null}
                                            </Body>
                                        </FactLine>
                                    ) : null}
                                    <FactLine
                                        icon="clock"
                                        first={!(assetName || assetPlate)}
                                        aside={
                                            <Body fontSize={13} lineHeight={17} fontWeight="800" color="$infoText" onPress={() => setChangingDue((open) => !open)} accessibilityRole="button" hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} testID="work-order-step-due-change">
                                                {changingDue ? t('common.done') : t('workOrderStep.change')}
                                            </Body>
                                        }
                                        testID="work-order-step-due"
                                    >
                                        <Body fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                            {t('workOrderStep.neededBy', { date: dueText(due) })}
                                        </Body>
                                    </FactLine>
                                    {changingDue ? (
                                        <YStack paddingHorizontal={12} paddingBottom={12}>
                                            <DateInput
                                                value={due}
                                                withTime={false}
                                                label={t('workOrderStep.neededByLabel')}
                                                t={t}
                                                onCommit={(value) => {
                                                    if (!value) return;
                                                    setDue(value);
                                                    setDueTouched(true);
                                                }}
                                                testID="work-order-step-due-input"
                                            />
                                        </YStack>
                                    ) : null}
                                </YStack>
                            ) : null}

                            <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                                {fixing ? t('workOrderStep.whatDidYouDo') : t('workOrderStep.whatNeedsDoing')}
                            </Body>
                            <InlineInput
                                value={text}
                                onChangeText={setText}
                                multiline
                                rows={2}
                                placeholder={fixing ? t('workOrderStep.whatDidYouDoPlaceholder') : t('workOrderStep.whatNeedsDoingPlaceholder')}
                                accessibilityLabel={fixing ? t('workOrderStep.whatDidYouDo') : t('workOrderStep.whatNeedsDoing')}
                                testID="work-order-step-text"
                            />

                            {!fixing ? (
                                <XStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={t('workOrderStep.priority')} testID="work-order-step-priority">
                                    {WORK_ORDER_URGENCIES.map(({ key, priority: level }) => {
                                        const on = priority === level;
                                        const look = priorityTone(level);
                                        return (
                                            <XStack
                                                key={key}
                                                flex={1}
                                                flexBasis={0}
                                                height={44}
                                                alignItems="center"
                                                justifyContent="center"
                                                gap={8}
                                                borderRadius={14}
                                                borderWidth={on ? 2 : 1}
                                                borderColor={on ? look.text : '$border'}
                                                backgroundColor={on ? look.fill : '$transparent'}
                                                onPress={() => pickPriority(level)}
                                                pressStyle={{ opacity: 0.7 }}
                                                accessibilityRole="radio"
                                                accessibilityState={{ selected: on }}
                                                testID={`work-order-step-priority-${key}`}
                                            >
                                                <PriorityMark priority={level} size={10} />
                                                <Body fontSize={14} lineHeight={18} fontWeight="800" color={on ? look.text : '$textSecondary'} numberOfLines={1}>
                                                    {t(`workOrderStep.urgency.${key}`)}
                                                </Body>
                                            </XStack>
                                        );
                                    })}
                                </XStack>
                            ) : null}

                            <XStack alignItems="center" gap={8} accessibilityRole="list" accessibilityLabel={t('workOrderStep.photosLabel', { count: checkPhotos.length + photos.length })} testID="work-order-step-photos">
                                {!fixing
                                    ? checkPhotos.map((url, i) => (
                                          <YStack key={`check-${i}`} width={52} height={52} borderRadius={12} overflow="hidden" borderWidth={1.5} borderColor="$textMuted" accessibilityRole="image" accessibilityLabel={t('workOrderStep.checkPhoto', { index: i + 1 })} testID={`work-order-step-check-photo-${i + 1}`}>
                                              <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                                          </YStack>
                                      ))
                                    : null}
                                {photos.map((photo, i) => (
                                    <YStack key={`own-${i}-${photo.length}`} width={52} height={52} borderRadius={12} overflow="hidden" borderWidth={1.5} borderColor="$textMuted" onPress={addPhotos} accessibilityRole="button" accessibilityLabel={t('photoCamera.photoLabel', { index: i + 1 })} testID={`work-order-step-photo-${i + 1}`}>
                                        <Image source={{ uri: photoUri(photo) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                                    </YStack>
                                ))}
                                {photos.length < MAX_PHOTOS && onOpenCamera && (fixing || (!checkPhotos.length && !photos.length)) ? (
                                    <YStack width={52} height={52} borderRadius={12} borderWidth={1.5} borderStyle="dashed" borderColor="$textMuted" alignItems="center" justifyContent="center" onPress={addPhotos} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={fixing ? t('workOrderStep.addAfterPhoto') : t('workOrderStep.addPhoto')} testID="work-order-step-add-photo">
                                        <IssueIcon name="camera" size={22} strokeWidth={2.2} color="infoText" />
                                    </YStack>
                                ) : null}
                                <Body flexShrink={1} fontSize={13} lineHeight={17} tone="secondary" onPress={onOpenCamera && photos.length < MAX_PHOTOS ? addPhotos : undefined} testID="work-order-step-photos-note">
                                    {fixing
                                        ? photos.length
                                            ? t('workOrderStep.afterPhotos', { count: photos.length })
                                            : t('workOrderStep.addAfterPhoto')
                                        : checkPhotos.length || checkPhotoCount
                                          ? `${checkPhotos.length ? '' : t('workOrderStep.checkPhotoCount', { count: checkPhotoCount }) + ' · '}${t('workOrderStep.fromCheck')}${onOpenCamera ? ' · ' + t('workOrderStep.addMore') : ''}`
                                          : photos.length
                                            ? t('workOrderStep.addMore')
                                            : t('workOrderStep.addPhoto')}
                                </Body>
                            </XStack>
                        </NowCard>

                        {ctx.next ? <StepLine state="todo" number={ctx.nextNumber} title={ctx.label(ctx.next)} testID="work-order-step-next" /> : null}

                        {error ? <IssueMessage tone="danger" icon="warning" title={t('workOrderStep.notSent')} body={error} alert testID="work-order-step-error" /> : null}
                    </ScrollView>
                </RevealInput>
                <FootBar>
                    <FootButton label={primaryLabel} kind={canSend && settings ? 'primary' : 'off'} loading={isSaving && !skipping} onPress={() => void send()} testID="work-order-step-raise" />
                    {mode === 'step' ? (
                        <XStack height={40} alignItems="center" justifyContent="center" onPress={() => setSkipOpen(true)} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" testID="work-order-step-skip">
                            <Body fontSize={15} lineHeight={20} fontWeight="700" tone="secondary">
                                {t('workOrderStep.skip.button')}
                            </Body>
                        </XStack>
                    ) : null}
                </FootBar>
            </KeyboardFrame>

            <SheetModal visible={skipOpen} onClose={() => setSkipOpen(false)} dismissLabel={t('common.cancel')} testID="work-order-skip-sheet">
                <YStack backgroundColor="$background" borderTopLeftRadius={26} borderTopRightRadius={26} borderTopWidth={1} borderColor="$border" paddingHorizontal={16} paddingBottom={28} gap={10}>
                    <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} marginBottom={2} />
                    <Body fontSize={22} lineHeight={27} fontWeight="800" accessibilityRole="header">
                        {t('workOrderStep.skip.title')}
                    </Body>
                    <Body fontSize={14} lineHeight={19} tone="secondary">
                        {t('workOrderStep.skip.body')}
                    </Body>
                    {SKIP_REASONS.map((reason) => (
                        <XStack key={reason} minHeight={52} alignItems="center" paddingHorizontal={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" onPress={skipping ? undefined : () => void skip(reason)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityState={{ busy: skipping === reason, disabled: !!skipping }} testID={`work-order-skip-${reason}`}>
                            <Body flex={1} fontSize={16} lineHeight={21} fontWeight="800">
                                {t(`workOrderStep.skip.reason.${reason}`)}
                            </Body>
                            {skipping === reason ? <Spinner size="small" color={'$textSecondary' as never} /> : null}
                        </XStack>
                    ))}
                </YStack>
            </SheetModal>
        </YStack>
    );
}

export default WorkOrderStepScreen;
