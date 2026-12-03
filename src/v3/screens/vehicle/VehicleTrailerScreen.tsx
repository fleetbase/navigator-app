/**
 * Trailer — design round 3, Vehicle states board C (`VehicleStates.dc.html`):
 * attach by plate, detach in one tap. Opened from My vehicle's Trailer row.
 *
 * What is coupled to the vehicle now, in towing order, each with when it was
 * attached; "Detach" and "Attach another" under it. Attaching picks a trailer
 * by plate or name from the organisation's trailers; one already behind
 * another vehicle is shown but cannot be picked (it has to be detached there
 * first, which the server enforces too).
 *
 * The server lets a driver couple trailers to their own vehicle only
 * (`POST /v1/trailers/{id}/attach|detach`, FleetOps 0.7.4).
 */
import { useMemo, useRef, useState } from 'react';
import { TextInput } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body, Secondary } from '../../ui/Text';
import { Banner, Skeleton } from '../../ui/Banner';
import { SheetModal } from '../../ui/SheetModal';
import { useTranslation } from '../../i18n/useTranslation';
import { useSync } from '../../shell';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { formatClock, formatDay } from '../../format';
import { useVehicle } from '../../data/useVehicle';
import { useVehicleTrailers, trailerTitle, type TrailerRecord } from '../../data/useTrailers';
import { useTrailerCoupling, useTrailerList, coupledAt } from '../../data/useVehicleRecords';
import { useColor } from '../me/parts';
import { PairButton, UnitRow, VehicleHeader, VIcon } from './parts';
import { sameDay } from './words';
import { useTopInset } from '../../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;

const sinceWords = (iso: string | undefined, t: T) => (iso ? t('myVehicle.trailer.since', { when: sameDay(iso) ? formatClock(iso) : formatDay(iso) }) : undefined);

