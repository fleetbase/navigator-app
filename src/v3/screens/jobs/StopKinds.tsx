/**
 * Stops of the driver's own on the route (route optimisation phase 3): fuel, a break,
 * the depot, another place.
 *
 * No mockup draws these. They take the route's own parts: the marker column of the
 * waypoint card (StopBadge's size, ring and white edge) with the kind's line icon in place
 * of a letter, on one neutral slate so they never read as one of the orders' colours; and,
 * on the Waypoint screen, buttons in the app's Button styles with the confirm card the
 * screen already uses for skipping.
 */
import { useRef, useState } from 'react';
import { Circle, Path, Rect, Svg } from 'react-native-svg';
import { YStack } from 'tamagui';
import { Body, Heading, Secondary } from '../../ui/Text';
import { Button } from '../../ui/Button';
import { Surface } from '../../ui/Surface';
import { hitTarget, space } from '../../theme/tokens';
import { WAYPOINT_DONE_COLOR } from '../../ui/routeColors';
import { useTranslation } from '../../i18n/useTranslation';
import { useFleetbase } from '../../api';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { startBreak, useLocalBreak } from '../../data/breakStore';
import { DEFAULT_BREAK_MINUTES } from '../../shell/BreakDuty';
import { openOnBreak } from '../../navigation/shiftNav';
import { navigateWhenReady, navigationRef } from '../../navigation/navigationRef';
import { isStopDone, type ManifestStopRecord } from '../../data';
import { isOwnStop, stopKindOf, useRemoveStop, type StopKind } from '../../data/useRouteStops';
import { useShade } from '../../ui/shade';

/** The marker colour of a stop of no order: one slate for every kind, never an order's colour. */
export const STOP_KIND_COLOR = '#475467';

export type KindIconName = StopKind | 'here';

/** Line icons, 24 grid, stroked: a pump, a cup, a warehouse, a flag, and a locate mark for "Here". */
export function KindIcon({ name, size = 20, color, strokeWidth = 2.2 }: { name: KindIconName; size?: number; color: string; strokeWidth?: number }) {
    const common = { fill: 'none', stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
            {name === 'fuel' ? (
                <>
                    {/* The Home shortcut's pump (home/parts `fuel`). */}
                    <Path d="M5 20V5h9v15" {...common} />
                    <Path d="M4 20h11" {...common} />
                    <Path d="M7 9h5" {...common} />
                    <Path d="M14 11h3v6a1.5 1.5 0 0 0 3 0V9l-3-3" {...common} />
                </>
            ) : name === 'break' ? (
                <>
                    <Path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z" {...common} />
                    <Path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" {...common} />
                    <Path d="M8 3v3M11 3v3M14 3v3" {...common} />
                </>
            ) : name === 'depot' ? (
                <>
                    <Path d="M3 10l9-6 9 6v10H3z" {...common} />
                    <Rect x={8} y={13} width={8} height={7} {...common} />
                    <Path d="M8 16.5h8" {...common} />
                </>
            ) : name === 'here' ? (
                <>
                    <Circle cx={12} cy={12} r={6} {...common} />
                    <Circle cx={12} cy={12} r={1.6} fill={color} stroke="none" />
                    <Path d="M12 2v4M12 18v4M2 12h4M18 12h4" {...common} />
                </>
            ) : (
                <>
                    <Path d="M6 21V4" {...common} />
                    <Path d="M6 4h11l-2.5 4L17 12H6" {...common} />
                </>
            )}
        </Svg>
    );
}

/**
 * The marker for a stop of no order, in the waypoint card's marker column: StopBadge's
 * size and white edge, the kind's icon in white on slate. Saved on the phone, it is
 * outlined (not yet on the server's route).
 */
export function KindBadge({ kind, state, saved }: { kind: StopKind; state?: 'done' | 'current' | 'pending' | 'skipped'; saved?: boolean }) {
    const shade = useShade();
    const size = 32;
    const frame = hitTarget.min;
    const hollow = saved || state === 'skipped';
    return (
        <YStack width={frame} height={frame} alignItems="center" justifyContent="center">
            {state === 'current' ? <YStack position="absolute" width={frame} height={frame} borderRadius={frame / 2} borderWidth={3} borderColor={STOP_KIND_COLOR as never} /> : null}
            <YStack
                width={size}
                height={size}
                borderRadius={size / 2}
                borderWidth={2.5}
                borderStyle={saved ? 'dashed' : 'solid'}
                borderColor={(hollow ? STOP_KIND_COLOR : '#FFFFFF') as never}
                backgroundColor={(hollow ? '#FFFFFF' : STOP_KIND_COLOR) as never}
                opacity={state === 'done' ? 0.55 : 1}
                alignItems="center"
                justifyContent="center"
                shadowColor="$shadowColor"
                shadowOpacity={shade(hollow ? 0.2 : 0.45)}
                shadowRadius={4}
                shadowOffset={{ width: 0, height: 2 }}
                elevationAndroid={hollow ? 1 : 4}
            >
                <KindIcon name={kind} size={16} color={hollow ? STOP_KIND_COLOR : '#FFFFFF'} strokeWidth={2.4} />
            </YStack>
            {state === 'done' ? (
                <YStack position="absolute" top={(frame - size) / 2 - 4} right={(frame - size) / 2 - 4} width={16} height={16} borderRadius={8} borderWidth={1.5} borderColor="#FFFFFF" backgroundColor={WAYPOINT_DONE_COLOR as never} alignItems="center" justifyContent="center">
                    <Body fontSize={9} lineHeight={12} fontWeight="800" color="#FFFFFF">
                        ✓
                    </Body>
                </YStack>
            ) : null}
        </YStack>
    );
}

