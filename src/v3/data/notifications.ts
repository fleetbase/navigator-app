/**
 * The driver's notifications: everything dispatch and the system sent except
 * chat (design section AI — the bell on Home, s175, and Me › Activity, s177).
 *
 * The list lives on the server (`GET drivers/{id}/notifications`, FleetOps
 * 0.7.4), so read and cleared agree across phones. One store for the session:
 * the bell, the list and Activity all read it, and it refetches when the
 * socket or a push says something arrived (`useNotificationsRefresh`).
 *
 * Offline it opens on the last list the phone kept, with when that was.
 * Marking read and clearing change the list at once and go through the
 * adapter, which queues them without signal; until the server's own list
 * agrees, the phone's change is laid over what it returns, so a refetch never
 * brings back a row the driver cleared.
 */
import { useSyncExternalStore } from 'react';
import type { NavigatorAdapter } from '../api/NavigatorAdapter';
import { cachedGet, peekCacheEntry, putCache } from './responseCache';
import { clearNotificationsUnreadHint, notificationsUnreadHint } from '../realtime/notificationSignals';

export type NotificationKind = 'order' | 'issue' | 'document' | 'shift' | 'message' | 'money' | 'vehicle' | 'other';

/** Where opening a row goes. */
export type NotificationScreen = 'order' | 'issue' | 'documents' | 'shifts' | 'message' | 'vehicle' | 'money';

export interface NotificationSubject {
    type: string;
    id: string;
    /** The tracking number, the issue's heading, the document's name. */
    label?: string;
    /** "Poole Hospital → Stoborough Surgery", or the vehicle. */
    detail?: string;
}

export interface NotificationItem {
    id: string;
    kind: NotificationKind;
    /** The notification's own type: `order_assigned`, `issue_updated`, … */
    event?: string;
    title?: string;
    body?: string;
    subject?: NotificationSubject;
    link?: { screen: NotificationScreen | string; id?: string | null } | null;
    /** False for a row about an order that is no longer the driver's: it reads, it does not open. */
    openable: boolean;
    meta: Record<string, unknown>;
    read: boolean;
    createdAt?: string;
}

export interface NotificationsSnapshot {
    /** Null until a list has been read (or kept from before). */
    items: NotificationItem[] | null;
    unread: number;
    unreadByKind: Partial<Record<NotificationKind, number>>;
    /** When the list shown was read from the server (ms). */
    asOf: number | null;
    status: 'idle' | 'loading' | 'ready' | 'error';
}

export const NOTIFICATION_KINDS: NotificationKind[] = ['order', 'issue', 'document', 'shift', 'message', 'money', 'vehicle', 'other'];

const LIMIT = 100;
const PARAMS = { limit: LIMIT };

const pathFor = (driverId: string) => `drivers/${driverId}/notifications`;

/* -- Reading the server's answer. ----------------------------------------------------- */

function str(value: unknown): string | undefined {
    return typeof value === 'string' && value ? value : undefined;
}

function toItem(raw: unknown): NotificationItem | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const id = str(r.id);
    if (!id) return null;
    const kind = (NOTIFICATION_KINDS as string[]).includes(r.kind as string) ? (r.kind as NotificationKind) : 'other';
    const subject = r.subject && typeof r.subject === 'object' ? (r.subject as Record<string, unknown>) : null;
    const link = r.link && typeof r.link === 'object' ? (r.link as Record<string, unknown>) : null;
    return {
        id,
        kind,
        event: str(r.event),
        title: str(r.title),
        body: str(r.body),
        subject: subject && str(subject.id) ? { type: str(subject.type) ?? kind, id: str(subject.id) as string, label: str(subject.label), detail: str(subject.detail) } : undefined,
        link: link && str(link.screen) ? { screen: str(link.screen) as string, id: str(link.id) ?? null } : null,
        openable: r.openable !== false && !!link,
        meta: r.meta && typeof r.meta === 'object' && !Array.isArray(r.meta) ? (r.meta as Record<string, unknown>) : {},
        read: r.read === true || !!r.read_at,
        createdAt: str(r.created_at),
    };
}

