/**
 * Registering this phone for remote push.
 *
 * The OS permission prompt is shown from the notifications step of onboarding
 * (or the permissions primer), never at launch, so registration starts there.
 * On later launches the host (NotificationProvider) registers again only when
 * permission was already granted, so the device token stays fresh without
 * asking anything.
 */
import { Platform } from 'react-native';
import { Notifications } from 'react-native-notifications';

export function registerForRemotePush(): void {
    if (Platform.OS === 'web') return;
    try {
        Notifications.registerRemoteNotifications();
    } catch {
        // No native module (a test, a stripped build): there is nothing to register with.
    }
}
