/**
 * The pieces of the Waypoint screen's sheet — design round 3 (WaypointA.dc.html s205,
 * WaypointStates.dc.html s209).
 *
 * The sheet is the order screen's (radius 26, the map above it), and its cards are the
 * route's: radius 16, a 1px border on the surface. These draw what the screen worked out;
 * none of them fetch anything.
 *
 *   MetricGrid    ETA · Window · From you, three cells with a line under each figure
 *   FactRows      a card of label / value rows (the steps here, what was captured, a fuel ETA)
 *   StateCard     who decided the order, or what waits for signal: an icon, a title, a line
 *   OrderRow      an order at the waypoint: its colour, its tracking number in full, what it needs
 *   ContactRow    who to ask for, with Message and Call
 *   NoteRow       the waypoint's note, the gate code in mono
 *   GhostButton   the quiet actions under the big ones
 */
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { Glyph, IconButton, type GlyphName } from '../jobs/parts';
import { HomeIcon } from '../home/parts';

const RADIUS = 16;

/* -- ETA · Window · From you ------------------------------------------------------------ */

export interface MetricCell {
    key: string;
    label: string;
    value: string;
    hint?: string;
    hintTone?: 'success' | 'warning' | 'danger' | 'secondary';
    /** Greyed: a figure from before the signal went (I · no signal). */
    stale?: boolean;
    /** The middle cell is wider: a window reads "14:00–15:00". */
    wide?: boolean;
}

export function MetricGrid({ cells, testID }: { cells: MetricCell[]; testID?: string }) {
    if (!cells.length) return null;
    return (
        <XStack borderRadius={RADIUS} borderWidth={1} borderColor="$border" backgroundColor="$surface" testID={testID}>
            {cells.map((cell, index) => (
                <YStack
                    key={cell.key}
                    flex={cell.wide ? 1.4 : 0.9}
                    minWidth={0}
                    gap={1}
                    paddingVertical={10}
                    paddingHorizontal={12}
                    borderLeftWidth={index ? 1 : 0}
                    borderColor="$border"
                    testID={testID ? `${testID}-${cell.key}` : undefined}
                >
                    <Secondary fontSize={12} lineHeight={15} numberOfLines={1}>
                        {cell.label}
                    </Secondary>
                    <Body fontSize={18} lineHeight={22} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} tone={cell.stale ? 'muted' : 'primary'}>
                        {cell.value}
                    </Body>
                    {cell.hint ? (
                        <Body fontSize={12} lineHeight={15} numberOfLines={1} tone={cell.hintTone ?? 'secondary'}>
                            {cell.hint}
                        </Body>
                    ) : null}
                </YStack>
            ))}
        </XStack>
    );
}

/* -- Label / value rows ------------------------------------------------------------------- */

export interface FactRow {
    key: string;
    label: string;
    value?: string;
    /** The value is the row's action ("Open", "Start break"). */
    action?: boolean;
    mono?: boolean;
    /** A line in mono under the label, the row then stacked: "You · waypoint" and the two positions. */
    detail?: string;
    onPress?: () => void;
    testID?: string;
}

export function FactRows({ rows, testID }: { rows: FactRow[]; testID?: string }) {
    if (!rows.length) return null;
    return (
        <YStack borderRadius={RADIUS} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" testID={testID}>
            {rows.map((row, index) => (
                <XStack
                    key={row.key}
                    alignItems="center"
                    justifyContent="space-between"
                    gap={10}
                    minHeight={40}
                    paddingVertical={8}
                    paddingHorizontal={14}
                    borderTopWidth={index ? 1 : 0}
                    borderColor="$border"
                    onPress={row.onPress}
                    pressStyle={row.onPress ? { opacity: 0.7 } : undefined}
                    accessibilityRole={row.onPress ? 'button' : undefined}
                    testID={row.testID}
                >
                    {row.detail ? (
                        <YStack flex={1} minWidth={0} gap={2}>
                            <Secondary fontSize={12} lineHeight={16}>
                                {row.label}
                            </Secondary>
                            <Body fontFamily="$mono" fontSize={12} lineHeight={16} tabular selectable>
                                {row.detail}
                            </Body>
                        </YStack>
                    ) : (
                        <Secondary fontSize={14} lineHeight={19} flexShrink={1}>
                            {row.label}
                        </Secondary>
                    )}
                    {row.value ? (
                        <Body fontSize={14} lineHeight={19} fontWeight="800" tabular numberOfLines={1} flexShrink={0} maxWidth="60%" tone={row.action ? 'brand' : 'primary'} fontFamily={row.mono ? '$mono' : undefined}>
                            {row.value}
                        </Body>
                    ) : null}
                </XStack>
            ))}
        </YStack>
    );
}

