/**
 * Repairs — design round 3, Vehicle idea B's Repairs tab (`VehicleB.dc.html`),
 * opened from My vehicle's Repairs row.
 *
 * The vehicle in the header (its name, plate and odometer, and Change), then
 * three groups for this vehicle only: the open issues on it, whoever reported
 * them; the work dispatch has booked for it (read only: a work order is
 * dispatch's plan for the issue, not the driver's to edit); and when it is
 * next due for service. "Report a problem on <plate>" at the foot.
 *
 * Idea B's tabs are not drawn: My vehicle (idea A) is the overview, and each
 * of its rows opens its own screen, this one among them.
 */
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body, Secondary } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { formatClock, formatDay, formatNumber } from '../../format';
import { useVehicle, odometerOf } from '../../data/useVehicle';
import { useVehicleIssues, useVehicleWorkOrders, useServiceSchedule, type WorkOrderRecord } from '../../data/useVehicleRecords';
import type { IssueRecord } from '../../data/useIssues';
import { humanizeStatus } from '../../theme/status';
import { SectionLabel } from '../me/parts';
import { isOpenIssue, needsYou } from '../me/issueTaxonomy';
import { NeedsYouChip, PriorityChip, StatusChip, Sx, typeLabel, whenFiled } from '../me/issueParts';
import { FootBar } from '../inspection/parts';
import { serviceLine } from './words';
import { HeaderAction, Pill, VehicleHeader, VIcon } from './parts';
import { useTopInset } from '../../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;

/** Where an issue came from, in the driver's words: "Reported by you", "From check 23 Nov". */
function originOf(issue: IssueRecord, driverName: string | undefined, t: T): string | undefined {
    const tags = (issue.tags ?? []).map((tag) => String(tag).toLowerCase());
    if (tags.includes('inspection') || issue.type === 'inspection') return t('myVehicle.repairs.fromCheck', { date: formatDay(issue.created_at) });
    if (driverName && issue.reporter_name && issue.reporter_name === driverName) return t('myVehicle.repairs.byYou');
    return issue.reporter_name ? t('myVehicle.repairs.by', { name: issue.reporter_name }) : undefined;
}

function IssueCard({ issue, driverName, onPress, t }: { issue: IssueRecord; driverName?: string; onPress?: () => void; t: T }) {
    const origin = originOf(issue, driverName, t);
    return (
        <YStack gap={8} paddingVertical={12} paddingHorizontal={14} borderRadius={18} borderWidth={1} borderColor="$border" backgroundColor="$surface" onPress={onPress} pressStyle={onPress ? { opacity: 0.8 } : undefined} accessibilityRole={onPress ? 'button' : undefined} testID={`repairs-issue-${issue.id}`}>
            <XStack alignItems="flex-start" gap={10}>
                <Body flex={1} fontSize={16} lineHeight={20} fontWeight="800" numberOfLines={2}>
                    {issue.title || issue.report || typeLabel(issue.type, t) || t('issues.untitled', { defaultValue: 'Issue' })}
                </Body>
                <Secondary fontSize={13}>{whenFiled(issue.created_at, t)}</Secondary>
            </XStack>
            <XStack gap={6} flexWrap="wrap">
                <PriorityChip priority={issue.priority} t={t} />
                {needsYou(issue.status) ? <NeedsYouChip t={t} /> : <StatusChip status={issue.status} t={t} />}
                {origin ? <Sx>{origin}</Sx> : null}
            </XStack>
        </YStack>
    );
}

function WorkCard({ order, t }: { order: WorkOrderRecord; t: T }) {
    const where = (order.meta?.location as string | undefined) ?? order.assignee_name ?? undefined;
    const when = order.due_at ? `${formatDay(order.due_at, { weekday: true })}, ${formatClock(order.due_at)}` : undefined;
    const issueTitle = order.issue?.title;
    return (
        <YStack gap={6} paddingVertical={12} paddingHorizontal={14} borderRadius={18} borderWidth={1} borderColor="$border" backgroundColor="$surface" testID={`repairs-work-${order.id}`}>
            <XStack alignItems="flex-start" gap={10}>
                <Body flex={1} fontSize={16} lineHeight={20} fontWeight="800" numberOfLines={2}>
                    {order.subject || t('myVehicle.repairs.workOrder')}
                </Body>
                {order.code ? (
                    <Body fontFamily="$mono" fontSize={13} color="$textSecondary" selectable>
                        {order.code}
                    </Body>
                ) : null}
            </XStack>
            {where || when ? (
                <Body fontSize={14} color="$textSecondary">
                    {[where, when].filter(Boolean).join(' · ')}
                </Body>
            ) : null}
            <XStack gap={6} flexWrap="wrap">
                <Pill tone="brand" icon="calendar">
                    {order.status ? humanizeStatus(order.status) : t('myVehicle.repairs.booked')}
                </Pill>
                {issueTitle ? <Pill>{t('myVehicle.repairs.fromIssue', { title: issueTitle })}</Pill> : null}
            </XStack>
        </YStack>
    );
}

