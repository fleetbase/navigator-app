/**
 * Answering from the notification (design s195, Live Activity idea C).
 *
 * "Every push that asks for one word gets that word as a button, so the phone
 * stays in the cradle":
 *   - Arrived at waypoint 4?  Yes / Not yet  (asked by the app on entering the
 *     waypoint's area while it is in the background, see LiveHost)
 *   - a message               inline reply, and quick replies
 *   - a job offer             Accept / Decline, with the offer's own countdown
 *
 * The answers go through the same adapter and offline queue as the screens: an
 * arrival or a reply made without signal is saved on the phone and sent with
 * signal; an offer answer is never queued (it is a race, see useOffers).
 *
 * Who delivers an answer here:
 *   - iOS, app running (it usually is: background location keeps it alive):
 *     react-native-notifications' "opened" event, passed on by the host's
 *     NotificationProvider as the `action` kind (see LiveHost);
 *   - iOS, app launched in the background to answer: NavigatorNotificationActionBuffer,
 *     drained by LiveHost when it mounts;
 *   - Android: PushActionReceiver runs the headless task `NavigatorPushAction`
 *     (registered in index.native.tsx), which calls `runPushActionTask`.
 */
import { Platform, NativeModules } from 'react-native';
import { Notifications, NotificationAction, NotificationCategory } from 'react-native-notifications';
import { NavigatorAdapter, isQueuedAck } from '../api/NavigatorAdapter';
import { mutationQueue } from '../api/queue';
import { mmkv, readJSON, remove, writeJSON } from '../api/storage';
import { manifestStore, type ManifestStopRecord } from '../data/manifestStore';
import { orderStore, type OrderRecord } from '../data/orderStore';
import { isNotDispatchedError, stopAwaitsDispatch } from '../data/dispatchGate';
import { t } from '../i18n';
import { ACTION, ARRIVAL_TYPE, CATEGORY, isNavigatorAction } from './actionIds';
import { nativeLive } from './nativeLive';
import type { LiveWaypoint } from './feed';

/* -- The session an answer is sent as ------------------------------------- */

interface ActionSession {
    adapter: NavigatorAdapter;
    driverId?: string;
}

const SESSION_KEY = 'pushActions.session';

let bound: ActionSession | null = null;
let everBound = false;
let lastPosition: { latitude: number; longitude: number } | null = null;

/** The running app's own adapter, so an answer joins the same queue as everything else. */
export function bindActionSession(session: ActionSession | null, host?: string): void {
    bound = session;
    if (session) {
        everBound = true;
        // Remembered (the address and who, never the token) for an answer given while the app is not running.
        if (host) writeJSON(SESSION_KEY, { host, driverId: session.driverId });
    }
}

/** Signing out: nothing is sent as the last driver any more. */
export function forgetActionSession(): void {
    bound = null;
    remove(SESSION_KEY);
}

export function setActionPosition(position: { latitude: number; longitude: number } | null | undefined): void {
    if (position) lastPosition = { latitude: position.latitude, longitude: position.longitude };
}

/**
 * The session to send as. With the app's screens running, theirs. Started only to
 * answer a notification (Android, app closed), one built from what the app kept:
 * the server it was signed in to and the driver's token.
 */
async function sessionForAction(): Promise<ActionSession | null> {
    if (bound) return bound;
    // The screens are coming up (or briefly between sessions): wait for them rather than build a second sender for the queue.
    if (everBound) {
        for (let i = 0; i < 15 && !bound; i++) await new Promise((resolve) => setTimeout(resolve, 200));
        return bound;
    }
    const saved = readJSON<{ host?: string; driverId?: string } | null>(SESSION_KEY, null);
    let token = mmkv.getString('_driver_token');
    if (token && token.startsWith('"')) {
        try {
            token = JSON.parse(token) as string;
        } catch {
            // Kept as it is.
        }
    }
    if (!saved?.host || !token) return null;
    const adapter = new NavigatorAdapter({ host: saved.host, userToken: token, queue: mutationQueue });
    adapter.ownerId = saved.driverId;
    mutationQueue.setOwner(saved.driverId);
    bound = { adapter, driverId: saved.driverId };
    return bound;
}

/* -- Categories ------------------------------------------------------------ */

