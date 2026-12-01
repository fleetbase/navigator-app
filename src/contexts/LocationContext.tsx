import React, { createContext, useState, useEffect, useCallback, useContext, useMemo } from 'react';
import { AppState, Platform } from 'react-native';
import BackgroundGeolocation from 'react-native-background-geolocation';
import BackgroundFetch from 'react-native-background-fetch';
import { check, PERMISSIONS, RESULTS } from 'react-native-permissions';
import { getApplicationName } from 'react-native-device-info';
import { Place, Point } from '@fleetbase/sdk';
import { isEmpty } from '../utils';
import { useAuth } from './AuthContext';
import useStorage from '../hooks/use-storage';
import useFleetbase from '../hooks/use-fleetbase';

const LocationContext = createContext({
    location: null,
    isTracking: false,
    startTracking: () => {},
    stopTracking: () => {},
    hasLocationPermission: false,
    permissionStatus: undefined,
    refreshPermissionStatus: async () => {},
});

const getLocationPermission = () => (Platform.OS === 'ios' ? PERMISSIONS.IOS.LOCATION_WHEN_IN_USE : PERMISSIONS.ANDROID.ACCESS_FINE_LOCATION);

/** The name this build is installed under (the brand's, not "Fleetbase Navigator"), for the Android background-location rationale. */
const appName = (): string => {
    try {
        return getApplicationName() || 'Navigator';
    } catch {
        return 'Navigator';
    }
};

export const isLocationTrackingAllowed = ({ driver, isOnline, permissionStatus }) => Boolean(driver && isOnline && permissionStatus === RESULTS.GRANTED);

