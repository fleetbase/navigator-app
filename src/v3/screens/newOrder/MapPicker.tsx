/**
 * Choosing a waypoint of a new order on the map, as the storefront app does it: the map
 * moves under a pin fixed at its centre; when it stops, the addresses at the pin are looked
 * up (nearest first) and listed under the map, the nearest ticked. "Use this place" takes the
 * pin's point with the ticked address. Without signal, or when the organisation has no
 * geocoder, the point is used as it is.
 *
 * Opened from the place sheet's "Pick on the map" row; Back returns to the sheet.
 */
import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import MapView, { type Region } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Skeleton } from '../../ui/Banner';
import { mapLook } from '../../ui/mapLook';
import { haptic } from '../../ui/haptics';
import { formatLatLng } from '../../data';
import { usePlaceReverse, type StopPlace } from '../../data/useRouteStops';
import type { LatLng } from '../../data/routeGeo';
import { formatMeters } from '../../format';
import { useResolvedScheme } from '../../settings/useSettings';
import { isDarkScheme } from '../../theme/themes';
import { Glyph } from '../jobs/parts';
import { FootButton } from './parts';
import type { DraftPlace } from './model';
import { useShade } from '../../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

const DELTA = 0.004;

/** About 5 m: smaller moves are the map settling, not the driver moving it. */
function movedEnough(a: LatLng, b: LatLng): boolean {
    return Math.abs(a.latitude - b.latitude) > 0.00005 || Math.abs(a.longitude - b.longitude) > 0.00005;
}

/** "9 DEPOT WAY - SINGAPORE, 123456" → the street first, the rest under it. */
function splitAddress(place: StopPlace): { title: string; line: string | null } {
    const address = place.address ?? '';
    if (place.name) return { title: place.name, line: address || null };
    const cut = address.indexOf(' - ');
    if (cut > 0) return { title: address.slice(0, cut), line: address.slice(cut + 3) || null };
    return { title: address, line: null };
}

