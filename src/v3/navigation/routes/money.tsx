/**
 * Money (round 3, section AP): cash to hand in at the depot, the receipts,
 * payouts, and the cash calculator on an order. Earnings itself is the
 * `Earnings` route in account.tsx.
 */
import CashHandInScreen from '../../screens/money/CashHandInScreen';
import CashHandInsScreen, { CashReceiptScreen } from '../../screens/money/CashHandInsScreen';
import PayoutsScreen from '../../screens/money/PayoutsScreen';
import CashCollectScreen from '../../screens/money/CashCollectScreen';
import { useCurrentOrganization } from '../../data';
import { useDriverId, useFocusCount, type Nav } from '../session';

const openOrder = (navigation: Nav) => (orderId: string) => navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId }, initial: false });

export function CashHandIn({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return <CashHandInScreen driverId={driverId} reloadToken={reloadToken} onBack={navigation.goBack} onOpenHandIns={() => navigation.navigate('CashHandIns')} onOpenOrder={openOrder(navigation)} />;
}

export function CashHandIns({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return <CashHandInsScreen driverId={driverId} reloadToken={reloadToken} onBack={navigation.goBack} onOpen={(handoverId) => navigation.navigate('CashReceipt', { handoverId })} />;
}

export function CashReceipt({ route, navigation }: { route: { params?: { handoverId?: string } }; navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    return <CashReceiptScreen driverId={driverId} handoverId={route.params?.handoverId} reloadToken={reloadToken} onBack={navigation.goBack} />;
}

export function Payouts({ navigation }: { navigation: Nav }) {
    const driverId = useDriverId();
    const reloadToken = useFocusCount();
    const { organization } = useCurrentOrganization(reloadToken);
    return <PayoutsScreen driverId={driverId} reloadToken={reloadToken} organizationName={organization?.name} onBack={navigation.goBack} onMessageDispatch={() => navigation.navigate('Inbox')} />;
}

export function CashCollect({ route, navigation }: { route: { params?: { orderId?: string } }; navigation: Nav }) {
    const driverId = useDriverId();
    return (
        <CashCollectScreen
            orderId={route.params?.orderId}
            driverId={driverId}
            onBack={navigation.goBack}
            onDone={navigation.goBack}
            // They can't pay: back to the order, and on to Can't deliver (failed delivery) for it.
            onCantPay={() => {
                navigation.goBack();
                navigation.navigate('FailedDelivery', { orderId: route.params?.orderId });
            }}
        />
    );
}
