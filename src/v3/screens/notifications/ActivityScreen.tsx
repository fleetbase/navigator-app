/**
 * Me › Activity — design s177 (idea C) with the states of s178.
 *
 * The same notifications the bell opens, filed under what they are about: one
 * card per order or issue with that thing's own short history, one for the
 * driver's shifts, one per document; newest first. Chips filter by kind and
 * carry their unread count. Opening a card reads all of its rows and opens the
 * thing itself. Chat is untouched: dispatch's chats stay in Chat.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { useSync } from '../../shell/SyncContext';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { RoundButton } from '../../onboarding/AuthScaffold';
import { refreshNotifications, useNotifications, type NotificationItem, type NotificationKind } from '../../data/notifications';
import { EmptyNotifications, KIND_INK, NoSignalCard, NotifIcon, PushOffCard, usePushOff, whenOf, wordsOf, type NotifIconName } from './parts';
import { OrderGoneSheet, isGone, openNotification } from './open';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

/** The chips, in the mockup's order; a kind with nothing in it has no chip. */
const CHIP_KINDS: NotificationKind[] = ['order', 'issue', 'document', 'shift', 'message', 'money', 'vehicle'];

interface Group {
    key: string;
    kind: NotificationKind;
    rows: NotificationItem[];
    unread: number;
}

/** Which card a row files under: its order or issue, all shifts together, each document, dispatch's messages. */
function groupKey(item: NotificationItem): string {
    if (item.kind === 'shift') return 'shift';
    if (item.kind === 'message') return 'message';
    return `${item.kind}:${item.subject?.id ?? item.id}`;
}

const KIND_ICON: Record<NotificationKind, NotifIconName> = {
    order: 'order',
    issue: 'issue',
    document: 'document',
    shift: 'shift',
    message: 'message',
    money: 'money',
    vehicle: 'vehicle',
    other: 'info',
};

/** A row's words inside its card: the card already says which order or issue. */
function eventWords(item: NotificationItem, t: T): { title: string; line?: string } {
    const words = wordsOf(item, t);
    if (item.event === 'order_assigned' || item.event === 'order_dispatched') return { title: t('notifications.activity.assigned') };
    if (item.event === 'order_changed') return { title: item.body ?? words.title };
    if (item.event === 'issue_updated') {
        const note = typeof item.meta.note === 'string' ? item.meta.note : undefined;
        const group = typeof item.meta.group === 'string' ? t(`issues.group.${item.meta.group}`) : undefined;
        return item.meta.change === 'note' ? { title: t('notifications.activity.note'), line: note ? `“${note}”` : undefined } : { title: group ?? words.title, line: note ? `“${note}”` : undefined };
    }
    return { title: words.title, line: words.line };
}

