/**
 * The photo camera (design round 3: PhotoA "full-screen camera with a tray of
 * shots", and PhotoStates).
 *
 * The camera is the screen. Over it, at the top: close, a pill that counts
 * ("3 taken · 2 needed") and the torch; under them what the photos are for and
 * one line of instruction. Nothing is drawn over the middle. At the bottom,
 * where the thumb is: a tray of every shot taken (newest last; × removes one
 * straight away, with Undo; a tap shows it full size, with Retake and Remove),
 * then Library, the shutter and the zoom, then the one button, "Use 3 photos",
 * which says what is missing while it cannot be pressed yet.
 *
 * One camera for everything that wants photos: proof of delivery
 * (screens/proof/ProofPhoto) and an inspection's problems and photo fields (the
 * camera's route, navigation/routes/camera). It knows nothing of where the
 * photos go: it hands them over as bare base64, resized, and the host sends or
 * keeps them. What the host is doing with them afterwards (sending, kept for
 * signal, refused) it shows as the host tells it (`phase`, `notice`).
 *
 * The states that the phone can be in are said in words, never as a black
 * screen: the camera starting, not allowed (Open Settings, or the library),
 * not there (the library), slow to start (Try again), and the most photos
 * reached (the shutter rests, the tray says why). "Too dark" is not detected:
 * the camera gives no light level without a frame processor, which this app
 * does not have; the torch is always one tap away instead.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Animated, BackHandler, Easing, Image, Linking, ScrollView, StatusBar, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { onCamera } from '../../ui/Scanner';
import { haptic } from '../../ui/haptics';
import { useTranslation } from '../../i18n/useTranslation';
import { GlassButton, GlassLine, MessageCard, PrimaryAction, type ProofIconName } from '../proof/parts';
import { photoUri, pickFromLibrary } from './library';
import type { CameraState, CameraViewHandle, CameraViewProps } from './CameraView';

/*
 * The live picture is loaded only when the camera opens: VisionCamera
 * initialises its native module at import time (see CameraView).
 */
const lazyCameraView = () => require('./CameraView').CameraView as ComponentType<CameraViewProps & { ref?: Ref<CameraViewHandle> }>;

/** The colours of the mockups that the camera's own palette (`onCamera`) does not have yet. */
const ink = {
    /** A switched-off button's words, and its fill. */
    offText: '#8896AB',
    offFill: '#17212F',
    /** The "most photos reached" strip. */
    infoFill: '#13213A',
    infoBorder: '#2E4A80',
    infoMark: '#8FB4FF',
    infoText: '#DCE7FF',
    /** "Step completed on this phone". */
    doneText: '#7BE0A8',
} as const;

/** "Photo removed · Undo" stays this long. */
const UNDO_MS = 5000;
/** "The photo could not be taken" stays this long. */
const SHOT_FAILED_MS = 4000;

/* -- Icons: the mockups' own shapes. -------------------------------------------- */

type Shape = { d: string } | { circle: [number, number, number] } | { rect: [number, number, number, number, number] };
type CamIconName = 'library' | 'settings' | 'retry' | 'trash' | 'phone' | 'clock' | 'check' | 'close';

const SHAPES: Record<CamIconName, Shape[]> = {
    library: [{ rect: [3, 5, 18, 14, 3] }, { circle: [8.5, 9.5, 1.5] }, { d: 'M4 17l5-4 4 3 3-2 4 3' }],
    settings: [{ circle: [12, 12, 3] }, { d: 'M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1' }],
    retry: [{ d: 'M4 12a8 8 0 1 0 3-6.2' }, { d: 'M4 4v5h5' }],
    trash: [{ d: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }],
    phone: [{ rect: [7, 3, 10, 18, 2] }, { d: 'M11 17h2' }],
    clock: [{ circle: [12, 12, 8] }, { d: 'M12 8v4l3 2' }],
    check: [{ d: 'M5 12.5l4.5 4.5L19 7.5' }],
    close: [{ d: 'M6 6l12 12M18 6L6 18' }],
};

