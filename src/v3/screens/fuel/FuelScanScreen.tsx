/**
 * Log a fill-up, step one: the receipt camera — design round 3, combined fuel
 * 2 (FuelScan, s167), with its states A (didn't read) and D (no vehicle) from
 * FuelCombinedStates (s169).
 *
 * The full-screen camera of the photo camera (photo idea A), framed for a
 * receipt. While the receipt is held still the camera reads it, a quick
 * picture every second or so, and what has been read so far is listed under
 * the frame: total, litres and fuel type, station and time. The odometer is
 * never on a receipt; it comes from the vehicle. The shutter keeps the photo,
 * reads it once more, properly, and opens the form filled in (3). Nothing is
 * guessed: what was not read is left for the form to mark.
 *
 * Reading happens on the phone (Apple's Vision, Google's ML Kit; see
 * ./recognize), so it works with no signal. A phone that cannot read text, a
 * camera that cannot be used, or a receipt that will not read never traps the
 * driver: "Type it in" is always there, and a photo taken is kept either way.
 *
 * With no vehicle assigned, which vehicle it is for is asked first (D): the
 * odometer comes from it, and a fill-up belongs to one.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { BackHandler, StatusBar, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { onCamera } from '../../ui/Scanner';
import { haptic } from '../../ui/haptics';
import { useTranslation } from '../../i18n/useTranslation';
import { currentLocale } from '../../i18n';
import { useSettings } from '../../settings';
import { GlassButton, GlassLine, MessageCard } from '../proof/parts';
import { Shutter, Spin, CamIcon } from '../camera/PhotoCamera';
import { pickFromLibrary } from '../camera/library';
import type { CameraState, CameraViewHandle, CameraViewProps } from '../camera/CameraView';
import { canReadText, dropFile, readTextBase64, readTextFile } from './recognize';
import { mergeReadings, parseReceipt, readCount, type ReceiptReading } from './receipt';
import { FuelIcon, FuelMessage, RoundBack, StateButton, fuelTypeLabel, money, unitsFor, volumeText } from './parts';
import { VehicleSheet } from './VehicleSheet';
import type { FuelScan } from './session';
import { formatClock } from '../../format';

/* VisionCamera initialises its native module at import; loaded only when the camera opens (see camera/CameraView). */
const lazyCameraView = () => require('../camera/CameraView').CameraView as ComponentType<CameraViewProps & { ref?: Ref<CameraViewHandle> }>;

/** How often the live reading takes a quick picture while the receipt is held still. */
const READ_EVERY_MS = 900;
/** "The photo could not be taken" stays this long. */
const SHOT_FAILED_MS = 4000;

const ink = {
    read: '#7BE0A8',
    check: '#F5B341',
    key: '#A3B1C6',
    empty: '#5F7191',
} as const;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Phase = 'live' | 'reading' | 'unread';

export interface ScanVehicle {
    id: string;
    name?: string;
    plate?: string | null;
}

