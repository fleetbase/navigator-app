/**
 * The pieces of "Add a waypoint, one modal" (AZ, s242–s248), drawn as the boards draw them
 * and from the app's own parts: the sheet's handle and header (round Back and Close), the
 * step bar, the 12/800 capitals over a group, the kind tiles, an order row, the place tabs
 * and results, the chosen place's card with Change, pickup or drop-off, an item row, a gap
 * between two waypoints with its price, a message box, and the toast Route shows after.
 */
import { type ReactNode } from 'react';
import { XStack, YStack, useTheme } from 'tamagui';
import Svg, { Circle, Path } from 'react-native-svg';
import { Body } from '../../ui/Text';
import { Glyph, type GlyphName } from './parts';
import { KindIcon } from './StopKinds';
import type { StopKind } from '../../data/useRouteStops';
import { useShade } from '../../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

/** 12/16 800 capitals, letter-spaced: the boards' `.lab`. */
export function Lab({ children, tone = 'secondary' }: { children: string; tone?: 'secondary' | 'info' | 'warning' }) {
    return (
        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color={tone === 'info' ? '$infoText' : tone === 'warning' ? '$warningText' : '$textSecondary'} textTransform="uppercase" numberOfLines={1}>
            {children}
        </Body>
    );
}

/** A 40-round button in the sheet's header (Back, Close); a spacer when there is none. */
export function RoundButton({ icon, label, onPress, testID }: { icon?: GlyphName; label?: string; onPress?: () => void; testID?: string }) {
    if (!icon) return <YStack width={40} height={40} />;
    return (
        <XStack width={40} height={40} borderRadius={20} borderWidth={1} borderColor="$border" backgroundColor="$surface" alignItems="center" justifyContent="center" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} testID={testID}>
            <Glyph name={icon} size={16} strokeWidth={2.8} />
        </XStack>
    );
}

/** The handle, then Back · eyebrow, title, a line under it · Close. */
export function SheetHead({ eyebrow, title, sub, onBack, onClose, t }: { eyebrow: string; title: string; sub?: ReactNode; onBack?: () => void; onClose: () => void; t: T }) {
    return (
        <YStack gap={12}>
            <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" marginTop={8} />
            <XStack alignItems="center" gap={10}>
                <RoundButton icon={onBack ? 'chevronLeft' : undefined} label={t('addWaypoint.back')} onPress={onBack} testID="add-waypoint-back" />
                <YStack flex={1} minWidth={0}>
                    <Lab tone="info">{eyebrow}</Lab>
                    <Body fontSize={20} lineHeight={26} fontWeight="800" numberOfLines={1} accessibilityRole="header">
                        {title}
                    </Body>
                    {sub}
                </YStack>
                <RoundButton icon="close" label={t('addWaypoint.close')} onPress={onClose} testID="add-waypoint-close" />
            </XStack>
        </YStack>
    );
}

/** The order named under the title: its colour, the tracking number in full, mono, and the customer. */
export function OrderLine({ color, code, customer }: { color: string; code: string; customer?: string | null }) {
    return (
        <XStack alignItems="center" gap={6} minWidth={0}>
            <YStack width={10} height={10} borderRadius={3} backgroundColor={color as never} />
            <Body fontFamily="$mono" fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={1} flexShrink={0}>
                {code}
            </Body>
            {customer ? (
                <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={1} flexShrink={1}>
                    {`· ${customer}`}
                </Body>
            ) : null}
        </XStack>
    );
}

/** What · Details · Where: done parts blue, this one bright, the rest grey. */
export function StepBar({ steps, at }: { steps: string[]; at: number }) {
    return (
        <XStack gap={6} accessibilityRole="progressbar" accessibilityLabel={steps[at]}>
            {steps.map((label, i) => {
                const done = i < at;
                const on = i === at;
                return (
                    <YStack key={label} flex={1} flexBasis={0} gap={5}>
                        <YStack height={4} borderRadius={2} backgroundColor={on ? '$primary' : done ? '$primaryDeep' : '$border'} />
                        <Body fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} color={on ? '$textPrimary' : done ? '$infoText' : '$textMuted'} textTransform="uppercase" numberOfLines={1}>
                            {label}
                        </Body>
                    </YStack>
                );
            })}
        </XStack>
    );
}

