/**
 * Notifications (design section AI): the list the bell on Home opens, pushed
 * over Home so Home stays the active tab (s175), and Me › Activity (s177).
 */
import NotificationsScreen from '../../screens/notifications/NotificationsScreen';
import ActivityScreen from '../../screens/notifications/ActivityScreen';
import type { Nav } from '../session';

export function NotificationsRoute({ navigation }: { navigation: Nav }) {
    return <NotificationsScreen onBack={navigation.goBack} />;
}

export function ActivityRoute({ navigation }: { navigation: Nav }) {
    return <ActivityScreen onBack={navigation.goBack} />;
}
