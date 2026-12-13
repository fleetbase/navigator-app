/**
 * A map with parts of it covered (floating chips at the top, a sheet at the bottom), framed so
 * what it fits lands in the part that shows.
 *
 * Google's map (Android) and the web's stand-in take the covered parts as `mapPadding` and fit
 * and centre inside what is left. Apple's map takes `mapPadding` as its layout margins, and a
 * fit inside those margins comes out far too wide when the visible part is a short band above a
 * tall sheet: the Home map showed a whole region with the route as a cluster of pins. Its own fit
 * with the covered parts as edge padding does the same.
 *
 * Google's own fit (`fitToCoordinates`) is fine across a city but not across a continent: past
 * what the visible part can hold at Google's widest zoom, it lands on a view that shows none of
 * the points (a driver's phone in Ulaanbaatar and their orders in Singapore showed Africa). So on
 * Android the camera is worked out here too, in Google's own terms (a centre and a zoom), and the
 * widest it can go is simply the widest Google allows, centred on the points.
 *
 * So on iOS the region is worked out here and set directly. Apple's map still fits any region
 * into its safe area, not the whole map (on a full-screen map, between the status bar and the
 * home indicator), so that part is measured once per map, from where the map's own visible
 * region lands, and each region is planned against it. The Legal label is lifted above the sheet.
 */
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { Platform, type LayoutChangeEvent } from 'react-native';
import type MapView from 'react-native-maps';
import type { EdgePadding, LatLng, Region } from 'react-native-maps';
import { haversineM } from '../data/routeGeo';

/**
 * Past this from every waypoint in view, a point (the driver, or the road from them) is left out
 * of what a map frames: a driver in another city, or a phone abroad, would shrink the view to a
 * region with the waypoints a dot in it. Its line still runs off the edge towards them.
 */
export const FAR_M = 150_000;

/** The points within reach of at least one anchor (all of them when there is no anchor). */
export function withinReach<T extends LatLng>(points: T[], anchors: LatLng[]): T[] {
    if (!anchors.length) return points;
    return points.filter((point) => anchors.some((anchor) => haversineM(point, anchor) <= FAR_M));
}

export type Cover = { top?: number; bottom?: number };

type Margins = { top: number; right: number; bottom: number; left: number };

const APPLE = Platform.OS === 'ios';
const NONE: Margins = { top: 0, right: 0, bottom: 0, left: 0 };
/** The closest a fit zooms in, as longitude across the map: a few streets. */
const CLOSEST = 0.004;

/** Google's world at zoom 0 is a square this many points across. */
const TILE = 256;
/** Mercator y (radians) of a latitude, which is how Google lays out north and south. */
const mercator = (latitude: number) => {
    const phi = (Math.max(-85, Math.min(85, latitude)) * Math.PI) / 180;
    return Math.log(Math.tan(Math.PI / 4 + phi / 2));
};
const latitudeOf = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

/** A coordinate a map can show: numbers, on the globe. */
const usable = (c: LatLng) => !!c && Number.isFinite(c.latitude) && Number.isFinite(c?.longitude) && Math.abs(c.latitude) <= 90 && Math.abs(c.longitude) <= 180;

/**
 * A region Apple's map accepts. It throws, and the app closes, on a span wider than the globe or
 * a centre off it: a fit across far-apart points (a driver in Ulaanbaatar, orders in Singapore)
 * worked out here came to more than 180 degrees of latitude.
 */
const accepted = (r: Region) =>
    usable(r) && Number.isFinite(r.latitudeDelta) && Number.isFinite(r.longitudeDelta) && r.latitudeDelta > 0 && r.longitudeDelta > 0 && r.latitudeDelta <= 170 && r.longitudeDelta <= 350;

