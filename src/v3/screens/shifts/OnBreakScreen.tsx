/**
 * On break — design AJ, Shifts idea D (`ShiftD.dc.html`), and the states
 * board's G (no signal).
 *
 * The timer fills the screen. The driver stays online and keeps sharing their
 * location; dispatch sees them on a break and new offers wait. The timer runs
 * on the phone (data/breakStore) and keeps going with no signal or with the app
 * closed. Under the GB/EU rules an amber mark at 15 minutes shows where a split
 * break's first part ends.
 *
 * At the planned length the ring is full, the phone buzzes and the button turns
 * blue: Back to work. Before that it reads Back to work early, and asks once if
 * the break would not count. Go offline instead ends the break and the day.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Vibration } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { ScrollView } from '../../ui/Scroll';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock } from '../../format';
import { useDuty } from '../../shell';
import { useChatUnreadTotal } from '../../data/useChat';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { useHours } from '../../data/shifts';
import { useLocalBreak, useNextWaypointNote } from '../../data/breakStore';
import { FootBar, FootButton } from '../inspection/parts';
import { LinkButton } from '../../onboarding/AuthScaffold';
import { ShiftButton, ShiftIcon, ShiftSheet, useInk } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

const SIZE = 260;
const R = 116;
const STROKE = 14;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** "18:42", or "1:04:10" past an hour. */
function stopwatch(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rest = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${String(m).padStart(2, '0')}:${rest}`;
}

export function OnBreakScreen({ driverId, onDone: onDoneProp }: { driverId?: string; /** Back on Home, after the break ends. */ onDone?: () => void }) {
    // Full bleed: the glow runs under the status bar, and the top row sits below it.
    const topInset = useTopInset();
    // Leaving happens once: pressing Back to work also ends the break, which would otherwise call it again.
    const left = useRef(false);
    const onDone = useCallback(() => {
        if (left.current) return;
        left.current = true;
        onDoneProp?.();
    }, [onDoneProp]);
    const { t } = useTranslation();
    const ink = useInk();
    const settings = useNavigatorSettings();
    const local = useLocalBreak(driverId);
    const { setDuty, isChanging } = useDuty();
    const unread = useChatUnreadTotal();
    const next = useNextWaypointNote();
    const { hours } = useHours(driverId, 0, !!settings.hoursRules);
    const [now, setNow] = useState(Date.now());
    const [asking, setAsking] = useState(false);
    const buzzed = useRef(false);
    const breathe = useRef(new Animated.Value(0.35)).current;

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        const loop = Animated.loop(
            Animated.sequence([
                Animated.timing(breathe, { toValue: 0.8, duration: 2000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
                Animated.timing(breathe, { toValue: 0.35, duration: 2000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
            ])
        );
        loop.start();
        return () => loop.stop();
    }, [breathe]);

    // The break ended somewhere else (another phone, going offline): back to Home.
    const hadBreak = useRef(!!local);
    useEffect(() => {
        if (local) hadBreak.current = true;
        else if (hadBreak.current) onDone?.();
    }, [local, onDone]);

    const startedAt = local ? Date.parse(local.startedAt) : now;
    const planned = (local?.plannedMinutes ?? 45) * 60;
    const elapsed = Math.max(0, (now - startedAt) / 1000);
    const done = elapsed >= planned;
    const share = Math.min(1, elapsed / planned);

    useEffect(() => {
        if (done && local && !buzzed.current) {
            buzzed.current = true;
            Vibration.vibrate([0, 400, 200, 400]);
        }
    }, [done, local]);

    // The split break (GB/EU): 15 minutes first, 30 later. Its first part is marked unless already taken.
    const split = hours?.break?.split_available && hours.rules?.break_split_s ? hours.rules.break_split_s[0] : settings.hoursRules === 'eu' && !hours?.break?.first_part_taken ? 15 * 60 : null;
    const needed = hours?.break?.needed_s ?? planned;
    const counts = elapsed >= needed || (split != null && elapsed >= split);
    const mark = split != null && split < planned ? (split / planned) * 360 : null;

    // Which of the two the driver pressed, so the spinner is on that one; the ref stops a second tap before the render.
    const [pressed, setPressed] = useState<'back' | 'offline' | null>(null);
    const changing = useRef(false);
    const change = async (to: 'on' | 'off') => {
        if (changing.current) return;
        changing.current = true;
        setPressed(to === 'on' ? 'back' : 'offline');
        try {
            await setDuty(to);
            onDone?.();
        } finally {
            changing.current = false;
            setPressed(null);
        }
    };
    const backToWork = async () => {
        setAsking(false);
        await change('on');
    };
    const goOffline = () => change('off');

    return (
        <YStack flex={1} backgroundColor="$background" testID="on-break">
            <Svg width="100%" height="100%" style={{ position: 'absolute' }} pointerEvents="none">
                <Defs>
                    <RadialGradient id="breakGlow" cx="50%" cy="22%" rx="120%" ry="60%" fx="50%" fy="22%">
                        <Stop offset="0" stopColor={ink('success')} stopOpacity={0.22} />
                        <Stop offset="0.7" stopColor={ink('background')} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect x="0" y="0" width="100%" height="100%" fill="url(#breakGlow)" />
            </Svg>

            <XStack alignItems="center" justifyContent="space-between" paddingHorizontal={16} paddingTop={topInset + 6}>
                <XStack height={44} alignItems="center" gap={8} paddingHorizontal={14} borderRadius={22} backgroundColor="$successFill" borderWidth={1} borderColor="$successBorder">
                    <ShiftIcon name="cup" size={16} color="successText" />
                    <Body fontSize={14} fontWeight="700" tone="success">
                        {t('shifts.onBreak')}
                    </Body>
                </XStack>
                <Body fontSize={14} fontWeight="700" color="$textSecondary" tabular>
                    {t('shifts.break.started', { time: formatClock(local?.startedAt ?? new Date(now).toISOString()) })}
                </Body>
            </XStack>

            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 12 }}>
                <YStack alignItems="center" gap={8} paddingTop={34} paddingHorizontal={16}>
                    <YStack width={SIZE} height={SIZE} accessibilityRole="timer" accessibilityLabel={t('shifts.break.timerLabel', { elapsed: stopwatch(elapsed), minutes: Math.round(planned / 60) })}>
                        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
                            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke={ink('surfaceRaised')} strokeWidth={STROKE} />
                            {share > 0 ? (
                                <Circle
                                    cx={SIZE / 2}
                                    cy={SIZE / 2}
                                    r={R}
                                    fill="none"
                                    stroke={ink('success')}
                                    strokeWidth={STROKE}
                                    strokeLinecap="round"
                                    strokeDasharray={`${CIRCUMFERENCE * share} ${CIRCUMFERENCE}`}
                                    transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
                                />
                            ) : null}
                            {mark != null ? <Path d={`M${SIZE / 2} 6 v14`} stroke={ink('warningText')} strokeWidth={4} strokeLinecap="round" transform={`rotate(${mark} ${SIZE / 2} ${SIZE / 2})`} /> : null}
                        </Svg>
                        <Animated.View pointerEvents="none" style={{ position: 'absolute', left: -2, top: -2, opacity: breathe }}>
                            <Svg width={SIZE + 4} height={SIZE + 4} viewBox={`0 0 ${SIZE + 4} ${SIZE + 4}`}>
                                <Circle cx={(SIZE + 4) / 2} cy={(SIZE + 4) / 2} r={132} fill="none" stroke={ink('success')} strokeWidth={2} />
                            </Svg>
                        </Animated.View>
                        <YStack position="absolute" top={0} left={0} right={0} bottom={0} alignItems="center" justifyContent="center" gap={2}>
                            <Body fontSize={64} lineHeight={66} fontWeight="800" letterSpacing={-1.9} tabular testID="break-elapsed">
                                {stopwatch(elapsed)}
                            </Body>
                            <Secondary fontSize={15}>{t('shifts.break.of', { minutes: Math.round(planned / 60) })}</Secondary>
                        </YStack>
                    </YStack>
                    <Body fontSize={22} fontWeight="800" tabular>
                        {done ? t('shifts.break.ended') : t('shifts.break.endsAt', { time: formatClock(new Date(startedAt + planned * 1000).toISOString()) })}
                    </Body>
                    {mark != null && !done ? (
                        <Secondary fontSize={14} lineHeight={20} textAlign="center" maxWidth={300}>
                            {t('shifts.break.splitNote', { minutes: Math.round((split ?? 900) / 60) })}
                        </Secondary>
                    ) : null}
                </YStack>

                <YStack marginTop={22} marginHorizontal={16} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="break-facts">
                    <Line first icon={local?.sent === false ? 'phone' : 'tick'} iconColor={local?.sent === false ? 'textSecondary' : 'successText'} testID="break-dispatch">
                        {local?.sent === false ? t('shifts.break.savedOnPhone') : t('shifts.break.dispatchSees')}
                    </Line>
                    <Line icon="chat" value={unread > 0 ? t('shifts.break.newMessages', { count: unread }) : undefined}>
                        {t('shifts.break.messages')}
                    </Line>
                    {next?.name ? <Line icon="pin">{next.dueBy ? t('shifts.break.nextDue', { place: next.name, time: formatClock(next.dueBy) }) : t('shifts.break.next', { place: next.name })}</Line> : null}
                </YStack>
            </ScrollView>

            <FootBar>
                <FootButton kind={done ? 'primary' : 'secondary'} label={done ? t('shifts.break.backToWork') : t('shifts.break.backEarly')} loading={pressed === 'back' || (isChanging && pressed !== 'offline')} onPress={pressed ? undefined : () => (done || counts ? void backToWork() : setAsking(true))} testID="break-back" />
                {pressed === 'offline' ? (
                    <YStack height={48} alignItems="center" justifyContent="center" accessibilityState={{ busy: true }} testID="break-offline">
                        <Spinner size="small" color={'$textSecondary' as never} />
                    </YStack>
                ) : (
                    <LinkButton onPress={pressed ? undefined : () => void goOffline()} testID="break-offline">
                        {t('shifts.break.goOffline')}
                    </LinkButton>
                )}
            </FootBar>

            <ShiftSheet visible={asking} onClose={() => setAsking(false)} dismissLabel={t('common.dismiss')} title={t('shifts.break.earlyTitle')} sub={split != null ? t('shifts.break.earlyBodySplit', { needed: Math.round(needed / 60), first: Math.round(split / 60), second: Math.round((needed - split) / 60) }) : t('shifts.break.earlyBody', { needed: Math.round(needed / 60) })} testID="break-early">
                <XStack gap={8}>
                    <ShiftButton kind="secondary" label={t('shifts.break.keepResting')} onPress={() => setAsking(false)} testID="break-early-keep" />
                    <ShiftButton label={t('shifts.break.backAnyway')} onPress={() => void backToWork()} testID="break-early-back" />
                </XStack>
            </ShiftSheet>
        </YStack>
    );
}

function Line({ icon, iconColor = 'textSecondary', value, first, children, testID }: { icon: 'tick' | 'phone' | 'chat' | 'pin'; iconColor?: string; value?: string; first?: boolean; children: string; testID?: string }) {
    return (
        <XStack alignItems="center" gap={12} minHeight={52} paddingVertical={8} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border" testID={testID}>
            <ShiftIcon name={icon} size={18} color={iconColor} />
            <Body flex={1} fontSize={14} lineHeight={19}>
                {children}
            </Body>
            {value ? (
                <Secondary fontSize={13} tabular>
                    {value}
                </Secondary>
            ) : null}
        </XStack>
    );
}

export default OnBreakScreen;
