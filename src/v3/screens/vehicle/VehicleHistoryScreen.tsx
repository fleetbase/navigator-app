/**
 * History — design round 3, Vehicle idea D (`VehicleD.dc.html`): the vehicle's
 * logbook, opened from My vehicle's History row.
 *
 * The vehicle in the header (its photo or drawing, name, plate and Change),
 * where it stands in one line (the last check, open issues, the odometer),
 * filters for one kind of entry, then every check, fill-up, issue, repair and
 * trailer change, newest first, by day, each saying who did it and opening its
 * own screen. "Add to the logbook" offers the three things a driver adds:
 * a check, a fill-up, a problem.
 *
 * One read (`GET /v1/vehicles/{id}/activity`, FleetOps 0.7.4) brings all five
 * kinds, trailer coupling included, which nothing else returns per vehicle.
 */
import { useMemo, useState } from 'react';
import { Image } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { FlatList } from '../../ui/Scroll';
import { Body, Secondary } from '../../ui/Text';
import { EmptyState, Skeleton } from '../../ui/Banner';
import { FailureState } from '../../ui/FailureState';
import { SheetModal } from '../../ui/SheetModal';
import { useTranslation } from '../../i18n/useTranslation';
import { useSync } from '../../shell';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { formatClock, formatDay, formatMoney, formatNumber } from '../../format';
import { useVehicle, odometerOf, vehiclePhotoOf } from '../../data/useVehicle';
import { formatVolume, type FuelReportRecord } from '../../data/useFuelReports';
import type { IssueRecord } from '../../data/useIssues';
import type { InspectionSubmissionRecord } from '../../data/useInspections';
import { useVehicleActivity, useVehicleIssues, type VehicleEvent, type VehicleEventKind } from '../../data/useVehicleRecords';
import { humanizeStatus } from '../../theme/status';
import { Chip, useColor } from '../me/parts';
import { groupOf, isOpenIssue, priorityLook } from '../me/issueTaxonomy';
import { priorityLabel, groupLabel } from '../me/issueParts';
import { FootBar } from '../inspection/parts';
import { HeaderAction, VanDrawing, VehicleHeader, VIcon, type VehicleIconName } from './parts';
import { bookedWhen, sameDay } from './words';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;
type Filter = 'all' | 'check' | 'issue' | 'fuel' | 'repair';
const FILTERS: Filter[] = ['all', 'check', 'issue', 'fuel', 'repair'];

const LOOK: Record<VehicleEventKind, { icon: VehicleIconName; fill: string; ink: string }> = {
    check: { icon: 'check', fill: '$successFill', ink: 'successText' },
    fuel: { icon: 'fuel', fill: '$infoFill', ink: 'infoText' },
    issue: { icon: 'issue', fill: '$warningFill', ink: 'warningText' },
    repair: { icon: 'wrench', fill: '$surfaceRaised', ink: 'textSecondary' },
    trailer: { icon: 'trailer', fill: '$surfaceRaised', ink: 'textSecondary' },
};

/** "TODAY", "MON 23 NOV": the day an entry falls on. */
function dayLabel(iso: string, t: T): string {
    return sameDay(iso) ? t('myVehicle.history.today') : formatDay(iso, { weekday: true });
}

const byWho = (event: VehicleEvent, t: T): string | undefined => {
    if (event.by?.you) return t('myVehicle.history.byYou');
    if (event.kind === 'repair') return t('myVehicle.history.byDispatch');
    return event.by?.name ? t('myVehicle.history.by', { name: event.by.name }) : undefined;
};

