/**
 * The app-wide half of "update required": checks at launch and on every return
 * (versionPolicy), covers the app once an update is needed, holds that block
 * while a waypoint is under way (it never lands mid-signature or mid-scan), and
 * says "Updated to …" on the first open after an update.
 *
 * Home's half — the soft banner and idea B's sheet — lives on Home (HomeUpdate).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { navigationRef } from '../navigation/navigationRef';
import { useUpdateCheck, useUpdateState, takeJustUpdated } from './versionPolicy';
import { DeferredUpdateCard, ForcedUpdateScreen, UpdateSheet, UpdatedToast } from './UpdateViews';

/** Screens where a waypoint is being done: proof, signatures, scans, the camera, a failed attempt. */
const AT_A_WAYPOINT = new Set(['StopExecution', 'ProofCapture', 'PhotoCamera', 'FailedDelivery', 'WorkOrderStep', 'EditPayloadItem']);

function useCurrentRouteName(): string | undefined {
    const [name, setName] = useState<string | undefined>(() => (navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined));
    useEffect(() => {
        const update = () => setName(navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined);
        update();
        // addListener exists once the container has mounted; poll until then.
        let unsubscribe: (() => void) | undefined;
        const attach = () => {
            if (unsubscribe) return;
            try {
                unsubscribe = navigationRef.addListener('state', update);
            } catch {
                unsubscribe = undefined;
            }
        };
        attach();
        const timer = setInterval(() => {
            attach();
            if (unsubscribe) clearInterval(timer);
        }, 500);
        return () => {
            clearInterval(timer);
            unsubscribe?.();
        };
    }, []);
    return name;
}

export function UpdateHost({ host, organizationId, organizationName, onSignOut }: { host?: string; organizationId?: string; organizationName: string; onSignOut?: () => void }) {
    useUpdateCheck(host, organizationId);
    const state = useUpdateState();
    const route = useCurrentRouteName();
    const [justUpdated, setJustUpdated] = useState<string | null>(() => takeJustUpdated());
    const [whatsNew, setWhatsNew] = useState(false);
    const done = useCallback(() => setJustUpdated(null), []);

    if (state.level === 'forced') {
        if (route && AT_A_WAYPOINT.has(route)) return <DeferredUpdateCard />;
        return <ForcedUpdateScreen organizationName={organizationName} onSignOut={onSignOut} />;
    }

    return (
        <>
            {justUpdated ? <UpdatedToast version={justUpdated} onWhatsNew={state.notes.length ? () => setWhatsNew(true) : undefined} onDone={done} /> : null}
            <UpdateSheet visible={whatsNew} whatsNew onClose={() => setWhatsNew(false)} testID="update-whats-new-sheet" />
        </>
    );
}

export default UpdateHost;
