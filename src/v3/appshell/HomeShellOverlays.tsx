/**
 * What the app shell puts on Home, under the top bar: the soft update banner
 * (s186 A), the phone check card (s188), and idea B's update sheet (s185),
 * which rises once while nothing is in progress.
 */
import React, { useEffect, useState } from 'react';
import { YStack } from 'tamagui';
import { HealthCard } from '../health/HealthCard';
import { UpdateBanner, UpdateSheet, useUpdateSheetDue } from '../update/UpdateViews';

/** Once per session: Later hides it for a day, closing it leaves it until the next launch. */
let sheetShown = false;

export function HomeShellOverlays({ top, online, busy, onMessageDispatch }: { top: number; online: boolean; /** An offer is open or a waypoint is under way: the sheet waits. */ busy?: boolean; onMessageDispatch?: () => void }) {
    const due = useUpdateSheetDue();
    const [sheet, setSheet] = useState(false);
    useEffect(() => {
        if (due && !busy && !sheetShown) {
            sheetShown = true;
            const timer = setTimeout(() => setSheet(true), 600);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [due, busy]);

    return (
        <>
            <YStack position="absolute" top={top} left={12} right={12} gap={10} pointerEvents="box-none" testID="home-shell-overlays">
                <UpdateBanner />
                <HealthCard online={online} onMessageDispatch={onMessageDispatch} />
            </YStack>
            <UpdateSheet visible={sheet} onClose={() => setSheet(false)} />
        </>
    );
}

export default HomeShellOverlays;
