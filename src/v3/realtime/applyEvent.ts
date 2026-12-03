/**
 * What the app does about an event, wherever it arrived from.
 *
 * The same order event can reach the app three ways — the driver's channel,
 * the open order's own channel, and a push — and each used to be handled
 * (or not) separately. One function means a reassignment removes the order
 * whichever way the driver heard about it.
 *
 * Still the rule from `SocketProvider`: an event says *something changed* and
 * the app asks the API what. The exceptions are the two things the API cannot
 * tell us after the fact — that this driver was taken off an order (the order
 * simply stops coming back) and the human summary of an edit.
 */
import { orderStore } from '../data/orderStore';
import type { RealtimeEvent } from './events';
import { affectsOrders } from './events';
import { bumpChatRefresh, bumpLiveRefresh } from './liveRefresh';
import { recordOrderChange } from './orderChanges';
import { noteOfferClosed, noteOfferPing } from './offerSignals';
import { noteIssueUpdate } from '../data/issueFollow';
import { bumpDocumentsRefresh, noteDispatchMessage } from './driverSignals';
import { bumpShifts } from '../data/shifts';
import { bumpNotificationsRefresh } from './notificationSignals';
import { bumpRouteRevision, noteRouteChange } from './routeChanges';

export function applyRealtimeEvent(event: RealtimeEvent): void {
    // Anything but chat may have left a row in the driver's notifications: the bell and the list ask again.
    if (event.kind === 'driver.notification') {
        const data = (event.raw.data ?? {}) as { unread?: unknown };
        bumpNotificationsRefresh(typeof data.unread === 'number' ? data.unread : undefined);
        return;
    }
    if (event.kind !== 'chat.message' && !event.kind.startsWith('geofence.')) bumpNotificationsRefresh();

    if (event.kind === 'chat.message') {
        bumpChatRefresh();
        return;
    }

    // An issue the driver reported moved or was written on: the issue screens ask again, and the update sheet hears of it.
    if (event.kind === 'issue.updated') {
        const data = (event.raw.data ?? {}) as { change?: unknown; title?: unknown };
        if (event.issueId) noteIssueUpdate({ issueId: event.issueId, change: typeof data.change === 'string' ? data.change : undefined, title: typeof data.title === 'string' ? data.title : undefined, body: event.summary });
        return;
    }

    // A message from dispatch: a banner comes down, and tapping it (or the push) shows the whole message.
    if (event.kind === 'driver.message') {
        const data = (event.raw.data ?? {}) as { title?: unknown; body?: unknown; sent_by?: unknown };
        const body = event.summary ?? (typeof data.body === 'string' ? data.body : '');
        noteDispatchMessage({ title: typeof data.title === 'string' ? data.title : undefined, body, sentBy: typeof data.sent_by === 'string' ? data.sent_by : undefined });
        return;
    }

    // A document was reviewed: the documents list and the Me summary ask again.
    if (event.kind === 'driver.document_reviewed') {
        bumpDocumentsRefresh();
        return;
    }

    // A shift moved, or an hours warning: the shift strip, My shifts and My hours ask again.
    if (event.kind === 'driver.shift_changed' || event.kind === 'driver.shift_alert') {
        bumpShifts();
        return;
    }

    /*
     * The driver's route changed (its revision moved): it is asked for again. When someone
     * else changed its shape (`notice`) a banner says so on Jobs › Route and Home, and an
     * open optimise preview or drag drops its draft for the new order.
     */
    if (event.kind === 'manifest.changed') {
        const data = (event.raw.data ?? {}) as { revision?: unknown; by?: unknown; moved_count?: unknown; notice?: unknown };
        const by = typeof data.by === 'string' ? data.by : undefined;
        if (by !== 'driver') bumpRouteRevision();
        if (data.notice === true) {
            noteRouteChange({
                kind: 'changed',
                manifestId: event.manifestId,
                revision: typeof data.revision === 'number' ? data.revision : undefined,
                summary: event.summary,
                movedCount: typeof data.moved_count === 'number' ? data.moved_count : undefined,
            });
        }
        bumpLiveRefresh();
        return;
    }

    // Dispatch approved or declined a change the driver proposed: a banner, and the route is asked for again.
    if (event.kind === 'driver.route_proposal') {
        const data = (event.raw.data ?? {}) as { decision?: unknown; reason?: unknown; change?: unknown; place?: unknown; decided_by?: unknown; decided_at?: unknown };
        const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
        noteRouteChange({
            kind: data.decision === 'declined' ? 'declined' : 'approved',
            manifestId: event.manifestId,
            summary: event.summary,
            reason: text(data.reason),
            change: text(data.change),
            place: text(data.place),
            decidedBy: text(data.decided_by),
            decidedAt: text(data.decided_at),
        });
        bumpLiveRefresh();
        return;
    }

    if (event.kind === 'order.unassigned') {
        if (event.orderId) orderStore.remove(event.orderId, 'reassigned');
        // Lists and offers re-ask too: the order may now be someone else's offer.
        bumpLiveRefresh();
        return;
    }

    if (event.kind === 'order.changed') {
        const data = (event.raw.data ?? {}) as { changed_by?: unknown };
        recordOrderChange({
            orderId: event.orderId,
            summary: event.summary,
            changes: event.changes,
            changedBy: typeof data.changed_by === 'string' ? data.changed_by : undefined,
        });
    }

    /*
     * Offers. The list is still asked for again below; these only remember which
     * order the server just rang about and how an offer ended, which the list
     * cannot say. The incoming-offer overlay reads both.
     */
    if (event.kind === 'order.offered') noteOfferPing(event.orderId);
    if (event.kind === 'order.offer_closed') {
        const data = (event.raw.data ?? {}) as { status?: unknown };
        noteOfferClosed(event.orderId, data.status);
    }

    if (affectsOrders(event.kind)) bumpLiveRefresh();
}
