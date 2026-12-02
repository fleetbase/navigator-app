/**
 * Keeping the chat list to live work (design s269 "Finished orders" + s268's swipe).
 *
 *   - **Finished**: a chat about an order that is done (completed, failed or
 *     canceled), told by the server stamping the channel (`meta.finished_at` /
 *     `order_status`, FleetOps `OrderChat::markFinished`), by the order's chat
 *     being closed, by the order in the app's store, or, for older chats the
 *     server never stamped, by the order thread being quiet for a week. Finished
 *     chats leave the main list for "Finished orders"; one with unread messages
 *     stays on the main list until it is read.
 *   - **Hidden**: a chat the driver swiped away. It is hidden as of that moment:
 *     anything said in it afterwards brings it back. Kept on this phone.
 *
 * Group chats and chats that are not about an order are never "finished".
 */
import { useSyncExternalStore } from 'react';
import { readJSON, writeJSON } from '../api/storage';
import { orderStore } from './orderStore';
import { isFinishedStatus, isOrderFinished } from './orderStatus';
import { channelOrderId, isChannelClosed, type ChatChannelRecord } from './useChat';

const KEY = 'chat.hidden';
/** An order thread with nothing said for this long is treated as finished. */
const QUIET_MS = 7 * 24 * 60 * 60 * 1000;

type Hidden = Record<string, string>;

let hidden: Hidden = readJSON<Hidden>(KEY, {});
const listeners = new Set<() => void>();

function save(next: Hidden): void {
    hidden = next;
    writeJSON(KEY, hidden);
    listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

/** The chats this phone has hidden, and when. Re-renders on change. */
export function useHiddenChats(): Hidden {
    return useSyncExternalStore(subscribe, () => hidden, () => hidden);
}

export function hideChats(ids: string[]): void {
    if (!ids.length) return;
    const at = new Date().toISOString();
    save({ ...hidden, ...Object.fromEntries(ids.map((id) => [id, at])) });
}

export function unhideChats(ids: string[]): void {
    if (!ids.some((id) => id in hidden)) return;
    const next = { ...hidden };
    for (const id of ids) delete next[id];
    save(next);
}

/** When the chat last saw anything: its last message, else the channel's own change. */
export function lastActivity(channel: ChatChannelRecord): number {
    const when = channel.last_message?.created_at ?? channel.updated_at ?? channel.created_at;
    const ms = when ? Date.parse(when) : NaN;
    return Number.isFinite(ms) ? ms : 0;
}

/** Hidden, and nothing said since it was hidden. */
export function isHidden(channel: ChatChannelRecord, list: Hidden = hidden): boolean {
    const at = list[channel.id];
    if (!at) return false;
    return lastActivity(channel) <= Date.parse(at);
}

function storeOrder(id: string) {
    return orderStore.get(id) ?? orderStore.all().find((order) => (order as { public_id?: string }).public_id === id || order.id === id);
}

/** About an order that is done, or an order thread quiet for a week. */
export function isFinishedChat(channel: ChatChannelRecord, now = Date.now()): boolean {
    const orderId = channelOrderId(channel);
    if (!orderId) return false;
    const meta = channel.meta ?? {};
    if (typeof meta.finished_at === 'string' && meta.finished_at) return true;
    if (typeof meta.order_status === 'string' && isFinishedStatus(meta.order_status)) return true;
    if (isChannelClosed(channel)) return true;
    const order = storeOrder(orderId);
    if (order) return isOrderFinished(order);
    const last = lastActivity(channel);
    return last > 0 && now - last > QUIET_MS;
}

/** Off the main list into "Finished orders": finished, and nothing unread. */
export function isShelved(channel: ChatChannelRecord, now = Date.now()): boolean {
    return isFinishedChat(channel, now) && !(Number(channel.unread_count) > 0);
}
