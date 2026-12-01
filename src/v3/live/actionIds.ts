/**
 * Notification categories and the identifiers of their buttons (design s195,
 * Live Activity idea C). The same strings are used by the server (the push's
 * `category`), by iOS (registered categories) and by Android
 * (android/app/src/main/java/io/fleetbase/navigator/push/PushActions.kt).
 */
export const CATEGORY = {
    /** "Arrived at waypoint 4?" with Yes / Not yet: a route waypoint the driver can mark from here. */
    arrival: 'waypoint_arrival',
    /** The same question for a waypoint that needs proof first, or that is not on a route: Yes opens it. */
    arrivalOpen: 'waypoint_arrival_open',
    /** A job offered to this driver (Fleet-Ops `OrderPing`). */
    offer: 'order_ping',
    /** A chat message (core-api `ChatMessageReceived`). */
    chat: 'chat_message_received',
} as const;

export const ACTION = {
    arrivalYes: 'navigator.arrival.yes',
    arrivalNotYet: 'navigator.arrival.notyet',
    arrivalOpen: 'navigator.arrival.open',
    offerAccept: 'navigator.offer.accept',
    offerDecline: 'navigator.offer.decline',
    chatReply: 'navigator.chat.reply',
    chatOnMyWay: 'navigator.chat.quick.onmyway',
    chatThanks: 'navigator.chat.quick.thanks',
    chatRunningLate: 'navigator.chat.quick.late',
} as const;

export type ActionId = (typeof ACTION)[keyof typeof ACTION];

/** Ours, as opposed to the system's own "opened" and "dismissed". */
export function isNavigatorAction(identifier?: string | null): boolean {
    return typeof identifier === 'string' && identifier.startsWith('navigator.');
}

/** The local notification type the app posts for an arrival prompt. */
export const ARRIVAL_TYPE = 'waypoint_arrival';
