/**
 * The pieces the work order step screens share (design round 3, s202–s204):
 * the waypoint's steps as rows (done, now, still to come), the work order's
 * four-step track, and what the order needs to know about the step — its
 * name, the steps either side of it and where the waypoint is.
 *
 * Drawn with the issue and inspection screens' pieces and the theme's tokens,
 * so a work order looks like the reports the driver already files.
 */
import { useCallback, useMemo, type ReactNode } from 'react';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { useTranslation } from '../../i18n/useTranslation';
import { describeStatus } from '../../theme/status';
import { sequenceFlow, type FlowActivity } from '../../data/activityFlow';
import { useOrderRecord, useOrderConfig, orderConfigIdOf, payloadOf, displayIdOf, orderStops, currentDestination, stopLabel } from '../../data';
import { workOrderSettingsOf, type WorkOrderStepFields, type WorkOrderTrackStep } from '../../data/workOrderSteps';
import { formatClock, formatDay } from '../../format';
import Svg, { Path, Rect } from 'react-native-svg';
import { IssueIcon } from '../me/issueParts';
import { useColor } from '../me/parts';

type T = (key: string, options?: Record<string, unknown>) => string;
export type StepActivity = FlowActivity & WorkOrderStepFields & { _resolved_status?: string | null };

/** The step's name as the order screen says it: the registry's wording, else the config's. */
export function useStepLabel() {
    const { t } = useTranslation();
    return useCallback(
        (activity?: { code: string; status?: string | null; _resolved_status?: string | null } | null) => {
            if (!activity) return '';
            const d = describeStatus(activity.code);
            return t(d.labelKey, { defaultValue: activity._resolved_status ?? activity.status ?? d.defaultLabel });
        },
        [t]
    );
}

/**
 * Everything the screens need about the order around a step: the step and its
 * settings, the steps before and after it in the flow (with their numbers),
 * the tracking number, and which waypoint the driver is at.
 */
export function useStepContext(orderId?: string, activityCode?: string) {
    const { order } = useOrderRecord(orderId);
    const { flow } = useOrderConfig(orderConfigIdOf(order));
    const label = useStepLabel();
    return useMemo(() => {
        const steps = sequenceFlow(flow as StepActivity[]).steps as StepActivity[];
        const index = steps.findIndex((step) => step.code === activityCode);
        const step = index >= 0 ? steps[index] : undefined;
        const previous = index > 0 ? steps[index - 1] : undefined;
        const next = index >= 0 ? steps.slice(index + 1).find((s) => !['canceled', 'failed'].includes(s.code)) : undefined;
        const payload = payloadOf(order);
        const stops = orderStops(payload);
        const here = currentDestination(payload);
        const stopIndex = here ? stops.findIndex((s) => s === here || (!!s.id && s.id === here.id)) : -1;
        return {
            order,
            step,
            settings: workOrderSettingsOf(step),
            stepNumber: index + 1,
            previous,
            previousNumber: index,
            next,
            nextNumber: index + 2,
            trackingNumber: order ? displayIdOf(order) : undefined,
            place: stopLabel(here),
            waypointNumber: stopIndex >= 0 ? stopIndex + 1 : undefined,
            waypointCount: stops.length,
            label,
        };
    }, [flow, activityCode, order, label]);
}

/** "Waypoint 2 · Kingston Farm Shop", or the place alone on a one-stop order. */
export function waypointTitle(t: T, ctx: { place?: string; waypointNumber?: number; waypointCount: number }): string {
    if (ctx.waypointNumber && ctx.waypointCount > 1) return t('workOrderStep.waypoint', { number: ctx.waypointNumber, name: ctx.place ?? '' });
    return ctx.place ?? t('workOrderStep.title');
}

/** The numbered ring of a step: green with a tick once done, solid brand while it is the one now, an outline still to come. */
export function StepDot({ state, number }: { state: 'done' | 'now' | 'todo'; number?: number }) {
    return (
        <YStack
            width={32}
            height={32}
            borderRadius={16}
            flexShrink={0}
            alignItems="center"
            justifyContent="center"
            backgroundColor={state === 'done' ? '$success' : state === 'now' ? '$primary' : 'transparent'}
            borderWidth={state === 'todo' ? 1.5 : 0}
            borderColor="$textMuted"
            accessibilityElementsHidden
            importantForAccessibility="no"
        >
            {state === 'done' ? (
                <IssueIcon name="tick" size={14} strokeWidth={3.4} color="background" />
            ) : (
                <Body fontSize={14} lineHeight={18} fontWeight="800" color={state === 'now' ? '$onPrimary' : '$textSecondary'} tabular>
                    {number != null ? String(number) : ''}
                </Body>
            )}
        </YStack>
    );
}

