/**
 * Links into the app (design s192): a push, a link from dispatch or a QR code
 * that names an order, a chat or an offer.
 *
 *   {scheme}://order/{order_id}            also orders/{id}
 *   {scheme}://chat/{chat_channel_id}      also conversation/{id}
 *   {scheme}://offer/{order_id}?expires_at=ISO
 *   https://{brand link domain}/[navigator/]order|chat|offer/{id}   (universal / app links)
 *
 * Optional query: `org` (the organisation's name, for the card shown above
 * sign-in) and `expires_at` (an offer's countdown). `{scheme}://configure` is the
 * Console's server link, handled elsewhere.
 *
 * Opening goes through the same functions a tapped push uses (openOrder,
 * openConversation, and the incoming-offer overlay), and is held until the
 * driver's tabs exist — so a link opened signed out lands there after sign-in.
 */
import { useSyncExternalStore } from 'react';
import { openConversation, openHome, openOrder } from '../navigation/navigationRef';
import { noteOfferPing } from '../realtime/offerSignals';
import { parsePush, type PushNotificationLike } from '../realtime/push';

export type AppLinkKind = 'order' | 'chat' | 'offer';

export interface AppLink {
    kind: AppLinkKind;
    id: string;
    organizationName?: string;
    /** Offers: when it closes. */
    expiresAt?: string;
}

const KIND_OF: Record<string, AppLinkKind> = { order: 'order', orders: 'order', chat: 'chat', chats: 'chat', conversation: 'chat', offer: 'offer', offers: 'offer' };

function decode(value: string): string {
    try {
        return decodeURIComponent(value.replace(/\+/g, ' '));
    } catch {
        return value;
    }
}

function queryOf(input: string): Record<string, string> {
    const params: Record<string, string> = {};
    const start = input.indexOf('?');
    if (start === -1) return params;
    const end = input.indexOf('#', start);
    for (const pair of input.slice(start + 1, end === -1 ? undefined : end).split('&')) {
        const eq = pair.indexOf('=');
        if (eq > 0) params[decode(pair.slice(0, eq))] = decode(pair.slice(eq + 1));
    }
    return params;
}

/** Ids are public ids or uuids: letters, digits, `_` and `-`. Anything else is not a link to follow. */
const ID = /^[A-Za-z0-9_-]{3,80}$/;

export function parseAppLink(url: unknown): AppLink | null {
    if (typeof url !== 'string') return null;
    const trimmed = url.trim();
    const match = /^([a-z][a-z0-9+.-]*):\/\/([^?#]*)/i.exec(trimmed);
    if (!match) return null;
    const scheme = match[1].toLowerCase();
    let segments = match[2].split('/').filter(Boolean).map(decode);
    // https://host/... — the host is the first segment; a custom scheme's first segment is the kind.
    if (scheme === 'http' || scheme === 'https') segments = segments.slice(1);
    if (segments[0]?.toLowerCase() === 'navigator') segments = segments.slice(1);
    const kind = KIND_OF[segments[0]?.toLowerCase() ?? ''];
    const id = segments[1];
    if (!kind || !id || !ID.test(id)) return null;
    const query = queryOf(trimmed);
    return {
        kind,
        id,
        organizationName: query.org || query.organization || undefined,
        expiresAt: query.expires_at || query.expires || undefined,
    };
}

/** A tapped push restated as the link it stands for (order, chat or offer), or null. */
export function linkFromPush(notification: PushNotificationLike): AppLink | null {
    const push = parsePush(notification);
    const payload = (notification?.payload ?? {}) as Record<string, unknown>;
    const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
    if (push.type === 'order_ping' && typeof data.id === 'string') return { kind: 'offer', id: data.id, expiresAt: typeof data.expires_at === 'string' ? data.expires_at : undefined };
    if (push.channelId) return { kind: 'chat', id: push.channelId };
    if (push.orderId && push.type !== 'order_unassigned') return { kind: 'order', id: push.orderId };
    return null;
}

export function offerClosed(link: AppLink, now = Date.now()): boolean {
    return link.kind === 'offer' && !!link.expiresAt && Date.parse(link.expiresAt) <= now;
}

/** Goes there, now or once the driver's tabs are up. A closed offer lands on Home, where open offers are. */
export function openAppLink(link: AppLink): void {
    if (link.kind === 'order') openOrder(link.id);
    else if (link.kind === 'chat') openConversation(link.id);
    else if (offerClosed(link)) openHome();
    else {
        openHome();
        noteOfferPing(link.id);
    }
}

/* -- The link waiting on sign-in ------------------------------------------------------------------ */

let pending: AppLink | null = null;
const listeners = new Set<() => void>();

export function setPendingLink(link: AppLink | null) {
    pending = link;
    for (const listener of listeners) listener();
}

export function takePendingLink(): AppLink | null {
    const link = pending;
    setPendingLink(null);
    return link;
}

export function usePendingLink(): AppLink | null {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        () => pending,
        () => pending
    );
}
