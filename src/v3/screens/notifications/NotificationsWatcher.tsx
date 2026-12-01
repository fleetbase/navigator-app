/**
 * Keeps the driver's notifications current for the whole session, the way
 * ChatWatcher keeps the chat count: renders nothing, mounted once beside the
 * tabs.
 *
 * - Says whose list it is (a new driver or organisation starts again).
 * - Reads the list on sign-in, when the app comes back to the front, on a
 *   socket reconnect, and shortly after any event or push that may have left a
 *   row (`useNotificationsRefresh`), so the bell's count moves on its own.
 * - A tapped push reads the rows about the same thing: the push and the row
 *   are one item (s175 note 4).
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useFleetbase } from '../../api';
import { parsePush, usePushSubscribe, useLiveRefresh } from '../../realtime';
import { bumpNotificationsRefresh, useNotificationsRefresh } from '../../realtime/notificationSignals';
import { markSubjectRead, refreshNotifications, setNotificationsSession } from '../../data/notifications';

/** The subject a tapped push is about, as the server files its rows. */
function subjectOfPush(notification: Parameters<typeof parsePush>[0]): string | undefined {
    const push = parsePush(notification);
    if (push.type === 'driver_message') return 'dispatch';
    if (push.type === 'driver_document_reviewed') {
        const payload = (notification?.payload ?? {}) as Record<string, unknown>;
        const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
        const document = typeof data.document === 'string' ? data.document : '';
        return document ? document.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') : undefined;
    }
    if (push.type === 'driver_shift_changed') {
        const payload = (notification?.payload ?? {}) as Record<string, unknown>;
        const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
        return typeof data.id === 'string' ? data.id : undefined;
    }
    return push.issueId ?? push.orderId;
}

export function NotificationsWatcher({ driverId }: { driverId?: string }) {
    const { adapter } = useFleetbase();
    const revision = useNotificationsRefresh();
    const live = useLiveRefresh();
    const subscribe = usePushSubscribe();

    useEffect(() => {
        setNotificationsSession(driverId ? { adapter, driverId } : null);
    }, [adapter, driverId]);

    // A burst of events (assigned, then dispatched, then the row's own signal) is one read.
    useEffect(() => {
        if (!driverId) return;
        const timer = setTimeout(() => void refreshNotifications(), revision ? 600 : 0);
        return () => clearTimeout(timer);
    }, [driverId, revision, live]);

    useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => {
            if (state === 'active') bumpNotificationsRefresh();
        });
        return () => sub.remove();
    }, []);

    useEffect(() => {
        if (!subscribe) return;
        return subscribe((notification, action) => {
            const push = parsePush(notification);
            // Chat stays in Chat; anything else may be a new row.
            if (push.type === 'chat_message_received') return;
            if (action === 'opened') markSubjectRead(subjectOfPush(notification));
            bumpNotificationsRefresh();
        });
    }, [subscribe]);

    return null;
}

export default NotificationsWatcher;
