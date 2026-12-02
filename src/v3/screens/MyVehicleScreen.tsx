/**
 * My vehicle — design round 3, Vehicle idea A (`VehicleA.dc.html`), with the
 * states board's D–I (`VehicleStates.dc.html`).
 *
 * One screen answers "can I drive it, and what's going on with it". Top to
 * bottom as the mockup has it: the vehicle's photo (or the van drawn in line
 * when the organisation has not uploaded one) with the way back and "Change
 * vehicle" over it, the plate in full in mono and where the vehicle stands;
 * its name, make, year, fuel and VIN; the odometer, with engine hours and fuel
 * level beside it only when a tracker reports them (H: otherwise the odometer
 * spans the row and can be corrected); then one row per part of the job, each
 * a summary with a word and a mark that opens its own screen — Checks, Issues,
 * Repairs, Fuel, Papers, Trailer — and "Report a problem" at the foot.
 *
 * Idea D's logbook is one more way in, under the rows: "History".
 *
 * The states, where they apply, sit between the name and the odometer:
 *
 *   - D, no vehicle: what to do, and "Choose a vehicle".
 *   - E, off the road (the vehicle's status is maintenance, out of service…):
 *     don't drive it, message dispatch or change vehicle.
 *   - F, check due: the app's rule is one check a day, so with none filed
 *     today the screen says so and starts one.
 *   - I, no signal: what is shown is what was last read, and when.
 */
import { useMemo, useState } from 'react';
import { Image, TextInput } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { Banner, Skeleton } from '../ui/Banner';
import { SheetModal } from '../ui/SheetModal';
import { FailureState } from '../ui/FailureState';
import { space } from '../theme/tokens';
import { useTranslation } from '../i18n/useTranslation';
import { useSync } from '../shell';
import { useVehicleTrailers, trailerTitle } from '../data/useTrailers';
import { useVehicle, useUpdateOdometer, odometerOf, vehiclePhotoOf, type VehicleRecord } from '../data/useVehicle';
import { isAssignable } from '../data/useVehicles';
import { useFuelReports, withEconomy } from '../data/useFuelReports';
import { useInspectionHistory, type InspectionSubmissionRecord } from '../data/useInspections';
import { useVehicleIssues, useVehiclePapers, useVehicleWorkOrders, useServiceSchedule, paperAttention, vehicleReadAt } from '../data/useVehicleRecords';
import { formatClock, formatDay, formatMoney, formatNumber } from '../format';
import { humanizeStatus } from '../theme/status';
import { currentLocale } from '../i18n';
import { isRTL } from '../i18n/direction';
import { fontFaces } from '../theme/fonts';
import { Card, Screen, useColor } from './me/parts';
import { economyLabel, monthKey, summariseMonth } from './me/fuelSummary';
import { isOpenIssue, priorityLook, urgencyOf } from './me/issueTaxonomy';
import { priorityLabel } from './me/issueParts';
import { bookedWhen, inSentence, paperDay, paperName, sameDay, serviceLine, whenWords } from './vehicle/words';
import { Marked, PairButton, SummaryRow, VanDrawing, VehicleMessage, VIcon, type Standing } from './vehicle/parts';


const HERO_HEIGHT = 168;
/** The mockup's status bar, part of its 168-point hero. */
const MOCKUP_STATUS_BAR = 44;

/** A number with a narrow gap between thousands, as the mockups set odometers: "84 212". */
const reading = (value: number) => formatNumber(Math.round(value));

const telemetryNumber = (value: unknown): number | undefined => {
    const n = typeof value === 'string' ? Number(value) : (value as number);
    return value != null && value !== '' && Number.isFinite(n) ? n : undefined;
};

