/**
 * Photos in an inspection (design round 3: InspectPhotoC "the problem screen,
 * photos first and big", and InspectPhotoStates).
 *
 * Photos are taken with the app's own camera, the one proof uses
 * (screens/camera/PhotoCamera), opened as a screen of its own; these are the
 * pieces that show them on the inspection's screens:
 *
 *   - the problem screen's photos: one large, with Retake and Remove over it and
 *     "1 of 3", then the thumbnails with an "Add" tile and "3 of 6";
 *   - the strip they fold to while the note is being typed;
 *   - the thumbnails of a saved problem, folded on its card;
 *   - a photo field: one dashed "Take photo" tile, then the photo with × and
 *     what has become of it (saved on the phone, or waiting for signal).
 *
 * A photo is kept as bare base64, resized, in the draft: the draft lives on the
 * phone and the submission carries the photos in its body (the server files
 * them), so a check done with no signal still sends them once there is signal.
 */
import { useState } from 'react';
import { Image, Modal, ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { onCamera } from '../../ui/Scanner';
import { GlassWordButton, PhotoReview } from '../camera/PhotoCamera';
import { photoUri } from '../camera/library';
import { InspectIcon, useInk } from './parts';

export { photoUri };

/** How many photos one problem may carry. */
export const MAX_DEFECT_PHOTOS = 6;
/** A photo field holds one photo: the server files a field's answer as one file. */
export const MAX_FIELD_PHOTOS = 1;

type T = (key: string, options?: Record<string, unknown>) => string;

/* -- The problem screen's photos (s149). ------------------------------------------------ */

/** The big photo is this tall, as drawn. */
const FIGURE_HEIGHT = 230;

/**
 * The photos, first and big. Swiping the big one goes through them; a tap on a
 * thumbnail shows that one. With none yet, one large dashed tile to take one.
 */
export function ProblemPhotos({
    photos,
    needed,
    onAdd,
    onRetake,
    onRemove,
    t,
}: {
    photos: string[];
    /** The check, or how bad it is, needs a photo before the problem can be saved. */
    needed: boolean;
    onAdd: () => void;
    onRetake: (index: number) => void;
    onRemove: (index: number) => void;
    t: T;
}) {
    const ink = useInk();
    const [width, setWidth] = useState(0);
    const [shown, setShown] = useState(0);
    const [pager, setPager] = useState<ScrollView | null>(null);
    const count = photos.length;
    const index = Math.min(shown, Math.max(0, count - 1));
    const full = count >= MAX_DEFECT_PHOTOS;

    const show = (next: number) => {
        setShown(next);
        if (width > 0) pager?.scrollTo({ x: next * width, animated: true });
    };
    const onSwipe = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (width <= 0) return;
        const next = Math.round(event.nativeEvent.contentOffset.x / width);
        if (next !== shown) setShown(next);
    };

    if (!count) {
        return (
            <YStack
                height={FIGURE_HEIGHT}
                borderRadius={18}
                borderWidth={1.5}
                borderStyle="dashed"
                borderColor="$textMuted"
                alignItems="center"
                justifyContent="center"
                gap={10}
                onPress={onAdd}
                pressStyle={{ opacity: 0.7 }}
                accessibilityRole="button"
                accessibilityLabel={`${t('inspection.field.takePhoto')} ${t(needed ? 'inspection.defect.photoNeeded' : 'inspection.field.optionalParen')}`}
                testID="defect-add-photo"
            >
                <InspectIcon name="camera" size={28} strokeWidth={2.2} color={ink('textPrimary')} />
                <XStack alignItems="baseline" gap={6}>
                    <Body fontSize={16} lineHeight={21} fontWeight="800">
                        {t('inspection.field.takePhoto')}
                    </Body>
                    <Body fontSize={16} lineHeight={21} fontWeight="600" tone="secondary">
                        {t(needed ? 'inspection.defect.photoNeeded' : 'inspection.field.optionalParen')}
                    </Body>
                </XStack>
            </YStack>
        );
    }

    return (
        <YStack gap={14}>
            <View
                style={{ height: FIGURE_HEIGHT, borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: ink('border'), backgroundColor: ink('surface') }}
                onLayout={(event: LayoutChangeEvent) => setWidth(Math.round(event.nativeEvent.layout.width))}
                testID="defect-photos"
            >
                {width > 0 ? (
                    <ScrollView ref={setPager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onSwipe} scrollEventThrottle={16}>
                        {photos.map((photo, i) => (
                            <Image key={`${i}-${photo.length}`} source={{ uri: photoUri(photo) }} style={{ width, height: FIGURE_HEIGHT }} resizeMode="cover" accessibilityLabel={t('inspection.defect.photoOf', { index: i + 1, total: count })} testID={`defect-photo-${i + 1}`} />
                        ))}
                    </ScrollView>
                ) : null}
                <XStack position="absolute" left={10} top={10} alignItems="center" height={30} paddingHorizontal={10} borderRadius={15} backgroundColor={onCamera.glass} borderWidth={1} borderColor={onCamera.glassBorder} pointerEvents="none">
                    <Body fontSize={13} lineHeight={17} fontWeight="800" tabular color={onCamera.text}>
                        {t('photoCamera.countOf', { count: index + 1, total: count })}
                    </Body>
                </XStack>
                <XStack position="absolute" right={10} bottom={10} gap={8}>
                    <GlassWordButton icon="retry" label={t('photoCamera.review.retake')} onPress={() => onRetake(index)} testID="defect-photo-retake" />
                    <GlassWordButton icon="trash" label={t('photoCamera.review.remove')} onPress={() => onRemove(index)} testID="defect-photo-remove" />
                </XStack>
            </View>

            <XStack alignItems="center" gap={10} accessibilityRole="list" accessibilityLabel={t('photoCamera.trayLabel', { count, max: MAX_DEFECT_PHOTOS })}>
                <XStack flexShrink={1} alignItems="center" gap={10} flexWrap="wrap">
                    {photos.map((photo, i) => (
                        <YStack
                            key={`${i}-${photo.length}`}
                            width={60}
                            height={60}
                            borderRadius={12}
                            overflow="hidden"
                            borderWidth={i === index ? 2.5 : 1}
                            borderColor={i === index ? '$textPrimary' : '$border'}
                            backgroundColor="$surfaceRaised"
                            onPress={() => show(i)}
                            pressStyle={{ opacity: 0.8 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('photoCamera.photoLabel', { index: i + 1 })}
                            accessibilityState={{ selected: i === index }}
                            testID={`defect-thumb-${i + 1}`}
                        >
                            <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
                        </YStack>
                    ))}
                    {!full ? (
                        <YStack
                            width={60}
                            height={60}
                            borderRadius={12}
                            borderWidth={1.5}
                            borderStyle="dashed"
                            borderColor="$textMuted"
                            alignItems="center"
                            justifyContent="center"
                            gap={2}
                            onPress={onAdd}
                            pressStyle={{ opacity: 0.7 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('inspection.defect.addPhoto')}
                            testID="defect-add-photo"
                        >
                            <InspectIcon name="camera" size={20} strokeWidth={2.2} color={ink('textPrimary')} />
                            <Body fontSize={11} lineHeight={14} fontWeight="800">
                                {t('inspection.defect.add')}
                            </Body>
                        </YStack>
                    ) : null}
                </XStack>
                <Body marginLeft="auto" flexShrink={0} fontSize={13} lineHeight={17} fontWeight="700" tabular tone="secondary">
                    {t('photoCamera.countOf', { count, total: MAX_DEFECT_PHOTOS })}
                </Body>
            </XStack>
        </YStack>
    );
}

/** While the note is being typed, the photos fold to a strip of small ones, with a line of what the problem is. */
export function PhotoStrip({ photos, text, testID }: { photos: string[]; text: string; testID?: string }) {
    return (
        <XStack alignItems="center" gap={8} testID={testID}>
            {photos.map((photo, i) => (
                <YStack key={`${i}-${photo.length}`} width={40} height={40} borderRadius={10} overflow="hidden" borderWidth={1} borderColor="$border" backgroundColor="$surfaceRaised">
                    <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
                </YStack>
            ))}
            <Body flexShrink={1} fontSize={13} lineHeight={17} fontWeight="700" tabular tone="secondary" numberOfLines={1}>
                {text}
            </Body>
        </XStack>
    );
}

/** A saved problem's photos, folded on its card: 48 square. */
export function FoldedPhotos({ photos, testID }: { photos: string[]; testID?: string }) {
    if (!photos.length) return null;
    return (
        <XStack alignItems="center" gap={8} flexWrap="wrap" testID={testID}>
            {photos.map((photo, i) => (
                <YStack key={`${i}-${photo.length}`} width={48} height={48} borderRadius={10} overflow="hidden" borderWidth={1} borderColor="$border" backgroundColor="$surfaceRaised">
                    <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
                </YStack>
            ))}
        </XStack>
    );
}

/* -- A photo field (s150 A, B, E). ------------------------------------------------------- */

/** A 64 photo with × in its corner, or a clock while it waits for signal. */
function FieldThumb({ photo, waiting, label, removeLabel, onOpen, onRemove, testID }: { photo: string; waiting: boolean; label: string; removeLabel: string; onOpen: () => void; onRemove: () => void; testID?: string }) {
    const ink = useInk();
    return (
        <YStack width={64} height={64} flexShrink={0}>
            <YStack width={64} height={64} borderRadius={12} overflow="hidden" borderWidth={1} borderColor="$border" backgroundColor="$surfaceRaised" onPress={onOpen} pressStyle={{ opacity: 0.8 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
                <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
                {waiting ? (
                    <YStack position="absolute" right={4} bottom={4} width={20} height={20} borderRadius={10} alignItems="center" justifyContent="center" backgroundColor="$background">
                        <InspectIcon name="clock" size={12} strokeWidth={3} color={ink('textSecondary')} />
                    </YStack>
                ) : null}
            </YStack>
            {waiting ? null : (
                <YStack
                    position="absolute"
                    right={-8}
                    top={-8}
                    width={28}
                    height={28}
                    borderRadius={14}
                    alignItems="center"
                    justifyContent="center"
                    backgroundColor="$background"
                    borderWidth={1.5}
                    borderColor="$textMuted"
                    onPress={onRemove}
                    pressStyle={{ opacity: 0.6 }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={removeLabel}
                    testID={testID ? `${testID}-remove` : undefined}
                >
                    <InspectIcon name="close" size={12} strokeWidth={3.6} color={ink('textPrimary')} />
                </YStack>
            )}
        </YStack>
    );
}

/**
 * A photo field's control. Empty: one dashed "Take photo" tile that says when
 * it is optional. With its photo: the photo (a tap shows it big, with Retake and
 * Remove), a dashed tile to retake it, and where it is: "Saved on phone", or
 * waiting for signal.
 */
export function PhotoFieldControl({
    fieldId,
    photo,
    optional,
    offline,
    onTake,
    onRemove,
    t,
}: {
    fieldId: string;
    photo?: string;
    optional: boolean;
    /** No signal: the photo goes with the inspection once there is some. */
    offline: boolean;
    /** Opens the camera: for the first photo, or to take it again. */
    onTake: () => void;
    onRemove: () => void;
    t: T;
}) {
    const ink = useInk();
    const [viewing, setViewing] = useState(false);

    if (!photo) {
        return (
            <XStack
                alignItems="center"
                justifyContent="center"
                gap={10}
                height={64}
                borderRadius={14}
                borderWidth={1.5}
                borderStyle="dashed"
                borderColor="$textMuted"
                onPress={onTake}
                pressStyle={{ opacity: 0.7 }}
                accessibilityRole="button"
                accessibilityLabel={optional ? `${t('inspection.field.takePhoto')} ${t('inspection.field.optionalParen')}` : t('inspection.field.takePhoto')}
                testID={`field-photo-${fieldId}`}
            >
                <InspectIcon name="camera" size={22} strokeWidth={2.2} color={ink('textPrimary')} />
                <Body fontSize={16} lineHeight={21} fontWeight="800">
                    {t('inspection.field.takePhoto')}
                </Body>
                {optional ? (
                    <Body fontSize={16} lineHeight={21} fontWeight="600" tone="secondary">
                        {t('inspection.field.optionalParen')}
                    </Body>
                ) : null}
            </XStack>
        );
    }

    return (
        <>
            <XStack alignItems="center" gap={12} testID={`field-photos-${fieldId}`}>
                <FieldThumb
                    photo={photo}
                    waiting={offline}
                    label={t('photoCamera.photoLabel', { index: 1 })}
                    removeLabel={t('photoCamera.removeLabel', { index: 1 })}
                    onOpen={() => setViewing(true)}
                    onRemove={onRemove}
                    testID={`field-photo-thumb-${fieldId}`}
                />
                {offline ? null : (
                    <YStack
                        width={64}
                        height={64}
                        borderRadius={12}
                        flexShrink={0}
                        borderWidth={1.5}
                        borderStyle="dashed"
                        borderColor="$textMuted"
                        alignItems="center"
                        justifyContent="center"
                        gap={3}
                        onPress={onTake}
                        pressStyle={{ opacity: 0.7 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('inspection.field.retakePhoto')}
                        testID={`field-photo-${fieldId}`}
                    >
                        <InspectIcon name="camera" size={20} strokeWidth={2.2} color={ink('textPrimary')} />
                        <Body fontSize={11} lineHeight={14} fontWeight="800">
                            {t('inspection.field.retakePhoto')}
                        </Body>
                    </YStack>
                )}
                {offline ? (
                    <Body flexShrink={1} fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                        {t('photoCamera.waiting')}
                    </Body>
                ) : (
                    <YStack flexShrink={1} gap={2}>
                        <Body fontSize={14} lineHeight={18} fontWeight="800" tabular tone="success" numberOfLines={1}>
                            {t('inspection.checklist.photoCount', { count: 1 })}
                        </Body>
                        <Body fontSize={12} lineHeight={16} fontWeight="600" tone="secondary" numberOfLines={1}>
                            {t('inspection.checklist.savedOnPhone')}
                        </Body>
                    </YStack>
                )}
            </XStack>
            <Modal visible={viewing} animationType="fade" presentationStyle="overFullScreen" transparent statusBarTranslucent onRequestClose={() => setViewing(false)}>
                <PhotoReview
                    photo={photo}
                    index={0}
                    total={1}
                    backLabel={t('photoCamera.review.backToCheck')}
                    onBack={() => setViewing(false)}
                    onRetake={() => {
                        setViewing(false);
                        onTake();
                    }}
                    onRemove={() => {
                        setViewing(false);
                        onRemove();
                    }}
                />
            </Modal>
        </>
    );
}

/* -- Photos waiting for signal (s150 E). ------------------------------------------------- */

/** "5 photos saved on this phone": no signal, and the inspection can still be signed. */
export function PhotosWaitingNotice({ count, t, testID }: { count: number; t: T; testID?: string }) {
    const ink = useInk();
    if (count <= 0) return null;
    return (
        <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessible accessibilityRole="text" testID={testID}>
            <YStack width={44} height={44} borderRadius={22} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border">
                <InspectIcon name="noSignal" size={22} strokeWidth={2.2} color={ink('textSecondary')} />
            </YStack>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={19} lineHeight={24} fontWeight="800" letterSpacing={-0.19} tabular>
                    {t('inspection.photos.waitingTitle', { count })}
                </Body>
                <Body fontSize={14} lineHeight={19}>
                    {t('inspection.photos.waitingBody', { count })}
                </Body>
                <Body fontSize={14} lineHeight={19} tone="secondary">
                    {t('inspection.photos.waitingNext')}
                </Body>
            </YStack>
        </XStack>
    );
}
