/**
 * Chat — the inbox, design round 3 (`Inbox.dc.html`).
 *
 * The screen draws its own header now (the shell has none): the title, a
 * search over the chats already loaded, and the one action, starting a chat.
 * Under it, four filters that each mean something the server can answer:
 *
 *   - **Unread**: `unread_count`, which the API works out for the person asking.
 *   - **Waypoints**: chats linked to an order (`meta.order_public_id`).
 *   - **Groups**: more than two people in the room.
 *
 * There is no "dispatch" chat and no online dot: the platform has neither a
 * built-in dispatch channel nor presence for anyone signed in through this app.
 *
 * The list keeps to live work (design s269 + s268's swipe, `data/chatShelf`):
 * chats for finished orders shelve themselves under "Finished orders" at the
 * foot of the list, and any chat swipes away into "Hidden chats". Both come back
 * on their own when someone says something new.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { XStack, YStack, useTheme } from 'tamagui';
import { FlatList, ScrollView } from '../ui/Scroll';
import { Body, Secondary } from '../ui/Text';
import { Field } from '../ui/Field';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { space } from '../theme/tokens';
import { useTranslation } from '../i18n/useTranslation';
import { useSync } from '../shell';
import { useTabBarSpace } from '../navigation/TabBar';
import { useTopInset } from '../navigation/useTopInset';
import { useChatChannels, channelOrderId, isGroupChannel, otherParticipants, useHiddenChats, hideChats, unhideChats, isHidden, isShelved, lastActivity, type ChatChannelRecord } from '../data';
import { ChannelCard } from './chat/ChannelCard';
import { Entrance } from './chat/Entrance';
import { ChatIcon } from './chat/icons';
import { chatName, chatOrderLabel } from './chat/naming';
import { PullRefresh } from '../ui/PullRefresh';
import { SwipeAction } from './chat/SwipeAction';
import { UndoToast } from './fuel/parts';

type Filter = 'all' | 'unread' | 'waypoints' | 'groups';
type View = 'list' | 'finished' | 'hidden';
type Row = ChatChannelRecord | { section: string };
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const UNDO_MS = 6000;
const FILTERS: Filter[] = ['all', 'unread', 'waypoints', 'groups'];

function matchesFilter(channel: ChatChannelRecord, filter: Filter): boolean {
    if (filter === 'unread') return (Number(channel.unread_count) || 0) > 0;
    if (filter === 'waypoints') return !!channelOrderId(channel);
    if (filter === 'groups') return isGroupChannel(channel);
    return true;
}

function HeaderButton({ icon, primary, active, label, onPress, testID }: { icon: 'search' | 'plus' | 'close' | 'back'; primary?: boolean; active?: boolean; label: string; onPress?: () => void; testID: string }) {
    const theme = useTheme();
    return (
        <YStack
            width={44}
            height={44}
            borderRadius={22}
            alignItems="center"
            justifyContent="center"
            backgroundColor={primary ? '$primary' : active ? '$surfaceRaised' : '$surface'}
            borderWidth={primary ? 0 : 1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={active === undefined ? undefined : { expanded: active }}
            testID={testID}
        >
            <ChatIcon name={icon} size={20} color={(primary ? theme.onPrimary?.val : theme.textPrimary?.val) as string} strokeWidth={primary ? 2.6 : 2.4} />
        </YStack>
    );
}

function FilterChip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID: string }) {
    return (
        <XStack
            height={36}
            paddingHorizontal={14}
            alignItems="center"
            borderRadius={18}
            // The chosen chip is inverted, so it is told apart by fill as well as by colour.
            backgroundColor={on ? '$textPrimary' : '$transparent'}
            borderWidth={1}
            borderColor={on ? '$textPrimary' : '$border'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            testID={testID}
        >
            <Body fontSize={14} lineHeight={18} fontWeight="700" color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

function ShelfRow({ label, count, onPress, testID }: { label: string; count: number; onPress: () => void; testID: string }) {
    const theme = useTheme();
    return (
        <XStack
            minHeight={56}
            paddingHorizontal={space[4]}
            alignItems="center"
            gap={space[3]}
            borderRadius={18}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${count}`}
            testID={testID}
        >
            <Body flex={1} fontSize={16} lineHeight={22} fontWeight="700" numberOfLines={1}>
                {label}
            </Body>
            <Secondary tabular fontWeight="700">
                {count}
            </Secondary>
            <ChatIcon name="chevron" size={18} color={theme.textMuted?.val as string} />
        </XStack>
    );
}

function Empty({ title, body, action, testID }: { title: string; body: string; action?: { label: string; onPress: () => void }; testID: string }) {
    const theme = useTheme();
    return (
        <YStack flex={1} alignItems="center" justifyContent="center" gap={space[3]} paddingHorizontal={space[5]} testID={testID}>
            <YStack width={64} height={64} borderRadius={32} backgroundColor="$surface" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center">
                <ChatIcon name="send" size={26} color={theme.textSecondary?.val as string} />
            </YStack>
            <Body fontSize={20} lineHeight={26} fontWeight="800" textAlign="center">
                {title}
            </Body>
            <Secondary textAlign="center">{body}</Secondary>
            {action ? (
                <Button marginTop={space[2]} paddingHorizontal={space[5]} onPress={action.onPress} testID={`${testID}-action`}>
                    {action.label}
                </Button>
            ) : null}
        </YStack>
    );
}

export function InboxScreen({
    userId,
    reloadToken,
    onOpenChannel,
    onCompose,
}: {
    userId?: string;
    reloadToken?: number;
    onOpenChannel?: (channel: ChatChannelRecord) => void;
    onCompose?: () => void;
}) {
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const tabBarSpace = useTabBarSpace();
    const topInset = useTopInset();
    const { channels: allChannels, isLoading, isRefreshing, failed, error, refresh, retry } = useChatChannels(reloadToken);
    const [filter, setFilter] = useState<Filter>('all');
    const [view, setView] = useState<View>('list');
    const hiddenMap = useHiddenChats();

    // Three shelves: live work, chats for finished orders, chats swiped away.
    const { live, finished, hidden } = useMemo(() => {
        const now = Date.now();
        const buckets = { live: [] as ChatChannelRecord[], finished: [] as ChatChannelRecord[], hidden: [] as ChatChannelRecord[] };
        for (const channel of allChannels ?? []) {
            if (isHidden(channel, hiddenMap)) buckets.hidden.push(channel);
            else if (isShelved(channel, now)) buckets.finished.push(channel);
            else buckets.live.push(channel);
        }
        return buckets;
    }, [allChannels, hiddenMap]);

    const [searching, setSearching] = useState(false);
    const [query, setQuery] = useState('');
    const needle = searching ? query.trim().toLowerCase() : '';

    // A search on the main list looks in finished chats too: a driver may be
    // looking for yesterday's customer.
    const channels = view === 'finished' ? finished : view === 'hidden' ? hidden : needle ? [...live, ...finished] : live;

    const [toast, setToast] = useState<{ text: string; undo: () => void } | null>(null);
    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const showToast = useCallback((text: string, undo: () => void) => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast({ text, undo });
        toastTimer.current = setTimeout(() => setToast(null), UNDO_MS);
    }, []);
    useEffect(() => () => {
        if (toastTimer.current) clearTimeout(toastTimer.current);
    }, []);

    const hideOne = useCallback(
        (channel: ChatChannelRecord) => {
            hideChats([channel.id]);
            showToast(t('chat.shelf.hiddenOne'), () => unhideChats([channel.id]));
        },
        [showToast, t]
    );
    const showOne = useCallback(
        (channel: ChatChannelRecord) => {
            unhideChats([channel.id]);
            showToast(t('chat.shelf.shownOne'), () => hideChats([channel.id]));
        },
        [showToast, t]
    );
    const clearFinished = useCallback(() => {
        const ids = finished.map((channel) => channel.id);
        hideChats(ids);
        setView('list');
        showToast(t('chat.shelf.hiddenMany', { count: ids.length }), () => unhideChats(ids));
    }, [finished, showToast, t]);

    const shown = useMemo(() => {
        return channels.filter((channel) => {
            if (view === 'list' && !matchesFilter(channel, filter)) return false;
            if (!needle) return true;
            // What a driver would remember a chat by: its name, who is in it, its order, the last thing said.
            const haystack = [
                chatName(channel, userId, t),
                channel.name,
                ...otherParticipants(channel, userId).map((p) => p.name),
                chatOrderLabel(channel)?.label,
                channel.last_message?.content,
            ];
            return haystack.some((value) => typeof value === 'string' && value.toLowerCase().includes(needle));
        });
    }, [channels, filter, needle, t, userId, view]);

    // Finished orders read by when they went quiet: this week, then earlier.
    const rows = useMemo<Row[]>(() => {
        if (view !== 'finished' || needle) return shown;
        const cutoff = Date.now() - WEEK_MS;
        const sorted = [...shown].sort((a, b) => lastActivity(b) - lastActivity(a));
        const recent = sorted.filter((channel) => lastActivity(channel) >= cutoff);
        const older = sorted.filter((channel) => lastActivity(channel) < cutoff);
        return [
            ...(recent.length ? [{ section: t('chat.shelf.thisWeek') }, ...recent] : []),
            ...(older.length ? [{ section: t('chat.shelf.earlier') }, ...older] : []),
        ];
    }, [needle, shown, t, view]);

    const renderItem = useCallback(
        ({ item, index }: { item: Row; index: number }) => {
            if ('section' in item) {
                return (
                    <Secondary fontSize={13} lineHeight={18} fontWeight="800" textTransform="uppercase" letterSpacing={0.6} paddingTop={index ? space[3] : 0} accessibilityRole="header">
                        {item.section}
                    </Secondary>
                );
            }
            const restoring = view === 'hidden';
            return (
                <Entrance index={index}>
                    <SwipeAction
                        label={restoring ? t('chat.shelf.show') : t('chat.shelf.hide')}
                        tone={restoring ? 'brand' : 'danger'}
                        onAction={() => (restoring ? showOne(item) : hideOne(item))}
                        testID={`inbox-swipe-${item.id}`}
                    >
                        <ChannelCard channel={item} userId={userId} t={t} onPress={onOpenChannel ? () => onOpenChannel(item) : undefined} />
                    </SwipeAction>
                </Entrance>
            );
        },
        [hideOne, onOpenChannel, showOne, t, userId, view]
    );

    const openShelf = useCallback((next: View) => {
        setView(next);
        setSearching(false);
        setQuery('');
    }, []);

    const toggleSearch = useCallback(() => {
        setSearching((on) => !on);
        setQuery('');
    }, []);

    const onShelf = view !== 'list';
    const header = (
        <YStack>
            <XStack alignItems="center" justifyContent="space-between" gap={space[3]} paddingHorizontal={space[4]} paddingTop={topInset + space[2]} paddingBottom={space[3]}>
                <XStack flex={1} alignItems="center" gap={space[3]}>
                    {onShelf ? <HeaderButton icon="back" label={t('chat.shelf.back')} onPress={() => openShelf('list')} testID="inbox-shelf-back" /> : null}
                    <Body flex={1} fontSize={onShelf ? 24 : 30} lineHeight={onShelf ? 30 : 36} fontWeight="800" letterSpacing={-0.6} numberOfLines={1} accessibilityRole="header" testID="inbox-title">
                        {view === 'finished' ? t('chat.shelf.finished') : view === 'hidden' ? t('chat.shelf.hidden') : t('chat.title')}
                    </Body>
                </XStack>
                <XStack gap={space[2]}>
                    <HeaderButton icon={searching ? 'close' : 'search'} active={searching} label={searching ? t('chat.search.close') : t('chat.search.open')} onPress={toggleSearch} testID="inbox-search-toggle" />
                    {onCompose && !onShelf ? <HeaderButton icon="plus" primary label={t('chat.newChat')} onPress={onCompose} testID="inbox-compose" /> : null}
                </XStack>
            </XStack>

            {searching ? (
                <YStack paddingHorizontal={space[4]} paddingBottom={space[3]}>
                    <Field value={query} onChangeText={setQuery} placeholder={t('chat.search.placeholder')} autoCapitalize="none" testID="inbox-search" />
                </YStack>
            ) : null}

            {onShelf && !searching ? (
                <Secondary paddingHorizontal={space[4]} paddingBottom={space[3]}>
                    {view === 'finished' ? t('chat.shelf.finishedHint') : t('chat.shelf.hiddenHint')}
                </Secondary>
            ) : null}
        </YStack>
    );

    if (isLoading) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="inbox-loading">
                {header}
                <YStack paddingHorizontal={space[4]} gap={space[2]}>
                    <Skeleton height={124} borderRadius={18} />
                    <Skeleton height={124} borderRadius={18} />
                    <Skeleton height={124} borderRadius={18} />
                </YStack>
            </YStack>
        );
    }

    // Nothing read and nothing kept (`channels` below is always a list, so it cannot say).
    if (failed && !allChannels) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="inbox-error">
                {header}
                <YStack flex={1} padding={space[4]} paddingBottom={tabBarSpace} justifyContent="center">
                    <FailureState error={error} isOnline={isOnline} onRetry={retry} t={t} testID="inbox-error" />
                </YStack>
            </YStack>
        );
    }

    const hasChats = (allChannels ?? []).length > 0;
    const narrowed = filter !== 'all' || needle.length > 0;

    const footer =
        view === 'list' && !narrowed && (finished.length || hidden.length) ? (
            <YStack gap={space[2]} paddingTop={live.length ? space[4] : 0}>
                {finished.length ? <ShelfRow label={t('chat.shelf.finished')} count={finished.length} onPress={() => openShelf('finished')} testID="inbox-shelf-finished" /> : null}
                {hidden.length ? <ShelfRow label={t('chat.shelf.hidden')} count={hidden.length} onPress={() => openShelf('hidden')} testID="inbox-shelf-hidden" /> : null}
            </YStack>
        ) : view === 'finished' && !needle && finished.length ? (
            <YStack paddingTop={space[5]}>
                <Button variant="secondary" onPress={clearFinished} testID="inbox-shelf-clear">
                    {t('chat.shelf.clearAll')}
                </Button>
            </YStack>
        ) : null;

    const empty =
        view !== 'list' && !needle ? (
            <Empty testID="inbox-shelf-empty" title={view === 'finished' ? t('chat.shelf.emptyFinished') : t('chat.shelf.emptyHidden')} body={view === 'finished' ? t('chat.shelf.finishedHint') : t('chat.shelf.hiddenHint')} action={{ label: t('chat.shelf.back'), onPress: () => openShelf('list') }} />
        ) : hasChats && narrowed ? (
            <Empty testID="inbox-no-matches" title={t('chat.empty.noMatchesTitle')} body={t('chat.empty.noMatchesBody')} action={{ label: t('chat.empty.showAll'), onPress: () => { setFilter('all'); setQuery(''); setSearching(false); } }} />
        ) : live.length === 0 && hasChats ? null : (
            <Empty testID="inbox-empty" title={t('chat.empty.title')} body={t('chat.empty.body')} action={onCompose ? { label: t('chat.newChat'), onPress: onCompose } : undefined} />
        );

    return (
        <YStack flex={1} backgroundColor="$background" testID="inbox-screen">
            {header}

            {/* Filters only once there is something to filter. */}
            {hasChats && !onShelf ? (
                <YStack paddingBottom={space[3]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[2], paddingHorizontal: space[4] }} testID="inbox-filters">
                        {FILTERS.map((key) => (
                            <FilterChip key={key} label={t(`chat.filters.${key}`)} on={filter === key} onPress={() => setFilter(key)} testID={`inbox-filter-${key}`} />
                        ))}
                    </ScrollView>
                </YStack>
            ) : null}

            <FlatList
                data={rows}
                keyExtractor={(row) => ('section' in row ? `section-${row.section}` : row.id)}
                renderItem={renderItem}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                ItemSeparatorComponent={Gap}
                contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space[4], paddingBottom: tabBarSpace }}
                refreshControl={<PullRefresh refreshing={isRefreshing} onRefresh={refresh} />}
                ListEmptyComponent={empty}
                ListFooterComponent={footer}
                testID="inbox-list"
            />

            {toast ? (
                <YStack position="absolute" left={space[4]} right={space[4]} bottom={tabBarSpace + space[2]}>
                    <UndoToast
                        text={toast.text}
                        undoLabel={t('chat.shelf.undo')}
                        onUndo={() => {
                            toast.undo();
                            setToast(null);
                        }}
                        testID="inbox-undo"
                    />
                </YStack>
            ) : null}
        </YStack>
    );
}

function Gap() {
    return <YStack height={space[2]} />;
}

export default InboxScreen;
