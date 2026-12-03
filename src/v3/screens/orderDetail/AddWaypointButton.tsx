/**
 * "Add a waypoint" on an order (s246): under the order's waypoints, beside Report an issue.
 * Shown only when the organisation lets drivers add waypoints to orders, and never on a
 * finished order; on an order dispatch locked it reads "Ask dispatch". It opens the one
 * modal (AddWaypointModal) in its two-step form, over the order, with the day's route for
 * the gaps' prices; what happened shows as Route's toast over the screen, with Undo or
 * Withdraw.
 */
import { useEffect, useMemo, useState } from 'react';
import { Portal } from '@gorhom/portal';
import { XStack, useTheme } from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Body } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { useAllManifests } from '../../data/useManifests';
import { manifestStore, type ManifestStopRecord } from '../../data/manifestStore';
import { isStopDone } from '../../data/routeGeo';
import { useRemoveStop } from '../../data/useRouteStops';
import { useWithdrawRequest } from '../../data/useAddWaypoint';
import { useSync } from '../../shell';
import { useSettings } from '../../settings';
import { Glyph } from '../jobs/parts';
import { AddWaypointModal, type AddWaypointResult } from '../jobs/AddWaypointModal';
import { LineGlyph, WaypointToast } from '../jobs/addWaypointParts';

export function AddWaypointButton({ orderId, finished }: { orderId: string; finished?: boolean }) {
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { allowDriverAddOrderWaypoints } = useNavigatorSettings();
    const { isOnline } = useSync();
    const { units } = useSettings();
    const manifests = useAllManifests();
    const [open, setOpen] = useState(false);
    const [toast, setToast] = useState<AddWaypointResult | null>(null);

    // The open route that holds this order: its stops are the day the gaps are priced in.
    const manifest = useMemo(() => manifests.find((m) => m.status !== 'cancelled' && m.status !== 'completed' && (m.stops ?? []).some((s) => s.order?.id === orderId)) ?? null, [manifests, orderId]);
    const stops = useMemo<ManifestStopRecord[]>(() => manifest?.stops ?? [], [manifest]);
    const locked = stops.some((s) => s.order?.id === orderId && !isStopDone(s) && s.locked && (s as { locked_by?: string }).locked_by === 'dispatch');
    const { remove } = useRemoveStop(manifest?.id);
    const { withdraw } = useWithdrawRequest();

    useEffect(() => {
        if (!toast) return undefined;
        const id = setTimeout(() => setToast(null), 10_000);
        return () => clearTimeout(id);
    }, [toast]);

    if (allowDriverAddOrderWaypoints !== true || finished) return null;

    const undo = async () => {
        const current = toast;
        setToast(null);
        if (current?.withdraw) {
            await withdraw(current.withdraw.manifestId, current.withdraw.requestId);
            return;
        }
        const stop = current?.stopId && manifest ? manifestStore.get(manifest.id)?.stops?.find((s) => s.id === current.stopId) : undefined;
        if (stop) await remove(stop);
    };

    return (
        <>
            <XStack flex={1} height={48} gap={8} alignItems="center" justifyContent="center" borderRadius={14} borderWidth={1.5} borderColor="$primary" backgroundColor="$primaryFill" onPress={() => setOpen(true)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="order-add-waypoint">
                {locked ? <Glyph name="clock" size={16} color={theme.textPrimary?.val as string} /> : <LineGlyph name="plus" color={theme.textPrimary?.val as string} />}
                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                    {locked ? t('addWaypoint.askDispatch') : t('addWaypoint.entry')}
                </Body>
            </XStack>
            <AddWaypointModal
                visible={open}
                onClose={() => setOpen(false)}
                orderId={orderId}
                manifest={manifest}
                stops={stops}
                isOnline={isOnline}
                units={units}
                onDone={(result) => {
                    setOpen(false);
                    setToast(result);
                }}
            />
            {toast ? (
                <Portal hostName="MainPortal">
                    <WaypointToast
                        icon={toast.kind === 'asked' ? 'clock' : 'check'}
                        title={toast.title}
                        line={toast.line}
                        action={toast.kind === 'added' && toast.stopId ? t('addWaypoint.undo') : toast.kind === 'asked' && toast.withdraw?.requestId ? t('addWaypoint.withdraw') : undefined}
                        onAction={() => void undo()}
                        bottom={Math.max(insets.bottom, 16) + 96}
                    />
                </Portal>
            ) : null}
        </>
    );
}

export default AddWaypointButton;