/** Title and line under it, in the mockup's words. */
function describe(event: VehicleEvent, t: T): { title: string; mono?: string; line?: string; look: (typeof LOOK)[VehicleEventKind] } {
    const record = event.record as Record<string, unknown>;
    const who = byWho(event, t);
    switch (event.kind) {
        case 'check': {
            const submission = record as InspectionSubmissionRecord;
            const failed = event.action === 'failed';
            const noted = Number(submission.failed_items ?? 0) || 0;
            const title = failed ? t('myVehicle.history.checkFailed') : noted ? t('myVehicle.history.checkPassedNoted', { count: noted }) : t('myVehicle.history.checkPassed');
            return { title, line: [submission.form_name, who].filter(Boolean).join(' · '), look: failed ? { ...LOOK.check, fill: '$dangerFill', ink: 'dangerText' } : LOOK.check };
        }
        case 'fuel': {
            const report = record as unknown as FuelReportRecord;
            const amount = report.amount != null && report.amount !== '' ? formatMoney(report.amount, report.currency ?? 'USD') : undefined;
            return { title: [t('myVehicle.history.fillUp'), formatVolume(report), amount].filter(Boolean).join(' · '), line: [report.station, who].filter(Boolean).join(' · '), look: LOOK.fuel };
        }
        case 'issue': {
            const issue = record as unknown as IssueRecord;
            const look = priorityLook(issue.priority);
            const mark = look.shape === 'square' ? '■' : look.shape === 'diamond' ? '◆' : '●';
            const urgency = priorityLabel(issue.priority, t);
            const status = groupLabel(groupOf(issue.status), t);
            return {
                title: t('myVehicle.history.issue', { title: issue.title || issue.report || '' }),
                line: [urgency ? `${mark} ${urgency}` : undefined, t('myVehicle.history.nowStatus', { status })].filter(Boolean).join(' · '),
                look: look.tone === 'danger' ? { ...LOOK.issue, fill: '$dangerFill', ink: 'dangerText' } : LOOK.issue,
            };
        }
        case 'repair': {
            const due = record.due_at as string | undefined;
            const where = ((record.meta as Record<string, unknown> | undefined)?.location as string | undefined) ?? (record.assignee_name as string | undefined);
            return {
                title: event.action === 'completed' ? t('myVehicle.history.repairDone') : t('myVehicle.history.repairBooked'),
                mono: (record.code as string | undefined) ?? undefined,
                line: [[where, due ? bookedWhen(due) : undefined].filter(Boolean).join(', '), who].filter(Boolean).join(' · '),
                look: LOOK.repair,
            };
        }
        case 'trailer': {
            const trailer = record.trailer as { name?: string | null; plate_number?: string | null } | undefined;
            return {
                title: event.action === 'detached' ? t('myVehicle.history.trailerDetached') : t('myVehicle.history.trailerAttached'),
                mono: trailer?.plate_number ?? trailer?.name ?? undefined,
                line: who,
                look: LOOK.trailer,
            };
        }
        default:
            return { title: humanizeStatus(String(event.kind)), look: LOOK.repair };
    }
}

type Row = { type: 'day'; key: string; label: string } | { type: 'event'; key: string; event: VehicleEvent };

