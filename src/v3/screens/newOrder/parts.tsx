/**
 * The pieces of the new order screens (s222 NewOrderB, s227 NewOrderStates), drawn as the
 * boards draw them: the round back button with "New order" and the type's proof under it,
 * "Save draft"; the five step bars; one big question per step; waypoint rows with the
 * console's P / number / D markers and a handle; the states board's message cards and
 * small cards of rows; two buttons at the foot.
 */
import type { ReactNode } from 'react';
import { TextInput } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { ROUTE_COLOR_PALETTE, WAYPOINT_COLORS } from '../../ui/routeColors';

export type NewOrderIconName = 'back' | 'close' | 'plus' | 'route' | 'tick' | 'noSignal' | 'cash' | 'copy' | 'alert' | 'scan' | 'minus' | 'calendar' | 'person' | 'pin';

const PATHS: Record<NewOrderIconName, ReactNode> = {
    back: <Path d="M15 5l-7 7 7 7" />,
    close: <Path d="M6 6l12 12M18 6L6 18" />,
    plus: <Path d="M12 5v14M5 12h14" />,
    minus: <Path d="M5 12h14" />,
    route: (
        <>
            <Circle cx={6} cy={18} r={2.5} />
            <Circle cx={18} cy={6} r={2.5} />
            <Path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" />
        </>
    ),
    tick: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
    noSignal: <Path d="M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18" />,
    cash: (
        <>
            <Rect x={3} y={6} width={18} height={12} rx={2} />
            <Circle cx={12} cy={12} r={2.6} />
        </>
    ),
    copy: (
        <>
            <Rect x={8} y={8} width={12} height={12} rx={2} />
            <Path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
        </>
    ),
    alert: (
        <>
            <Circle cx={12} cy={12} r={8.5} />
            <Path d="M12 7.5v5M12 16v.5" />
        </>
    ),
    scan: <Path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 9v6M11 9v6M14 9v6M17 9v6" />,
    calendar: (
        <>
            <Rect x={4} y={5} width={16} height={15} rx={2} />
            <Path d="M4 10h16M9 3v4M15 3v4" />
        </>
    ),
    person: (
        <>
            <Circle cx={12} cy={8} r={3.6} />
            <Path d="M5 20a7 7 0 0 1 14 0" />
        </>
    ),
    pin: (
        <>
            <Path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" />
            <Circle cx={12} cy={10} r={2.3} />
        </>
    ),
};

export function NewOrderIcon({ name, size = 20, color, strokeWidth = 2.4 }: { name: NewOrderIconName; size?: number; color: string; strokeWidth?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            {PATHS[name]}
        </Svg>
    );
}

/* -- Header --------------------------------------------------------------------------------- */

/** 44 round, surface, bordered: back (to the step before) or close. */
export function RoundBack({ icon, label, onPress, testID }: { icon: 'back' | 'close'; label: string; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <YStack width={44} height={44} borderRadius={22} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor="$surface" borderWidth={1} borderColor="$border" onPress={onPress} pressStyle={{ opacity: 0.7 }} hitSlop={4} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <NewOrderIcon name={icon} size={icon === 'close' ? 18 : 20} color={theme.textPrimary?.val as string} />
        </YStack>
    );
}

export function NewOrderHeader({ back, title, subtitle, action }: { back: ReactNode; title: string; subtitle?: string; action?: ReactNode }) {
    return (
        <XStack alignItems="center" gap={10}>
            {back}
            <YStack flex={1} minWidth={0}>
                <Body fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                    {title}
                </Body>
                {subtitle ? (
                    <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                        {subtitle}
                    </Body>
                ) : null}
            </YStack>
            {action}
        </XStack>
    );
}

/** "Save draft": 40 high, outlined. */
export function PillButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
    return (
        <XStack height={40} paddingHorizontal={12} borderRadius={20} alignItems="center" borderWidth={1} borderColor="$textMuted" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <Body fontSize={14} lineHeight={18} fontWeight="700" tone="secondary">
                {label}
            </Body>
        </XStack>
    );
}