export function FuelScanScreen({
    vehicle,
    currency,
    retake,
    onClose,
    onDone,
}: {
    /** The vehicle the fill-up is for: the assigned one, or the one the log was showing. None asks first (D). */
    vehicle?: ScanVehicle;
    currency?: string;
    /** Opened from the form to take the receipt again: no "Type it in", and nothing to ask first. */
    retake?: boolean;
    /** Close keeps nothing. */
    onClose: () => void;
    /** The photo and what was read (the shutter), or nothing (Type it in). */
    onDone: (scan: FuelScan) => void;
}) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const { units } = useSettings();
    const gallons = unitsFor(units).volume === 'gal';
    const CameraView = useMemo(() => lazyCameraView(), []);
    const view = useRef<CameraViewHandle>(null);

    const [chosen, setChosen] = useState<ScanVehicle | undefined>(vehicle);
    const [askVehicle, setAskVehicle] = useState(!vehicle && !retake);
    const [choosing, setChoosing] = useState(false);

    const [camera, setCamera] = useState<CameraState>('starting');
    const [round, setRound] = useState(0);
    const [capabilities, setCapabilities] = useState({ torch: false, zoom2: false });
    const [torch, setTorch] = useState(false);
    const [phase, setPhase] = useState<Phase>('live');
    const [live, setLive] = useState<ReceiptReading>({});
    const [held, setHeld] = useState<string | undefined>();
    const [shotFailed, setShotFailed] = useState(false);
    const busy = useRef(false);

    const finish = useCallback((scan: FuelScan) => onDone({ ...scan, vehicle: chosen }), [onDone, chosen]);

    // Android's back is the close button: nothing is kept.
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            onClose();
            return true;
        });
        return () => sub.remove();
    }, [onClose]);

    /* -- The live reading: a quick picture, read, while the receipt is held still. -- */
    const reading = phase === 'live' && camera === 'ready' && canReadText && !askVehicle;
    useEffect(() => {
        if (!reading) return undefined;
        let alive = true;
        (async () => {
            while (alive) {
                await wait(READ_EVERY_MS);
                if (!alive || busy.current) continue;
                const path = await view.current?.snapshot();
                if (!path) continue;
                const lines = await readTextFile(path);
                dropFile(path);
                if (!alive || busy.current) break;
                if (lines?.length) {
                    const next = parseReceipt(lines, { gallons, locale: currentLocale() });
                    setLive((was) => mergeReadings(was, next));
                }
            }
        })();
        return () => {
            alive = false;
        };
    }, [reading, gallons]);

    /** The photo is in: read it properly, then the form (or, read nothing, state A). */
    const settle = useCallback(
        async (photo: string) => {
            setPhase('reading');
            const lines = canReadText ? await readTextBase64(photo) : null;
            const shot = lines?.length ? parseReceipt(lines, { gallons, locale: currentLocale() }) : {};
            const all = mergeReadings(live, shot);
            busy.current = false;
            if (readCount(all) === 0) {
                haptic('rejected');
                setHeld(photo);
                setPhase('unread');
                return;
            }
            haptic('success');
            finish({ photo, reading: all });
        },
        [gallons, live, finish]
    );

    const shoot = useCallback(async () => {
        if (busy.current || camera !== 'ready') return;
        busy.current = true;
        setShotFailed(false);
        const photo = await view.current?.capture();
        if (!photo) {
            busy.current = false;
            setShotFailed(true);
            haptic('rejected');
            setTimeout(() => setShotFailed(false), SHOT_FAILED_MS);
            return;
        }
        await settle(photo);
    }, [camera, settle]);

    const fromLibrary = useCallback(async () => {
        if (busy.current) return;
        const outcome = await pickFromLibrary(1);
        if (outcome.kind !== 'picked' || !outcome.photos[0]) return;
        busy.current = true;
        await settle(outcome.photos[0]);
    }, [settle]);

    const tryAgain = useCallback(() => {
        setHeld(undefined);
        setLive({});
        setPhase('live');
    }, []);

    const restartCamera = useCallback(() => {
        setCamera('starting');
        setTorch(false);
        setRound((n) => n + 1);
    }, []);

    /* -- Layout, from the mockup's 390 by 844. --------------------------------------- */
    const top = Math.max(insets.top, 16) + 1;
    const bottom = Math.max(insets.bottom - 6, 16) + 12;
    const problem = camera === 'denied' || camera === 'unavailable' || camera === 'stalled';
    const plate = chosen?.plate ?? undefined;
    const allRead = live.total != null && readCount(live) >= 2;

    // D: which vehicle, before the camera opens.
    if (askVehicle) {
        return (
            <YStack flex={1} backgroundColor="$background" paddingTop={top} paddingBottom={bottom} paddingHorizontal={16} gap={16} testID="fuel-scan-vehicle">
                <XStack alignItems="center" gap={12}>
                    <RoundBack label={t('fuel.scan.close')} onPress={onClose} testID="fuel-scan-close" />
                    <Body flex={1} fontSize={20} lineHeight={25} fontWeight="800" accessibilityRole="header">
                        {t('fuel.form.title')}
                    </Body>
                </XStack>
                <YStack flex={1} justifyContent="center" gap={10}>
                    <FuelMessage tone="calm" icon="truck" title={t('fuel.states.noVehicleTitle')} body={t('fuel.states.noVehicleBody')} testID="fuel-no-vehicle" />
                    <XStack gap={8}>
                        <StateButton label={t('fuel.states.chooseVehicle')} onPress={() => setChoosing(true)} testID="fuel-choose-vehicle" />
                    </XStack>
                    <XStack alignSelf="center" height={44} alignItems="center" paddingHorizontal={12} onPress={() => setAskVehicle(false)} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" testID="fuel-scan-first">
                        <Body fontSize={15} lineHeight={20} fontWeight="700" tone="brand">
                            {t('fuel.states.scanFirst')}
                        </Body>
                    </XStack>
                </YStack>
                <VehicleSheet
                    visible={choosing}
                    selectedId={chosen?.id}
                    onClose={() => setChoosing(false)}
                    onChoose={(picked) => {
                        setChosen(picked);
                        setChoosing(false);
                        setAskVehicle(false);
                    }}
                />
            </YStack>
        );
    }

    const cornerColor = allRead ? ink.read : onCamera.text;

    return (
        <View style={{ flex: 1, backgroundColor: onCamera.ground, overflow: 'hidden' }} testID="fuel-scan">
            <StatusBar barStyle="light-content" />

            <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
                <CameraView key={round} ref={view} torch={torch} zoom={1} snapshots={canReadText} onState={(state) => setCamera(state)} onCapabilities={setCapabilities} />
            </View>

            {/* The top fades to dark for the controls; the foot fades to dark for what has been read. */}
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
                <Svg width={width} height={top + 106}>
                    <Defs>
                        <LinearGradient id="fuelTopFade" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={onCamera.ground} stopOpacity={1} />
                            <Stop offset="1" stopColor={onCamera.ground} stopOpacity={0} />
                        </LinearGradient>
                    </Defs>
                    <Rect width={width} height={top + 106} fill="url(#fuelTopFade)" />
                </Svg>
            </View>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
                <Svg width={width} height={420}>
                    <Defs>
                        <LinearGradient id="fuelFootFade" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={onCamera.ground} stopOpacity={0} />
                            <Stop offset="0.3" stopColor={onCamera.ground} stopOpacity={1} />
                            <Stop offset="1" stopColor={onCamera.ground} stopOpacity={1} />
                        </LinearGradient>
                    </Defs>
                    <Rect width={width} height={420} fill="url(#fuelFootFade)" />
                </Svg>
            </View>

            <YStack flex={1} paddingTop={top} paddingBottom={bottom} paddingHorizontal={16} pointerEvents="box-none">
                {/* Close (keeps nothing), what this is for, the torch. */}
                <XStack height={48} alignItems="center" justifyContent="space-between" gap={10} pointerEvents="box-none">
                    <GlassButton icon="close" label={t('fuel.scan.close')} onPress={onClose} testID="fuel-scan-close" />
                    <XStack alignItems="center" gap={8} height={48} paddingHorizontal={16} borderRadius={24} flexShrink={1} backgroundColor={onCamera.glass} borderWidth={1} borderColor={onCamera.glassBorder}>
                        <Body fontSize={15} lineHeight={20} fontWeight="800" color={onCamera.text} numberOfLines={1}>
                            {plate || chosen?.name ? `${t('fuel.scan.receipt')} · ` : t('fuel.scan.receipt')}
                            {plate ? (
                                <Body fontFamily="$mono" fontSize={15} fontWeight="600" color={onCamera.text}>
                                    {plate}
                                </Body>
                            ) : chosen?.name ? (
                                chosen.name
                            ) : null}
                        </Body>
                    </XStack>
                    {capabilities.torch && !problem ? (
                        <GlassButton icon="torch" label={t(torch ? 'proof.scan.torchOff' : 'proof.scan.torchOn')} on={torch} onPress={() => setTorch((lit) => !lit)} testID="fuel-scan-torch" />
                    ) : (
                        <YStack width={48} height={48} />
                    )}
                </XStack>

                {/* The receipt's frame: four corners, green once it has been read. */}
                <YStack flex={1} marginTop={-8} marginBottom={12} alignItems="center" justifyContent="center" pointerEvents="none">
                    {phase !== 'unread' && !problem ? <ReceiptFrame color={cornerColor} /> : null}
                    {camera === 'starting' ? (
                        <YStack position="absolute" alignItems="center" gap={8} accessible accessibilityLiveRegion="polite">
                            <Spin />
                            <Body fontSize={15} lineHeight={20} fontWeight="700" color={onCamera.textSoft}>
                                {t('photoCamera.starting')}
                            </Body>
                        </YStack>
                    ) : null}
                    {shotFailed ? (
                        <YStack position="absolute" bottom={8}>
                            <GlassLine>{t('photoCamera.shotFailed')}</GlassLine>
                        </YStack>
                    ) : null}
                </YStack>

                {problem ? (
                    <CameraTrouble camera={camera} t={t} onRetry={restartCamera} onLibrary={() => void fromLibrary()} onType={() => finish({})} />
                ) : phase === 'unread' ? (
                    // A: nothing read. The photo is kept either way.
                    <YStack gap={10}>
                        <MessageCard tone="warning" icon="cameraAlert" alert title={t('fuel.states.unreadTitle')} lines={[{ text: t('fuel.states.unreadBody') }]} testID="fuel-scan-unread" />
                        <XStack gap={8}>
                            <CamButton kind="secondary" label={t('fuel.states.typeItIn')} onPress={() => finish({ photo: held, reading: {} })} testID="fuel-scan-type" />
                            <CamButton kind="primary" label={t('fuel.states.tryAgain')} onPress={tryAgain} testID="fuel-scan-retry" />
                        </XStack>
                    </YStack>
                ) : (
                    <>
                        <ReadingPanel reading={live} phase={phase} available={canReadText} currency={currency} gallons={gallons} t={t} />
                        {/* Library, the shutter (one shot keeps the photo and opens the form, filled in). */}
                        <XStack marginTop={22} height={80} alignItems="center" justifyContent="space-between">
                            <XStack
                                width={112}
                                alignItems="center"
                                gap={8}
                                height={48}
                                paddingHorizontal={14}
                                borderRadius={24}
                                backgroundColor={onCamera.glass}
                                borderWidth={1}
                                borderColor={onCamera.quietBorder}
                                onPress={phase === 'live' ? () => void fromLibrary() : undefined}
                                pressStyle={{ opacity: 0.7 }}
                                accessibilityRole="button"
                                accessibilityLabel={t('photoCamera.libraryLabel')}
                                testID="fuel-scan-library"
                            >
                                <CamIcon name="library" size={18} color={onCamera.text} />
                                <Body fontSize={15} lineHeight={20} fontWeight="700" color={onCamera.text} numberOfLines={1}>
                                    {t('photoCamera.library')}
                                </Body>
                            </XStack>
                            <Shutter off={camera !== 'ready'} busy={phase === 'reading'} label={t('fuel.scan.shutter')} onPress={() => void shoot()} />
                            <YStack width={112} />
                        </XStack>
                    </>
                )}

                {/* The way past the camera: no receipt, or it won't read. The same form, empty. */}
                {!retake && phase !== 'unread' && !problem ? (
                    <XStack
                        marginTop={20}
                        height={52}
                        alignItems="center"
                        justifyContent="center"
                        gap={8}
                        borderRadius={16}
                        borderWidth={1}
                        borderColor={onCamera.quietBorder}
                        backgroundColor={onCamera.calmIcon}
                        onPress={() => finish({})}
                        pressStyle={{ opacity: 0.8 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('fuel.scan.typeItIn')}
                        testID="fuel-scan-type-in"
                    >
                        <FuelIcon name="pencil" size={18} color={onCamera.text} />
                        <Body fontSize={16} lineHeight={21} fontWeight="800" color={onCamera.text}>
                            {t('fuel.scan.typeItIn')}
                        </Body>
                    </XStack>
                ) : null}
            </YStack>
        </View>
    );
}

