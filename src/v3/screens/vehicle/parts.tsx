/**
 * The pieces the vehicle screens are built from — design round 3, Vehicle
 * ideas A–D and the states board (`VehicleA…D.dc.html`, `VehicleStates.dc.html`).
 *
 * Built on the Me area's card, row and plate (`../me/parts`) and the
 * inspection screens' foot bar, so the vehicle screens sit with the rest of
 * round 3 rather than beside it.
 */
import React from 'react';
import { Image } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { RoundButton } from '../../onboarding/AuthScaffold';
import { isRTL } from '../../i18n/direction';
import { CARD_PAD, useColor } from '../me/parts';

/* -- Icons ------------------------------------------------------------------ */

/** Stroke paths from the vehicle mockups (24×24). */
export const VEHICLE_ICONS = {
    check: 'M9 4h6l1 3h3v13H5V7h3zM9 13l2 2 4-4',
    checkDue: 'M9 4h6l1 3h3v13H5V7h3zM12 11v3M12 16.5v.5',
    issue: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
    wrench: 'M15 4a5 5 0 0 0-4.6 6.9L4 17.3V20h2.7l6.4-6.4A5 5 0 0 0 20 9l-3 1-2-2 1-3z',
    fuel: 'M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M4 20h11M14 10h2.5a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6M7.5 8h4',
    paper: 'M7 3h7l5 5v13H7zM14 3v5h5',
    paperGone: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13l4 4M14 13l-4 4',
    trailer: 'M3 7h14v9H3zM17 13h4M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    history: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 8v4l3 2',
    calendar: 'M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M9 3v4M15 3v4',
    eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
    offRoad: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.5 5.5l13 13',
    phone: 'M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17h2',
    tick: 'M5 12.5l4.5 4.5L19 7.5',
    plus: 'M12 5v14M5 12h14',
    chevron: 'M9 5l7 7-7 7',
    back: 'M15 5l-7 7 7 7',
    search: 'M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4 4',
    close: 'M6 6l12 12M18 6L6 18',
    chat: 'M4 5h16v11H9l-5 4z',
    noEnd: 'M5 12h14',
} as const;

export type VehicleIconName = keyof typeof VEHICLE_ICONS;

export function VIcon({ name, size = 20, color = 'textSecondary', strokeWidth = 2.4 }: { name: VehicleIconName; size?: number; color?: string; strokeWidth?: number }) {
    const stroke = useColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            <Path d={VEHICLE_ICONS[name]} />
        </Svg>
    );
}

/** The van drawn in line, for a vehicle with no photograph (the mockups' hero and thumbnails). */
export function VanDrawing({ width = 110, color = 'textMuted', strokeWidth = 2.6 }: { width?: number; color?: string; strokeWidth?: number }) {
    const stroke = useColor(color);
    return (
        <Svg width={width} height={(width * 64) / 120} viewBox="0 0 120 64" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M6 46V16a4 4 0 0 1 4-4h56v34M66 22h22l18 16v8h-8M6 46h10M40 46h44M76 22v14h24" />
            <Circle cx={28} cy={48} r={9} />
            <Circle cx={92} cy={48} r={9} />
        </Svg>
    );
}

/* -- Words with a mark -------------------------------------------------------- */

export type Standing = 'good' | 'soon' | 'now' | 'neutral';

/** Never colour alone: a tick, a triangle or a square goes with the word. */
export const MARKS: Record<Standing, string> = { good: '✓', soon: '▲', now: '■', neutral: '' };
export const TONE_OF: Record<Standing, 'success' | 'warning' | 'danger' | 'secondary'> = { good: 'success', soon: 'warning', now: 'danger', neutral: 'secondary' };

/** "✓ Passed", "▲ Insurance ends 14 Dec", "■ 1 Stop now": bold, in the standing's colour. */
export function Marked({ standing, children, mark }: { standing: Standing; children: string; /** A mark of the caller's own (an issue's priority). */ mark?: string }) {
    const glyph = mark ?? MARKS[standing];
    return (
        <Body fontSize={13} fontWeight="800" tone={TONE_OF[standing]} numberOfLines={1}>
            {glyph ? `${glyph} ${children}` : children}
        </Body>
    );
}

