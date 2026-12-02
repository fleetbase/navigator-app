/**
 * The pieces of the failed delivery screens — design section AH
 * (FailA.dc.html, FailD.dc.html, FailStates.dc.html).
 *
 * The sheet over the map (A) is three numbered parts: why, show you tried,
 * what happens to the parcel. Each part's number turns into a tick once it is
 * done, and the button at the foot names the outcome. These draw that; the
 * screen decides what to say.
 */
import type { ReactNode } from 'react';
import { TextInput } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';

export type FailIconName = 'phone' | 'camera' | 'pencil' | 'close' | 'back' | 'tick' | 'blocked' | 'chat' | 'device';

const PATHS: Record<FailIconName, ReactNode> = {
    phone: <Path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
    camera: (
        <>
            <Path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <Circle cx={12} cy={13} r={3.5} />
        </>
    ),
    pencil: <Path d="M4 20h4L19 9l-4-4L4 16z" />,
    close: <Path d="M6 6l12 12M18 6L6 18" />,
    back: <Path d="M15 5l-7 7 7 7" />,
    tick: <Path d="M5 12.5l4.5 4.5L19 7.5" />,
    blocked: (
        <>
            <Circle cx={12} cy={12} r={9} />
            <Path d="M6 6l12 12" />
        </>
    ),
    chat: <Path d="M4 5h16v11H9l-5 4V5z" />,
    device: (
        <>
            <Rect x={7} y={3} width={10} height={18} rx={2} />
            <Path d="M11 17h2" />
        </>
    ),
};

export function FailIcon({ name, size = 20, color, strokeWidth = 2.2 }: { name: FailIconName; size?: number; color: string; strokeWidth?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            {PATHS[name]}
        </Svg>
    );
}

/** The 44dp round button of the sheet's header: close (A) or back (D). */
export function RoundButton({ icon, label, onPress, testID }: { icon: 'close' | 'back'; label: string; onPress?: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <YStack
            width={44}
            height={44}
            borderRadius={22}
            alignItems="center"
            justifyContent="center"
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            flexShrink={0}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <FailIcon name={icon} size={icon === 'close' ? 18 : 20} color={theme.textPrimary?.val as string} strokeWidth={2.4} />
        </YStack>
    );
}

/** "✓ Why?" — a part of the sheet: its number in blue until it is done, then a green tick. */
export function PartLabel({ number, done, children, testID }: { number: number; done?: boolean; children: string; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={8} accessibilityRole="header" testID={testID}>
            <YStack width={20} height={20} borderRadius={10} alignItems="center" justifyContent="center" backgroundColor={done ? '$success' : '$primary'}>
                {done ? (
                    <FailIcon name="tick" size={12} color={theme.background?.val as string} strokeWidth={3.4} />
                ) : (
                    <Body fontSize={11} lineHeight={13} fontWeight="800" color="$onPrimary">
                        {String(number)}
                    </Body>
                )}
            </YStack>
            <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                {children}
            </Body>
        </XStack>
    );
}

/** One of the three "show you tried" tiles: call, photo, note. Green once there is something in it. */
export function EvidenceTile({ icon, label, done, onPress, testID }: { icon: FailIconName; label: string; done?: boolean; onPress?: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <YStack
            flex={1}
            height={64}
            borderRadius={14}
            alignItems="center"
            justifyContent="center"
            gap={4}
            borderWidth={done ? 1.5 : 1}
            borderColor={done ? '$successBorder' : '$border'}
            backgroundColor={done ? '$successFill' : '$surface'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ checked: !!done }}
            testID={testID}
        >
            <FailIcon name={icon} size={20} color={(done ? theme.successText?.val : theme.textSecondary?.val) as string} />
            <Body fontSize={12} lineHeight={15} fontWeight="800" color={done ? '$successText' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </YStack>
    );
}

