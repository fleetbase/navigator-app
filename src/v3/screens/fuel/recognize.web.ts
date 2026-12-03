/**
 * The web build reads no text: the receipt camera goes straight to "type it
 * in". See recognize.ts for the phone.
 */
export const canReadText = false;

export function toLines(elements: { text: string }[]): string[] {
    return elements.map((e) => e.text).filter(Boolean);
}

export async function readTextFile(_path: string): Promise<string[] | null> {
    return null;
}

export async function readTextBase64(_base64: string): Promise<string[] | null> {
    return null;
}

export function dropFile(_path: string): void {}
