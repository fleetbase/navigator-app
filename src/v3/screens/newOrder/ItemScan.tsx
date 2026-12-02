/**
 * Scan an item onto a new order: the app's one camera scanner (the ported QrCodeScanner)
 * under the app's scanner overlay, as an item's own scan is drawn (screens/item). A code
 * read becomes an item, its barcode kept in full; the scanner stays open for the next.
 */
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { ScannerOverlay, type ScanFeedback } from '../../ui/Scanner';
import { NewOrderIcon } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;

// Loaded only when the scanner opens: VisionCamera initialises its native module at import.
const lazyScanner = () => require('../../../components/QrCodeScanner').QrCodeScanner as React.ComponentType<{ onScan: (code: { value?: string } | string) => void; scanCooldown?: number; frame?: boolean }>;

export function ItemScan({ onCode, onClose, count, t }: { onCode: (code: string) => void; onClose: () => void; count: number; t: T }) {
    const insets = useSafeAreaInsets();
    const Scanner = useRef(lazyScanner()).current;
    const [feedback, setFeedback] = useState<ScanFeedback>('idle');
    const [lastCode, setLastCode] = useState<string | undefined>();
    const recent = useRef<{ code: string; at: number } | null>(null);

    const onScan = useCallback(
        (raw: { value?: string } | string) => {
            const code = (typeof raw === 'string' ? raw : raw?.value ?? '').trim();
            if (!code) return;
            const now = Date.now();
            if (recent.current && recent.current.code === code && now - recent.current.at < 2500) return;
            recent.current = { code, at: now };
            setLastCode(code);
            setFeedback('accepted');
            onCode(code);
            setTimeout(() => setFeedback('idle'), 900);
        },
        [onCode]
    );

    return (
        <View style={[StyleSheet.absoluteFill, styles.picture]} testID="new-order-item-scan">
            <View style={StyleSheet.absoluteFill}>
                <Scanner onScan={onScan} frame={false} scanCooldown={1500} />
            </View>
            <YStack flex={1} paddingTop={Math.max(insets.top, 16)} paddingBottom={Math.max(insets.bottom, 16)} pointerEvents="box-none">
                <XStack alignItems="center" gap={12} paddingHorizontal={16} pointerEvents="box-none">
                    <YStack width={48} height={48} borderRadius={24} alignItems="center" justifyContent="center" backgroundColor="rgba(0,0,0,0.55)" onPress={onClose} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('newOrder.items.scanDone')} testID="new-order-item-scan-close">
                        <NewOrderIcon name="close" size={18} color="#FFFFFF" strokeWidth={2.6} />
                    </YStack>
                    <Body flex={1} fontSize={17} lineHeight={22} fontWeight="800" color="#FFFFFF">
                        {t('newOrder.items.scanTitle')}
                    </Body>
                </XStack>
                <YStack flex={1} pointerEvents="none">
                    <ScannerOverlay scanned={count} expected={Math.max(count, 1)} feedback={feedback} lastCode={lastCode} hint={t('newOrder.items.scanHint')} />
                </YStack>
            </YStack>
        </View>
    );
}

const styles = StyleSheet.create({ picture: { backgroundColor: '#000000' } });

export default ItemScan;