interface ServerList {
    items: NotificationItem[];
    unread: number;
    unreadByKind: Partial<Record<NotificationKind, number>>;
}

function readList(raw: unknown): ServerList | null {
    if (!raw || typeof raw !== 'object') return null;
    const body = raw as { data?: unknown; meta?: Record<string, unknown> };
    if (!Array.isArray(body.data)) return null;
    const items = body.data.map(toItem).filter((item): item is NotificationItem => !!item);
    const meta = body.meta ?? {};
    const byKind: Partial<Record<NotificationKind, number>> = {};
    if (meta.unread_by_kind && typeof meta.unread_by_kind === 'object') {
        for (const [kind, n] of Object.entries(meta.unread_by_kind as Record<string, unknown>)) if (typeof n === 'number') byKind[kind as NotificationKind] = n;
    }
    const unread = typeof meta.unread === 'number' ? meta.unread : items.filter((item) => !item.read).length;
    return { items, unread, unreadByKind: byKind };
}

/* -- The store. -------------------------------------------------------------------------- */

interface Session {
    adapter: NavigatorAdapter;
    driverId: string;
}

let session: Session | null = null;
let server: ServerList | null = null;
let asOf: number | null = null;
let status: NotificationsSnapshot['status'] = 'idle';
/** The phone's own changes not yet seen in the server's list. */
const localRead = new Set<string>();
const localUnread = new Set<string>();
const localCleared = new Set<string>();

let snapshot: NotificationsSnapshot = { items: null, unread: 0, unreadByKind: {}, asOf: null, status: 'idle' };
const listeners = new Set<() => void>();

function rebuild(): void {
    if (!server) {
        const hint = notificationsUnreadHint();
        snapshot = { items: null, unread: hint ?? 0, unreadByKind: {}, asOf, status };
    } else {
        const items = server.items
            .filter((item) => !localCleared.has(item.id))
            .map((item) => (localRead.has(item.id) && !item.read ? { ...item, read: true } : localUnread.has(item.id) && item.read ? { ...item, read: false } : item));
        // Unread rows beyond the page the phone holds still count.
        const unreadInPage = server.items.filter((item) => !item.read).length;
        const beyond = Math.max(0, server.unread - unreadInPage);
        const byKind: Partial<Record<NotificationKind, number>> = {};
        for (const item of items) if (!item.read) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
        const unread = items.filter((item) => !item.read).length + beyond;
        snapshot = { items, unread, unreadByKind: byKind, asOf, status };
    }
    for (const listener of listeners) listener();
}

/** Called by the session watcher: who the list is for. A new driver starts again. */
export function setNotificationsSession(next: Session | null): void {
    const changed = session?.driverId !== next?.driverId;
    session = next;
    if (!changed) return;
    server = null;
    asOf = null;
    status = 'idle';
    localRead.clear();
    localUnread.clear();
    localCleared.clear();
    if (next) {
        // The last list this phone read opens the screen, offline included.
        const kept = peekCacheEntry(pathFor(next.driverId), PARAMS);
        const list = kept ? readList(kept.value) : null;
        if (list && kept) {
            server = list;
            asOf = kept.at;
            status = 'ready';
        }
    }
    rebuild();
}

let inflight: Promise<void> | null = null;

/** Reads the list again. Concurrent calls share one request. */
export function refreshNotifications(): Promise<void> {
    const current = session;
    if (!current) return Promise.resolve();
    if (inflight) return inflight;
    status = server ? 'ready' : 'loading';
    if (!server) rebuild();
    inflight = cachedGet(current.adapter, pathFor(current.driverId), PARAMS)
        .then((raw) => {
            if (session?.driverId !== current.driverId) return;
            const list = readList(raw);
            if (!list) return;
            server = list;
            asOf = Date.now();
            status = 'ready';
            clearNotificationsUnreadHint();
            // What the server now agrees with no longer needs laying over it.
            const byId = new Map(list.items.map((item) => [item.id, item]));
            for (const id of [...localRead]) if (!byId.has(id) || byId.get(id)?.read) localRead.delete(id);
            for (const id of [...localUnread]) if (!byId.has(id) || !byId.get(id)?.read) localUnread.delete(id);
            for (const id of [...localCleared]) if (!byId.has(id)) localCleared.delete(id);
        })
        .catch(() => {
            // No answer: the list as last read stays, with its time.
            if (!server) status = 'error';
        })
        .finally(() => {
            inflight = null;
            rebuild();
        });
    return inflight;
}

