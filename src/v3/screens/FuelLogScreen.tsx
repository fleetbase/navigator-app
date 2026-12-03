/**
 * Fuel: the log — design round 3, combined fuel 1 (FuelLog, s166), with its
 * empty state from FuelStates (I).
 *
 * Me › Fuel opens here. This week, this month or all; the totals, litres and
 * economy cover what is shown. The vehicle menu narrows it to one (My
 * vehicle's Fuel row opens it narrowed, `vehicleId`). "Log a fill-up" opens
 * the receipt camera.
 *
 * Each row says where it stands in a word and a mark: Saved on phone (still in
 * the queue), Sent, Verified, Rejected. Fill-ups waiting for signal come from
 * the queue itself (data/useFuelReports, `useFuelLog`), so one saved a moment
 * ago with no signal is here already, and turns to Sent once it has gone.
 *
 * **The figures are worked out in the app** from the newest fifty reports the
 * list asks for: the server has no totals and no date filter, so "All" is the
 * newest fifty. Economy needs two fill-ups on one vehicle in a row; until then
 * the box says "needs one more fill-up".
 */
import { useCallback, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { useTranslation } from '../i18n/useTranslation';
import { currentLocale } from '../i18n';
import { useSync } from '../shell';
import { useSettings } from '../settings';
import { useFuelLog, type FuelReportRecord, type FuelRow } from '../data';
import { FootBar, useInk } from './inspection/parts';
import { averageEconomy, latestReport } from './me/fuelSummary';
import { usePendingRemoval, undoRemoval } from './fuel/session';
import { ChoiceRow, FuelIcon, FuelSheet, RoundBack, Standing, UndoToast, filledAt, majorOf, money, standingOf, unitsFor, vehicleLabel, whenText } from './fuel/parts';
import { useTopInset } from '../navigation/useTopInset';
import { PullRefresh } from '../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;
type Period = 'week' | 'month' | 'all';

const num = (v: unknown): number | undefined => {
    if (v == null || v === '') return undefined;
    const n = typeof v === 'string' ? Number(v) : (v as number);
    return Number.isFinite(n) ? n : undefined;
};

/** Monday of this week, at midnight. */
function startOfWeek(now: Date): Date {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d;
}

function inPeriod(report: FuelReportRecord, period: Period, now: Date): boolean {
    if (period === 'all') return true;
    const at = new Date(filledAt(report) ?? '');
    if (Number.isNaN(at.getTime())) return report.local != null;
    if (period === 'month') return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth();
    return at >= startOfWeek(now);
}

interface VehicleSpend {
    key: string;
    name: string;
    plate?: string | null;
    amount: number;
    volume: number;
}

export function FuelLogScreen({
    driverId,
    vehicleId,
    reloadToken,
    onBack,
    onOpenReport,
    onCreate,
}: {
    driverId?: string;
    /**
     * Only the fill-ups on this vehicle (public id), as My vehicle's Fuel row
     * opens it. The menu starts there and can still widen it to all.
     */
    vehicleId?: string;
    /** Bumped by the navigator on focus, so a new fill shows on return. */
    reloadToken?: number;
    onBack?: () => void;
    /** Carries the previous fill too, so the fill-up can show the tank's economy without asking again. */
    onOpenReport?: (row: { report: FuelReportRecord; previous?: FuelReportRecord }) => void;
    /** Log a fill-up: the vehicle the log is narrowed to, and the newest fill for the odometer check. */
    onCreate?: (context: { vehicleId?: string; last?: FuelReportRecord }) => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const ink = useInk();
    const { units } = useSettings();
    const { isOnline } = useSync();
    const { rows: allRows, reports, isLoading, isRefreshing, failed, error, refresh, retry } = useFuelLog(driverId, reloadToken);
    const removing = usePendingRemoval();
    const [period, setPeriod] = useState<Period>('month');
    const [vehicle, setVehicle] = useState<string | undefined>(vehicleId);
    const [menu, setMenu] = useState(false);
    const now = new Date();
    const monthName = now.toLocaleDateString(currentLocale(), { month: 'long' });

    /** Every vehicle the driver has filled up, for the menu. */
    const vehicles = useMemo(() => {
        const seen = new Map<string, { id: string; name: string; plate?: string | null }>();
        for (const row of allRows) {
            const v = row.report.vehicle;
            if (v?.id && !seen.has(v.id)) seen.set(v.id, { id: v.id, name: vehicleLabel(v) ?? v.id, plate: v.plate_number });
        }
        return [...seen.values()];
    }, [allRows]);

    const rows = useMemo(
        () => allRows.filter((row) => row.report.id !== removing?.id && (!vehicle || row.report.vehicle?.id === vehicle) && inPeriod(row.report, period, now)),
        // `now` moves on every render; the period it falls in does not, often enough.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [allRows, removing?.id, vehicle, period]
    );

    /* -- The figures over what is shown. --------------------------------------------- */
    const summary = useMemo(() => {
        const costed = rows.filter((row) => num(row.report.amount) != null);
        const currencies = new Set(costed.map((row) => (row.report.currency ?? '').toUpperCase()));
        const currency = currencies.size === 1 ? costed[0].report.currency : undefined;
        const spent = currency ? costed.reduce((sum, row) => sum + (majorOf(row.report.amount, currency) ?? 0), 0) : undefined;
        const measured = rows.filter((row) => num(row.report.volume) != null);
        const unitsSeen = new Set(measured.map((row) => (row.report.metric_unit ?? '').toLowerCase()));
        const volumeUnit = unitsSeen.size === 1 ? measured[0].report.metric_unit : undefined;
        const volume = volumeUnit ? measured.reduce((sum, row) => sum + (num(row.report.volume) ?? 0), 0) : undefined;
        const economy = averageEconomy(rows);
        // One bar per vehicle, when more than one was driven in what is shown.
        const byVehicle = new Map<string, VehicleSpend>();
        for (const row of rows) {
            const v = row.report.vehicle;
            const key = v?.id ?? v?.name ?? '—';
            const was = byVehicle.get(key) ?? { key, name: vehicleLabel(v) ?? t('fuel.log.noVehicle'), plate: v?.plate_number, amount: 0, volume: 0 };
            was.amount += currency ? (majorOf(row.report.amount, currency) ?? 0) : 0;
            was.volume += num(row.report.volume) ?? 0;
            byVehicle.set(key, was);
        }
        const split = [...byVehicle.values()].sort((a, b) => b.amount - a.amount || b.volume - a.volume);
        return { currency, spent, volume, volumeUnit, economy, split };
    }, [rows, t]);

    const several = summary.split.length > 1;
    const main = summary.split[0]?.key;
    const create = useCallback(() => onCreate?.({ vehicleId: vehicle, last: latestReport(reports, vehicle) }), [onCreate, reports, vehicle]);
    const chosen = vehicles.find((v) => v.id === vehicle);

    const header = (
        <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={12}>
            {onBack ? <RoundBack label={t('common.back')} onPress={onBack} testID="fuel-back" /> : null}
            <Body flex={1} fontSize={20} lineHeight={25} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                {t('fuel.log.title')}
            </Body>
            {vehicles.length > 1 || vehicle ? (
                <XStack alignItems="center" gap={6} height={40} paddingHorizontal={12} borderRadius={20} borderWidth={1} borderColor="$border" flexShrink={1} onPress={() => setMenu(true)} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" accessibilityLabel={t('fuel.log.vehicleMenu')} testID="fuel-vehicle-menu">
                    <Body fontSize={13} lineHeight={17} fontWeight="800" numberOfLines={1} flexShrink={1}>
                        {chosen?.name ?? (vehicle ? t('fuel.log.thisVehicle') : t('fuel.log.allVehicles'))}
                    </Body>
                    <FuelIcon name="chevronDown" size={14} strokeWidth={2.6} color={ink('textPrimary')} />
                </XStack>
            ) : null}
        </XStack>
    );

    const action = onCreate ? (
        <FootBar>
            <XStack height={60} alignItems="center" justifyContent="center" gap={10} borderRadius={16} backgroundColor="$primary" onPress={create} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" accessibilityLabel={t('fuel.log.add')} testID="fuel-add">
                <FuelIcon name="plus" size={20} strokeWidth={2.8} color={ink('onPrimary')} />
                <Body fontSize={18} lineHeight={23} fontWeight="800" color="$onPrimary">
                    {t('fuel.log.add')}
                </Body>
            </XStack>
        </FootBar>
    ) : null;

    const toast = removing ? (
        <YStack paddingHorizontal={16} paddingBottom={4}>
            <UndoToast text={t('fuel.removed')} undoLabel={t('fuel.undo')} onUndo={undoRemoval} testID="fuel-removed" />
        </YStack>
    ) : null;

    if (isLoading) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="fuel-loading">
                {header}
                <YStack paddingHorizontal={16} gap={12}>
                    <Skeleton height={50} borderRadius={16} />
                    <Skeleton height={120} borderRadius={18} />
                    <Skeleton height={204} borderRadius={18} />
                </YStack>
            </YStack>
        );
    }

    if (failed && !reports) {
        // A failed read must not take away the write: logging a fill-up is queueable.
        return (
            <YStack flex={1} backgroundColor="$background" testID="fuel-error">
                {header}
                <YStack flex={1} padding={16} justifyContent="center">
                    <FailureState error={error} isOnline={isOnline} onRetry={retry} t={t} testID="fuel-error" />
                </YStack>
                {action}
            </YStack>
        );
    }

    const economyUnit = summary.economy?.unit === 'mpg' ? t('fuel.log.mpg') : t('fuel.log.per100', { unit: unitsFor(units).distance });

    return (
        <YStack flex={1} backgroundColor="$background" testID="fuel-log">
            {header}
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingBottom: 16, gap: 12 }} refreshControl={<PullRefresh refreshing={isRefreshing} onRefresh={refresh} />}>
                {/* This week, this month, all. */}
                <XStack gap={4} padding={4} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessibilityRole="tablist" accessibilityLabel={t('fuel.log.period')}>
                    {(['week', 'month', 'all'] as Period[]).map((p) => (
                        <YStack
                            key={p}
                            flex={1}
                            height={40}
                            borderRadius={12}
                            alignItems="center"
                            justifyContent="center"
                            backgroundColor={period === p ? '$textPrimary' : 'transparent'}
                            onPress={() => setPeriod(p)}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: period === p }}
                            testID={`fuel-period-${p}`}
                        >
                            <Body fontSize={14} lineHeight={18} fontWeight="700" color={period === p ? '$background' : '$textSecondary'} numberOfLines={1}>
                                {p === 'week' ? t('fuel.log.thisWeek') : p === 'month' ? monthName : t('fuel.log.all')}
                            </Body>
                        </YStack>
                    ))}
                </XStack>

                {rows.length ? (
                    <>
                        {/* What is shown, summed: spent, litres and fill-ups, economy; one bar per vehicle. */}
                        <YStack padding={14} gap={12} borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fuel-summary">
                            <XStack gap={8}>
                                <Figure value={summary.spent != null ? money(summary.spent, summary.currency) : '—'} label={t('fuel.log.spent')} testID="fuel-spent" />
                                <Figure value={summary.volume != null ? `${summary.volume.toFixed(1)} ${summary.volumeUnit ?? ''}`.trim() : '—'} label={t('fuel.log.fillCount', { count: rows.length })} testID="fuel-volume" />
                                <Figure value={summary.economy ? summary.economy.value.toFixed(1) : '—'} label={summary.economy ? economyUnit : t('fuel.log.needsOneMore')} testID="fuel-economy" />
                            </XStack>
                            {several ? (
                                <YStack gap={6} testID="fuel-split">
                                    {summary.split.map((v, i) => {
                                        const share = summary.spent ? v.amount / summary.spent : summary.volume ? v.volume / summary.volume : 0;
                                        return (
                                            <YStack key={v.key} gap={6}>
                                                <XStack justifyContent="space-between" gap={8}>
                                                    <Body flexShrink={1} fontSize={13} lineHeight={17} fontWeight="700" numberOfLines={1}>
                                                        {v.name}
                                                        {v.plate ? (
                                                            <Body fontFamily="$mono" fontSize={13} fontWeight="500" tone="secondary">
                                                                {` · ${v.plate}`}
                                                            </Body>
                                                        ) : null}
                                                    </Body>
                                                    <Body fontSize={13} lineHeight={17} tabular tone="secondary">
                                                        {summary.spent != null ? money(v.amount, summary.currency) : `${v.volume.toFixed(1)} ${summary.volumeUnit ?? ''}`}
                                                    </Body>
                                                </XStack>
                                                <XStack height={6} borderRadius={3} backgroundColor="$border" overflow="hidden">
                                                    <YStack width={`${Math.max(2, Math.round(share * 100))}%`} borderRadius={3} backgroundColor="$primary" opacity={i === 0 ? 1 : 0.55} />
                                                </XStack>
                                            </YStack>
                                        );
                                    })}
                                </YStack>
                            ) : null}
                        </YStack>

                        {/* The fill-ups, newest first. A row opens the fill-up. */}
                        <YStack borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden" testID="fuel-rows">
                            {rows.map((row, index) => (
                                <FillRow key={row.report.id} row={row} first={index === 0} showVehicle={several && (row.report.vehicle?.id ?? row.report.vehicle?.name ?? '—') !== main} t={t} onPress={onOpenReport ? () => onOpenReport({ report: row.report, previous: row.previous }) : undefined} />
                            ))}
                        </YStack>
                    </>
                ) : (
                    // I: nothing yet.
                    <YStack flex={1} alignItems="center" justifyContent="center" gap={6} paddingVertical={40} testID="fuel-empty">
                        <Body fontSize={18} lineHeight={23} fontWeight="800" center>
                            {period === 'week' ? t('fuel.log.emptyWeek') : period === 'month' ? t('fuel.log.emptyMonth') : t('fuel.log.emptyAll')}
                        </Body>
                        <Body fontSize={14} lineHeight={20} tone="secondary" center>
                            {t('fuel.log.emptyBody')}
                        </Body>
                    </YStack>
                )}
            </ScrollView>
            {toast}
            {action}

            <FuelSheet visible={menu} onClose={() => setMenu(false)} title={t('fuel.log.vehicleMenu')} t={t} testID="fuel-vehicle-filter">
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden">
                    <ChoiceRow
                        first
                        label={t('fuel.log.allVehicles')}
                        selected={!vehicle}
                        onPress={() => {
                            setVehicle(undefined);
                            setMenu(false);
                        }}
                        testID="fuel-filter-all"
                    />
                    {vehicles.map((v) => (
                        <ChoiceRow
                            key={v.id}
                            label={v.name}
                            plate={v.plate}
                            selected={vehicle === v.id}
                            onPress={() => {
                                setVehicle(v.id);
                                setMenu(false);
                            }}
                            testID={`fuel-filter-${v.id}`}
                        />
                    ))}
                </YStack>
            </FuelSheet>
        </YStack>
    );
}

