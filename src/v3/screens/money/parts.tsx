/**
 * The pieces of the money screens (round 3, section AP: MoneyA, MoneyB,
 * MoneyStates) and the cash calculator (s35, s36).
 *
 * Cash is the company's money and pay is the driver's: cash is drawn amber and
 * pay green, and they never share a number or a colour.
 */
import React from 'react';
import { TextInput, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { formatMoney } from '../../format';
import { useColor } from '../me/parts';

export type T = (key: string, options?: Record<string, unknown>) => string;

/* -- Icons: the mockups' own paths. ----------------------------------------- */

const SHAPES: Record<string, ({ d: string } | { circle: [number, number, number] } | { rect: [number, number, number, number, number] })[]> = {
    cash: [{ rect: [3, 6, 18, 12, 2] }, { circle: [12, 12, 2.6] }],
    calendar: [{ rect: [3, 5, 18, 16, 2] }, { d: 'M3 10h18M8 3v4M16 3v4' }],
    clock: [{ circle: [12, 12, 9] }, { d: 'M12 7v5l3 2' }],
    phone: [{ rect: [7, 3, 10, 18, 2] }, { d: 'M11 17h2' }],
    warning: [{ d: 'M12 4l9 16H3zM12 10v5M12 17.5v.5' }],
    card: [{ rect: [3, 6, 18, 12, 2] }, { d: 'M3 10h18M7 15h3' }],
    tick: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
    back: [{ d: 'M15 5l-7 7 7 7' }],
    receipt: [{ d: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' }],
};

export type MoneyIconName = keyof typeof SHAPES;

export function MoneyIcon({ name, size = 20, color = 'textSecondary', strokeWidth = 2.4 }: { name: MoneyIconName; size?: number; color?: string; strokeWidth?: number }) {
    const ink = useColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            {SHAPES[name].map((shape, i) =>
                'd' in shape ? (
                    <Path key={i} d={shape.d} />
                ) : 'circle' in shape ? (
                    <Circle key={i} cx={shape.circle[0]} cy={shape.circle[1]} r={shape.circle[2]} />
                ) : (
                    <Rect key={i} x={shape.rect[0]} y={shape.rect[1]} width={shape.rect[2]} height={shape.rect[3]} rx={shape.rect[4]} />
                )
            )}
        </Svg>
    );
}

export const money = (amount?: number | null, currency?: string | null) => formatMoney(amount ?? 0, currency ?? undefined);

/** "−$10.00" / "+$10.00": a difference always carries its sign. */
export const signedMoney = (amount: number, currency?: string | null) => `${amount < 0 ? '−' : '+'}${formatMoney(Math.abs(amount), currency ?? undefined)}`;

/* -- The amber "you're holding" card (MoneyA). -------------------------------- */

export function HeldHero({ label, amount, sub, testID }: { label: string; amount: string; sub?: string; testID?: string }) {
    return (
        <XStack alignItems="flex-end" justifyContent="space-between" gap={12} padding={16} borderRadius={18} backgroundColor="$warningFill" borderWidth={1.5} borderColor="$warningBorder" accessible accessibilityLabel={[label, amount, sub].filter(Boolean).join('. ')} testID={testID}>
            <YStack gap={2} flex={1} minWidth={0}>
                <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="warning">
                    {label.toUpperCase()}
                </Body>
                <Body fontSize={40} lineHeight={44} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit>
                    {amount}
                </Body>
                {sub ? (
                    <Body fontSize={13} lineHeight={18} tone="secondary">
                        {sub}
                    </Body>
                ) : null}
            </YStack>
            <MoneyIcon name="cash" size={40} color="warningText" strokeWidth={1.8} />
        </XStack>
    );
}

/** One order in a money list: where, its number in mono, the amount. */
export function OrderMoneyRow({ place, number, amount, first, onPress, testID }: { place: string; number?: string | null; amount: string; first?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <XStack alignItems="center" gap={10} minHeight={52} paddingVertical={6} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" onPress={onPress} pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined} accessibilityRole={onPress ? 'button' : 'text'} testID={testID}>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                    {place}
                </Body>
                {number ? (
                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1} selectable>
                        {number}
                    </Body>
                ) : null}
            </YStack>
            <Body fontSize={16} lineHeight={21} fontWeight="800" tabular>
                {amount}
            </Body>
        </XStack>
    );
}

/** The 13/700 label above a group on the hand-over screen ("Who are you handing it to?"). */
export function FieldLabel({ children }: { children: string }) {
    return (
        <Body fontSize={13} lineHeight={18} fontWeight="700" tone="secondary">
            {children}
        </Body>
    );
}

/** Two choices side by side, the chosen one filled (MoneyA "Their code / Their signature"). */
export function Segments<V extends string>({ options, value, onChange, label, testID }: { options: { value: V; label: string }[]; value: V; onChange: (value: V) => void; label: string; testID?: string }) {
    return (
        <XStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={label} testID={testID}>
            {options.map((option) => {
                const on = option.value === value;
                return (
                    <XStack
                        key={option.value}
                        flex={1}
                        height={40}
                        alignItems="center"
                        justifyContent="center"
                        borderRadius={12}
                        borderWidth={1}
                        borderColor={on ? '$textPrimary' : '$border'}
                        backgroundColor={on ? '$textPrimary' : '$transparent'}
                        onPress={() => onChange(option.value)}
                        pressStyle={{ opacity: 0.8 }}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        testID={testID ? `${testID}-${option.value}` : undefined}
                    >
                        <Body fontSize={14} lineHeight={18} fontWeight="800" color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                            {option.label}
                        </Body>
                    </XStack>
                );
            })}
        </XStack>
    );
}

/**
 * The depot person's four-digit code: four 56-high boxes, mono, a filled one
 * edged in the brand colour and an empty one showing a dot. One invisible field
 * over them takes the typing, so paste and backspace work as anywhere.
 */
export function DepotCode({ value, onChange, label, error, testID }: { value: string; onChange: (code: string) => void; label: string; error?: boolean; testID?: string }) {
    const input = React.useRef<TextInput>(null);
    return (
        <View>
            <XStack gap={8}>
                {[0, 1, 2, 3].map((i) => {
                    const digit = value[i];
                    return (
                        <YStack key={i} flex={1} height={56} borderRadius={14} alignItems="center" justifyContent="center" backgroundColor="$surface" borderWidth={digit ? 1.5 : 1} borderColor={error ? '$danger' : digit ? '$primary' : '$border'}>
                            <Body fontFamily="$mono" fontSize={26} lineHeight={32} fontWeight="600" color={digit ? '$textPrimary' : '$textMuted'}>
                                {digit ?? '·'}
                            </Body>
                        </YStack>
                    );
                })}
            </XStack>
            <TextInput
                ref={input}
                value={value}
                onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                inputMode="numeric"
                maxLength={4}
                caretHidden
                accessibilityLabel={label}
                testID={testID}
                style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, opacity: 0.011, color: 'transparent', fontSize: 1 }}
            />
        </View>
    );
}

