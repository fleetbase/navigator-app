/**
 * Inspection — the checklist (design round 3, s38 "InspectList") and recording
 * a problem (s39 "InspectDefect").
 *
 * The check is walked a part at a time: the form's groups are its parts. The
 * header says which part ("PART 3 OF 5", its name), that every answer is kept
 * on the phone, and draws a bar of the parts, each as wide as its share of the
 * checks. Under it, one card per check: the question, a line of help, and OK
 * or Problem. The first check still to answer is outlined. At the foot, how
 * many are answered in this part and the way on, which says why it cannot be
 * pressed yet ("Answer each check to go on").
 *
 * The form is groups of typed fields, not only pass/fail ones, and each field
 * renders its own control in its card: a yes or no, a choice, a number with
 * its unit, a date, text, a photo, a signature. Every answer goes into the
 * persisted draft as it is given, so a cold start loses nothing; the screen
 * holds no answers of its own.
 *
 * Problem opens the camera first (the app's photo camera, the one proof uses:
 * screens/camera), then the problem view in place of the list, photos first and
 * big (round 3, InspectPhotoC): the photo with Retake and Remove over it, the
 * thumbnails with an Add tile, how bad it is (three levels over the four
 * severities: minor, needs repair, unsafe), and what the driver saw. Closing
 * the camera without a photo still opens the problem view. A level, a photo
 * where the check or the level asks for one, and a note where the check asks
 * for one are needed to save it; the button says which is missing. While the
 * note is typed the photos fold to a strip and the box sits on the keyboard
 * (InspectPhotoStates D). A saved problem folds on its card with its photos.
 * Nothing is sent from here: the review sends.
 *
 * The mic beside "What did you see?" is not drawn: the app has no speech to
 * text, and adding one is a native dependency.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, View, type ScrollView as RNScrollView } from 'react-native';
import { ScrollView } from '../ui/Scroll';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { useTranslation } from '../i18n/useTranslation';
import { useSync } from '../shell';
import {
    useInspectionForm,
    useInspectionDraft,
    inspectionDrafts,
    groupItems,
    draftProgress,
    fieldsOf,
    isPassFail,
    isAnswered,
    photoRequiredFor,
    commentRequiredFor,
    type InspectionFormRecord,
    type InspectionField,
    type InspectionFieldGroup,
    type ItemAnswer,
    type FieldValue,
    type Severity,
} from '../data';
import type { InspectionOrderContext } from '../data/inspectionLedger';
import { InspectionOrderBanner } from './inspection/OrderBanner';
import { useScreenStyle } from '../ui/useScreenStyle';
import { NO_INK, SignaturePad, isSignature, type Ink, type SignaturePadHandle } from './proof/SignaturePad';
import {
    FieldLabel,
    FootBar,
    FootButton,
    GUTTER,
    InlineInput,
    InspectIcon,
    KeyboardFrame,
    LEVELS,
    PartBar,
    RevealInput,
    SavedPill,
    ScreenTop,
    keyboardScrollProps,
    levelOf,
    partName,
    severityFor,
    useInk,
    useKeyboardReveal,
    useKeyboardShown,
    type Level,
} from './inspection/parts';
import { FoldedPhotos, MAX_DEFECT_PHOTOS, MAX_FIELD_PHOTOS, PhotoFieldControl, PhotoStrip, PhotosWaitingNotice, ProblemPhotos } from './inspection/photos';
import type { PhotoCameraOptions } from './camera/PhotoCamera';
import { DateInput } from './inspection/DateInput';
import { useTopInset } from '../navigation/useTopInset';

export interface InspectionChecklistScreenProps {
    formId: string;
    vehicleId?: string;
    vehicleName?: string;
    seedForm?: InspectionFormRecord | null;
    /** The order and step the inspection is for, when a step of an order needs it. */
    orderContext?: InspectionOrderContext | null;
    /** Opens the problem view of this field (the review's "edit this problem"). */
    editField?: string;
    /** Changes each time `editField` is asked for again. */
    editNonce?: number;
    /** Leave: the draft persists. */
    onPause?: () => void;
    /**
     * Whether the system's swipe back may run. It is off while a part with a
     * signature pad is on screen: a stroke across the pad would otherwise be
     * taken for the swipe and slide the screen away.
     */
    onBackGestureChange?: (enabled: boolean) => void;
    onReview?: (formId: string, vehicleId?: string) => void;
    /**
     * Opens the photo camera over the screen (its own route), and hands its
     * photos back. `onCancel` runs when it is closed without using any.
     */
    onOpenCamera?: (options: PhotoCameraOptions, onDone: (photos: string[]) => void, onCancel?: () => void) => void;
}

type T = (k: string, o?: Record<string, unknown>) => string;

/** Typed answers are kept this long after the last key, as well as when the field is left. */
const TYPING_COMMIT_MS = 600;

const hintOf = (field: InspectionField) => field.description || field.help_text || (field.meta?.instructions ? String(field.meta.instructions) : undefined);

/* -- Two big choices side by side: OK / Problem, Yes / No. ----------------------- */

