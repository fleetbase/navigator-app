/**
 * Photos for an inspection: a problem's photos and a photo field's.
 *
 * Taken with the phone's own camera (react-native-image-picker), as the
 * documents and chat screens already do, not with the ported v2 camera in a
 * modal: that one held its shots until its own "Done" was pressed, so closing
 * it with the close button (the obvious way out) threw them away, a photo
 * picked from its gallery came back without its bytes and was dropped, and its
 * "captured" toast was drawn under the modal where nobody saw it. The system
 * camera returns one shot or a cancel, asks for the permission itself, and is
 * there on every phone.
 *
 * A photo is kept as bare base64, resized: the draft lives on the phone and the
 * submission carries the photos in its body (the server files them), so a
 * check done with no signal still sends them once there is signal.
 */
import { Image, Linking, PermissionsAndroid, Platform } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { InspectIcon, useInk } from './parts';

/* The native module loads only when a photo is asked for. */
const picker = () => require('react-native-image-picker') as typeof import('react-native-image-picker');

const PHOTO_OPTIONS = { mediaType: 'photo' as const, includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.7 as const };

/** How many photos one problem may carry. */
export const MAX_DEFECT_PHOTOS = 6;

export type PhotoOutcome = { kind: 'taken'; photo: string } | { kind: 'cancelled' } | { kind: 'denied' } | { kind: 'failed' };

/** A photo as an image source: bare base64 (or a data or file URI, kept as it is). */
export const photoUri = (photo: string) => (photo.startsWith('data:') || photo.startsWith('file:') ? photo : `data:image/jpeg;base64,${photo}`);

/**
 * One photo from the back camera. Where the phone has no camera (a simulator),
 * the photo library instead, so the flow can still be walked through.
 */
export async function takePhoto(): Promise<PhotoOutcome> {
    try {
        // The manifest declares CAMERA (for the scanner), and Android then refuses the system camera until it is granted.
        if (Platform.OS === 'android') {
            const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
            if (granted !== PermissionsAndroid.RESULTS.GRANTED) return { kind: 'denied' };
        }
        let response = await picker().launchCamera({ ...PHOTO_OPTIONS, saveToPhotos: false, cameraType: 'back' });
        if (response?.errorCode === 'camera_unavailable') response = await picker().launchImageLibrary({ ...PHOTO_OPTIONS, selectionLimit: 1 });
        if (!response || response.didCancel) return { kind: 'cancelled' };
        if (response.errorCode === 'permission') return { kind: 'denied' };
        if (response.errorCode) return { kind: 'failed' };
        // Line breaks are taken out: the server decodes the base64 strictly.
        const photo = (response.assets?.[0]?.base64 ?? '').replace(/\s+/g, '');
        return photo ? { kind: 'taken', photo } : { kind: 'failed' };
    } catch {
        return { kind: 'failed' };
    }
}

export const openPhoneSettings = () => void Linking.openSettings().catch(() => undefined);

/** A photo taken, with a round "remove" in its corner. */
export function PhotoThumb({ photo, width, height, label, removeLabel, onRemove, testID }: { photo: string; width: number; height: number; label: string; removeLabel: string; onRemove?: () => void; testID?: string }) {
    const ink = useInk();
    return (
        <YStack width={width} height={height} testID={testID}>
            <Image source={{ uri: photoUri(photo) }} style={{ width, height, borderRadius: 14 }} resizeMode="cover" accessibilityLabel={label} />
            {onRemove ? (
                <YStack
                    position="absolute"
                    top={6}
                    right={6}
                    width={30}
                    height={30}
                    borderRadius={15}
                    alignItems="center"
                    justifyContent="center"
                    backgroundColor="$surface"
                    borderWidth={1}
                    borderColor="$border"
                    onPress={onRemove}
                    pressStyle={{ opacity: 0.6 }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={removeLabel}
                    testID={testID ? `${testID}-remove` : undefined}
                >
                    <InspectIcon name="close" size={14} strokeWidth={2.8} color={ink('textPrimary')} />
                </YStack>
            ) : null}
        </YStack>
    );
}

/** Why a photo could not be taken, calmly, with the way to the camera permission when that is why. */
export function PhotoNotice({ kind, t, testID }: { kind: 'denied' | 'failed'; t: (key: string) => string; testID?: string }) {
    return (
        <XStack alignItems="center" justifyContent="space-between" gap={12} paddingVertical={10} paddingHorizontal={12} borderRadius={12} backgroundColor="$surfaceRaised" testID={testID}>
            <Body flex={1} fontSize={13} lineHeight={18} tone="secondary">
                {kind === 'denied' ? t('inspection.photo.noCamera') : t('inspection.photo.failed')}
            </Body>
            {kind === 'denied' ? (
                <Body fontSize={13} lineHeight={18} fontWeight="800" tone="brand" paddingVertical={6} onPress={openPhoneSettings} accessibilityRole="button" testID={testID ? `${testID}-settings` : undefined}>
                    {t('inspection.photo.openSettings')}
                </Body>
            ) : null}
        </XStack>
    );
}
