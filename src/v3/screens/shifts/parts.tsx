/**
 * The pieces the shift screens are built from (design section AJ, Shifts A–D
 * and the states board): the round mark, the hours ring and bar, the states
 * board's message, a stepper for a time or a day, and the sheet frame.
 */
import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { SheetModal } from '../../ui/SheetModal';
import { space } from '../../theme/tokens';
import { isRTL } from '../../i18n/direction';

export const SHIFT_ICONS = {
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    cup: 'M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3',
    calendar: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4',
    warning: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
    phone: 'M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17h2',
    chat: 'M4 5h16v11H9l-5 4V5z',
    pin: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    tick: 'M5 12.5l4.5 4.5L19 7.5',
    chevron: 'M9 5l7 7-7 7',
    minus: 'M5 12h14',
    plus: 'M12 5v14M5 12h14',
} as const;

export type ShiftIconName = keyof typeof SHIFT_ICONS;

/** A theme colour by token name (`warningText`), for SVG that cannot take `$tokens`. */
export function useInk() {
    const theme = useTheme();
    return (token: string) => ((theme as Record<string, { val?: string } | undefined>)[token]?.val ?? '#888888') as string;
}

export function ShiftIcon({ name, size = 20, color = 'textSecondary', strokeWidth = 2.4 }: { name: ShiftIconName; size?: number; color?: string; strokeWidth?: number }) {
    const ink = useInk();
    const flip = name === 'chevron' && isRTL();
    return (
        <YStack style={flip ? { transform: [{ scaleX: -1 }] } : undefined}>
            <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink(color)} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
                <Path d={SHIFT_ICONS[name]} />
            </Svg>
        </YStack>
    );
}

/* -- Rings and bars -------------------------------------------------------------- */

/** The share of a ring or bar that is drawn, 0–1. */
const clamp01 = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

/** Home's ring: a track and an arc for what is left, from the top. */
export function Ring({ size = 56, stroke = 6, share, color }: { size?: number; stroke?: number; share: number; color: string }) {
    const ink = useInk();
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const drawn = c * clamp01(share);
    return (
        <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={ink('border')} strokeWidth={stroke} />
            {drawn > 0 ? (
                <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={ink(color)}
                    strokeWidth={stroke}
                    strokeLinecap="round"
                    strokeDasharray={`${drawn} ${c}`}
                    transform={`rotate(-90 ${size / 2} ${size / 2})`}
                />
            ) : null}
        </Svg>
    );
}

/** A rounded bar: the track and a fill from the start. */
export function Bar({ share, color, height = 10, testID }: { share: number; color: string; height?: number; testID?: string }) {
    return (
        <YStack height={height} borderRadius={height / 2} backgroundColor="$border" overflow="hidden" testID={testID}>
            <YStack position="absolute" left={0} top={0} bottom={0} width={`${clamp01(share) * 100}%`} borderRadius={height / 2} backgroundColor={`$${color}` as never} />
        </YStack>
    );
}

/* -- The states board's message ---------------------------------------------------- */

const MESSAGE = {
    warning: { fill: '$warningFill', border: '$warningBorder', ring: '$warningFill', ink: 'warningText', head: 'warning' as const, width: 1.5 },
    danger: { fill: '$dangerFill', border: '$dangerBorder', ring: '$dangerFill', ink: 'dangerText', head: 'danger' as const, width: 1.5 },
    neutral: { fill: '$surface', border: '$border', ring: '$surfaceRaised', ink: 'textSecondary', head: 'primary' as const, width: 1 },
};

/** A round mark, a headline in the tone's colour, a line under it, and what to do. */
export function ShiftMessage({ tone, icon, title, body, children, testID }: { tone: keyof typeof MESSAGE; icon: ShiftIconName; title: string; body?: string; children?: React.ReactNode; testID?: string }) {
    const look = MESSAGE[tone];
    return (
        <YStack gap={10} testID={testID}>
            <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor={look.fill as never} borderWidth={look.width} borderColor={look.border as never} accessibilityRole={tone === 'neutral' ? undefined : 'alert'}>
                <YStack width={40} height={40} borderRadius={20} backgroundColor={look.ring as never} alignItems="center" justifyContent="center" flexShrink={0}>
                    <ShiftIcon name={icon} size={20} color={look.ink} strokeWidth={icon === 'warning' ? 2.6 : 2.4} />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800" tone={look.head} tabular>
                        {title}
                    </Body>
                    {body ? (
                        <Body fontSize={14} lineHeight={19} color="$textSecondary">
                            {body}
                        </Body>
                    ) : null}
                </YStack>
            </XStack>
            {children}
        </YStack>
    );
}

