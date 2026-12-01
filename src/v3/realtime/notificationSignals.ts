/**
 * "The driver's notification list moved — ask again."
 *
 * Every non-chat event the app hears (socket or push) may have left a row in
 * the driver's notifications (`GET drivers/{id}/notifications`), and the server
 * also says so outright with `driver.notification`, carrying the new unread
 * count. One counter, read with useSyncExternalStore like liveRefresh, so the
 * bell on Home and Me › Activity refetch together.
 */
import { useSyncExternalStore } from 'react';

let revision = 0;
/** The unread count the last `driver.notification` event carried, until the list is read again. */
let unreadHint: number | null = null;
const listeners = new Set<() => void>();

export function bumpNotificationsRefresh(unread?: number | null): void {
    revision += 1;
    if (typeof unread === 'number' && Number.isFinite(unread)) unreadHint = Math.max(0, Math.round(unread));
    for (const listener of listeners) listener();
}

export function notificationsUnreadHint(): number | null {
    return unreadHint;
}

/** The list was read: its own count is the truth from here. */
export function clearNotificationsUnreadHint(): void {
    unreadHint = null;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const read = () => revision;

export function useNotificationsRefresh(): number {
    return useSyncExternalStore(subscribe, read, read);
}