/* -- The top of a screen -------------------------------------------------------- */

/** Back, a title over a quiet line, and one action at the right ("Change"). */
export function VehicleHeader({
    title,
    sub,
    backLabel,
    onBack,
    leading,
    action,
    topInset = 0,
    testID,
}: {
    title: string;
    sub?: React.ReactNode;
    backLabel: string;
    onBack?: () => void;
    /** Drawn between the back button and the title (D's thumbnail). */
    leading?: React.ReactNode;
    action?: React.ReactNode;
    /** The status-bar space above it (useTopInset). */
    topInset?: number;
    testID?: string;
}) {
    return (
        <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 4} paddingBottom={10} testID={testID}>
            {onBack ? <RoundButton kind="back" label={backLabel} onPress={onBack} testID={testID ? `${testID}-back` : undefined} /> : null}
            {leading}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={20} lineHeight={25} fontWeight="800" numberOfLines={1} accessibilityRole="header">
                    {title}
                </Body>
                {typeof sub === 'string' ? (
                    <Secondary fontSize={13} numberOfLines={1}>
                        {sub}
                    </Secondary>
                ) : (
                    sub
                )}
            </YStack>
            {action}
        </XStack>
    );
}

/** The bordered "Change" at a header's right. */
export function HeaderAction({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) {
    return (
        <XStack
            height={40}
            paddingHorizontal={12}
            alignItems="center"
            borderRadius={20}
            borderWidth={1}
            borderColor="$border"
            flexShrink={0}
            onPress={onPress}
            pressStyle={{ opacity: 0.6 }}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <Body fontSize={13} fontWeight="800" numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/* -- Rows, chips, messages ---------------------------------------------------------- */

/** One summary row of My vehicle: icon, a word, its summary with a mark, and the way in. 50 high. */
export function SummaryRow({ icon, label, children, first, onPress, testID }: { icon: VehicleIconName; label: string; children?: React.ReactNode; first?: boolean; onPress?: () => void; testID?: string }) {
    return (
        <XStack
            minHeight={50}
            alignItems="center"
            gap={12}
            paddingHorizontal={CARD_PAD}
            borderTopWidth={first ? 0 : 1}
            borderTopColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined}
            accessibilityRole={onPress ? 'button' : 'text'}
            accessibilityLabel={label}
            testID={testID}
        >
            <VIcon name={icon} color="infoText" />
            <Body width={72} flexShrink={0} fontSize={15} fontWeight="800" numberOfLines={1}>
                {label}
            </Body>
            <XStack flex={1} minWidth={0} alignItems="center" overflow="hidden">
                {children}
            </XStack>
            {onPress ? (
                <YStack style={isRTL() ? { transform: [{ scaleX: -1 }] } : undefined}>
                    <VIcon name="chevron" size={16} color="textMuted" />
                </YStack>
            ) : null}
        </XStack>
    );
}

const CHIP = {
    neutral: { fill: '$surfaceRaised', text: 'secondary' as const },
    brand: { fill: '$infoFill', text: undefined },
    success: { fill: '$successFill', text: 'success' as const },
    warning: { fill: '$warningFill', text: 'warning' as const },
    danger: { fill: '$dangerFill', text: 'danger' as const },
};

/** A 26-high pill inside a card: "In progress", "Reported by you", "Ends 14 Dec 2026". */
export function Pill({ children, tone = 'neutral', icon, mark, testID }: { children: string; tone?: keyof typeof CHIP; icon?: VehicleIconName; mark?: React.ReactNode; testID?: string }) {
    const look = CHIP[tone];
    const ink = tone === 'brand' ? 'infoText' : tone === 'neutral' ? 'textSecondary' : `${tone}Text`;
    return (
        <XStack height={26} paddingHorizontal={9} alignItems="center" gap={6} borderRadius={13} backgroundColor={look.fill as never} alignSelf="flex-start" flexShrink={1} testID={testID}>
            {mark}
            {icon ? <VIcon name={icon} size={12} color={ink} strokeWidth={icon === 'tick' ? 4 : 2.8} /> : null}
            <Body fontSize={12} fontWeight="800" numberOfLines={1} {...(look.text ? { tone: look.text } : { color: '$infoText' })}>
                {children}
            </Body>
        </XStack>
    );
}

const MESSAGE = {
    danger: { fill: '$dangerFill', border: '$dangerBorder', ring: '$dangerFill', ink: 'dangerText', head: 'danger' as const },
    warning: { fill: '$warningFill', border: '$warningBorder', ring: '$warningFill', ink: 'warningText', head: 'warning' as const },
    neutral: { fill: '$surface', border: '$border', ring: '$surfaceRaised', ink: 'textSecondary', head: 'primary' as const },
};

/** The states board's message: a round mark, a headline in the tone's colour, and a line under it. */
export function VehicleMessage({ tone, icon, title, body, alert, children, testID }: { tone: keyof typeof MESSAGE; icon: VehicleIconName; title: string; body?: React.ReactNode; alert?: boolean; children?: React.ReactNode; testID?: string }) {
    const look = MESSAGE[tone];
    return (
        <YStack gap={10} padding={14} borderRadius={16} backgroundColor={look.fill as never} borderWidth={tone === 'warning' ? 1.5 : 1} borderColor={look.border as never} accessibilityRole={alert ? 'alert' : undefined} testID={testID}>
            <XStack alignItems="flex-start" gap={12}>
                <YStack width={40} height={40} borderRadius={20} backgroundColor={look.ring as never} alignItems="center" justifyContent="center" flexShrink={0}>
                    <VIcon name={icon} size={20} color={look.ink} strokeWidth={2.6} />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800" tone={look.head}>
                        {title}
                    </Body>
                    {typeof body === 'string' ? (
                        <Body fontSize={14} lineHeight={19} color="$textSecondary">
                            {body}
                        </Body>
                    ) : (
                        body
                    )}
                </YStack>
            </XStack>
            {children}
        </YStack>
    );
}

/** The states board's 52-high button pair ("Cancel" / "Switch and check"). */
export function PairButton({ label, kind = 'primary', onPress, disabled, loading, testID }: { label: string; kind?: 'primary' | 'secondary'; onPress?: () => void; disabled?: boolean; loading?: boolean; testID?: string }) {
    const inert = disabled || loading;
    return (
        <XStack
            flex={1}
            height={52}
            alignItems="center"
            justifyContent="center"
            gap={10}
            borderRadius={16}
            paddingHorizontal={12}
            backgroundColor={kind === 'primary' ? '$primary' : '$surfaceRaised'}
            borderWidth={kind === 'secondary' ? 1 : 0}
            borderColor="$border"
            opacity={disabled ? 0.5 : 1}
            onPress={inert ? undefined : onPress}
            pressStyle={inert ? undefined : { opacity: 0.85 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!inert, busy: !!loading }}
            testID={testID}
        >
            {loading ? (
                <Spinner size="small" color={(kind === 'primary' ? '$onPrimary' : '$textPrimary') as never} />
            ) : (
                <Body fontSize={17} fontWeight="800" color={kind === 'primary' ? '$onPrimary' : '$textPrimary'} numberOfLines={1}>
                    {label}
                </Body>
            )}
        </XStack>
    );
}

/** A vehicle or a trailer in a list: name over a status line, the plate at the right. 60 high. */
export function UnitRow({
    name,
    status,
    statusTone,
    plate,
    selected,
    dim,
    thumb,
    onPress,
    testID,
}: {
    name: string;
    status?: string;
    statusTone?: 'success' | 'warning' | 'danger' | 'secondary';
    plate?: string | null;
    selected?: boolean;
    dim?: boolean;
    /** A picture at the row's start: the vehicle's photo (`url`), else the van drawn in line, as Vehicle history's header. */
    thumb?: { url?: string };
    onPress?: () => void;
    testID?: string;
}) {
    return (
        <XStack
            minHeight={60}
            alignItems="center"
            gap={12}
            paddingHorizontal={12}
            paddingVertical={8}
            borderRadius={14}
            borderWidth={selected ? 2 : 1}
            borderColor={selected ? '$primary' : '$border'}
            backgroundColor="$surface"
            opacity={dim ? 0.55 : 1}
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.8 } : undefined}
            accessibilityRole={onPress ? 'radio' : 'text'}
            accessibilityState={onPress ? { selected: !!selected } : undefined}
            testID={testID}
        >
            {thumb ? (
                <YStack width={56} height={44} borderRadius={10} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center" overflow="hidden" flexShrink={0} testID={testID ? `${testID}-thumb` : undefined}>
                    {thumb.url ? <Image source={{ uri: thumb.url }} style={{ width: 56, height: 44 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <VanDrawing width={36} strokeWidth={5} />}
                </YStack>
            ) : null}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} fontWeight="800" numberOfLines={1}>
                    {name}
                </Body>
                {status ? (
                    <Body fontSize={13} tone={statusTone ?? 'secondary'} numberOfLines={1}>
                        {status}
                    </Body>
                ) : null}
            </YStack>
            {plate ? (
                <XStack paddingHorizontal={7} paddingVertical={3} borderRadius={6} backgroundColor="#F5D447" flexShrink={0}>
                    <Body fontFamily="$mono" fontSize={14} fontWeight="600" color="#1A1500" numberOfLines={1}>
                        {plate}
                    </Body>
                </XStack>
            ) : null}
        </XStack>
    );
}

/** A paper drawn small: a light page with a coloured first line, in the paper's standing; a dashed outline for one not on file. */
export function PaperThumb({ accent, missing }: { accent?: string; missing?: boolean }) {
    const line = useColor('textMuted');
    if (missing) return <YStack width={44} height={56} borderRadius={8} borderWidth={2} borderStyle="dashed" borderColor="$border" flexShrink={0} testID="paper-thumb-missing" />;
    return (
        <YStack width={44} height={56} borderRadius={8} backgroundColor="#E6EBF2" gap={4} paddingVertical={8} paddingHorizontal={6} flexShrink={0}>
            <YStack height={3} width="70%" backgroundColor={accent as never} />
            <YStack height={3} backgroundColor={line} />
            <YStack height={3} width="80%" backgroundColor={line} />
            <YStack height={3} backgroundColor={line} />
        </YStack>
    );
}

/** Missing's own glyph: a dashed ring with a bar, where nothing is. */
export function MissingGlyph({ size = 12, color = 'dangerText' }: { size?: number; color?: string }) {
    const stroke = useColor(color);
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round">
            <Circle cx={12} cy={12} r={8.5} strokeDasharray="3 2.6" />
            <Path d="M8 12h8" />
        </Svg>
    );
}

