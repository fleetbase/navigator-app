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
 * So on iOS the region is worked out here and set directly. Apple's map still fits any region
 * into its safe area, not the whole map (on a full-screen map, between the status bar and the
 * home indicator), so that part is measured once per map, from where the map's own visible
 * region lands, and each region is planned against it. The Legal label is lifted above the sheet.
 */
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { Platform, type LayoutChangeEvent } from 'react-native';
import type MapView from 'react-native-maps';
import type { EdgePadding, LatLng, Region } from 'react-native-maps';

export type Cover = { top?: number; bottom?: number };

type Margins = { top: number; right: number; bottom: number; left: number };

const APPLE = Platform.OS === 'ios';
const NONE: Margins = { top: 0, right: 0, bottom: 0, left: 0 };
/** The closest a fit zooms in, as longitude across the map: a few streets. */
const CLOSEST = 0.004;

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
                : { mapPadding: { top, right: 0, bottom, left: 0 } },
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
            ref.current?.animateToRegion(
                { latitude: latitude + (y * k) / scale, longitude: longitude - x / scale, latitudeDelta: (high * k) / scale, longitudeDelta: wide / scale },
                duration
            );
        },
        [ref, measure, top, bottom]
    );

    /** Fit coordinates into the part that shows, with `padding` of breathing space inside it. */
    const fit = useCallback(
        (coordinates: LatLng[], padding: EdgePadding, animated: boolean) => {
            const { width, height } = size.current;
            if (!APPLE || !width || !height || !coordinates.length) {
                ref.current?.fitToCoordinates(coordinates, { edgePadding: padding, animated });
                return;
            }
            const latitudes = coordinates.map((c) => c.latitude);
            const longitudes = coordinates.map((c) => c.longitude);
            const north = Math.max(...latitudes);
            const south = Math.min(...latitudes);
            const east = Math.max(...longitudes);
            const west = Math.min(...longitudes);
            const latitude = (north + south) / 2;
            const k = Math.cos((latitude * Math.PI) / 180);
            const roomWide = Math.max(width - padding.left - padding.right, width * 0.3);
            const roomHigh = Math.max(height - top - bottom - padding.top - padding.bottom, height * 0.12);
            const scale = Math.min(roomWide / Math.max(east - west, 1e-9), (roomHigh * k) / Math.max(north - south, 1e-9), width / CLOSEST);
            place(latitude, (east + west) / 2, scale, padding, animated ? 300 : 0);
        },
        [ref, top, bottom, place]
    );

    /** Centre a region in the part that shows. */
    const centre = useCallback(
        (region: Region, duration?: number) => {
            const { width, height } = size.current;
            if (!APPLE || !width || !height) {
                ref.current?.animateToRegion(region, duration);
                return;
            }
            const k = Math.cos((region.latitude * Math.PI) / 180);
            const scale = Math.min(width / region.longitudeDelta, (height * k) / region.latitudeDelta);
            place(region.latitude, region.longitude, scale, NONE, duration ?? 500);
        },
        [ref, place]
    );

    return { mapProps, fit, centre };
}
