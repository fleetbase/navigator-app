/**
 * The root navigator, for the few things that navigate from outside a screen.
 *
 * A tapped push arrives through a listener, not a screen, and may arrive
 * before the container has mounted (the app was opened *by* the push). The
 * navigation is held until the container reports ready rather than dropped.
 */
import { createNavigationContainerRef, type ParamListBase } from '@react-navigation/native';

export const navigationRef = createNavigationContainerRef<ParamListBase>();

let pending: { go: () => void; tab?: string } | null = null;

/** Pass as `tab` when any of the driver's tabs will do (the home tab varies by build). */
const ANY_TAB = '*';
const CORE_TAB_NAMES = ['Today', 'Route', 'Orders', 'Inbox', 'Account'];

/**
 * Whether the driver's tabs are what the container is showing. The container
 * is ready from the sign-in screens on, but a tab route only exists once the
 * driver's tabs have mounted (signed in, onboarding done); navigating to one
 * before then is dropped by React Navigation with a warning.
 */
function canReach(tab?: string): boolean {
    if (!navigationRef.isReady()) return false;
    if (!tab) return true;
    try {
        const names = navigationRef.getRootState()?.routeNames ?? [];
        return tab === ANY_TAB ? names.some((name) => CORE_TAB_NAMES.includes(name)) : names.includes(tab);
    } catch {
        return false;
    }
}

/**
 * Runs `go` now if the navigator (and the tab it goes to, when given) is
 * there, otherwise holds it until `flushPendingNavigation`: the container's
 * `onReady`, and the driver's tabs mounting (`PushRouter`).
 */
export function navigateWhenReady(go: () => void, tab?: string): void {
    if (canReach(tab)) {
        go();
        return;
    }
    // Only the latest matters — a second tap supersedes the first.
    pending = { go, tab };
}

/** Hand to `NavigationContainer`'s `onReady`; also called once the driver's tabs mount. */
export function flushPendingNavigation(): void {
    if (!pending || !canReach(pending.tab)) return;
    const { go } = pending;
    pending = null;
    go();
}

/** Opens an order from anywhere, keeping the Orders list beneath it. */
export function openOrder(orderId: string): void {
    navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'OrderDetail', params: { orderId }, initial: false }), 'Orders');
}

export function openOrdersList(): void {
    navigateWhenReady(() => navigationRef.navigate('Orders', { screen: 'OrdersHome' }), 'Orders');
}

export function openConversation(channelId: string): void {
    navigateWhenReady(() => navigationRef.navigate('Inbox', { screen: 'Conversation', params: { channelId }, initial: false }), 'Inbox');
}

/** The driver's documents (Me → Documents), for a document dispatch has reviewed. */
export function openDocuments(): void {
    navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'Documents', initial: false }), 'Account');
}

/** The home tab: Today, or this build's first tab when Today is hidden. */
export function openHome(): void {
    navigateWhenReady(() => {
        const names = navigationRef.getRootState()?.routeNames ?? [];
        const home = names.includes('Today') ? 'Today' : names[0];
        if (home) navigationRef.navigate(home);
    }, ANY_TAB);
}
