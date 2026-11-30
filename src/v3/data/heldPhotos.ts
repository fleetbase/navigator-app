/**
 * The photos a driver has taken as proof for a step, kept on the phone until
 * they are sent (or kept by the app to send) and the step's proof is recorded.
 *
 * The camera's close button says "your photos are kept" and means it: closing
 * the camera to check the order, or the app being killed, does not lose a shot
 * already taken. Kept against the order and the step they are proof for, as the
 * scans are (data/heldScans), and read back when the camera opens again.
 *
 * A photo is bare base64, resized (about 1600 on its long side), so a step's
 * few photos are a few hundred kilobytes each. Kept for a shift, no longer.
 */
import { readJSON, writeJSON } from '../api/storage';

interface Entry {
    at: number;
    photos: string[];
}

const STORAGE_KEY = 'data.heldPhotos';
/** A shift, roughly: photos older than this belong to a job that is long over. */
const KEEP_MS = 12 * 60 * 60 * 1000;

function load(): Record<string, Entry> {
    try {
        const value = readJSON<unknown>(STORAGE_KEY, {});
        const sound: Record<string, Entry> = {};
        if (!value || typeof value !== 'object' || Array.isArray(value)) return sound;
        for (const key of Object.keys(value as object)) {
            const entry = (value as Record<string, unknown>)[key] as Partial<Entry> | null | undefined;
            if (!entry || typeof entry !== 'object' || typeof entry.at !== 'number' || !Array.isArray(entry.photos)) continue;
            const photos = entry.photos.filter((photo): photo is string => typeof photo === 'string' && photo.length > 0);
            if (photos.length) sound[key] = { at: entry.at, photos };
        }
        return sound;
    } catch {
        return {};
    }
}

let store: Record<string, Entry> | null = null;
/** Read from the phone the first time it is wanted, not when the app starts. */
function current(): Record<string, Entry> {
    if (!store) store = load();
    return store;
}

const keyOf = (orderId: string, activityCode: string, subjectId?: string) => `${orderId}::${activityCode}${subjectId ? `::${subjectId}` : ''}`;

/** The photos kept for this step of this order, if any are recent enough to stand. */
export function heldPhotosFor(orderId?: string, activityCode?: string, subjectId?: string, now: number = Date.now()): string[] {
    if (!orderId || !activityCode) return [];
    const entry = current()[keyOf(orderId, activityCode, subjectId)];
    if (!entry || now - entry.at > KEEP_MS) return [];
    return entry.photos;
}

/** Keeps the step's photos as they now are. Others that have gone stale are dropped on the way. */
export function keepHeldPhotos(orderId: string | undefined, activityCode: string | undefined, photos: string[], subjectId?: string, now: number = Date.now()): void {
    if (!orderId || !activityCode) return;
    const was = current();
    const next: Record<string, Entry> = {};
    for (const key of Object.keys(was)) {
        if (now - (was[key]?.at ?? 0) <= KEEP_MS) next[key] = was[key];
    }
    const key = keyOf(orderId, activityCode, subjectId);
    if (photos.length) next[key] = { at: now, photos };
    else delete next[key];
    store = next;
    writeJSON(STORAGE_KEY, store);
}

/** The step's proof has been recorded: its photos are spent. */
export function clearHeldPhotos(orderId?: string, activityCode?: string, subjectId?: string): void {
    if (!orderId || !activityCode) return;
    const was = current();
    const key = keyOf(orderId, activityCode, subjectId);
    if (!(key in was)) return;
    const next = { ...was };
    delete next[key];
    store = next;
    writeJSON(STORAGE_KEY, store);
}

/** Resets between tests; not used by the app. */
export function resetHeldPhotos(): void {
    store = {};
    writeJSON(STORAGE_KEY, store);
}
