/**
 * Pieces shared by the app-shell boards (sections AK update, AL phone check,
 * AM signed out, AO share tracking): the states boards' message, their 52-high
 * buttons, the numbered taps, the sheet frame and the stroke icons they draw.
 */
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { SheetModal } from '../ui/SheetModal';
import { space } from '../theme/tokens';

export const SHELL_ICONS = {
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    calendar: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M9 3v4M15 3v4',
    close: 'M6 6l12 12M18 6L6 18',
    chevronDown: 'M6 9l6 6 6-6',
    chevronUp: 'M6 15l6-6 6 6',
    chevron: 'M9 5l7 7-7 7',
    tick: 'M5 12.5l4.5 4.5L19 7.5',
    shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z',
    lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
    wifiOff: 'M3 3l18 18M8.5 12.5a5 5 0 0 1 5-1.3M5 9.5a10 10 0 0 1 4-2.3M16 9.4a10 10 0 0 1 3 1.9M12 18h.01',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
    pin: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
    pause: 'M9 5v14M15 5v14',
    order: 'M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11v10',
    chat: 'M4 5h16v11H9l-5 4V5z',
    bolt: 'M13 3L5 13h6l-1 8 8-10h-6z',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    text: 'M4 5h16v11H9l-5 4V5zM8 9h8M8 12h5',
    whatsapp: 'M4 20l1.4-4A8 8 0 1 1 8.5 19zM9 9c0 3 3 6 6 6l1.5-1.5-2-1-1 1c-1 0-2.5-1.5-2.5-2.5l1-1-1-2z',
    mail: 'M4 6h16v12H4zM4 7l8 6 8-6',
    share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6',
    copy: 'M9 9h10v11H9zM5 15V4h10',
    refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
    signOut: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
} as const;

export type ShellIconName = keyof typeof SHELL_ICONS;

/** A theme colour by token name, for SVG that cannot take `$tokens`. */
export function useInk() {
    const theme = useTheme();
    return (token: string) => ((theme as Record<string, { val?: string } | undefined>)[token]?.val ?? '#888888') as string;
}

export function ShellIcon({ name, size = 20, color = 'textSecondary', strokeWidth = 2.4 }: { name: ShellIconName; size?: number; color?: string; strokeWidth?: number }) {
    const ink = useInk();
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink(color)} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            <Path d={SHELL_ICONS[name]} />
        </Svg>
    );
}

/** A spinning-free "checking" mark: a ring with a gap. */
export function CheckingMark({ size = 20, color = 'textSecondary' }: { size?: number; color?: string }) {
    const ink = useInk();
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
            <Circle cx={12} cy={12} r={8.5} stroke={ink('border')} strokeWidth={2.6} />
            <Path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" stroke={ink(color)} strokeWidth={2.6} strokeLinecap="round" />
        </Svg>
    );
}

/** The organisation's app mark: its colour and its initial (never Fleetbase's). */
export function AppMark({ name, size = 40, radius = 11, fontSize = 19 }: { name: string; size?: number; radius?: number; fontSize?: number }) {
    const initial = (name.trim()[0] ?? '·').toUpperCase();
    return (
        <YStack width={size} height={size} borderRadius={radius} backgroundColor="$primary" alignItems="center" justifyContent="center" flexShrink={0} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Body fontSize={fontSize} lineHeight={fontSize * 1.2} fontWeight="800" color="$onPrimary">
                {initial}
            </Body>
        </YStack>
    );
}

/* -- The states boards' message: red stops, amber slows, green is quiet, grey says so ---------------- */

export type MessageTone = 'red' | 'amber' | 'green' | 'grey';

const LOOK: Record<MessageTone, { fill: string; border: string; width: number; ring: string; ink: string; head: string; square: boolean }> = {
    red: { fill: '$dangerFill', border: '$dangerBorder', width: 1.5, ring: '$dangerText', ink: 'background', head: '$dangerText', square: true },
    amber: { fill: '$warningFill', border: '$warningBorder', width: 1.5, ring: '$warningFill', ink: 'warningText', head: '$warningText', square: false },
    green: { fill: '$successFill', border: '$successBorder', width: 1.5, ring: '$successText', ink: 'background', head: '$successText', square: false },
    grey: { fill: '$surface', border: '$border', width: 1, ring: '$surfaceRaised', ink: 'textSecondary', head: '$textPrimary', square: false },
};