/* -- Steps ---------------------------------------------------------------------------------- */

/** Five bars with their names: done green, this one blue, the rest quiet. Each opens its step. */
export function StepBars({ steps, current, done, onPick, label }: { steps: { key: string; label: string }[]; current: number; done: (index: number) => boolean; onPick: (index: number) => void; label: string }) {
    return (
        <XStack gap={6} accessibilityRole="tablist" accessibilityLabel={label}>
            {steps.map((step, index) => {
                const isCurrent = index === current;
                const isDone = !isCurrent && done(index);
                return (
                    <YStack
                        key={step.key}
                        flex={1}
                        flexBasis={0}
                        minWidth={0}
                        alignItems="center"
                        gap={4}
                        onPress={() => onPick(index)}
                        hitSlop={{ top: 8, bottom: 8 }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: isCurrent }}
                        accessibilityLabel={step.label}
                        testID={`new-order-step-${step.key}`}
                    >
                        <YStack height={4} width="100%" borderRadius={2} backgroundColor={isCurrent ? '$primary' : isDone ? '$success' : '$border'} />
                        <Body fontSize={11} lineHeight={14} fontWeight="700" numberOfLines={1} color={isCurrent ? '$textPrimary' : isDone ? '$successText' : '$textMuted'}>
                            {step.label}
                        </Body>
                    </YStack>
                );
            })}
        </XStack>
    );
}

/** The step's one question: 24/800. */
export function Question({ children }: { children: string }) {
    return (
        <Body fontSize={24} lineHeight={30} fontWeight="800" marginTop={4} accessibilityRole="header">
            {children}
        </Body>
    );
}

/** 12/800 spaced capitals over a group. */
export function GroupLabel({ children, tone }: { children: string; tone?: 'brand' }) {
    return (
        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color={tone === 'brand' ? '$primary' : '$textSecondary'}>
            {children.toUpperCase()}
        </Body>
    );
}

/* -- Waypoints ------------------------------------------------------------------------------ */

export type MarkerKind = 'pickup' | 'between' | 'dropoff';

/** 30 round with a white ring: P green, numbers in the order's colour, D red (the console's). */
export function Marker({ kind, number }: { kind: MarkerKind; number?: number }) {
    const fill = kind === 'pickup' ? WAYPOINT_COLORS.pickup : kind === 'dropoff' ? WAYPOINT_COLORS.dropoff : ROUTE_COLOR_PALETTE[0];
    return (
        <YStack width={30} height={30} borderRadius={15} borderWidth={2} borderColor="#FFFFFF" alignItems="center" justifyContent="center" flexShrink={0} backgroundColor={fill}>
            <Body fontSize={12} lineHeight={15} fontWeight="800" color="#FFFFFF">
                {kind === 'pickup' ? 'P' : kind === 'dropoff' ? 'D' : String(number ?? '')}
            </Body>
        </YStack>
    );
}

/** The six-dot handle. */
export function Grip({ color }: { color: string }) {
    return (
        <Svg width={14} height={18} viewBox="0 0 14 18" fill={color} accessibilityElementsHidden importantForAccessibility="no">
            <Circle cx={4} cy={3} r={1.8} />
            <Circle cx={10} cy={3} r={1.8} />
            <Circle cx={4} cy={9} r={1.8} />
            <Circle cx={10} cy={9} r={1.8} />
            <Circle cx={4} cy={15} r={1.8} />
            <Circle cx={10} cy={15} r={1.8} />
        </Svg>
    );
}

/* -- Messages (s227) ------------------------------------------------------------------------ */

export type MessageTone = 'success' | 'neutral' | 'warning' | 'brand' | 'danger';

