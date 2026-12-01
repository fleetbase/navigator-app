/**
 * Opening a notification: the row, the Activity card and the push all land on
 * the same screen (s175 note 4), and opening it reads it.
 *
 * A row about an order that is no longer the driver's (taken off them,
 * canceled) does not open a dead screen: it opens a sheet that says so (s178 D).
 */
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { SheetModal } from '../../ui/SheetModal';
import { navigationRef, navigateWhenReady, openDocuments, openOrder } from '../../navigation/navigationRef';
import { openIssue } from '../IssueUpdateSheet';
import { openRoute } from '../../navigation/routeNav';
import { noteDispatchMessage } from '../../realtime/driverSignals';
import { markNotificationsRead, markSubjectRead, type NotificationItem } from '../../data/notifications';
import { NotifIcon, wordsOf } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;

/** Whether the row is about an order the driver no longer holds. */
export function isGone(item: NotificationItem): boolean {
    return item.subject?.type === 'order' && !item.openable;
}

/**
 * Reads the row (and everything else about the same thing) and goes where it
 * points. Returns false when there is nowhere to go — the caller shows why.
 */
export function openNotification(item: NotificationItem): boolean {
    if (item.subject?.id) markSubjectRead(item.subject.id);
    else markNotificationsRead([item.id]);

    if (isGone(item)) return false;
    const link = item.link;
    if (!link) return item.kind === 'message' ? openMessage(item) : false;
    switch (link.screen) {
        case 'order':
            if (link.id) openOrder(link.id);
            return !!link.id;
        case 'issue':
            if (link.id) openIssue(link.id);
            return !!link.id;
        case 'documents':
            openDocuments();
            return true;
        case 'shifts':
            // The driver's shifts are the schedule view of Jobs.
            navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'OrdersHome', params: { mode: 'schedule' } }), 'Orders');
            return true;
        case 'vehicle':
            navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'MyVehicle', initial: false }), 'Account');
            return true;
        case 'money':
            navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'Earnings', initial: false }), 'Account');
            return true;
        case 'route':
            // A route change, or dispatch's answer to one the driver proposed: Jobs › Route.
            openRoute();
            return true;
        case 'message':
            return openMessage(item);
        default:
            return false;
    }
}

/** Dispatch's message, shown whole in its sheet. */
function openMessage(item: NotificationItem): boolean {
    noteDispatchMessage({ title: item.title, body: item.body ?? '', sentBy: typeof item.meta.sent_by === 'string' ? item.meta.sent_by : undefined, opened: true });
    return true;
}

/** s178 D: the row can't open what isn't yours. */
export function OrderGoneSheet({ item, onClose, t }: { item: NotificationItem | null; onClose: () => void; t: T }) {
    const insets = useSafeAreaInsets();
    const words = item ? wordsOf(item, t) : null;
    const canceled = item?.event === 'order_canceled' || item?.event === 'order_failed';
    return (
        <SheetModal visible={!!item} onClose={onClose} dismissLabel={t('common.dismiss')} testID="notification-gone">
            <YStack paddingTop={10} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={12} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$background" borderTopWidth={1} borderColor="$border">
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" />
                {item && words ? (
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                        <XStack alignItems="center" gap={12} minHeight={60} paddingVertical={10} paddingHorizontal={14}>
                            <YStack flex={1} minWidth={0} gap={2}>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                    {words.title}
                                </Body>
                                <Body fontSize={13} lineHeight={18} tone="secondary" numberOfLines={1}>
                                    {words.mono ? (
                                        <Body fontFamily="$mono" fontSize={13} lineHeight={18} tone="secondary">
                                            {words.mono}
                                        </Body>
                                    ) : null}
                                    {words.mono && (item.subject?.detail || item.meta.dropoff) ? ' · ' : ''}
                                    {typeof item.meta.dropoff === 'string' ? item.meta.dropoff : (item.subject?.detail ?? '')}
                                </Body>
                            </YStack>
                        </XStack>
                    </YStack>
                ) : null}
                <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$textMuted" accessible accessibilityLabel={`${t(canceled ? 'notifications.gone.canceledTitle' : 'notifications.gone.title')}. ${t(canceled ? 'notifications.gone.canceledBody' : 'notifications.gone.body')}`}>
                    <YStack width={40} height={40} borderRadius={20} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" flexShrink={0}>
                        <NotifIcon name="info" size={20} color="textSecondary" />
                    </YStack>
                    <YStack flex={1} minWidth={0} gap={2}>
                        <Body fontSize={17} lineHeight={22} fontWeight="800">
                            {t(canceled ? 'notifications.gone.canceledTitle' : 'notifications.gone.title')}
                        </Body>
                        <Body fontSize={14} lineHeight={19} color="$textSecondary">
                            {t(canceled ? 'notifications.gone.canceledBody' : 'notifications.gone.body')}
                        </Body>
                    </YStack>
                </XStack>
                <XStack
                    height={52}
                    alignItems="center"
                    justifyContent="center"
                    borderRadius={16}
                    backgroundColor="$surfaceRaised"
                    borderWidth={1}
                    borderColor="$textMuted"
                    onPress={() => {
                        onClose();
                        navigateWhenReady(() => navigationRef.navigate('Inbox'), 'Inbox');
                    }}
                    pressStyle={{ opacity: 0.85 }}
                    accessibilityRole="button"
                    testID="notification-gone-message"
                >
                    <Body fontSize={17} lineHeight={22} fontWeight="800">
                        {t('notifications.gone.messageDispatch')}
                    </Body>
                </XStack>
            </YStack>
        </SheetModal>
    );
}