/** The receipt's four corners, the mockup's 182 by 356 (a till roll), scaled to the room there is. */
function ReceiptFrame({ color }: { color: string }) {
    const [box, setBox] = useState({ w: 0, h: 0 });
    const h = Math.max(0, box.h);
    const w = Math.min(box.w * 0.62, h * 0.51);
    const height = w / 0.51;
    const c = 28;
    return (
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
            {w > 0 ? (
                <Svg width={w + 4} height={height + 4} accessibilityElementsHidden importantForAccessibility="no">
                    <Path
                        d={`M2 ${2 + c}V2h${c}M${w + 2 - c} 2h${c}v${c}M2 ${height + 2 - c}v${c}h${c}M${w + 2 - c} ${height + 2}h${c}v-${c}`}
                        stroke={color}
                        strokeWidth={4}
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </Svg>
            ) : null}
        </View>
    );
}

/** What has been read so far, live. Not read is left empty, never guessed. */
function ReadingPanel({ reading, phase, available, currency, gallons, t }: { reading: ReceiptReading; phase: Phase; available: boolean; currency?: string; gallons: boolean; t: (key: string, options?: Record<string, unknown>) => string }) {
    if (!available) {
        return (
            <YStack alignItems="center">
                <GlassLine testID="fuel-scan-no-reading">{t('fuel.scan.noReading')}</GlassLine>
            </YStack>
        );
    }
    const code = reading.currency ?? currency;
    const station = [reading.station, reading.at ? formatClock(reading.at) : undefined].filter(Boolean).join(' · ');
    return (
        <YStack borderRadius={18} paddingHorizontal={14} backgroundColor={onCamera.glass} borderWidth={1} borderColor={onCamera.glassBorder} accessibilityLiveRegion="polite" testID="fuel-scan-reading">
            <XStack height={38} alignItems="center" justifyContent="space-between">
                <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} color={onCamera.textSoft}>
                    {t('fuel.scan.readingTitle').toUpperCase()}
                </Body>
                <Body fontSize={12} lineHeight={16} fontWeight="700" color={ink.key}>
                    {phase === 'reading' ? t('fuel.scan.reading') : t('fuel.scan.holdStill')}
                </Body>
            </XStack>
            <ReadRow label={t('fuel.form.total')} value={reading.total != null ? money(reading.total, code) : undefined} t={t} testID="fuel-read-total" />
            <ReadRow
                label={t('fuel.scan.fuel')}
                value={reading.volume != null ? `${volumeText(reading.volume)} ${gallons ? 'gal' : 'L'}` : undefined}
                aside={reading.fuelType ? fuelTypeLabel(reading.fuelType, t) : undefined}
                t={t}
                testID="fuel-read-fuel"
            />
            <ReadRow label={t('fuel.scan.station')} value={station || undefined} size={15} t={t} testID="fuel-read-station" />
            {/* The odometer is never on a receipt: it comes from the vehicle. */}
            <XStack height={38} alignItems="center" gap={10} borderTopWidth={1} borderColor={onCamera.glassBorder}>
                <Body width={84} flexShrink={0} fontSize={14} lineHeight={18} fontWeight="700" color={ink.key}>
                    {t('fuel.form.odometer')}
                </Body>
                <Body flex={1} fontSize={14} lineHeight={18} fontWeight="700" color={ink.key} numberOfLines={1}>
                    {t('fuel.scan.notOnReceipts')}
                </Body>
                <Body fontSize={12} lineHeight={16} fontWeight="800" color={ink.check} numberOfLines={1}>
                    {t('fuel.scan.fromVehicle')}
                </Body>
            </XStack>
        </YStack>
    );
}

