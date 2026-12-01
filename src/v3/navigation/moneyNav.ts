/**
 * Opening the money screens from outside a screen: a tapped push saying the
 * depot confirmed a cash hand-over opens its receipt, under Me.
 */
import { navigateWhenReady, navigationRef } from './navigationRef';

export function openCashReceipt(handoverId?: string): void {
    navigateWhenReady(() => navigationRef.navigate('Account', handoverId ? { screen: 'CashReceipt', params: { handoverId }, initial: false } : { screen: 'CashHandIns', initial: false }), 'Account');
}
