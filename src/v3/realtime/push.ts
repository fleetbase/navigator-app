/**
 * Push notifications, v3's half.
 *
 * The device registration and the native listeners belong to the host (v2's
 * NotificationProvider owns `react-native-notifications`); v3 is handed a
 * subscribe function and decides what a push *means*. Two moments matter:
 *
 *   - **received** while the app is in the foreground: the data changed, so
 *     refresh it — exactly what the matching socket event would have done,
 *     which covers a socket that was down when the event was broadcast.
 *   - **opened**: the driver tapped it, so also take them to what it is about.
 *
 * Payload shapes (Fleet-Ops / core-api notifications):
 *   order_assigned        { type, id: order_xxx }
 *   order_changed         { type, id, changes } — body is the summary
 *   order_unassigned      { type, id }
 *   order_dispatched, order_canceled, … { type, id }
 *   order_ping            { type, id, expires_at? } — an ad-hoc offer
 *   chat_message_received { type, id: message, channel: chat_channel_xxx }
 *   issue_updated         { type, id: issue_xxx, change, status, group } — an issue the driver reported
 *   driver_message        { type, id: driver, sent_by } — title and body are dispatch's message
 *   driver_document_reviewed { type, id: driver, document, decision, released }
 *   cash_handover_confirmed  { type, id: cash hand-over, status }
 *   waypoint_completed    { type, id: waypoint_xxx, order?: order_xxx } — a stop of an order
 *   driver_shift_changed  { type, id: schedule item, start_at, end_at, status, is_new }
 *   driver_shift_alert    { type, id: driver, kind: break_due | limit_reached | shift_starting, minutes?, limit?, shift? }
 *   order_dispatch_failed { type, id: order_xxx }
 *   work_order_updated    { type, id: work_order_xxx, order: order_xxx, activity, status } — a work order raised at an order's step
 *   route_changed         { type, id: manifest_xxx, manifest, revision, reason, moved_count, by } — dispatch changed the driver's route
 *   route_proposal_approved / route_proposal_declined { type, id: manifest_xxx, manifest, decision, reason?, proposal, change }
 *
 * FCM delivers data values as strings, so `changes` may arrive JSON-encoded.
 */
import { createContext, useContext } from 'react';
import type { RealtimeEvent, RealtimeEventKind } from './events';
import { orderStore } from '../data/orderStore';

/** `action`: a button on the notification was answered (see live/pushActions); the third argument says which. */
export type PushAction = 'received' | 'opened' | 'action';

/** The button answered, and the text typed for a reply. */
export interface PushActionResponse {
    identifier?: string;
    text?: string;
}

export interface PushNotificationLike {
    payload?: Record<string, unknown> | null;
    title?: string;
    body?: string;
    [key: string]: unknown;
}

/** For an `action`, a returned promise is waited on before iOS is told the answer is dealt with. */
export type PushListener = (notification: PushNotificationLike, action: PushAction, response?: PushActionResponse) => void | Promise<unknown>;
/** Registers a listener; returns its removal. */
export type PushSubscribe = (listener: PushListener) => () => void;

export const PushContext = createContext<PushSubscribe | undefined>(undefined);
export const usePushSubscribe = () => useContext(PushContext);

export interface ParsedPush {
    type?: string;
    orderId?: string;
    channelId?: string;
    summary?: string;
    changes?: string[];
    /** `issue_updated`: the issue's public id. */
    issueId?: string;
    /** The push's own title, for the in-app banner. */
    title?: string;
    /** `driver_message`: who sent it, when the server says. */
    sentBy?: string;
    /** `driver_shift_changed`: the shift (schedule item) it is about. */
    shiftId?: string;
    /** `cash_handover_confirmed`: the cash hand-over's public id. */
    handoverId?: string;
    /** `route_changed`, `route_proposal_*`: the route (manifest) it is about. */
    manifestId?: string;
    /** `route_proposal_declined`: dispatch's reason. */
    reason?: string;
    /** `route_changed`: how many waypoints moved. */
    movedCount?: number;
}

function str(value: unknown): string | undefined {
    return typeof value === 'string' && value ? value : undefined;
}