/** The figure tile: big number, quiet caption. 62 high. */
function Figure({ value, label, mono, action, testID }: { value: string; label: React.ReactNode; mono?: boolean; action?: React.ReactNode; testID?: string }) {
    return (
        <YStack flex={1} minWidth={0} minHeight={62} justifyContent="space-between" gap={2} paddingVertical={10} paddingHorizontal={12} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID={testID}>
            <Body fontSize={17} lineHeight={21} fontWeight={mono ? '600' : '800'} fontFamily={mono ? '$mono' : '$body'} tabular numberOfLines={1}>
                {value}
            </Body>
            {typeof label === 'string' ? (
                <Secondary fontSize={12} numberOfLines={1}>
                    {label}
                </Secondary>
            ) : (
                label
            )}
            {action}
        </YStack>
    );
}

/** The round glass control over the photo. */
function Glass({ children, onPress, label, round, testID }: { children: React.ReactNode; onPress?: () => void; label: string; round?: boolean; testID?: string }) {
    return (
        <XStack
            height={44}
            width={round ? 44 : undefined}
            paddingHorizontal={round ? 0 : 16}
            borderRadius={22}
            alignItems="center"
            justifyContent="center"
            backgroundColor="$background"
            opacity={0.94}
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityLabel={label}
            testID={testID}
        >
            {children}
        </XStack>
    );
}