export function useCoveredMap(ref: RefObject<MapView | null>, cover: Cover) {
    const top = cover.top ?? 0;
    const bottom = cover.bottom ?? 0;
    const size = useRef({ width: 0, height: 0 });
    const margins = useRef<Promise<Margins> | null>(null);

    /** Props for the MapView: the covered parts, said the way this platform's map takes them. */
    const mapProps = useMemo(
        () =>
            APPLE
                ? {
                      legalLabelInsets: { top: 0, right: 0, bottom: bottom + 8, left: 12 },
                      onLayout: (event: LayoutChangeEvent) => {
                          const { width, height } = event.nativeEvent.layout;
                          if (width !== size.current.width || height !== size.current.height) margins.current = null;
                          size.current = { width, height };
                      },
                  }
                : {
                      mapPadding: { top, right: 0, bottom, left: 0 },
                      onLayout: (event: LayoutChangeEvent) => {
                          const { width, height } = event.nativeEvent.layout;
                          size.current = { width, height };
                      },
                  },
        [top, bottom]
    );

    /** Where Apple's map fits a region: its margins, measured once per size of map. */
    const measure = useCallback((): Promise<Margins> => {
        if (margins.current) return margins.current;
        const probe = async (): Promise<Margins> => {
            const map = ref.current;
            const { width, height } = size.current;
            if (!map || !width || !height) return NONE;
            // The map's own visible region is the part it fits regions into; its corners are the margins.
            const { northEast, southWest } = await map.getMapBoundaries();
            const [ne, sw] = await Promise.all([map.pointForCoordinate(northEast), map.pointForCoordinate(southWest)]);
            const measured = { top: ne.y, right: width - ne.x, bottom: height - sw.y, left: sw.x };
            // Anything outside a third of the map is a bad reading; plan against the whole map instead.
            const sane = (value: number, of: number) => Number.isFinite(value) && value > -1 && value < of / 3;
            return sane(measured.top, height) && sane(measured.bottom, height) && sane(measured.left, width) && sane(measured.right, width) ? measured : NONE;
        };
        const measuring = probe().catch(() => NONE);
        margins.current = measuring;
        return measuring;
    }, [ref]);

    /**
     * Show the point (latitude, longitude) at the centre of the part that shows, at `scale`
     * points to a degree of longitude; `padding` is breathing space inside the uncovered part.
     * Says whether it could: a region Apple's map would refuse is not set.
     */
    const place = useCallback(
        async (latitude: number, longitude: number, scale: number, padding: EdgePadding, duration: number) => {
            const { width, height } = size.current;
            const m = await measure();
            const wide = width - m.left - m.right;
            const high = height - m.top - m.bottom;
            // On the screen a degree of latitude is 1/cos(latitude) times a degree of longitude.
            const k = Math.cos((latitude * Math.PI) / 180);
            // Apple's map puts the region's centre at the centre of its margins; move it so the point lands at the band's centre.
            const x = (padding.left + width - padding.right) / 2 - (m.left + wide / 2);
            const y = (top + padding.top + height - bottom - padding.bottom) / 2 - (m.top + high / 2);
            const region = { latitude: latitude + (y * k) / scale, longitude: longitude - x / scale, latitudeDelta: (high * k) / scale, longitudeDelta: wide / scale };
            if (!accepted(region)) return false;
            ref.current?.animateToRegion(region, duration);
            return true;
        },
        [ref, measure, top, bottom]
    );

    /** Fit coordinates into the part that shows, with `padding` of breathing space inside it. */
    const fit = useCallback(
        (given: LatLng[], padding: EdgePadding, animated: boolean) => {
            const coordinates = given.filter(usable);
            if (!coordinates.length) return;
            const { width, height } = size.current;
            // The map's own fit, which never asks for a region it can't show: zoomed out on iOS, but it stays up.
            const ownFit = () =>
                ref.current?.fitToCoordinates(coordinates, { edgePadding: APPLE ? { ...padding, top: padding.top + top, bottom: padding.bottom + bottom } : padding, animated });
            if (!width || !height) {
                ownFit();
                return;
            }
            const latitudes = coordinates.map((c) => c.latitude);
            const longitudes = coordinates.map((c) => c.longitude);
            const north = Math.max(...latitudes);
            const south = Math.min(...latitudes);
            const east = Math.max(...longitudes);
            const west = Math.min(...longitudes);
            if (!APPLE) {
                // Google centres its camera in the part `mapPadding` leaves; the zoom is how wide its world is.
                const roomWide = Math.max(width - padding.left - padding.right, width * 0.3);
                const roomHigh = Math.max(height - top - bottom - padding.top - padding.bottom, height * 0.12);
                const yNorth = mercator(north);
                const ySouth = mercator(south);
                const world = Math.min(roomWide / (Math.max(east - west, 1e-9) / 360), roomHigh / (Math.max(yNorth - ySouth, 1e-12) / (2 * Math.PI)), (width * 360) / CLOSEST);
                // Uneven breathing space puts the points' centre off the camera's; move the camera to match.
                const y = (yNorth + ySouth) / 2 + (((padding.top - padding.bottom) / 2) * 2 * Math.PI) / world;
                const longitude = (east + west) / 2 - (((padding.left - padding.right) / 2) * 360) / world;
                const camera = { center: { latitude: latitudeOf(y), longitude }, zoom: Math.max(0, Math.log2(world / TILE)), heading: 0, pitch: 0 };
                if (animated) ref.current?.animateCamera(camera, { duration: 300 });
                else ref.current?.setCamera(camera);
                return;
            }
            const latitude = (north + south) / 2;
            const k = Math.cos((latitude * Math.PI) / 180);
            const roomWide = Math.max(width - padding.left - padding.right, width * 0.3);
            const roomHigh = Math.max(height - top - bottom - padding.top - padding.bottom, height * 0.12);
            const scale = Math.min(roomWide / Math.max(east - west, 1e-9), (roomHigh * k) / Math.max(north - south, 1e-9), width / CLOSEST);
            place(latitude, (east + west) / 2, scale, padding, animated ? 300 : 0).then((placed) => placed || ownFit());
        },
        [ref, top, bottom, place]
    );

    /** Centre a region in the part that shows. */
    const centre = useCallback(
        (region: Region, duration?: number) => {
            if (!accepted(region)) return;
            const { width, height } = size.current;
            if (!APPLE || !width || !height) {
                ref.current?.animateToRegion(region, duration);
                return;
            }
            const k = Math.cos((region.latitude * Math.PI) / 180);
            const scale = Math.min(width / region.longitudeDelta, (height * k) / region.latitudeDelta);
            place(region.latitude, region.longitude, scale, NONE, duration ?? 500).then((placed) => placed || ref.current?.animateToRegion(region, duration));
        },
        [ref, place]
    );

    return { mapProps, fit, centre };
}