export function VehicleHistoryScreen({
    vehicleId,
    reloadToken = 0,
    onBack,
    onChangeVehicle,
    onOpenCheck,
    onOpenFill,
    onOpenIssue,
    onOpenRepairs,
    onOpenTrailer,
    onStartCheck,
    onLogFill,
    onReportIssue,
}: {
    vehicleId?: string;
    reloadToken?: number;
    onBack?: () => void;
    onChangeVehicle?: () => void;
    onOpenCheck?: (submission: InspectionSubmissionRecord) => void;
    onOpenFill?: (report: FuelReportRecord) => void;
    onOpenIssue?: (issue: IssueRecord) => void;
    onOpenRepairs?: () => void;
    onOpenTrailer?: () => void;
    onStartCheck?: () => void;
    onLogFill?: () => void;
    onReportIssue?: () => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const screen = useScreenStyle();
    const line = useColor('border');
    const { vehicle } = useVehicle(vehicleId, undefined, reloadToken);
    const activity = useVehicleActivity(vehicleId, reloadToken);
    const issues = useVehicleIssues(vehicleId, reloadToken);
    const [filter, setFilter] = useState<Filter>('all');
    const [adding, setAdding] = useState(false);

    const name = vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || t('vehicle.unnamed');
    const plate = vehicle?.plate_number ?? undefined;
    const photo = vehiclePhotoOf(vehicle);
    const odometer = odometerOf(vehicle);
    const lastCheck = activity.events.find((event) => event.kind === 'check');
    const openCount = issues.issues.filter((issue) => isOpenIssue(issue)).length;

    const rows = useMemo(() => {
        const out: Row[] = [];
        let day = '';
        for (const event of activity.events) {
            if (filter !== 'all' && event.kind !== filter) continue;
            const label = dayLabel(event.at, t);
            if (label !== day) {
                day = label;
                out.push({ type: 'day', key: `day-${event.at.slice(0, 10)}-${out.length}`, label });
            }
            out.push({ type: 'event', key: event.id, event });
        }
        return out;
    }, [activity.events, filter, t]);

    const open = (event: VehicleEvent) => {
        const record = event.record as Record<string, unknown>;
        if (event.kind === 'check') return onOpenCheck ? () => onOpenCheck(record as InspectionSubmissionRecord) : undefined;
        if (event.kind === 'fuel') return onOpenFill ? () => onOpenFill(record as unknown as FuelReportRecord) : undefined;
        if (event.kind === 'issue') return onOpenIssue ? () => onOpenIssue(record as unknown as IssueRecord) : undefined;
        if (event.kind === 'repair') return onOpenRepairs;
        return onOpenTrailer;
    };

    const renderItem = ({ item }: { item: Row }) => {
        // The line the entries hang on, drawn a row at a time so it scrolls with them.
        const rail = <YStack position="absolute" left={15} top={0} bottom={0} width={2} backgroundColor={line} />;
        if (item.type === 'day') {
            return (
                <YStack>
                    {rail}
                <Body paddingLeft={44} paddingBottom={8} paddingTop={4} fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} tone="secondary" textTransform="uppercase">
                    {item.label}
                </Body>
                </YStack>
            );
        }
        const { event } = item;
        const said = describe(event, t);
        const onPress = open(event);
        return (
            <XStack gap={12} paddingBottom={12} onPress={onPress} pressStyle={onPress ? { opacity: 0.7 } : undefined} accessibilityRole={onPress ? 'button' : undefined} testID={`history-${event.id}`}>
                {rail}
                <YStack width={32} height={32} borderRadius={16} alignItems="center" justifyContent="center" backgroundColor="$background" flexShrink={0} zIndex={1}>
                    <YStack position="absolute" top={0} left={0} right={0} bottom={0} borderRadius={16} backgroundColor={said.look.fill as never} />
                    <VIcon name={said.look.icon} size={16} color={said.look.ink} />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2} paddingTop={1}>
                    <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={2}>
                        {said.title}
                        {said.mono ? (
                            <>
                                {' · '}
                                <Body fontFamily="$mono" fontSize={15} fontWeight="600">
                                    {said.mono}
                                </Body>
                            </>
                        ) : null}
                    </Body>
                    {said.line ? (
                        <Secondary fontSize={13} lineHeight={18} numberOfLines={2}>
                            {said.line}
                        </Secondary>
                    ) : null}
                </YStack>
                <Secondary fontSize={12} paddingTop={3} tabular>
                    {formatClock(event.at)}
                </Secondary>
            </XStack>
        );
    };

    const checkPassed = lastCheck && lastCheck.action !== 'failed';

    return (
        <YStack flex={1} backgroundColor="$background" testID="vehicle-history-screen">
            <VehicleHeader
                topInset={topInset}
                title={name}
                backLabel={t('common.back')}
                onBack={onBack}
                leading={
                    <YStack width={56} height={44} borderRadius={10} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center" overflow="hidden" flexShrink={0}>
                        {photo ? <Image source={{ uri: photo }} style={{ width: 56, height: 44 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <VanDrawing width={36} strokeWidth={5} />}
                    </YStack>
                }
                sub={
                    plate ? (
                        <Body fontFamily="$mono" fontSize={13} fontWeight="600" color="$textSecondary" numberOfLines={1}>
                            {plate}
                        </Body>
                    ) : undefined
                }
                action={onChangeVehicle ? <HeaderAction label={t('myVehicle.changeShort')} onPress={onChangeVehicle} testID="history-change" /> : undefined}
                testID="history-header"
            />

            {/* Where it stands, in one line. */}
            <XStack marginHorizontal={16} alignItems="center" gap={10} paddingVertical={10} paddingHorizontal={12} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID="history-standing">
                {lastCheck ? (
                    <XStack alignItems="center" gap={5} flexShrink={0}>
                        {checkPassed ? <VIcon name="tick" size={12} color="successText" strokeWidth={4} /> : null}
                        <Body fontSize={13} fontWeight="800" tone={checkPassed ? 'success' : 'danger'} numberOfLines={1}>
                            {checkPassed ? t('myVehicle.history.checkPassedShort') : `■ ${t('myVehicle.history.checkFailedShort')}`}
                        </Body>
                    </XStack>
                ) : null}
                {lastCheck ? <Body color="$border">|</Body> : null}
                <Body fontSize={13} fontWeight="800" tone={openCount ? 'danger' : 'success'} numberOfLines={1} flexShrink={0}>
                    {openCount ? `■ ${t('myVehicle.history.openIssues', { count: openCount })}` : `✓ ${t('myVehicle.issues.noneOpen')}`}
                </Body>
                {odometer ? (
                    <>
                        <Body color="$border">|</Body>
                        <Body fontFamily="$mono" fontSize={13} color="$textSecondary" numberOfLines={1}>
                            {`${formatNumber(Math.round(odometer.value))} ${vehicle?.odometer_unit ?? 'km'}`}
                        </Body>
                    </>
                ) : null}
            </XStack>

            <XStack gap={6} paddingHorizontal={16} paddingTop={12} paddingBottom={8} accessibilityRole="radiogroup" testID="history-filters">
                {FILTERS.map((key) => (
                    <Chip key={key} label={t(`myVehicle.history.filter.${key}`)} selected={filter === key} onPress={() => setFilter(key)} testID={`history-filter-${key}`} />
                ))}
            </XStack>

            {activity.isLoading ? (
                <YStack flex={1} paddingHorizontal={16} gap={12} paddingTop={4}>
                    <Skeleton height={44} borderRadius={12} />
                    <Skeleton height={44} borderRadius={12} />
                    <Skeleton height={44} borderRadius={12} />
                </YStack>
            ) : activity.failed ? (
                <YStack flex={1} padding={16} justifyContent="center">
                    <FailureState error={activity.error as never} isOnline={isOnline} onRetry={activity.retry} t={t} testID="history-error" />
                </YStack>
            ) : (
                <YStack flex={1}>
                    <FlatList
                        style={screen}
                        data={rows}
                        keyExtractor={(row) => row.key}
                        renderItem={renderItem}
                        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16 }}
                        refreshControl={<PullRefresh refreshing={activity.isRefreshing} onRefresh={activity.refresh} />}
                        onEndReached={activity.hasMore ? activity.loadMore : undefined}
                        onEndReachedThreshold={0.4}
                        ListEmptyComponent={
                            <YStack flex={1} justifyContent="center" backgroundColor="$background">
                                <EmptyState testID="history-empty" title={filter === 'all' ? t('myVehicle.history.emptyTitle') : t('myVehicle.history.emptyFiltered')} body={filter === 'all' ? t('myVehicle.history.emptyBody') : undefined} />
                            </YStack>
                        }
                    />
                </YStack>
            )}

            {onStartCheck || onLogFill || onReportIssue ? (
                <FootBar divided>
                    <XStack height={60} borderRadius={16} alignItems="center" justifyContent="center" gap={10} backgroundColor="$primary" onPress={() => setAdding(true)} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" accessibilityLabel={t('myVehicle.history.add')} testID="history-add">
                        <VIcon name="plus" size={20} color="onPrimary" strokeWidth={2.8} />
                        <Body fontSize={18} fontWeight="800" color="$onPrimary">
                            {t('myVehicle.history.add')}
                        </Body>
                    </XStack>
                </FootBar>
            ) : null}

            <SheetModal visible={adding} onClose={() => setAdding(false)} dismissLabel={t('common.cancel')} testID="history-add-sheet">
                <YStack backgroundColor="$surface" borderTopLeftRadius={24} borderTopRightRadius={24} paddingHorizontal={16} paddingTop={20} paddingBottom={32} gap={8}>
                    <Body fontSize={20} fontWeight="800" paddingBottom={4}>
                        {t('myVehicle.history.add')}
                    </Body>
                    {(
                        [
                            ['check', t('myVehicle.history.addCheck'), onStartCheck],
                            ['fuel', t('myVehicle.history.addFill'), onLogFill],
                            ['issue', t('myVehicle.history.addIssue'), onReportIssue],
                        ] as [VehicleIconName, string, (() => void) | undefined][]
                    )
                        .filter(([, , go]) => !!go)
                        .map(([icon, label, go]) => (
                            <XStack
                                key={icon}
                                height={56}
                                alignItems="center"
                                gap={12}
                                paddingHorizontal={14}
                                borderRadius={16}
                                borderWidth={1}
                                borderColor="$border"
                                backgroundColor="$background"
                                onPress={() => {
                                    setAdding(false);
                                    go?.();
                                }}
                                pressStyle={{ opacity: 0.8 }}
                                accessibilityRole="button"
                                testID={`history-add-${icon}`}
                            >
                                <VIcon name={icon} color="infoText" />
                                <Body flex={1} fontSize={16} fontWeight="800">
                                    {label}
                                </Body>
                                <VIcon name="chevron" size={16} color="textMuted" />
                            </XStack>
                        ))}
                </YStack>
            </SheetModal>
        </YStack>
    );
}

export default VehicleHistoryScreen;