/** A message card of the states board: an icon in a 40 circle, a 17/800 heading, a line under it. */
export function StateCard({ tone, icon, title, body, children, testID }: { tone: MessageTone; icon: NewOrderIconName; title: string; body?: string; children?: ReactNode; testID?: string }) {
    const theme = useTheme();
    const look = {
        success: { fill: '$successFill', border: '$successBorder', circle: '$successFill', ink: theme.successText?.val, heading: '$successText', width: 1 },
        neutral: { fill: '$surface', border: '$textMuted', circle: '$surfaceRaised', ink: theme.textSecondary?.val, heading: '$textPrimary', width: 1 },
        warning: { fill: '$warningFill', border: '$warningBorder', circle: '$warningFill', ink: theme.warningText?.val, heading: '$warningText', width: 1.5 },
        brand: { fill: '$primaryFill', border: '$primaryBorder', circle: '$primaryFill', ink: theme.primary?.val, heading: '$textPrimary', width: 1.5 },
        danger: { fill: '$dangerFill', border: '$dangerBorder', circle: '$dangerFill', ink: theme.dangerText?.val, heading: '$dangerText', width: 1 },
    }[tone];
    return (
        <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor={look.fill as never} borderWidth={look.width} borderColor={look.border as never} accessibilityRole="alert" testID={testID}>
            <YStack width={40} height={40} borderRadius={20} alignItems="center" justifyContent="center" backgroundColor={look.circle as never} flexShrink={0}>
                <NewOrderIcon name={icon} size={20} color={look.ink as string} strokeWidth={tone === 'success' ? 2.8 : 2.4} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" color={look.heading as never}>
                    {title}
                </Body>
                {body ? (
                    <Body fontSize={14} lineHeight={19} tone="secondary">
                        {body}
                    </Body>
                ) : null}
                {children}
            </YStack>
        </XStack>
    );
}

/** A small card of label / value rows (40 high). */
export function FactCard({ rows, testID }: { rows: { key: string; label: string; value: string; muted?: boolean; tone?: 'danger' }[]; testID?: string }) {
    return (
        <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID={testID}>
            {rows.map((row, index) => (
                <XStack key={row.key} minHeight={40} alignItems="center" justifyContent="space-between" gap={10} paddingHorizontal={14} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border">
                    <Body fontSize={14} lineHeight={18} tone="secondary" flexShrink={1}>
                        {row.label}
                    </Body>
                    <Body fontSize={14} lineHeight={18} fontWeight="800" tabular numberOfLines={1} flexShrink={1} textAlign="right" color={row.tone === 'danger' ? '$dangerText' : row.muted ? '$textMuted' : '$textPrimary'}>
                        {row.value}
                    </Body>
                </XStack>
            ))}
        </YStack>
    );
}

export function Note({ children, tone, testID }: { children: string; tone?: 'danger'; testID?: string }) {
    return (
        <Body fontSize={tone === 'danger' ? 13 : 14} lineHeight={19} color={tone === 'danger' ? '$dangerText' : '$textSecondary'} testID={testID}>
            {children}
        </Body>
    );
}

/* -- Choices and inputs --------------------------------------------------------------------- */

/** 36 high, filled when chosen (the issue screen's chip). */
export function Chip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack height={36} paddingHorizontal={12} alignItems="center" borderRadius={18} borderWidth={1} borderColor={on ? '$textPrimary' : '$border'} backgroundColor={on ? '$textPrimary' : '$transparent'} onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={testID}>
            <Body fontSize={14} lineHeight={18} fontWeight="700" color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** The segmented control (Jobs' tabs): Now · Later today · Another day. */
export function Segments<T extends string>({ options, value, onChange, label, testID }: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string; testID?: string }) {
    return (
        <XStack gap={2} padding={3} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
            {options.map((o) => {
                const on = o.value === value;
                return (
                    <YStack key={o.value} flex={1} flexBasis={0} height={40} borderRadius={11} alignItems="center" justifyContent="center" backgroundColor={on ? '$textPrimary' : '$transparent'} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={testID ? `${testID}-${o.value}` : undefined}>
                        <Body fontSize={14} lineHeight={18} fontWeight={on ? '800' : '700'} color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                            {o.label}
                        </Body>
                    </YStack>
                );
            })}
        </XStack>
    );
}