/* -- Opening the fuel and break flows ------------------------------------------------------ */

/** Log a fill-up: the receipt camera (FuelScan), which lives under Me. */
export function openFuelScan(): void {
    navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'FuelScan', params: {}, initial: false }), 'Account');
}

/** Minutes a break stop is planned for: the organisation's hours rules (as Take a break counts them). */
export function breakMinutesFor(hoursRules?: string | null): number {
    return hoursRules === 'us_fmcsa' ? 30 : DEFAULT_BREAK_MINUTES;
}

/**
 * Start break: the same as Take a break on Home (data/breakStore, then the On break
 * screen). Ending the break finishes the break stop on the server.
 */
export function useStartBreakHere() {
    const { adapter } = useFleetbase();
    const settings = useNavigatorSettings();
    const driverId = adapter.ownerId;
    const running = useLocalBreak(driverId);
    const [busy, setBusy] = useState(false);
    const starting = useRef(false);
    const start = async (plannedS?: number | null) => {
        if (!driverId || starting.current) return;
        if (running) {
            openOnBreak();
            return;
        }
        starting.current = true;
        setBusy(true);
        try {
            await startBreak(adapter, driverId, plannedS ? Math.max(1, Math.round(plannedS / 60)) : breakMinutesFor(settings.hoursRules));
            openOnBreak();
        } finally {
            starting.current = false;
            setBusy(false);
        }
    };
    return { start, busy, available: settings.breaks && !!driverId, running: !!running };
}

/* -- On the Waypoint screen ------------------------------------------------------------------- */

type T = (key: string, options?: Record<string, unknown>) => string;

/**
 * What a stop of no order offers on its Waypoint screen, above the usual actions: Log a
 * fill-up (fuel), Start break (break), Mark done, and Remove for a stop the driver added,
 * with a confirm card before anything is sent.
 */
export function OwnStopActions({ manifestId, stop, onMarkDone, onRemoved, isSaving }: { manifestId: string; stop: ManifestStopRecord; onMarkDone: () => void; onRemoved: (queued: boolean) => void; isSaving?: boolean }) {
    const { t } = useTranslation();
    const kind = stopKindOf(stop);
    const breakHere = useStartBreakHere();
    const { remove, isRemoving } = useRemoveStop(manifestId);
    const [confirming, setConfirming] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const removingRef = useRef(false);
    if (!kind || isStopDone(stop)) return null;

    const canRemove = isOwnStop(stop) && stop.status === 'pending';
    const doRemove = async () => {
        if (removingRef.current) return;
        removingRef.current = true;
        setError(null);
        const outcome = await remove(stop).finally(() => {
            removingRef.current = false;
        });
        if (outcome === 'removed' || outcome === 'queued') onRemoved(outcome === 'queued');
        else setError(outcome === 'refused' ? t('routeStops.remove.refused') : t('routeStops.remove.failed'));
    };

    if (confirming) {
        return <RemoveStopConfirm stop={stop} t={t} busy={isRemoving} error={error} onConfirm={() => void doRemove()} onCancel={() => setConfirming(false)} />;
    }

    return (
        <YStack gap={space[2]} testID="own-stop-actions">
            {kind === 'fuel' ? (
                <Button variant="secondary" onPress={openFuelScan} testID="own-stop-log-fuel">
                    {t('routeStops.fuel.logFillUp')}
                </Button>
            ) : null}
            {kind === 'break' && breakHere.available ? (
                <Button variant="secondary" onPress={() => void breakHere.start(stop.planned_duration_s)} loading={breakHere.busy} testID="own-stop-start-break">
                    {breakHere.running ? t('routeStops.break.onBreak') : t('routeStops.break.start')}
                </Button>
            ) : null}
            <Button variant="secondary" onPress={onMarkDone} loading={isSaving} testID="own-stop-done">
                {t('routeStops.markDone')}
            </Button>
            {canRemove ? (
                <Button variant="ghost" onPress={() => setConfirming(true)} testID="own-stop-remove">
                    {t('routeStops.remove.action')}
                </Button>
            ) : null}
        </YStack>
    );
}

/** "Remove Fuel from your route?" — the Waypoint screen's confirm card (as Skip's). */
export function RemoveStopConfirm({ stop, t, busy, error, onConfirm, onCancel }: { stop: Pick<ManifestStopRecord, 'kind' | 'label' | 'place' | 'order'>; t: T; busy?: boolean; error?: string | null; onConfirm: () => void; onCancel: () => void }) {
    const kind = stopKindOf(stop) ?? 'custom';
    const name = (stop.label as string | undefined) ?? (stop.place?.name as string | undefined) ?? t(`routePlan.kind.${kind}`);
    return (
        <Surface level="sheet" hero padded testID="own-stop-remove-confirm">
            <YStack gap={space[3]}>
                <Heading fontSize={19}>{t('routeStops.remove.title', { name })}</Heading>
                <Secondary fontSize={13}>{t('routeStops.remove.body')}</Secondary>
                {error ? (
                    <Body fontSize={14} lineHeight={18} fontWeight="700" tone="danger" testID="own-stop-remove-error">
                        {error}
                    </Body>
                ) : null}
                <Button variant="destructive" onPress={onConfirm} loading={busy} testID="own-stop-remove-confirm-yes">
                    {t('routeStops.remove.confirm')}
                </Button>
                <Button variant="secondary" onPress={onCancel} testID="own-stop-remove-cancel">
                    {t('common.cancel')}
                </Button>
            </YStack>
        </Surface>
    );
}
