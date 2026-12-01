/**
 * The pieces the notification screens share (design section AI: the bell and
 * list of idea A, s175; Activity of idea C, s177; the states, s178).
 *
 * Coloured from the theme's tokens, as the issue screens are: the mockups'
 * #111927 card is `$surface`, #17212F `$surfaceRaised`, #223046 `$border`,
 * #13203A / #9DBBFF the primary fill and the info text, #3D7BFA the unread dot
 * (`$primary`), and the green, amber and red the feedback families.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { formatClock } from '../../format';
import { currentLocale } from '../../i18n';
import { readJSON, writeJSON } from '../../api/storage';
import { checkPermission, openSettings } from '../../permissions/permissions';
import { useColor } from '../me/parts';
import type { NotificationItem, NotificationKind } from '../../data/notifications';

type T = (key: string, options?: Record<string, unknown>) => string;

/* -- Icons: the mockups' own paths. ------------------------------------------------ */

type Shape = { d: string } | { circle: [number, number, number] } | { rect: [number, number, number, number, number] };

const SHAPES = {
    bell: [{ d: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4' }],
    bellOff: [{ d: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4M3 3l18 18' }],
    route: [{ d: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9a3 3 0 0 1 3-3h7M18 9v6a3 3 0 0 1-3 3H8' }],
    order: [{ d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' }],
    orderGone: [{ d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM8 10l8 6M16 10l-8 6' }],
    issue: [{ d: 'M12 4l9 16H3zM12 10v5M12 17.5v.5' }],
    document: [{ d: 'M6 3h9l4 4v14H6zM9 13l2 2 4-4' }],
    shift: [{ rect: [4, 5, 16, 15, 2] }, { d: 'M4 10h16M9 3v4M15 3v4' }],
    message: [{ d: 'M4 5h16v11H9l-5 4V5z' }],
    money: [{ d: 'M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7V6a2 2 0 0 1 2-2h10M16 13.5h.01' }],
    vehicle: [{ d: 'M2.5 16V7.5A1.5 1.5 0 0 1 4 6h9v10M13 9h4.5l4 4v3h-2M9 17h6.5M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' }],
    info: [{ circle: [12, 12, 9] }, { d: 'M12 8v5M12 16v.5' }],
    noSignal: [{ d: 'M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M12 20h.01' }],
    trash: [{ d: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }],
    tick: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
} satisfies Record<string, Shape[]>;

export type NotifIconName = keyof typeof SHAPES;

export function NotifIcon({ name, size = 18, color = 'textSecondary', strokeWidth = 2.4 }: { name: NotifIconName; size?: number; color?: string; strokeWidth?: number }) {
    const ink = useColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            {(SHAPES[name] as Shape[]).map((shape, i) =>
                'd' in shape ? <Path key={i} d={shape.d} /> : 'circle' in shape ? <Circle key={i} cx={shape.circle[0]} cy={shape.circle[1]} r={shape.circle[2]} /> : <Rect key={i} x={shape.rect[0]} y={shape.rect[1]} width={shape.rect[2]} height={shape.rect[3]} rx={shape.rect[4]} />
            )}
        </Svg>
    );
}

/* -- Words: what each row says. ---------------------------------------------------------- */

export type RowTone = 'brand' | 'success' | 'warning' | 'danger' | 'neutral';

export interface RowWords {
    icon: NotifIconName;
    /** The tile's colour while unread; read rows are all neutral (s175). */
    tone: RowTone;
    title: string;
    /** Shown in mono before the line: the tracking number. */
    mono?: string;
    line?: string;
}

const str = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/** "Thursday" for a time this week or next, otherwise "21 Aug". */
function dayName(iso?: string): string | undefined {
    if (!iso) return undefined;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return undefined;
    const days = Math.abs(d.getTime() - Date.now()) / 86_400_000;
    return days < 7 ? d.toLocaleDateString(currentLocale(), { weekday: 'long' }) : d.toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });
}

/** The window of a shift: "07:00–15:00". */
function span(start?: string, end?: string): string | undefined {
    if (!start) return undefined;
    return end ? `${formatClock(start)}–${formatClock(end)}` : formatClock(start);
}

/** What a row says: its own words for the kinds the app knows, the server's for the rest. */
export function wordsOf(item: NotificationItem, t: T): RowWords {
    const m = item.meta;
    const tracking = str(m.tracking_number) ?? item.subject?.label;
    switch (item.event) {
        case 'order_assigned':
        case 'order_dispatched': {
            const waypoints = num(m.waypoints);
            const pickup = str(m.scheduled_at);
            const line = [waypoints ? t('notifications.row.waypoints', { count: waypoints }) : undefined, pickup ? t('notifications.row.pickupAt', { time: formatClock(pickup) }) : undefined].filter(Boolean).join(' · ');
            return { icon: 'order', tone: 'success', title: t('notifications.row.assigned'), mono: tracking, line: line || undefined };
        }
        case 'order_changed': {
            const changes = Array.isArray(m.changes) ? (m.changes as string[]) : [];
            const route = changes.some((c) => ['waypoints', 'route', 'pickup', 'dropoff', 'sequence'].includes(c));
            return { icon: 'route', tone: 'brand', title: route ? t('notifications.row.routeChanged') : t('notifications.row.orderChanged'), mono: route ? undefined : tracking, line: item.body };
        }
        // The driver's route (route optimisation phase 4): dispatch changed it, or answered a change they proposed.
        case 'route_changed':
            return { icon: 'route', tone: 'brand', title: t('routeLive.notif.changed'), line: item.body };
        case 'route_proposal_approved':
            return { icon: 'route', tone: 'success', title: t('routeLive.notif.approved'), line: item.body };
        case 'route_proposal_declined':
            return { icon: 'route', tone: 'warning', title: t('routeLive.notif.declined'), line: item.body };
        case 'order_unassigned':
            return { icon: 'orderGone', tone: 'neutral', title: t('notifications.row.unassigned'), mono: tracking, line: item.openable ? undefined : (str(m.dropoff) ?? t('notifications.row.notYours')) };
        case 'order_canceled':
            return { icon: 'orderGone', tone: 'danger', title: t('notifications.row.canceled'), mono: tracking, line: str(m.reason) };
        case 'order_failed':
            return { icon: 'orderGone', tone: 'danger', title: t('notifications.row.failed'), mono: tracking, line: str(m.reason) };
        case 'order_completed':
            return { icon: 'order', tone: 'success', title: t('notifications.row.completed'), mono: tracking };
        case 'waypoint_completed':
            return { icon: 'order', tone: 'success', title: t('notifications.row.waypointCompleted'), mono: tracking };
        case 'issue_updated': {
            const status = str(m.group) ? t(`issues.group.${m.group}`) : undefined;
            const note = str(m.note);
            const heading = str(m.heading) ?? item.subject?.label;
            const isNote = m.change === 'note';
            return {
                icon: 'issue',
                tone: 'warning',
                title: isNote ? t('notifications.row.issueNote') : status ? t('notifications.row.issueStatus', { status }) : t('notifications.row.issue'),
                line: [heading, note ? `“${note}”` : undefined].filter(Boolean).join(' · ') || item.body,
            };
        }
        case 'driver_document_reviewed': {
            const document = str(m.document) ?? item.subject?.label;
            const approved = m.decision !== 'rejected';
            if (m.released) return { icon: 'document', tone: 'success', title: t('notifications.row.cleared'), line: t('notifications.row.allApproved') };
            return {
                icon: 'document',
                tone: approved ? 'success' : 'danger',
                title: approved ? t('notifications.row.documentApproved') : t('notifications.row.documentRejected'),
                line: approved ? [document, str(m.company) ? t('notifications.row.checkedBy', { name: str(m.company) }) : undefined].filter(Boolean).join(' · ') : [document, str(m.note)].filter(Boolean).join(' · '),
            };
        }
        case 'driver_shift_changed': {
            const start = str(m.start_at);
            const day = dayName(start);
            const window = span(start, str(m.end_at));
            const was = span(str(m.was_start_at), str(m.was_end_at));
            const isNew = m.is_new === true;
            if (m.status === 'cancelled' || m.status === 'canceled') return { icon: 'shift', tone: 'danger', title: t('notifications.row.shiftCancelled'), line: day && window ? t('notifications.row.shiftNewLine', { day, window }) : item.body };
            const line = day && window ? (isNew ? t('notifications.row.shiftNewLine', { day, window }) : was ? t('notifications.row.shiftMovedWas', { day, window, was }) : t('notifications.row.shiftMoved', { day, window })) : item.body;
            return { icon: 'shift', tone: 'brand', title: isNew ? t('notifications.row.shiftNew') : t('notifications.row.shiftChanged'), line };
        }
        case 'driver_message':
            return { icon: 'message', tone: 'brand', title: item.title ?? t('notifications.row.message'), line: item.body };
        default: {
            const icon: NotifIconName = item.kind === 'order' ? 'order' : item.kind === 'issue' ? 'issue' : item.kind === 'document' ? 'document' : item.kind === 'shift' ? 'shift' : item.kind === 'money' ? 'money' : item.kind === 'vehicle' ? 'vehicle' : 'info';
            return { icon, tone: 'brand', title: item.title ?? t('notifications.row.update'), mono: item.kind === 'order' ? tracking : undefined, line: item.body };
        }
    }
}

/** "14:16" today, "Mon" this week, "21 Aug" before. */
export function whenOf(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    if (isToday(iso)) return formatClock(iso);
    const days = (Date.now() - d.getTime()) / 86_400_000;
    return days < 6 ? d.toLocaleDateString(currentLocale(), { weekday: 'short' }) : d.toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short' });
}

export function isToday(iso?: string): boolean {
    if (!iso) return false;
    const d = new Date(iso);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

/** Bell / tab count: over 9 shows "9+" (s178 C). */
export function countText(n: number): string {
    return n > 9 ? '9+' : String(n);
}

/* -- Tiles ---------------------------------------------------------------------------------- */

const TILE: Record<RowTone, { fill: string; ink: string }> = {
    brand: { fill: '$primaryFill', ink: 'infoText' },
    success: { fill: '$successFill', ink: 'successText' },
    warning: { fill: '$warningFill', ink: 'warningText' },
    danger: { fill: '$dangerFill', ink: 'dangerText' },
    neutral: { fill: '$surfaceRaised', ink: 'textSecondary' },
};

export const KIND_INK: Record<NotificationKind, string> = {
    order: 'infoText',
    issue: 'warningText',
    document: 'successText',
    shift: 'textSecondary',
    message: 'infoText',
    money: 'successText',
    vehicle: 'textSecondary',
    other: 'textSecondary',
};

/* -- A row of the list (s175) ------------------------------------------------------------- */

/**
 * One notification: the tile, what it is, the time and the unread dot. Swiped
 * left it shows Clear (s178 G); a long press does the same for those who don't
 * swipe.
 */
export function NotificationRow({ item, first, onPress, onClear, onLongPress, t }: { item: NotificationItem; first?: boolean; onPress: () => void; onClear: () => void; onLongPress?: () => void; t: T }) {
    const words = wordsOf(item, t);
    const tile = TILE[item.read ? 'neutral' : words.tone];
    const danger = useColor('dangerText');
    const row = (
        <XStack
            alignItems="flex-start"
            gap={12}
            paddingVertical={12}
            paddingHorizontal={14}
            backgroundColor="$surface"
            borderTopWidth={first ? 0 : 1}
            borderTopColor="$border"
            onPress={onPress}
            onLongPress={onLongPress}
            pressStyle={{ backgroundColor: '$surfaceRaised' }}
            accessibilityRole="button"
            accessibilityLabel={[words.title, words.mono, words.line, whenOf(item.createdAt), item.read ? undefined : t('notifications.unread')].filter(Boolean).join('. ')}
            accessibilityActions={[{ name: 'clear', label: t('notifications.clear') }]}
            onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'clear') onClear();
            }}
            testID={`notification-${item.id}`}
        >
            <YStack width={36} height={36} borderRadius={12} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={tile.fill as never}>
                <NotifIcon name={words.icon} size={18} color={tile.ink} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={15} lineHeight={20} fontWeight={item.read ? '600' : '800'} color={item.read ? '$textSecondary' : '$textPrimary'} numberOfLines={2}>
                    {words.title}
                </Body>
                {words.mono || words.line ? (
                    <Body fontSize={13} lineHeight={18} tone="secondary" numberOfLines={2}>
                        {words.mono ? (
                            <Body fontFamily="$mono" fontSize={13} lineHeight={18} tone="secondary">
                                {words.mono}
                            </Body>
                        ) : null}
                        {words.mono && words.line ? ' · ' : ''}
                        {words.line ?? ''}
                    </Body>
                ) : null}
            </YStack>
            <YStack alignItems="flex-end" gap={6} flexShrink={0}>
                <Body fontSize={12} lineHeight={16} tone="secondary" tabular numberOfLines={1}>
                    {whenOf(item.createdAt)}
                </Body>
                {item.read ? null : <YStack width={9} height={9} borderRadius={5} backgroundColor="$primary" testID={`notification-unread-${item.id}`} />}
            </YStack>
        </XStack>
    );
    return (
        <ReanimatedSwipeable
            friction={1.6}
            rightThreshold={48}
            overshootRight={false}
            onSwipeableOpen={(direction) => {
                if (direction === 'left' || direction === 'right') onClear();
            }}
            renderRightActions={() => (
                <XStack width={96} alignItems="center" justifyContent="center" gap={6} backgroundColor="$dangerFill" testID={`notification-clear-${item.id}`}>
                    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={danger} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                        <Path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />
                    </Svg>
                    <Body fontSize={14} lineHeight={18} fontWeight="800" tone="danger">
                        {t('notifications.clear')}
                    </Body>
                </XStack>
            )}
        >
            {row}
        </ReanimatedSwipeable>
    );
}

/** The 18-radius card the rows sit in. */
export function RowCard({ children, testID }: { children: ReactNode; testID?: string }) {
    return (
        <YStack borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID={testID}>
            {children}
        </YStack>
    );
}

/** "TODAY · 3 UNREAD", "EARLIER". */
export function GroupLabel({ children, testID }: { children: string; testID?: string }) {
    return (
        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} tone="secondary" testID={testID}>
            {children.toUpperCase()}
        </Body>
    );
}

/* -- The bell on Home (s175, s178 C) ------------------------------------------------------ */

/**
 * The bell beside the online / offline chip, painted like the other chips over
 * the map, with the unread count in a red badge. No badge when all is read.
 */
export function NotificationBell({ count, onPress, skin, t }: { count: number; onPress?: () => void; skin?: Record<string, unknown>; t: T }) {
    return (
        <YStack
            width={44}
            height={44}
            borderRadius={22}
            flexShrink={0}
            alignItems="center"
            justifyContent="center"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={count ? t('notifications.bellUnread', { count }) : t('notifications.bell')}
            testID="home-notifications"
            {...skin}
        >
            <NotifIcon name="bell" size={20} color="textPrimary" strokeWidth={2.2} />
            {count > 0 ? (
                <XStack
                    position="absolute"
                    top={-2}
                    right={-4}
                    minWidth={18}
                    height={18}
                    paddingHorizontal={5}
                    borderRadius={9}
                    alignItems="center"
                    justifyContent="center"
                    backgroundColor="$danger"
                    pointerEvents="none"
                    testID="home-notifications-count"
                >
                    <Body fontSize={11} lineHeight={14} fontWeight="800" color="#FFFFFF" tabular>
                        {countText(count)}
                    </Body>
                </XStack>
            ) : null}
        </YStack>
    );
}

/* -- States (s178) ------------------------------------------------------------------------- */

/** A: nothing yet, or everything cleared. */
export function EmptyNotifications({ t, testID }: { t: T; testID?: string }) {
    return (
        <YStack alignItems="center" gap={8} paddingVertical={28} paddingHorizontal={12} testID={testID}>
            <YStack width={56} height={56} borderRadius={28} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                <NotifIcon name="bell" size={26} color="textSecondary" strokeWidth={2.2} />
            </YStack>
            <Body fontSize={17} lineHeight={22} fontWeight="800">
                {t('notifications.empty.title')}
            </Body>
            <Body fontSize={14} lineHeight={19} color="$textSecondary" center maxWidth={280}>
                {t('notifications.empty.body')}
            </Body>
        </YStack>
    );
}

/** E: no signal, the last list the phone has and when it was read. */
export function NoSignalCard({ asOf, t }: { asOf: number | null; t: T }) {
    return (
        <XStack alignItems="flex-start" gap={12} paddingVertical={10} paddingHorizontal={12} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$textMuted" accessible accessibilityLabel={t('notifications.offline.title', { time: asOf ? formatClock(new Date(asOf).toISOString()) : '—' })} testID="notifications-offline">
            <YStack width={32} height={32} borderRadius={16} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" flexShrink={0}>
                <NotifIcon name="noSignal" size={16} color="textSecondary" />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={15} lineHeight={20} fontWeight="800">
                    {asOf ? t('notifications.offline.title', { time: formatClock(new Date(asOf).toISOString()) }) : t('notifications.offline.titleNoTime')}
                </Body>
                <Body fontSize={13} lineHeight={18} color="$textSecondary">
                    {t('notifications.offline.body')}
                </Body>
            </YStack>
        </XStack>
    );
}

const PUSH_OFF_KEY = 'notifications.pushOffDismissedAt';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether the phone will not show this app's pushes, and the card has not been put away this week. */
export function usePushOff(): { off: boolean; dismiss: () => void } {
    const [off, setOff] = useState(false);
    useEffect(() => {
        let alive = true;
        const dismissedAt = readJSON<number>(PUSH_OFF_KEY, 0);
        if (dismissedAt && Date.now() - dismissedAt < WEEK_MS) return;
        checkPermission('notifications')
            .then((state) => {
                if (alive) setOff(state === 'denied' || state === 'blocked');
            })
            .catch(() => undefined);
        return () => {
            alive = false;
        };
    }, []);
    return {
        off,
        dismiss: () => {
            writeJSON(PUSH_OFF_KEY, Date.now());
            setOff(false);
        },
    };
}

/** H: notifications are off, flagged once at the top of the list, with the way to fix it. Dismissable for 7 days. */
export function PushOffCard({ onDismiss, t }: { onDismiss: () => void; t: T }) {
    const quiet = useColor('textSecondary');
    return (
        <YStack gap={8} testID="notifications-push-off">
            <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor="$warningFill" borderWidth={1.5} borderColor="$warningBorder" accessible accessibilityRole="alert" accessibilityLabel={`${t('notifications.pushOff.title')}. ${t('notifications.pushOff.body')}`}>
                <YStack width={40} height={40} borderRadius={20} backgroundColor="$warningFill" alignItems="center" justifyContent="center" flexShrink={0}>
                    <NotifIcon name="bellOff" size={20} color="warningText" strokeWidth={2.6} />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800" color="$warningText">
                        {t('notifications.pushOff.title')}
                    </Body>
                    <Body fontSize={14} lineHeight={19} color="$textSecondary">
                        {t('notifications.pushOff.body')}
                    </Body>
                </YStack>
                <Pressable onPress={onDismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('notifications.pushOff.dismiss')} testID="notifications-push-off-dismiss">
                    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={quiet} strokeWidth={2.6} strokeLinecap="round">
                        <Path d="M6 6l12 12M18 6L6 18" />
                    </Svg>
                </Pressable>
            </XStack>
            <XStack
                height={52}
                alignItems="center"
                justifyContent="center"
                borderRadius={16}
                backgroundColor="$primary"
                onPress={() => void openSettings().catch(() => undefined)}
                pressStyle={{ opacity: 0.85 }}
                accessibilityRole="button"
                testID="notifications-push-off-settings"
            >
                <Body fontSize={17} lineHeight={22} fontWeight="800" color="$onPrimary">
                    {t('notifications.pushOff.action')}
                </Body>
            </XStack>
        </YStack>
    );
}

/** F: "3 marked as read · Undo", above the tab bar for 5 seconds. */
export function MarkedToast({ count, onUndo, bottom, t }: { count: number; onUndo: () => void; bottom: number; t: T }) {
    return (
        <XStack
            position="absolute"
            left={16}
            right={16}
            bottom={bottom}
            height={52}
            alignItems="center"
            gap={12}
            paddingLeft={16}
            paddingRight={8}
            borderRadius={16}
            backgroundColor="$textPrimary"
            accessibilityLiveRegion="polite"
            testID="notifications-marked"
        >
            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" color="$background" numberOfLines={1}>
                {t('notifications.markedRead', { count })}
            </Body>
            <XStack height={40} paddingHorizontal={14} borderRadius={12} alignItems="center" onPress={onUndo} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" accessibilityLabel={t('notifications.undo')} testID="notifications-undo">
                <Body fontSize={15} lineHeight={20} fontWeight="800" color="$primary">
                    {t('notifications.undo')}
                </Body>
            </XStack>
        </XStack>
    );
}