function Card({ group, onOpen, t }: { group: Group; onOpen: () => void; t: T }) {
    const latest = group.rows[0];
    const words = wordsOf(latest, t);
    const ink = KIND_INK[group.kind];
    const kindWord = t(`notifications.kinds.${group.kind}`);
    let title: string;
    let sub: string | undefined;
    let mono = false;
    if (group.kind === 'order') {
        title = latest.subject?.label ?? (typeof latest.meta.tracking_number === 'string' ? latest.meta.tracking_number : kindWord);
        mono = !!latest.subject?.label;
        sub = latest.subject?.detail;
    } else if (group.kind === 'issue') {
        title = latest.subject?.label ?? words.title;
        const vehicle = typeof latest.meta.vehicle === 'string' ? latest.meta.vehicle : undefined;
        const plate = typeof latest.meta.plate === 'string' ? latest.meta.plate : undefined;
        sub = [kindWord, vehicle, plate].filter(Boolean).join(' · ');
    } else if (group.kind === 'shift') {
        title = t('notifications.kinds.shift');
        sub = [words.line, whenOf(latest.createdAt)].filter(Boolean).join(' · ');
    } else {
        title = group.kind === 'document' ? documentTitle(latest, t) : words.title;
        sub = [kindWord, whenOf(latest.createdAt)].filter(Boolean).join(' · ');
    }
    // An order's and an issue's own history shows under it; the rest are one line.
    const history = group.kind === 'order' || group.kind === 'issue' ? group.rows.slice(0, 5) : [];
    const gone = isGone(latest);
    return (
        <YStack borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID={`activity-${group.key}`}>
            <XStack
                alignItems="center"
                gap={10}
                paddingVertical={12}
                paddingHorizontal={14}
                onPress={onOpen}
                pressStyle={{ backgroundColor: '$surfaceRaised' }}
                accessibilityRole="button"
                accessibilityLabel={[title, sub, group.unread ? t('notifications.activity.new', { count: group.unread }) : undefined].filter(Boolean).join('. ')}
                testID={`activity-open-${group.key}`}
            >
                <NotifIcon name={gone ? 'orderGone' : KIND_ICON[group.kind]} size={20} color={gone ? 'textSecondary' : ink} strokeWidth={2.2} />
                <YStack flex={1} minWidth={0} gap={1}>
                    <Body fontFamily={mono ? '$mono' : undefined} fontSize={14} lineHeight={19} fontWeight={mono ? '600' : '800'} numberOfLines={1}>
                        {title}
                    </Body>
                    {sub ? (
                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                            {sub}
                        </Body>
                    ) : null}
                </YStack>
                {group.unread ? (
                    <XStack height={22} paddingHorizontal={8} borderRadius={11} alignItems="center" backgroundColor="$primary" flexShrink={0}>
                        <Body fontSize={12} lineHeight={16} fontWeight="800" color="#FFFFFF" tabular>
                            {t('notifications.activity.new', { count: group.unread })}
                        </Body>
                    </XStack>
                ) : null}
            </XStack>
            {history.map((item) => {
                const ev = eventWords(item, t);
                return (
                    <XStack key={item.id} gap={10} paddingLeft={26} paddingRight={14} testID={`activity-event-${item.id}`}>
                        <YStack position="absolute" left={30} top={0} bottom={0} width={2} backgroundColor="$border" />
                        <YStack width={10} height={10} borderRadius={5} marginTop={5} flexShrink={0} backgroundColor={item.read ? '$surface' : '$primary'} borderWidth={item.read ? 2 : 0} borderColor="$textMuted" />
                        <YStack flex={1} minWidth={0} gap={1} paddingBottom={12}>
                            <XStack justifyContent="space-between" gap={8}>
                                <Body flex={1} fontSize={14} lineHeight={19} fontWeight={item.read ? '600' : '700'} color={item.read ? '$textSecondary' : '$textPrimary'} numberOfLines={2}>
                                    {ev.title}
                                </Body>
                                <Body fontSize={12} lineHeight={19} tone="secondary" tabular>
                                    {whenOf(item.createdAt)}
                                </Body>
                            </XStack>
                            {ev.line ? (
                                <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={2}>
                                    {ev.line}
                                </Body>
                            ) : null}
                        </YStack>
                    </XStack>
                );
            })}
        </YStack>
    );
}

/** "Driving licence approved": the document's name with what happened to it. */
function documentTitle(item: NotificationItem, t: T): string {
    const name = typeof item.meta.document === 'string' ? item.meta.document : item.subject?.label;
    if (item.meta.released) return t('notifications.row.cleared');
    if (!name) return wordsOf(item, t).title;
    return item.meta.decision === 'rejected' ? t('notifications.activity.documentRejected', { name }) : t('notifications.activity.documentApproved', { name });
}

