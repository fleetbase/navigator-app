/**
 * Pull to refresh that shows its spinner only when the driver pulled.
 *
 * Screens reload on their own (on entry, on focus, after an action). Handing that
 * reload's state to a plain RefreshControl made iOS show the spinner on entry and
 * push the list down by the control's height, with the gap sometimes staying after
 * the reload ended. Here a reload the driver didn't ask for runs quietly; a pull
 * shows the spinner until that reload is done.
 *
 * Use it as a ScrollView's or list's `refreshControl`, like RefreshControl: it
 * passes everything else through (Android wraps the list in it).
 */
import React from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';

/** Longest the spinner stays when a refresh never reports that it ended. */
const MAX_SPIN_MS = 15000;

export function PullRefresh({ refreshing, onRefresh, ...rest }: RefreshControlProps) {
    const [pulled, setPulled] = React.useState(false);
    const started = React.useRef(false);

    // The pull's reload: shown once it has started, cleared when it ends.
    React.useEffect(() => {
        if (!pulled) return;
        if (refreshing) started.current = true;
        else if (started.current) setPulled(false);
    }, [pulled, refreshing]);

    React.useEffect(() => {
        if (!pulled) return undefined;
        const timer = setTimeout(() => setPulled(false), MAX_SPIN_MS);
        // A reload too quick to be seen (or one that never reports) still lets go of the spinner.
        const quick = setTimeout(() => !started.current && setPulled(false), 1200);
        return () => {
            clearTimeout(timer);
            clearTimeout(quick);
        };
    }, [pulled]);

    const pull = React.useCallback(() => {
        started.current = false;
        setPulled(true);
        const result = onRefresh?.() as unknown;
        // A refresh that returns a promise ends the spinner itself, even if it never flips `refreshing`.
        if (result && typeof (result as Promise<unknown>).finally === 'function') {
            void (result as Promise<unknown>).finally(() => setPulled(false));
        }
    }, [onRefresh]);

    return <RefreshControl {...rest} refreshing={pulled} onRefresh={pull} />;
}

export default PullRefresh;