function ReadRow({ label, value, aside, size = 16, t, testID }: { label: string; value?: string; aside?: string; size?: number; t: (key: string) => string; testID?: string }) {
    return (
        <XStack height={38} alignItems="center" gap={10} borderTopWidth={1} borderColor={onCamera.glassBorder} testID={testID}>
            <Body width={84} flexShrink={0} fontSize={14} lineHeight={18} fontWeight="700" color={ink.key}>
                {label}
            </Body>
            <Body flex={1} fontSize={size} lineHeight={21} fontWeight="800" tabular color={value ? onCamera.text : ink.empty} numberOfLines={1}>
                {value ?? '—'}
                {value && aside ? (
                    <Body fontSize={13} fontWeight="800" color={ink.key}>
                        {`  ${aside}`}
                    </Body>
                ) : null}
            </Body>
            {value ? (
                <XStack alignItems="center" gap={5}>
                    <FuelIcon name="check" size={12} strokeWidth={4} color={ink.read} />
                    <Body fontSize={12} lineHeight={16} fontWeight="800" color={ink.read}>
                        {t('fuel.scan.read')}
                    </Body>
                </XStack>
            ) : null}
        </XStack>
    );
}

/** A 52 button on the camera: Type it in, Try again. */
function CamButton({ kind, label, onPress, testID }: { kind: 'primary' | 'secondary'; label: string; onPress: () => void; testID?: string }) {
    return (
        <XStack
            flex={1}
            flexBasis={0}
            alignItems="center"
            justifyContent="center"
            height={52}
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={kind === 'primary' ? '$primary' : onCamera.calmIcon}
            borderWidth={kind === 'primary' ? 0 : 1}
            borderColor={onCamera.quietBorder}
            onPress={onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <Body fontSize={17} lineHeight={22} fontWeight="800" color={kind === 'primary' ? '$onPrimary' : onCamera.text} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** A camera that cannot be used: said in words, with the library and "Type it in" still open. */
function CameraTrouble({ camera, t, onRetry, onLibrary, onType }: { camera: CameraState; t: (key: string) => string; onRetry: () => void; onLibrary: () => void; onType: () => void }) {
    const key = camera === 'denied' ? 'denied' : camera === 'unavailable' ? 'unavailable' : 'stalled';
    return (
        <YStack gap={10}>
            <MessageCard tone="calm" icon={camera === 'denied' ? 'cameraDenied' : camera === 'unavailable' ? 'cameraAlert' : 'cameraOff'} alert title={t(`photoCamera.${key}.title`)} lines={[{ text: t('fuel.scan.cameraTrouble') }]} testID={`fuel-scan-${key}`} />
            <XStack gap={8}>
                <CamButton kind="secondary" label={camera === 'stalled' ? t('photoCamera.stalled.retry') : t('photoCamera.library')} onPress={camera === 'stalled' ? onRetry : onLibrary} testID="fuel-scan-trouble-alt" />
                <CamButton kind="primary" label={t('fuel.states.typeItIn')} onPress={onType} testID="fuel-scan-trouble-type" />
            </XStack>
        </YStack>
    );
}

export default FuelScanScreen;