function ChoiceButton({ label, icon, on, tone, onPress, testID }: { label: string; icon?: 'check' | 'alert'; on: boolean; tone: 'success' | 'danger' | 'brand'; onPress: () => void; testID?: string }) {
    const ink = useInk();
    const fill = on ? (tone === 'success' ? '$successFill' : tone === 'danger' ? '$dangerFill' : '$primaryFill') : '$surfaceRaised';
    const border = on ? (tone === 'success' ? '$success' : tone === 'danger' ? '$danger' : '$primary') : '$border';
    const text = on ? (tone === 'success' ? 'successText' : tone === 'danger' ? 'dangerText' : 'primary') : 'textPrimary';
    return (
        <XStack
            flex={1}
            flexBasis={0}
            alignItems="center"
            justifyContent="center"
            gap={8}
            height={52}
            borderRadius={14}
            borderWidth={on ? 1.5 : 1}
            borderColor={border as never}
            backgroundColor={fill as never}
            onPress={onPress}
            pressStyle={{ opacity: 0.75 }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={label}
            testID={testID}
        >
            {icon ? <InspectIcon name={icon} size={18} strokeWidth={3} color={ink(text)} /> : null}
            <Body fontSize={16} lineHeight={21} fontWeight="800" color={`$${text}` as never} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/* -- A typed field's control, inside its card. ------------------------------------ */

function TypedInput({ field, value, onCommit, t }: { field: InspectionField; value: FieldValue | undefined; onCommit: (v: FieldValue) => void; t: T }) {
    const [text, setText] = useState(value == null ? '' : String(value));
    const isNumber = field.type === 'number';
    const clean = isNumber ? text.replace(/[\s,]/g, '') : text.trim();
    const valid = clean === '' ? false : isNumber ? Number.isFinite(Number(clean)) : true;
    const latest = useRef({ clean, valid, value, onCommit });
    latest.current = { clean, valid, value, onCommit };

    const commit = useCallback(() => {
        const { clean: c, valid: ok, value: held, onCommit: save } = latest.current;
        if (c === '') {
            if (held != null && held !== '') save(null);
            return;
        }
        if (!ok) return;
        const next = isNumber ? Number(c) : c;
        if (String(next) !== String(held ?? '')) save(next);
    }, [isNumber]);

    useEffect(() => {
        const timer = setTimeout(commit, TYPING_COMMIT_MS);
        return () => clearTimeout(timer);
    }, [text, commit]);

    const error = text.trim() !== '' && !valid && isNumber ? t('inspection.field.invalidNumber') : undefined;
    return (
        <YStack gap={6}>
            <InlineInput
                value={text}
                onChangeText={setText}
                onBlur={commit}
                onSubmitEditing={commit}
                multiline={field.type === 'textarea'}
                keyboardType={isNumber ? 'decimal-pad' : 'default'}
                returnKeyType={field.type === 'textarea' ? 'default' : 'done'}
                mono={isNumber}
                height={52}
                fontSize={isNumber ? 20 : 16}
                placeholder={isNumber ? t('inspection.field.numberPlaceholder') : t('inspection.field.textPlaceholder')}
                invalid={Boolean(error)}
                accessibilityLabel={field.label}
                accessory={
                    field.meta?.unit ? (
                        <Body fontSize={15} lineHeight={20} fontWeight="700" tone="secondary">
                            {String(field.meta.unit)}
                        </Body>
                    ) : undefined
                }
                testID={`field-${isNumber ? 'number' : 'text'}-${field.id}`}
            />
            {error ? (
                <Body fontSize={13} lineHeight={18} tone="danger">
                    {error}
                </Body>
            ) : null}
        </YStack>
    );
}

function SignatureControl({ field, value, onCommit, onSigning, t }: { field: InspectionField; value: FieldValue | undefined; onCommit: (v: FieldValue) => void; onSigning: (on: boolean) => void; t: T }) {
    const ink = useInk();
    const [ink_, setInk] = useState<Ink>(NO_INK);
    const pad = useRef<SignaturePadHandle>(null);
    const [again, setAgain] = useState(false);
    const signed = typeof value === 'string' && Boolean(value);

    const onInk = useCallback(
        (next: Ink) => {
            setInk(next);
            onSigning(false);
            if (!isSignature(next.strokes)) return;
            // Read once the stroke has been drawn on the hidden export surface.
            setTimeout(() => {
                void pad.current?.read().then((image) => {
                    if (image) onCommit(image);
                });
            }, 50);
        },
        [onCommit, onSigning]
    );

    if (signed && !again && !ink_.strokes.length) {
        return (
            <XStack alignItems="center" justifyContent="space-between" gap={12} minHeight={48} testID={`field-signed-${field.id}`}>
                <XStack alignItems="center" gap={8} flexShrink={1}>
                    <InspectIcon name="check" size={16} strokeWidth={3.2} color={ink('successText')} />
                    <Body fontSize={15} lineHeight={20} fontWeight="800" tone="success">
                        {t('inspection.field.signed')}
                    </Body>
                </XStack>
                <XStack height={40} paddingHorizontal={12} alignItems="center" borderRadius={12} borderWidth={1} borderColor="$border" onPress={() => setAgain(true)} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" testID={`field-sign-${field.id}`}>
                    <Body fontSize={13} lineHeight={17} fontWeight="700">
                        {t('inspection.field.signAgain')}
                    </Body>
                </XStack>
            </XStack>
        );
    }

    return (
        <YStack gap={8}>
            <View style={{ height: 150 }}>
                <SignaturePad ref={pad} ink={ink_} onInk={onInk} onBegin={() => onSigning(true)} variant="upright" hint={t('inspection.field.signHere')} label={t('inspection.field.padLabel')} testID={`field-signature-pad-${field.id}`} />
            </View>
            {ink_.strokes.length ? (
                <XStack justifyContent="flex-end">
                    <Body
                        fontSize={13}
                        lineHeight={17}
                        fontWeight="800"
                        tone="brand"
                        paddingVertical={8}
                        onPress={() => {
                            setInk(NO_INK);
                            onCommit(null);
                        }}
                        accessibilityRole="button"
                        testID={`field-signature-clear-${field.id}`}
                    >
                        {t('inspection.field.clear')}
                    </Body>
                </XStack>
            ) : null}
        </YStack>
    );
}

function FieldControl({
    field,
    value,
    onCommit,
    onSigning,
    onTakePhoto,
    offline,
    t,
}: {
    field: InspectionField;
    value: FieldValue | undefined;
    onCommit: (v: FieldValue) => void;
    onSigning: (on: boolean) => void;
    onTakePhoto: () => void;
    offline: boolean;
    t: T;
}) {
    switch (field.type) {
        case 'boolean':
            return (
                <XStack gap={8} testID={`field-boolean-${field.id}`}>
                    <ChoiceButton label={t('inspection.field.yes')} on={value === true} tone="brand" onPress={() => onCommit(true)} testID={`field-yes-${field.id}`} />
                    <ChoiceButton label={t('inspection.field.no')} on={value === false} tone="brand" onPress={() => onCommit(false)} testID={`field-no-${field.id}`} />
                </XStack>
            );
        case 'select':
        case 'radio-button': {
            const options = (field.options ?? []).map(String);
            return (
                <YStack gap={8} testID={`field-options-${field.id}`}>
                    {options.map((option) => {
                        const on = value === option;
                        return (
                            <XStack
                                key={option}
                                minHeight={52}
                                paddingHorizontal={14}
                                alignItems="center"
                                gap={10}
                                borderRadius={14}
                                borderWidth={on ? 1.5 : 1}
                                borderColor={on ? '$primary' : '$border'}
                                backgroundColor={on ? '$primaryFill' : '$surfaceRaised'}
                                onPress={() => onCommit(option)}
                                pressStyle={{ opacity: 0.75 }}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: on }}
                                testID={`field-option-${field.id}-${option}`}
                            >
                                <Body flex={1} fontSize={16} lineHeight={21} fontWeight="800" tone={on ? 'brand' : 'primary'}>
                                    {option}
                                </Body>
                                {on ? <Body fontSize={16} fontWeight="800" tone="brand">✓</Body> : null}
                            </XStack>
                        );
                    })}
                </YStack>
            );
        }
        case 'file-upload':
            return (
                <PhotoFieldControl
                    fieldId={field.id}
                    photo={typeof value === 'string' && value ? value : undefined}
                    optional={field.required === false}
                    offline={offline}
                    onTake={onTakePhoto}
                    onRemove={() => onCommit(null)}
                    t={t}
                />
            );
        case 'signature':
            return <SignatureControl field={field} value={value} onCommit={onCommit} onSigning={onSigning} t={t} />;
        case 'date-picker':
        case 'date-time-input':
            return (
                <DateInput
                    value={value}
                    withTime={field.type === 'date-time-input'}
                    onCommit={onCommit}
                    label={field.label}
                    t={t}
                    testID={`field-date-${field.id}`}
                />
            );
        default:
            return <TypedInput field={field} value={value} onCommit={onCommit} t={t} />;
    }
}

/* -- One check, as a card. ----------------------------------------------------------- */

/** A level's colours on the problem screen and the folded card: its mark, its words, its fill when chosen. */
const LEVEL_TONE: Record<Level, { mark: string; text: string; fill: string; radius: number }> = {
    minor: { mark: '$info', text: '$infoText', fill: '$infoFill', radius: 6 },
    repair: { mark: '$warning', text: '$warningText', fill: '$warningFill', radius: 3 },
    unsafe: { mark: '$danger', text: '$dangerText', fill: '$dangerFill', radius: 1 },
};

/** A level's small mark: its colour and its own shape (round, rounded, square). */
function LevelDot({ level }: { level: Level }) {
    const tone = LEVEL_TONE[level];
    return <YStack width={12} height={12} flexShrink={0} borderRadius={tone.radius} backgroundColor={tone.mark as never} />;
}

/** A saved problem, folded on its card (InspectPhotoStates C): how bad, its photos, what was seen. A tap edits it. */
function FoldedProblem({ field, answer, onEdit, t }: { field: InspectionField; answer: ItemAnswer; onEdit: () => void; t: T }) {
    const level = levelOf(answer);
    const photos = answer.photos ?? [];
    return (
        <YStack
            gap={10}
            padding={14}
            borderRadius={18}
            backgroundColor="$surface"
            borderWidth={1.5}
            borderColor="$dangerBorder"
            onPress={onEdit}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={[field.label, t(`inspection.defect.level.${level}.name`), t('inspection.checklist.photoCount', { count: photos.length }), answer.comments, t('inspection.checklist.edit')].filter(Boolean).join('. ')}
            testID={`checklist-item-${field.id}`}
        >
            <XStack alignItems="baseline" justifyContent="space-between" gap={8}>
                <Body flexShrink={1} fontSize={17} lineHeight={22} fontWeight="800">
                    {field.label}
                </Body>
                <Body flexShrink={0} fontSize={14} lineHeight={19} fontWeight="800" tone="danger">
                    {t('inspection.checklist.edit')}
                </Body>
            </XStack>
            <XStack alignItems="center" gap={8} testID={`checklist-answer-${field.id}`}>
                <LevelDot level={level} />
                <Body flexShrink={1} fontSize={14} lineHeight={19} fontWeight="800" tabular color={LEVEL_TONE[level].text as never}>
                    {`${t(`inspection.defect.level.${level}.name`)} · ${t('inspection.checklist.photoCount', { count: photos.length })}`}
                </Body>
            </XStack>
            <FoldedPhotos photos={photos} testID={`checklist-photos-${field.id}`} />
            {answer.comments ? (
                <Body fontSize={14} lineHeight={20} color="$dangerText" opacity={0.85}>
                    {answer.comments}
                </Body>
            ) : null}
        </YStack>
    );
}

function CheckCard({
    field,
    draft,
    current,
    offline,
    onPass,
    onProblem,
    onNotApplicable,
    onValue,
    onSigning,
    onTakePhoto,
    t,
}: {
    field: InspectionField;
    draft: ReturnType<typeof useInspectionDraft>;
    current: boolean;
    offline: boolean;
    onPass: () => void;
    onProblem: () => void;
    onNotApplicable: () => void;
    onValue: (v: FieldValue) => void;
    onSigning: (on: boolean) => void;
    onTakePhoto: () => void;
    t: T;
}) {
    const hint = hintOf(field);
    const answer = isPassFail(field) ? draft?.answers[field.id] : undefined;
    const answered = isAnswered(field, draft);

    // A problem saved: folded, with its photos. Tapping it opens it again.
    if (answer?.passed === false) return <FoldedProblem field={field} answer={answer} onEdit={onProblem} t={t} />;

    /*
     * A photo field says it is optional in its tile while it is empty
     * ("Take photo (Optional)"), and beside its name once it has its photo,
     * when the help line has done its job (InspectPhotoStates A and B).
     */
    const photoField = field.type === 'file-upload';
    const photoTaken = photoField && typeof draft?.values?.[field.id] === 'string' && Boolean(draft?.values?.[field.id]);
    return (
        <YStack gap={12} padding={14} borderRadius={18} backgroundColor="$surface" borderWidth={current ? 1.5 : 1} borderColor={current ? '$primary' : '$border'} testID={`checklist-item-${field.id}`}>
            {photoTaken ? (
                <XStack alignItems="baseline" justifyContent="space-between" gap={8}>
                    <Body flexShrink={1} fontSize={17} lineHeight={22} fontWeight="800">
                        {field.label}
                    </Body>
                    {field.required === false ? (
                        <Body flexShrink={0} fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                            {t('inspection.checklist.optional')}
                        </Body>
                    ) : null}
                </XStack>
            ) : (
                <YStack gap={3}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800">
                        {field.label}
                        {field.required === false && !photoField ? (
                            <Body fontSize={14} lineHeight={22} fontWeight="700" tone="secondary">
                                {`  ${t('inspection.checklist.optional')}`}
                            </Body>
                        ) : null}
                    </Body>
                    {hint ? (
                        <Body fontSize={14} lineHeight={20} tone="secondary">
                            {hint}
                        </Body>
                    ) : null}
                </YStack>
            )}

            {isPassFail(field) ? (
                <>
                    <XStack gap={8}>
                        <ChoiceButton label={t('inspection.checklist.ok')} icon="check" on={answer?.passed === true} tone="success" onPress={onPass} testID={`checklist-pass-${field.id}`} />
                        <ChoiceButton label={t('inspection.checklist.problem')} icon="alert" on={false} tone="danger" onPress={onProblem} testID={`checklist-defect-${field.id}`} />
                    </XStack>
                    {answer?.passed === null ? (
                        <Body fontSize={13} lineHeight={18} fontWeight="700" tone="secondary" testID={`checklist-answer-${field.id}`}>
                            {t('inspection.checklist.naMarked')}
                        </Body>
                    ) : current && !answered ? (
                        <Body alignSelf="flex-start" fontSize={13} lineHeight={17} fontWeight="700" tone="secondary" paddingVertical={6} onPress={onNotApplicable} accessibilityRole="button" testID={`checklist-na-${field.id}`}>
                            {t('inspection.checklist.notApplicable')}
                        </Body>
                    ) : null}
                </>
            ) : (
                <FieldControl field={field} value={draft?.values?.[field.id]} onCommit={onValue} onSigning={onSigning} onTakePhoto={onTakePhoto} offline={offline} t={t} />
            )}
        </YStack>
    );
}

/* -- Recording a problem: photos first and big (InspectPhotoC, InspectPhotoStates D). ------ */

/** One of the three levels: its mark and name, and a short line of what it means. */
function LevelChoice({ level, on, onPress, t }: { level: Level; on: boolean; onPress: () => void; t: T }) {
    const tone = LEVEL_TONE[level];
    return (
        <YStack
            flex={1}
            flexBasis={0}
            minWidth={0}
            height={60}
            justifyContent="center"
            gap={2}
            paddingHorizontal={10}
            borderRadius={14}
            borderWidth={on ? 1.5 : 1}
            borderColor={on ? (tone.mark as never) : '$border'}
            backgroundColor={on ? (tone.fill as never) : '$surface'}
            onPress={onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${t(`inspection.defect.level.${level}.button`)}. ${t(`inspection.defect.level.${level}.line`)}`}
            testID={`defect-level-${level}`}
        >
            <XStack alignItems="center" gap={6}>
                <LevelDot level={level} />
                <Body flexShrink={1} fontSize={15} lineHeight={20} fontWeight="800" color={on ? (tone.text as never) : '$textPrimary'} numberOfLines={1}>
                    {t(`inspection.defect.level.${level}.button`)}
                </Body>
            </XStack>
            <Body fontSize={12} lineHeight={15} color={on ? (tone.text as never) : '$textSecondary'} opacity={on ? 0.85 : 1} numberOfLines={1}>
                {t(`inspection.defect.level.${level}.line`)}
            </Body>
        </YStack>
    );
}

function DefectView({
    field,
    answer,
    partIndex,
    partTotal,
    partLabel,
    offline,
    onChange,
    onAddPhotos,
    onRetakePhoto,
    onSave,
    onCancel,
    topInset,
    t,
}: {
    field: InspectionField;
    answer: ItemAnswer;
    partIndex: number;
    partTotal: number;
    /** The part the check is in: where "Save and back to …" goes. */
    partLabel: string;
    offline: boolean;
    onChange: (a: ItemAnswer) => void;
    /** Opens the camera with the photos so far, to add more. */
    onAddPhotos: () => void;
    /** Opens the camera to take this photo again. */
    onRetakePhoto: (index: number) => void;
    onSave: () => void;
    onCancel: () => void;
    /** The status-bar space above the header (useTopInset, from the screen). */
    topInset: number;
    t: T;
}) {
    const scroll = useRef<RNScrollView>(null);
    const { reveal, onScroll } = useKeyboardReveal(scroll);
    const keyboard = useKeyboardShown();
    const [noteFocused, setNoteFocused] = useState(false);
    /** Typing the note: the photos fold to a strip, the box sits on the keyboard, and the foot button gives way to Done. */
    const typing = keyboard && noteFocused;
    const alwaysUnsafe = field.meta?.unsafe_on_fail === true;
    const level = alwaysUnsafe ? 'unsafe' : answer.severity ? levelOf(answer) : undefined;
    const needsPhoto = photoRequiredFor(field, answer.severity);
    const needsComment = commentRequiredFor(field);
    const missing = !answer.severity ? 'level' : needsPhoto && !answer.photos.length ? 'photo' : needsComment && !(answer.comments ?? '').trim() ? 'note' : null;

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            onCancel();
            return true;
        });
        return () => sub.remove();
    }, [onCancel]);

    const pick = (next: Level) => onChange({ ...answer, severity: severityFor(next, answer.severity), unsafe: next === 'unsafe' });
    const removePhoto = (index: number) => onChange({ ...answer, photos: answer.photos.filter((_, i) => i !== index) });
    const stripText = [t('inspection.checklist.photoCount', { count: answer.photos.length }), level ? t(`inspection.defect.level.${level}.name`) : null].filter(Boolean).join(' · ');

    return (
        <YStack flex={1} backgroundColor="$background" testID="defect-sheet">
            <ScreenTop
                topInset={topInset}
                backLabel={t('inspection.defect.back')}
                onBack={onCancel}
                eyebrow={partTotal > 0 ? t('inspection.defect.eyebrowPart', { index: partIndex + 1, total: partTotal }) : t('inspection.defect.eyebrow')}
                eyebrowTone="danger"
                title={field.label}
                titleSize={typing ? 17 : 19}
                aside={typing ? undefined : <SavedPill label={offline ? t('inspection.checklist.savedNoSignal') : t('inspection.checklist.savedOnPhone')} offline={offline} testID="defect-saved" />}
            />
            <KeyboardFrame>
                <RevealInput value={reveal}>
                    <ScrollView
                        ref={scroll}
                        onScroll={onScroll}
                        {...keyboardScrollProps}
                        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: GUTTER, paddingTop: 0, paddingBottom: typing ? 10 : 16, gap: 14 }}
                    >
                        {/* The photos: big, or folded to a strip while the note is typed. */}
                        {typing ? (
                            <PhotoStrip photos={answer.photos} text={stripText} testID="defect-photo-strip" />
                        ) : (
                            <ProblemPhotos photos={answer.photos} needed={needsPhoto} onAdd={onAddPhotos} onRetake={onRetakePhoto} onRemove={removePhoto} t={t} />
                        )}

                        {/* How bad it is; while typing, room that puts the note on the keyboard. The note keeps its place either way, so it keeps the keyboard. */}
                        {typing ? (
                            <View style={{ flex: 1 }} />
                        ) : (
                            <YStack gap={8}>
                                <FieldLabel>{t('inspection.defect.howBad')}</FieldLabel>
                                <XStack gap={6} accessibilityRole="radiogroup">
                                    {(alwaysUnsafe ? (['unsafe'] as Level[]) : LEVELS).map((option) => (
                                        <LevelChoice key={option} level={option} on={level === option} onPress={() => pick(option)} t={t} />
                                    ))}
                                </XStack>
                                {alwaysUnsafe ? (
                                    <Body fontSize={13} lineHeight={18} tone="secondary">
                                        {t('inspection.defect.alwaysUnsafe')}
                                    </Body>
                                ) : null}
                            </YStack>
                        )}

                        <YStack gap={6}>
                            <Body fontSize={13} lineHeight={16} fontWeight="700" tone={typing ? 'brand' : 'secondary'}>
                                {needsComment ? t('inspection.defect.whatDidYouSee') : t('inspection.defect.whatOptional')}
                            </Body>
                            <InlineInput
                                multiline
                                rows={2}
                                value={answer.comments ?? ''}
                                onChangeText={(comments) => onChange({ ...answer, comments })}
                                onFocus={() => setNoteFocused(true)}
                                onBlur={() => setNoteFocused(false)}
                                placeholder={t('inspection.defect.notesPlaceholder')}
                                accessibilityLabel={t('inspection.defect.whatDidYouSee')}
                                testID="defect-notes"
                            />
                        </YStack>
                    </ScrollView>
                </RevealInput>

                {typing ? (
                    // On the keyboard: Done puts it away (the foot button is back then).
                    <XStack height={44} paddingHorizontal={12} alignItems="center" justifyContent="flex-end" backgroundColor="$surfaceRaised" borderTopWidth={1} borderColor="$border">
                        <Body fontSize={16} lineHeight={21} fontWeight="800" tone="brand" paddingVertical={10} paddingHorizontal={4} onPress={() => Keyboard.dismiss()} accessibilityRole="button" testID="defect-done-typing">
                            {t('inspection.field.done')}
                        </Body>
                    </XStack>
                ) : (
                    <FootBar testID="defect-actions">
                        {missing ? (
                            <FootButton kind="off" label={t(missing === 'level' ? 'inspection.defect.needLevel' : missing === 'photo' ? 'inspection.defect.needPhoto' : 'inspection.defect.needNote')} testID="defect-save" />
                        ) : (
                            <FootButton label={t('inspection.defect.saveAndBack', { name: partLabel })} onPress={onSave} testID="defect-save" />
                        )}
                    </FootBar>
                )}
            </KeyboardFrame>
        </YStack>
    );
}

/* -- The screen. --------------------------------------------------------------------------- */

export function InspectionChecklistScreen({ formId, vehicleId, seedForm, orderContext, editField, editNonce, onPause, onReview, onBackGestureChange, onOpenCamera }: InspectionChecklistScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { isOnline } = useSync();
    const { form, isLoading, failed, error, retry } = useInspectionForm(formId, seedForm);
    const draft = useInspectionDraft(formId, vehicleId);
    const scroll = useRef<RNScrollView>(null);
    const { reveal, onScroll } = useKeyboardReveal(scroll);

    const groups = useMemo(() => groupItems(form, draft), [form, draft]);
    const progress = useMemo(() => draftProgress(form, draft), [form, draft]);
    const fields = useMemo(() => fieldsOf(form), [form]);

    const [partIndex, setPartIndex] = useState<number | null>(null);
    const [editing, setEditing] = useState<{ fieldId: string; answer: ItemAnswer } | null>(null);
    const [signing, setSigning] = useState(false);

    // The draft exists from the first look, so a check left at once is still resumable.
    useEffect(() => {
        if (form && !draft) inspectionDrafts.start(formId, vehicleId);
    }, [form, draft, formId, vehicleId]);

    const partOf = useCallback((fieldId: string) => groups.findIndex(({ group }) => group.fields.some((f) => f.id === fieldId)), [groups]);
    const requiredLeft = (group: InspectionFieldGroup) => group.fields.some((f) => f.required !== false && !isAnswered(f, draft));

    // Opens on the first part with a check still to answer (a resumed check carries on where it was).
    useEffect(() => {
        if (partIndex !== null || !groups.length) return;
        const open = groups.findIndex(({ group }) => requiredLeft(group));
        const any = groups.findIndex(({ group }) => group.fields.some((f) => !isAnswered(f, draft)));
        setPartIndex(open >= 0 ? open : any >= 0 ? any : groups.length - 1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groups, partIndex]);

    /*
     * The photo camera, over the screen. Its photos come back after it has
     * been and gone, so they are put into the problem being recorded by the
     * check's id (the problem view may have been left meanwhile).
     */
    const cameraFor = useCallback(
        (field: InspectionField, kind: 'problem' | 'retake' | 'field'): PhotoCameraOptions => {
            const index = groups.findIndex(({ group }) => group.fields.some((f) => f.id === field.id));
            const where = { index: Math.max(0, index) + 1, total: groups.length };
            const hint = hintOf(field);
            return {
                eyebrow: t(kind === 'field' ? 'photoCamera.inspection.fieldFor' : 'photoCamera.inspection.problemFor', where),
                title: field.label,
                instruction: kind === 'field' ? (hint ?? t('photoCamera.inspection.fieldInstruction')) : t('photoCamera.inspection.problemInstruction'),
                minimum: 0,
                maximum: kind === 'problem' ? MAX_DEFECT_PHOTOS : kind === 'field' ? MAX_FIELD_PHOTOS : 1,
                limitOf: kind === 'problem' ? 'problem' : kind === 'field' ? 'field' : 'retake',
                closeLabel: t('photoCamera.inspection.close'),
            };
        },
        [groups, t]
    );
    const setProblemPhotos = useCallback((fieldId: string, photos: (was: string[]) => string[]) => {
        setEditing((held) => (held && held.fieldId === fieldId ? { fieldId, answer: { ...held.answer, photos: photos(held.answer.photos).slice(0, MAX_DEFECT_PHOTOS) } } : held));
    }, []);
    const addProblemPhotos = useCallback(
        (field: InspectionField, current: string[]) => {
            onOpenCamera?.({ ...cameraFor(field, 'problem'), initialPhotos: current }, (photos) => setProblemPhotos(field.id, () => photos));
        },
        [onOpenCamera, cameraFor, setProblemPhotos]
    );
    const retakeProblemPhoto = useCallback(
        (field: InspectionField, index: number) => {
            onOpenCamera?.(cameraFor(field, 'retake'), (photos) => {
                if (!photos[0]) return;
                setProblemPhotos(field.id, (was) => was.map((photo, i) => (i === index ? photos[0] : photo)));
            });
        },
        [onOpenCamera, cameraFor, setProblemPhotos]
    );
    const takeFieldPhoto = useCallback(
        (field: InspectionField) => {
            onOpenCamera?.(cameraFor(field, 'field'), (photos) => {
                if (photos[0]) inspectionDrafts.setValue(formId, vehicleId, field.id, photos[0]);
            });
        },
        [onOpenCamera, cameraFor, formId, vehicleId]
    );

    const openDefect = useCallback(
        (field: InspectionField, cameraFirst = false) => {
            const existing = draft?.answers[field.id];
            const fieldSeverity = field.meta?.severity as Severity | undefined;
            const alwaysUnsafe = field.meta?.unsafe_on_fail === true;
            const fresh = existing?.passed !== false;
            setEditing({
                fieldId: field.id,
                answer: !fresh
                    ? existing
                    : alwaysUnsafe
                      ? { passed: false, severity: fieldSeverity === 'critical' ? 'critical' : 'high', unsafe: true, comments: '', photos: [] }
                      : // No level until the driver picks one: the mockup's question is asked, not answered for them.
                        { passed: false, comments: '', photos: [] },
            });
            // A new problem starts with the camera: the problem is the photo. Closed without one, the problem view is there all the same.
            if (cameraFirst && fresh) addProblemPhotos(field, []);
        },
        [draft, addProblemPhotos]
    );

    // The review's "this problem": its part, and its problem view; saved or not, back to the review.
    const backToReview = useRef(false);
    useEffect(() => {
        if (!editField || !form) return;
        const field = fields.find((f) => f.id === editField);
        if (!field) return;
        const index = partOf(field.id);
        if (index >= 0) setPartIndex(index);
        if (isPassFail(field)) {
            backToReview.current = true;
            openDefect(field);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editField, editNonce, form]);

    const current = partIndex !== null ? groups[partIndex] : undefined;

    /*
     * A part with a signature pad on screen turns the system's swipe back off,
     * for as long as it is on screen: on iOS the swipe is a native gesture that
     * the pad's touch handling cannot refuse, and it would take a stroke across
     * the pad for the swipe and slide the screen away. The header's back is the
     * way out meanwhile.
     */
    const padOnScreen = !editing && Boolean(current?.group.fields.some((f) => f.type === 'signature'));
    const gestureChange = useRef(onBackGestureChange);
    gestureChange.current = onBackGestureChange;
    useEffect(() => {
        gestureChange.current?.(!padOnScreen);
    }, [padOnScreen]);
    useEffect(() => () => gestureChange.current?.(true), []);

    const goToPart = useCallback((index: number) => {
        setPartIndex(index);
        scroll.current?.scrollTo({ y: 0, animated: false });
    }, []);
    const back = useCallback(() => {
        if (partIndex && partIndex > 0) goToPart(partIndex - 1);
        else onPause?.();
    }, [partIndex, goToPart, onPause]);

    // Android's back walks the parts back, as the header's does.
    useEffect(() => {
        if (editing) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            if (partIndex && partIndex > 0) {
                goToPart(partIndex - 1);
                return true;
            }
            return false;
        });
        return () => sub.remove();
    }, [editing, partIndex, goToPart]);

    const closeDefect = useCallback(() => {
        setEditing(null);
        if (!backToReview.current) return;
        backToReview.current = false;
        if (draftProgress(form, inspectionDrafts.get(formId, vehicleId)).complete) onReview?.(formId, vehicleId);
    }, [form, formId, vehicleId, onReview]);

    if (isLoading && !form) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={GUTTER} paddingTop={topInset + GUTTER} gap={12} testID="checklist-loading">
                <Skeleton height={64} />
                <Skeleton height={160} />
                <Skeleton height={160} />
            </YStack>
        );
    }
    if (!form) {
        return (
            <YStack flex={1} backgroundColor="$background">
                <ScreenTop topInset={topInset} backLabel={t('common.back')} onBack={onPause} title={t('inspection.title')} />
                <YStack flex={1} padding={GUTTER} justifyContent="center">
                    <FailureState error={failed ? error : { message: 'not found', status: 404 }} isOnline={isOnline} onRetry={retry} t={t} testID="checklist-error" />
                </YStack>
            </YStack>
        );
    }

    if (editing) {
        const field = fields.find((f) => f.id === editing.fieldId);
        if (field) {
            const at = partOf(field.id);
            return (
                <DefectView
                    field={field}
                    answer={editing.answer}
                    partIndex={Math.max(0, at)}
                    partTotal={groups.length}
                    partLabel={at >= 0 ? partName(groups[at].group, t) : t('inspection.title')}
                    offline={!isOnline}
                    onChange={(answer) => setEditing({ fieldId: field.id, answer })}
                    onAddPhotos={() => addProblemPhotos(field, editing.answer.photos)}
                    onRetakePhoto={(index) => retakeProblemPhoto(field, index)}
                    onSave={() => {
                        inspectionDrafts.answer(formId, vehicleId, field.id, editing.answer);
                        closeDefect();
                    }}
                    onCancel={closeDefect}
                    topInset={topInset}
                    t={t}
                />
            );
        }
    }

    const total = groups.length;
    const index = partIndex ?? 0;
    const part = current?.group;
    const partFields = part?.fields ?? [];
    const answeredHere = current?.answered ?? 0;
    const currentField = partFields.find((f) => !isAnswered(f, draft));
    const partDone = part ? !requiredLeft(part) : false;
    const last = index >= total - 1;
    const firstOpen = groups.findIndex(({ group }) => requiredLeft(group));
    // Every photo the check holds: its problems' and its photo fields'.
    const photosHeld =
        Object.values(draft?.answers ?? {}).reduce((sum, a) => sum + (a?.passed === false ? (a.photos?.length ?? 0) : 0), 0) +
        fields.filter((f) => f.type === 'file-upload' && typeof draft?.values?.[f.id] === 'string' && Boolean(draft?.values?.[f.id])).length;

    let next: React.ReactNode;
    if (!fields.length) {
        next = null;
    } else if (!partDone) {
        next = <FootButton flex={1} kind="off" label={t('inspection.checklist.answerEach')} testID="checklist-next" />;
    } else if (!last) {
        next = <FootButton flex={1} label={t('inspection.checklist.nextPart', { name: partName(groups[index + 1].group, t) })} onPress={() => goToPart(index + 1)} testID="checklist-next" />;
    } else if (progress.complete) {
        next = <FootButton flex={1} label={t('inspection.checklist.nextReview')} onPress={() => onReview?.(formId, vehicleId)} testID="checklist-review" />;
    } else {
        next = <FootButton flex={1} label={t('inspection.checklist.goToPart', { index: firstOpen + 1 })} onPress={() => goToPart(Math.max(0, firstOpen))} testID="checklist-next" />;
    }

    return (
        <YStack flex={1} backgroundColor="$background" testID="inspection-checklist">
            <ScreenTop
                topInset={topInset}
                backLabel={index > 0 ? t('inspection.checklist.backToPart', { index }) : t('inspection.checklist.leave')}
                onBack={back}
                eyebrow={total ? t('inspection.checklist.partOf', { index: index + 1, total }) : undefined}
                title={part ? partName(part, t) : (form.name ?? t('inspection.title'))}
                aside={<SavedPill label={isOnline ? t('inspection.checklist.savedOnPhone') : t('inspection.checklist.savedNoSignal')} offline={!isOnline} testID="checklist-progress" />}
                divided
            >
                {total > 1 ? (
                    <PartBar
                        // Done: every check answered, or a part the driver has been through with nothing required left.
                        // An all-optional part ahead is not done just because nothing in it is required.
                        parts={groups.map(({ group, answered }, i) => ({ size: group.fields.length, answered, done: group.fields.length > 0 && (answered >= group.fields.length || (i < index && !requiredLeft(group))), name: group.name }))}
                        current={index}
                        onPick={goToPart}
                        label={(i) => t('inspection.checklist.partLabel', { index: i + 1, name: partName(groups[i].group, t) })}
                    />
                ) : null}
            </ScreenTop>

            <KeyboardFrame>
            <RevealInput value={reveal}>
            <ScrollView
                ref={scroll}
                style={screen}
                onScroll={onScroll}
                {...keyboardScrollProps}
                // Still while a finger is on a signature pad: the pad keeps the stroke, the page does not move under it.
                scrollEnabled={!signing}
                canCancelContentTouches={!signing}
                contentContainerStyle={{ paddingHorizontal: GUTTER, paddingTop: 14, paddingBottom: 24, gap: 10 }}
            >
                <InspectionOrderBanner order={orderContext} t={t} />
                {/* No signal: the photos go with the inspection once there is some, and it can still be signed. */}
                {!isOnline ? <PhotosWaitingNotice count={photosHeld} t={t} testID="checklist-photos-waiting" /> : null}
                {!fields.length ? (
                    <Body fontSize={15} lineHeight={21} tone="warning" testID="checklist-empty">
                        {t('inspection.checklist.empty')}
                    </Body>
                ) : null}
                {partFields.map((field) => (
                    <CheckCard
                        key={field.id}
                        field={field}
                        draft={draft}
                        current={field.id === currentField?.id}
                        onPass={() => inspectionDrafts.answer(formId, vehicleId, field.id, { passed: true, photos: [] })}
                        offline={!isOnline}
                        onProblem={() => openDefect(field, true)}
                        onNotApplicable={() => inspectionDrafts.answer(formId, vehicleId, field.id, { passed: null, photos: [] })}
                        onValue={(v) => inspectionDrafts.setValue(formId, vehicleId, field.id, v)}
                        onSigning={setSigning}
                        onTakePhoto={() => takeFieldPhoto(field)}
                        t={t}
                    />
                ))}
            </ScrollView>
            </RevealInput>

            {fields.length ? (
                <FootBar row divided testID="checklist-actions">
                    <Body flexShrink={0} fontSize={14} lineHeight={19} fontWeight="700" tabular tone="secondary" testID="checklist-count">
                        {t('inspection.checklist.answered', { answered: answeredHere, total: partFields.length })}
                    </Body>
                    {next}
                </FootBar>
            ) : null}
            </KeyboardFrame>
        </YStack>
    );
}

export default InspectionChecklistScreen;