const KIND_TINT: Record<StopKind, { bg: string; fg: string }> = {
    fuel: { bg: '$warningFill', fg: '$warningText' },
    break: { bg: '$successFill', fg: '$successText' },
    depot: { bg: 'rgba(253,186,116,0.14)', fg: '#FDBA74' },
    custom: { bg: '$surfaceRaised', fg: '$textSecondary' },
};

/** One of the four kinds, 76 high: the kind's icon in its tinted circle, the name under it. */
export function KindTile({ kind, label, onPress }: { kind: StopKind; label: string; onPress: () => void }) {
    const theme = useTheme();
    const tint = KIND_TINT[kind];
    const fg = tint.fg.startsWith('$') ? ((theme as unknown as Record<string, { val?: string }>)[tint.fg.slice(1)]?.val ?? '#C3CEDD') : tint.fg;
    return (
        <YStack flex={1} flexBasis={0} height={76} borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" alignItems="center" justifyContent="center" gap={6} onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={`add-waypoint-kind-${kind}`}>
            <YStack width={32} height={32} borderRadius={16} backgroundColor={tint.bg as never} alignItems="center" justifyContent="center">
                <KindIcon name={kind} size={16} strokeWidth={2.6} color={fg} />
            </YStack>
            <Body fontSize={13} lineHeight={17} fontWeight="700" numberOfLines={1}>
                {label}
            </Body>
        </YStack>
    );
}

/** An order to add to: colour, tracking number in mono, a line, a chevron; greyed with the lock when dispatch locked it. */
export function OrderPickRow({ color, code, line, first, chosen, locked, lockedLabel, onPress, testID }: { color: string; code: string; line: string; first?: boolean; chosen?: boolean; locked?: boolean; lockedLabel?: string; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={12} minHeight={56} paddingHorizontal={12} borderTopWidth={first ? 0 : 1} borderColor="$border" backgroundColor={chosen ? '$primaryFill' : '$transparent'} onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" accessibilityState={{ disabled: locked }} accessibilityLabel={[code, line, locked ? lockedLabel : null].filter(Boolean).join(', ')} testID={testID}>
            <YStack width={12} height={12} borderRadius={3} backgroundColor={color as never} opacity={locked ? 0.5 : 1} />
            <YStack flex={1} minWidth={0} opacity={locked ? 0.6 : 1}>
                <Body fontFamily="$mono" fontSize={14} lineHeight={19} fontWeight="600" numberOfLines={1}>
                    {code}
                </Body>
                <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                    {line}
                </Body>
            </YStack>
            {locked ? (
                <XStack alignItems="center" gap={5}>
                    <Glyph name="lock" size={13} color={theme.warningText?.val as string} strokeWidth={2.6} />
                    <Body fontSize={12} lineHeight={16} fontWeight="800" tone="warning">
                        {lockedLabel ?? ''}
                    </Body>
                </XStack>
            ) : (
                <Glyph name="chevron" size={14} color={theme.textSecondary?.val as string} strokeWidth={2.6} />
            )}
        </XStack>
    );
}

export type PlaceTab = 'search' | 'here' | 'pin' | 'contact';