/** The small tag of the mockups (`.tg`): Cash $48.00, Card, Offer, Couldn't deliver, Upcoming. */
export function MoneyTag({ children, tone = 'neutral', size = 'sm', testID }: { children: string; tone?: 'neutral' | 'cash' | 'offer' | 'danger' | 'success' | 'info'; size?: 'sm' | 'md'; testID?: string }) {
    const look = {
        neutral: { fill: '$surfaceRaised', color: '$textSecondary' },
        cash: { fill: '$warningFill', color: '$warningText' },
        offer: { fill: '$warningFill', color: '$warningText' },
        danger: { fill: '$dangerFill', color: '$dangerText' },
        success: { fill: '$successFill', color: '$successText' },
        info: { fill: '$surfaceRaised', color: '$textSecondary' },
    }[tone];
    const md = size === 'md';
    return (
        <XStack height={md ? 24 : 20} paddingHorizontal={md ? 9 : 7} alignItems="center" borderRadius={md ? 12 : 10} backgroundColor={look.fill as never} flexShrink={0} testID={testID}>
            <Body fontSize={md ? 12 : 11} lineHeight={md ? 16 : 14} fontWeight="800" color={look.color as never} numberOfLines={1}>
                {children}
            </Body>
        </XStack>
    );
}

/** Label left, figure right, 40 high (MoneyStates `.fr`). */
export function FigureRow({ label, value, tone, first, testID }: { label: string; value: string; tone?: 'warning' | 'muted'; first?: boolean; testID?: string }) {
    return (
        <XStack alignItems="center" justifyContent="space-between" gap={10} height={40} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" testID={testID}>
            <Body fontSize={14} lineHeight={18} tone="secondary">
                {label}
            </Body>
            <Body fontSize={14} lineHeight={18} fontWeight="800" tabular numberOfLines={1} color={tone === 'warning' ? '$warningText' : tone === 'muted' ? '$textMuted' : '$textPrimary'}>
                {value}
            </Body>
        </XStack>
    );
}

/** A week's bars: the days so far in the brand colour, today brighter, days to come as stubs (MoneyB). */
export function WeekBars({ bars, width = 110, height = 48 }: { bars: { amount: number; future?: boolean; today?: boolean }[]; width?: number; height?: number }) {
    const primary = useColor('primary');
    const muted = useColor('border');
    const n = Math.max(1, bars.length);
    const gap = n > 10 ? 2 : 4;
    const barW = Math.max(2, (width - gap * (n - 1)) / n);
    const max = Math.max(1, ...bars.map((bar) => bar.amount));
    return (
        <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {bars.map((bar, i) => {
                const h = bar.future || bar.amount <= 0 ? 8 : Math.max(8, Math.round((bar.amount / max) * height));
                return <Rect key={i} x={i * (barW + gap)} y={height - h} width={barW} height={h} rx={Math.min(3, barW / 2)} fill={bar.future || bar.amount <= 0 ? muted : primary} opacity={bar.today || bar.future || bar.amount <= 0 ? 1 : 0.85} />;
            })}
        </Svg>
    );
}