function Chip({ label, count, selected, onPress, testID }: { label: string; count?: number; selected: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack
            height={36}
            paddingHorizontal={12}
            alignItems="center"
            gap={6}
            flexShrink={0}
            borderRadius={18}
            borderWidth={1}
            borderColor={selected ? '$textPrimary' : '$border'}
            backgroundColor={selected ? '$textPrimary' : '$transparent'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={count ? `${label} ${count}` : label}
            testID={testID}
        >
            <Body fontSize={14} lineHeight={18} fontWeight="700" color={selected ? '$background' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
            {count ? (
                <Body fontSize={12} lineHeight={16} fontWeight="800" color="$primary" tabular>
                    {String(count)}
                </Body>
            ) : null}
        </XStack>
    );
}

export function ActivityScreen({ onBack }: { onBack?: () => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const insets = useSafeAreaInsets();
    const { isOnline } = useSync();
    const { items, status, asOf } = useNotifications();
    const pushOff = usePushOff();
    const [kind, setKind] = useState<NotificationKind | 'all'>('all');
    const [refreshing, setRefreshing] = useState(false);
    const [gone, setGone] = useState<NotificationItem | null>(null);

    useEffect(() => {
        void refreshNotifications();
    }, []);
    const refresh = useCallback(() => {
        setRefreshing(true);
        void refreshNotifications().finally(() => setRefreshing(false));
    }, []);

    const groups = useMemo(() => {
        const byKey = new Map<string, Group>();
        for (const item of items ?? []) {
            const key = groupKey(item);
            const group = byKey.get(key) ?? { key, kind: item.kind, rows: [], unread: 0 };
            group.rows.push(item);
            if (!item.read) group.unread += 1;
            byKey.set(key, group);
        }
        // The list comes newest first, so each card's first row is its newest, and the cards keep that order.
        return [...byKey.values()];
    }, [items]);

    const chips = useMemo(() => {
        const present = new Set(groups.map((group) => group.kind));
        return CHIP_KINDS.filter((k) => present.has(k)).map((k) => ({ kind: k, unread: groups.filter((group) => group.kind === k).reduce((n, group) => n + group.unread, 0) }));
    }, [groups]);

    // A chip whose last card was cleared falls back to All.
    useEffect(() => {
        if (kind !== 'all' && !chips.some((chip) => chip.kind === kind)) setKind('all');
    }, [chips, kind]);

    const shown = kind === 'all' ? groups : groups.filter((group) => group.kind === kind);

    const open = (group: Group) => {
        const latest = group.rows[0];
        // Opening a card reads every row in it.
        const opened = openNotification(latest);
        if (!opened && latest.subject?.type === 'order') setGone(latest);
    };

    return (
        <YStack flex={1} backgroundColor="$background" testID="activity-screen">
            <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={10}>
                {onBack ? <RoundButton kind="back" label={t('notifications.activity.back')} onPress={onBack} testID="activity-back" /> : null}
                <Body flex={1} fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                    {t('notifications.activity.title')}
                </Body>
            </XStack>

            {chips.length > 1 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 12 }} accessibilityRole="radiogroup" accessibilityLabel={t('notifications.activity.kindLabel')} testID="activity-chips">
                    <Chip label={t('notifications.activity.all')} selected={kind === 'all'} onPress={() => setKind('all')} testID="activity-chip-all" />
                    {chips.map((chip) => (
                        <Chip key={chip.kind} label={t(`notifications.chips.${chip.kind}`)} count={chip.unread || undefined} selected={kind === chip.kind} onPress={() => setKind(chip.kind)} testID={`activity-chip-${chip.kind}`} />
                    ))}
                </ScrollView>
            ) : null}

            <ScrollView
                style={screen}
                contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 24, gap: 10 }}
                refreshControl={<PullRefresh refreshing={refreshing} onRefresh={refresh} />}
                testID="activity-list"
            >
                {pushOff.off ? <PushOffCard onDismiss={pushOff.dismiss} t={t} /> : null}
                {!isOnline && items ? <NoSignalCard asOf={asOf} t={t} /> : null}
                {items === null ? (
                    status === 'error' ? (
                        <Body center tone="secondary" testID="activity-error">
                            {t('notifications.failed')}
                        </Body>
                    ) : (
                        <YStack gap={10} testID="activity-loading">
                            <Skeleton height={150} borderRadius={18} />
                            <Skeleton height={90} borderRadius={18} />
                        </YStack>
                    )
                ) : shown.length === 0 ? (
                    <EmptyNotifications t={t} testID="activity-empty" />
                ) : (
                    shown.map((group) => <Card key={group.key} group={group} onOpen={() => open(group)} t={t} />)
                )}
            </ScrollView>
            <OrderGoneSheet item={gone} onClose={() => setGone(null)} t={t} />
        </YStack>
    );
}

export default ActivityScreen;
