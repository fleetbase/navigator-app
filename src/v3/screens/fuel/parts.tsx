/**
 * What the fuel screens share — design round 3, combined fuel (FuelLog s166,
 * FuelScan s167, FuelForm s168, FuelCombinedStates s169).
 *
 * Drawn the mockups' way and coloured from the theme's tokens, as the
 * inspection screens are: their #111927 card is `$surface`, #17212F
 * `$surfaceRaised`, #223046 `$border`, the green "From receipt" `$successText`,
 * the amber checks `$warningText`.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { SheetModal } from '../../ui/SheetModal';
import { currentLocale } from '../../i18n';
import { formatClock, formatNumber, shownDigits } from '../../format';
import { useInk } from '../inspection/parts';
import { photoUri } from '../camera/library';
import { minorDigits, type FuelReportRecord } from '../../data';
import type { FuelTypeKey } from './receipt';

type T = (key: string, options?: Record<string, unknown>) => string;

/* -- Icons: the mockups' own paths. ----------------------------------------------- */

type Shape = { d: string } | { circle: [number, number, number] } | { rect: [number, number, number, number, number] };

export type FuelIconName = 'back' | 'chevronDown' | 'plus' | 'phone' | 'sent' | 'check' | 'warn' | 'receipt' | 'calc' | 'pin' | 'pencil' | 'trash' | 'camera' | 'truck' | 'close' | 'torch' | 'library';

const ICONS: Record<FuelIconName, Shape[]> = {
    back: [{ d: 'M15 5l-7 7 7 7' }],
    chevronDown: [{ d: 'M6 9l6 6 6-6' }],
    plus: [{ d: 'M12 5v14M5 12h14' }],
    phone: [{ rect: [7, 3, 10, 18, 2] }, { d: 'M11 17h2' }],
    // The mockup's "sent" arrow: pointing right, out of the phone.
    sent: [{ d: 'M20 12l-6 6v-4H4v-4h10V6z' }],
    check: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
    warn: [{ d: 'M12 4l9 16H3zM12 10v5M12 17.5v.5' }],
    receipt: [{ d: 'M6 3h12v18l-3-2-3 2-3-2-3 2z' }, { d: 'M9 8h6M9 12h6' }],
    calc: [{ rect: [5, 3, 14, 18, 2] }, { d: 'M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01' }],
    pin: [{ d: 'M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21z' }, { circle: [12, 9.5, 2.5] }],
    pencil: [{ d: 'M4 20h4L19 9l-4-4L4 16z' }],
    trash: [{ d: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }],
    camera: [{ d: 'M4 8h3l2-3h6l2 3h3v11H4z' }, { circle: [12, 13, 3.5] }],
    truck: [{ d: 'M3 16V8a1 1 0 0 1 1-1h10v9M14 10h4l3 3v3h-7' }, { circle: [7.5, 17, 2] }, { circle: [17.5, 17, 2] }],
    close: [{ d: 'M6 6l12 12M18 6L6 18' }],
    torch: [{ d: 'M8 3h8l-2 6v11h-4V9z' }],
    library: [{ rect: [3, 5, 18, 14, 3] }, { circle: [8.5, 9.5, 1.5] }, { d: 'M4 17l5-4 4 3 3-2 4 3' }],
};

