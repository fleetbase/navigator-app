/**
 * Change vehicle — design round 3, Vehicle states board A and B
 * (`VehicleStates.dc.html`).
 *
 * A: pick, then confirm; never on one tap. The vehicles of the organisation by
 * plate or name, each with where it stands — available, in use by someone
 * (named), yours, or off the road (greyed, not hidden: a driver looking for
 * yesterday's van should learn it is off the road, not wonder whether the list
 * is broken). The one action at the foot drives the picked one.
 *
 * B: confirming says what moves and what stays: the trailer behind the old
 * vehicle is detached from it, an open issue stays with the vehicle it is
 * about, and a check is due before driving the new one. The odometer of the
 * new vehicle is asked for there, filled in with its last reading. "Switch and
 * check" detaches, assigns (`PUT /v1/drivers/{id}` with the vehicle's public
 * id), records the reading on the new vehicle, then opens the check.
 *
 * Changing vehicle needs signal (states board I): without it the screen says
 * so, rather than half-switching.
 *
 * Not shown, because the vehicle list does not carry it: when each vehicle was
 * last checked ("checked yesterday").
 */
import { useCallback, useMemo, useState } from 'react';
import { TextInput } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../ui/Scroll';
import { Body, Secondary } from '../ui/Text';
import { Banner, EmptyState, Skeleton } from '../ui/Banner';
import { SheetModal } from '../ui/SheetModal';
import { FailureState } from '../ui/FailureState';
import { useTranslation } from '../i18n/useTranslation';
import { useSync } from '../shell';
import { useScreenStyle } from '../ui/useScreenStyle';
import { useVehicles, isAssignable } from '../data/useVehicles';
import { useUpdateDriver } from '../data/useAccount';
import { useUpdateOdometer, odometerOf, vehiclePhotoOf, vehicleTitle, type VehicleRecord } from '../data/useVehicle';
import { useVehicleTrailers, trailerTitle } from '../data/useTrailers';
import { useVehicleIssues, useTrailerCoupling } from '../data/useVehicleRecords';
import { humanizeStatus } from '../theme/status';
import { formatNumber } from '../format';
import { fontFaces } from '../theme/fonts';
import { useColor } from './me/parts';
import { isOpenIssue } from './me/issueTaxonomy';
import { FootBar } from './inspection/parts';
import { PairButton, UnitRow, VehicleHeader, VehicleMessage, VIcon } from './vehicle/parts';
import { useTopInset } from '../navigation/useTopInset';

type Standing = 'yours' | 'free' | 'inUse' | 'offRoad';

/** Where a vehicle stands for this driver, from what the list actually says. */
function standingOf(vehicle: VehicleRecord, currentVehicleId?: string, driverId?: string): Standing {
    if (currentVehicleId && vehicle.id === currentVehicleId) return 'yours';
    if (!isAssignable(vehicle)) return 'offRoad';
    // `driver_id` is the driver holding it now; absent on older servers, where everything reads as free.
    if (vehicle.driver_id && vehicle.driver_id !== driverId) return 'inUse';
    return 'free';
}

const ORDER: Record<Standing, number> = { free: 0, yours: 1, inUse: 2, offRoad: 3 };

const nameOf = (vehicle: VehicleRecord, fallback: string) => vehicle.name || [vehicle.make, vehicle.model].filter(Boolean).join(' ') || vehicleTitle(vehicle) || vehicle.plate_number || fallback;

