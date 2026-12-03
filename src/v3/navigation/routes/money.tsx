/**
 * Money (round 3, section AP): cash to hand in at the depot, the receipts,
 * payouts, and the cash calculator on an order. Earnings itself is the
 * `Earnings` route in account.tsx.
 */
import CashHandInScreen from '../../screens/money/CashHandInScreen';
import CashHandInsScreen, { CashReceiptScreen } from '../../screens/money/CashHandInsScreen';
import PayoutsScreen from '../../screens/money/PayoutsScreen';
import CashCollectScreen from '../../screens/money/CashCollectScreen';
import JobPayScreen from '../../screens/money/JobPayScreen';
import { useCurrentOrganization, useOrderDispatchChannel } from '../../data';
import type { EarningsJob, EarningsTarget } from '../../data/money';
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

/* Job pay (s257): how one job's pay was worked out. "Something looks wrong?" opens the order's chat with dispatch, the pay lines typed in. */
export function JobPay({ route, navigation }: { route: { params?: { job?: EarningsJob; currency?: string | null; target?: EarningsTarget | null } }; navigation: Nav }) {
    const job = route.params?.job;
    const { open, isOpening } = useOrderDispatchChannel(job?.id);
    return (
        <JobPayScreen
            job={job}
            currency={route.params?.currency}
            target={route.params?.target}
            onBack={navigation.goBack}
            onOpenOrder={openOrder(navigation)}
            messaging={isOpening}
            onMessageDispatch={(text) => {
                void open().then((channel) => {
                    if (channel) navigation.navigate('Inbox', { screen: 'Conversation', params: { channel, channelId: channel.id, text }, initial: false });
                    else navigation.navigate('Inbox', {});
                });
            }}
        />
    );
}
