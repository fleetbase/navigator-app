/**
 * The duty state with breaks, for the signed-in driver.
 *
 * Wraps DutyProvider with what it needs to offer a break: whether the
 * organisation lets drivers take one from the app (`driver_breaks` in the
 * Navigator settings, unless the host says otherwise), the break held on the
 * phone (data/breakStore), and starting and ending one. Starting a break opens
 * the On break screen.
 */
import React, { useCallback } from 'react';
import { useFleetbase } from '../api';
import { useNavigatorSettings } from '../data/useNavigatorSettings';
import { useLocalBreak, startBreak, endBreak } from '../data/breakStore';
import { DutyProvider, type DutyProviderProps } from './DutyContext';
import { openOnBreak } from '../navigation/shiftNav';

/** Minutes a break is planned for when the rules say nothing: the GB/EU break. */
export const DEFAULT_BREAK_MINUTES = 45;

export function BreakDuty({ children, breakSupported, ...props }: DutyProviderProps) {
    const { adapter } = useFleetbase();
    const settings = useNavigatorSettings();
    const driverId = adapter.ownerId;
    const local = useLocalBreak(driverId);
    const supported = (breakSupported ?? settings.breaks) && !!driverId;
    const minutes = settings.hoursRules === 'us_fmcsa' ? 30 : DEFAULT_BREAK_MINUTES;

    const onStartBreak = useCallback(async () => {
        if (!driverId) return;
        await startBreak(adapter, driverId, minutes);
        openOnBreak();
    }, [adapter, driverId, minutes]);
    const onEndBreak = useCallback(async () => {
        if (driverId) await endBreak(adapter, driverId);
    }, [adapter, driverId]);

    return (
        <DutyProvider {...props} breakSupported={supported} onBreak={!!local} onStartBreak={onStartBreak} onEndBreak={onEndBreak}>
            {children}
        </DutyProvider>
    );
}

export default BreakDuty;
