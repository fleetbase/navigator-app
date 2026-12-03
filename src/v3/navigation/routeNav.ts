/**
 * Opening Jobs › Route from outside a screen: a tapped "Dispatch changed your route" push,
 * the same row in Notifications, or dispatch's answer to a change the driver proposed.
 */
import { navigateWhenReady, navigationRef } from './navigationRef';

export function openRoute(): void {
    navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'OrdersHome', params: { mode: 'route' } }), 'Orders');
}
