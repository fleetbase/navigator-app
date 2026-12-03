/**
 * Launch screen L7, "Moonlit road" (design s267): what the app shows while it
 * starts, taking over from the phone's own launch screen.
 *
 * The phone's launch screen can't move. On iOS it is this same picture
 * (assets/brand/navigator-launch.svg, written to the BootSplash storyboard by
 * scripts/fix-ios-launch-screen.js), so the hand-over is invisible. On Android 12+
 * the system only allows the arrow on a colour, so the curtain fades in over it.
 * Then the blue lane dashes roll down the arrow towards the driver and the name
 * rises into the sky, until the first screens are loaded; the curtain then fades
 * into the app. With reduced motion the lane stays still.
 *
 * The geometry is the SVG's, in its 390×844 frame, filled to the screen as the
 * storyboard's aspect fill does (preserveAspectRatio slice), so the two match.
 */
import React from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import Svg, { ClipPath, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { BrandingBoot } from '../branding/schema';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const FRAME = { width: 390, height: 844 };
const ROAD = 'M195 390 L450.2 975 L195 869.2 L-60.2 975 Z';
/** The name's top in the frame: 150 above the arrow's tip, in the sky. */
const NAME_TOP = 240;
/** One dash and one gap of the lane. */
const LANE_PERIOD = 54;
/** Navigator's own launch colour: a build that keeps it keeps Navigator's launch. */
export const NAVIGATOR_LAUNCH_BACKGROUND = '#04060B';

/** Whether this build starts on Navigator's road (see `boot.launch` in branding/schema.ts). */
export function showsMoonlit(boot: BrandingBoot | undefined): boolean {
    if (boot?.launch) return boot.launch === 'moonlit';
    return (boot?.background ?? NAVIGATOR_LAUNCH_BACKGROUND).toUpperCase() === NAVIGATOR_LAUNCH_BACKGROUND;
}

export function LaunchCurtain({ ready, onShown, onGone }: { ready: Promise<unknown>; onShown: () => void; onGone: () => void }) {
    const { width, height } = useWindowDimensions();
    const scale = Math.max(width / FRAME.width, height / FRAME.height);
    const top = (height - FRAME.height * scale) / 2;

    const lane = React.useRef(new Animated.Value(0)).current;
    const name = React.useRef(new Animated.Value(0)).current;
    const curtain = React.useRef(new Animated.Value(1)).current;
    const [leaving, setLeaving] = React.useState(false);
    const shown = React.useRef(false);

    React.useEffect(() => {
        let alive = true;
        let roll: Animated.CompositeAnimation | null = null;
        void AccessibilityInfo.isReduceMotionEnabled()
            .catch(() => false)
            .then((still) => {
                if (!alive) return;
                if (still) {
                    name.setValue(1);
                    return;
                }
                roll = Animated.loop(Animated.timing(lane, { toValue: -LANE_PERIOD, duration: 520, easing: Easing.linear, useNativeDriver: false }));
                roll.start();
                Animated.timing(name, { toValue: 1, duration: 450, delay: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
            });
        // Long enough to read as a moment, never held past the first screens loading.
        const least = new Promise((resolve) => setTimeout(resolve, 900));
        void Promise.all([ready.catch(() => undefined), least]).then(() => {
            if (!alive) return;
            setLeaving(true);
            Animated.timing(curtain, { toValue: 0, duration: 320, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => {
                roll?.stop();
                if (alive) onGone();
            });
        });
        return () => {
            alive = false;
            roll?.stop();
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const onLayout = () => {
        if (shown.current) return;
        shown.current = true;
        // A frame later, so the curtain is on screen before the phone's launch screen goes.
        requestAnimationFrame(() => onShown());
    };

    return (
        <Animated.View pointerEvents={leaving ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, { opacity: curtain, backgroundColor: NAVIGATOR_LAUNCH_BACKGROUND }]} onLayout={onLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="launch-curtain">
            <Svg width={width} height={height} viewBox={`0 0 ${FRAME.width} ${FRAME.height}`} preserveAspectRatio="xMidYMid slice">
                <Defs>
                    <LinearGradient id="launchSky" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={String(FRAME.height)}>
                        <Stop offset="0" stopColor="#04060B" />
                        <Stop offset="0.45" stopColor="#081230" />
                        <Stop offset="1" stopColor="#16348F" />
                    </LinearGradient>
                    <LinearGradient id="launchIce" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor="#FFFFFF" />
                        <Stop offset="1" stopColor="#C4D6FF" />
                    </LinearGradient>
                    <ClipPath id="launchRoad">
                        <Path d={ROAD} />
                    </ClipPath>
                </Defs>
                <Rect x={-400} y={-400} width={1190} height={1644} fill="url(#launchSky)" />
                <Path d={ROAD} fill="url(#launchIce)" />
                <G clipPath="url(#launchRoad)">
                    <AnimatedPath d="M195 440 V909" stroke="#2C5BE6" strokeWidth={10} strokeDasharray="24 30" strokeDashoffset={lane} />
                </G>
            </Svg>
            <Animated.View pointerEvents="none" style={[styles.name, { top: top + NAME_TOP * scale, opacity: name, transform: [{ translateY: name.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>
                <Animated.Text style={[styles.word, { fontSize: 26 * scale, lineHeight: 30 * scale }]}>Navigator</Animated.Text>
                <Animated.Text style={[styles.by, { fontSize: 11 * scale, letterSpacing: 1.3 * scale }]}>BY FLEETBASE</Animated.Text>
            </Animated.View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    name: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 4 },
    word: { fontFamily: 'Geist-ExtraBold', color: '#F2F5F9', letterSpacing: -0.5 },
    by: { fontFamily: 'GeistMono-SemiBold', color: '#8FA3CC' },
});

export default LaunchCurtain;