/** One step of the waypoint as a row: done (quiet), still to come (faded), or the next one now (a brand ring). */
export function StepLine({ state, number, title, aside, asideTone, mono, highlight, testID }: { state: 'done' | 'now' | 'todo'; number?: number; title: string; aside?: string; asideTone?: 'danger' | 'secondary'; mono?: boolean; highlight?: boolean; testID?: string }) {
    return (
        <XStack
            alignItems="center"
            gap={12}
            paddingVertical={12}
            paddingHorizontal={14}
            borderRadius={16}
            borderWidth={highlight ? 1.5 : 1}
            borderColor={highlight ? '$primary' : '$border'}
            opacity={state === 'todo' && !highlight ? 0.7 : 1}
            accessible
            accessibilityLabel={[title, aside].filter(Boolean).join('. ')}
            testID={testID}
        >
            <StepDot state={highlight ? 'now' : state} number={number} />
            <Body flex={1} minWidth={0} fontSize={15} lineHeight={20} fontWeight={highlight ? '700' : '600'} tone={state === 'done' ? 'secondary' : undefined} numberOfLines={1}>
                {title}
            </Body>
            {aside ? (
                <Body flexShrink={0} fontFamily={mono ? '$mono' : undefined} fontSize={mono ? 12 : 13} lineHeight={17} fontWeight={asideTone === 'danger' ? '800' : '400'} tone={asideTone === 'danger' ? 'danger' : 'secondary'} numberOfLines={1}>
                    {aside}
                </Body>
            ) : null}
        </XStack>
    );
}

/** The step that is now: a card with a brand ring, its number, an eyebrow, a title and a line, then whatever the step asks. */
export function NowCard({ number, eyebrow, title, body, children, testID }: { number: number; eyebrow: string; title: string; body?: string; children?: ReactNode; testID?: string }) {
    return (
        <YStack gap={10} padding={14} borderRadius={18} backgroundColor="$surface" borderWidth={1.5} borderColor="$primary" testID={testID}>
            <XStack alignItems="flex-start" gap={12}>
                <StepDot state="now" number={number} />
                <YStack flex={1} minWidth={0} gap={3}>
                    <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} textTransform="uppercase" color="$infoText" numberOfLines={1}>
                        {eyebrow}
                    </Body>
                    <Body fontSize={18} lineHeight={22} fontWeight="800" accessibilityRole="header">
                        {title}
                    </Body>
                    {body ? (
                        <Body fontSize={13} lineHeight={18} tone="secondary">
                            {body}
                        </Body>
                    ) : null}
                </YStack>
            </XStack>
            {children}
        </YStack>
    );
}

/** A line of the step's facts: an icon, the value, and a quiet note or a control at the end. */
export function FactLine({ icon, first, children, aside, testID }: { icon: 'asset' | 'clock'; first?: boolean; children: ReactNode; aside?: ReactNode; testID?: string }) {
    return (
        <XStack alignItems="center" gap={10} minHeight={42} paddingHorizontal={12} borderTopWidth={first ? 0 : 1} borderColor="$border" testID={testID}>
            {icon === 'asset' ? <AssetIcon /> : <IssueIcon name="progress" size={18} strokeWidth={2.2} color="textSecondary" />}
            <XStack flex={1} minWidth={0} alignItems="center">
                {children}
            </XStack>
            {aside}
        </XStack>
    );
}

/** The mockup's asset mark: a cabinet with two shelves. */
function AssetIcon() {
    const ink = useColor('textSecondary');
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no">
            <Rect x={5} y={3} width={14} height={18} rx={2} />
            <Path d="M9 8h6M9 12h6" />
        </Svg>
    );
}

/* -- The track ---------------------------------------------------------------- */

/** "Today 10:14" for today, else the day and the time. */
export function whenOf(iso: string | null | undefined, t: T): string | undefined {
    if (!iso) return undefined;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return undefined;
    const today = new Date();
    const same = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
    return same ? t('workOrderStep.today', { time: formatClock(iso) }) : `${formatDay(iso, { weekday: true })} ${formatClock(iso)}`;
}