export function ChangeVehicleScreen({
    driverId,
    currentVehicleId,
    onBack,
    onDone,
    onAssigned,
}: {
    driverId?: string;
    /** Public id of the vehicle already assigned, so it can be marked and what is behind it detached. */
    currentVehicleId?: string;
    onBack?: () => void;
    onDone?: () => void;
    /** A confirmed switch goes straight to the check for the new vehicle. */
    onAssigned?: (vehicle: VehicleRecord) => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const screen = useScreenStyle();
    const placeholder = useColor('textMuted');
    const ink = useColor('textPrimary');
    const [reloadToken, setReloadToken] = useState(0);
    const { vehicles, isLoading, error } = useVehicles(reloadToken);
    const { save, isSaving, queued, error: saveError } = useUpdateDriver(driverId);
    const behind = useVehicleTrailers(currentVehicleId);
    const currentIssues = useVehicleIssues(currentVehicleId);
    const coupling = useTrailerCoupling();
    const [query, setQuery] = useState('');
    const [pickedId, setPickedId] = useState<string | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [typed, setTyped] = useState('');
    const [switching, setSwitching] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    // Tapping a vehicle another driver holds says why it can't be chosen.
    const [taken, setTaken] = useState<string | null>(null);
    // The server refuses a vehicle someone took since the list was read; say so in its words.
    const saveMessage = saveError && /assigned to/i.test(saveError) ? saveError : saveError ? t('changeVehicle.failed') : null;

    const picked = (vehicles ?? []).find((vehicle) => vehicle.id === pickedId) ?? null;
    const odometerUpdate = useUpdateOdometer(picked?.id);
    const pickedName = picked ? nameOf(picked, t('vehicle.unnamed')) : undefined;
    const pickedReading = odometerOf(picked);
    const current = (vehicles ?? []).find((vehicle) => vehicle.id === currentVehicleId);

    const list = useMemo(() => {
        const wanted = query.trim().toLowerCase();
        return (vehicles ?? [])
            .map((vehicle) => ({ vehicle, standing: standingOf(vehicle, currentVehicleId, driverId) }))
            .filter(({ vehicle }) => {
                if (!wanted) return true;
                // Plates are typed with and without the space.
                const haystack = [vehicle.name, vehicleTitle(vehicle), vehicle.plate_number, vehicle.plate_number?.replace(/\s+/g, ''), vehicle.internal_id, vehicle.call_sign].filter(Boolean).join(' ').toLowerCase();
                return haystack.includes(wanted) || haystack.includes(wanted.replace(/\s+/g, ''));
            })
            .sort((a, b) => ORDER[a.standing] - ORDER[b.standing]);
    }, [vehicles, query, currentVehicleId, driverId]);

    const openConfirm = () => {
        setTyped(pickedReading ? String(Math.round(pickedReading.value)) : '');
        setFailure(null);
        setConfirming(true);
    };

    const switchAndCheck = useCallback(async () => {
        if (!picked?.id) return;
        setSwitching(true);
        setFailure(null);
        try {
            // What is behind the old vehicle is detached from it first, while it is still the driver's.
            for (const trailer of behind.trailers) {
                const outcome = await coupling.detach(trailer.id);
                if (outcome === 'refused' || outcome === 'failed') {
                    setFailure(t('myVehicle.change.detachFailed', { trailer: trailer.plate_number ?? trailerTitle(trailer) ?? t('trailer.unnamed') }));
                    return;
                }
            }
            const updated = await save({ vehicle: picked.id });
            if (!updated) return;
            // The new vehicle is the driver's now, so its reading can be recorded.
            const value = Number(typed.replace(/[\s,'’]/g, ''));
            if (typed.trim() && Number.isFinite(value) && (!pickedReading || Math.round(value) !== Math.round(pickedReading.value))) {
                await odometerUpdate.save(value);
            }
            setConfirming(false);
            if (onAssigned) onAssigned(picked);
            else onDone?.();
        } finally {
            setSwitching(false);
        }
    }, [picked, behind.trailers, coupling, save, typed, pickedReading, odometerUpdate, onAssigned, onDone, t]);

    const header = <VehicleHeader title={t('vehicle.change')} backLabel={t('common.back')} onBack={onBack} topInset={topInset} testID="change-vehicle-header" />;

    if (isLoading && !vehicles) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="change-vehicle-loading">
                {header}
                <YStack paddingHorizontal={16} gap={10}>
                    <Skeleton height={48} borderRadius={14} />
                    <Skeleton height={60} borderRadius={14} />
                    <Skeleton height={60} borderRadius={14} />
                    <Skeleton height={60} borderRadius={14} />
                </YStack>
            </YStack>
        );
    }

    if (!vehicles) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="change-vehicle-error">
                {header}
                <YStack flex={1} padding={16} justifyContent="center">
                    <FailureState error={error as never} isOnline={isOnline} onRetry={() => setReloadToken((n) => n + 1)} t={t} testID="change-vehicle-error" />
                </YStack>
            </YStack>
        );
    }

    const openHere = currentIssues.issues.filter((issue) => isOpenIssue(issue)).length;
    const currentPlate = current?.plate_number ?? undefined;
    const trailerPlates = behind.trailers.map((trailer) => trailer.plate_number ?? trailerTitle(trailer) ?? t('trailer.unnamed'));
    // The search bar's place among the scroll view's children: after whichever notices are showing.
    const stickyIndex = [queued, saveMessage, taken, !isOnline].filter(Boolean).length;

    return (
        <YStack flex={1} backgroundColor="$background" testID="change-vehicle">
            {header}
            <ScrollView
                style={screen}
                contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 10 }}
                keyboardShouldPersistTaps="handled"
                // The search stays at the top while the list scrolls under it.
                stickyHeaderIndices={vehicles.length ? [stickyIndex] : undefined}
            >
                {queued ? <Banner tone="neutral" message={t('changeVehicle.queued')} testID="change-vehicle-queued" /> : null}
                {saveMessage ? <Banner tone="danger" message={saveMessage} testID="change-vehicle-failed" /> : null}
                {taken ? <Banner tone="danger" message={taken} testID="change-vehicle-taken" /> : null}
                {!isOnline ? <VehicleMessage tone="neutral" icon="phone" title={t('myVehicle.change.needsSignal')} body={t('myVehicle.change.needsSignalBody')} testID="change-vehicle-offline" /> : null}

                {vehicles.length ? (
                    // Its own child of the scroll view (the sticky header), on the page's colour so rows pass under it.
                    <YStack backgroundColor="$background" marginHorizontal={-16} paddingHorizontal={16} paddingBottom={6} marginBottom={-6} testID="change-vehicle-search-bar">
                        <XStack alignItems="center" gap={10} height={48} paddingHorizontal={14} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                            <VIcon name="search" size={18} />
                            <TextInput
                                value={query}
                                onChangeText={setQuery}
                                placeholder={t('myVehicle.change.search')}
                                placeholderTextColor={placeholder}
                                autoCapitalize="characters"
                                autoCorrect={false}
                                returnKeyType="search"
                                accessibilityLabel={t('me.vehicle.searchLabel')}
                                style={{ flex: 1, minWidth: 0, fontSize: 15, color: ink, paddingVertical: 0 }}
                                testID="change-vehicle-search"
                            />
                        </XStack>
                    </YStack>
                ) : null}

                {vehicles.length ? (
                    <>
                        <YStack gap={10} testID="change-vehicle-list">
                            {list.map(({ vehicle, standing }, i) => {
                                // A vehicle another driver holds cannot be taken: two drivers must not end up on one vehicle.
                                const selectable = standing === 'free';
                                const status =
                                    standing === 'yours'
                                        ? t('myVehicle.change.yours')
                                        : standing === 'free'
                                          ? `✓ ${t('myVehicle.change.available')}`
                                          : standing === 'inUse'
                                            ? vehicle.driver_name
                                                ? t('myVehicle.change.inUseBy', { name: vehicle.driver_name })
                                                : t('me.vehicle.inUse')
                                            : `■ ${vehicle.status ? humanizeStatus(vehicle.status) : t('myVehicle.change.offRoad')}`;
                                return (
                                    <UnitRow
                                        key={vehicle.id ?? String(i)}
                                        name={nameOf(vehicle, t('vehicle.unnamed'))}
                                        status={status}
                                        statusTone={standing === 'free' ? 'success' : standing === 'offRoad' ? 'secondary' : 'secondary'}
                                        plate={vehicle.plate_number}
                                        thumb={{ url: vehiclePhotoOf(vehicle) }}
                                        selected={!!vehicle.id && vehicle.id === pickedId}
                                        dim={standing === 'offRoad'}
                                        onPress={
                                            isSaving
                                                ? undefined
                                                : selectable
                                                  ? () => {
                                                        setTaken(null);
                                                        setPickedId(vehicle.id);
                                                    }
                                                  : standing === 'inUse'
                                                    ? () =>
                                                          setTaken(
                                                              vehicle.driver_name
                                                                  ? t('myVehicle.change.takenBy', { name: vehicle.driver_name })
                                                                  : t('myVehicle.change.taken')
                                                          )
                                                    : undefined
                                        }
                                        testID={`vehicle-option-${vehicle.id ?? i}`}
                                    />
                                );
                            })}
                        </YStack>

                        {!list.length ? (
                            <Secondary center testID="change-vehicle-no-match">
                                {t('me.vehicle.noMatch')}
                            </Secondary>
                        ) : null}
                    </>
                ) : (
                    <YStack flex={1} justifyContent="center">
                        <EmptyState testID="change-vehicle-empty" title={t('changeVehicle.emptyTitle')} body={t('changeVehicle.emptyBody')} />
                    </YStack>
                )}
            </ScrollView>

            {vehicles.length ? (
                <FootBar>
                    <XStack
                        height={52}
                        borderRadius={16}
                        alignItems="center"
                        justifyContent="center"
                        gap={8}
                        backgroundColor="$primary"
                        opacity={picked && isOnline ? 1 : 0.5}
                        onPress={picked && isOnline ? openConfirm : undefined}
                        pressStyle={picked && isOnline ? { opacity: 0.85 } : undefined}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: !picked || !isOnline }}
                        testID="change-vehicle-confirm"
                    >
                        <Body fontSize={17} fontWeight="800" color="$onPrimary" numberOfLines={1}>
                            {picked ? t('myVehicle.change.drive') : t('me.vehicle.choose')}
                            {picked?.plate_number ? (
                                <Body fontFamily="$mono" fontSize={17} fontWeight="600" color="$onPrimary">
                                    {` ${picked.plate_number}`}
                                </Body>
                            ) : picked ? ` ${pickedName}` : null}
                        </Body>
                    </XStack>
                </FootBar>
            ) : null}

            {/* B: what moves and what stays, the new vehicle's odometer, then switch and check. */}
            <SheetModal visible={confirming} onClose={() => !switching && setConfirming(false)} dismissLabel={t('common.cancel')} testID="change-vehicle-sheet">
                <YStack backgroundColor="$surface" borderTopLeftRadius={24} borderTopRightRadius={24} paddingHorizontal={16} paddingTop={20} paddingBottom={32} gap={10}>
                    <Body fontSize={17} lineHeight={22} fontWeight="800">
                        {t('myVehicle.change.confirmTitle', { name: pickedName ?? '' })}
                    </Body>
                    <Body fontSize={14} lineHeight={19} color="$textSecondary">
                        {trailerPlates.length ? (
                            <>
                                {t('myVehicle.change.trailerWord', { count: trailerPlates.length })}{' '}
                                <Body fontFamily="$mono" fontSize={14} color="$textSecondary">
                                    {trailerPlates.join(', ')}
                                </Body>{' '}
                                {t('myVehicle.change.detachedFrom', { count: trailerPlates.length })}{' '}
                                {currentPlate ? (
                                    <Body fontFamily="$mono" fontSize={14} color="$textSecondary">
                                        {currentPlate}
                                    </Body>
                                ) : (
                                    t('myVehicle.change.yourVehicle')
                                )}
                                {'. '}
                            </>
                        ) : null}
                        {openHere && current ? `${t('myVehicle.change.issuesStay', { count: openHere, name: nameOf(current, t('vehicle.unnamed')) })} ` : ''}
                        {t('myVehicle.change.checkDue')}
                    </Body>
                    <YStack gap={6}>
                        <Body fontSize={13} fontWeight="700" tone="secondary">
                            {t('myVehicle.change.odometerOn', { name: pickedName ?? '' })}
                        </Body>
                        <XStack alignItems="center" height={52} paddingHorizontal={14} borderRadius={14} backgroundColor="$background" borderWidth={1.5} borderColor="$primary">
                            <TextInput
                                value={typed}
                                onChangeText={setTyped}
                                keyboardType="number-pad"
                                placeholder={pickedReading ? formatNumber(Math.round(pickedReading.value)) : ''}
                                placeholderTextColor={placeholder}
                                style={{ flex: 1, fontSize: 20, fontFamily: fontFaces.mono[600], color: ink, paddingVertical: 0 }}
                                accessibilityLabel={t('myVehicle.change.odometerOn', { name: pickedName ?? '' })}
                                testID="change-vehicle-odometer"
                            />
                            <Body fontSize={14} fontWeight="700" tone="secondary">
                                {picked?.odometer_unit ?? 'km'}
                            </Body>
                        </XStack>
                    </YStack>
                    {failure ? <Banner tone="danger" message={failure} testID="change-vehicle-detach-failed" /> : null}
                    {saveMessage ? <Banner tone="danger" message={saveMessage} /> : null}
                    <XStack gap={8}>
                        <PairButton kind="secondary" label={t('common.cancel')} onPress={() => setConfirming(false)} disabled={switching} testID="change-vehicle-cancel" />
                        <PairButton label={t('myVehicle.change.switchAndCheck')} onPress={switchAndCheck} loading={switching} disabled={!isOnline} testID="change-vehicle-switch" />
                    </XStack>
                </YStack>
            </SheetModal>
        </YStack>
    );
}

export default ChangeVehicleScreen;