function TabIcon({ tab, color }: { tab: PlaceTab; color: string }) {
    const common = { fill: 'none', stroke: color, strokeWidth: 2.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
    return (
        <Svg width={15} height={15} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            {tab === 'search' ? (
                <>
                    <Circle cx={11} cy={11} r={6.5} {...common} />
                    <Path d="M16 16l4 4" {...common} />
                </>
            ) : tab === 'here' ? (
                <>
                    <Circle cx={12} cy={12} r={4} {...common} />
                    <Path d="M12 2v3M12 19v3M2 12h3M19 12h3" {...common} />
                </>
            ) : tab === 'pin' ? (
                <>
                    <Path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" {...common} />
                    <Circle cx={12} cy={10} r={2} {...common} />
                </>
            ) : (
                <>
                    <Circle cx={12} cy={8} r={3.5} {...common} />
                    <Path d="M5 20c1-3.5 3.7-5 7-5s6 1.5 7 5" {...common} />
                </>
            )}
        </Svg>
    );
}

/** A segmented control in the boards' `.sg`: the chosen part white with dark text. */
export function Segments<V extends string>({ options, value, onChange, label, role = 'tab', testID }: { options: { value: V; label: string; icon?: ReactNode | ((on: boolean) => ReactNode) }[]; value: V; onChange: (v: V) => void; label: string; role?: 'tab' | 'radio'; testID?: string }) {
    return (
        <XStack gap={2} padding={3} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessibilityRole={role === 'tab' ? 'tablist' : 'radiogroup'} accessibilityLabel={label} testID={testID}>
            {options.map((o) => {
                const on = o.value === value;
                return (
                    <XStack key={o.value} flex={1} flexBasis={0} minWidth={0} height={40} borderRadius={11} alignItems="center" justifyContent="center" gap={6} backgroundColor={on ? '$textPrimary' : '$transparent'} onPress={() => onChange(o.value)} pressStyle={{ opacity: 0.8 }} accessibilityRole={role} accessibilityState={{ selected: on }} testID={testID ? `${testID}-${o.value}` : undefined}>
                        {typeof o.icon === 'function' ? o.icon(on) : o.icon}
                        <Body fontSize={14} lineHeight={18} fontWeight={on ? '800' : '700'} color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                            {o.label}
                        </Body>
                    </XStack>
                );
            })}
        </XStack>
    );
}

export function PlaceTabs({ tabs, value, onChange, t }: { tabs: PlaceTab[]; value: PlaceTab; onChange: (tab: PlaceTab) => void; t: T }) {
    const theme = useTheme();
    return (
        <Segments
            label={t('addWaypoint.findBy')}
            value={value}
            onChange={onChange}
            testID="add-waypoint-tabs"
            options={tabs.map((tab) => ({ value: tab, label: t(`addWaypoint.tab.${tab}`), icon: (on: boolean) => <TabIcon tab={tab} color={(on ? theme.background?.val : theme.textSecondary?.val) as string} /> }))}
        />
    );
}

/** A place found: a pin (a tick when chosen), name, line, distance. */
export function ResultRow({ title, line, distance, chosen, first, onPress, testID }: { title: string; line?: string; distance?: string; chosen?: boolean; first?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={12} minHeight={58} paddingHorizontal={12} paddingVertical={8} borderTopWidth={first ? 0 : 1} borderColor="$border" backgroundColor={chosen ? '$primaryFill' : '$transparent'} onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ selected: chosen }} accessibilityLabel={[title, line, distance].filter(Boolean).join(', ')} testID={testID}>
            {chosen ? <Glyph name="check" size={16} color={theme.infoText?.val as string} strokeWidth={2.8} /> : <TabIcon tab="pin" color={theme.textSecondary?.val as string} />}
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
            {distance ? (
                <Body fontSize={12} lineHeight={16} fontWeight="700" tone="secondary" tabular>
                    {distance}
                </Body>
            ) : null}
        </XStack>
    );
}

/** The place once chosen: one card with Change. */
export function ChosenPlace({ mark, title, line, changeLabel, onChange }: { mark: ReactNode; title: string; line?: string; changeLabel: string; onChange: () => void }) {
    return (
        <XStack alignItems="center" gap={12} padding={12} borderRadius={16} backgroundColor="$primaryFill" borderWidth={1.5} borderColor="$primaryBorder" testID="add-waypoint-chosen">
            {mark}
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={12} lineHeight={16} color="$textSecondary" numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
            <XStack height={36} paddingHorizontal={12} borderRadius={18} borderWidth={1} borderColor="$primaryBorder" alignItems="center" onPress={onChange} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="add-waypoint-change">
                <Body fontSize={13} lineHeight={17} fontWeight="800" color="$infoText">
                    {changeLabel}
                </Body>
            </XStack>
        </XStack>
    );
}

/** P or D in its colour; dashed while it is not on the route yet. */
export function RoleMark({ role, size = 20, dashed }: { role: 'pickup' | 'dropoff'; size?: number; dashed?: boolean }) {
    return (
        <YStack width={size} height={size} borderRadius={size / 2} borderWidth={2} borderColor="#FFFFFF" borderStyle={dashed ? 'dashed' : 'solid'} backgroundColor={role === 'pickup' ? '#22C55E' : '#EF4444'} alignItems="center" justifyContent="center">
            <Body fontSize={size <= 20 ? 10 : 12} lineHeight={size <= 20 ? 12 : 15} fontWeight="800" color="#FFFFFF">
                {role === 'pickup' ? 'P' : 'D'}
            </Body>
        </YStack>
    );
}

