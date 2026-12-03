/**
 * Notifications — design s175 (idea A) with the states of s178.
 *
 * The bell on Home opens this, pushed over Home. Everything dispatch and the
 * system sent except chat: orders assigned, changed or taken off, issue
 * updates, documents reviewed, shift changes, dispatch's messages. Grouped
 * Today and Earlier; a blue dot is unread and opening a row reads it; each row
 * opens what it is about, and a row about an order that is no longer the
 * driver's explains itself instead (D). Swipe or long-press clears one (G);
 * "Mark all read" can be undone for 5 seconds (F). Offline it shows the last
 * list the phone has and when it was read (E); when pushes are off it says so
 * once, at the top (H).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { useSync } from '../../shell/SyncContext';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { RoundButton } from '../../onboarding/AuthScaffold';
import {
    clearNotification,
    markAllNotificationsRead,
    markNotificationsUnread,
    refreshNotifications,
    useNotifications,
    type NotificationItem,
} from '../../data/notifications';
import { EmptyNotifications, GroupLabel, MarkedToast, NoSignalCard, NotificationRow, PushOffCard, RowCard, isToday, usePushOff } from './parts';
import { OrderGoneSheet, openNotification } from './open';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

export function NotificationsScreen({ onBack }: { onBack?: () => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const insets = useSafeAreaInsets();
    const { isOnline } = useSync();
    const { items, status, asOf } = useNotifications();
    const pushOff = usePushOff();
    const [refreshing, setRefreshing] = useState(false);
    const [gone, setGone] = useState<NotificationItem | null>(null);
    const [marked, setMarked] = useState<string[] | null>(null);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Opening the list asks for it again.
    useEffect(() => {
        void refreshNotifications();
    }, []);
    useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
    }, []);

    const refresh = useCallback(() => {
        setRefreshing(true);
        void refreshNotifications().finally(() => setRefreshing(false));
    }, []);

    const { today, earlier, unreadToday } = useMemo(() => {
        const all = items ?? [];
        const todayRows = all.filter((item) => isToday(item.createdAt));
        return { today: todayRows, earlier: all.filter((item) => !isToday(item.createdAt)), unreadToday: todayRows.filter((item) => !item.read).length };
    }, [items]);
    const anyUnread = (items ?? []).some((item) => !item.read);

    const open = (item: NotificationItem) => {
        if (!openNotification(item) && item.subject?.type === 'order') setGone(item);
    };

    const markAll = () => {
        const ids = markAllNotificationsRead();
        if (!ids.length) return;
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setMarked(ids);
        toastTimer.current = setTimeout(() => setMarked(null), 5000);
    };
    const undo = () => {
        if (marked) markNotificationsUnread(marked);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setMarked(null);
    };

    const section = (rows: NotificationItem[], testID: string) => (
        <RowCard testID={testID}>
            {rows.map((item, i) => (
                <NotificationRow key={item.id} item={item} first={i === 0} onPress={() => open(item)} onClear={() => clearNotification(item.id)} onLongPress={() => clearNotification(item.id)} t={t} />
            ))}
        </RowCard>
    );

    return (
        <YStack flex={1} backgroundColor="$background" testID="notifications-screen">
            <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={10}>
                {onBack ? <RoundButton kind="back" label={t('notifications.backHome')} onPress={onBack} testID="notifications-back" /> : null}
                <Body flex={1} fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                    {t('notifications.title')}
                </Body>
                {anyUnread ? (
                    <XStack height={36} paddingHorizontal={12} borderRadius={18} borderWidth={1} borderColor="$border" alignItems="center" onPress={markAll} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" testID="notifications-mark-all">
                        <Body fontSize={14} lineHeight={18} fontWeight="700" color="$infoText" numberOfLines={1}>
                            {t('notifications.markAll')}
                        </Body>
                    </XStack>
                ) : null}
            </XStack>

            <ScrollView
                style={screen}
                contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: insets.bottom + (marked ? 88 : 24), gap: 12 }}
                refreshControl={<PullRefresh refreshing={refreshing} onRefresh={refresh} />}
                testID="notifications-list"
            >
                {pushOff.off ? <PushOffCard onDismiss={pushOff.dismiss} t={t} /> : null}
                {!isOnline && items ? <NoSignalCard asOf={asOf} t={t} /> : null}

                {items === null ? (
                    status === 'error' ? (
                        <YStack gap={12}>
                            {!isOnline ? <NoSignalCard asOf={null} t={t} /> : null}
                            <Body center tone="secondary" testID="notifications-error">
                                {t('notifications.failed')}
                            </Body>
                        </YStack>
                    ) : (
                        <YStack gap={12} testID="notifications-loading">
                            <Skeleton height={16} width={140} borderRadius={8} />
                            <Skeleton height={220} borderRadius={18} />
                        </YStack>
                    )
                ) : items.length === 0 ? (
                    <EmptyNotifications t={t} testID="notifications-empty" />
                ) : (
                    <>
                        {today.length ? (
                            <>
                                <GroupLabel testID="notifications-today">{unreadToday ? t('notifications.todayUnread', { count: unreadToday }) : t('notifications.today')}</GroupLabel>
                                {section(today, 'notifications-today-rows')}
                            </>
                        ) : null}
                        {earlier.length ? (
                            <>
                                <GroupLabel testID="notifications-earlier">{t('notifications.earlier')}</GroupLabel>
                                {section(earlier, 'notifications-earlier-rows')}
                            </>
                        ) : null}
                    </>
                )}
            </ScrollView>

            {marked ? <MarkedToast count={marked.length} onUndo={undo} bottom={insets.bottom + 16} t={t} /> : null}
            <OrderGoneSheet item={gone} onClose={() => setGone(null)} t={t} />
        </YStack>
    );
}

export default NotificationsScreen;