export function MapPicker({
    visible,
    title,
    start,
    here,
    isOnline,
    units,
    onPick,
    onBack,
    t,
}: {
    visible: boolean;
    title: string;
    /** Where the map opens: the waypoint already chosen, else the phone's position. */
    start: LatLng | null;
    here: LatLng | null;
    isOnline: boolean;
    units: 'metric' | 'imperial';
    onPick: (place: DraftPlace) => void;
    onBack: () => void;
    t: T;
}) {
    const shade = useShade();
    const insets = useSafeAreaInsets();
    const theme = useTheme();
    const dark = isDarkScheme(useResolvedScheme());
    const map = useRef<MapView | null>(null);
    const [center, setCenter] = useState<LatLng | null>(start);
    const [moving, setMoving] = useState(false);
    const [chosen, setChosen] = useState(0);

    useEffect(() => {
        if (visible) {
            setCenter(start);
            setMoving(false);
            setChosen(0);
        }
    }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

    const lookup = usePlaceReverse(moving ? null : center, visible && isOnline);
    useEffect(() => setChosen(0), [lookup.places]);

    const settle = (region: Region) => {
        setMoving(false);
        const next = { latitude: region.latitude, longitude: region.longitude };
        if (!center || movedEnough(center, next)) {
            setCenter(next);
            haptic('light');
        }
    };
    const locate = () => {
        if (!here) return;
        setMoving(true);
        map.current?.animateToRegion({ ...here, latitudeDelta: DELTA, longitudeDelta: DELTA }, 450);
    };

    const loading = moving || (lookup.isLooking && !lookup.places.length);
    const picked = lookup.places[chosen] ?? null;
    const point = center ? formatLatLng(center) ?? '' : '';
    const use = () => {
        if (!center || moving) return;
        onPick(picked ? { name: picked.name, address: picked.address, latitude: center.latitude, longitude: center.longitude, source: 'geocoded' } : { name: null, address: point, latitude: center.latitude, longitude: center.longitude, source: 'geocoded' });
    };
    const note = !isOnline ? t('newOrder.map.needsSignal') : lookup.failed ? t('newOrder.map.failed') : !loading && !lookup.isLooking && !lookup.places.length ? t('newOrder.map.noAddress') : null;
    const initial = start ?? here ?? { latitude: 0, longitude: 0 };

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onBack} testID="new-order-map">
            <YStack flex={1} backgroundColor="$background">
                <View style={{ flex: 1 }}>
                    <MapView
                        ref={map}
                        style={StyleSheet.absoluteFill}
                        initialRegion={{ ...initial, latitudeDelta: start || here ? DELTA : 60, longitudeDelta: start || here ? DELTA : 60 }}
                        {...mapLook(dark)}
                        showsUserLocation
                        showsMyLocationButton={false}
                        toolbarEnabled={false}
                        rotateEnabled={false}
                        pitchEnabled={false}
                        onPanDrag={() => !moving && setMoving(true)}
                        onRegionChange={() => !moving && setMoving(true)}
                        onRegionChangeComplete={settle}
                        testID="new-order-map-view"
                    />
                    {/* The pin's tip is the map's centre. */}
                    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        <YStack alignItems="center" marginBottom={moving ? 58 : 46}>
                            <YStack width={34} height={34} borderRadius={17} backgroundColor="$primary" borderWidth={3} borderColor="#FFFFFF" alignItems="center" justifyContent="center" shadowColor="#000" shadowOpacity={shade(0.35)} shadowRadius={6} shadowOffset={{ width: 0, height: 3 }}>
                                <YStack width={10} height={10} borderRadius={5} backgroundColor="#FFFFFF" />
                            </YStack>
                            <YStack width={3} height={12} backgroundColor="#FFFFFF" />
                        </YStack>
                        <YStack position="absolute" width={moving ? 12 : 8} height={moving ? 5 : 4} borderRadius={4} backgroundColor="rgba(0,0,0,0.35)" />
                    </View>

                    <XStack position="absolute" top={insets.top + 8} left={16} right={16} gap={10} alignItems="center">
                        <XStack width={44} height={44} borderRadius={22} backgroundColor="$surface" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center" onPress={onBack} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={6} testID="new-order-map-back">
                            <Glyph name="chevronLeft" size={18} strokeWidth={2.8} />
                        </XStack>
                        <YStack flex={1} minWidth={0} minHeight={44} justifyContent="center" paddingHorizontal={14} paddingVertical={6} borderRadius={22} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                            <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1} accessibilityRole="header">
                                {title}
                            </Body>
                            <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                                {t('newOrder.map.hint')}
                            </Body>
                        </YStack>
                    </XStack>

                    {here ? (
                        <XStack position="absolute" right={16} bottom={16} width={44} height={44} borderRadius={22} backgroundColor="$surface" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center" onPress={locate} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('newOrder.map.locate')} hitSlop={6} testID="new-order-map-locate">
                            <Glyph name="locate" size={20} color={theme.primary?.val as string} />
                        </XStack>
                    ) : null}
                </View>

                <YStack paddingTop={14} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 4} gap={12} backgroundColor="$surface" borderTopWidth={1} borderColor="$border">
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden" accessibilityRole="radiogroup" testID="new-order-map-addresses">
                        {loading ? (
                            [0, 1, 2].map((i) => (
                                <YStack key={i} gap={6} paddingHorizontal={14} paddingVertical={12} borderTopWidth={i ? 1 : 0} borderColor="$border">
                                    <Skeleton height={16} width="70%" borderRadius={6} />
                                    <Skeleton height={12} width="45%" borderRadius={6} />
                                </YStack>
                            ))
                        ) : lookup.places.length ? (
                            lookup.places.map((place, i) => {
                                const { title: name, line } = splitAddress(place);
                                const far = place.distanceM != null && place.distanceM >= 10 ? formatMeters(place.distanceM, units) : null;
                                return <Choice key={`${place.address}:${i}`} first={i === 0} on={i === chosen} title={name} line={[line, far ? t('newOrder.map.fromPin', { distance: far }) : null].filter(Boolean).join(' · ')} onPress={() => setChosen(i)} testID={`new-order-map-address-${i}`} />;
                            })
                        ) : (
                            <Choice first on title={t('newOrder.map.pinnedPoint')} line={point} onPress={() => undefined} testID="new-order-map-point" />
                        )}
                    </YStack>
                    {note ? (
                        <Body fontSize={13} lineHeight={18} tone="secondary" testID="new-order-map-note">
                            {note}
                        </Body>
                    ) : null}
                    <XStack>
                        <FootButton label={t('newOrder.map.use')} onPress={use} off={!center || moving} height={56} testID="new-order-map-use" />
                    </XStack>
                </YStack>
            </YStack>
        </Modal>
    );
}

function Choice({ title, line, on, first, onPress, testID }: { title: string; line?: string; on: boolean; first?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack alignItems="center" gap={12} minHeight={56} paddingHorizontal={14} paddingVertical={8} borderTopWidth={first ? 0 : 1} borderColor="$border" backgroundColor={on ? '$surfaceRaised' : undefined} onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={[title, line].filter(Boolean).join(', ')} testID={testID}>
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
            <YStack width={22} height={22} borderRadius={11} borderWidth={2} borderColor={on ? '$primary' : '$border'} backgroundColor={on ? '$primary' : undefined} alignItems="center" justifyContent="center">
                {on ? <Glyph name="check" size={12} strokeWidth={3.2} color="#FFFFFF" /> : null}
            </YStack>
        </XStack>
    );
}

const styles = StyleSheet.create({
    center: { alignItems: 'center', justifyContent: 'center' },
});

export default MapPicker;