/** A sentence with an identifier in it (a plate), the identifier monospaced and in full. */
export function WithMono({ text, value, size = 14, lineHeight, color = '$textSecondary' }: { text: string; value?: string | null; size?: number; lineHeight?: number; color?: string }) {
    const at = value ? text.indexOf(value) : -1;
    return (
        <Body fontSize={size} lineHeight={lineHeight} color={color as never}>
            {at < 0 || !value ? (
                text
            ) : (
                <>
                    {text.slice(0, at)}
                    <Body fontFamily="$mono" fontSize={size} lineHeight={lineHeight} fontWeight="500" color={color as never}>
                        {value}
                    </Body>
                    {text.slice(at + value.length)}
                </>
            )}
        </Body>
    );
}

/** The design's small secondary button inside a message: 44 high, as wide as its label, which never wraps. */
export function MessageButton({ label, icon, onPress, testID }: { label: string; icon?: VehicleIconName; onPress?: () => void; testID?: string }) {
    return (
        <XStack
            height={44}
            paddingHorizontal={16}
            gap={10}
            alignItems="center"
            justifyContent="center"
            alignSelf="flex-start"
            flexShrink={0}
            borderRadius={14}
            borderWidth={1}
            borderColor="$border"
            backgroundColor="$surfaceRaised"
            onPress={onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            {icon ? <VIcon name={icon} size={18} color="textPrimary" /> : null}
            <Body fontSize={15} fontWeight="800" numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}
