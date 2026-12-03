/**
 * A chat card that swipes left to reveal one action (design s268): "Hide" on the
 * list and in Finished orders, "Show" among the hidden chats. A full swipe does it;
 * a part swipe leaves the button showing to tap.
 */
import { useRef, type ReactNode } from 'react';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { haptic } from '../../ui/haptics';
import { CARD_RADIUS } from '../../onboarding/AuthScaffold';
import { ChatIcon } from './icons';

export function SwipeAction({ label, tone, onAction, children, testID }: { label: string; tone: 'danger' | 'brand'; onAction: () => void; children: ReactNode; testID?: string }) {
    const theme = useTheme();
    const swipe = useRef<SwipeableMethods | null>(null);
    const act = () => {
        haptic('light');
        swipe.current?.close();
        onAction();
    };
    return (
        <ReanimatedSwipeable
            ref={swipe}
            friction={1.6}
            rightThreshold={56}
            overshootRight={false}
            onSwipeableOpen={(direction) => {
                if (direction === 'left' || direction === 'right') act();
            }}
            renderRightActions={() => (
                <YStack
                    width={96}
                    marginLeft={8}
                    borderRadius={CARD_RADIUS}
                    alignItems="center"
                    justifyContent="center"
                    gap={6}
                    backgroundColor={tone === 'danger' ? '$dangerFill' : '$primaryFill'}
                    onPress={act}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    testID={testID}
                >
                    <ChatIcon name={tone === 'danger' ? 'close' : 'back'} size={18} color={(tone === 'danger' ? theme.danger?.val : theme.primary?.val) as string} />
                    <Body fontSize={14} lineHeight={18} fontWeight="800" tone={tone}>
                        {label}
                    </Body>
                </YStack>
            )}
        >
            {children}
        </ReanimatedSwipeable>
    );
}

export default SwipeAction;