export function CamIcon({ name, size = 20, color, strokeWidth = 2.2 }: { name: CamIconName; size?: number; color: string; strokeWidth?: number }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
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

/* -- Small pieces. ----------------------------------------------------------------- */

/** "3 taken · 2 needed": a green tick once enough are taken, an empty ring until then. */
function CountPill({ taken, needed, enough, label, t }: { taken: number; needed: number; enough: boolean; label: string; t: (key: string, options?: Record<string, unknown>) => string }) {
    return (
        <XStack
            alignItems="center"
            gap={8}
            height={48}
            paddingHorizontal={16}
            borderRadius={24}
            flexShrink={1}
            backgroundColor={onCamera.glass}
            borderWidth={1}
            borderColor={onCamera.glassBorder}
            accessible
            accessibilityRole="text"
            accessibilityLabel={label}
            accessibilityLiveRegion="polite"
            testID="photo-camera-count"
        >
            <YStack width={22} height={22} borderRadius={11} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={enough ? onCamera.success : 'transparent'} borderWidth={enough ? 0 : 1.5} borderColor={onCamera.empty}>
                {enough ? <CamIcon name="check" size={12} strokeWidth={4} color={onCamera.onSuccess} /> : null}
            </YStack>
            <Body fontSize={17} lineHeight={22} fontWeight="800" tabular color={onCamera.text} numberOfLines={1}>
                {t('photoCamera.taken', { count: taken })}
            </Body>
            {needed > 0 ? (
                <Body fontSize={15} lineHeight={20} fontWeight="700" tabular color={onCamera.textFaint} numberOfLines={1} flexShrink={1}>
                    {t('photoCamera.needed', { count: needed })}
                </Body>
            ) : null}
        </XStack>
    );
}

/** A shot in the tray: 64 square, × in its corner. The one just taken flies in from the camera and is outlined. */
function Thumb({ photo, fresh, label, removeLabel, onOpen, onRemove, testID }: { photo: string; fresh?: boolean; label: string; removeLabel: string; onOpen?: () => void; onRemove?: () => void; testID?: string }) {
    const motion = useRef(new Animated.Value(fresh ? 0 : 1)).current;
    useEffect(() => {
        if (!fresh) return undefined;
        let cancelled = false;
        AccessibilityInfo.isReduceMotionEnabled()
            .catch(() => false)
            .then((reduced) => {
                if (cancelled) return;
                if (reduced) {
                    motion.setValue(1);
                    return;
                }
                Animated.timing(motion, { toValue: 1, duration: 350, easing: Easing.bezier(0.2, 0.9, 0.3, 1), useNativeDriver: true }).start();
            });
        return () => {
            cancelled = true;
        };
    }, [fresh, motion]);
    return (
        <Animated.View
            style={{
                opacity: motion,
                transform: [{ translateY: motion.interpolate({ inputRange: [0, 1], outputRange: [-120, 0] }) }, { scale: motion.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
            }}
        >
            <YStack
                width={64}
                height={64}
                borderRadius={12}
                flexShrink={0}
                borderWidth={fresh ? 2 : 1.5}
                borderColor={fresh ? onCamera.text : onCamera.quietBorder}
                backgroundColor={onCamera.calmFill}
                onPress={onOpen}
                pressStyle={onOpen ? { opacity: 0.8 } : undefined}
                accessibilityRole="button"
                accessibilityLabel={label}
                testID={testID}
            >
                <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 10 }} resizeMode="cover" />
                {onRemove ? (
                    <YStack
                        position="absolute"
                        right={-8}
                        top={-8}
                        width={26}
                        height={26}
                        borderRadius={13}
                        alignItems="center"
                        justifyContent="center"
                        backgroundColor={onCamera.ground}
                        borderWidth={1.5}
                        borderColor={onCamera.quietBorder}
                        onPress={onRemove}
                        pressStyle={{ opacity: 0.6 }}
                        hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={removeLabel}
                        testID={testID ? `${testID}-remove` : undefined}
                    >
                        <CamIcon name="close" size={11} strokeWidth={3.6} color={onCamera.text} />
                    </YStack>
                ) : null}
            </YStack>
        </Animated.View>
    );
}

/** A 48 thumbnail with a clock in its corner: kept on the phone, waiting for signal. */
function WaitingThumb({ photo }: { photo: string }) {
    return (
        <YStack width={48} height={48} borderRadius={10} flexShrink={0} overflow="hidden" borderWidth={1.5} borderColor={onCamera.quietBorder} backgroundColor={onCamera.calmFill}>
            <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} resizeMode="cover" />
            <YStack position="absolute" right={3} bottom={3} width={18} height={18} borderRadius={9} alignItems="center" justifyContent="center" backgroundColor={onCamera.calmIcon}>
                <CamIcon name="clock" size={11} strokeWidth={3} color={onCamera.textSoft} />
            </YStack>
        </YStack>
    );
}

/** The 80 shutter: white ring, white disc. It rests (grey) when no photo can be taken. */
export function Shutter({ off, busy, label, onPress }: { off: boolean; busy: boolean; label: string; onPress: () => void }) {
    const tone = off ? onCamera.quietBorder : onCamera.text;
    return (
        <YStack
            width={80}
            height={80}
            borderRadius={40}
            flexShrink={0}
            borderWidth={5}
            borderColor={tone}
            padding={5}
            onPress={off || busy ? undefined : onPress}
            pressStyle={off ? undefined : { scale: 0.94 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: off, busy }}
            testID="photo-camera-shutter"
        >
            <YStack flex={1} borderRadius={40} backgroundColor={tone} opacity={busy ? 0.55 : 1} />
        </YStack>
    );
}