/** One of the order's items: a checkbox, its name, its id in mono. */
export function ItemRow({ name, code, checked, first, onPress, testID }: { name: string; code?: string; checked: boolean; first?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={12} minHeight={52} paddingHorizontal={12} borderTopWidth={first ? 0 : 1} borderColor="$border" onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={name} testID={testID}>
            <YStack width={22} height={22} borderRadius={5} borderWidth={checked ? 0 : 1.5} borderColor="$textMuted" backgroundColor={checked ? '$primary' : '$transparent'} alignItems="center" justifyContent="center">
                {checked ? <Glyph name="check" size={14} color={theme.onPrimary?.val as string} strokeWidth={3} /> : null}
            </YStack>
            <Body flex={1} minWidth={0} fontSize={14} lineHeight={19} fontWeight="700" numberOfLines={1}>
                {name}
            </Body>
            {code ? (
                <Body fontFamily="$mono" fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                    {code}
                </Body>
            ) : null}
        </XStack>
    );
}

/** A 44-round icon button: photograph or scan a new item. */
export function RoundIcon({ children, label, onPress, testID }: { children: ReactNode; label: string; onPress: () => void; testID?: string }) {
    return (
        <XStack width={44} height={44} borderRadius={22} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$textMuted" alignItems="center" justifyContent="center" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            {children}
        </XStack>
    );
}

export function CameraGlyph({ color }: { color: string }) {
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" />
            <Circle cx={12} cy={13} r={3.5} fill="none" stroke={color} strokeWidth={2.4} />
        </Svg>
    );
}