function listOf(value: unknown): string[] | undefined {
    if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
    if (typeof value === 'string' && value) {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) return parsed.filter((v): v is string => typeof v === 'string');
        } catch {
            return value.split(',').map((v) => v.trim()).filter(Boolean);
        }
    }
    return undefined;
}

/** Total: anything in, a (possibly empty) description out. */
export function parsePush(notification?: PushNotificationLike | null): ParsedPush {
    const payload = (notification?.payload ?? {}) as Record<string, unknown>;
    // Some transports nest the data block; read both.
    const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
    const type = str(data.type) ?? str(payload.type);
    const id = str(data.id) ?? str(payload.id);
    const isChat = type === 'chat_message_received';
    const isIssue = type === 'issue_updated';
    // A completed stop names the waypoint; its order comes with it (`order`) or from the orders the app holds.
    const waypointOrder = type === 'waypoint_completed' ? (str(data.order) ?? str(data.order_id) ?? orderOfWaypoint(id)) : undefined;
    // A work order raised at a step of an order moved: it names the order, which is asked for again (and opened when tapped).
    const workOrderOrder = type === 'work_order_updated' ? str(data.order) : undefined;
    return {
        type,
        issueId: isIssue ? (str(data.issue) ?? id) : undefined,
        title: str(payload.title) ?? str(notification?.title),
        sentBy: type === 'driver_message' ? str(data.sent_by) : undefined,
        shiftId: type === 'driver_shift_changed' ? id : undefined,
        handoverId: type === 'cash_handover_confirmed' ? id : undefined,
        manifestId: type && type.startsWith('route_') ? (str(data.manifest) ?? id) : undefined,
        reason: type === 'route_proposal_declined' ? str(data.reason) : undefined,
        movedCount: type === 'route_changed' && data.moved_count !== undefined && !isNaN(Number(data.moved_count)) ? Number(data.moved_count) : undefined,
        orderId: waypointOrder ?? workOrderOrder ?? (!isChat && !isIssue && id && id.startsWith('order_') ? id : undefined),
        channelId: isChat ? (str(data.channel) ?? str(payload.channel)) : undefined,
        summary: str(payload.body) ?? str(notification?.body) ?? str(data.summary),
        changes: listOf(data.changes),
    };
}

/** The order a waypoint (stop) belongs to, from the orders this phone already holds. */
function orderOfWaypoint(waypointId?: string): string | undefined {
    if (!waypointId) return undefined;
    const holds = (value: unknown, depth = 0): boolean => {
        if (!value || typeof value !== 'object' || depth > 3) return false;
        if (Array.isArray(value)) return value.some((item) => holds(item, depth + 1));
        const record = value as Record<string, unknown>;
        if (record.id === waypointId || record.public_id === waypointId) return true;
        return ['waypoints', 'pickup', 'dropoff', 'return', 'place'].some((key) => holds(record[key], depth + 1));
    };
    try {
        return orderStore.all().find((order) => holds(order.payload))?.id;
    } catch {
        return undefined;
    }
}

/** The realtime kind a push stands for, so both paths share one handler. */
function kindOf(push: ParsedPush): RealtimeEventKind | undefined {
    switch (push.type) {
        case 'order_changed':
            return 'order.changed';
        case 'order_unassigned':
            return 'order.unassigned';
        case 'order_assigned':
            return 'order.assigned';
        // An ad-hoc offer: the same thing `order.ping` says on the socket.
        case 'order_ping':
            return 'order.offered';
        case 'chat_message_received':
            return 'chat.message';
        case 'issue_updated':
            return 'issue.updated';
        case 'driver_message':
            return 'driver.message';
        case 'driver_document_reviewed':
            return 'driver.document_reviewed';
        case 'driver_shift_changed':
            return 'driver.shift_changed';
        case 'driver_shift_alert':
            return 'driver.shift_alert';
        // Dispatch changed the driver's route; dispatch answered a change the driver proposed.
        case 'route_changed':
            return 'manifest.changed';
        case 'route_proposal_approved':
        case 'route_proposal_declined':
            return 'driver.route_proposal';
        // A stop of one of the driver's orders was completed; the order is asked for again.
        case 'waypoint_completed':
            return push.orderId ? 'order.updated' : undefined;
        default:
            // Any other order notification still means "this order moved".
            return push.orderId ? 'order.updated' : undefined;
    }
}

