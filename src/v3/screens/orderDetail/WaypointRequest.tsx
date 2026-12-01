/**
 * "Ask to add a waypoint" on an order (route optimisation phase 3), shown only when the
 * organisation turned on allowDriverAddOrderWaypoints. No mockup draws it: the entry is
 * the order sheet's Report an issue button beside it, and the sheet is the Add a stop
 * sheet's frame and place picker with a note. It never changes the order: dispatch
 * decides, and the sheet says "Sent to dispatch".
 */
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { Button } from '../../ui/Button';
import { useTranslation } from '../../i18n/useTranslation';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { useWaypointRequest, type StopPlace } from '../../data/useRouteStops';
import { useSync } from '../../shell';
import { useSettings } from '../../settings';
import { FuelSheet } from '../fuel/parts';
import { PlacePicker } from '../jobs/AddStopSheet';
import { KindIcon } from '../jobs/StopKinds';

export function WaypointRequestButton({ orderId, finished }: { orderId: string; finished?: boolean }) {
    const { t } = useTranslation();
    const theme = useTheme();
    const { allowDriverAddOrderWaypoints } = useNavigatorSettings();
    const [open, setOpen] = useState(false);
    if (allowDriverAddOrderWaypoints !== true || finished) return null;
    return (
        <>
            <XStack height={48} gap={8} alignItems="center" justifyContent="center" borderRadius={14} borderWidth={1} borderColor="$border" onPress={() => setOpen(true)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="order-ask-waypoint">
                <KindIcon name="custom" size={16} color={theme.primary?.val as string} />
                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                    {t('routeStops.request.action')}
                </Body>
            </XStack>
            <WaypointRequestSheet visible={open} onClose={() => setOpen(false)} orderId={orderId} />
        </>
    );
}

function WaypointRequestSheet({ visible, onClose, orderId }: { visible: boolean; onClose: () => void; orderId: string }) {
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const { units } = useSettings();
    const { send, isSending } = useWaypointRequest(orderId);
    const [place, setPlace] = useState<StopPlace | null>(null);
    const [note, setNote] = useState('');
    const [result, setResult] = useState<'sent' | 'queued' | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!visible) return;
        setPlace(null);
        setNote('');
        setResult(null);
        setError(null);
    }, [visible]);

    const submit = async () => {
        if (!place) return;
        setError(null);
        const outcome = await send(place, note);
        if (outcome === 'sent' || outcome === 'queued') setResult(outcome);
        else setError(outcome === 'refused' ? t('routeStops.request.refused') : t('routeStops.request.failed'));
    };

    const title = result === 'sent' ? t('routeStops.request.sentTitle') : result === 'queued' ? t('routeStops.savedOnPhone') : t('routeStops.request.title');
    const body = result === 'sent' ? t('routeStops.request.sentBody') : result === 'queued' ? t('routeStops.request.queuedBody') : t('routeStops.request.body');

    return (
        <FuelSheet visible={visible} onClose={onClose} title={title} body={body} t={t} testID="waypoint-request-sheet">
            {result ? (
                <Button onPress={onClose} testID="waypoint-request-done">
                    {t('common.done')}
                </Button>
            ) : (
                <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                    <YStack gap={14}>
                        <PlacePicker question={t('routeStops.request.where')} icon="custom" place={place} onPlace={setPlace} isOnline={isOnline} visible={visible} units={units} t={t} />
                        <Field value={note} onChangeText={setNote} placeholder={t('routeStops.request.notePlaceholder')} multiline autoCapitalize="sentences" testID="waypoint-request-note" />
                        {error ? (
                            <Body fontSize={14} lineHeight={18} fontWeight="700" tone="danger" testID="waypoint-request-error">
                                {error}
                            </Body>
                        ) : null}
                        <Button onPress={() => void submit()} disabled={!place} loading={isSending} testID="waypoint-request-send">
                            {t('routeStops.request.send')}
                        </Button>
                    </YStack>
                </KeyboardAvoidingView>
            )}
        </FuelSheet>
    );
}

export default WaypointRequestButton;