/* -- Who decided, and what waits for signal --------------------------------------------- */

export type StateIcon = 'lock' | 'pin' | 'clock' | 'phone';

function StateGlyph({ name, color }: { name: StateIcon; color: string }) {
    const common = { fill: 'none', stroke: color, strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
    return (
        <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            {name === 'lock' ? (
                <>
                    <Rect x={5} y={10} width={14} height={10} rx={2} {...common} />
                    <Path d="M8 10V7a4 4 0 0 1 8 0v3" {...common} />
                </>
            ) : name === 'pin' ? (
                <Path d="M12 17v5M8 3h8l-1 6 3 4H6l3-4z" {...common} />
            ) : name === 'clock' ? (
                <>
                    <Circle cx={12} cy={12} r={8.5} {...common} />
                    <Path d="M12 7.5V12l3 2" {...common} />
                </>
            ) : (
                <>
                    <Rect x={7} y={3} width={10} height={18} rx={2} {...common} />
                    <Path d="M11 17h2" {...common} />
                </>
            )}
        </Svg>
    );
}

/** s209 E, F, I, J: neutral (locked, saved on phone), brand (pinned by you), warning (waiting for dispatch). */
export function StateCard({ tone, icon, title, body, testID }: { tone: 'neutral' | 'brand' | 'warning'; icon: StateIcon; title: string; body?: string; testID?: string }) {
    const theme = useTheme();
    const ink = (tone === 'brand' ? theme.primary?.val : tone === 'warning' ? theme.warningText?.val : theme.textSecondary?.val) as string;
    return (
        <XStack
            alignItems="flex-start"
            gap={12}
            padding={14}
            borderRadius={RADIUS}
            borderWidth={tone === 'warning' ? 1.5 : 1}
            borderColor={tone === 'brand' ? '$primary' : tone === 'warning' ? '$warningBorder' : '$border'}
            backgroundColor={tone === 'brand' ? '$primaryFill' : tone === 'warning' ? '$warningFill' : '$surface'}
            testID={testID}
        >
            <YStack width={40} height={40} borderRadius={20} alignItems="center" justifyContent="center" flexShrink={0} backgroundColor={tone === 'brand' ? '$primaryFill' : tone === 'warning' ? '$warningFill' : '$surfaceRaised'}>
                <StateGlyph name={icon} color={ink} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" tone={tone === 'brand' ? 'brand' : tone === 'warning' ? 'warning' : 'primary'} accessibilityRole="header">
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

/* -- The order card's rows ---------------------------------------------------------------- */

/** One row of the order card. The first row has no rule above it. */
function CardRow({ first, children, onPress, label, testID, alignTop }: { first?: boolean; children: React.ReactNode; onPress?: () => void; label?: string; testID?: string; alignTop?: boolean }) {
    return (
        <XStack
            alignItems={alignTop ? 'flex-start' : 'center'}
            gap={10}
            minHeight={52}
            paddingHorizontal={12}
            paddingVertical={alignTop ? 10 : 4}
            borderTopWidth={first ? 0 : 1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.7 } : undefined}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={label}
            testID={testID}
        >
            {children}
        </XStack>
    );
}

export function OrderCard({ children, testID }: { children: React.ReactNode; testID?: string }) {
    return (
        <YStack borderRadius={RADIUS} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" testID={testID}>
            {children}
        </YStack>
    );
}

/** An order at the waypoint: its colour, its tracking number in full, what it needs here. Opens the order. */
export function OrderRow({ first, color, trackingNumber, line, aside, onPress, label, testID }: { first?: boolean; color: string; trackingNumber: string; line?: string; aside?: string; onPress?: () => void; label?: string; testID?: string }) {
    const theme = useTheme();
    return (
        <CardRow first={first} onPress={onPress} label={label} testID={testID}>
            <YStack width={10} height={10} borderRadius={3} flexShrink={0} backgroundColor={color as never} />
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontFamily="$mono" fontSize={14} lineHeight={19} fontWeight="600" numberOfLines={1} selectable>
                    {trackingNumber}
                </Body>
                {line ? (
                    <Secondary fontSize={12} lineHeight={16} numberOfLines={1}>
                        {line}
                    </Secondary>
                ) : null}
            </YStack>
            {aside ? (
                <Body fontSize={13} lineHeight={17} fontWeight="800" tone="secondary" numberOfLines={1} flexShrink={0}>
                    {aside}
                </Body>
            ) : null}
            {onPress ? <Glyph name="chevron" size={14} strokeWidth={2.6} color={theme.textSecondary?.val as string} /> : null}
        </CardRow>
    );
}

/** Who to ask for here, with Message and Call (44dp round, as on the route). */
export function ContactRow({ first, name, phone, messageLabel, callLabel, onMessage, onCall, testID }: { first?: boolean; name: string; phone?: string; messageLabel: string; callLabel: string; onMessage?: () => void; onCall?: () => void; testID?: string }) {
    return (
        <CardRow first={first} testID={testID}>
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                    {name}
                </Body>
                {phone ? (
                    <Secondary fontFamily="$mono" fontSize={12} lineHeight={16} tabular numberOfLines={1} selectable>
                        {phone}
                    </Secondary>
                ) : null}
            </YStack>
            {onMessage ? <IconButton name="message" label={messageLabel} onPress={onMessage} size={44} round testID={testID ? `${testID}-message` : undefined} /> : null}
            {onCall ? <IconButton name="call" label={callLabel} onPress={onCall} size={44} round testID={testID ? `${testID}-call` : undefined} /> : null}
        </CardRow>
    );
}

/** The waypoint's note, in full; the gate code in mono. */
export function NoteRow({ first, text, code, codeLabel, testID }: { first?: boolean; text?: string; code?: string; codeLabel?: string; testID?: string }) {
    const theme = useTheme();
    return (
        <CardRow first={first} alignTop testID={testID}>
            <YStack marginTop={2} flexShrink={0}>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={theme.warningText?.val as string} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                    <Circle cx={12} cy={12} r={8.5} />
                    <Path d="M12 8v4.5M12 16v.5" />
                </Svg>
            </YStack>
            <Body flex={1} fontSize={13} lineHeight={18} tone="warning" selectable>
                {text ? `${text}${code ? ' ' : ''}` : ''}
                {code ? (
                    <>
                        {codeLabel ? `${codeLabel} ` : ''}
                        <Body fontFamily="$mono" fontSize={13} lineHeight={18} fontWeight="600" tone="primary">
                            {code}
                        </Body>
                        .
                    </>
                ) : null}
            </Body>
        </CardRow>
    );
}

/* -- Chips --------------------------------------------------------------------------------- */

export function Chip({ label, tone, icon, testID }: { label: string; tone?: 'warning'; icon?: 'cash'; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack
            alignItems="center"
            gap={6}
            height={30}
            paddingHorizontal={10}
            borderRadius={15}
            borderWidth={1}
            borderColor={tone === 'warning' ? '$warningBorder' : '$border'}
            backgroundColor={tone === 'warning' ? '$warningFill' : '$surface'}
            testID={testID}
        >
            {icon ? <HomeIcon name={icon} size={14} color={(tone === 'warning' ? theme.warningText?.val : theme.textSecondary?.val) as string} /> : null}
            <Body fontSize={13} lineHeight={17} fontWeight="700" tabular tone={tone === 'warning' ? 'warning' : 'secondary'}>
                {label}
            </Body>
        </XStack>
    );
}

/* -- Quiet actions ------------------------------------------------------------------------- */

/** 40dp, no frame, 15/700: "Do this one next", "Can't deliver", "Skip". */
export function GhostButton({ label, onPress, tone, icon, disabled, busy, testID }: { label: string; onPress?: () => void; tone?: 'danger'; icon?: GlyphName; disabled?: boolean; /** Its press is being answered: a spinner in the icon's place, no second press. */ busy?: boolean; testID?: string }) {
    const theme = useTheme();
    const inert = disabled || busy;
    const ink = (tone === 'danger' ? theme.dangerText?.val : theme.textSecondary?.val) as string;
    return (
        <XStack
            flex={1}
            height={40}
            alignItems="center"
            justifyContent="center"
            gap={6}
            opacity={disabled && !busy ? 0.45 : 1}
            onPress={inert ? undefined : onPress}
            pressStyle={{ opacity: 0.6 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: !!inert, busy: !!busy }}
            testID={testID}
        >
            {busy ? <Spinner size="small" color={ink} /> : icon ? <Glyph name={icon} size={15} strokeWidth={2.4} color={ink} /> : null}
            <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1} color={ink as never}>
                {label}
            </Body>
        </XStack>
    );
}
