/**
 * The pieces the issue screens share (design round 3: Issues A to D and the
 * states board), so the list, the thread, the report form and the update sheet
 * never disagree about how urgency and status are drawn.
 *
 * Coloured from the theme's tokens, as the inspection screens are: the
 * mockups' #111927 card is `$surface`, their #17212F chip `$surfaceRaised`,
 * their #223046 hairline `$border`, their #13213B / #9DBBFF pair the primary
 * fill and the info text, and the green, amber and red the feedback families.
 */
import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { humanizeTerm } from '../../data/useIssues';
import { instantOf } from '../../data/issueFollow';
import { formatClock, formatDay } from '../../format';
import { RoundButton } from '../../onboarding/AuthScaffold';
import { useColor } from './parts';
import { groupOf, needsYou, normalizeTerm, priorityLook, typeOf, categoryLabel, urgencyOf, type IssueGroup } from './issueTaxonomy';

type T = (key: string, options?: Record<string, unknown>) => string;

/* -- Icons: the mockups' own paths. ------------------------------------------------ */

type Shape = { d: string; fill?: boolean } | { circle: [number, number, number]; fill?: boolean } | { rect: [number, number, number, number, number] };

const SHAPES = {
    ring: [{ circle: [12, 12, 8] }],
    progress: [{ d: 'M20 12a8 8 0 1 1-3-6.2M20 4v5h-5' }],
    tick: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
    lock: [{ rect: [5, 11, 14, 9, 2] }, { d: 'M8 11V8a4 4 0 0 1 8 0v3' }],
    chat: [{ d: 'M4 5h16v11H9l-5 4V5z' }],
    needs: [{ d: 'M12 8v5M12 16v.5' }, { circle: [12, 12, 9] }],
    camera: [{ d: 'M4 8h3l2-3h6l2 3h3v11H4z' }, { circle: [12, 13, 3.5] }],
    pin: [{ d: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21z' }, { circle: [12, 9.5, 2.5] }],
    van: [{ d: 'M2.5 16V7.5A1.5 1.5 0 0 1 4 6h9v10M13 9h4.5l4 4v3h-2M9 17h6.5' }],
    vehicle: [{ d: 'M2.5 16V7.5A1.5 1.5 0 0 1 4 6h9v10M13 9h4.5l4 4v3h-2M9 17h6.5M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' }],
    parcel: [{ d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z' }],
    order: [{ d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' }],
    road: [{ d: 'M8 3L5 21M16 3l3 18M12 5v3M12 11v3M12 17v3' }],
    other: [{ circle: [12, 12, 8.5] }, { d: 'M12 8v5M12 16v.5' }],
    send: [{ d: 'M12 19V5M5 12l7-7 7 7' }],
    plus: [{ d: 'M12 5v14M5 12h14' }],
    close: [{ d: 'M6 6l12 12M18 6L6 18' }],
    arrow: [{ d: 'M5 12h14M13 6l6 6-6 6' }],
    phone: [{ rect: [7, 3, 10, 18, 2] }, { d: 'M11 17h2' }],
    bellOff: [{ d: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20h4M3 3l18 18' }],
    warning: [{ d: 'M12 4l9 16H3zM12 10v5M12 17.5v.5' }],
    dots: [
        { circle: [5, 12, 2], fill: true },
        { circle: [12, 12, 2], fill: true },
        { circle: [19, 12, 2], fill: true },
    ],
};

export type IssueIconName = keyof typeof SHAPES;

export function IssueIcon({ name, size = 18, color = 'textSecondary', strokeWidth = 2.2 }: { name: IssueIconName; size?: number; color?: string; strokeWidth?: number }) {
    const ink = useColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            {(SHAPES[name] as Shape[]).map((shape, i) =>
                'd' in shape ? (
                    <Path key={i} d={shape.d} />
                ) : 'circle' in shape ? (
                    <Circle key={i} cx={shape.circle[0]} cy={shape.circle[1]} r={shape.circle[2]} fill={shape.fill ? ink : 'none'} stroke={shape.fill ? 'none' : ink} />
                ) : (
                    <Rect key={i} x={shape.rect[0]} y={shape.rect[1]} width={shape.rect[2]} height={shape.rect[3]} rx={shape.rect[4]} />
                )
            )}
        </Svg>
    );
}

/* -- Urgency ----------------------------------------------------------------------- */

const TONES = {
    info: { fill: '$infoFill', border: '$infoBorder', text: '$infoText', token: 'infoText' },
    warning: { fill: '$warningFill', border: '$warningBorder', text: '$warningText', token: 'warningText' },
    danger: { fill: '$dangerFill', border: '$dangerBorder', text: '$dangerText', token: 'dangerText' },
    neutral: { fill: '$surfaceRaised', border: '$border', text: '$textSecondary', token: 'textSecondary' },
} as const;

/** The mark beside an urgency: a circle, a diamond or a square — never colour alone. */
export function PriorityMark({ priority, size = 9 }: { priority?: string | null; size?: number }) {
    const { tone, shape } = priorityLook(priority);
    return <YStack width={size} height={size} borderRadius={shape === 'round' ? size / 2 : 2} backgroundColor={TONES[tone].text} style={shape === 'diamond' ? { transform: [{ rotate: '45deg' }] } : undefined} />;
}

/** The driver's word for the priority: "Stop now", "Today", "Can wait". */
export function priorityLabel(priority: string | null | undefined, t: T): string | undefined {
    const urgency = urgencyOf(priority);
    if (urgency) return t(`issues.urgency.${urgency}`);
    return humanizeTerm(priority);
}

/** The urgency on a chip: its mark and word in its colour, on the quiet chip. */
export function PriorityChip({ priority, t, testID }: { priority?: string | null; t: T; testID?: string }) {
    const label = priorityLabel(priority, t);
    if (!label) return null;
    const { tone } = priorityLook(priority);
    return (
        <Sx color={TONES[tone].text} label={t('me.issue.priorityIs', { priority: label })} testID={testID} lead={<PriorityMark priority={priority} />}>
            {label}
        </Sx>
    );
}

export function priorityTone(priority?: string | null) {
    return TONES[priorityLook(priority).tone];
}

/* -- Where it stands ---------------------------------------------------------------- */

/** The console's own word for a status, translated when the app knows it. */
export function statusLabel(status: string | null | undefined, t: T): string {
    const key = normalizeTerm(status);
    if (!key) return t('issues.untriaged');
    return t(`me.issue.status.${key}`, { defaultValue: humanizeTerm(status) ?? key });
}

/** The driver's word: Open, In progress, Resolved, Closed. */
export function groupLabel(group: IssueGroup, t: T): string {
    return t(`issues.group.${group}`);
}

const GROUP_LOOK: Record<IssueGroup, { icon: IssueIconName; fill: string; text: string; stroke: number }> = {
    open: { icon: 'ring', fill: '$surfaceRaised', text: '$textSecondary', stroke: 3 },
    in_progress: { icon: 'progress', fill: '$primaryFill', text: '$infoText', stroke: 3 },
    resolved: { icon: 'tick', fill: '$successFill', text: '$successText', stroke: 4 },
    closed: { icon: 'lock', fill: '$surfaceRaised', text: '$textSecondary', stroke: 2.8 },
};

/**
 * Where an issue stands as a chip: the four words, with the finer status
 * after it when it says something the word does not ("waiting for parts",
 * "won't be fixed"), and "Reported · not seen yet" for one nobody has touched.
 */
export function StatusChip({ status, seen = true, t, testID }: { status?: string | null; seen?: boolean; t: T; testID?: string }) {
    const group = groupOf(status);
    const look = GROUP_LOOK[group];
    const detail = statusDetail(status, t);
    const label = group === 'open' && !seen ? t('issues.status.notSeen') : detail ? `${groupLabel(group, t)} · ${detail}` : groupLabel(group, t);
    return (
        <Sx fill={look.fill} color={look.text} lead={<IssueIcon name={look.icon} size={12} strokeWidth={look.stroke} color={look.text.slice(1)} />} testID={testID}>
            {label}
        </Sx>
    );
}

/** The few statuses whose own word is worth saying under the four (states board I). */
export function statusDetail(status: string | null | undefined, t: T): string | undefined {
    const key = normalizeTerm(status);
    if (['awaiting_parts', 'awaiting_vendor', 'monitoring', 'wont_fix', 'duplicate', 'canceled', 'cancelled', 're_opened', 'escalated'].includes(key)) {
        return t(`issues.status.detail.${key === 'cancelled' ? 'canceled' : key}`);
    }
    return undefined;
}

/** "New reply": a dot and the word, on the primary fill. */
export function NewReplyChip({ t, testID }: { t: T; testID?: string }) {
    return (
        <Sx fill="$primaryFill" color="$infoText" lead={<YStack width={8} height={8} borderRadius={4} backgroundColor="$infoText" />} testID={testID}>
            {t('issues.newReply')}
        </Sx>
    );
}

/** "Needs you": dispatch asked for more. */
export function NeedsYouChip({ t, testID }: { t: T; testID?: string }) {
    return (
        <Sx fill="$warningFill" color="$warningText" lead={<IssueIcon name="needs" size={12} strokeWidth={3} color="warningText" />} testID={testID}>
            {t('issues.needsYou')}
        </Sx>
    );
}

/** The small 26-high chip of the mockups (`.sx`). */
export function Sx({ children, fill = '$surfaceRaised', color = '$textSecondary', lead, label, testID }: { children: ReactNode; fill?: string; color?: string; lead?: ReactNode; label?: string; testID?: string }) {
    return (
        <XStack height={26} paddingHorizontal={9} alignItems="center" gap={6} borderRadius={13} backgroundColor={fill as never} flexShrink={1} accessible accessibilityLabel={label} testID={testID}>
            {lead}
            {typeof children === 'string' ? (
                <Body fontSize={12} lineHeight={16} fontWeight="800" color={color as never} numberOfLines={1} flexShrink={1}>
                    {children}
                </Body>
            ) : (
                children
            )}
        </XStack>
    );
}

export { needsYou };

/* -- What it is about --------------------------------------------------------------- */

export function typeLabel(type: string | null | undefined, t: T): string | undefined {
    const known = typeOf(type);
    if (known) return t(`me.issue.type.${known.value}`, { defaultValue: known.label });
    return humanizeTerm(type);
}

export function categoryText(category: string | null | undefined, t: T): string | undefined {
    const key = normalizeTerm(category);
    if (!key) return undefined;
    return t(`me.issue.category.${key}`, { defaultValue: categoryLabel(category) ?? humanizeTerm(category) ?? key });
}

/* -- When ---------------------------------------------------------------------------- */

function dateOf(value?: string | null): Date | undefined {
    const at = instantOf(value);
    return Number.isFinite(at) ? new Date(at) : undefined;
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** A clock time for a server time (which may come without its zone). */
export function clockOf(value?: string | null): string {
    const at = dateOf(value);
    return at ? formatClock(at.toISOString()) : '';
}

/** "Today 06:44" for today, the weekday within the week ("Mon"), the date before that. */
export function whenFiled(iso: string | undefined | null, t: T): string {
    const at = dateOf(iso);
    if (!at) return '';
    const now = new Date();
    if (sameDay(at, now)) return t('me.todayAt', { time: formatClock(at.toISOString()) });
    const days = (now.getTime() - at.getTime()) / 86_400_000;
    if (days < 6) return at.toLocaleDateString(undefined, { weekday: 'short' });
    return formatDay(at.toISOString());
}

/** In the thread's time column: the clock today, the day before. */
export function threadTime(value?: string | null): string {
    const at = dateOf(value);
    if (!at) return '';
    return sameDay(at, new Date()) ? formatClock(at.toISOString()) : formatDay(at.toISOString());
}

/** "today 10:12" / "Mon 10:12": for "Closed by you · …". */
export function dayAndClock(value: string | null | undefined, t: T): string {
    const at = dateOf(value);
    if (!at) return '';
    if (sameDay(at, new Date())) return t('issues.todayAtLower', { time: formatClock(at.toISOString()) });
    return `${formatDay(at.toISOString())} ${formatClock(at.toISOString())}`;
}

/** "Amy, dispatch": who in the office did it, said the way a driver would. */
export function dispatchName(name: string | null | undefined, t: T): string {
    const first = (name ?? '').trim();
    return first ? t('issues.thread.fromDispatch', { name: first }) : t('issues.thread.dispatch');
}

/* -- The top of a screen ------------------------------------------------------------- */

/** The round way back, a title (and a mono line under it), and one round control at the right. */
export function IssueHeader({ title, sub, onBack, backLabel, aside, topInset = 0, testID }: { title: string; sub?: string; onBack?: () => void; backLabel: string; aside?: ReactNode; /** The status-bar space above it (useTopInset). */ topInset?: number; testID?: string }) {
    return (
        <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={sub ? 10 : 12} testID={testID}>
            {onBack ? <RoundButton kind="back" label={backLabel} onPress={onBack} testID="issue-back" /> : null}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={sub ? 19 : 20} lineHeight={24} fontWeight="800" accessibilityRole="header" numberOfLines={sub ? 1 : 2}>
                    {title}
                </Body>
                {sub ? (
                    <Body fontFamily="$mono" fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1} selectable>
                        {sub}
                    </Body>
                ) : null}
            </YStack>
            {aside}
        </XStack>
    );
}

/** A 44 round control on the card surface: the thread's ••• and the sheet's ×. */
export function RoundIconButton({ icon, label, onPress, testID }: { icon: IssueIconName; label: string; onPress?: () => void; testID?: string }) {
    return (
        <YStack
            width={44}
            height={44}
            borderRadius={22}
            flexShrink={0}
            alignItems="center"
            justifyContent="center"
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <IssueIcon name={icon} size={icon === 'close' ? 18 : 20} strokeWidth={icon === 'close' ? 2.6 : 2.4} color="textPrimary" />
        </YStack>
    );
}

/** One of the list's four tabs: the word and its count, filled when chosen. */
export function TabPill({ label, count, selected, onPress, testID }: { label: string; count?: number; selected?: boolean; onPress?: () => void; testID?: string }) {
    const color = selected ? '$background' : '$textSecondary';
    return (
        <XStack
            height={36}
            paddingHorizontal={10}
            alignItems="center"
            gap={5}
            flexShrink={0}
            borderRadius={18}
            borderWidth={1}
            borderColor={selected ? '$textPrimary' : '$border'}
            backgroundColor={selected ? '$textPrimary' : '$transparent'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="tab"
            accessibilityState={{ selected: !!selected }}
            accessibilityLabel={count ? `${label} ${count}` : label}
            testID={testID}
        >
            <Body fontSize={13} lineHeight={17} fontWeight="700" color={color} numberOfLines={1}>
                {label}
            </Body>
            {count ? (
                <Body fontSize={13} lineHeight={17} fontWeight="700" color={color} tabular>
                    {String(count)}
                </Body>
            ) : null}
        </XStack>
    );
}

/* -- The four steps ------------------------------------------------------------------- */

export type StepState = 'done' | 'now' | 'todo';

/** Reported, Seen, In progress, Resolved: a ring each, ticked green once passed, blue where it is. */
export function StepBar({ steps, label, testID }: { steps: { label: string; state: StepState }[]; label: string; testID?: string }) {
    return (
        <XStack alignItems="flex-start" accessibilityRole="list" accessibilityLabel={label} testID={testID}>
            {steps.map((step, i) => (
                <YStack key={i} flex={1} alignItems="center" gap={6} accessibilityRole="text" accessibilityState={{ selected: step.state === 'now' }} testID={testID ? `${testID}-${i}` : undefined}>
                    <YStack
                        width={24}
                        height={24}
                        borderRadius={12}
                        alignItems="center"
                        justifyContent="center"
                        borderWidth={2}
                        borderColor={step.state === 'done' ? '$success' : step.state === 'now' ? '$primary' : '$textMuted'}
                        backgroundColor={step.state === 'done' ? '$success' : step.state === 'now' ? '$primaryFill' : '$transparent'}
                    >
                        {step.state === 'done' ? <IssueIcon name="tick" size={12} strokeWidth={4} color="background" /> : step.state === 'now' ? <YStack width={8} height={8} borderRadius={4} backgroundColor="$primary" /> : null}
                    </YStack>
                    <Body fontSize={12} lineHeight={16} fontWeight="800" center color={step.state === 'done' ? '$textSecondary' : step.state === 'now' ? '$textPrimary' : '$textMuted'} numberOfLines={1}>
                        {step.label}
                    </Body>
                </YStack>
            ))}
        </XStack>
    );
}

/* -- Messages (states board) ------------------------------------------------------------- */

export type MessageTone = 'calm' | 'success' | 'warning' | 'danger';

const MESSAGE_LOOK: Record<MessageTone, { fill: string; border: string; borderWidth: number; iconFill: string; icon: string; title: string }> = {
    calm: { fill: '$surface', border: '$textMuted', borderWidth: 1, iconFill: '$surfaceRaised', icon: 'textSecondary', title: '$textPrimary' },
    success: { fill: '$successFill', border: '$successBorder', borderWidth: 1, iconFill: '$success', icon: 'background', title: '$successText' },
    warning: { fill: '$warningFill', border: '$warningBorder', borderWidth: 1.5, iconFill: '$warningFill', icon: 'warningText', title: '$warningText' },
    danger: { fill: '$dangerFill', border: '$dangerBorder', borderWidth: 1, iconFill: '$dangerFill', icon: 'dangerText', title: '$textPrimary' },
};

/** A message card from the states board: a round mark, a heading and a line. */
export function IssueMessage({ tone, icon, title, body, alert, testID }: { tone: MessageTone; icon: IssueIconName; title: string; body?: string; alert?: boolean; testID?: string }) {
    const look = MESSAGE_LOOK[tone];
    return (
        <XStack
            alignItems="flex-start"
            gap={12}
            padding={14}
            borderRadius={16}
            backgroundColor={look.fill as never}
            borderWidth={look.borderWidth}
            borderColor={look.border as never}
            accessible
            accessibilityRole={alert ? 'alert' : undefined}
            accessibilityLabel={[title, body].filter(Boolean).join('. ')}
            testID={testID}
        >
            <YStack width={40} height={40} borderRadius={20} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={look.iconFill as never}>
                <IssueIcon name={icon} size={20} strokeWidth={tone === 'success' ? 3.2 : tone === 'calm' ? 2.4 : 2.6} color={look.icon} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" color={look.title as never}>
                    {title}
                </Body>
                {body ? (
                    <Body fontSize={14} lineHeight={19} color="$textSecondary">
                        {body}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

/** The states board's 52-high button: primary, or the quiet secondary beside it. */
export function IssueButton({ label, kind = 'primary', icon, onPress, disabled, busy, testID }: { label: string; kind?: 'primary' | 'secondary'; icon?: IssueIconName; onPress?: () => void; disabled?: boolean; /** Its press is still being answered: a spinner in place of the label, and no second press. */ busy?: boolean; testID?: string }) {
    const primary = kind === 'primary';
    return (
        <XStack
            flex={1}
            // flex={1} shares a row; in a column it would shrink to nothing without this.
            minHeight={52}
            height={52}
            alignItems="center"
            justifyContent="center"
            gap={10}
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={primary ? '$primary' : '$surfaceRaised'}
            borderWidth={primary ? 0 : 1}
            borderColor="$textMuted"
            opacity={disabled && !busy ? 0.5 : 1}
            onPress={disabled || busy ? undefined : onPress}
            pressStyle={{ opacity: 0.85 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
            testID={testID}
        >
            {busy ? (
                <Spinner size="small" color={(primary ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <>
                    {icon ? <IssueIcon name={icon} size={18} strokeWidth={2.4} color={primary ? 'onPrimary' : 'textPrimary'} /> : null}
                    <Body fontSize={17} lineHeight={22} fontWeight="800" color={primary ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                        {label}
                    </Body>
                </>
            )}
        </XStack>
    );
}

/** Whether dispatch's latest word on an issue is new to the driver (exported for the list and the Me tab). */
export { groupOf };
