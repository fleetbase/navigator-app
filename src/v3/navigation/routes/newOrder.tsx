/**
 * New order (screens/newOrder, design AU s222/s226/s227), in the Jobs stack.
 *
 * Entry points (s226), each shown only while the organisation lets drivers create orders
 * (`useCanCreateOrders`), and still offered without signal:
 *   - the + in the Jobs header;
 *   - "A new order" in Route's add menu: `openNewOrder(navigation, { from: 'route' })`;
 *   - the New order tile on Home.
 *
 * Route name `NewOrder`, params `{ from?: 'jobs' | 'route' | 'home', draftId?: string }`.
 * From another tab, `openNewOrder` navigates to the Orders tab with `initial: false`, so
 * Back from the form lands on Jobs.
 */
import type { Nav } from '../session';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { NewOrderScreen } from '../../screens/newOrder/NewOrderScreen';

export const NEW_ORDER_ROUTE = 'NewOrder';

export type NewOrderParams = { from?: 'jobs' | 'route' | 'home'; draftId?: string };

/** Opens the new order form from anywhere: the Orders tab's `NewOrder`, Jobs underneath. */
export function openNewOrder(navigation: Nav, params: NewOrderParams = {}): void {
    navigation.navigate('Orders', { screen: NEW_ORDER_ROUTE, params, initial: false });
}

/** Whether to offer a new order at all: only when the organisation allows it (s226 D). */
export function useCanCreateOrders(): boolean {
    return useNavigatorSettings().allowDriverCreateOrders === true;
}

export function NewOrderRoute({ route, navigation }: { route: { params?: NewOrderParams }; navigation: Nav }) {
    return (
        <NewOrderScreen
            draftId={route.params?.draftId}
            from={route.params?.from}
            onClose={() => navigation.goBack()}
            onOpenOrder={(orderId) => navigation.navigate('OrderDetail', { orderId })}
            onOpenStop={(manifestId, stopId) => navigation.navigate('StopDetail', { manifestId, stopId })}
            onMessageDispatch={() => navigation.navigate('Inbox', { screen: 'NewConversation', params: {}, initial: false })}
        />
    );
}

export default NewOrderRoute;