/** A 52 button for a camera that cannot be used: Open Settings, Use library, Try again. */
function BigButton({ kind, icon, label, onPress, large, testID }: { kind: 'primary' | 'secondary'; icon: CamIconName; label: string; onPress: () => void; large?: boolean; testID?: string }) {
    const color = kind === 'primary' ? '#FFFFFF' : onCamera.text;
    return (
        <XStack
            flex={1}
            flexBasis={0}
            alignItems="center"
            justifyContent="center"
            gap={large ? 10 : 8}
            height={52}
            paddingHorizontal={12}
            borderRadius={16}
            backgroundColor={kind === 'primary' ? '$primary' : ink.offFill}
            borderWidth={kind === 'primary' ? 0 : 1}
            borderColor={onCamera.quietBorder}
            onPress={onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <CamIcon name={icon} size={large ? 20 : 18} strokeWidth={kind === 'primary' ? 2.4 : 2.2} color={color} />
            <Body fontSize={large ? 18 : 16} lineHeight={large ? 23 : 21} fontWeight="800" color={color} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** The one button while it cannot be pressed yet: grey, and saying why. */
function OffAction({ label, testID }: { label: string; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            justifyContent="center"
            height={60}
            paddingHorizontal={16}
            borderRadius={16}
            backgroundColor={ink.offFill}
            borderWidth={1}
            borderColor={onCamera.glassBorder}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: true }}
            testID={testID}
        >
            <Body fontSize={18} lineHeight={23} fontWeight="800" tabular color={ink.offText} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/** "5 is the most for this step. Remove one to take another." */
function FullStrip({ text }: { text: string }) {
    return (
        <XStack alignItems="center" gap={10} minHeight={48} paddingVertical={8} paddingHorizontal={14} borderRadius={16} backgroundColor={ink.infoFill} borderWidth={1.5} borderColor={ink.infoBorder} accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={text} testID="photo-camera-full">
            <YStack width={28} height={28} borderRadius={14} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={ink.infoMark}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" color={onCamera.ground}>
                    i
                </Body>
            </YStack>
            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" color={ink.infoText}>
                {text}
            </Body>
        </XStack>
    );
}

/** The spinner of "Starting the camera…". Still with reduced motion on. */
export function Spin() {
    const turn = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        let loop: Animated.CompositeAnimation | null = null;
        let cancelled = false;
        AccessibilityInfo.isReduceMotionEnabled()
            .catch(() => false)
            .then((reduced) => {
                if (cancelled || reduced) return;
                loop = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true }));
                loop.start();
            });
        return () => {
            cancelled = true;
            loop?.stop();
        };
    }, [turn]);
    return (
        <Animated.View
            style={{
                width: 26,
                height: 26,
                borderRadius: 13,
                borderWidth: 3,
                borderColor: onCamera.quietBorder,
                borderTopColor: onCamera.text,
                transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
            }}
        />
    );
}

/** A round 44-high glass button with an icon and a word: the full-size view's Retake and Remove. */
export function GlassWordButton({ icon, label, onPress, testID }: { icon: CamIconName; label: string; onPress: () => void; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            gap={6}
            height={44}
            paddingHorizontal={14}
            borderRadius={22}
            backgroundColor={onCamera.glass}
            borderWidth={1}
            borderColor={onCamera.glassBorder}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            <CamIcon name={icon} size={16} strokeWidth={2.6} color={onCamera.text} />
            <Body fontSize={14} lineHeight={18} fontWeight="800" color={onCamera.text} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

/**
 * One photo, as large as the screen allows, with Retake and Remove: the tray's
 * "see it full size", and an inspection photo field's (in a modal there).
 */
export function PhotoReview({
    photo,
    index,
    total,
    onBack,
    onRetake,
    onRemove,
    backLabel,
}: {
    photo: string;
    index: number;
    total: number;
    onBack: () => void;
    onRetake?: () => void;
    onRemove?: () => void;
    backLabel: string;
}) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const top = Math.max(insets.top, 16) + 1;
    const bottom = Math.max(insets.bottom - 6, 16) + 12;
    return (
        <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: onCamera.ground }} testID="photo-review">
            <Image source={{ uri: photoUri(photo) }} style={{ position: 'absolute', left: 0, right: 0, top: top + 60, bottom: bottom + 56 }} resizeMode="contain" accessibilityLabel={t('photoCamera.review.of', { index: index + 1, total })} />
            <XStack position="absolute" left={16} right={16} top={top} height={48} alignItems="center" justifyContent="space-between" gap={10}>
                <GlassButton icon="close" label={backLabel} onPress={onBack} testID="photo-review-back" />
                <XStack alignItems="center" height={48} paddingHorizontal={16} borderRadius={24} backgroundColor={onCamera.glass} borderWidth={1} borderColor={onCamera.glassBorder}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800" tabular color={onCamera.text} numberOfLines={1}>
                        {t('photoCamera.review.of', { index: index + 1, total })}
                    </Body>
                </XStack>
                <YStack width={48} height={48} />
            </XStack>
            {onRetake || onRemove ? (
                <XStack position="absolute" left={16} right={16} bottom={bottom} justifyContent="center" gap={8}>
                    {onRetake ? <GlassWordButton icon="retry" label={t('photoCamera.review.retake')} onPress={onRetake} testID="photo-review-retake" /> : null}
                    {onRemove ? <GlassWordButton icon="trash" label={t('photoCamera.review.remove')} onPress={onRemove} testID="photo-review-remove" /> : null}
                </XStack>
            ) : null}
        </View>
    );
}

