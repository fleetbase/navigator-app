/**
 * The map behind the optimise modal (round 3, s249–s252): the day's route as the console
 * draws it, each order in its own colour with a darker casing under a brighter line.
 *
 *   - while optimising: the route as it is, faint, and the phone's first guess as a dashed
 *     grey straight line ("not the road"), its pins numbered in the guessed order;
 *   - with the server's answer: the road of the new order (the dry run's `after_route`), the
 *     old one faint beneath it, pins renumbered;
 *   - after a drag: the new order's road goes faint and the hand-made order is joined by a
 *     dashed line until it is used.
 *
 * Built on react-native-maps with only what the web build's stand-in implements: MapView,
 * Marker, Polyline, fitToCoordinates.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useCoveredMap } from '../../ui/coveredMap';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { CasedPolyline } from '../../ui/CasedPolyline';
import { DriverPuck } from '../../ui/DriverPuck';
import { mapLook } from '../../ui/mapLook';
import { colorForId, describeWaypoint, type RouteLineVariant } from '../../ui/routeColors';
import { useResolvedScheme } from '../../settings';
import { coordsOfStop, isStopDone, parseManifestRoute, useManifestRoute, type LatLng, type ManifestStopRecord } from '../../data';
import type { WaypointMarkerKind } from '../../ui/routeColors';

export type OptimiseMapMode = 'current' | 'guess' | 'road' | 'draft';

export interface OptimiseMapProps {
    manifestId?: string;
    /** The route as it is now. */
    stops: ManifestStopRecord[];
    /** The order shown: the guess, the server's, or the driver's own after a drag. */
    shown: ManifestStopRecord[];
    mode: OptimiseMapMode;
    /** The dry run's road for its order. */
    afterRoute?: unknown;
    position?: (LatLng & { heading?: number | null }) | null;
    /** How much of the map the sheet covers, from the bottom. */
    coveredBottom: number;
    /** Room the map's own controls take at the top (status bar and the chip). */
    coveredTop?: number;
    /** Changing it fits the whole route back into view (the Whole route button). */
    fitNonce?: number;
    /** The waypoint being dragged: its pin is ringed. */
    highlightId?: string | null;
}

function kindOf(stop: ManifestStopRecord): WaypointMarkerKind | undefined {
    const role = stop.role ?? stop.type;
    if (role === 'pickup' || role === 'dropoff' || role === 'return') return role;
    return stop.order?.id ? 'waypoint' : undefined;
}

/** A pin as the mockup draws it: the new number (or P / D / R for the one being headed to) on the order's colour. */
function SeqPin({ label, color, heading, highlight }: { label: string; color: string; heading?: boolean; highlight?: boolean }) {
    const ring = highlight ? 'rgba(245,179,65,0.45)' : heading ? 'rgba(61,123,250,0.35)' : 'transparent';
    return (
        <YStack width={34} height={34} borderRadius={17} alignItems="center" justifyContent="center" backgroundColor={ring as never}>
            <YStack
                width={26}
                height={26}
                borderRadius={13}
                borderWidth={2}
                borderColor="#FFFFFF"
                backgroundColor={color as never}
                alignItems="center"
                justifyContent="center"
            >
                <Body fontSize={12} lineHeight={15} fontWeight="800" color="#FFFFFF" tabular>
                    {label}
                </Body>
            </YStack>
        </YStack>
    );
}