/** The buttons, in the driver's language. Registered again when the language changes. */
export function registerActionCategories(): void {
    const words = {
        arrivalYes: t('pushActions.arrival.yes'),
        arrivalNotYet: t('pushActions.arrival.notYet'),
        arrivalOpen: t('pushActions.arrival.open'),
        offerAccept: t('pushActions.offer.accept'),
        offerDecline: t('pushActions.offer.decline'),
        offerKind: t('pushActions.offer.kind'),
        chatReply: t('pushActions.chat.reply'),
        chatPlaceholder: t('pushActions.chat.placeholder'),
        chatOnMyWay: t('pushActions.chat.onMyWay'),
        chatThanks: t('pushActions.chat.thanks'),
        chatRunningLate: t('pushActions.chat.runningLate'),
        channel: t('pushActions.channel'),
    };

    if (Platform.OS === 'android') {
        // The buttons are built natively (a push can arrive with the app closed); it only needs the words.
        nativeLive.setAndroidLabels(words);
        return;
    }
    if (Platform.OS !== 'ios') return;

    const background = (id: string, title: string, destructive = false) => {
        const action = new NotificationAction(id, 'background', title, false);
        if (destructive) (action as unknown as { destructive: boolean }).destructive = true;
        return action;
    };
    try {
        Notifications.setCategories([
            new NotificationCategory(CATEGORY.arrival, [background(ACTION.arrivalNotYet, words.arrivalNotYet), background(ACTION.arrivalYes, words.arrivalYes)]),
            new NotificationCategory(CATEGORY.arrivalOpen, [background(ACTION.arrivalNotYet, words.arrivalNotYet), new NotificationAction(ACTION.arrivalOpen, 'foreground', words.arrivalOpen, false)]),
            new NotificationCategory(CATEGORY.offer, [background(ACTION.offerDecline, words.offerDecline, true), background(ACTION.offerAccept, words.offerAccept)]),
            new NotificationCategory(CATEGORY.chat, [
                new NotificationAction(ACTION.chatReply, 'background', words.chatReply, false, { buttonTitle: t('pushActions.chat.send'), placeholder: words.chatPlaceholder }),
                background(ACTION.chatOnMyWay, words.chatOnMyWay),
                background(ACTION.chatThanks, words.chatThanks),
                background(ACTION.chatRunningLate, words.chatRunningLate),
            ]),
        ] as unknown as [NotificationCategory]);
    } catch {
        // No native module (a test): there is nothing to register with.
    }
}

/* -- The arrival question -------------------------------------------------- */

/** A stable, positive id for a waypoint's question, so asking again replaces it. */
function idFor(key: string): number {
    let hash = 0;
    for (let i = 0; i < key.length; i++) hash = (Math.imul(31, hash) + key.charCodeAt(i)) | 0;
    return (Math.abs(hash) % 2_000_000_000) + 1;
}

/**
 * "Arrived at waypoint 4?" A route waypoint the driver can mark from here gets
 * Yes / Not yet; one that needs proof first, or that is an order's own waypoint
 * (with no arrival to mark), gets a Yes that opens it.
 */
export function postArrivalQuestion(waypoint: LiveWaypoint): void {
    if (Platform.OS === 'web') return;
    const canMark = !!waypoint.manifestId && !!waypoint.stopId && !waypoint.proofNeeded;
    const id = idFor(`arrival:${waypoint.key}`);
    try {
        Notifications.postLocalNotification(
            {
                title: t('pushActions.arrival.title', { number: waypoint.number }),
                body: [waypoint.name, waypoint.trackingNumber].filter(Boolean).join(' · '),
                category: canMark ? CATEGORY.arrival : CATEGORY.arrivalOpen,
                type: ARRIVAL_TYPE,
                // Not an order id on purpose: the push router opens orders by `id`, and this one is opened here.
                id: waypoint.stopId ?? waypoint.key,
                waypoint: waypoint.key,
                manifest: waypoint.manifestId ?? '',
                stop: waypoint.stopId ?? '',
                order: waypoint.orderId ?? '',
                place: waypoint.name,
                notification_id: String(id),
            } as never,
            id
        );
    } catch {
        // Notifications not available: the driver still has the screen.
    }
}

/** Takes the question away once it is answered on the screen, or the waypoint is no longer next. */
export function clearArrivalQuestion(waypointKey: string): void {
    if (Platform.OS === 'web') return;
    const id = idFor(`arrival:${waypointKey}`);
    try {
        if (Platform.OS === 'ios') Notifications.ios.removeDeliveredNotifications([String(id)]);
        else Notifications.cancelLocalNotification(id);
    } catch {
        // Already gone.
    }
}