/** Keeps the phone's change in the kept list too, so a cold start offline opens on it. */
function persistOverlay(): void {
    if (!session || !server) return;
    const items = server.items
        .filter((item) => !localCleared.has(item.id))
        .map((item) => ({ ...item, read: localRead.has(item.id) ? true : localUnread.has(item.id) ? false : item.read }));
    putCache(pathFor(session.driverId), PARAMS, {
        data: items.map((item) => ({ id: item.id, kind: item.kind, event: item.event, title: item.title, body: item.body, subject: item.subject ?? null, link: item.link ?? null, openable: item.openable, meta: item.meta, read: item.read, created_at: item.createdAt })),
        meta: { unread: snapshot.unread },
    });
}

function send(method: 'post' | 'delete', path: string, body?: Record<string, unknown>): void {
    const current = session;
    if (!current) return;
    const request = method === 'post' ? current.adapter.post(path, body ?? {}) : current.adapter.delete(path);
    Promise.resolve(request)
        .then(() => undefined)
        .catch(() => {
            // Refused (not queued): the server's list decides again.
            void refreshNotifications();
        });
}

/** Marks rows read. */
export function markNotificationsRead(ids: string[]): void {
    if (!session) return;
    const unread = ids.filter((id) => snapshot.items?.some((item) => item.id === id && !item.read));
    if (!unread.length) return;
    for (const id of unread) {
        localRead.add(id);
        localUnread.delete(id);
    }
    rebuild();
    persistOverlay();
    send('post', `${pathFor(session.driverId)}/read`, { ids: unread });
}

/**
 * Marks everything about one order, issue or document read: opening it, from a
 * row, a card or the push, is reading it. Sent even when the phone holds none
 * of its rows, because the push may have landed before the list was read.
 */
export function markSubjectRead(subjectId?: string | null): void {
    if (!session || !subjectId) return;
    for (const item of snapshot.items ?? []) if (item.subject?.id === subjectId && !item.read) localRead.add(item.id);
    rebuild();
    persistOverlay();
    send('post', `${pathFor(session.driverId)}/read`, { subject: subjectId });
}

/** Marks every unread row read and says which, for Undo. */
export function markAllNotificationsRead(): string[] {
    if (!session) return [];
    const ids = (snapshot.items ?? []).filter((item) => !item.read).map((item) => item.id);
    if (!ids.length && !snapshot.unread) return [];
    for (const id of ids) {
        localRead.add(id);
        localUnread.delete(id);
    }
    rebuild();
    persistOverlay();
    // The ids, not "all": a row that arrived after the driver looked stays unread.
    send('post', `${pathFor(session.driverId)}/read`, ids.length ? { ids } : { all: true });
    return ids;
}

/** Undo for "mark all read". */
export function markNotificationsUnread(ids: string[]): void {
    if (!session || !ids.length) return;
    for (const id of ids) {
        localRead.delete(id);
        localUnread.add(id);
    }
    rebuild();
    persistOverlay();
    send('post', `${pathFor(session.driverId)}/unread`, { ids });
}

/** Clears one row from the list. The order, issue or shift it was about is untouched. */
export function clearNotification(id: string): void {
    if (!session) return;
    localCleared.add(id);
    rebuild();
    persistOverlay();
    send('delete', `${pathFor(session.driverId)}/${id}`);
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const read = () => snapshot;

export function useNotifications(): NotificationsSnapshot {
    return useSyncExternalStore(subscribe, read, read);
}

/** The bell's number: the unread count, or what the last event said before the list is read. */
export function useNotificationsUnread(): number {
    return useNotifications().unread;
}

/** Resets between tests; not used by the app. */
export function resetNotifications(): void {
    setNotificationsSession(null);
}