export function OptimiseMap({ manifestId, stops, shown, mode, afterRoute, position, coveredBottom, coveredTop = 72, fitNonce = 0, highlightId }: OptimiseMapProps) {
    const theme = useTheme();
    const scheme = useResolvedScheme();
    const dark = scheme !== 'light' && scheme !== 'sunlight';
    const ref = useRef<MapView>(null);
    const covered = useCoveredMap(ref, { bottom: coveredBottom });
    const [ready, setReady] = useState(false);
    const brand = theme.primary?.val as string;

    // The route as it is: the same answer Jobs › Map draws, shared.
    const routeStops = useMemo(() => stops.map((s) => ({ id: s.id, status: s.status })), [stops]);
    const { route: current } = useManifestRoute(manifestId, routeStops);
    const proposed = useMemo(() => (afterRoute ? parseManifestRoute(afterRoute) : null), [afterRoute]);

    const ahead = useMemo(() => shown.filter((s) => !isStopDone(s)), [shown]);
    const placed = useMemo(() => ahead.map((s) => ({ stop: s, point: coordsOfStop(s) })).filter((p): p is { stop: ManifestStopRecord; point: LatLng } => Boolean(p.point)), [ahead]);
    const doneCount = shown.length - ahead.length;

    const lines = useMemo(() => {
        const out: { key: string; coordinates: LatLng[]; color: string; variant: RouteLineVariant }[] = [];
        const byStop = new Map(stops.map((s) => [s.id, s]));
        const add = (prefix: string, route: ReturnType<typeof parseManifestRoute>, variant: RouteLineVariant) => {
            if (!route) return;
            if (route.hasLegGeometry) {
                route.legs.forEach((leg, i) => {
                    const to = leg.toStop ? byStop.get(leg.toStop) : undefined;
                    out.push({ key: `${prefix}-${i}`, coordinates: leg.coordinates, color: to?.order?.id ? colorForId(to.order.id) : brand, variant });
                });
            } else out.push({ key: prefix, coordinates: route.coordinates, color: brand, variant });
        };
        if (mode === 'current') add('now', current, 'live');
        else add('now', current, 'faint');
        if (mode === 'road') add('new', proposed, 'live');
        if (mode === 'draft') add('new', proposed, 'faint');
        return out;
    }, [brand, current, mode, proposed, stops]);

    // The guess and a hand-made order are joined straight, dashed: never mistaken for the road.
    const dashed = useMemo(() => {
        if (mode !== 'guess' && mode !== 'draft') return [];
        const pts = placed.map((p) => p.point);
        return position ? [{ latitude: position.latitude, longitude: position.longitude }, ...pts] : pts;
    }, [mode, placed, position]);

    const fitKey = `${placed.map((p) => p.stop.id).sort().join('|')}:${position ? 1 : 0}:${coveredBottom}:${fitNonce}`;
    useEffect(() => {
        if (!ready) return;
        // Fit what is still to drive. Finished waypoints and the driver's own position only join the
        // fit when they are near it: one far-off point zooms the whole route out to a smudge.
        const toDrive = placed.filter((p) => !isStopDone(p.stop)).map((p) => p.point);
        const route = toDrive.length >= 2 ? toDrive : placed.map((p) => p.point);
        const near = (pt: { latitude: number; longitude: number }) => {
            if (route.length < 2) return true;
            const lats = route.map((r) => r.latitude);
            const lngs = route.map((r) => r.longitude);
            const spanLat = Math.max(...lats) - Math.min(...lats) || 0.01;
            const spanLng = Math.max(...lngs) - Math.min(...lngs) || 0.01;
            return pt.latitude > Math.min(...lats) - spanLat / 2 && pt.latitude < Math.max(...lats) + spanLat / 2 && pt.longitude > Math.min(...lngs) - spanLng / 2 && pt.longitude < Math.max(...lngs) + spanLng / 2;
        };
        const here = position ? { latitude: position.latitude, longitude: position.longitude } : null;
        const coordinates = [...route, ...(here && near(here) ? [here] : [])];
        if (!coordinates.length) return;
        // Close in: the pins only need room for themselves (half a pin, 22pt) past the edge.
        if (coordinates.length === 1) covered.centre({ ...coordinates[0], latitudeDelta: 0.01, longitudeDelta: 0.01 }, 300);
        else covered.fit(coordinates, { top: coveredTop, right: 24, bottom: 24, left: 24 }, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fitKey, ready]);

    const first = placed[0]?.point ?? (position ? { latitude: position.latitude, longitude: position.longitude } : { latitude: 0, longitude: 0 });

    return (
        <MapView
            ref={ref}
            testID="optimise-map"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            onMapReady={() => setReady(true)}
            {...covered.mapProps}
            initialRegion={{ ...first, latitudeDelta: 0.2, longitudeDelta: 0.2 }}
            {...mapLook(dark)}
            showsMyLocationButton={false}
            showsCompass={false}
            toolbarEnabled={false}
            // The driver pans and pinches to read the route; the sheet never takes these.
            scrollEnabled
            zoomEnabled
            pitchEnabled={false}
            rotateEnabled={false}
        >
            {lines
                .filter((l) => l.variant === 'faint')
                .map((l) => (
                    <CasedPolyline key={l.key} coordinates={l.coordinates} color={l.color} variant="faint" zIndex={1} />
                ))}
            {lines
                .filter((l) => l.variant !== 'faint')
                .map((l) => (
                    <CasedPolyline key={l.key} coordinates={l.coordinates} color={l.color} variant={l.variant} zIndex={2} />
                ))}
            {dashed.length > 1 ? <Polyline coordinates={dashed} strokeColor="#8896AB" strokeWidth={3} lineDashPattern={[8, 8]} zIndex={6} /> : null}
            {position ? (
                <Marker coordinate={{ latitude: position.latitude, longitude: position.longitude }} anchor={{ x: 0.5, y: 0.5 }} flat zIndex={5} tracksViewChanges testID="optimise-map-driver">
                    <DriverPuck color={brand} heading={position.heading} />
                </Marker>
            ) : null}
            {placed.map(({ stop, point }, index) => {
                // The first still to do is the one being headed to (or the driver is there).
                const heading = index === 0;
                const color = stop.order?.id ? colorForId(stop.order.id) : brand;
                const label = heading ? describeWaypoint(kindOf(stop), doneCount + index + 1, color).label : String(doneCount + index + 1);
                const highlight = highlightId === stop.id;
                return (
                    <Marker
                        // Drawn once each: a new number or look is a new marker.
                        key={`${stop.id}:${label}:${mode}:${highlight ? 1 : 0}`}
                        coordinate={point}
                        anchor={{ x: 0.5, y: 0.5 }}
                        tracksViewChanges={false}
                        zIndex={heading ? 4 : 3}
                        testID={`optimise-pin-${stop.id}`}
                    >
                        <SeqPin label={label} color={color} heading={heading} highlight={highlight} />
                    </Marker>
                );
            })}
        </MapView>
    );
}

export default OptimiseMap;