export function VehicleRepairsScreen({
    vehicleId,
    driverName,
    reloadToken = 0,
    onBack,
    onChangeVehicle,
    onOpenIssue,
    onReportIssue,
}: {
    vehicleId?: string;
    /** The signed-in driver's name, to say "Reported by you". */
    driverName?: string;
    reloadToken?: number;
    onBack?: () => void;
    onChangeVehicle?: () => void;
    onOpenIssue?: (issue: IssueRecord) => void;
    onReportIssue?: () => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const { vehicle } = useVehicle(vehicleId, undefined, reloadToken);
    const issues = useVehicleIssues(vehicleId, reloadToken);
    const work = useVehicleWorkOrders(vehicleId, reloadToken);
    const service = useServiceSchedule(vehicleId, reloadToken);

    const open = issues.issues.filter((issue) => isOpenIssue(issue));
    const booked = [...work.booked].sort((a, b) => String(a.due_at ?? '9').localeCompare(String(b.due_at ?? '9')));
    const next = service.next;
    const plate = vehicle?.plate_number ?? undefined;
    const odometer = odometerOf(vehicle);
    const name = vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || t('vehicle.unnamed');
    const unit = vehicle?.odometer_unit ?? 'km';

    const nextParts: string[] = [];
    if (next?.next_due_odometer) nextParts.push(t('myVehicle.service.atReading', { reading: formatNumber(next.next_due_odometer), unit: next.odometer_unit ?? unit }));
    if (next?.next_due_date) nextParts.push(formatDay(next.next_due_date));

    return (
        <YStack flex={1} backgroundColor="$background" testID="vehicle-repairs">
            <VehicleHeader
                topInset={topInset}
                title={name}
                backLabel={t('common.back')}
                onBack={onBack}
                sub={
                    <Secondary fontSize={13} numberOfLines={1}>
                        {plate ? (
                            <Body fontFamily="$mono" fontSize={13} fontWeight="600">
                                {plate}
                            </Body>
                        ) : null}
                        {plate && odometer ? ' · ' : ''}
                        {odometer ? (
                            <>
                                <Body fontFamily="$mono" fontSize={13} fontWeight="600">
                                    {formatNumber(Math.round(odometer.value))}
                                </Body>
                                {` ${unit}`}
                            </>
                        ) : null}
                    </Secondary>
                }
                action={onChangeVehicle ? <HeaderAction label={t('myVehicle.changeShort')} onPress={onChangeVehicle} testID="repairs-change" /> : undefined}
                testID="repairs-header"
            />
            <ScrollView style={screen} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24, gap: 8 }}>
                <SectionLabel>{t('myVehicle.repairs.openIssues')}</SectionLabel>
                {issues.isLoading ? (
                    <Skeleton height={86} borderRadius={18} />
                ) : open.length ? (
                    open.map((issue) => <IssueCard key={issue.id} issue={issue} driverName={driverName} onPress={onOpenIssue ? () => onOpenIssue(issue) : undefined} t={t} />)
                ) : (
                    <Secondary fontSize={14} testID="repairs-no-issues">
                        {issues.failed ? t('myVehicle.repairs.issuesFailed') : t('myVehicle.repairs.noIssues')}
                    </Secondary>
                )}

                <YStack paddingTop={8}>
                    <SectionLabel>{t('myVehicle.repairs.bookedWork')}</SectionLabel>
                </YStack>
                {work.isLoading ? (
                    <Skeleton height={96} borderRadius={18} />
                ) : booked.length ? (
                    booked.map((order) => <WorkCard key={order.id} order={order} t={t} />)
                ) : (
                    <Secondary fontSize={14} testID="repairs-no-work">
                        {work.failed ? t('myVehicle.repairs.workFailed') : t('myVehicle.repairs.noWork')}
                    </Secondary>
                )}

                <YStack paddingTop={8}>
                    <SectionLabel>{t('myVehicle.repairs.service')}</SectionLabel>
                </YStack>
                {next ? (
                    <XStack alignItems="center" gap={12} paddingVertical={12} paddingHorizontal={14} borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="repairs-service">
                        <YStack width={36} height={36} borderRadius={18} backgroundColor={next.is_due ? '$dangerFill' : '$warningFill'} alignItems="center" justifyContent="center" flexShrink={0}>
                            <VIcon name="wrench" size={18} color={next.is_due ? 'dangerText' : 'warningText'} />
                        </YStack>
                        <YStack flex={1} gap={2}>
                            <Body fontSize={15} fontWeight="800">
                                {serviceLine(next, t)}
                            </Body>
                            {nextParts.length ? (
                                <Secondary fontSize={13}>{nextParts.length > 1 ? t('myVehicle.service.whicheverFirst', { first: nextParts[0], second: nextParts[1] }) : t('myVehicle.service.at', { when: nextParts[0] })}</Secondary>
                            ) : null}
                        </YStack>
                    </XStack>
                ) : (
                    <Secondary fontSize={14} testID="repairs-no-service">
                        {t('myVehicle.repairs.noService')}
                    </Secondary>
                )}
            </ScrollView>
            {onReportIssue ? (
                <FootBar>
                    <XStack height={60} borderRadius={16} alignItems="center" justifyContent="center" gap={6} backgroundColor="$primary" onPress={onReportIssue} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" testID="repairs-report">
                        <Body fontSize={18} fontWeight="800" color="$onPrimary" numberOfLines={1}>
                            {plate ? t('myVehicle.repairs.reportOn') : t('myVehicle.report')}
                            {plate ? (
                                <Body fontFamily="$mono" fontSize={18} fontWeight="600" color="$onPrimary">
                                    {` ${plate}`}
                                </Body>
                            ) : null}
                        </Body>
                    </XStack>
                </FootBar>
            ) : null}
        </YStack>
    );
}

export default VehicleRepairsScreen;