export function ScanGlyph({ color }: { color: string }) {
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            <Path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M8 12h8" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

/** A waypoint between the gaps: its marker, its name, its time. */
export function WaypointLine({ mark, name, time }: { mark: ReactNode; name: string; time?: string }) {
    return (
        <XStack alignItems="center" gap={10} height={48} paddingHorizontal={12} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border">
            {mark}
            <Body flex={1} fontSize={14} lineHeight={19} fontWeight="700" numberOfLines={1}>
                {name}
            </Body>
            {time ? (
                <Body fontSize={13} lineHeight={17} tone="secondary" tabular>
                    {time}
                </Body>
            ) : null}
        </XStack>
    );
}

/**
 * A gap between two waypoints: dashed, its price for the day on the right. Picked: solid
 * blue with a tick; the best fit when not picked: blue with a BEST FIT tag; not allowed:
 * greyed with the lock and why.
 */
export function GapRow({ label, price, state, reason, bestTag, onPress, testID }: { label: string; price?: string; state: 'open' | 'best' | 'picked' | 'no'; reason?: string; bestTag?: string; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    const picked = state === 'picked';
    const best = state === 'best';
    const no = state === 'no';
    return (
        <XStack
            alignItems="center"
            gap={8}
            minHeight={picked || best ? 48 : 36}
            paddingHorizontal={12}
            paddingVertical={no ? 6 : 0}
            marginVertical={4}
            borderRadius={12}
            borderWidth={1.5}
            borderStyle={picked ? 'solid' : 'dashed'}
            borderColor={picked || best ? '$primary' : '$textMuted'}
            backgroundColor={picked ? 'rgba(61,123,250,0.18)' : best ? 'rgba(61,123,250,0.1)' : '$transparent'}
            opacity={no ? 0.5 : 1}
            onPress={onPress}
            pressStyle={{ opacity: no ? 0.5 : 0.75 }}
            accessibilityRole="button"
            accessibilityState={{ selected: picked, disabled: no }}
            accessibilityLabel={[label, price, reason].filter(Boolean).join(', ')}
            testID={testID}
        >
            {picked ? <Glyph name="check" size={15} color={theme.textPrimary?.val as string} strokeWidth={3} /> : no ? <Glyph name="lock" size={14} color={theme.textSecondary?.val as string} strokeWidth={2.6} /> : null}
            {best && bestTag ? (
                <XStack borderWidth={1} borderColor="$primaryBorder" borderRadius={8} paddingHorizontal={6}>
                    <Body fontSize={10} lineHeight={14} fontWeight="800" letterSpacing={0.5} color="$infoText">
                        {bestTag}
                    </Body>
                </XStack>
            ) : null}
            <YStack flex={1} minWidth={0}>
                <Body fontSize={13} lineHeight={17} fontWeight="700" color={picked ? '$textPrimary' : best ? '$infoText' : '$textSecondary'} numberOfLines={1}>
                    {label}
                </Body>
                {no && reason ? (
                    <Body fontSize={12} lineHeight={16} fontWeight="600" color="$textSecondary">
                        {reason}
                    </Body>
                ) : null}
            </YStack>
            {price && !no ? (
                <Body fontSize={13} lineHeight={17} fontWeight="700" color={picked ? '$infoText' : best ? '$infoText' : '$textSecondary'} tabular>
                    {price}
                </Body>
            ) : null}
        </XStack>
    );
}

/** A message in the modal: an icon in its circle, a 17/800 heading, a line. */
export function Msg({ tone, icon, heading, line, testID }: { tone: 'warning' | 'danger' | 'info' | 'neutral'; icon: ReactNode; heading: string; line?: string; testID?: string }) {
    const bg = tone === 'warning' ? '$warningFill' : tone === 'danger' ? '$dangerFill' : tone === 'info' ? '$primaryFill' : '$surface';
    const border = tone === 'warning' ? '$warningBorder' : tone === 'danger' ? '$dangerBorder' : tone === 'info' ? '$primaryBorder' : '$textMuted';
    const head = tone === 'warning' ? '$warningText' : tone === 'danger' ? '$dangerText' : '$textPrimary';
    return (
        <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor={bg as never} borderWidth={tone === 'neutral' ? 1 : 1.5} borderColor={border as never} accessibilityLiveRegion="polite" testID={testID}>
            <YStack width={40} height={40} borderRadius={20} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                {icon}
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" color={head as never}>
                    {heading}
                </Body>
                {line ? (
                    <Body fontSize={14} lineHeight={19} color="$textSecondary">
                        {line}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

/** The secondary under the primary: a tick, "Add at best fit", where and what it costs. */
export function BestFitButton({ label, detail, icon = 'check', disabled, onPress, testID }: { label: string; detail?: string; icon?: GlyphName; disabled?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={10} height={48} paddingHorizontal={14} borderRadius={14} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" opacity={disabled ? 0.5 : 1} onPress={disabled ? undefined : onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityState={{ disabled }} accessibilityLabel={[label, detail].filter(Boolean).join(', ')} testID={testID}>
            <Glyph name={icon} size={16} color={theme.textPrimary?.val as string} strokeWidth={2.8} />
            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                {label}
            </Body>
            {detail ? (
                <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary" tabular numberOfLines={1}>
                    {detail}
                </Body>
            ) : null}
        </XStack>
    );
}

/** What Route says after the modal closed (s247): what happened, a line, Undo or Withdraw. */
export function WaypointToast({ icon, title, line, action, onAction, bottom, testID = 'add-waypoint-toast' }: { icon: GlyphName; title: string; line?: string; action?: string; onAction?: () => void; bottom: number; testID?: string }) {
    const shade = useShade();
    const theme = useTheme();
    return (
        <XStack position="absolute" left={16} right={16} bottom={bottom} alignItems="center" gap={12} paddingVertical={10} paddingLeft={14} paddingRight={10} borderRadius={16} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$textMuted" shadowColor="$shadowColor" shadowOpacity={shade(0.55)} shadowRadius={14} shadowOffset={{ width: 0, height: 12 }} elevationAndroid={8} accessibilityLiveRegion="polite" testID={testID}>
            <Glyph name={icon} size={18} color={(icon === 'clock' ? theme.warningText?.val : theme.successText?.val) as string} strokeWidth={2.8} />
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={12} lineHeight={16} tone="secondary" tabular numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
            {action && onAction ? (
                <XStack height={40} paddingHorizontal={16} borderRadius={20} borderWidth={1} borderColor="$primaryBorder" backgroundColor="$primaryFill" alignItems="center" onPress={onAction} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID={`${testID}-action`}>
                    <Body fontSize={15} lineHeight={20} fontWeight="800" color="$infoText">
                        {action}
                    </Body>
                </XStack>
            ) : null}
        </XStack>
    );
}

/** The boards' small line icons that Glyph does not draw: plus, an arrow, signal. */
export function LineGlyph({ name, size = 16, color }: { name: 'plus' | 'arrow' | 'signal'; size?: number; color: string }) {
    const d = name === 'plus' ? 'M12 5v14M5 12h14' : name === 'arrow' ? 'M5 12h14M13 6l6 6-6 6' : 'M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19h.01';
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            <Path d={d} fill="none" stroke={color} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
    );
}

/** The primary's label with a trailing arrow: "Next · where it goes →". */
export function LabelWithArrow({ label, color }: { label: string; color: string }) {
    return (
        <XStack alignItems="center" gap={10}>
            <Body fontSize={17} lineHeight={22} fontWeight="800" color={color as never} numberOfLines={1}>
                {label}
            </Body>
            <LineGlyph name="arrow" size={18} color={color} />
        </XStack>
    );
}