/** A mark, a headline in the tone's colour, a line under it. */
export function ShellMessage({ tone, mark, title, body, testID }: { tone: MessageTone; mark: 'alert' | 'tick' | ShellIconName | 'checking'; title: string; body?: string; testID?: string }) {
    const look = LOOK[tone];
    return (
        <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor={look.fill as never} borderWidth={look.width} borderColor={look.border as never} accessibilityRole={tone === 'red' ? 'alert' : undefined} testID={testID}>
            <YStack width={40} height={40} borderRadius={look.square ? 8 : 20} backgroundColor={look.ring as never} alignItems="center" justifyContent="center" flexShrink={0}>
                {mark === 'alert' ? (
                    <Body fontSize={17} fontWeight="800" color={`$${look.ink}` as never}>
                        !
                    </Body>
                ) : mark === 'checking' ? (
                    <CheckingMark />
                ) : (
                    <ShellIcon name={mark} size={20} color={look.ink} strokeWidth={2.6} />
                )}
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" color={look.head as never}>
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

/** The boards' 52-high button. */
export function ShellButton({ label, kind = 'primary', onPress, busy, height = 52, fontSize, flex = 1, disabled, testID }: { label: string; kind?: 'primary' | 'secondary' | 'outline'; onPress?: () => void; busy?: boolean; height?: number; fontSize?: number; flex?: number; disabled?: boolean; testID?: string }) {
    const off = busy || disabled;
    return (
        <XStack
            flex={flex}
            height={height}
            alignItems="center"
            justifyContent="center"
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={kind === 'primary' ? '$primary' : kind === 'secondary' ? '$surfaceRaised' : '$transparent'}
            borderWidth={kind === 'primary' ? 0 : 1}
            borderColor="$border"
            onPress={off ? undefined : onPress}
            pressStyle={off ? undefined : { opacity: 0.85 }}
            opacity={off ? 0.6 : 1}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy: !!busy, disabled: !!disabled }}
            testID={testID}
        >
            {busy ? (
                <Spinner size="small" color={(kind === 'primary' ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <Body fontSize={fontSize ?? (kind === 'primary' ? 17 : 16)} fontWeight={kind === 'primary' ? '800' : '700'} color={kind === 'primary' ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                    {label}
                </Body>
            )}
        </XStack>
    );
}

/** "1 Tap Open Settings / 2 Location / 3 Choose Always": the exact taps for this phone. */
export function TapSteps({ steps, testID }: { steps: React.ReactNode[]; testID?: string }) {
    return (
        <YStack gap={8} padding={12} borderRadius={14} backgroundColor="$surface" testID={testID}>
            {steps.map((step, index) => (
                <XStack key={index} alignItems="flex-start" gap={10}>
                    <YStack width={22} height={22} borderRadius={11} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" flexShrink={0}>
                        <Body fontSize={12} fontWeight="800" tabular>
                            {index + 1}
                        </Body>
                    </YStack>
                    <Body flex={1} fontSize={14} lineHeight={19} color="$textSecondary">
                        {step}
                    </Body>
                </XStack>
            ))}
        </YStack>
    );
}

/** A sheet rising over the screen: the handle, then its contents (idea B's sheets). */
export function ShellSheet({ visible, onClose, dismissLabel, children, testID }: { visible: boolean; onClose: () => void; dismissLabel: string; children: React.ReactNode; testID?: string }) {
    const insets = useSafeAreaInsets();
    return (
        <SheetModal visible={visible} onClose={onClose} dismissLabel={dismissLabel} testID={testID}>
            <YStack
                paddingTop={8}
                paddingHorizontal={space[4]}
                paddingBottom={Math.max(insets.bottom, space[4]) + space[3]}
                gap={14}
                borderTopLeftRadius={26}
                borderTopRightRadius={26}
                backgroundColor="$background"
                borderTopWidth={1}
                borderColor="$border"
            >
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" />
                {children}
            </YStack>
        </SheetModal>
    );
}

/** The boards' small capital label. */
export function ShellLabel({ children, tone = 'muted' }: { children: string; tone?: 'muted' | 'brand' }) {
    return (
        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color={tone === 'brand' ? '$primary' : '$textMuted'}>
            {children.toUpperCase()}
        </Body>
    );
}

/** A secondary line of the size the boards use under titles. */
export function ShellSub({ children, tone, testID }: { children: React.ReactNode; tone?: 'warning'; testID?: string }) {
    return (
        <Secondary fontSize={14} lineHeight={19} color={tone === 'warning' ? '$warningText' : '$textSecondary'} testID={testID}>
            {children}
        </Secondary>
    );
}

