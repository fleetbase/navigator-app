/**
 * A message from dispatch to the driver (FleetOps DriverMessage).
 *
 * It arrives as a `driver.message` socket event and as a `driver_message` push.
 * With the app open a banner comes down (the same banner the issue updates
 * use); tapping it, or tapping the push, opens a sheet with the whole message.
 * There is no notifications list yet, so the sheet is where the message is read.
 *
 * While the driver is driving, the banner waits until they have stopped; a
 * tapped push opens at once, because the driver asked for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { SheetModal } from '../ui/SheetModal';
import { InboxIcon } from '../ui/Icon';
import { useColor } from './me/parts';
import { useTranslation } from '../i18n/useTranslation';
import { useLatestDispatchMessage, type DispatchMessage } from '../realtime/driverSignals';
import { RoundIconButton } from './me/issueParts';
import { useIsDriving } from './IssueUpdateSheet';
import { useShade } from '../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

function MessageBanner({ message, onPress, onGone, t }: { message: DispatchMessage; onPress: () => void; onGone: () => void; t: T }) {
    const shade = useShade();
    const insets = useSafeAreaInsets();
    const onPrimary = useColor('onPrimary');
    const drop = useRef(new Animated.Value(0)).current;
    const title = message.title || t('dispatchMessage.title');
    useEffect(() => {
        Animated.timing(drop, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        AccessibilityInfo.announceForAccessibility(`${title}. ${message.body}`);
        const timer = setTimeout(onGone, 7000);
        return () => clearTimeout(timer);
    }, [drop, title, message.body, onGone]);
    return (
        <Animated.View
            pointerEvents="box-none"
            style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 4, opacity: drop, transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }] }}
        >
            <XStack
                gap={12}
                paddingVertical={12}
                paddingHorizontal={14}
                borderRadius={20}
                backgroundColor="$surfaceRaised"
                borderWidth={1}
                borderColor="$border"
                shadowColor="$shadowColor"
                shadowOpacity={shade(0.5)}
                shadowRadius={14}
                shadowOffset={{ width: 0, height: 12 }}
                elevationAndroid={8}
                onPress={onPress}
                pressStyle={{ opacity: 0.85 }}
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${message.body}`}
                testID="dispatch-message-banner"
            >
                <YStack width={36} height={36} borderRadius={10} backgroundColor="$primary" alignItems="center" justifyContent="center" flexShrink={0}>
                    <InboxIcon size={18} color={onPrimary} />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={14} lineHeight={18} fontWeight="800" numberOfLines={1}>
                        {title}
                    </Body>
                    <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={2}>
                        {message.body}
                    </Body>
                </YStack>
                <Body fontSize={12} lineHeight={16} tone="secondary">
                    {t('dispatchMessage.now')}
                </Body>
            </XStack>
        </Animated.View>
    );
}

function MessageSheet({ message, onClose, t }: { message: DispatchMessage; onClose: () => void; t: T }) {
    const insets = useSafeAreaInsets();
    return (
        <YStack paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 12} gap={12} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$surface" borderTopWidth={1} borderColor="$border" testID="dispatch-message-sheet">
            <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} />
            <XStack alignItems="center" justifyContent="space-between" gap={12}>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={22} lineHeight={28} fontWeight="800" letterSpacing={-0.44} accessibilityRole="header" numberOfLines={2}>
                        {message.title || t('dispatchMessage.title')}
                    </Body>
                    {message.sentBy ? (
                        <Body fontSize={14} lineHeight={19} tone="secondary" numberOfLines={1}>
                            {t('dispatchMessage.from', { name: message.sentBy })}
                        </Body>
                    ) : null}
                </YStack>
                <RoundIconButton icon="close" label={t('common.close')} onPress={onClose} testID="dispatch-message-close" />
            </XStack>
            {message.body ? (
                <YStack paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surfaceRaised" testID="dispatch-message-body">
                    <Body fontSize={16} lineHeight={22} selectable>
                        {message.body}
                    </Body>
                </YStack>
            ) : null}
            <XStack height={60} marginTop={4} alignItems="center" justifyContent="center" borderRadius={16} backgroundColor="$primary" onPress={onClose} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" testID="dispatch-message-ok">
                <Body fontSize={18} lineHeight={23} fontWeight="800" color="$onPrimary">
                    {t('dispatchMessage.gotIt')}
                </Body>
            </XStack>
        </YStack>
    );
}

export function DispatchMessageHost() {
    const { t } = useTranslation();
    const signal = useLatestDispatchMessage();
    const driving = useIsDriving();
    const [banner, setBanner] = useState<DispatchMessage | null>(null);
    const [held, setHeld] = useState<DispatchMessage | null>(null);
    const [sheet, setSheet] = useState<DispatchMessage | null>(null);
    const handled = useRef(0);

    useEffect(() => {
        if (!signal || signal.at === handled.current) return;
        handled.current = signal.at;
        if (signal.opened) {
            setBanner(null);
            setHeld(null);
            setSheet(signal);
        } else if (driving) {
            setHeld(signal);
        } else {
            setBanner(signal);
        }
    }, [signal, driving]);

    useEffect(() => {
        if (!driving && held) {
            setBanner(held);
            setHeld(null);
        }
    }, [driving, held]);

    const closeBanner = useCallback(() => setBanner(null), []);

    return (
        <>
            {banner && !sheet ? (
                <MessageBanner
                    message={banner}
                    t={t}
                    onPress={() => {
                        setSheet(banner);
                        setBanner(null);
                    }}
                    onGone={closeBanner}
                />
            ) : null}
            <SheetModal visible={!!sheet} onClose={() => setSheet(null)} dismissLabel={t('common.dismiss')} testID="dispatch-message">
                {sheet ? <MessageSheet message={sheet} onClose={() => setSheet(null)} t={t} /> : null}
            </SheetModal>
        </>
    );
}

export default DispatchMessageHost;
