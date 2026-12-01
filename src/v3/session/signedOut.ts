/**
 * Signed out, idea A (s191): when the server refuses the driver's session, the app
 * keeps everything on the phone, remembers why (the reason code the server sends
 * with the 401 / 403) and where the driver was, and says so instead of dropping
 * to the sign-in screen without a word. Signing in again as the same driver sends
 * the kept work and opens where they were.
 *
 * Kept on the phone so it survives the app being closed in between.
 */
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON, remove } from '../api/storage';
import { mutationQueue } from '../api/queue';
import { orderStore } from '../data/orderStore';
import { trackingNumberOf } from '../data/accessors';

export type SignOutReason = 'password_changed' | 'removed_from_organization' | 'account_deleted' | 'account_deactivated' | 'session_expired' | 'signed_in_elsewhere';

const REASONS: SignOutReason[] = ['password_changed', 'removed_from_organization', 'account_deleted', 'account_deactivated', 'session_expired', 'signed_in_elsewhere'];

export interface SignOutNotice {
    reason?: SignOutReason;
    /** ISO time it happened. */
    at: string;
    driverId?: string;
    /** The number or email they sign in with, to say whose session ended. */
    identity?: string;
    organizationName?: string;
    /** The order they had open, to go back to after signing in. */
    orderId?: string;
    /** "Waypoint 3 · Harbour View Pharmacy" or the order's number, for the screen. */
    where?: string;
}

const KEY = 'session.signedOut';
let notice: SignOutNotice | null = readJSON<SignOutNotice | null>(KEY, null);
const listeners = new Set<() => void>();

function publish() {
    for (const listener of listeners) listener();
}

export function asReason(code: unknown): SignOutReason | undefined {
    return typeof code === 'string' && (REASONS as string[]).includes(code) ? (code as SignOutReason) : undefined;
}

export function recordSignOut(next: SignOutNotice) {
    notice = next;
    writeJSON(KEY, next);
    publish();
}

export function clearSignOut() {
    notice = null;
    remove(KEY);
    publish();
}

export function currentSignOut(): SignOutNotice | null {
    return notice;
}

export function useSignOutNotice(): SignOutNotice | null {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        () => notice,
        () => notice
    );
}

/** Work this driver left on the phone, waiting to be sent after they sign in. */
export function keptCount(driverId?: string): number {
    const { items } = mutationQueue.snapshot();
    return items.filter((item) => !driverId || item.ownerId === undefined || item.ownerId === driverId).length;
}

/** "A different account": what the last driver left behind goes, after the driver said yes. */
export function discardKeptWork(driverId?: string) {
    if (!driverId) return;
    for (const item of mutationQueue.snapshot().items) {
        if (item.ownerId === driverId) mutationQueue.discard(item.id);
    }
}

/** The order's number as the driver knows it, for "You were at …". */
export function whereOf(orderId?: string): string | undefined {
    if (!orderId) return undefined;
    try {
        return trackingNumberOf(orderStore.get(orderId)) ?? orderId;
    } catch {
        return orderId;
    }
}