export function MyVehicleScreen({
    vehicleId,
    driverId,
    seed,
    reloadToken = 0,
    onBack,
    onChangeVehicle,
    onChecks,
    onStartCheck,
    onIssues,
    onRepairs,
    onFuel,
    onPapers,
    onTrailer,
    onHistory,
    onReportIssue,
    canCallDispatch,
    onReachDispatch,
}: {
    vehicleId?: string;
    /** Scopes the fuel figures to this driver's own fill-ups. */
    driverId?: string;
    seed?: VehicleRecord | null;
    reloadToken?: number;
    onBack?: () => void;
    onChangeVehicle?: () => void;
    /** Checks: the vehicle's inspections, newest first, and a way to start one. */
    onChecks?: () => void;
    onStartCheck?: () => void;
    /** Issues on this vehicle. */
    onIssues?: () => void;
    onRepairs?: () => void;
    onFuel?: () => void;
    onPapers?: () => void;
    onTrailer?: () => void;
    onHistory?: () => void;
    onReportIssue?: () => void;
    /** The organisation has a phone number: "Call dispatch"; otherwise "Message dispatch". */
    canCallDispatch?: boolean;
    onReachDispatch?: () => void;
}) {
    const { t } = useTranslation();
    /*
     * Full bleed, as the mockup (VehicleA): the hero runs up under the status bar (the route asks
     * the shell not to pad for it) and is as tall as the mockup's below it; the round buttons sit
     * just under the status bar.
     */
    const insets = useSafeAreaInsets();
    const heroHeight = HERO_HEIGHT - MOCKUP_STATUS_BAR + insets.top;
    const { isOnline } = useSync();
    const muted = useColor('textMuted');
    const ink = useColor('textPrimary');
    const { vehicle, isLoading, error, reload } = useVehicle(vehicleId, seed, reloadToken);
    const inspections = useInspectionHistory({ vehicle: vehicleId }, reloadToken);
    const issues = useVehicleIssues(vehicleId, reloadToken);
    const work = useVehicleWorkOrders(vehicleId, reloadToken);
    const service = useServiceSchedule(vehicleId, reloadToken);
    const papers = useVehiclePapers(vehicleId, reloadToken);
    const trailers = useVehicleTrailers(vehicleId, reloadToken);
    const fuel = useFuelReports(vehicleId ? driverId : undefined, reloadToken);
    const odometerUpdate = useUpdateOdometer(vehicleId);
    const [correcting, setCorrecting] = useState(false);
    const [typed, setTyped] = useState('');

    // This vehicle's fill-ups only, measured against each other.
    const fuelRows = useMemo(() => withEconomy((fuel.reports ?? []).filter((report) => report.vehicle?.id === vehicleId)), [fuel.reports, vehicleId]);

    /* -- D: no vehicle. ---------------------------------------------------------------- */

    if (!vehicleId) {
        return (
            <YStack flex={1} backgroundColor="$background" paddingTop={insets.top} testID="vehicle-none">
                <YStack flex={1} justifyContent="center" alignItems="center" gap={10} paddingHorizontal={32}>
                    <VanDrawing width={48} color="textMuted" strokeWidth={4} />
                    <Body fontSize={17} fontWeight="800" center testID="vehicle-none-banner">
                        {t('myVehicle.none.title')}
                    </Body>
                    <Secondary fontSize={14} center>
                        {t('myVehicle.none.body')}
                    </Secondary>
                    {onChangeVehicle ? (
                        <XStack alignSelf="stretch" paddingTop={6}>
                            <PairButton label={t('myVehicle.none.choose')} onPress={onChangeVehicle} testID="vehicle-change" />
                        </XStack>
                    ) : null}
                </YStack>
            </YStack>
        );
    }

    if (isLoading && !vehicle) {
        return (
            <YStack flex={1} backgroundColor="$background" gap={space[3]} testID="vehicle-loading">
                <Skeleton height={heroHeight} borderRadius={0} />
                <YStack paddingHorizontal={space[4]} gap={space[3]}>
                    <Skeleton height={56} borderRadius={12} />
                    <Skeleton height={62} borderRadius={16} />
                    <Skeleton height={300} borderRadius={18} />
                </YStack>
            </YStack>
        );
    }

    if (!vehicle) {
        return (
            <YStack flex={1} backgroundColor="$background" padding={space[4]} paddingTop={insets.top + space[4]} justifyContent="center" testID="vehicle-error">
                <FailureState error={error as never} isOnline={isOnline} onRetry={reload} t={t} testID="vehicle-error" />
            </YStack>
        );
    }

    /* -- What the vehicle is. ------------------------------------------------------------- */

    const name = vehicle.name || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || t('vehicle.unnamed');
    const photo = vehiclePhotoOf(vehicle);
    const plate = vehicle.plate_number ?? undefined;
    const unit = vehicle.odometer_unit ?? 'km';
    const offRoad = !isAssignable(vehicle);
    const fuelWord = vehicle.fuel_type ? humanizeStatus(vehicle.fuel_type).toLowerCase() : undefined;
    const factsLead = [vehicle.make, vehicle.year ? String(vehicle.year) : undefined, fuelWord].filter(Boolean).join(' · ');

    /* -- The odometer, and whether a tracker reports more. ---------------------------- */

    const odometer = odometerOf(vehicle);
    const telemetry = vehicle.telematics?.last_telemetry_data;
    const engineHours = telemetryNumber(telemetry?.engine_hours);
    const fuelLevel = telemetryNumber(telemetry?.fuel_level);
    const telemetryAt = vehicle.telematics?.last_event_at ?? undefined;
    const tracked = engineHours !== undefined || fuelLevel !== undefined;

    // Where the reading came from (H): the last fill-up or check that gave it, the tracker, or a reading entered.
    const lastFill = fuelRows[0]?.report;
    const lastCheck: InspectionSubmissionRecord | undefined = inspections.submissions[0];
    const fromFill = odometer && lastFill && Math.round(Number(lastFill.odometer)) === Math.round(odometer.value);
    const fromCheck = odometer && !fromFill && lastCheck && Math.round(Number(lastCheck.odometer)) === Math.round(odometer.value);
    const source = !odometer
        ? t('myVehicle.odometer.none')
        : odometer.source === 'telematics'
          ? t('myVehicle.odometer.fromTracker', { when: whenWords(telemetryAt, t) })
          : fromFill
            ? t('myVehicle.odometer.fromFill', { when: whenWords(lastFill?.created_at, t) })
            : fromCheck
              ? t('myVehicle.odometer.fromCheck', { when: whenWords(lastCheck?.submitted_at, t) })
              : t('myVehicle.odometer.recorded');
    const correctable = odometer?.source !== 'telematics';

    /* -- Each row's summary. ------------------------------------------------------------- */

    // Checks: one a day is the app's rule (F).
    const checkedToday = !!lastCheck && sameDay(lastCheck.submitted_at);
    const lastFailed = lastCheck?.result === 'failed' || lastCheck?.has_failures === true;
    const toFix = Number(lastCheck?.failed_items ?? 0) || 0;
    let checkWord: { standing: Standing; text: string; rest?: string };
    if (checkedToday && lastFailed) checkWord = { standing: 'now', text: t('myVehicle.checks.failed'), rest: [whenWords(lastCheck?.submitted_at, t), toFix ? t('myVehicle.checks.toFix', { count: toFix }) : undefined].filter(Boolean).join(' · ') };
    else if (checkedToday) checkWord = { standing: 'good', text: t('myVehicle.checks.passed'), rest: `${whenWords(lastCheck?.submitted_at, t)} · ${t('myVehicle.checks.nextTomorrow')}` };
    else if (lastCheck) checkWord = { standing: 'soon', text: t('myVehicle.checks.due'), rest: t('myVehicle.checks.last', { when: whenWords(lastCheck.submitted_at, t) }) };
    else checkWord = { standing: inspections.state === 'ready' ? 'soon' : 'neutral', text: inspections.state === 'ready' ? t('myVehicle.checks.due') : t('myVehicle.checks.none') };

    // Issues: the most urgent open ones by name, then how many more.
    const open = issues.issues.filter((issue) => isOpenIssue(issue));
    const rank = (p?: string | null) => ({ stopNow: 0, today: 1, canWait: 2 })[urgencyOf(p) ?? 'canWait'] ?? 3;
    const worstIssue = [...open].sort((a, b) => rank(a.priority) - rank(b.priority))[0];
    let issueWord: { standing: Standing; text: string; rest?: string; mark?: string } = { standing: open.length ? 'neutral' : 'good', text: t('myVehicle.issues.noneOpen') };
    if (worstIssue) {
        const look = priorityLook(worstIssue.priority);
        const same = open.filter((issue) => rank(issue.priority) === rank(worstIssue.priority)).length;
        const label = priorityLabel(worstIssue.priority, t) ?? '';
        issueWord = {
            standing: look.tone === 'danger' ? 'now' : look.tone === 'warning' ? 'soon' : 'neutral',
            mark: look.shape === 'square' ? '■' : look.shape === 'diamond' ? '◆' : '●',
            text: label ? `${same} ${label}` : t('myVehicle.issues.open', { count: same }),
            rest: open.length > same ? t('myVehicle.issues.more', { count: open.length - same }) : undefined,
        };
    }

    // Repairs: booked work first, then service due.
    const booked = [...work.booked].sort((a, b) => String(a.due_at ?? '9').localeCompare(String(b.due_at ?? '9')))[0];
    const next = service.next;
    const serviceSoon = !!next && (next.is_due || (next.due_in_days != null && next.due_in_days <= 14) || (next.due_in_distance != null && next.due_in_distance <= 1000));

    // Fuel: this month on this vehicle, or the month of its newest fill-up.
    const thisMonth = monthKey(new Date().toISOString());
    const month = (thisMonth && summariseMonth(fuelRows, thisMonth)) || (fuelRows[0] ? summariseMonth(fuelRows, monthKey(fuelRows[0].report.created_at) ?? '') : undefined);
    const monthName = month ? month.date.toLocaleDateString(currentLocale(), { month: 'short' }) : undefined;
    const spend = month && month.amount != null && month.currency ? formatMoney(month.amount, month.currency) : undefined;
    const economy = economyLabel(month?.economy);

    // Papers: the one most in need of attention (C, G): ended, then not on file, then ending soon.
    const paperLead = paperAttention(papers.papers, papers.missing);

    // Trailer.
    const coupled = trailers.trailers;

    const readAt = vehicleReadAt(vehicleId);

    const saveReading = async () => {
        const value = Number(typed.replace(/[\s,'’]/g, ''));
        const saved = await odometerUpdate.save(value);
        if (saved) {
            setCorrecting(false);
            setTyped('');
            void reload();
        }
    };
    const readingValid = /^\d[\d\s,'’]*(\.\d+)?$/.test(typed.trim());

    return (
        <YStack flex={1} backgroundColor="$background" testID="my-vehicle">
            <Screen
                gap={10}
                footer={
                    onReportIssue ? (
                        <XStack
                            height={60}
                            borderRadius={16}
                            alignItems="center"
                            justifyContent="center"
                            gap={10}
                            backgroundColor="$primary"
                            onPress={onReportIssue}
                            pressStyle={{ opacity: 0.85 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('myVehicle.report')}
                            testID="vehicle-report-issue"
                        >
                            <VIcon name="issue" size={20} color="onPrimary" strokeWidth={2.6} />
                            <Body fontSize={18} fontWeight="800" color="$onPrimary">
                                {t('myVehicle.report')}
                            </Body>
                        </XStack>
                    ) : undefined
                }
            >
                {/* The photo, or the van drawn in line; the way back and Change over it, the plate and where it stands under. */}
                <YStack marginHorizontal={-space[4]} marginTop={-space[1]} height={heroHeight} backgroundColor="$surfaceRaised" testID="vehicle-hero">
                    {photo ? (
                        <Image source={{ uri: photo }} style={{ width: '100%', height: heroHeight }} resizeMode="cover" accessibilityLabel={t('me.vehicle.photoOf', { name })} accessibilityIgnoresInvertColors />
                    ) : (
                        <YStack position="absolute" top={0} left={0} right={0} bottom={0} alignItems="center" justifyContent="center" accessibilityRole="image" accessibilityLabel={t('me.vehicle.photoOf', { name })}>
                            <VanDrawing width={110} color="textMuted" />
                        </YStack>
                    )}
                    <XStack position="absolute" top={insets.top} left={16} right={16} alignItems="center" justifyContent="space-between">
                        {onBack ? (
                            <Glass round label={t('common.back')} onPress={onBack} testID="vehicle-back">
                                <YStack style={isRTL() ? { transform: [{ scaleX: -1 }] } : undefined}>
                                    <VIcon name="back" size={20} color="textPrimary" />
                                </YStack>
                            </Glass>
                        ) : (
                            <YStack />
                        )}
                        {onChangeVehicle ? (
                            <Glass label={t('vehicle.change')} onPress={onChangeVehicle} testID="vehicle-change">
                                <Body fontSize={14} fontWeight="700">
                                    {t('vehicle.change')}
                                </Body>
                            </Glass>
                        ) : null}
                    </XStack>
                    {plate ? (
                        <XStack position="absolute" left={16} bottom={12} paddingHorizontal={10} paddingVertical={5} borderRadius={8} backgroundColor="#F5D447" testID="vehicle-row-plate">
                            <Body fontFamily="$mono" fontSize={17} fontWeight="600" color="#1A1500" selectable accessibilityLabel={plate}>
                                {plate}
                            </Body>
                        </XStack>
                    ) : null}
                    <XStack position="absolute" right={16} bottom={12} height={30} paddingHorizontal={10} alignItems="center" gap={6} borderRadius={15} backgroundColor="$background" borderWidth={1} borderColor="$border" testID="vehicle-status">
                        {offRoad ? null : <VIcon name="tick" size={12} color="successText" strokeWidth={4} />}
                        <Body fontSize={12} fontWeight="800" tone={offRoad ? 'danger' : 'success'} numberOfLines={1}>
                            {offRoad ? `■ ${t('myVehicle.status.offRoad', { status: vehicle.status ? humanizeStatus(vehicle.status) : '' })}` : t('myVehicle.status.yours')}
                        </Body>
                    </XStack>
                </YStack>
                <YStack gap={2} testID="vehicle-identity">
                    <Body fontSize={26} lineHeight={30} fontWeight="800" letterSpacing={-0.5} accessibilityRole="header">
                        {name}
                    </Body>
                    {factsLead || vehicle.vin ? (
                        <Secondary fontSize={14}>
                            {factsLead}
                            {vehicle.vin ? (
                                <>
                                    {factsLead ? ' · ' : ''}
                                    {t('vehicle.vin')}{' '}
                                    <Body fontFamily="$mono" fontSize={14} color="$textSecondary" selectable>
                                        {vehicle.vin}
                                    </Body>
                                </>
                            ) : null}
                        </Secondary>
                    ) : null}
                </YStack>

                {/* E: off the road. */}
                {offRoad ? (
                    <VehicleMessage
                        tone="danger"
                        icon="offRoad"
                        alert
                        title={t('myVehicle.offRoad.title')}
                        body={t(canCallDispatch ? 'myVehicle.offRoad.bodyCall' : 'myVehicle.offRoad.bodyMessage', { plate: plate ?? name, status: vehicle.status ? humanizeStatus(vehicle.status).toLowerCase() : '' })}
                        testID="vehicle-off-road"
                    >
                        <XStack gap={8}>
                            {onReachDispatch ? <PairButton kind="secondary" label={canCallDispatch ? t('myVehicle.offRoad.call') : t('myVehicle.offRoad.message')} onPress={onReachDispatch} testID="vehicle-off-road-dispatch" /> : null}
                            {onChangeVehicle ? <PairButton label={t('vehicle.change')} onPress={onChangeVehicle} testID="vehicle-off-road-change" /> : null}
                        </XStack>
                    </VehicleMessage>
                ) : !checkedToday && !inspections.notEnabled && (inspections.state === 'ready' || inspections.submissions.length > 0) && onStartCheck ? (
                    /* F: no check today. */
                    <VehicleMessage
                        tone="warning"
                        icon="checkDue"
                        title={t('myVehicle.checkDue.title')}
                        body={
                            lastCheck
                                ? lastCheck.driver_name
                                    ? t('myVehicle.checkDue.lastBy', { when: formatDay(lastCheck.submitted_at, { weekday: true }), name: lastCheck.driver_name })
                                    : t('myVehicle.checkDue.last', { when: formatDay(lastCheck.submitted_at, { weekday: true }) })
                                : t('myVehicle.checkDue.never')
                        }
                        testID="vehicle-check-due"
                    >
                        <XStack>
                            <PairButton label={t('myVehicle.checkDue.start')} onPress={onStartCheck} testID="vehicle-check-start" />
                        </XStack>
                    </VehicleMessage>
                ) : null}

                {/* I: no signal. */}
                {!isOnline ? (
                    <VehicleMessage
                        tone="neutral"
                        icon="phone"
                        title={readAt ? t('myVehicle.offline.title', { time: formatClock(new Date(readAt).toISOString()) }) : t('myVehicle.offline.titleNoTime')}
                        body={t('myVehicle.offline.body')}
                        testID="vehicle-offline"
                    />
                ) : null}

                {/* The odometer; engine hours and fuel level only when a tracker gives them (H). */}
                {tracked ? (
                    <XStack gap={8} testID="vehicle-figures">
                        <Figure value={odometer ? `${reading(odometer.value)} ${unit}` : '—'} label={t('me.vehicle.onTheClock')} mono testID="vehicle-odometer-value" />
                        {engineHours !== undefined ? <Figure value={`${reading(engineHours)} h`} label={t('myVehicle.engineHours')} testID="vehicle-engine-hours" /> : null}
                        {fuelLevel !== undefined ? <Figure value={`${Math.round(fuelLevel)}%`} label={telemetryAt ? t('myVehicle.fuelAt', { time: formatClock(telemetryAt) }) : t('myVehicle.fuelLevel')} testID="vehicle-fuel-level" /> : null}
                    </XStack>
                ) : (
                    <YStack gap={4} paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="vehicle-odometer">
                        <Body fontFamily="$mono" fontSize={20} fontWeight="600" tabular testID="vehicle-odometer-value">
                            {odometer ? `${reading(odometer.value)} ${unit}` : t('myVehicle.odometer.noReading')}
                        </Body>
                        <Secondary fontSize={13} testID="vehicle-odometer-source">
                            {[t('me.vehicle.onTheClock'), source].join(' · ')}
                            {correctable ? (
                                <>
                                    {' · '}
                                    <Body fontSize={13} fontWeight="700" color="$infoText" onPress={() => setCorrecting(true)} accessibilityRole="button" testID="vehicle-odometer-edit">
                                        {t('myVehicle.odometer.correct')}
                                    </Body>
                                </>
                            ) : null}
                        </Secondary>
                    </YStack>
                )}
                {odometerUpdate.outcome === 'queued' ? <Banner tone="neutral" message={t('me.savedOnPhone')} testID="vehicle-odometer-queued" /> : null}

                <Card flush paddingVertical={0} testID="vehicle-rows">
                    <SummaryRow first icon="check" label={t('myVehicle.rows.checks')} onPress={onChecks} testID="vehicle-checks">
                        <Body fontSize={13} tone="secondary" numberOfLines={1}>
                            <Marked standing={checkWord.standing}>{checkWord.text}</Marked>
                            {checkWord.rest ? ` ${checkWord.rest}` : ''}
                        </Body>
                    </SummaryRow>
                    <SummaryRow icon="issue" label={t('myVehicle.rows.issues')} onPress={onIssues} testID="vehicle-issues">
                        <Body fontSize={13} tone="secondary" numberOfLines={1}>
                            <Marked standing={issueWord.standing} mark={issueWord.mark}>
                                {issueWord.text}
                            </Marked>
                            {issueWord.rest ? ` · ${issueWord.rest}` : ''}
                        </Body>
                    </SummaryRow>
                    <SummaryRow icon="wrench" label={t('myVehicle.rows.repairs')} onPress={onRepairs} testID="vehicle-repairs">
                        <Body fontSize={13} tone="secondary" numberOfLines={1}>
                            {booked ? (
                                <>
                                    {booked.code ? (
                                        <Body fontFamily="$mono" fontSize={13} color="$textSecondary">
                                            {booked.code}
                                        </Body>
                                    ) : (
                                        booked.subject ?? ''
                                    )}
                                    {booked.due_at ? ` · ${t('myVehicle.repairs.bookedFor', { when: bookedWhen(booked.due_at) })}` : ` · ${t('myVehicle.repairs.booked')}`}
                                </>
                            ) : next ? (
                                serviceSoon ? (
                                    <Marked standing={next.is_due ? 'now' : 'soon'}>{serviceLine(next, t)}</Marked>
                                ) : (
                                    serviceLine(next, t)
                                )
                            ) : (
                                t('myVehicle.repairs.nothing')
                            )}
                        </Body>
                    </SummaryRow>
                    <SummaryRow icon="fuel" label={t('myVehicle.rows.fuel')} onPress={onFuel} testID="vehicle-fuel">
                        <Body fontSize={13} tone="secondary" numberOfLines={1}>
                            {month ? [spend ? t('myVehicle.fuel.spentIn', { amount: spend, month: monthName }) : t('myVehicle.fuel.fillsIn', { count: month.fills, month: monthName }), economy].filter(Boolean).join(' · ') : t('myVehicle.fuel.none')}
                        </Body>
                    </SummaryRow>
                    <SummaryRow icon="paper" label={t('myVehicle.rows.papers')} onPress={onPapers} testID="vehicle-papers">
                        {paperLead?.paper && paperLead.standing === 'expired' ? (
                            <Marked standing="now">{t('myVehicle.papers.ended', { paper: paperName(paperLead.paper, t, { sentence: true }), date: paperDay(paperLead.paper.expires_at) })}</Marked>
                        ) : paperLead?.missing ? (
                            <Marked standing="now">{papers.missing.length > 1 ? t('myVehicle.papers.missingCount', { count: papers.missing.length }) : t('myVehicle.papers.missingTitle', { paper: inSentence(paperLead.missing.name) })}</Marked>
                        ) : paperLead?.paper && paperLead.standing === 'expiring' ? (
                            <Marked standing="soon">{t('myVehicle.papers.ends', { paper: paperName(paperLead.paper, t, { sentence: true }), date: paperDay(paperLead.paper.expires_at) })}</Marked>
                        ) : papers.papers.length ? (
                            <Marked standing="good">{t('myVehicle.papers.allValid')}</Marked>
                        ) : (
                            <Body fontSize={13} tone="secondary" numberOfLines={1}>
                                {papers.known ? t('myVehicle.papers.none') : ''}
                            </Body>
                        )}
                    </SummaryRow>
                    <SummaryRow icon="trailer" label={t('myVehicle.rows.trailer')} onPress={onTrailer} testID="vehicle-trailer">
                        <Body fontSize={13} tone="secondary" numberOfLines={1}>
                            {coupled.length ? (
                                <>
                                    <Body fontFamily="$mono" fontSize={13} color="$textSecondary">
                                        {coupled[0].plate_number ?? trailerTitle(coupled[0]) ?? t('trailer.unnamed')}
                                    </Body>
                                    {coupled.length > 1 ? ` · ${t('myVehicle.trailer.more', { count: coupled.length - 1 })}` : ` · ${t('myVehicle.trailer.attached')}`}
                                </>
                            ) : trailers.isLoading ? (
                                ''
                            ) : (
                                t('myVehicle.trailer.none')
                            )}
                        </Body>
                    </SummaryRow>
                </Card>

                {/* Idea D's logbook, as one more way in: secondary to the rows above. */}
                {onHistory ? (
                    <Card flush paddingVertical={0} testID="vehicle-history-entry">
                        <SummaryRow first icon="history" label={t('myVehicle.rows.history')} onPress={onHistory} testID="vehicle-history">
                            <Body fontSize={13} tone="secondary" numberOfLines={1}>
                                {t('myVehicle.history.summary')}
                            </Body>
                        </SummaryRow>
                    </Card>
                ) : null}
            </Screen>

            {/* H: correcting the odometer. */}
            <SheetModal visible={correcting} onClose={() => setCorrecting(false)} dismissLabel={t('common.cancel')} testID="vehicle-odometer-sheet">
                <YStack backgroundColor="$surface" borderTopLeftRadius={24} borderTopRightRadius={24} paddingHorizontal={16} paddingTop={20} paddingBottom={32} gap={12}>
                    <Body fontSize={20} fontWeight="800">
                        {t('myVehicle.odometer.correctTitle')}
                    </Body>
                    <Secondary fontSize={14}>{odometer ? t('myVehicle.odometer.correctNow', { reading: `${reading(odometer.value)} ${unit}` }) : t('myVehicle.odometer.correctFirst')}</Secondary>
                    <YStack gap={6}>
                        <Body fontSize={13} fontWeight="700" tone="secondary">
                            {t('myVehicle.odometer.field')}
                        </Body>
                        <XStack alignItems="center" height={52} paddingHorizontal={14} borderRadius={14} backgroundColor="$background" borderWidth={1.5} borderColor="$primary">
                            <TextInput
                                value={typed}
                                onChangeText={setTyped}
                                keyboardType="number-pad"
                                autoFocus
                                placeholder={odometer ? reading(odometer.value) : ''}
                                placeholderTextColor={muted}
                                style={{ flex: 1, fontSize: 20, fontFamily: fontFaces.mono[600], color: ink, paddingVertical: 0 }}
                                accessibilityLabel={t('myVehicle.odometer.field')}
                                testID="vehicle-odometer-input"
                            />
                            <Body fontSize={14} fontWeight="700" tone="secondary">
                                {unit}
                            </Body>
                        </XStack>
                    </YStack>
                    {odometerUpdate.outcome === 'ignored' ? <Banner tone="warning" message={t('me.vehicle.readingIgnored')} testID="vehicle-odometer-ignored" /> : null}
                    {odometerUpdate.outcome === 'failed' ? <Banner tone="danger" message={t('me.vehicle.readingFailed')} testID="vehicle-odometer-failed" /> : null}
                    <XStack gap={8}>
                        <PairButton kind="secondary" label={t('common.cancel')} onPress={() => setCorrecting(false)} testID="vehicle-odometer-cancel" />
                        <PairButton label={t('me.vehicle.saveReading')} disabled={!readingValid} loading={odometerUpdate.isSaving} onPress={saveReading} testID="vehicle-odometer-save" />
                    </XStack>
                </YStack>
            </SheetModal>
        </YStack>
    );
}

export default MyVehicleScreen;
