/**
 * Report an issue — design round 3, Issues A ("report on one screen, filled in
 * from where you are").
 *
 * Reached from Me › Issues, My vehicle, an order's menu and a problem in a past
 * inspection (which fills it in). One screen, in the order a driver answers:
 * what it is about (a tile, then a category for that type), how urgent (a word
 * and a shape), what happened, up to five photos; then what goes with it — where
 * the driver is, their vehicle, and the order they are on, which can be
 * unlinked.
 *
 * Sent, it opens the issue at "Reported". With no signal it is kept on the
 * phone and sent later by itself, photos too: they travel in the report's own
 * body (FleetOps 0.7.4 files them on the issue), so they cannot be separated
 * from it. States board A says so.
 *
 * Where it differs from the mockup, and why:
 *
 *   - **Where you are is coordinates, not a road name.** The public API has no
 *     reverse geocoder, and `POST /v1/issues` needs the position itself.
 *   - **The vehicle cannot be changed.** The server files the issue against the
 *     driver's current vehicle (the mockup's own PARTIAL note).
 *   - **The categories are the console's**, in short words, so the issue lands
 *     under the console's filters ("Tyres", "Mechanical", "Body"…); the
 *     mockup's "Brakes" and "Lights" are not categories there.
 *   - **"Other" lists the remaining types** in place of categories.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, type ScrollView as RNScrollView } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../ui/Scroll';
import { Body } from '../ui/Text';
import { useTranslation } from '../i18n/useTranslation';
import { useDeviceLocation, toGeoPoint } from '../shell';
import { useCreateIssue, type IssueRecord } from '../data/useIssues';
import { useScreenStyle } from '../ui/useScreenStyle';
import { photoUri } from './camera/library';
import type { PhotoCameraOptions } from './camera/PhotoCamera';
import { FootBar, FootButton, InlineInput, KeyboardFrame, RevealInput, keyboardScrollProps, useKeyboardReveal } from './inspection/parts';
import { ISSUE_CATEGORIES, ISSUE_TYPES, URGENCIES, typeOf, type Priority } from './me/issueTaxonomy';
import { IssueButton, IssueHeader, IssueIcon, IssueMessage, PriorityMark, priorityTone, type IssueIconName } from './me/issueParts';
import { useTopInset } from '../navigation/useTopInset';

const MAX_PHOTOS = 5;

const TILES: { key: string; type?: string; icon: IssueIconName }[] = [
    { key: 'vehicle', type: 'vehicle', icon: 'vehicle' },
    { key: 'order', type: 'payload-cargo', icon: 'order' },
    { key: 'road', type: 'route', icon: 'road' },
    { key: 'other', icon: 'other' },
];
const OTHER_TYPES = ISSUE_TYPES.filter((type) => !type.primary);

/** What the screen can be opened with: a type to start on, and a problem from an inspection. */
export interface IssuePrefill {
    type?: string;
    category?: string;
    priority?: Priority;
    report?: string;
}

function Question({ children, top }: { children: string; top?: boolean }) {
    return (
        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary" marginTop={top ? 0 : 2}>
            {children}
        </Body>
    );
}

