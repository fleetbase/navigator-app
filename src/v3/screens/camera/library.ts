/**
 * Photos from the phone's library, for the photo camera's "Library" button and
 * for a phone whose camera cannot be used.
 *
 * The system picker is used, so the app only ever sees the photos the driver
 * chose, and asks for no permission to do it. Each comes back resized as the
 * camera's own shots are (1600 on its long side, JPEG at 70) and as bare base64.
 */
import type { ImageLibraryOptions } from 'react-native-image-picker';

/* The native module loads only when the library is asked for. */
const picker = () => require('react-native-image-picker') as typeof import('react-native-image-picker');

export type LibraryOutcome = { kind: 'picked'; photos: string[] } | { kind: 'cancelled' } | { kind: 'failed'; message?: string };

/** Up to `limit` photos from the library. */
export async function pickFromLibrary(limit: number): Promise<LibraryOutcome> {
    if (limit <= 0) return { kind: 'cancelled' };
    const options: ImageLibraryOptions = { mediaType: 'photo', includeBase64: true, maxWidth: 1600, maxHeight: 1600, quality: 0.7, selectionLimit: limit };
    try {
        const response = await picker().launchImageLibrary(options);
        if (!response || response.didCancel) return { kind: 'cancelled' };
        if (response.errorCode) return { kind: 'failed', message: response.errorMessage };
        // Line breaks are taken out: the server decodes the base64 strictly.
        const photos = (response.assets ?? []).map((asset) => (asset.base64 ?? '').replace(/\s+/g, '')).filter(Boolean).slice(0, limit);
        return photos.length ? { kind: 'picked', photos } : { kind: 'cancelled' };
    } catch (error) {
        return { kind: 'failed', message: error instanceof Error ? error.message : undefined };
    }
}

/** A photo as an image source: bare base64 (or a data or file URI, kept as it is). */
export const photoUri = (photo: string) => (photo.startsWith('data:') || photo.startsWith('file:') ? photo : `data:image/jpeg;base64,${photo}`);