/** A push restated as the socket event it duplicates. */
export function pushToEvent(push: ParsedPush): RealtimeEvent | undefined {
    const kind = kindOf(push);
    if (!kind) return undefined;
    return {
        kind,
        orderId: push.orderId,
        channelId: push.channelId,
        summary: push.summary,
        changes: push.changes,
        issueId: push.issueId,
        manifestId: push.manifestId,
        raw: {
            event: push.type,
            data: {
                id: push.orderId ?? push.issueId ?? push.manifestId,
                channel: push.channelId,
                title: push.title,
                body: push.summary,
                sent_by: push.sentBy,
                // A route push is only sent for a change the driver should hear about.
                ...(push.type === 'route_changed' ? { manifest_id: push.manifestId, notice: true, by: 'dispatch', moved_count: push.movedCount } : {}),
                ...(push.type?.startsWith('route_proposal_') ? { manifest: push.manifestId, decision: push.type === 'route_proposal_declined' ? 'declined' : 'approved', reason: push.reason } : {}),
            },
        },
    };
}

/** Where a tapped push should take the driver. */
export type PushDestination =
    | { kind: 'order'; orderId: string }
    | { kind: 'orders' }
    | { kind: 'conversation'; channelId: string }
    | { kind: 'issue'; issueId: string; title?: string; body?: string }
    /** Dispatch's message, shown whole in a sheet (there is no notifications list yet). */
    | { kind: 'message'; title?: string; body?: string; sentBy?: string }
    | { kind: 'documents' }
    /** The receipt of a cash hand-over the depot confirmed (or questioned). */
    | { kind: 'cashReceipt'; handoverId?: string }
    /** The home tab: an hours warning, a shift starting. */
    | { kind: 'home' }
    /** My shifts, on the shift dispatch changed. */
    | { kind: 'shifts'; shiftId?: string }
    /** Jobs › Route: dispatch changed the route, or answered a change the driver proposed. */
    | { kind: 'route'; manifestId?: string };

export function destinationOf(push: ParsedPush): PushDestination | undefined {
    if (push.type === 'chat_message_received') return push.channelId ? { kind: 'conversation', channelId: push.channelId } : undefined;
    // An issue update opens its sheet over whatever is on screen (Issues D).
    if (push.type === 'issue_updated') return push.issueId ? { kind: 'issue', issueId: push.issueId, title: push.title, body: push.summary } : undefined;
    if (push.type === 'driver_message') return push.summary || push.title ? { kind: 'message', title: push.title, body: push.summary, sentBy: push.sentBy } : undefined;
    if (push.type === 'driver_document_reviewed') return { kind: 'documents' };
    // The depot confirmed cash handed over for the console: its receipt, under Me.
    if (push.type === 'cash_handover_confirmed') return { kind: 'cashReceipt', handoverId: push.handoverId };
    // A shift dispatch changed opens My shifts on it; an hours warning or a shift starting, Home.
    if (push.type === 'driver_shift_changed') return { kind: 'shifts', shiftId: push.shiftId };
    if (push.type === 'driver_shift_alert') return { kind: 'home' };
    // A route change, or dispatch's answer to one the driver proposed: Jobs › Route.
    if (push.type === 'route_changed' || push.type === 'route_proposal_approved' || push.type === 'route_proposal_declined') return { kind: 'route', manifestId: push.manifestId };
    // A completed stop opens its order; when the order cannot be told, the list.
    if (push.type === 'waypoint_completed') return push.orderId ? { kind: 'order', orderId: push.orderId } : { kind: 'orders' };
    // The order is no longer theirs to open; the list says why.
    if (push.type === 'order_unassigned') return { kind: 'orders' };
    /*
     * An offer is not the driver's order yet, so there is no order screen to
     * open. The incoming-offer overlay rises instead, over wherever they are,
     * with accept and decline on it.
     */
    if (push.type === 'order_ping') return undefined;
    return push.orderId ? { kind: 'order', orderId: push.orderId } : undefined;
}
