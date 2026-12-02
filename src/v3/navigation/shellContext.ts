/**
 * The shell's context, apart from DriverShell itself: DriverShell imports the
 * tab graph, the tab graph imports every screen, and a screen that reads the
 * shell (useTopInset, the dashboard) would otherwise import DriverShell back, a
 * cycle that left the extension registry half-initialised when a screen module
 * was the first to load.
 */
import { createContext, useContext } from 'react';

/**
 * What the shell knows that a screen may show: whose work this is, and how to
 * open the duty sheet. Round 3 has no shared header row; each screen draws its
 * own, and the dashboard carries the duty control.
 */
export interface ShellValue {
    organizationName: string;
    /** The driver's name, when known. */
    driverName?: string;
    openDutySheet: () => void;
    /** Opens the organisation switcher over whatever screen is in front. */
    openOrgSheet: () => void;
    /**
     * Lets the screen in front draw up to the very top of the display, under the
     * status bar (the dashboard's map does). The shell then stops padding for the
     * status bar; the screen pads its own content. Set on focus, cleared on blur.
     */
    setBleedTop: (bleed: boolean) => void;
    /**
     * A screen whose own content scrolls up under the status bar (a list, a menu,
     * a form with its own header). The shell stops padding, and `topInset` is the
     * space the screen puts above its first row, inside what scrolls, so content
     * passes under the status bar rather than being cut off at an opaque band.
     * Use `useTopInset()`, which sets this on focus and clears it on blur.
     */
    setInsetTop: (inset: boolean) => void;
    /** The status-bar space an inset screen pads with; 0 while the shell pads (or shows the signal strip in its place). */
    topInset: number;
}

export const ShellContext = createContext<ShellValue>({ organizationName: '', openDutySheet: () => {}, openOrgSheet: () => {}, setBleedTop: () => {}, setInsetTop: () => {}, topInset: 0 });

export function useShell(): ShellValue {
    return useContext(ShellContext);
}