/** "Fri 4 Dec": the day a work order is needed by. */
export function dueText(iso: string | null | undefined): string | undefined {
    if (!iso) return undefined;
    return formatDay(iso, { weekday: true });
}

/**
 * Raised, Assigned, In progress, Fixed: a rail of four, green where it has
 * been, a ringed blue dot where it is now, outlines still to come.
 */
export function Track({ steps, t, raisedNote, testID }: { steps: WorkOrderTrackStep[]; t: T; raisedNote?: string; testID?: string }) {
    const current = (() => {
        let last = 0;
        steps.forEach((step, i) => {
            if (step.done) last = i;
        });
        return last;
    })();
    const fixedDone = steps.find((s) => s.key === 'fixed')?.done;
    return (
        <YStack padding={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessibilityRole="list" accessibilityLabel={t('workOrder.track')} testID={testID}>
            {steps.map((step, i) => {
                const last = i === steps.length - 1;
                const passed = step.done && (i < current || (fixedDone && last));
                const now = step.done && i === current && !(fixedDone && last);
                const title = trackTitle(step, t);
                const line = trackLine(step, t, raisedNote);
                return (
                    <XStack key={step.key} alignItems="flex-start" gap={12} accessible accessibilityLabel={[title, line].filter(Boolean).join('. ')} testID={testID ? `${testID}-${step.key}` : undefined}>
                        <YStack width={16} alignItems="center" flexShrink={0}>
                            <YStack
                                width={14}
                                height={14}
                                borderRadius={7}
                                backgroundColor={passed || (fixedDone && last) ? '$success' : now ? '$primary' : 'transparent'}
                                borderWidth={step.done ? 0 : 2}
                                borderColor="$textMuted"
                                style={now ? { shadowColor: '#3D7BFA', shadowOpacity: 0.5, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } } : undefined}
                            />
                            {!last ? <YStack width={2} height={30} backgroundColor={passed ? '$success' : '$border'} /> : null}
                        </YStack>
                        <YStack flex={1} minWidth={0} gap={1} marginTop={-2}>
                            <Body fontSize={15} lineHeight={20} fontWeight="800" tone={step.done ? undefined : 'secondary'}>
                                {title}
                            </Body>
                            {line ? (
                                <Body fontSize={13} lineHeight={17} tone="secondary" tabular>
                                    {line}
                                </Body>
                            ) : null}
                        </YStack>
                    </XStack>
                );
            })}
        </YStack>
    );
}

function trackTitle(step: WorkOrderTrackStep, t: T): string {
    switch (step.key) {
        case 'raised':
            return t('workOrder.raisedByYou');
        case 'assigned':
            return step.done && step.name ? t('workOrder.assignedTo', { name: step.name }) : t('workOrder.assigned');
        case 'in_progress':
            return t('workOrder.inProgress');
        default:
            return step.canceled ? t('workOrder.canceled') : t('workOrder.fixed');
    }
}

function trackLine(step: WorkOrderTrackStep, t: T, raisedNote?: string): string | undefined {
    const at = whenOf(step.at, t);
    switch (step.key) {
        case 'raised':
            return [at, raisedNote].filter(Boolean).join(' · ') || undefined;
        case 'assigned':
            return step.done ? at : t('workOrder.notAssigned');
        case 'in_progress':
            return step.done ? ([at, step.status ? t(`workOrder.status.${step.status}`, { defaultValue: '' }) || undefined : undefined].filter(Boolean).join(' · ') || undefined) : t('workOrder.notStarted');
        default:
            if (step.done) return at;
            return step.due_at ? t('workOrder.due', { date: dueText(step.due_at) }) : undefined;
    }
}

/** Where the work order stands, as one word for the header's pill. */
export function stageOf(steps?: WorkOrderTrackStep[] | null): 'raised' | 'assigned' | 'in_progress' | 'fixed' | 'canceled' {
    const fixed = steps?.find((s) => s.key === 'fixed');
    if (fixed?.canceled) return 'canceled';
    if (fixed?.done) return 'fixed';
    if (steps?.find((s) => s.key === 'in_progress')?.done) return 'in_progress';
    if (steps?.find((s) => s.key === 'assigned')?.done) return 'assigned';
    return 'raised';
}
