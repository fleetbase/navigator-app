/**
 * Opening the shift screens from outside a screen: a started break, a tapped
 * shift push. The On break screen lives on the Home stack (it is reached from
 * Home's Take a break, and Back to work lands on Home); My shifts and My hours
 * under Me.
 */
import { navigateWhenReady, navigationRef } from './navigationRef';

export function openOnBreak(): void {
    navigateWhenReady(() => navigationRef.navigate('Today', { screen: 'OnBreak', initial: false }), 'Today');
}

/** My shifts, opened on a shift dispatch changed when one is named. */
export function openMyShifts(shiftId?: string): void {
    navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'MyShifts', params: shiftId ? { shiftId } : {}, initial: false }), 'Account');
}

export function openHours(): void {
    navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'Hours', initial: false }), 'Account');
}