/* -- The camera. ----------------------------------------------------------------------- */

/** What the camera is for, and how many photos it takes: what a host hands it (and what a camera route session holds). */
export interface PhotoCameraOptions {
    /** The small line at the top: "PROOF FOR: COMPLETED · WAYPOINT 2 OF 3", or the inspection's part. Shown in capitals. */
    eyebrow: string;
    /** The order's tracking number: mono, in full. */
    code?: string;
    /** What is being photographed, when it is not an order: an inspection check's name. */
    title?: string;
    /** The waypoint's name or address. */
    place?: string;
    /** One line of what to show: "Show the parcel and the door." */
    instruction?: string;
    /** How many are needed before the photos can be used. */
    minimum?: number;
    /** The most there can be. */
    maximum?: number;
    /** Photos already taken, shown in the tray from the start. */
    initialPhotos?: string[];
    /** What "5 is the most" says it is the most for (`retake`: the one photo taken again). */
    limitOf?: 'step' | 'problem' | 'field' | 'retake';
    /** Library is offered (the default). */
    allowLibrary?: boolean;
    /** The close button's spoken label: what closing does. */
    closeLabel: string;
    /** The photos are kept on the phone as they are taken: the tray says so. */
    savedOnPhone?: boolean;
}

export type PhotoCameraPhase = 'capturing' | 'sending' | 'saved' | 'failed';

export interface PhotoCameraProps extends PhotoCameraOptions {
    /** Every change to the tray (taken, removed, picked). */
    onChange?: (photos: string[]) => void;
    /** The one button: "Use 3 photos", or, after it, what the host made of it (Try again, Continue). */
    onDone: (photos: string[]) => void;
    onCancel: (photos: string[]) => void;
    /** What the host is doing with the photos once they are used. */
    phase?: PhotoCameraPhase;
    /** The message the host shows for its phase (sent for signal, refused). */
    notice?: ReactNode;
    /** The one button's words and mark for the host's phase. */
    doneLabel?: string;
    doneIcon?: ProofIconName;
    /** The shell's strip about signal floats under the top row: the lines under it give way. */
    stripShowing?: boolean;
}

interface Shot {
    id: number;
    photo: string;
}

