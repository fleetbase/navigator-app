/**
 * The session's comings and goings, for s191 and s192:
 *   - links opened from outside (custom scheme or universal / app link) go
 *     straight there when signed in, or wait above the sign-in when not;
 *   - a push tapped while signed out waits the same way;
 *   - after signing in, the waiting link opens, or — the same driver signing
 *     back in after the server ended their session — the order they had open.
 */
import { useEffect, useRef } from 'react';
import { Linking } from 'react-native';
import { usePushSubscribe } from '../realtime/push';
import { openOrder } from '../navigation/navigationRef';
import { linkFromPush, openAppLink, parseAppLink, setPendingLink, takePendingLink } from '../links/appLinks';
import { clearSignOut, currentSignOut } from './signedOut';

export function SessionHost({ isAuthenticated, driverId }: { isAuthenticated: boolean; driverId?: string }) {
    const signedIn = useRef(isAuthenticated);
    signedIn.current = isAuthenticated;

    useEffect(() => {
        const take = (url?: string | null) => {
            const link = parseAppLink(url);
            if (!link) return;
            if (signedIn.current) openAppLink(link);
            else setPendingLink(link);
        };
        void Linking.getInitialURL().then(take).catch(() => undefined);
        const subscription = Linking.addEventListener('url', ({ url }) => take(url));
        return () => subscription.remove();
    }, []);

    const subscribe = usePushSubscribe();
    useEffect(() => {
        if (isAuthenticated || !subscribe) return undefined;
        return subscribe((notification, action) => {
            if (action !== 'opened') return;
            const link = linkFromPush(notification);
            if (link) setPendingLink(link);
        });
    }, [isAuthenticated, subscribe]);

    useEffect(() => {
        if (!isAuthenticated || !driverId) return;
        const link = takePendingLink();
        const notice = currentSignOut();
        if (link) openAppLink(link);
        else if (notice?.orderId && notice.driverId === driverId) openOrder(notice.orderId);
        if (notice) clearSignOut();
    }, [isAuthenticated, driverId]);

    return null;
}

export default SessionHost;
