/**
 * The native halves of the Live Activity and the notification buttons.
 *
 * iOS: `NavigatorLiveActivity` (ios/NavigatorApp/LiveActivity) starts, updates
 * and ends the ActivityKit activity, and hands back "Arrived" pressed on it and
 * notification answers given while the app was being launched.
 * Android: `NavigatorPushActions` (android/.../push) only needs the button words
 * in the driver's language; the buttons themselves are built natively.
 *
 * Every call is safe without the module (an older build, a test): it does nothing.
 */
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

/** What the extension lays out. Matches NavigatorWaypointAttributes.ContentState. */
export interface LiveActivityState {
    waypointKey: string;
    manifestId?: string;
    stopId?: string;
    orderId?: string;
    number: number;
    markerHex: string;
    eyebrow: string;
    name: string;
    identifier?: string;
    detail?: string;
    arriveText?: string;
    awayText?: string;
    etaShort?: string;
    status?: string;
    statusTone: 'success' | 'warning' | 'none';
    stale: boolean;
    staleText?: string;
    done: number;
    total: number;
    progressText: string;
    header: string;
    canArrive: boolean;
    arrived: boolean;
    arrivedLabel: string;
    navigateLabel: string;
    openLabel: string;
    openURL: string;
    arriveURL: string;
    navigateURL?: string;
}

export interface PendingLiveAction {
    kind: 'arrived';
    waypointKey: string;
    at?: number;
}

/** A notification answer as react-native-notifications describes it. */
export interface BufferedNotificationAction {
    identifier?: string;
    notification?: Record<string, unknown>;
    action?: { identifier?: string; text?: string };
}

interface LiveModule {
    isSupported(): Promise<boolean>;
    start(driverId: string, state: LiveActivityState): Promise<string | null>;
    update(state: LiveActivityState): Promise<boolean>;
    end(): Promise<boolean>;
    takePendingActions(): Promise<PendingLiveAction[]>;
    takeNotificationActions(): Promise<BufferedNotificationAction[]>;
}

const live: LiveModule | undefined = Platform.OS === 'ios' ? (NativeModules.NavigatorLiveActivity as LiveModule | undefined) : undefined;
const androidActions: { setLabels(labels: Record<string, string>): void } | undefined =
    Platform.OS === 'android' ? NativeModules.NavigatorPushActions : undefined;

/** Strip the keys the native decoder would trip over (undefined is not JSON). */
function clean(state: LiveActivityState): LiveActivityState {
    return JSON.parse(JSON.stringify(state)) as LiveActivityState;
}

export const nativeLive = {
    available: !!live,

    async isSupported(): Promise<boolean> {
        try {
            return (await live?.isSupported()) ?? false;
        } catch {
            return false;
        }
    },

    async start(driverId: string, state: LiveActivityState): Promise<boolean> {
        if (!live) return false;
        try {
            return !!(await live.start(driverId, clean(state)));
        } catch {
            return false;
        }
    },

    async update(state: LiveActivityState): Promise<boolean> {
        if (!live) return false;
        try {
            return await live.update(clean(state));
        } catch {
            return false;
        }
    },

    async end(): Promise<void> {
        try {
            await live?.end();
        } catch {
            // Nothing running, or nothing to end it with.
        }
    },

    async takePendingActions(): Promise<PendingLiveAction[]> {
        try {
            return (await live?.takePendingActions()) ?? [];
        } catch {
            return [];
        }
    },

    async takeNotificationActions(): Promise<BufferedNotificationAction[]> {
        try {
            return (await live?.takeNotificationActions()) ?? [];
        } catch {
            return [];
        }
    },

    /** Called when "Arrived" is pressed on the activity while the app is running. */
    onPendingActions(listener: () => void): () => void {
        if (!live) return () => {};
        try {
            const emitter = new NativeEventEmitter(NativeModules.NavigatorLiveActivity);
            const subscription = emitter.addListener('NavigatorLiveActivityAction', listener);
            return () => subscription.remove();
        } catch {
            return () => {};
        }
    },

    setAndroidLabels(labels: Record<string, string>): void {
        try {
            androidActions?.setLabels(labels);
        } catch {
            // An older build without the module keeps its English fallbacks.
        }
    },
};
