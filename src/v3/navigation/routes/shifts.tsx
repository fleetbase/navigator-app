/**
 * Shifts, availability, breaks and hours (design AJ): My shifts and My hours
 * under Me, and On break over Home. Each draws its own header.
 */
import { useCallback } from 'react';
import MyShiftsScreen from '../../screens/shifts/MyShiftsScreen';
import HoursScreen from '../../screens/shifts/HoursScreen';
import OnBreakScreen from '../../screens/shifts/OnBreakScreen';
import { openHome } from '../navigationRef';
import { openOnBreak } from '../shiftNav';
import { useDriverId, useFocusCount, type Nav } from '../session';

export function MyShifts({ navigation, route }: { navigation: Nav; route?: { params?: { shiftId?: string } } }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return (
        <MyShiftsScreen
            driverId={driverId}
            reloadToken={reloadToken}
            shiftId={route?.params?.shiftId}
            onBack={() => navigation.goBack()}
            onMessageDispatch={() => navigation.navigate('Inbox', { screen: 'NewConversation', initial: false })}
        />
    );
}

export function Hours({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return <HoursScreen driverId={driverId} reloadToken={reloadToken} onBack={() => navigation.goBack()} onOpenBreak={openOnBreak} />;
}

export function OnBreak({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    // Back to work, or the break ended elsewhere: Home, with the break screen gone from under it.
    const done = useCallback(() => {
        // Only when there is something under it: a break screen opened on its own has nothing to pop to.
        if (navigation.canGoBack?.()) {
            if (navigation.popToTop) navigation.popToTop();
            else navigation.goBack();
        }
        openHome();
    }, [navigation]);
    return <OnBreakScreen driverId={driverId} onDone={done} />;
}
