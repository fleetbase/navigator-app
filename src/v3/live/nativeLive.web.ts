/** The web build has no Live Activity and no notification buttons: every call does nothing. */
export type { LiveActivityState, PendingLiveAction, BufferedNotificationAction } from './nativeLive';

export const nativeLive = {
    available: false,
    isSupported: async () => false,
    start: async () => false,
    update: async () => false,
    end: async () => {},
    takePendingActions: async () => [],
    takeNotificationActions: async () => [],
    onPendingActions: () => () => {},
    setAndroidLabels: () => {},
};