function notify(title: string, body: string, extra: Record<string, string> = {}): void {
    if (Platform.OS === 'web') return;
    try {
        Notifications.postLocalNotification({ title, body, type: 'navigator_notice', ...extra } as never);
    } catch {
        // Nothing to tell it with.
    }
}

/* -- Doing what the driver answered ----------------------------------------- */

export interface PushActionInput {
    actionId: string;
    /** The typed reply. */
    text?: string;
    /** The notification's data (the push payload, or the local notification's fields). */
    data: Record<string, unknown>;
    /** The notification's own id, for telling iOS the answer has been dealt with. */
    notificationId?: string;
}

/** Answers already acted on, so the same one reaching here twice (event and buffer) is sent once. */
const handled = new Set<string>();

const str = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : typeof value === 'number' ? String(value) : undefined);

/** Some transports nest the data block; read both, as parsePush does. */
function dataOf(raw: Record<string, unknown> | undefined | null): Record<string, unknown> {
    const payload = (raw ?? {}) as Record<string, unknown>;
    const nested = payload.data && typeof payload.data === 'object' ? (payload.data as Record<string, unknown>) : undefined;
    return nested ? { ...payload, ...nested } : payload;
}

/** Opening a waypoint needs the screens; wired by LiveHost. */
let openWaypointHandler: ((data: Record<string, unknown>) => void) | null = null;
export function setOpenWaypointHandler(handler: ((data: Record<string, unknown>) => void) | null): void {
    openWaypointHandler = handler;
}

export async function performPushAction(input: PushActionInput): Promise<void> {
    const actionId = input.actionId;
    if (!isNavigatorAction(actionId) || actionId === ACTION.arrivalNotYet) return;
    const data = dataOf(input.data);
    const key = `${input.notificationId ?? str(data.notification_id) ?? str(data.id) ?? ''}:${actionId}:${input.text ?? ''}`;
    if (handled.has(key)) return;
    handled.add(key);

    switch (actionId) {
        case ACTION.arrivalYes:
            await arrive(data, 'notification');
            return;
        case ACTION.arrivalOpen:
            openWaypointHandler?.(data);
            return;
        case ACTION.offerAccept:
            await acceptOffer(data);
            return;
        case ACTION.offerDecline:
            await declineOffer(data);
            return;
        case ACTION.chatReply:
            await reply(data, input.text ?? '');
            return;
        case ACTION.chatOnMyWay:
            await reply(data, t('pushActions.chat.onMyWay'));
            return;
        case ACTION.chatThanks:
            await reply(data, t('pushActions.chat.thanks'));
            return;
        case ACTION.chatRunningLate:
            await reply(data, t('pushActions.chat.runningLate'));
            return;
        default:
            return;
    }
}

/**
 * Marks a route waypoint arrived: the same `PATCH manifest-stops/{id}` the
 * waypoint screen sends, queued without signal, and reflected on the phone at
 * once so Home and the Live Activity move on.
 */
export async function arrive(data: Record<string, unknown>, source: 'notification' | 'live_activity'): Promise<'sent' | 'queued' | 'failed' | 'not-dispatched'> {
    const manifestId = str(data.manifest);
    const stopId = str(data.stop);
    const place = str(data.place) ?? '';
    if (!manifestId || !stopId) return 'failed';
    const session = await sessionForAction();
    if (!session) return 'failed';
    const stop: ManifestStopRecord | undefined = manifestStore.stop(manifestId, stopId);
    if (stop && stop.status !== 'pending') return 'sent';
    // Its order still waits for dispatch: nothing is done at the waypoint yet (the server refuses it too).
    if (stop && stopAwaitsDispatch(stop)) {
        notify(t('dispatchHold.pushTitle'), t('dispatchHold.pushBody', { place }));
        return 'not-dispatched';
    }
    const meta: Record<string, unknown> = {
        ...(stop?.meta ?? {}),
        arrival_check: source,
        ...(lastPosition ? { arrival_position: { type: 'Point', coordinates: [lastPosition.longitude, lastPosition.latitude] } } : {}),
    };
    try {
        const result = await session.adapter.patch(`manifest-stops/${stopId}`, { status: 'arrived', meta });
        if (isQueuedAck(result)) {
            manifestStore.updateStop(manifestId, stopId, { status: 'arrived', actual_arrival: new Date().toISOString(), meta } as Partial<ManifestStopRecord>);
            return 'queued';
        }
        const row = ((result as { data?: unknown })?.data ?? result) as ManifestStopRecord;
        manifestStore.updateStop(manifestId, stopId, row?.id ? row : { status: 'arrived' });
        return 'sent';
    } catch (err) {
        if (isNotDispatchedError(err)) {
            notify(t('dispatchHold.pushTitle'), t('dispatchHold.pushBody', { place }));
            return 'not-dispatched';
        }
        notify(t('pushActions.arrival.failed', { place }), t('pushActions.arrival.failedBody'));
        return 'failed';
    }
}

