/**
 * Jobs: the work order an order's step raises (design round 3, s202–s204).
 *
 *   WorkOrderStep    the step, filled in from the check (A), and the confirm after the failed-check sheet (B)
 *   WorkOrderChoice  the failed-check sheet itself (B), over the screen it was opened from
 *   WorkOrder        the work order on the order, with its track (C)
 *
 * Registered in the Jobs stack, where the order and its inspection screens are.
 */
import { useCallback, useEffect, useState } from 'react';
import { YStack } from 'tamagui';
import WorkOrderStepScreen, { type WorkOrderStepMode } from '../../screens/workOrder/WorkOrderStepScreen';
import WorkOrderScreen from '../../screens/workOrder/WorkOrderScreen';
import WorkOrderChoiceSheet from '../../screens/workOrder/WorkOrderChoiceSheet';
import { openFailedDelivery } from '../../screens/workOrder/handoff';
import { openPhotoCamera } from '../../screens/camera/session';
import { useOrderDispatchChannel } from '../../data';
import { stepAnswerFor } from '../../data/workOrderSteps';
import { useAssignedVehicle, useFocusCount, useLeaveWhenRemoved, type Nav } from '../session';

type Params = { orderId?: string; activityCode?: string; mode?: WorkOrderStepMode };

/** Back down the stack to a screen already in it (react-navigation 7's `popTo`). */
function backTo(navigation: Nav, name: string, params: object) {
    const nav = navigation as Nav & { popTo?: (name: string, params?: object) => void };
    if (nav.popTo) nav.popTo(name, params);
    else nav.navigate(name, params);
}

/** In place of this screen: the work order opens where the form was, so back from it is the order. */
function replaceWith(navigation: Nav, name: string, params: object) {
    const nav = navigation as Nav & { replace?: (name: string, params?: object) => void };
    if (nav.replace) nav.replace(name, params);
    else nav.navigate(name, params);
}

export function WorkOrderStep({ route, navigation }: { route: { params?: Params }; navigation: Nav }) {
    const { orderId = '', activityCode = '', mode = 'step' } = route.params ?? {};
    useLeaveWhenRemoved(orderId, navigation);
    const { vehicleId, vehicleName, vehiclePlate } = useAssignedVehicle();
    return (
        <WorkOrderStepScreen
            orderId={orderId}
            activityCode={activityCode}
            mode={mode}
            vehicleId={vehicleId}
            vehicleName={vehicleName}
            vehiclePlate={vehiclePlate}
            onBack={() => navigation.goBack()}
            // The photo camera, full screen, over the form (navigation/routes/camera).
            onOpenCamera={(options, onDone) => openPhotoCamera(navigation, { options, onDone })}
            onRaised={() => replaceWith(navigation, 'WorkOrder', { orderId, activityCode })}
            // Raised; the waypoint stops here and goes to Can't deliver with "unsafe" picked.
            onStopped={() => openFailedDelivery(navigation as never, { orderId, reason: 'unsafe', workOrder: stepAnswerFor(orderId, activityCode)?.step?.work_order?.id })}
            // Skipped with a reason, or fixed on site: the order takes the step by itself once.
            onAnswered={() => backTo(navigation, 'OrderDetail', { orderId })}
        />
    );
}

export function WorkOrder({ route, navigation }: { route: { params?: Params }; navigation: Nav }) {
    const { orderId = '', activityCode = '' } = route.params ?? {};
    useLeaveWhenRemoved(orderId, navigation);
    const reloadToken = useFocusCount();
    const { open, isOpening } = useOrderDispatchChannel(orderId);
    const message = useCallback(() => {
        void open().then((channel) => {
            if (channel) navigation.navigate('Inbox', { screen: 'Conversation', params: { channel, channelId: channel.id }, initial: false });
            else navigation.navigate('Inbox', { screen: 'NewConversation', initial: false });
        });
    }, [open, navigation]);
    const workOrder = stepAnswerFor(orderId, activityCode)?.step?.work_order?.id;
    return (
        <WorkOrderScreen
            orderId={orderId}
            activityCode={activityCode}
            reloadToken={reloadToken}
            onBack={() => backTo(navigation, 'OrderDetail', { orderId })}
            onMessage={message}
            messageBusy={isOpening}
            // Back to the order, which takes the step by itself once it may.
            onNext={() => backTo(navigation, 'OrderDetail', { orderId })}
            onLeaveAndComeBack={() => openFailedDelivery(navigation as never, { orderId, outcome: 'try_later', workOrder })}
            onCantDeliver={() => openFailedDelivery(navigation as never, { orderId, workOrder })}
        />
    );
}

/**
 * The failed-check sheet, as a screen of its own over whatever opened it
 * (registered as a transparent modal): the inspection's review once the check
 * is sent, or the order when the step is pressed again.
 */
export function WorkOrderChoice({ route, navigation }: { route: { params?: Params }; navigation: Nav }) {
    const { orderId = '', activityCode = '' } = route.params ?? {};
    useLeaveWhenRemoved(orderId, navigation);
    const { vehicleName, vehiclePlate } = useAssignedVehicle();
    const [visible, setVisible] = useState(false);
    // Rises once the screen is there, so the sheet slides over the dimmed screen rather than with it.
    useEffect(() => {
        const timer = setTimeout(() => setVisible(true), 16);
        return () => clearTimeout(timer);
    }, []);
    const close = useCallback(
        (after?: () => void) => {
            setVisible(false);
            setTimeout(after ?? (() => backTo(navigation, 'OrderDetail', { orderId })), 200);
        },
        [navigation, orderId]
    );
    return (
        <YStack flex={1} backgroundColor="transparent" testID="work-order-choice-route">
            <WorkOrderChoiceSheet
                visible={visible}
                orderId={orderId}
                activityCode={activityCode}
                vehicleName={vehicleName}
                vehiclePlate={vehiclePlate}
                onClose={() => close()}
                onChoose={(answer) =>
                    close(() => replaceWith(navigation, 'WorkOrderStep', { orderId, activityCode, mode: answer === 'stop' ? 'stop' : answer === 'fixed_on_site' ? 'fixed' : 'carry_on' }))
                }
            />
        </YStack>
    );
}