/** One of the three figures: 20/800, its caption under it. */
function Figure({ value, label, testID }: { value: string; label: string; testID?: string }) {
    return (
        <YStack flex={1} flexBasis={0} minWidth={0} gap={2} testID={testID}>
            <Body fontSize={20} lineHeight={24} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit>
                {value}
            </Body>
            <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                {label}
            </Body>
        </YStack>
    );
}

/** Where, when and how much; what it cost, and where it stands. */
function FillRow({ row, first, showVehicle, t, onPress }: { row: FuelRow; first: boolean; showVehicle: boolean; t: T; onPress?: () => void }) {
    const { report } = row;
    const amount = majorOf(report.amount, report.currency);
    const volume = num(report.volume);
    const sub = [whenText(filledAt(report), t), volume != null ? `${volume.toFixed(2)} ${report.metric_unit ?? ''}`.trim() : undefined, showVehicle ? (report.vehicle?.model ?? vehicleLabel(report.vehicle)) : undefined].filter(Boolean).join(' · ');
    return (
        <XStack
            alignItems="center"
            gap={12}
            height={68}
            paddingHorizontal={14}
            borderTopWidth={first ? 0 : 1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={onPress ? { backgroundColor: '$surfaceRaised' } : undefined}
            accessibilityRole={onPress ? 'button' : 'text'}
            testID={`fuel-${report.id}`}
        >
            <YStack flex={1} minWidth={0} gap={2}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                    {report.station || vehicleLabel(report.vehicle) || t('fuel.log.fillUp')}
                </Body>
                <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                    {sub}
                </Body>
            </YStack>
            <YStack alignItems="flex-end" gap={4} flexShrink={0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" tabular>
                    {amount != null ? money(amount, report.currency) : volume != null ? `${volume.toFixed(2)} ${report.metric_unit ?? ''}` : '—'}
                </Body>
                <Standing standing={standingOf(report)} t={t} testID={`fuel-status-${report.id}`} />
            </YStack>
        </XStack>
    );
}

export default FuelLogScreen;