/** A choice in "What happens to the parcel?": a radio, the outcome, and what it does. */
export function OutcomeRow({ title, detail, selected, first, onPress, testID }: { title: string; detail?: string; selected?: boolean; first?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            gap={12}
            minHeight={52}
            paddingVertical={8}
            paddingHorizontal={12}
            borderTopWidth={first ? 0 : 1}
            borderColor="$border"
            backgroundColor={selected ? '$primaryFill' : '$transparent'}
            onPress={onPress}
            pressStyle={{ opacity: 0.75 }}
            accessibilityRole="radio"
            accessibilityState={{ checked: !!selected }}
            accessibilityLabel={detail ? `${title}. ${detail}` : title}
            testID={testID}
        >
            <YStack width={20} height={20} borderRadius={10} borderWidth={selected ? 6 : 2} borderColor={selected ? '$primary' : '$textMuted'} flexShrink={0} />
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800">
                    {title}
                </Body>
                {detail ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary">
                        {detail}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

/** The big action at the foot of the sheet. `off` is the design's greyed button ("Take a photo first"). */
export function FootAction({ label, onPress, off, busy, kind = 'primary', height = 60, testID }: { label: string; onPress?: () => void; off?: boolean; busy?: boolean; kind?: 'primary' | 'secondary'; height?: number; testID?: string }) {
    const primary = kind === 'primary' && !off;
    return (
        <XStack
            flex={1}
            height={height}
            borderRadius={16}
            alignItems="center"
            justifyContent="center"
            paddingHorizontal={12}
            backgroundColor={off ? '$surface' : primary ? '$primary' : '$surfaceRaised'}
            borderWidth={primary ? 0 : 1}
            borderColor={off ? '$border' : '$textMuted'}
            opacity={busy ? 0.7 : 1}
            onPress={off || busy ? undefined : onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!off || !!busy, busy: !!busy }}
            testID={testID}
        >
            {busy ? (
                <Spinner size="small" color={(off ? '$textMuted' : primary ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <Body fontSize={height >= 60 ? 18 : height >= 56 ? 15 : 17} lineHeight={height >= 60 ? 23 : 21} fontWeight="800" color={off ? '$textMuted' : primary ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                    {label}
                </Body>
            )}
        </XStack>
    );
}

/** A message card of the states board: an icon in a circle, a heading and a line under it. */
export function StateMessage({ tone, icon, title, body, testID }: { tone: 'warning' | 'neutral' | 'success' | 'brand'; icon?: FailIconName; title: string; body?: string; testID?: string }) {
    const theme = useTheme();
    const look = {
        warning: { fill: '$warningFill', border: '$warningBorder', circle: '$warningFill', ink: theme.warningText?.val, heading: '$warningText' },
        neutral: { fill: '$surface', border: '$textMuted', circle: '$surfaceRaised', ink: theme.textSecondary?.val, heading: '$textPrimary' },
        success: { fill: '$successFill', border: '$successBorder', circle: '$successFill', ink: theme.successText?.val, heading: '$successText' },
        brand: { fill: '$primaryFill', border: '$primaryBorder', circle: '$primary', ink: theme.onPrimary?.val, heading: '$textPrimary' },
    }[tone];
    return (
        <XStack alignItems="flex-start" gap={12} padding={icon ? 14 : 12} borderRadius={16} backgroundColor={look.fill as never} borderWidth={1.5} borderColor={look.border as never} accessibilityRole="alert" testID={testID}>
            {icon ? (
                <YStack width={40} height={40} borderRadius={20} alignItems="center" justifyContent="center" backgroundColor={look.circle as never} flexShrink={0}>
                    <FailIcon name={icon} size={20} color={look.ink as string} strokeWidth={2.4} />
                </YStack>
            ) : null}
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={icon ? 17 : 15} lineHeight={22} fontWeight="800" color={look.heading as never}>
                    {title}
                </Body>
                {body ? (
                    <Body fontSize={14} lineHeight={19} tone="secondary">
                        {body}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

/** A labelled box to type into (the neighbour's name and house): the label small above the value. */
export function BoxInput({
    label,
    value,
    onChangeText,
    placeholder,
    focused,
    readOnly,
    keyboardType,
    autoCapitalize = 'words',
    flex,
    testID,
}: {
    label: string;
    value: string;
    onChangeText?: (text: string) => void;
    placeholder?: string;
    focused?: boolean;
    readOnly?: boolean;
    keyboardType?: 'default' | 'numbers-and-punctuation';
    autoCapitalize?: 'none' | 'words' | 'sentences';
    flex?: number;
    testID?: string;
}) {
    const theme = useTheme();
    return (
        <YStack flex={flex} minWidth={0} gap={2} paddingVertical={10} paddingHorizontal={14} borderRadius={14} backgroundColor="$surface" borderWidth={focused ? 1.5 : 1} borderColor={focused ? '$primary' : '$border'}>
            <Body fontSize={12} lineHeight={15} fontWeight="700" tone="secondary">
                {label}
            </Body>
            {readOnly ? (
                <Body fontSize={16} lineHeight={21} fontWeight="700" numberOfLines={1}>
                    {value}
                </Body>
            ) : (
                <TextInput
                    value={value}
                    onChangeText={onChangeText}
                    placeholder={placeholder}
                    placeholderTextColor={theme.textMuted?.val as string}
                    keyboardType={keyboardType}
                    autoCapitalize={autoCapitalize}
                    accessibilityLabel={label}
                    style={{ padding: 0, fontSize: 16, lineHeight: 21, fontWeight: '700', color: theme.textPrimary?.val as string, fontFamily: undefined }}
                    testID={testID}
                />
            )}
        </YStack>
    );
}

/** A row of a small card (the call log, the orders at a waypoint): a label on the left, a value on the right. */
export function CardRow({ left, right, first, onPress, testID }: { left: ReactNode; right: ReactNode; first?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <XStack height={40} alignItems="center" justifyContent="space-between" gap={10} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderColor="$border" onPress={onPress} pressStyle={onPress ? { opacity: 0.7 } : undefined} accessibilityRole={onPress ? 'checkbox' : undefined} testID={testID}>
            {left}
            {right}
        </XStack>
    );
}
