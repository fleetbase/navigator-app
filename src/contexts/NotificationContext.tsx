import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { Notifications } from 'react-native-notifications';
import { checkNotifications } from 'react-native-permissions';
import useStorage from '../hooks/use-storage';
import { isNavigatorAction } from '../v3/live/actionIds';

/** A tapped push older than this is not acted on when a listener finally arrives. */
const HELD_OPEN_MS = 10 * 60 * 1000;

/** The same tap can arrive as the launch notification and as an "opened" event; once is enough. */
const notificationKey = (notification) => {
    const id = notification?.identifier ?? notification?.payload?.['google.message_id'] ?? notification?.payload?.['gcm.message_id'];
    return id ? String(id) : null;
};

const requestAndroidNotificationPermission = async () => {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);

        return result === PermissionsAndroid.RESULTS.GRANTED;
    }

    return true;
};

export const NotificationContext = createContext();

/**
 * `askOnLaunch` is v2's behaviour: ask for permission and register as soon as the
 * app starts. v3 passes false: the prompt is shown from its onboarding step, and
 * on launch the app only registers again when permission was already granted,
 * so the device token stays fresh without the prompt appearing on Welcome.
 */
export const NotificationProvider = ({ children, askOnLaunch = true }) => {
    const [notifications, setNotifications] = useStorage('_push_notifications', []);
    const [lastNotification, setLastNotification] = useStorage('_last_push_notification');
    const [deviceToken, setDeviceToken] = useStorage('_device_token');
    const notificationListeners = useRef([]);
    /*
     * A tap that arrived with no one listening: the app was opened by the push
     * (cold start) and the screens that act on it have not mounted yet. Kept,
     * and handed to the first listener that subscribes.
     */
    const heldOpened = useRef(null);
    const seenOpened = useRef(new Set());
    /*
     * A button answered on a notification (Arrived? Yes, a reply, Accept) before
     * anyone was listening. Kept with its completion, which iOS waits on.
     */
    const heldActions = useRef([]);

    const deliver = (notification, action) => {
        if (action === 'opened') {
            const key = notificationKey(notification);
            if (key) {
                if (seenOpened.current.has(key)) return;
                seenOpened.current.add(key);
            }
            if (notificationListeners.current.length === 0) {
                heldOpened.current = { notification, at: Date.now() };
                return;
            }
        }
        notificationListeners.current.forEach((listener) => listener(notification, action));
    };

    /*
     * A button on the notification, not a tap on it: v3 acts on the answer in the
     * background (live/pushActions) and nothing is opened. iOS is told the answer
     * is dealt with once the listeners have finished, or after 25 seconds.
     */
    const deliverAction = (notification, response, completion) => {
        const listeners = notificationListeners.current;
        if (listeners.length === 0) {
            heldActions.current.push({ notification, response, completion, at: Date.now() });
            return;
        }
        const results = listeners.map((listener) => {
            try {
                return listener(notification, 'action', response);
            } catch {
                return undefined;
            }
        });
        const timeout = new Promise((resolve) => setTimeout(resolve, 25000));
        Promise.race([Promise.allSettled(results), timeout]).finally(() => completion?.());
    };

    // Function to add a listener
    const addNotificationListener = (callback) => {
        notificationListeners.current.push(callback);
        if (heldActions.current.length) {
            const actions = heldActions.current.splice(0);
            setTimeout(() => actions.forEach(({ notification, response, completion, at }) => (Date.now() - at < HELD_OPEN_MS ? deliverAction(notification, response, completion) : completion?.())), 0);
        }
        const held = heldOpened.current;
        if (held) {
            heldOpened.current = null;
            if (Date.now() - held.at < HELD_OPEN_MS) {
                // After the subscriber's own mount has finished, so whatever it navigates to exists.
                setTimeout(() => callback(held.notification, 'opened'), 0);
            }
        }
    };

    // Function to remove a listener
    const removeNotificationListener = (callback) => {
        notificationListeners.current = notificationListeners.current.filter((listener) => listener !== callback);
    };

    useEffect(() => {
        const registerRemoteNotifications = async () => {
            if (askOnLaunch) {
                await requestAndroidNotificationPermission();
                Notifications.registerRemoteNotifications();
                return;
            }
            // Not asked here; registered again only if the driver already said yes.
            try {
                const { status } = await checkNotifications();
                if (status === 'granted' || status === 'limited') Notifications.registerRemoteNotifications();
            } catch {
                // Nothing to check against (no native module): nothing to register.
            }
        };

        registerRemoteNotifications();

        // The push that opened the app from closed: react-native-notifications hands it over here, not as an "opened" event.
        Promise.resolve(Notifications.getInitialNotification?.())
            .then((notification) => {
                if (notification) {
                    setLastNotification(notification);
                    deliver(notification, 'opened');
                }
            })
            .catch(() => {});

        // Foreground notification handler
        const notificationDisplayedListener = Notifications.events().registerNotificationReceivedForeground((notification, completion) => {
            console.log('Notification received in foreground:', notification);
            setLastNotification(notification);
            setNotifications((prev) => [...prev, notification]);

            // Notify all listeners
            deliver(notification, 'received');

            completion({ alert: true, sound: true, badge: false });
        });

        // Notification opened handler
        const notificationOpenedListener = Notifications.events().registerNotificationOpened((notification, completion, action) => {
            if (isNavigatorAction(action?.identifier)) {
                deliverAction(notification, { identifier: action.identifier, text: action.text }, completion);
                return;
            }
            console.log('Notification opened:', notification);
            setLastNotification(notification);

            // Notify all listeners; held for the first one if none has subscribed yet.
            deliver(notification, 'opened');

            completion();
        });

        // Remote notifications registered successfully
        const registeredListener = Notifications.events().registerRemoteNotificationsRegistered((event) => {
            setDeviceToken(event.deviceToken);
            console.log('Device registered for remote notifications:', event.deviceToken);
        });

        // Failed to register for remote notifications
        const registrationFailedListener = Notifications.events().registerRemoteNotificationsRegistrationFailed((error) => {
            console.warn('Failed to register for remote notifications:', error);
        });

        // Clean up listeners on unmount
        return () => {
            notificationDisplayedListener.remove();
            notificationOpenedListener.remove();
            registeredListener.remove();
            registrationFailedListener.remove();
        };
    }, []);

    return (
        <NotificationContext.Provider value={{ notifications, lastNotification, deviceToken, addNotificationListener, removeNotificationListener }}>{children}</NotificationContext.Provider>
    );
};

export const useNotification = () => {
    const context = useContext(NotificationContext);
    if (!context) {
        throw new Error('useNotification must be used within a NotificationProvider');
    }
    return context;
};
