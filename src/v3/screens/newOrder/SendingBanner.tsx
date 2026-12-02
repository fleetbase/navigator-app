/**
 * "Sending 2 orders you made offline · 1 of 2" (s227 C): while signal is back and the
 * queue is sending new orders saved on the phone. Mounted on Jobs; it also lets go of each
 * draft once its order has been sent (useQueuedOrders).
 */
import { Spinner, XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { useQueuedOrders } from './useNewOrder';

export function NewOrderSendingBanner({ marginHorizontal, marginTop, testID = 'new-order-sending' }: { marginHorizontal?: number; marginTop?: number; testID?: string }) {
    const { t } = useTranslation();
    const { sending, index, total } = useQueuedOrders();
    if (!sending || total < 1) return null;
    return (
        <XStack marginHorizontal={marginHorizontal} marginTop={marginTop} alignItems="center" gap={10} padding={12} borderRadius={14} backgroundColor="$primaryFill" borderWidth={1} borderColor="$primaryBorder" accessibilityRole="progressbar" accessibilityLiveRegion="polite" testID={testID}>
            <Spin />
            <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700">
                {t('newOrder.states.sending.title', { count: total })}
            </Body>
            <Body fontSize={13} lineHeight={17} tone="brand" tabular>
                {t('newOrder.states.sending.progress', { index, total })}
            </Body>
        </XStack>
    );
}

/** The app's spinner, at the board's 18. */
function Spin() {
    return (
        <YStack width={18} height={18} alignItems="center" justifyContent="center">
            <Spinner size="small" color="$primary" />
        </YStack>
    );
}

export default NewOrderSendingBanner;
