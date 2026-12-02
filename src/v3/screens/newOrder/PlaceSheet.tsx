/**
 * Choosing a waypoint of a new order: the fuel flow's sheet with the place search the
 * route's own stops use (the organisation's own places, then the geocoder's addresses),
 * "Here" (the phone's position) first, then "Pick on the map" (MapPicker). Search needs signal; Here does not. A waypoint
 * already on the order can be taken off from here.
 */
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { Skeleton } from '../../ui/Banner';
import { formatLatLng } from '../../data';
import { usePlaceSearch } from '../../data/useRouteStops';
import { formatMeters } from '../../format';
import { FuelSheet } from '../fuel/parts';
import { FootButton, Segments } from './parts';
import { Glyph } from '../jobs/parts';
import type { DraftPlace, WaypointRole } from './model';

type T = (key: string, options?: Record<string, unknown>) => string;

export function PlaceSheet({
    visible,
    title,
    here,
    near,
    isOnline,
    units,
    onPick,
    onRemove,
    onPickOnMap,
    role,
    onRole,
    onClose,
    onClosed,
    t,
}: {
    visible: boolean;
    title: string;
    here: DraftPlace | null;
    near: { latitude: number; longitude: number } | null;
    isOnline: boolean;
    units: 'metric' | 'imperial';
    onPick: (place: DraftPlace) => void;
    onRemove?: () => void;
    /** Opens the map with a pin to choose the place on. */
    onPickOnMap?: () => void;
    /** A waypoint between the first and last: whether it collects or delivers. */
    role?: WaypointRole;
    onRole?: (role: WaypointRole) => void;
    onClose: () => void;
    onClosed?: () => void;
    t: T;
}) {
    const [query, setQuery] = useState('');
    useEffect(() => {
        if (visible) setQuery('');
    }, [visible]);
    const search = usePlaceSearch(query, near, visible && isOnline && query.trim().length > 0);

    return (
        <FuelSheet visible={visible} onClose={onClose} onClosed={onClosed} title={title} t={t} testID="new-order-place-sheet">
                <YStack gap={12}>
                    {role && onRole ? (
                        <Segments
                            label={t('newOrder.place.roleLabel')}
                            value={role}
                            onChange={onRole}
                            options={[
                                { value: 'pickup', label: t('newOrder.place.rolePickup') },
                                { value: 'dropoff', label: t('newOrder.place.roleDropoff') },
                            ]}
                            testID="new-order-place-role"
                        />
                    ) : null}
                    <Field value={query} onChangeText={setQuery} placeholder={t('newOrder.place.search')} autoCapitalize="words" testID="new-order-place-search" />
                    <ScrollView style={{ maxHeight: 300 }} keyboardShouldPersistTaps="handled">
                        <YStack borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden">
                            <Row
                                first
                                title={here?.name ?? t('newOrder.place.here')}
                                line={here ? [here.address, t('newOrder.place.youAreHere')].filter(Boolean).join(' · ') : t('newOrder.place.noPosition')}
                                disabled={!here}
                                onPress={() => here && onPick(here)}
                                testID="new-order-place-here"
                            />
                            {onPickOnMap ? <Row title={t('newOrder.place.onMap')} line={t('newOrder.place.onMapLine')} icon="pin" onPress={onPickOnMap} testID="new-order-place-map" /> : null}
                            {!isOnline ? (
                                <Line text={t('newOrder.place.needsSignal')} />
                            ) : search.isSearching && !search.places.length ? (
                                <YStack padding={12} borderTopWidth={1} borderColor="$border">
                                    <Skeleton height={32} borderRadius={10} />
                                </YStack>
                            ) : search.failed ? (
                                <Line text={t('newOrder.place.failed')} />
                            ) : query.trim() && !search.places.length ? (
                                <Line text={t('newOrder.place.none')} />
                            ) : (
                                search.places.map((p, index) => (
                                    <Row
                                        key={`${p.id ?? 'g'}:${p.latitude},${p.longitude}`}
                                        title={p.name ?? p.address ?? formatLatLng(p) ?? ''}
                                        line={[p.name ? p.address : null, p.distanceM != null ? formatMeters(p.distanceM, units) : null].filter(Boolean).join(' · ')}
                                        onPress={() => onPick({ id: p.id, name: p.name, address: p.address, latitude: p.latitude, longitude: p.longitude, source: p.source === 'geocoded' ? 'geocoded' : 'saved' })}
                                        testID={`new-order-place-${index}`}
                                    />
                                ))
                            )}
                        </YStack>
                    </ScrollView>
                    {onRemove ? (
                        <XStack>
                            <FootButton kind="secondary" label={t('newOrder.place.remove')} onPress={onRemove} height={52} testID="new-order-place-remove" />
                        </XStack>
                    ) : null}
                </YStack>
        </FuelSheet>
    );
}

function Row({ title, line, icon, first, disabled, onPress, testID }: { title: string; line?: string; icon?: 'pin'; first?: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={12} minHeight={56} paddingHorizontal={14} paddingVertical={8} borderTopWidth={first ? 0 : 1} borderColor="$border" opacity={disabled ? 0.5 : 1} onPress={disabled ? undefined : onPress} pressStyle={disabled ? undefined : { backgroundColor: '$surfaceRaised' }} accessibilityRole="button" accessibilityLabel={[title, line].filter(Boolean).join(', ')} testID={testID}>
            {icon ? (
                <YStack width={36} height={36} borderRadius={18} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                    <Glyph name={icon} size={18} color={theme.primary?.val as string} />
                </YStack>
            ) : null}
            <YStack flex={1} minWidth={0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
        </XStack>
    );
}

function Line({ text }: { text: string }) {
    return (
        <YStack paddingHorizontal={14} paddingVertical={12} borderTopWidth={1} borderColor="$border">
            <Body fontSize={14} lineHeight={20} tone="secondary">
                {text}
            </Body>
        </YStack>
    );
}
