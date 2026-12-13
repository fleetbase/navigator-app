/**
 * The pieces of the optimise modal (round 3, s249–s252): the progress card, the saving
 * strip, the rows of the guess and of the result, the day pill, and the state messages.
 */
import type { ReactNode } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack, useTheme } from 'tamagui';
import { Body, Micro } from '../../ui/Text';
import { Glyph } from '../jobs/parts';
import { useShade } from '../../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

/* -- Icons, as the boards draw them ---------------------------------------------------- */

export function Tick({ color, size = 12, width = 4 }: { color: string; size?: number; width?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M5 12.5l4.5 4.5L19 7.5" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

export function Grip({ color }: { color: string }) {
    return (
        <Svg width={14} height={18} viewBox="0 0 14 18" accessibilityElementsHidden importantForAccessibility="no">
            {[3, 9, 15].flatMap((y) => [4, 10].map((x) => <Circle key={`${x}-${y}`} cx={x} cy={y} r={1.8} fill={color} />))}
        </Svg>
    );
}

export function LockIcon({ color, size = 14 }: { color: string; size?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
            <Rect x={6} y={11} width={12} height={9} rx={2} stroke={color} strokeWidth={2.6} />
            <Path d="M9 11V8a3 3 0 0 1 6 0v3" stroke={color} strokeWidth={2.6} strokeLinecap="round" />
        </Svg>
    );
}

export function PinIcon({ color }: { color: string }) {
    return (
        <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M12 17v5M8 3h8l-1 6 3 4H6l3-4z" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

const MSG_ICONS: Record<string, string> = {
    signal: 'M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01M3 3l18 18',
    clock: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5V12l3 2',
    swap: 'M4 7h11l-3-3M20 17H9l3 3',
    list: 'M5 6h14M5 12h14M5 18h8',
    error: 'M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17M12 7.5v5M12 16v.5',
    send: 'M4 12l16-8-6 16-2.5-6.5z',
    phone: 'M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17.5h2',
    tick: 'M5 12.5l4.5 4.5L19 7.5',
    equal: 'M5 9h14M5 15h14',
};

/* -- The progress card (s249) ----------------------------------------------------------- */

export type StepState = 'ok' | 'now' | 'wait';

export interface ProgressStep {
    key: string;
    label: string;
    state: StepState;
    /** "0.1 s", "42 pairs · 0.8 s", "VROOM". */
    value?: string;
}

function StepDot({ state }: { state: StepState }) {
    const theme = useTheme();
    if (state === 'ok') {
        return (
            <YStack width={22} height={22} borderRadius={11} backgroundColor="$successFill" alignItems="center" justifyContent="center">
                <Tick color={theme.successText?.val as string} />
            </YStack>
        );
    }
    return (
        <YStack width={22} height={22} borderRadius={11} borderWidth={2} borderColor={state === 'now' ? '$primary' : '$border'} alignItems="center" justifyContent="center">
            {state === 'now' ? <YStack width={8} height={8} borderRadius={4} backgroundColor="$primary" /> : null}
        </YStack>
    );
}

export function ProgressCard({ title, seconds, fraction, steps, note, t }: { title: string; seconds: number; fraction: number; steps: ProgressStep[]; note?: string; t: T }) {
    const theme = useTheme();
    return (
        <YStack borderRadius={18} backgroundColor="$primaryFill" borderWidth={1.5} borderColor="$primaryBorder" paddingVertical={12} paddingHorizontal={14} gap={8} accessibilityLiveRegion="polite" testID="optimise-progress">
            <XStack alignItems="center" gap={10}>
                <Spinner size="small" color={theme.primary?.val as string} />
                <Body flex={1} fontSize={17} lineHeight={22} fontWeight="800" numberOfLines={1} testID="optimise-progress-title">
                    {title}
                </Body>
                <Body fontSize={13} lineHeight={18} fontWeight="700" tone="brand" tabular testID="optimise-progress-seconds">
                    {t('optimiseFlow.seconds', { count: seconds })}
                </Body>
            </XStack>
            <YStack
                height={6}
                borderRadius={3}
                backgroundColor="$background"
                overflow="hidden"
                accessibilityRole="progressbar"
                accessibilityLabel={t('optimiseFlow.optimising')}
                accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
            >
                <YStack height={6} borderRadius={3} backgroundColor="$primary" width={`${Math.max(4, Math.min(100, fraction * 100))}%` as never} />
            </YStack>
            <YStack>
                {steps.map((step) => (
                    <XStack key={step.key} alignItems="center" gap={10} minHeight={30} testID={`optimise-step-${step.key}-${step.state}`}>
                        <StepDot state={step.state} />
                        <Body flex={1} fontSize={14} lineHeight={19} fontWeight="700" tone={step.state === 'wait' ? 'muted' : 'primary'} numberOfLines={1}>
                            {step.label}
                        </Body>
                        {step.value ? (
                            <Body fontSize={12} lineHeight={16} tone="secondary" tabular numberOfLines={1}>
                                {step.value}
                            </Body>
                        ) : null}
                    </XStack>
                ))}
            </YStack>
            {note ? (
                <Body fontSize={12} lineHeight={17} tone="secondary">
                    {note}
                </Body>
            ) : null}
        </YStack>
    );
}

/* -- The saving strip (s210, in s250) --------------------------------------------------- */

export function SavingStrip({ title, sub, tone, testID }: { title: string; sub?: string; tone: 'success' | 'neutral' | 'warning'; testID?: string }) {
    const theme = useTheme();
    const color = (tone === 'success' ? theme.successText?.val : tone === 'warning' ? theme.warningText?.val : theme.textSecondary?.val) as string;
    return (
        <XStack
            alignItems="center"
            gap={10}
            paddingVertical={10}
            paddingLeft={14}
            paddingRight={12}
            borderRadius={16}
            backgroundColor={tone === 'success' ? '$successFill' : tone === 'warning' ? '$warningFill' : '$surface'}
            borderWidth={1}
            borderColor={tone === 'success' ? '$successBorder' : tone === 'warning' ? '$warningBorder' : '$border'}
            accessibilityLiveRegion="polite"
            testID={testID}
        >
            <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
                <Path d={tone === 'neutral' ? MSG_ICONS.equal : MSG_ICONS.tick} stroke={color} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
            </Svg>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" tabular color={(tone === 'neutral' ? theme.textPrimary?.val : color) as never}>
                    {title}
                </Body>
                {sub ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary" tabular>
                        {sub}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

/* -- A state message (s252) -------------------------------------------------------------- */

export function StateMessage({ tone, icon, title, body, testID }: { tone: 'neutral' | 'warning' | 'brand' | 'danger' | 'success'; icon: keyof typeof MSG_ICONS; title: string; body?: string; testID?: string }) {
    const theme = useTheme();
    const fill = { neutral: '$surface', warning: '$warningFill', brand: '$primaryFill', danger: '$dangerFill', success: '$successFill' }[tone];
    const border = { neutral: '$border', warning: '$warningBorder', brand: '$primaryBorder', danger: '$dangerBorder', success: '$successBorder' }[tone];
    const ink = { neutral: theme.textSecondary?.val, warning: theme.warningText?.val, brand: theme.primary?.val, danger: theme.dangerText?.val, success: theme.successText?.val }[tone] as string;
    return (
        <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor={fill as never} borderWidth={tone === 'warning' || tone === 'brand' ? 1.5 : 1} borderColor={border as never} testID={testID}>
            <YStack width={40} height={40} borderRadius={20} backgroundColor={tone === 'neutral' ? '$surfaceRaised' : (fill as never)} alignItems="center" justifyContent="center" flexShrink={0}>
                <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
                    <Path d={MSG_ICONS[icon]} stroke={ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" tone={tone === 'warning' ? 'warning' : tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'primary'}>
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

/* -- A waypoint marker, as the rows draw it ----------------------------------------------- */

export function RowMark({ label, color, heading }: { label: string; color: string; heading?: boolean }) {
    return (
        <YStack width={32} height={32} borderRadius={16} alignItems="center" justifyContent="center" backgroundColor={(heading ? 'rgba(61,123,250,0.45)' : 'transparent') as never} flexShrink={0} marginHorizontal={-3}>
            <YStack width={26} height={26} borderRadius={13} borderWidth={2} borderColor="#FFFFFF" backgroundColor={color as never} alignItems="center" justifyContent="center">
                <Body fontSize={12} lineHeight={15} fontWeight="800" color="#FFFFFF" tabular>
                    {label}
                </Body>
            </YStack>
        </YStack>
    );
}

/* -- A row of the first guess (s249): one card, rows divided ------------------------------- */

export function GuessRow({ first, mark, name, sub, value, valueTone, tag, tagTone, locked, testID }: { first?: boolean; mark: ReactNode; name: string; sub: string; value?: string; valueTone?: 'muted' | 'primary'; tag?: string; tagTone?: 'brand' | 'success' | 'secondary'; locked?: boolean; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={10} height={56} paddingLeft={10} paddingRight={4} borderTopWidth={first ? 0 : 1} borderColor="$border" testID={testID}>
            {mark}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {name}
                </Body>
                <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                    {sub}
                </Body>
            </YStack>
            <YStack alignItems="flex-end" flexShrink={0}>
                {value ? (
                    <Body fontSize={15} lineHeight={20} fontWeight="800" tabular tone={valueTone ?? 'primary'}>
                        {value}
                    </Body>
                ) : null}
                {tag ? (
                    <Micro fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} tone={tagTone ?? 'secondary'}>
                        {tag}
                    </Micro>
                ) : null}
            </YStack>
            <YStack width={32} height={44} alignItems="center" justifyContent="center">
                {locked ? <LockIcon color={theme.textMuted?.val as string} /> : null}
            </YStack>
        </XStack>
    );
}

/* -- A row of the result (s250): its own card, draggable ------------------------------------- */

export function ResultRow({
    was,
    mark,
    name,
    sub,
    eta,
    tag,
    tagTone,
    delta,
    deltaTone,
    handle,
    heading,
    lifted,
    liftedNote,
    accessibilityActions,
    onAccessibilityAction,
    testID,
}: {
    was?: number;
    mark: ReactNode;
    name: string;
    sub: string;
    eta?: string;
    tag?: string;
    tagTone?: 'success' | 'warning' | 'secondary' | 'brand';
    delta?: string;
    deltaTone?: 'warning' | 'success' | 'neutral';
    handle: 'grip' | 'lock' | 'none';
    heading?: boolean;
    lifted?: boolean;
    liftedNote?: string;
    accessibilityActions?: { name: string; label: string }[];
    onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
    testID?: string;
}) {
    const shade = useShade();
    const theme = useTheme();
    return (
        <XStack
            alignItems="center"
            gap={10}
            height={lifted ? 64 : 58}
            paddingLeft={8}
            paddingRight={4}
            marginBottom={8}
            borderRadius={16}
            backgroundColor={lifted ? '$surfaceRaised' : heading ? '$primaryFill' : '$surface'}
            borderWidth={lifted || heading ? 1.5 : 1}
            borderColor={lifted || heading ? '$primary' : '$border'}
            shadowColor={lifted ? '$shadowColor' : undefined}
            shadowOpacity={lifted ? shade(0.6) : 0}
            shadowRadius={lifted ? 18 : 0}
            shadowOffset={{ width: 0, height: 18 }}
            style={lifted ? { transform: [{ rotate: '-1.2deg' }] } : undefined}
            elevationAndroid={lifted ? 12 : 0}
            accessible
            accessibilityLabel={[name, sub, eta, tag, delta].filter(Boolean).join(', ')}
            accessibilityActions={accessibilityActions}
            onAccessibilityAction={onAccessibilityAction}
            testID={testID}
        >
            <Body width={14} textAlign="right" fontSize={11} lineHeight={14} fontWeight="700" tone="muted" tabular textDecorationLine="line-through" flexShrink={0}>
                {was != null ? String(was) : ''}
            </Body>
            {mark}
            <YStack flex={1} minWidth={0} gap={1}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {name}
                </Body>
                <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                    {lifted && liftedNote ? liftedNote : sub}
                </Body>
            </YStack>
            {lifted ? null : (
                <YStack alignItems="flex-end" flexShrink={0}>
                    {eta ? (
                        <Body fontSize={15} lineHeight={20} fontWeight="800" tabular>
                            {eta}
                        </Body>
                    ) : null}
                    {delta ? (
                        <YStack paddingHorizontal={6} borderRadius={8} backgroundColor={deltaTone === 'warning' ? '$warningFill' : deltaTone === 'success' ? '$successFill' : '$surfaceRaised'}>
                            <Body fontSize={11} lineHeight={18} fontWeight="800" tone={deltaTone === 'warning' ? 'warning' : deltaTone === 'success' ? 'success' : 'secondary'} tabular>
                                {delta}
                            </Body>
                        </YStack>
                    ) : tag ? (
                        <Micro fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} tone={tagTone ?? 'secondary'}>
                            {tag}
                        </Micro>
                    ) : null}
                </YStack>
            )}
            <YStack width={32} height={44} alignItems="center" justifyContent="center">
                {handle === 'grip' ? <Grip color={(lifted ? theme.primary?.val : theme.textMuted?.val) as string} /> : handle === 'lock' ? <LockIcon color={theme.textMuted?.val as string} /> : null}
            </YStack>
        </XStack>
    );
}

/** The dashed slot a held row would land in (s250). */
export function DropGap({ text }: { text: string }) {
    return (
        <YStack flex={1} marginBottom={8} borderRadius={16} borderWidth={2} borderStyle="dashed" borderColor="$primary" backgroundColor="$primaryFill" alignItems="center" justifyContent="center" paddingHorizontal={10}>
            <Body fontSize={13} lineHeight={18} fontWeight="700" tone="brand" numberOfLines={1} tabular>
                {text}
            </Body>
        </YStack>
    );
}

/** The day's finish and whether every window holds, over the foot of the list while dragging (s250). */
export function DayPill({ text, windows, ok }: { text: string; windows: string; ok: boolean }) {
    return (
        <XStack alignItems="center" gap={10} height={40} paddingHorizontal={14} borderRadius={20} backgroundColor="$background" borderWidth={1} borderColor={ok ? '$border' : '$warningBorder'} testID="optimise-day-pill">
            <Body flex={1} fontSize={13} lineHeight={18} fontWeight="700" tone="secondary" tabular numberOfLines={1}>
                {text}
            </Body>
            <Body fontSize={13} lineHeight={18} fontWeight="700" tone={ok ? 'success' : 'warning'} numberOfLines={1}>
                {windows}
            </Body>
        </XStack>
    );
}

/** The label over a list: capitals on the left, a figure on the right. */
export function ListLabel({ label, aside, asideTone = 'secondary' }: { label: string; aside?: string; asideTone?: 'secondary' | 'success' | 'warning' }) {
    return (
        <XStack alignItems="baseline" justifyContent="space-between" gap={10}>
            <Micro flexShrink={1} fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} tone="secondary" numberOfLines={1}>
                {label}
            </Micro>
            {aside ? (
                <Body fontSize={13} lineHeight={18} fontWeight="700" tone={asideTone} tabular numberOfLines={1}>
                    {aside}
                </Body>
            ) : null}
        </XStack>
    );
}

export { Glyph };
