/**
 * "Restart the app" without a native module: the root remounts every provider
 * from scratch (auth, config, sockets, navigation), which is what a cold start
 * does in JavaScript. Saved work lives in storage and the offline queue, so it
 * survives the remount.
 */
import React from 'react';

const RestartContext = React.createContext<() => void>(() => {});

export function AppRestartRoot({ children }: { children: React.ReactNode }) {
    const [generation, setGeneration] = React.useState(0);
    const restart = React.useCallback(() => setGeneration((n) => n + 1), []);
    return (
        <RestartContext.Provider value={restart}>
            <React.Fragment key={generation}>{children}</React.Fragment>
        </RestartContext.Provider>
    );
}

/** Remounts the whole app. A no-op outside AppRestartRoot. */
export function useAppRestart(): () => void {
    return React.useContext(RestartContext);
}
