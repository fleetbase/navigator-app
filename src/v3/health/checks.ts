/**
 * The phone check (design section AL, s187–s190): the settings on this phone that
 * stop or slow live tracking, read on the phone itself — no server.
 *
 * Every read goes through a maintained library the app already ships, so there is
 * no native module of our own:
 *   - location always / while using, precise, notifications: react-native-permissions
 *   - Android battery optimisation (and the maker's own power manager):
 *     react-native-background-geolocation's `deviceSettings`
 *   - iOS Background App Refresh: react-native-background-fetch's `status()`
 *     (UIApplication.backgroundRefreshStatus)
 *   - Low Power Mode / Battery Saver: react-native-device-info's `getPowerState()`
 *
 * Red stops tracking, amber slows it (the states board's note 1). A read that fails
 * is left out rather than reported as a problem: the card never nags about what it
 * could not see.
 */
import { Platform } from 'react-native';
import { check, request, checkNotifications, requestNotifications, checkLocationAccuracy, PERMISSIONS, RESULTS } from 'react-native-permissions';
import BackgroundGeolocation from 'react-native-background-geolocation';
import BackgroundFetch from 'react-native-background-fetch';
import { getPowerState } from 'react-native-device-info';
import { openSettings } from '../permissions/permissions';

export type HealthId = 'locationAlways' | 'precise' | 'battery' | 'backgroundRefresh' | 'notifications' | 'lowPower';
export type HealthSeverity = 'red' | 'amber';

/** In the order they are offered: what stops tracking first. */
export const HEALTH_ORDER: HealthId[] = ['locationAlways', 'precise', 'battery', 'backgroundRefresh', 'notifications', 'lowPower'];

export const SEVERITY: Record<HealthId, HealthSeverity> = {
    locationAlways: 'red',
    precise: 'red',
    battery: 'red',
    backgroundRefresh: 'amber',
    notifications: 'amber',
    lowPower: 'amber',
};

/** Low Power Mode and Battery Saver can't be opened from an app: "How", not Fix. */
export const FIXABLE: Record<HealthId, boolean> = {
    locationAlways: true,
    precise: true,
    battery: true,
    backgroundRefresh: true,
    notifications: true,
    lowPower: false,
};

/** true = fine, false = a problem, absent = not read on this phone (or not a thing here). */
export type HealthReadings = Partial<Record<HealthId, boolean>>;

/** What applies on this platform, for the full list. */
export function checksFor(platform: string = Platform.OS): HealthId[] {
    return HEALTH_ORDER.filter((id) => (id === 'battery' ? platform === 'android' : id === 'backgroundRefresh' ? platform === 'ios' : true));
}

const granted = (status: string) => status === RESULTS.GRANTED || status === RESULTS.LIMITED;

async function settle<T>(read: () => Promise<T>): Promise<T | undefined> {
    try {
        return await read();
    } catch {
        return undefined;
    }
}

/** Reads every check. Under a second on a real phone (the states board's J). */
export async function readHealth(): Promise<HealthReadings> {
    const readings: HealthReadings = {};
    const ios = Platform.OS === 'ios';

    const [whenInUse, always, fine, notifications, power, refresh, ignoringBattery] = await Promise.all([
        settle(() => check(ios ? PERMISSIONS.IOS.LOCATION_WHEN_IN_USE : PERMISSIONS.ANDROID.ACCESS_COARSE_LOCATION)),
        settle(() => check(ios ? PERMISSIONS.IOS.LOCATION_ALWAYS : PERMISSIONS.ANDROID.ACCESS_BACKGROUND_LOCATION)),
        settle(() => (ios ? Promise.resolve(undefined) : check(PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION))),
        settle(() => checkNotifications()),
        settle(() => getPowerState()),
        settle(() => (ios ? BackgroundFetch.status() : Promise.resolve(undefined))),
        settle(() => (ios ? Promise.resolve(undefined) : BackgroundGeolocation.deviceSettings.isIgnoringBatteryOptimizations())),
    ]);

    if (always !== undefined) readings.locationAlways = granted(always);
    // Precise only means something once there is a location grant to be precise about.
    const located = (whenInUse !== undefined && granted(whenInUse)) || (always !== undefined && granted(always)) || (fine !== undefined && granted(fine));
    if (located) {
        if (ios) {
            const accuracy = await settle(() => checkLocationAccuracy());
            if (accuracy !== undefined) readings.precise = accuracy === 'full';
        } else if (fine !== undefined) {
            readings.precise = granted(fine);
        }
    }
    if (notifications) readings.notifications = granted(notifications.status);
    if (power && typeof power.lowPowerMode === 'boolean') readings.lowPower = !power.lowPowerMode;
    if (ios && typeof refresh === 'number') readings.backgroundRefresh = refresh === BackgroundFetch.STATUS_AVAILABLE;
    if (!ios && typeof ignoringBattery === 'boolean') readings.battery = ignoringBattery;
    return readings;
}

/** The problems, worst first. */
export function problemsOf(readings: HealthReadings, severity?: HealthSeverity): HealthId[] {
    return HEALTH_ORDER.filter((id) => readings[id] === false && (!severity || SEVERITY[id] === severity));
}

/**
 * The Fix: the app's own dialog where there is one (Android asks for background
 * location, precise location and the battery exemption itself), otherwise the
 * app's page in the phone's Settings. iOS can only open the app's page, not a
 * section of it, so the card says which row to tap.
 */
export async function fixHealth(id: HealthId, readings: HealthReadings): Promise<void> {
    const ios = Platform.OS === 'ios';
    try {
        if (!ios && id === 'battery') {
            const ask = await BackgroundGeolocation.deviceSettings.showIgnoreBatteryOptimizations();
            await BackgroundGeolocation.deviceSettings.show(ask);
            return;
        }
        if (!ios && id === 'locationAlways') {
            const status = await check(PERMISSIONS.ANDROID.ACCESS_BACKGROUND_LOCATION);
            if (status === RESULTS.DENIED) {
                await request(PERMISSIONS.ANDROID.ACCESS_BACKGROUND_LOCATION);
                return;
            }
        }
        if (!ios && id === 'precise') {
            const status = await check(PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION);
            if (status === RESULTS.DENIED) {
                await request(PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION);
                return;
            }
        }
        if (id === 'notifications') {
            const { status } = await checkNotifications();
            if (status === RESULTS.DENIED) {
                await requestNotifications(['alert', 'sound', 'badge']);
                return;
            }
        }
        if (ios && id === 'locationAlways' && readings.locationAlways === false) {
            // While Using granted and Always never asked: iOS shows its own upgrade prompt once.
            const status = await check(PERMISSIONS.IOS.LOCATION_ALWAYS);
            if (status === RESULTS.DENIED) {
                const after = await request(PERMISSIONS.IOS.LOCATION_ALWAYS);
                if (granted(after)) return;
            }
        }
    } catch {
        // Fall through to Settings.
    }
    await openSettings().catch(() => undefined);
}

/** The maker's own sleeping-apps screen (Samsung, Xiaomi, Huawei…), where the phone has one. */
export async function openMakerPowerManager(): Promise<boolean> {
    if (Platform.OS !== 'android') return false;
    try {
        const ask = await BackgroundGeolocation.deviceSettings.showPowerManager();
        await BackgroundGeolocation.deviceSettings.show(ask);
        return true;
    } catch {
        return false;
    }
}