export function VehicleTrailerScreen({ vehicleId, reloadToken = 0, onBack, onOpenTrailer }: { vehicleId?: string; reloadToken?: number; onBack?: () => void; onOpenTrailer?: (trailer: TrailerRecord) => void }) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const screen = useScreenStyle();
    const placeholder = useColor('textMuted');
    const ink = useColor('textPrimary');
    const [token, setToken] = useState(0);
    const { vehicle } = useVehicle(vehicleId, undefined, reloadToken);
    const coupled = useVehicleTrailers(vehicleId, reloadToken + token);
    const coupling = useTrailerCoupling();
    const [attaching, setAttaching] = useState(false);
    const [query, setQuery] = useState('');
    const [pickedId, setPickedId] = useState<string | null>(null);
    const all = useTrailerList(attaching);

    const name = vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || t('vehicle.unnamed');
    const plate = vehicle?.plate_number ?? undefined;

    const choices = useMemo(() => {
        const wanted = query.trim().toLowerCase().replace(/\s+/g, '');
        return all.trailers
            .filter((trailer) => !coupled.trailers.some((c) => c.id === trailer.id))
            .filter((trailer) => {
                if (!wanted) return true;
                return [trailer.plate_number, trailer.name, trailer.display_name, trailer.code].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, '').includes(wanted);
            })
            .map((trailer) => {
                const behind = trailer.current_connection?.vehicle ?? (trailer.vehicle_id ? { id: trailer.vehicle_id, name: trailer.current_vehicle_name } : null);
                return { trailer, behind: behind && behind.id !== vehicleId ? behind : null };
            })
            .sort((a, b) => Number(!!a.behind) - Number(!!b.behind));
    }, [all.trailers, coupled.trailers, query, vehicleId]);
    const picked = choices.find((choice) => choice.trailer.id === pickedId)?.trailer;

    // One coupling change at a time: a second tap before the busy render does not send it twice.
    const pressing = useRef(false);
    const detach = async (trailer: TrailerRecord) => {
        if (pressing.current || coupling.busy) return;
        pressing.current = true;
        const outcome = await coupling.detach(trailer.id).finally(() => (pressing.current = false));
        if (outcome === 'done') setToken((n) => n + 1);
    };

    const attach = async () => {
        if (!picked || !vehicleId || pressing.current || coupling.busy) return;
        pressing.current = true;
        const outcome = await coupling.attach(picked.id, vehicleId).finally(() => (pressing.current = false));
        if (outcome === 'done' || outcome === 'queued') {
            setAttaching(false);
            setPickedId(null);
            setQuery('');
            setToken((n) => n + 1);
        }
    };

    const first = coupled.trailers[0];

    return (
        <YStack flex={1} backgroundColor="$background" testID="vehicle-trailer">
            <VehicleHeader
                topInset={topInset}
                title={t('myVehicle.trailer.title')}
                backLabel={t('common.back')}
                onBack={onBack}
                sub={
                    <Secondary fontSize={13} numberOfLines={1}>
                        {name}
                        {plate ? ' · ' : ''}
                        {plate ? (
                            <Body fontFamily="$mono" fontSize={13} fontWeight="500" color="$textSecondary">
                                {plate}
                            </Body>
                        ) : null}
                    </Secondary>
                }
                testID="trailer-header"
            />
            <ScrollView style={screen} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 10 }}>
                {coupling.outcome?.kind === 'queued' ? <Banner tone="neutral" message={t('me.savedOnPhone')} testID="trailer-queued" /> : null}
                {coupling.outcome?.kind === 'refused' ? <Banner tone="danger" message={coupling.outcome.message || t('myVehicle.trailer.refused')} testID="trailer-refused" /> : null}
                {coupling.outcome?.kind === 'failed' ? <Banner tone="danger" message={t('myVehicle.trailer.failed')} testID="trailer-failed" /> : null}

                {coupled.isLoading ? (
                    <Skeleton height={60} borderRadius={14} />
                ) : coupled.trailers.length ? (
                    coupled.trailers.map((trailer) => (
                        <UnitRow
                            key={trailer.id}
                            name={trailerTitle(trailer) ?? t('trailer.unnamed')}
                            status={[`✓ ${t('myVehicle.trailer.attachedWord')}`, sinceWords(coupledAt(trailer), t)].filter(Boolean).join(' · ')}
                            statusTone="success"
                            plate={trailer.plate_number}
                            onPress={onOpenTrailer ? () => onOpenTrailer(trailer) : undefined}
                            testID={`trailer-row-${trailer.id}`}
                        />
                    ))
                ) : (
                    <Secondary fontSize={14} testID="trailer-none">
                        {coupled.failed ? t('trailer.loadFailed') : t('myVehicle.trailer.noneLong')}
                    </Secondary>
                )}

                <XStack gap={8}>
                    {first ? <PairButton kind="secondary" label={t('myVehicle.trailer.detach')} onPress={() => void detach(first)} loading={coupling.busy === `detach:${first.id}`} testID="trailer-detach" /> : null}
                    <PairButton label={first ? t('myVehicle.trailer.attachAnother') : t('myVehicle.trailer.attach')} onPress={() => setAttaching(true)} disabled={!vehicleId} testID="trailer-attach" />
                </XStack>
                {coupled.trailers.length > 1 ? <Secondary fontSize={13}>{t('myVehicle.trailer.detachFirst')}</Secondary> : null}
                {!isOnline ? <Secondary fontSize={13}>{t('myVehicle.trailer.offline')}</Secondary> : null}
            </ScrollView>

            <SheetModal visible={attaching} onClose={() => setAttaching(false)} dismissLabel={t('common.cancel')} testID="trailer-attach-sheet">
                <YStack backgroundColor="$surface" borderTopLeftRadius={24} borderTopRightRadius={24} paddingHorizontal={16} paddingTop={20} paddingBottom={32} gap={10} maxHeight={620}>
                    <Body fontSize={20} fontWeight="800">
                        {t('myVehicle.trailer.attachTitle')}
                    </Body>
                    <XStack alignItems="center" gap={10} height={48} paddingHorizontal={14} borderRadius={14} backgroundColor="$background" borderWidth={1} borderColor="$border">
                        <VIcon name="search" size={18} />
                        <TextInput
                            value={query}
                            onChangeText={setQuery}
                            placeholder={t('myVehicle.change.search')}
                            placeholderTextColor={placeholder}
                            autoCapitalize="characters"
                            autoCorrect={false}
                            style={{ flex: 1, minWidth: 0, fontSize: 15, color: ink, paddingVertical: 0 }}
                            testID="trailer-search"
                        />
                    </XStack>
                    <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
                        {all.isLoading ? (
                            <Skeleton height={60} borderRadius={14} />
                        ) : choices.length ? (
                            choices.map(({ trailer, behind }) => (
                                <UnitRow
                                    key={trailer.id}
                                    name={trailerTitle(trailer) ?? t('trailer.unnamed')}
                                    status={behind ? t('myVehicle.trailer.behind', { name: behind.plate_number ?? behind.name ?? t('vehicle.unnamed') }) : `✓ ${t('myVehicle.trailer.free')}`}
                                    statusTone={behind ? 'secondary' : 'success'}
                                    plate={trailer.plate_number}
                                    selected={trailer.id === pickedId}
                                    dim={!!behind}
                                    onPress={behind ? undefined : () => setPickedId(trailer.id)}
                                    testID={`trailer-choice-${trailer.id}`}
                                />
                            ))
                        ) : (
                            <Secondary fontSize={14}>{all.failed ? t('myVehicle.trailer.listFailed') : t('myVehicle.trailer.noMatch')}</Secondary>
                        )}
                    </ScrollView>
                    {coupling.outcome?.kind === 'refused' ? <Banner tone="danger" message={coupling.outcome.message || t('myVehicle.trailer.refused')} /> : null}
                    <XStack gap={8}>
                        <PairButton kind="secondary" label={t('common.cancel')} onPress={() => setAttaching(false)} testID="trailer-attach-cancel" />
                        <PairButton label={picked?.plate_number ? t('myVehicle.trailer.attachPlate', { plate: picked.plate_number }) : t('myVehicle.trailer.attach')} disabled={!picked} loading={!!coupling.busy} onPress={() => void attach()} testID="trailer-attach-confirm" />
                    </XStack>
                </YStack>
            </SheetModal>
        </YStack>
    );
}

export default VehicleTrailerScreen;
