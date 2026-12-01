/**
 * Can't deliver (screens/failed/FailedDeliveryScreen), in the Jobs stack: opened
 * from an order's "Can't deliver" and from a route stop's. Params: the order,
 * and on an order with several waypoints the one that failed (its place id).
 *
 * The map runs under the status bar, as the order's does. Its camera is the
 * full-screen photo camera of this stack (screens/camera/session), so the
 * sheet's state is still there when the photos come back.
 */
import { useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useShell } from '../DriverShell';
import { useDriverId, useLeaveWhenRemoved, type Nav } from '../session';
import { useOrderDispatchChannel } from '../../data';
import { openPhotoCamera } from '../../screens/camera/session';
import { FailedDeliveryScreen } from '../../screens/failed/FailedDeliveryScreen';

export const FAILED_DELIVERY_ROUTE = 'FailedDelivery';

export function FailedDeliveryRoute({ route, navigation }: { route: { params?: { orderId?: string; waypoint?: string; reason?: string; outcome?: string; workOrder?: string; source?: string } }; navigation: Nav }) {
    const orderId = String(route.params?.orderId ?? '');
    const driverId = useDriverId();
    useLeaveWhenRemoved(orderId, navigation);
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );
    // "Can't do that, reply": the order's chat with dispatch, started by the server when there is none.
    const { open } = useOrderDispatchChannel(orderId);
    const openChat = useCallback(() => {
        void open().then((channel) => {
            if (channel) navigation.navigate('Inbox', { screen: 'Conversation', params: { channel, channelId: channel.id }, initial: false });
        });
    }, [navigation, open]);

    return (
        <FailedDeliveryScreen
            orderId={orderId}
            waypoint={route.params?.waypoint}
            // From a work order raised on the order's step: the reason or outcome it implies, pre-picked, and the work order sent with the attempt.
            initialReason={route.params?.reason as never}
            initialOutcome={route.params?.outcome as never}
            workOrder={route.params?.workOrder}
            driverId={driverId ?? undefined}
            onClose={() => navigation.goBack()}
            onDone={() => navigation.goBack()}
            onOpenCamera={(options, onDone) => openPhotoCamera(navigation, { options, onDone })}
            onOpenChat={openChat}
        />
    );
}

export default FailedDeliveryRoute;