export function FuelIcon({ name, size = 20, color, strokeWidth = 2.4 }: { name: FuelIconName; size?: number; color: string; strokeWidth?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            {ICONS[name].map((shape, i) =>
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

/* -- Units and words. ---------------------------------------------------------------- */

export interface FuelUnits {
    volume: 'L' | 'gal';
    distance: 'km' | 'mi';
}

/** Units follow the driver's settings, not the vehicle: £/L/km here, $/gal/mi for a US driver. */
export const unitsFor = (units: 'metric' | 'imperial'): FuelUnits => (units === 'imperial' ? { volume: 'gal', distance: 'mi' } : { volume: 'L', distance: 'km' });

const toNumber = (value: unknown): number | undefined => {
    if (value == null || value === '') return undefined;
    const n = typeof value === 'string' ? Number(value) : (value as number);
    return Number.isFinite(n) ? n : undefined;
};

/** Money the API keeps in minor units, as major ("7840" → 78.4). */
export const majorOf = (minor: unknown, currency?: string | null): number | undefined => {
    const n = toNumber(minor);
    return n == null ? undefined : n / 10 ** minorDigits(currency);
};

/** "£78.40" from major units. */
export function money(major: number | undefined, currency?: string | null): string {
    if (major == null || !Number.isFinite(major)) return '—';
    const code = (currency || 'USD').toUpperCase();
    const digits = shownDigits(code);
    try {
        return new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(major);
    } catch {
        return `${major.toFixed(digits)} ${code}`;
    }
}

/** "£1.499": a price per litre carries a tenth of a penny. */
export function unitPrice(major: number | undefined, currency?: string | null): string {
    if (major == null || !Number.isFinite(major)) return '—';
    const code = (currency || 'USD').toUpperCase();
    const digits = shownDigits(code) === 0 ? 1 : 3;
    try {
        return new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(major);
    } catch {
        return `${major.toFixed(digits)} ${code}`;
    }
}

/** The currency's mark alone ("£", "$", "€"), for the inside of the Total paid box. */
export function currencyMark(currency?: string | null): string {
    const code = (currency || 'USD').toUpperCase();
    try {
        const part = new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency');
        return part?.value ?? code;
    } catch {
        return code;
    }
}

/** "52.30" — a volume always shows two decimals, as the pump prints it. */
export const volumeText = (volume: number | undefined) => (volume == null ? '—' : formatNumber(volume, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** "84 212": an odometer is grouped with spaces, as a dash shows it. */
export const odometerText = (value: unknown) => {
    const n = toNumber(value);
    return n == null ? '—' : formatNumber(Math.round(n), { maximumFractionDigits: 0 }).replace(/[,.  ']/g, ' ');
};

/** When the fill-up was: the receipt's time if it gave one, else when it was saved. */
export const filledAt = (report: Pick<FuelReportRecord, 'filled_at' | 'created_at'>) => report.filled_at || report.created_at || undefined;

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Today 07:02", "Yesterday 18:44", "Fri 27 Nov". `withTime` gives the time on older days too. */
export function whenText(iso: string | undefined, t: T, withTime = false): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (sameDay(d, now)) return t('fuel.today', { time: formatClock(iso) });
    if (sameDay(d, yesterday)) return t('fuel.yesterday', { time: formatClock(iso) });
    const day = d.toLocaleDateString(currentLocale(), { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
    return withTime ? `${day} ${formatClock(iso)}` : day;
}

export const FUEL_TYPES: FuelTypeKey[] = ['diesel', 'adblue', 'petrol', 'other'];

/** A stored fuel type as one of the four chips: the app's own keys, or the words a driver or an older app wrote. */
export function fuelTypeKey(value?: string | null): FuelTypeKey | undefined {
    if (!value) return undefined;
    const v = value.trim().toLowerCase();
    if (FUEL_TYPES.includes(v as FuelTypeKey)) return v as FuelTypeKey;
    if (/diesel|derv|gasoil/.test(v)) return 'diesel';
    if (/ad ?blue|def\b/.test(v)) return 'adblue';
    if (/petrol|unleaded|gasoline|benzin|super|e10|e5|regular|premium/.test(v)) return 'petrol';
    return 'other';
}

/** The fuel type in words: "Diesel", or what was written when it is not one of the four. */
export function fuelTypeLabel(value: string | null | undefined, t: T): string | undefined {
    if (!value) return undefined;
    const key = fuelTypeKey(value);
    if (key && FUEL_TYPES.includes(value.trim().toLowerCase() as FuelTypeKey)) return t(`fuel.types.${key}`);
    return value;
}

/** "Sprinter 316", from whatever the record has. */
export function vehicleLabel(vehicle?: FuelReportRecord['vehicle'] | { name?: string | null; make?: string | null; model?: string | null } | null): string | undefined {
    if (!vehicle) return undefined;
    const model = [vehicle.make, vehicle.model].filter(Boolean).join(' ');
    return vehicle.name || model || undefined;
}

/* -- Where a fill-up stands. --------------------------------------------------------- */

export type FuelStanding = 'saved' | 'failed' | 'sent' | 'checking' | 'verified' | 'rejected';

/** In a word and a mark, never colour alone (log rows, the fill-up). */
export function standingOf(report: FuelReportRecord): FuelStanding {
    if (report.local) return report.local.status === 'failed' ? 'failed' : 'saved';
    const status = String(report.status ?? '').toLowerCase();
    if (status === 'verified' || status === 'reimbursed' || status === 'approved') return 'verified';
    if (status === 'rejected' || status === 'canceled' || status === 'cancelled') return 'rejected';
    if (status === 'disputed' || status === 'flagged') return 'checking';
    return 'sent';
}

/** Dispatch has looked at it: Edit and Remove go (the lock is the app's; the server does not stop it). */
export const isLocked = (report: FuelReportRecord) => ['verified', 'rejected', 'checking'].includes(standingOf(report));

const STANDING: Record<FuelStanding, { icon: FuelIconName; color: string; stroke: number }> = {
    saved: { icon: 'phone', color: 'textSoft', stroke: 2.6 },
    failed: { icon: 'warn', color: 'warningText', stroke: 2.6 },
    sent: { icon: 'sent', color: 'textSecondary', stroke: 2.6 },
    checking: { icon: 'warn', color: 'warningText', stroke: 2.6 },
    verified: { icon: 'check', color: 'successText', stroke: 4 },
    rejected: { icon: 'close', color: 'dangerText', stroke: 3.4 },
};

/** "Saved on phone", "Sent", "Verified": 12/800 with its mark. `pill` draws it on the raised tile (the fill-up). */
export function Standing({ standing, t, pill, testID }: { standing: FuelStanding; t: T; pill?: boolean; testID?: string }) {
    const ink = useInk();
    const look = STANDING[standing];
    // "textSoft" is the mockup's #C3CEDD, lighter than secondary: the theme's primary text at rest.
    const color = look.color === 'textSoft' ? ink('textPrimary') : ink(look.color);
    const words = t(`fuel.standing.${standing}`);
    const body = (
        <>
            <FuelIcon name={look.icon} size={12} strokeWidth={look.stroke} color={color} />
            <Body fontSize={12} lineHeight={16} fontWeight="800" color={color as never} numberOfLines={1} opacity={look.color === 'textSoft' ? 0.85 : 1}>
                {words}
            </Body>
        </>
    );
    if (pill) {
        return (
            <XStack alignSelf="flex-start" alignItems="center" gap={6} height={28} paddingHorizontal={10} borderRadius={14} backgroundColor="$surfaceRaised" accessible accessibilityLabel={words} testID={testID}>
                {body}
            </XStack>
        );
    }
    return (
        <XStack alignItems="center" gap={5} accessible accessibilityLabel={words} testID={testID}>
            {body}
        </XStack>
    );
}

/* -- Pieces. --------------------------------------------------------------------------- */

/** The 44 round way back of the fuel screens' headers. */
export function RoundBack({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) {
    const ink = useInk();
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
            hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <FuelIcon name="back" size={20} color={ink('textPrimary')} />
        </YStack>
    );
}

/** A small bordered button on a card: Retake, Change. */
export function CardButton({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) {
    return (
        <XStack alignItems="center" height={40} paddingHorizontal={12} borderRadius={12} borderWidth={1} borderColor="$border" flexShrink={0} onPress={onPress} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            <Body fontSize={13} lineHeight={17} fontWeight="800" numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** "From receipt": a word and a mark, green. */
export function FromReceipt({ t, size = 12 }: { t: T; size?: number }) {
    const ink = useInk();
    return (
        <XStack alignItems="center" gap={5}>
            <FuelIcon name="receipt" size={12} strokeWidth={2.6} color={ink('successText')} />
            <Body fontSize={size} lineHeight={17} fontWeight="800" tone="success" numberOfLines={1}>
                {t('fuel.form.fromReceipt')}
            </Body>
        </XStack>
    );
}

/** The receipt: the photo itself, or the mockup's drawn slip when there is none to show yet. */
export function ReceiptThumb({ photo, url, width = 44, height = 54, onPress, label }: { photo?: string; url?: string | null; width?: number; height?: number; onPress?: () => void; label: string }) {
    const source = photo ? { uri: photoUri(photo) } : url ? { uri: url } : null;
    return (
        <YStack
            width={width}
            height={height}
            borderRadius={width > 50 ? 10 : 9}
            overflow="hidden"
            flexShrink={0}
            backgroundColor="#E6EBF2"
            padding={width > 50 ? 8 : 5}
            paddingTop={width > 50 ? 10 : 7}
            gap={width > 50 ? 5 : 4}
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.8 } : undefined}
            accessibilityRole={onPress ? 'imagebutton' : 'image'}
            accessibilityLabel={label}
        >
            {source ? (
                <Image source={source} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
            ) : (
                <>
                    <YStack height={4} width="70%" backgroundColor="#8896AB" />
                    <YStack height={3} backgroundColor="#A3B1C6" />
                    <YStack height={3} width="80%" backgroundColor="#A3B1C6" />
                    <YStack height={5} width="60%" marginTop="auto" backgroundColor="#3A4A63" />
                </>
            )}
        </YStack>
    );
}

/** The mockups' message: a round mark, a title and a line (couldn't read, saved on phone, which vehicle, a value looks wrong). */
export function FuelMessage({ tone, icon, title, body, testID }: { tone: 'warning' | 'calm'; icon: FuelIconName; title: string; body: string; testID?: string }) {
    const ink = useInk();
    return (
        <XStack
            alignItems="flex-start"
            gap={12}
            padding={14}
            borderRadius={16}
            backgroundColor={tone === 'warning' ? '$warningFill' : '$surface'}
            borderWidth={tone === 'warning' ? 1.5 : 1}
            borderColor={tone === 'warning' ? '$warningBorder' : '$border'}
            accessible
            accessibilityRole={tone === 'warning' ? 'alert' : undefined}
            accessibilityLabel={`${title}. ${body}`}
            testID={testID}
        >
            <YStack width={40} height={40} borderRadius={20} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={tone === 'warning' ? '$warningFill' : '$surfaceRaised'}>
                <FuelIcon name={icon} size={20} strokeWidth={icon === 'warn' ? 2.6 : 2.4} color={ink(tone === 'warning' ? 'warningText' : 'textPrimary')} />
            </YStack>
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={17} lineHeight={22} fontWeight="800" tone={tone === 'warning' ? 'warning' : 'primary'}>
                    {title}
                </Body>
                <Body fontSize={14} lineHeight={19} tone="secondary">
                    {body}
                </Body>
            </YStack>
        </XStack>
    );
}

/** A 52 button of the states: primary, secondary, or the red-tinted Remove. */
export function StateButton({ label, kind = 'primary', icon, onPress, loading, testID }: { label: string; kind?: 'primary' | 'secondary' | 'danger'; icon?: FuelIconName; onPress?: () => void; loading?: boolean; testID?: string }) {
    const ink = useInk();
    const color = kind === 'primary' ? ink('onPrimary') : kind === 'danger' ? ink('dangerText') : ink('textPrimary');
    return (
        <XStack
            flex={1}
            flexBasis={0}
            alignItems="center"
            justifyContent="center"
            gap={10}
            height={52}
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={kind === 'primary' ? '$primary' : kind === 'danger' ? '$dangerFill' : '$surfaceRaised'}
            borderWidth={kind === 'primary' ? 0 : 1}
            borderColor={kind === 'danger' ? '$dangerBorder' : '$border'}
            opacity={loading ? 0.6 : 1}
            onPress={loading ? undefined : onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ busy: !!loading }}
            testID={testID}
        >
            {loading ? (
                <Spinner size="small" color={color as never} />
            ) : (
                <>
                    {icon ? <FuelIcon name={icon} size={18} color={color} /> : null}
                    <Body fontSize={17} lineHeight={22} fontWeight="800" color={color as never} numberOfLines={1}>
                        {label}
                    </Body>
                </>
            )}
        </XStack>
    );
}

/** A sheet in the app's sheet style: the handle, a title, a line, then what it holds. */
export function FuelSheet({ visible, onClose, onClosed, title, body, children, t, testID }: { visible: boolean; onClose: () => void; onClosed?: () => void; title?: string; body?: string; children: ReactNode; t: T; testID?: string }) {
    const insets = useSafeAreaInsets();
    return (
        <SheetModal visible={visible} onClose={onClose} onClosed={onClosed} dismissLabel={t('common.dismiss')} testID={testID}>
            <YStack paddingTop={10} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={16} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$surface" borderTopWidth={1} borderColor="$border">
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" />
                {title || body ? (
                    <YStack gap={4}>
                        {title ? (
                            <Body fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header">
                                {title}
                            </Body>
                        ) : null}
                        {body ? (
                            <Body fontSize={14} lineHeight={20} tone="secondary">
                                {body}
                            </Body>
                        ) : null}
                    </YStack>
                ) : null}
                {children}
            </YStack>
        </SheetModal>
    );
}

export interface VehicleChoice {
    id: string;
    name: string;
    plate?: string | null;
}

/** One vehicle to choose: its name, the plate in mono, a ring that fills when chosen. */
export function ChoiceRow({ label, plate, selected, first, onPress, testID }: { label: string; plate?: string | null; selected: boolean; first?: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack alignItems="center" gap={12} minHeight={56} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderColor="$border" onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={[label, plate].filter(Boolean).join(' ')} testID={testID}>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                    {label}
                    {plate ? (
                        <Body fontFamily="$mono" fontSize={14} fontWeight="500" tone="secondary">
                            {`  ${plate}`}
                        </Body>
                    ) : null}
                </Body>
            </YStack>
            <YStack width={24} height={24} borderRadius={12} borderWidth={selected ? 7 : 1.5} borderColor={selected ? '$primary' : '$textMuted'} />
        </XStack>
    );
}

/** "Fill-up removed · Undo", for six seconds: the removal waits that long before it is sent. */
export function UndoToast({ text, undoLabel, onUndo, testID }: { text: string; undoLabel: string; onUndo: () => void; testID?: string }) {
    return (
        <XStack alignItems="center" justifyContent="space-between" gap={12} minHeight={52} paddingLeft={16} paddingRight={8} borderRadius={16} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border" accessibilityLiveRegion="polite" testID={testID}>
            <Body flexShrink={1} fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                {text}
            </Body>
            <XStack alignItems="center" height={40} paddingHorizontal={14} borderRadius={12} onPress={onUndo} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" accessibilityLabel={undoLabel} testID={testID ? `${testID}-undo` : undefined}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" tone="brand">
                    {undoLabel}
                </Body>
            </XStack>
        </XStack>
    );
}

/** Ticks once a second while `on`, so "Today 07:02" and the undo window stay true. */
export function useTick(on: boolean, ms = 1000): number {
    const [n, setN] = useState(0);
    useEffect(() => {
        if (!on) return undefined;
        const timer = setInterval(() => setN((x) => x + 1), ms);
        return () => clearInterval(timer);
    }, [on, ms]);
    return n;
}