export const LocationProvider = ({ children }) => {
    const { isOnline, driver, trackDriver } = useAuth();
    const { adapter } = useFleetbase();
    const [authToken] = useStorage('_driver_token');
    const [location, setLocation] = useStorage(`${driver?.id ?? 'anon'}_location`, {});
    const [isTracking, setIsTracking] = useState(false);
    const [permissionStatus, setPermissionStatus] = useState(Platform.OS === 'web' ? RESULTS.GRANTED : RESULTS.DENIED);
    const canTrackLocation = isLocationTrackingAllowed({ driver, isOnline, permissionStatus });
    const hasStoredLocation = !isEmpty(location);

    // Read the location permission again; also used after the app itself asked for it (Android's prompt does not background the app).
    const refreshPermissionStatus = useCallback(async () => {
        if (Platform.OS === 'web') return;
        try {
            setPermissionStatus(await check(getLocationPermission()));
        } catch {
            // Leave the last known state.
        }
    }, []);

    // Keep native tracking synchronized with permission changes made in Settings.
    useEffect(() => {
        if (Platform.OS === 'web') return;

        refreshPermissionStatus();
        const subscription = AppState.addEventListener('change', (nextState) => {
            if (nextState === 'active') {
                refreshPermissionStatus();
            }
        });

        return () => {
            subscription.remove();
        };
    }, [refreshPermissionStatus]);

    // Manually track location
    const trackLocation = useCallback(async () => {
        if (!canTrackLocation) return;

        try {
            const location = await BackgroundGeolocation.getCurrentPosition({
                samples: 3,
                desiredAccuracy: 1,
                extras: {
                    event: 'getCurrentPosition',
                },
            });
            setLocation(location);
            trackDriver(location.coords);
        } catch (error) {
            console.warn('Error attempting to track and update location:', error);
        }
    }, [canTrackLocation, trackDriver, setLocation]);

    // Get the drivers location as a Place
    const getDriverLocationAsPlace = useCallback(
        (attributes = {}) => {
            const { coords } = location;

            return new Place(
                {
                    id: 'driver',
                    name: 'Driver Location',
                    street1: 'Driver Location',
                    location: new Point(coords.latitude, coords.longitude),
                    ...attributes,
                },
                adapter
            );
        },
        [location, adapter]
    );

    // Get the HTTP configuration for background geolocation tracking
    const getHttpConfig = useCallback(() => {
        if (!adapter || !driver?.id || !authToken) return {};

        return {
            url: `${adapter.host}/${adapter.namespace}/drivers/${driver.id}/track`,
            headers: {
                Authorization: `Bearer ${authToken}`,
                'Content-Type': 'application/json',
                'User-Agent': '@fleetbase/navigator-app',
            },
            httpRootProperty: '.',
            locationTemplate:
                '{"latitude":<%= latitude %>,"longitude":<%= longitude %>,"heading":<%= heading %>,"speed":<%= speed %>,"altitude":<%= altitude %>,"timestamp":"<%= timestamp %>","activity":"<%= activity.type %>","is_moving":<%= is_moving %>,"battery":{"level":<%= battery.level %>,"is_charging":<%= battery.is_charging %>}}',
        };
    }, [adapter, driver?.id, authToken]);

    // Callback to handle location updates.
    const onLocation = useCallback(
        (location) => {
            setLocation(location);
        },
        [setLocation]
    );

    // Callback to handle activity updates.
    const onMotionChange = useCallback(
        (event) => {
            if (event.location) {
                onLocation(event.location);
            }
        },
        [onLocation]
    );

    // Callback to handle location errors.
    const onLocationError = useCallback((error) => {
        console.warn('[BackgroundGeolocation] onLocationError:', error);
    }, []);

    // Function to start tracking.
    const startTracking = useCallback(() => {
        if (!canTrackLocation) return;

        BackgroundGeolocation.start(() => {
            setIsTracking(true);
            console.log('[BackgroundGeolocation] Tracking started');
        });
    }, [canTrackLocation]);

    // Function to stop tracking.
    const stopTracking = useCallback(() => {
        BackgroundGeolocation.stop(() => {
            setIsTracking(false);
            console.log('[BackgroundGeolocation] Tracking stopped');
        });
    }, []);

    useEffect(() => {
        if (!canTrackLocation) {
            stopTracking();
            return;
        }

        let isActive = true;
        const subscriptions = [];

        BackgroundGeolocation.ready(
            {
                backgroundPermissionRationale: {
                    title: `Allow ${appName()} to access your location`,
                    message: `${appName()} collects precise location data to enable real-time driver tracking and order progress updates for your organization’s dispatchers and operations team, even when the app is closed or not in use. Location is collected while you are online and is sent securely to your organization.`,
                    positiveAction: 'Allow',
                    negativeAction: 'Deny',
                },
                desiredAccuracy: BackgroundGeolocation.DESIRED_ACCURACY_HIGH,
                distanceFilter: 10,
                stopOnTerminate: false,
                startOnBoot: true,
                stopTimeout: 1,
                debug: false,
                // A parked driver does not move, and without movement nothing is recorded. The
                // heartbeat asks for a position once a minute anyway (see onHeartbeat), so
                // dispatch and the order's ETA are never working from a position minutes old.
                heartbeatInterval: 60,
                preventSuspend: true,
                ...getHttpConfig(),
            },
            (state) => {
                console.log('[BackgroundGeolocation] is ready:', state);
                if (isActive) {
                    startTracking();
                }
            }
        );

        // Subscribe to location events.
        subscriptions.push(BackgroundGeolocation.onLocation(onLocation, onLocationError));

        // Subscribe to motion and activity events.
        subscriptions.push(BackgroundGeolocation.onMotionChange(onMotionChange));

        // While standing still: take a position on each heartbeat. `persist` records it, and a
        // recorded position is uploaded to the server like any other.
        subscriptions.push(
            BackgroundGeolocation.onHeartbeat(() => {
                BackgroundGeolocation.getCurrentPosition({ samples: 1, persist: true, extras: { event: 'heartbeat' } })
                    .then((position) => {
                        if (isActive) setLocation(position);
                    })
                    .catch(() => {});
            })
        );

        /*
         * `ready` only takes its settings the first time it is called in a launch. Signing in
         * as someone else, switching organisation or linking another server changes where
         * positions must be sent and with whose token, so that part is applied again here;
         * otherwise positions keep going to the old address with the old token.
         */
        const http = getHttpConfig();
        if (http.url) {
            BackgroundGeolocation.setConfig(http).catch(() => {});
        }

        // Clean up the listener when unmounting.
        return () => {
            isActive = false;
            subscriptions.forEach((subscription) => subscription?.remove?.());
        };
    }, [canTrackLocation, onLocation, onLocationError, onMotionChange, getHttpConfig, startTracking, stopTracking]);

    /*
     * With the app open and the driver online, report the position every minute. The
     * operating system decides when background fetch runs (every fifteen minutes at best), and
     * movement-based recording says nothing while the vehicle is parked, so on their own they
     * leave the server's copy of a waiting driver's position many minutes old.
     */
    useEffect(() => {
        if (!canTrackLocation || Platform.OS === 'web') return;

        const timer = setInterval(() => {
            if (AppState.currentState === 'active') {
                trackLocation();
            }
        }, 60000);

        return () => clearInterval(timer);
    }, [canTrackLocation, trackLocation]);

    // Configure BackgroundFetch for periodic tasks.
    useEffect(() => {
        if (!canTrackLocation) {
            BackgroundFetch.stop();
            return;
        }

        BackgroundFetch.configure(
            {
                minimumFetchInterval: 5,
                stopOnTerminate: false,
                startOnBoot: true,
            },
            async (taskId) => {
                await trackLocation();
                BackgroundFetch.finish(taskId);
            },
            (error) => {
                console.warn('[BackgroundFetch] failed to configure:', error);
            }
        );

        if (!hasStoredLocation && driver) {
            trackLocation();
        }

        return () => {
            BackgroundFetch.stop();
        };
    }, [canTrackLocation, driver?.id, hasStoredLocation, trackLocation]);

    // Memoize the context value to prevent unnecessary re-renders.
    const value = useMemo(
        () => ({
            location,
            isTracking,
            startTracking,
            stopTracking,
            getDriverLocationAsPlace,
            trackLocation,
            // Whether the location permission is granted, and a way to read it again after asking.
            hasLocationPermission: permissionStatus === RESULTS.GRANTED || permissionStatus === RESULTS.LIMITED,
            permissionStatus,
            refreshPermissionStatus,
        }),
        [location, isTracking, startTracking, stopTracking, getDriverLocationAsPlace, trackLocation, permissionStatus, refreshPermissionStatus]
    );

    return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
};

// Custom hook to use the LocationContext.
export const useLocation = () => {
    const context = useContext(LocationContext);
    if (context === undefined) {
        throw new Error('useLocation must be used within a LocationProvider');
    }
    return context;
};