/** The states board's 52-high button. */
export function ShiftButton({ label, kind = 'primary', onPress, busy, testID }: { label: string; kind?: 'primary' | 'secondary'; onPress?: () => void; busy?: boolean; testID?: string }) {
    return (
        <XStack
            flex={1}
            height={52}
            alignItems="center"
            justifyContent="center"
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={kind === 'primary' ? '$primary' : '$surfaceRaised'}
            borderWidth={kind === 'secondary' ? 1 : 0}
            borderColor="$border"
            onPress={busy ? undefined : onPress}
            pressStyle={busy ? undefined : { opacity: 0.85 }}
            opacity={busy ? 0.6 : 1}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy: !!busy, disabled: !!busy }}
            testID={testID}
        >
            {busy ? (
                <Spinner size="small" color={(kind === 'primary' ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <Body fontSize={17} fontWeight="800" color={kind === 'primary' ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                    {label}
                </Body>
            )}
        </XStack>
    );
}

/** A small round pill: "On shift", "Approved", "Waiting for dispatch". */
export function StatePill({ label, tone = 'neutral', dot, testID }: { label: string; tone?: 'success' | 'warning' | 'danger' | 'neutral'; dot?: boolean; testID?: string }) {
    const fill = tone === 'neutral' ? '$surfaceRaised' : `$${tone}Fill`;
    return (
        <XStack height={26} paddingHorizontal={10} alignItems="center" gap={6} borderRadius={13} backgroundColor={fill as never} flexShrink={0} testID={testID}>
            {dot ? <YStack width={8} height={8} borderRadius={4} backgroundColor={(tone === 'neutral' ? '$textMuted' : `$${tone}Text`) as never} /> : null}
            <Body fontSize={12} fontWeight="800" numberOfLines={1} {...(tone === 'neutral' ? { color: '$textSecondary' } : { tone })}>
                {label}
            </Body>
        </XStack>
    );
}

/* -- Choosing a time or a day ------------------------------------------------------- */

/** "From 07:00 − +": a value stepped by the buttons either side. */
export function Stepper({ label, value, onLess, onMore, lessLabel, moreLabel, testID }: { label: string; value: string; onLess?: () => void; onMore?: () => void; lessLabel: string; moreLabel: string; testID?: string }) {
    const step = (icon: 'minus' | 'plus', onPress: (() => void) | undefined, a11y: string) => (
        <YStack
            width={48}
            height={48}
            borderRadius={24}
            alignItems="center"
            justifyContent="center"
            backgroundColor="$surfaceRaised"
            borderWidth={1}
            borderColor="$border"
            opacity={onPress ? 1 : 0.4}
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.6 } : undefined}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            accessibilityState={{ disabled: !onPress }}
            testID={testID ? `${testID}-${icon}` : undefined}
        >
            <ShiftIcon name={icon} size={20} color="textPrimary" strokeWidth={2.6} />
        </YStack>
    );
    return (
        <XStack alignItems="center" gap={12} minHeight={56} testID={testID}>
            <Body flex={1} fontSize={15} fontWeight="700" color="$textSecondary">
                {label}
            </Body>
            {step('minus', onLess, lessLabel)}
            <Body width={96} textAlign="center" fontSize={22} fontWeight="800" tabular numberOfLines={1}>
                {value}
            </Body>
            {step('plus', onMore, moreLabel)}
        </XStack>
    );
}

/** The sheet every choice here rises in: the handle, a title over a line, and its contents. */
export function ShiftSheet({ visible, onClose, title, sub, dismissLabel, children, testID }: { visible: boolean; onClose: () => void; title: string; sub?: string; dismissLabel: string; children: React.ReactNode; testID?: string }) {
    const insets = useSafeAreaInsets();
    return (
        <SheetModal visible={visible} onClose={onClose} dismissLabel={dismissLabel} testID={testID}>
            <YStack
                paddingTop={10}
                paddingHorizontal={space[4]}
                paddingBottom={Math.max(insets.bottom, space[4]) + space[2]}
                gap={space[4]}
                borderTopLeftRadius={26}
                borderTopRightRadius={26}
                backgroundColor="$surface"
                borderTopWidth={1}
                borderColor="$border"
            >
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" />
                <YStack gap={4}>
                    <Body fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header">
                        {title}
                    </Body>
                    {sub ? (
                        <Secondary fontSize={14} lineHeight={20}>
                            {sub}
                        </Secondary>
                    ) : null}
                </YStack>
                {children}
            </YStack>
        </SheetModal>
    );
}

/** One "label  value" row of a card, 40 high (the states board's D). */
export function FactLine({ label, children, first, testID }: { label: string; children: React.ReactNode; first?: boolean; testID?: string }) {
    return (
        <XStack minHeight={40} alignItems="center" justifyContent="space-between" gap={10} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" testID={testID}>
            <Secondary fontSize={14}>{label}</Secondary>
            {typeof children === 'string' ? (
                <Body fontSize={14} fontWeight="800" tabular numberOfLines={1}>
                    {children}
                </Body>
            ) : (
                children
            )}
        </XStack>
    );
}
