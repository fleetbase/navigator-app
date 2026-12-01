/**
 * The phone's own text recognition, for reading a fuel receipt with no signal:
 * Apple's Vision on iOS, Google's ML Kit on Android, through
 * `@dariyd/react-native-text-recognition` (a TurboModule, so it runs under the
 * new architecture as it is). Nothing leaves the phone.
 *
 * The native module is loaded only when a receipt is read, and any failure
 * (not linked, not supported, the picture unreadable) comes back as `null`:
 * the scan screen then offers "Type it in", never an error to work around.
 *
 * Recognition answers in observations (a run of words each), not printed
 * lines, and a receipt's "TOTAL" and its "£78.40" are often two observations
 * side by side. They are put back into lines here: top to bottom, and side by
 * side when their middles are level.
 */
import RNFS from 'react-native-fs';

type Recognizer = typeof import('@dariyd/react-native-text-recognition');

interface Element {
    text: string;
    boundingBox?: { x: number; y: number; width: number; height: number };
}

let recognizer: Recognizer | null | undefined;
function load(): Recognizer | null {
    if (recognizer !== undefined) return recognizer;
    try {
        recognizer = require('@dariyd/react-native-text-recognition') as Recognizer;
    } catch (error) {
        console.warn('[fuel] text recognition is not available:', error);
        recognizer = null;
    }
    return recognizer;
}

/** Whether this build can read text at all (the web build cannot). */
export const canReadText = true;

const asFileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

/** Observations back into printed lines. */
export function toLines(elements: Element[]): string[] {
    const boxed = elements.filter((e) => e.text?.trim() && e.boundingBox);
    if (!boxed.length) return elements.map((e) => e.text).filter(Boolean);
    const sorted = [...boxed].sort((a, b) => a.boundingBox!.y + a.boundingBox!.height / 2 - (b.boundingBox!.y + b.boundingBox!.height / 2));
    const rows: Element[][] = [];
    for (const element of sorted) {
        const box = element.boundingBox!;
        const middle = box.y + box.height / 2;
        const row = rows[rows.length - 1];
        const last = row?.[row.length - 1]?.boundingBox;
        if (row && last && Math.abs(last.y + last.height / 2 - middle) < Math.min(last.height, box.height) * 0.6) row.push(element);
        else rows.push([element]);
    }
    return rows.map((row) =>
        row
            .sort((a, b) => a.boundingBox!.x - b.boundingBox!.x)
            .map((e) => e.text.trim())
            .join(' ')
    );
}

/** The lines of text in a picture file, or null when it could not be read. */
export async function readTextFile(path: string): Promise<string[] | null> {
    const module = load();
    if (!module?.recognizeText) return null;
    try {
        const result = await module.recognizeText(asFileUri(path), { recognitionLevel: 'line' });
        if (!result || result.error || !result.success) return null;
        const elements = (result.pages ?? []).flatMap((page) => page.elements ?? []) as Element[];
        const lines = toLines(elements);
        return lines.length ? lines : (result.fullText ?? '').split(/\n+/).filter(Boolean);
    } catch (error) {
        console.warn('[fuel] could not read the receipt:', error);
        return null;
    }
}

/** The lines of text in a photo kept as bare base64 (the camera's and the library's). */
export async function readTextBase64(base64: string): Promise<string[] | null> {
    const path = `${RNFS.CachesDirectoryPath}/fuel-receipt-${Date.now()}.jpg`;
    try {
        await RNFS.writeFile(path, base64, 'base64');
        return await readTextFile(path);
    } catch (error) {
        console.warn('[fuel] could not keep the receipt to read it:', error);
        return null;
    } finally {
        RNFS.unlink(path).catch(() => undefined);
    }
}

/** A picture file is done with (a snapshot taken only to be read). */
export function dropFile(path: string): void {
    RNFS.unlink(path.replace(/^file:\/\//, '')).catch(() => undefined);
}