/** A category (or, under Other, a type): 36 high, filled when chosen. */
function ChoiceChip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack
            height={36}
            paddingHorizontal={12}
            alignItems="center"
            borderRadius={18}
            borderWidth={1}
            borderColor={on ? '$textPrimary' : '$border'}
            backgroundColor={on ? '$textPrimary' : '$transparent'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            testID={testID}
        >
            <Body fontSize={14} lineHeight={18} fontWeight="700" color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** One line of "what goes with it": an icon, the value, and a quiet note or a control at the end. */
function ContextLine({ icon, iconColor = 'textSecondary', first, children, aside, testID }: { icon: IssueIconName; iconColor?: string; first?: boolean; children: ReactNode; aside?: ReactNode; testID?: string }) {
    return (
        <XStack alignItems="center" gap={10} minHeight={44} paddingHorizontal={12} borderTopWidth={first ? 0 : 1} borderColor="$border" testID={testID}>
            <IssueIcon name={icon} size={18} strokeWidth={2.2} color={iconColor} />
            <XStack flex={1} minWidth={0} alignItems="center">
                {children}
            </XStack>
            {aside}
        </XStack>
    );
}

export function IssueCreateScreen({
    driverId,
    initialType,
    prefill,
    vehicleName,
    vehiclePlate,
    orderId,
    orderLabel,
    canCallDispatch,
    onBack,
    onOpenCamera,
    onSent,
    onCallDispatch,
    onDone,
}: {
    driverId?: string;
    /** A type value to start on: `vehicle` when opened from My vehicle. */
    initialType?: string;
    prefill?: IssuePrefill;
    /** The driver's current vehicle, which the server files the issue against. */
    vehicleName?: string;
    vehiclePlate?: string;
    /** Public id of the order this is about: the one it was opened from, or the one the driver is on. */
    orderId?: string;
    /** That order's tracking number. */
    orderLabel?: string;
    canCallDispatch?: boolean;
    onBack?: () => void;
    onOpenCamera?: (options: PhotoCameraOptions, onDone: (photos: string[]) => void) => void;
    /** Sent: the issue, to open at "Reported". */
    onSent?: (issue: IssueRecord) => void;
    onCallDispatch?: () => void;
    /** Kept on the phone, and the driver is done here. */
    onDone?: () => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const coordinates = useDeviceLocation();
    const { create, isSaving, queued, error } = useCreateIssue(driverId);
    const scroll = useRef<RNScrollView>(null);
    const { reveal, onScroll } = useKeyboardReveal(scroll);

    const startType = typeOf(prefill?.type ?? initialType)?.value ?? null;
    const [type, setType] = useState<string | null>(startType);
    const [otherOpen, setOtherOpen] = useState(!!startType && !ISSUE_TYPES.find((it) => it.value === startType)?.primary);
    const [category, setCategory] = useState<string | null>(prefill?.category ?? null);
    const [priority, setPriority] = useState<Priority>(prefill?.priority ?? 'high');
    const [report, setReport] = useState(prefill?.report ?? '');
    const [photos, setPhotos] = useState<string[]>([]);
    const [linkOrder, setLinkOrder] = useState(true);

    const tileOn = (key: string) => (key === 'other' ? otherOpen : !otherOpen && TILES.find((tile) => tile.key === key)?.type === type);
    const categories = useMemo(() => (type && !otherOpen ? (ISSUE_CATEGORIES[type] ?? []) : []), [type, otherOpen]);

    const hasFix = !!coordinates;
    const canSend = hasFix && !!type && report.trim().length >= 3;

    const pickTile = (key: string) => {
        if (key === 'other') {
            setOtherOpen(true);
            if (!OTHER_TYPES.some((it) => it.value === type)) setType(null);
            setCategory(null);
            return;
        }
        const next = TILES.find((tile) => tile.key === key)?.type ?? null;
        setOtherOpen(false);
        if (next !== type) setCategory(null);
        setType(next);
    };

    const addPhotos = useCallback(() => {
        onOpenCamera?.(
            {
                eyebrow: t('issues.create.cameraEyebrow'),
                title: report.trim() ? report.trim().slice(0, 60) : t('issues.create.title'),
                instruction: t('issues.create.cameraInstruction'),
                minimum: 0,
                maximum: MAX_PHOTOS,
                initialPhotos: photos,
                limitOf: 'problem',
                closeLabel: t('issues.create.cameraClose'),
            },
            (taken) => setPhotos(taken.slice(0, MAX_PHOTOS))
        );
    }, [onOpenCamera, photos, report, t]);

    const send = useCallback(async () => {
        const point = toGeoPoint(coordinates);
        if (!point || !type) return;
        const created = await create({
            report,
            type,
            category: category ?? undefined,
            priority,
            location: point,
            order: linkOrder ? orderId : undefined,
            photos,
        });
        if (created?.id) onSent?.(created);
    }, [coordinates, create, report, type, category, priority, linkOrder, orderId, photos, onSent]);

    // States board A: kept on the phone; it sends itself, photos too.
    if (queued) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="issue-create-saved">
                <IssueHeader title={t('issues.create.title')} backLabel={t('common.back')} onBack={onDone} topInset={topInset} />
                <YStack flex={1} paddingHorizontal={16} paddingTop={8} gap={10}>
                    <IssueMessage
                        tone="calm"
                        icon="phone"
                        title={t('issues.saved.title')}
                        body={photos.length ? t('issues.saved.bodyPhotos', { count: photos.length }) : t('issues.saved.body')}
                        testID="issue-saved"
                    />
                    <XStack gap={8}>
                        {onCallDispatch ? <IssueButton kind="secondary" label={canCallDispatch ? t('issues.saved.call') : t('issues.saved.message')} onPress={onCallDispatch} testID="issue-saved-call" /> : null}
                        <IssueButton label={t('common.done')} onPress={onDone} testID="issue-saved-done" />
                    </XStack>
                </YStack>
            </YStack>
        );
    }

    const tone = priorityTone;
    return (
        <YStack flex={1} backgroundColor="$background" testID="issue-create">
            <IssueHeader title={t('issues.create.title')} backLabel={t('common.back')} onBack={onBack} topInset={topInset} />
            <KeyboardFrame>
                <RevealInput value={reveal}>
                    <ScrollView ref={scroll} style={screen} onScroll={onScroll} {...keyboardScrollProps} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 10 }}>
                        <Question top>{t('me.issue.about')}</Question>
                        <XStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={t('issues.create.typeLabel')} testID="issue-types">
                            {TILES.map((tile) => {
                                const on = tileOn(tile.key);
                                return (
                                    <YStack
                                        key={tile.key}
                                        flex={1}
                                        flexBasis={0}
                                        height={72}
                                        alignItems="center"
                                        justifyContent="center"
                                        gap={6}
                                        borderRadius={16}
                                        borderWidth={on ? 2 : 1}
                                        borderColor={on ? '$primary' : '$border'}
                                        backgroundColor={on ? '$primaryFill' : '$surface'}
                                        onPress={() => pickTile(tile.key)}
                                        pressStyle={{ opacity: 0.7 }}
                                        accessibilityRole="radio"
                                        accessibilityState={{ selected: on }}
                                        testID={`issue-type-${tile.key}`}
                                    >
                                        <IssueIcon name={tile.icon} size={22} strokeWidth={2.2} color={on ? 'textPrimary' : 'textSecondary'} />
                                        <Body fontSize={13} lineHeight={17} fontWeight="800" color={on ? '$textPrimary' : '$textSecondary'} numberOfLines={1}>
                                            {t(`issues.create.tile.${tile.key}`)}
                                        </Body>
                                    </YStack>
                                );
                            })}
                        </XStack>

                        {otherOpen ? (
                            <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup" testID="issue-other-types">
                                {OTHER_TYPES.map((item) => (
                                    <ChoiceChip key={item.value} label={t(`me.issue.type.${item.value}`, { defaultValue: item.label })} on={type === item.value} onPress={() => setType(item.value)} testID={`issue-other-${item.value}`} />
                                ))}
                            </XStack>
                        ) : categories.length ? (
                            <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup" accessibilityLabel={t('issues.create.categoryLabel')} testID="issue-categories">
                                {categories.map((item) => (
                                    <ChoiceChip
                                        key={item.value}
                                        label={t(`issues.create.category.${item.value}`, { defaultValue: item.short ?? item.label })}
                                        on={category === item.value}
                                        // A second tap takes it back: a category is optional.
                                        onPress={() => setCategory((held) => (held === item.value ? null : item.value))}
                                        testID={`issue-category-${item.value}`}
                                    />
                                ))}
                            </XStack>
                        ) : null}

                        <Question>{t('me.issue.howUrgent')}</Question>
                        <XStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={t('issues.create.urgencyLabel')} testID="issue-urgency">
                            {URGENCIES.map(({ key, priority: level }) => {
                                const on = priority === level;
                                const look = tone(level);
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
                                        onPress={() => setPriority(level)}
                                        pressStyle={{ opacity: 0.7 }}
                                        accessibilityRole="radio"
                                        accessibilityState={{ selected: on }}
                                        testID={`issue-urgency-${key}`}
                                    >
                                        <PriorityMark priority={level} size={10} />
                                        <Body fontSize={14} lineHeight={18} fontWeight="800" color={on ? look.text : '$textSecondary'} numberOfLines={1}>
                                            {t(`issues.urgency.${key}`)}
                                        </Body>
                                    </XStack>
                                );
                            })}
                        </XStack>

                        <Question>{t('me.issue.whatHappened')}</Question>
                        <InlineInput value={report} onChangeText={setReport} multiline rows={2} placeholder={t('issues.create.reportPlaceholder')} accessibilityLabel={t('me.issue.whatHappened')} testID="input-report" />

                        <XStack alignItems="center" gap={8} accessibilityRole="list" accessibilityLabel={t('issues.create.photosLabel', { count: photos.length })} testID="issue-photos">
                            {photos.map((photo, i) => (
                                <YStack key={`${i}-${photo.length}`} width={56} height={56} borderRadius={12} overflow="hidden" borderWidth={1.5} borderColor="$textMuted" onPress={addPhotos} accessibilityRole="button" accessibilityLabel={t('photoCamera.photoLabel', { index: i + 1 })} testID={`issue-photo-${i + 1}`}>
                                    <Image source={{ uri: photoUri(photo) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                                </YStack>
                            ))}
                            {photos.length < MAX_PHOTOS && onOpenCamera ? (
                                <YStack width={56} height={56} borderRadius={12} borderWidth={1.5} borderStyle="dashed" borderColor="$textMuted" alignItems="center" justifyContent="center" onPress={addPhotos} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('me.issue.addPhoto')} testID="issue-add-photo">
                                    <IssueIcon name="camera" size={22} strokeWidth={2.2} color="infoText" />
                                </YStack>
                            ) : null}
                            <Body fontSize={13} lineHeight={17} tone="secondary">
                                {t('issues.create.upTo', { count: MAX_PHOTOS })}
                            </Body>
                        </XStack>

                        {/* Filled in from where the driver is and what they are doing. */}
                        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="issue-context">
                            <ContextLine
                                first
                                icon="pin"
                                iconColor={hasFix ? 'successText' : 'warningText'}
                                aside={
                                    <Body fontSize={13} lineHeight={17} tone={hasFix ? 'secondary' : 'warning'} numberOfLines={1}>
                                        {hasFix ? t('issues.create.fromWhereYouAre') : t('issues.create.noFix')}
                                    </Body>
                                }
                                testID="issue-context-location"
                            >
                                <Body fontFamily={hasFix ? '$mono' : undefined} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                    {hasFix ? `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)}` : t('issues.create.waitingForFix')}
                                </Body>
                            </ContextLine>
                            {vehicleName || vehiclePlate ? (
                                <ContextLine icon="van" testID="issue-context-vehicle">
                                    <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                        {vehicleName}
                                        {vehicleName && vehiclePlate ? ' · ' : ''}
                                        {vehiclePlate ? (
                                            <Body fontFamily="$mono" fontSize={14} fontWeight="500">
                                                {vehiclePlate}
                                            </Body>
                                        ) : null}
                                    </Body>
                                </ContextLine>
                            ) : null}
                            {orderId ? (
                                <ContextLine
                                    icon="parcel"
                                    aside={
                                        <XStack height={32} paddingHorizontal={10} alignItems="center" borderRadius={10} borderWidth={1} borderColor="$border" onPress={() => setLinkOrder((on) => !on)} pressStyle={{ opacity: 0.7 }} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button" testID="issue-order-link">
                                            <Body fontSize={13} lineHeight={17} fontWeight="800">
                                                {linkOrder ? t('issues.create.unlink') : t('issues.create.link')}
                                            </Body>
                                        </XStack>
                                    }
                                    testID="issue-context-order"
                                >
                                    <Body fontFamily="$mono" fontSize={14} lineHeight={18} fontWeight="600" numberOfLines={1} tone={linkOrder ? 'primary' : 'muted'} textDecorationLine={linkOrder ? 'none' : 'line-through'}>
                                        {orderLabel ?? orderId}
                                    </Body>
                                </ContextLine>
                            ) : null}
                        </YStack>

                        {error ? <IssueMessage tone="danger" icon="warning" title={t('issueCreate.saveFailed')} body={error} alert testID="issue-create-error" /> : null}
                    </ScrollView>
                </RevealInput>
                <FootBar>
                    <FootButton label={t('issues.create.send')} kind={canSend ? 'primary' : 'off'} loading={isSaving} onPress={send} testID="issue-save" />
                </FootBar>
            </KeyboardFrame>
        </YStack>
    );
}

export default IssueCreateScreen;