/** A labelled input: the label small above, 48 high; a red border when it is needed and empty (s227 D). */
export function LabelledInput({
    label,
    value,
    onChangeText,
    placeholder,
    needed,
    keyboardType,
    autoCapitalize = 'words',
    testID,
}: {
    label: string;
    value: string;
    onChangeText: (text: string) => void;
    placeholder?: string;
    needed?: boolean;
    keyboardType?: 'default' | 'phone-pad' | 'email-address' | 'decimal-pad';
    autoCapitalize?: 'none' | 'words' | 'sentences';
    testID?: string;
}) {
    const theme = useTheme();
    return (
        <YStack gap={4}>
            <Body fontSize={12} lineHeight={16} fontWeight="700" tone="secondary">
                {label}
            </Body>
            <TextInput
                value={value}
                onChangeText={onChangeText}
                placeholder={placeholder}
                placeholderTextColor={theme.textMuted?.val as string}
                keyboardType={keyboardType}
                autoCapitalize={autoCapitalize}
                accessibilityLabel={label}
                style={{
                    height: 48,
                    borderRadius: 12,
                    borderWidth: 1.5,
                    borderColor: (needed ? theme.dangerBorder?.val : theme.border?.val) as string,
                    backgroundColor: theme.surface?.val as string,
                    color: theme.textPrimary?.val as string,
                    fontSize: 16,
                    paddingHorizontal: 12,
                }}
                testID={testID}
            />
        </YStack>
    );
}

/** A row with a switch-like tick box at its right (C's "Text them the tracking link"). */
export function CheckRow({ label, on, onPress, tone, first, testID }: { label: string; on: boolean; onPress: () => void; tone?: 'warning'; first?: boolean; testID?: string }) {
    const theme = useTheme();
    const fill = tone === 'warning' ? '$warning' : '$primary';
    return (
        <XStack minHeight={52} alignItems="center" gap={12} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderColor="$border" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label} testID={testID}>
            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="800">
                {label}
            </Body>
            <YStack width={22} height={22} borderRadius={6} borderWidth={on ? 0 : 1.5} borderColor="$textMuted" backgroundColor={on ? (fill as never) : '$transparent'} alignItems="center" justifyContent="center">
                {on ? <NewOrderIcon name="tick" size={14} color={theme.background?.val as string} strokeWidth={3.2} /> : null}
            </YStack>
        </XStack>
    );
}

/* -- Foot ------------------------------------------------------------------------------------ */

export function FootButton({ label, onPress, kind = 'primary', width, height = 56, busy, off, testID }: { label: string; onPress?: () => void; kind?: 'primary' | 'secondary'; width?: number; height?: number; busy?: boolean; off?: boolean; testID?: string }) {
    const primary = kind === 'primary';
    return (
        <XStack
            flex={width ? undefined : 1}
            width={width}
            flexShrink={0}
            height={height}
            borderRadius={16}
            alignItems="center"
            justifyContent="center"
            paddingHorizontal={12}
            backgroundColor={primary ? '$primary' : '$surfaceRaised'}
            borderWidth={primary ? 0 : 1}
            borderColor="$textMuted"
            opacity={off ? 0.45 : busy ? 0.8 : 1}
            onPress={off || busy ? undefined : onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!off || !!busy, busy: !!busy }}
            testID={testID}
        >
            {busy ? (
                <Spinner size="small" color={(primary ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <Body fontSize={primary ? 17 : 16} lineHeight={22} fontWeight="800" color={primary ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                    {label}
                </Body>
            )}
        </XStack>
    );
}

/** The dashed "+ Add a waypoint" button. */
export function DashedAdd({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack height={56} alignItems="center" gap={10} paddingHorizontal={14} borderRadius={16} borderWidth={1.5} borderStyle="dashed" borderColor="$textMuted" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <NewOrderIcon name="plus" size={18} color={theme.textSecondary?.val as string} strokeWidth={2.8} />
            <Body fontSize={15} lineHeight={20} fontWeight="700" tone="secondary">
                {label}
            </Body>
        </XStack>
    );
}