export function PhotoCamera({
    eyebrow,
    code,
    title,
    place,
    instruction,
    minimum = 1,
    maximum = 5,
    initialPhotos,
    limitOf = 'step',
    allowLibrary = true,
    closeLabel,
    savedOnPhone,
    onChange,
    onDone,
    onCancel,
    phase = 'capturing',
    notice,
    doneLabel,
    doneIcon,
    stripShowing,
}: PhotoCameraProps) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { width } = useWindowDimensions();
    const CameraView = useMemo(() => lazyCameraView(), []);
    const view = useRef<CameraViewHandle>(null);

    const nextId = useRef(0);
    const toShots = (photos: string[]) => photos.map((photo) => ({ id: (nextId.current += 1), photo }));
    const [shots, setShots] = useState<Shot[]>(() => toShots((initialPhotos ?? []).slice(0, maximum)));
    const shotsRef = useRef(shots);
    shotsRef.current = shots;
    /** The shot just taken: outlined, and flown in. */
    const [freshId, setFreshId] = useState<number | null>(null);
    const [removed, setRemoved] = useState<{ shot: Shot; index: number } | null>(null);
    const [viewing, setViewing] = useState<number | null>(null);
    /** The next shot replaces this one (Retake). */
    const [replacing, setReplacing] = useState<number | null>(null);
    const [shooting, setShooting] = useState(false);
    const [shotFailed, setShotFailed] = useState(false);
    const shootingRef = useRef(false);

    const [camera, setCamera] = useState<CameraState>('starting');
    const [round, setRound] = useState(0);
    const [capabilities, setCapabilities] = useState({ torch: false, zoom2: false });
    const [torch, setTorch] = useState(false);
    const [zoom, setZoom] = useState<1 | 2>(1);

    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const changed = useRef(false);
    useEffect(() => {
        // Not on the first render: the host already has what it handed over.
        if (!changed.current) {
            changed.current = true;
            return;
        }
        onChangeRef.current?.(shots.map((shot) => shot.photo));
    }, [shots]);

    const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const failTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(
        () => () => {
            if (undoTimer.current) clearTimeout(undoTimer.current);
            if (failTimer.current) clearTimeout(failTimer.current);
        },
        []
    );

    const photos = shots.map((shot) => shot.photo);
    const count = shots.length;
    const capturing = phase === 'capturing';
    const full = count >= maximum && replacing === null;
    const needed = Math.max(0, minimum);
    const enough = count >= Math.max(needed, 1);

    const commit = useCallback((next: Shot[]) => {
        shotsRef.current = next;
        setShots(next);
    }, []);

    const add = useCallback(
        (taken: string[]) => {
            if (!taken.length) return;
            const fresh = toShots(taken);
            const current = shotsRef.current;
            let next: Shot[];
            if (replacing !== null && replacing < current.length) {
                next = [...current];
                next.splice(replacing, 1, fresh[0]);
                setReplacing(null);
            } else {
                next = [...current, ...fresh].slice(0, maximum);
            }
            commit(next);
            setFreshId(fresh[fresh.length - 1].id);
            setRemoved(null);
            AccessibilityInfo.announceForAccessibility(t('photoCamera.announceTaken', { count: next.length, max: maximum }));
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [replacing, maximum, commit, t]
    );

    const shoot = useCallback(async () => {
        if (shootingRef.current || !capturing || full || camera !== 'ready') return;
        shootingRef.current = true;
        setShooting(true);
        setShotFailed(false);
        const photo = await view.current?.capture();
        shootingRef.current = false;
        setShooting(false);
        if (!photo) {
            setShotFailed(true);
            haptic('rejected');
            if (failTimer.current) clearTimeout(failTimer.current);
            failTimer.current = setTimeout(() => setShotFailed(false), SHOT_FAILED_MS);
            return;
        }
        haptic('success');
        add([photo]);
    }, [capturing, full, camera, add]);

    const fromLibrary = useCallback(async () => {
        const room = replacing !== null ? 1 : maximum - shotsRef.current.length;
        if (room <= 0) return;
        const outcome = await pickFromLibrary(room);
        if (outcome.kind === 'picked') add(outcome.photos);
    }, [replacing, maximum, add]);

    const remove = useCallback(
        (index: number) => {
            const current = shotsRef.current;
            const shot = current[index];
            if (!shot) return;
            commit(current.filter((_, i) => i !== index));
            setRemoved({ shot, index });
            if (replacing === index) setReplacing(null);
            if (undoTimer.current) clearTimeout(undoTimer.current);
            undoTimer.current = setTimeout(() => setRemoved(null), UNDO_MS);
            AccessibilityInfo.announceForAccessibility(t('photoCamera.removed'));
        },
        [commit, replacing, t]
    );

    const undo = useCallback(() => {
        if (!removed) return;
        const current = shotsRef.current;
        if (current.length >= maximum) return;
        const next = [...current];
        next.splice(Math.min(removed.index, next.length), 0, removed.shot);
        commit(next);
        setRemoved(null);
    }, [removed, maximum, commit]);

    // Android's back closes the full-size view first, as its own back does.
    useEffect(() => {
        if (viewing === null) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            setViewing(null);
            return true;
        });
        return () => sub.remove();
    }, [viewing]);

    const restartCamera = useCallback(() => {
        setCamera('starting');
        setTorch(false);
        setRound((n) => n + 1);
    }, []);

    /* -- Layout, from the mockup's 390 by 844. ----------------------------------------- */

    const top = Math.max(insets.top, 16) + 1;
    const bottom = Math.max(insets.bottom - 6, 16);
    const problem = camera === 'denied' || camera === 'unavailable' || camera === 'stalled';
    const fadeTop = top + 142;

    /* -- Words. ------------------------------------------------------------------------- */

    const countLabel = needed > 0 ? t('photoCamera.countLabel', { taken: count, needed }) : t('photoCamera.countLabelNoNeed', { taken: count });
    const fullText = t(`photoCamera.full.${limitOf}`, { count: maximum });
    const line = shotFailed ? t('photoCamera.shotFailed') : replacing !== null ? t('photoCamera.retaking', { index: replacing + 1 }) : instruction;

    const primary = () => {
        if (phase === 'sending') return <PrimaryAction label={doneLabel ?? t('photoCamera.use', { count })} loading testID="photo-camera-use" />;
        if (phase === 'saved' || phase === 'failed') return <PrimaryAction label={doneLabel ?? t('photoCamera.use', { count })} icon={doneIcon} onPress={() => onDone(photos)} testID="photo-camera-use" />;
        if (count > 0 && count >= needed) return <PrimaryAction label={t('photoCamera.use', { count })} icon="check" onPress={() => onDone(photos)} testID="photo-camera-use" />;
        const left = needed - count;
        const label = needed === 0 ? t('photoCamera.takeFirst') : count === 0 ? t('photoCamera.takeToFinish', { count: left }) : t('photoCamera.takeMoreToFinish', { count: left });
        return <OffAction label={label} testID="photo-camera-use" />;
    };

    /* -- The tray. ---------------------------------------------------------------------- */

    const tray = (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            // Room above and to the right for the × that sits over each corner.
            style={{ marginTop: -8, marginRight: -16, flexGrow: 0 }}
            contentContainerStyle={{ paddingTop: 8, paddingRight: 24, gap: 10, alignItems: 'center' }}
            accessibilityRole="list"
            accessibilityLabel={t('photoCamera.trayLabel', { count, max: maximum })}
            testID="photo-camera-tray"
        >
            {shots.map((shot, index) => (
                <Thumb
                    key={shot.id}
                    photo={shot.photo}
                    fresh={shot.id === freshId}
                    label={t('photoCamera.photoLabel', { index: index + 1 })}
                    removeLabel={t('photoCamera.removeLabel', { index: index + 1 })}
                    onOpen={capturing || phase === 'failed' ? () => setViewing(index) : undefined}
                    onRemove={capturing ? () => remove(index) : undefined}
                    testID={`photo-camera-thumb-${index + 1}`}
                />
            ))}
            {full ? (
                <Body fontSize={15} lineHeight={20} fontWeight="800" tabular color={onCamera.text} paddingLeft={4}>
                    {t('photoCamera.countOf', { count, total: maximum })}
                </Body>
            ) : (
                Array.from({ length: Math.max(0, maximum - count) }, (_, i) => <YStack key={`slot-${i}`} width={64} height={64} borderRadius={12} flexShrink={0} borderWidth={1.5} borderStyle="dashed" borderColor={onCamera.quietBorder} />)
            )}
        </ScrollView>
    );

    /** The row over the tray: what a tap does (or "Photo removed · Undo"), and that the photos are kept. */
    const trayRow = (
        <XStack alignItems="center" justifyContent="space-between" gap={10} minHeight={28}>
            {removed ? (
                <XStack alignItems="center" gap={10} flexShrink={1}>
                    <Body fontSize={14} lineHeight={18} fontWeight="700" color={onCamera.textSoft} numberOfLines={1}>
                        {t('photoCamera.removed')}
                    </Body>
                    <XStack alignItems="center" height={28} paddingHorizontal={12} borderRadius={14} backgroundColor={onCamera.glass} borderWidth={1} borderColor={onCamera.quietBorder} onPress={undo} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('photoCamera.undo')} testID="photo-camera-undo">
                        <Body fontSize={13} lineHeight={17} fontWeight="800" color={onCamera.text}>
                            {t('photoCamera.undo')}
                        </Body>
                    </XStack>
                </XStack>
            ) : count > 0 ? (
                <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="700" tabular color={onCamera.textSoft} numberOfLines={1}>
                    {t('photoCamera.tapToView')}
                </Body>
            ) : (
                <View />
            )}
            {savedOnPhone && count > 0 ? (
                <XStack alignItems="center" gap={6} height={28} paddingHorizontal={10} borderRadius={14} flexShrink={0} backgroundColor={onCamera.calmIcon} testID="photo-camera-saved">
                    <CamIcon name="phone" size={12} strokeWidth={2.6} color={onCamera.textFaint} />
                    <Body fontSize={12} lineHeight={16} fontWeight="800" color={onCamera.textFaint} numberOfLines={1}>
                        {t('photoCamera.savedOnPhone')}
                    </Body>
                </XStack>
            ) : null}
        </XStack>
    );

    /** Library, the shutter, the zoom. Library and zoom keep their 112 either side, so the shutter stays in the middle. */
    const controls = (
        <XStack alignItems="center" justifyContent="space-between" height={80}>
            <YStack width={112}>
                {allowLibrary ? (
                    <XStack
                        alignItems="center"
                        gap={8}
                        height={48}
                        paddingHorizontal={14}
                        borderRadius={24}
                        backgroundColor={onCamera.glass}
                        borderWidth={1}
                        borderColor={onCamera.quietBorder}
                        opacity={full ? 0.5 : 1}
                        onPress={full ? undefined : () => void fromLibrary()}
                        pressStyle={{ opacity: 0.7 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('photoCamera.libraryLabel')}
                        accessibilityState={{ disabled: full }}
                        testID="photo-camera-library"
                    >
                        <CamIcon name="library" size={18} color={onCamera.text} />
                        <Body fontSize={15} lineHeight={20} fontWeight="700" color={onCamera.text} numberOfLines={1}>
                            {t('photoCamera.library')}
                        </Body>
                    </XStack>
                ) : null}
            </YStack>
            <Shutter off={full || camera !== 'ready'} busy={shooting} label={t('photoCamera.shutterLabel', { count, max: maximum })} onPress={() => void shoot()} />
            <XStack width={112} justifyContent="flex-end">
                {capabilities.zoom2 && camera === 'ready' ? (
                    <YStack
                        width={48}
                        height={48}
                        borderRadius={24}
                        alignItems="center"
                        justifyContent="center"
                        backgroundColor={onCamera.glass}
                        borderWidth={1}
                        borderColor={onCamera.glassBorder}
                        onPress={() => setZoom((z) => (z === 1 ? 2 : 1))}
                        pressStyle={{ opacity: 0.7 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('photoCamera.zoomLabel', { zoom })}
                        testID="photo-camera-zoom"
                    >
                        <Body fontSize={14} lineHeight={18} fontWeight="800" tabular color={onCamera.text}>
                            {t('photoCamera.zoom', { zoom })}
                        </Body>
                    </YStack>
                ) : null}
            </XStack>
        </XStack>
    );

    /** In place of the controls when the camera cannot be used: what is wrong, and the way on. */
    const cameraProblem = () => {
        if (camera === 'denied') {
            return (
                <YStack gap={10}>
                    <MessageCard tone="calm" icon="cameraDenied" alert title={t('photoCamera.denied.title')} lines={[{ text: t('photoCamera.denied.body') }]} testID="photo-camera-denied" />
                    <XStack gap={8}>
                        <BigButton kind="primary" icon="settings" label={t('photoCamera.denied.openSettings')} onPress={() => void Linking.openSettings().catch(() => undefined)} testID="photo-camera-settings" />
                        {allowLibrary ? <BigButton kind="secondary" icon="library" label={t('photoCamera.denied.useLibrary')} onPress={() => void fromLibrary()} testID="photo-camera-use-library" /> : null}
                    </XStack>
                </YStack>
            );
        }
        if (camera === 'unavailable') {
            return (
                <YStack gap={10}>
                    <MessageCard tone="calm" icon="cameraAlert" alert title={t('photoCamera.unavailable.title')} lines={[{ text: t('photoCamera.unavailable.body') }]} testID="photo-camera-unavailable" />
                    {allowLibrary ? (
                        <XStack>
                            <BigButton kind="secondary" icon="library" large label={t('photoCamera.unavailable.chooseLibrary')} onPress={() => void fromLibrary()} testID="photo-camera-use-library" />
                        </XStack>
                    ) : null}
                </YStack>
            );
        }
        return (
            <YStack gap={10}>
                <MessageCard tone="calm" icon="cameraOff" alert title={t('photoCamera.stalled.title')} lines={[{ text: t('photoCamera.stalled.body') }]} testID="photo-camera-stalled" />
                <XStack gap={8}>
                    <BigButton kind="primary" icon="retry" label={t('photoCamera.stalled.retry')} onPress={restartCamera} testID="photo-camera-retry" />
                    {allowLibrary ? <BigButton kind="secondary" icon="library" label={t('photoCamera.denied.useLibrary')} onPress={() => void fromLibrary()} testID="photo-camera-use-library" /> : null}
                </XStack>
            </YStack>
        );
    };

    /** The foot of the screen, bottom up: the one button, then the controls, the tray and its row (or the host's message). */
    const foot = () => {
        if (phase === 'saved') {
            return (
                <>
                    {notice}
                    <XStack alignItems="center" gap={8} flexWrap="wrap" testID="photo-camera-waiting">
                        {photos.map((photo, index) => (
                            <WaitingThumb key={index} photo={photo} />
                        ))}
                        <Body fontSize={13} lineHeight={17} fontWeight="700" color={onCamera.textFaint}>
                            {t('photoCamera.waiting')}
                        </Body>
                    </XStack>
                </>
            );
        }
        if (phase === 'failed') return notice;
        // A camera that cannot be used, and nothing taken yet: only what is wrong and the way on, as the states board draws it.
        const trayShown = !(problem && capturing && count === 0);
        return (
            <>
                {trayShown ? (
                    <>
                        {full && capturing ? <FullStrip text={fullText} /> : trayRow}
                        <YStack marginTop={full && capturing ? 4 : -4}>{tray}</YStack>
                    </>
                ) : null}
                {capturing ? <YStack marginTop={trayShown ? 4 : 0}>{problem ? cameraProblem() : controls}</YStack> : null}
            </>
        );
    };

    return (
        <View style={{ flex: 1, backgroundColor: onCamera.ground, overflow: 'hidden' }} testID="photo-camera">
            <StatusBar barStyle="light-content" />

            {/* The camera fills the screen, under the status bar. `key`: "Try again" mounts it afresh. */}
            <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}>
                <CameraView key={round} ref={view} torch={torch} zoom={zoom} onState={(state) => setCamera(state)} onCapabilities={setCapabilities} />
            </View>

            {/* The top and the bottom fade to dark, so the controls read over any picture. */}
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
                <Svg width={width} height={fadeTop}>
                    <Defs>
                        <LinearGradient id="photoTopFade" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={onCamera.ground} stopOpacity={1} />
                            <Stop offset="1" stopColor={onCamera.ground} stopOpacity={0} />
                        </LinearGradient>
                    </Defs>
                    <Rect width={width} height={fadeTop} fill="url(#photoTopFade)" />
                </Svg>
            </View>
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
                <Svg width={width} height={330}>
                    <Defs>
                        <LinearGradient id="photoFootFade" x1="0" y1="0" x2="0" y2="1">
                            <Stop offset="0" stopColor={onCamera.ground} stopOpacity={0} />
                            <Stop offset="0.34" stopColor={onCamera.ground} stopOpacity={1} />
                            <Stop offset="1" stopColor={onCamera.ground} stopOpacity={1} />
                        </LinearGradient>
                    </Defs>
                    <Rect width={width} height={330} fill="url(#photoFootFade)" />
                </Svg>
            </View>

            {/* Top: close, how many photos (taken against needed), the torch. */}
            <XStack position="absolute" left={16} right={16} top={top} height={48} alignItems="center" justifyContent="space-between" gap={10} pointerEvents="box-none">
                <GlassButton icon="close" label={closeLabel} onPress={() => onCancel(photos)} testID="photo-camera-close" />
                <CountPill taken={count} needed={needed} enough={enough} label={countLabel} t={t} />
                {capabilities.torch && capturing && !problem ? (
                    <GlassButton icon="torch" label={t(torch ? 'proof.scan.torchOff' : 'proof.scan.torchOn')} on={torch} onPress={() => setTorch((lit) => !lit)} testID="photo-camera-torch" />
                ) : (
                    <YStack width={48} height={48} flexShrink={0} />
                )}
            </XStack>

            {/* What the photos are for. The tracking number is never cut short. */}
            {stripShowing ? null : (
                <YStack position="absolute" left={16} right={16} top={top + 60} alignItems="center" gap={2} pointerEvents="none" testID="photo-camera-context">
                    <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} tabular color={onCamera.textSoft} textTransform="uppercase" center numberOfLines={1}>
                        {eyebrow}
                    </Body>
                    {code ? (
                        <Body fontFamily="$mono" fontSize={14} lineHeight={18} fontWeight="600" color={onCamera.text} center>
                            {code}
                        </Body>
                    ) : null}
                    {title ? (
                        <Body fontSize={15} lineHeight={20} fontWeight="800" color={onCamera.text} center numberOfLines={2}>
                            {title}
                        </Body>
                    ) : null}
                    {place ? (
                        <Body fontSize={13} lineHeight={17} fontWeight="600" color={onCamera.textFaint} center numberOfLines={1}>
                            {place}
                        </Body>
                    ) : null}
                </YStack>
            )}

            {/* One instruction, out of the way of what is being photographed. */}
            {line && capturing && !problem ? (
                <YStack position="absolute" left={16} right={16} top={top + 128} alignItems="center" pointerEvents="none">
                    <GlassLine testID="photo-camera-instruction">{line}</GlassLine>
                </YStack>
            ) : null}

            {/* The camera has not given a picture yet: said, so the dark is never unexplained. */}
            {camera === 'starting' && capturing ? (
                <YStack position="absolute" left={16} right={16} top={0} bottom={0} alignItems="center" justifyContent="center" gap={8} pointerEvents="none" accessible accessibilityRole="text" accessibilityLiveRegion="polite" testID="photo-camera-starting">
                    <Spin />
                    <Body fontSize={15} lineHeight={20} fontWeight="700" color={onCamera.textSoft}>
                        {t('photoCamera.starting')}
                    </Body>
                </YStack>
            ) : null}

            {/* The foot: where the thumb is. */}
            <YStack position="absolute" left={16} right={16} bottom={bottom} gap={12} pointerEvents="box-none">
                <YStack gap={12} pointerEvents="box-none">
                    {foot()}
                </YStack>
                {primary()}
            </YStack>

            {viewing !== null && shots[viewing] ? (
                <PhotoReview
                    photo={shots[viewing].photo}
                    index={viewing}
                    total={count}
                    backLabel={t('photoCamera.review.back')}
                    onBack={() => setViewing(null)}
                    onRetake={
                        capturing
                            ? () => {
                                  setReplacing(viewing);
                                  setViewing(null);
                              }
                            : undefined
                    }
                    onRemove={
                        capturing
                            ? () => {
                                  remove(viewing);
                                  setViewing(null);
                              }
                            : undefined
                    }
                />
            ) : null}
        </View>
    );
}

export default PhotoCamera;