/**
 * Accept: `POST orders/{id}/start` with `assign`, never queued. Losing the race
 * comes back as a second notification: "That offer went to another driver".
 */
async function acceptOffer(data: Record<string, unknown>): Promise<void> {
    const orderId = str(data.id) ?? str(data.order);
    const session = await sessionForAction();
    if (!orderId || !session?.driverId) {
        notify(t('pushActions.offer.failed'), t('pushActions.offer.failedBody'));
        return;
    }
    try {
        const result = await session.adapter.post(`orders/${orderId}/start`, { assign: session.driverId });
        if (isQueuedAck(result)) {
            notify(t('pushActions.offer.failed'), t('pushActions.offer.failedBody'));
            return;
        }
        const order = ((result as { data?: unknown })?.data ?? result) as OrderRecord;
        if (order && typeof order === 'object' && 'id' in order) orderStore.upsert(order);
    } catch (err) {
        const message = (err as Error)?.message ?? '';
        if (/no longer offered/i.test(message)) notify(t('pushActions.offer.expired'), t('pushActions.offer.expiredBody'));
        else if (/already started|already been|taken by another/i.test(message)) notify(t('pushActions.offer.taken'), t('pushActions.offer.takenBody'));
        else notify(t('pushActions.offer.failed'), t('pushActions.offer.failedBody'));
    }
}

async function declineOffer(data: Record<string, unknown>): Promise<void> {
    const orderId = str(data.id) ?? str(data.order);
    const session = await sessionForAction();
    if (!orderId || !session) return;
    try {
        await session.adapter.post(`orders/${orderId}/decline`, {});
    } catch {
        // An offer left unanswered moves on by itself when it runs out.
    }
}

/**
 * A reply sent from the notification shows in the conversation as any other
 * message; without signal it waits in the queue like one. The push names the
 * channel and the driver's own participant in it (`recipient`).
 */
async function reply(data: Record<string, unknown>, text: string): Promise<void> {
    const content = text.trim();
    const channelId = str(data.channel);
    const sender = str(data.recipient);
    if (!content || !channelId) return;
    const session = await sessionForAction();
    if (!session || !sender) {
        notify(t('pushActions.chat.failed'), t('pushActions.chat.failedBody'), channelId ? { type: 'chat_message_received', channel: channelId } : {});
        return;
    }
    try {
        await session.adapter.post(`chat-channels/${channelId}/send-message`, { sender, content });
    } catch {
        notify(t('pushActions.chat.failed'), t('pushActions.chat.failedBody'), { type: 'chat_message_received', channel: channelId });
    }
}

/* -- Entry points ------------------------------------------------------------ */

/** Android's headless task: the answer, with the push's own fields alongside. */
export async function runPushActionTask(task: Record<string, unknown>): Promise<void> {
    const actionId = str(task.action);
    if (!actionId) return;
    await performPushAction({ actionId, text: str(task.text), data: task, notificationId: str(task.notification_id) });
}

/**
 * iOS: answers given while the app was launched in the background, before
 * anything listened. Each is acted on once, and iOS is told it is done.
 */
export async function drainBufferedActions(): Promise<void> {
    const buffered = await nativeLive.takeNotificationActions();
    for (const entry of buffered) {
        const actionId = entry.action?.identifier;
        if (!actionId) continue;
        const notification = (entry.notification ?? {}) as Record<string, unknown>;
        await performPushAction({ actionId, text: entry.action?.text, data: notification, notificationId: entry.identifier });
        try {
            NativeModules.RNBridgeModule?.finishHandlingAction?.(entry.identifier);
        } catch {
            // Already finished by the event path.
        }
    }
}
