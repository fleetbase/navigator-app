/**
 * The status-bar space a screen puts above its first row.
 *
 * Screens that scroll (a list, a menu, a form) draw up to the very top of the
 * display, so their content passes under the status bar as the driver scrolls,
 * instead of being cut off at an opaque band the shell used to draw there. The
 * space this returns goes inside what scrolls (`contentContainerStyle`'s
 * `paddingTop`), or on a header that stays put.
 *
 * Asks the shell for this while the screen is in front, and lets go on blur. It
 * is 0 while the shell itself pads, which it does when the signal strip has
 * something to show above the screen.
 */
import { useContext, useEffect } from 'react';
import { NavigationContext } from '@react-navigation/native';
import { useShell } from './shellContext';

export function useTopInset(): number {
    const { setInsetTop, topInset } = useShell();
    const navigation = useContext(NavigationContext);
    useEffect(() => {
        let on = false;
        const set = (next: boolean) => {
            if (next !== on) {
                on = next;
                setInsetTop(next);
            }
        };
        if (!navigation) {
            set(true);
            return () => set(false);
        }
        if (navigation.isFocused()) set(true);
        const offFocus = navigation.addListener('focus', () => set(true));
        const offBlur = navigation.addListener('blur', () => set(false));
        return () => {
            offFocus();
            offBlur();
            set(false);
        };
    }, [navigation, setInsetTop]);
    return topInset;
}

export default useTopInset;
