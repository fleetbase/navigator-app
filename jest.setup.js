/**
 * Native modules with no JS fallback. Kept deliberately small — mock only what
 * a unit test cannot construct, so tests still exercise real code paths.
 */
jest.mock('react-native-config', () => ({}));

jest.mock('react-native-mmkv', () => {
    const store = new Map();
    const listeners = new Set();
    const instance = {
        set: (k, v) => { store.set(k, v); listeners.forEach((fn) => fn(k)); },
        getString: (k) => (typeof store.get(k) === 'string' ? store.get(k) : undefined),
        getNumber: (k) => (typeof store.get(k) === 'number' ? store.get(k) : undefined),
        getBoolean: (k) => (typeof store.get(k) === 'boolean' ? store.get(k) : undefined),
        contains: (k) => store.has(k),
        remove: (k) => { store.delete(k); listeners.forEach((fn) => fn(k)); },
        clearAll: () => store.clear(),
        getAllKeys: () => [...store.keys()],
        addOnValueChangedListener: (fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; },
    };
    return { createMMKV: () => instance, MMKV: function () { return instance; } };
});

jest.mock('react-native-device-info', () => ({ getVersion: () => '3.0.0', getBuildNumber: () => '1' }));

// Reanimated / worklets: the JS-side mock avoids pulling the native runtime in.
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock'));

/**
 * BootSplash is a native module with no JS fallback; V3App calls hide() on mount.
 */
jest.mock('react-native-bootsplash', () => ({
    hide: jest.fn(() => Promise.resolve()),
    show: jest.fn(() => Promise.resolve()),
    isVisible: jest.fn(() => Promise.resolve(false)),
}));

/**
 * react-native-permissions reaches for a TurboModule that does not exist under
 * Jest. The library ships an official mock for exactly this.
 */
jest.mock('react-native-permissions', () => require('react-native-permissions/mock'));

/**
 * react-native-maps is native through and through. The route surface renders
 * markers and a polyline into it; the tests assert on what surrounds the map,
 * so a View that keeps its children is enough — and it keeps the markers'
 * testIDs reachable, so a test can still count the stops on the map.
 */
jest.mock('react-native-maps', () => {
    const React = require('react');
    const { View } = require('react-native');
    const MapView = React.forwardRef((props, ref) => {
        React.useImperativeHandle(ref, () => ({ fitToCoordinates: jest.fn(), animateToRegion: jest.fn() }));
        return React.createElement(View, { testID: props.testID ?? 'map-view' }, props.children);
    });
    const Marker = (props) => React.createElement(View, { testID: props.testID }, props.children);
    const Polyline = () => null;
    return { __esModule: true, default: MapView, Marker, Polyline, PROVIDER_GOOGLE: 'google', PROVIDER_DEFAULT: undefined };
});

/**
 * react-native-localize reads the OS. Tests get a British English phone, which
 * is the case the `en-GB` → `en` catalogue match exists for.
 */
jest.mock('react-native-localize', () => ({
    getLocales: () => [{ languageTag: 'en-GB', languageCode: 'en', countryCode: 'GB', isRTL: false }],
    findBestLanguageTag: () => ({ languageTag: 'en-GB', isRTL: false }),
}));

/**
 * react-native-fs builds a NativeEventEmitter on import, which throws without
 * its native module. The fuel receipt scanner and the camera only reach for it
 * when a photo is taken, so stubs that resolve are enough.
 */
jest.mock('react-native-fs', () => ({
    __esModule: true,
    default: {
        CachesDirectoryPath: '/tmp/caches',
        DocumentDirectoryPath: '/tmp/documents',
        writeFile: jest.fn(() => Promise.resolve()),
        readFile: jest.fn(() => Promise.resolve('')),
        unlink: jest.fn(() => Promise.resolve()),
        exists: jest.fn(() => Promise.resolve(false)),
    },
}));

// Clipboard is a TurboModule; the library ships a mock.
jest.mock('@react-native-clipboard/clipboard', () => require('@react-native-clipboard/clipboard/jest/clipboard-mock.js'));

/**
 * react-native-notifications builds a NativeEventEmitter on import. v3 only
 * registers for remote pushes and posts / clears local notifications.
 */
jest.mock('react-native-notifications', () => {
    const events = () => ({
        registerRemoteNotificationsRegistered: jest.fn(() => ({ remove: jest.fn() })),
        registerRemoteNotificationsRegistrationFailed: jest.fn(() => ({ remove: jest.fn() })),
        registerNotificationReceivedForeground: jest.fn(() => ({ remove: jest.fn() })),
        registerNotificationReceivedBackground: jest.fn(() => ({ remove: jest.fn() })),
        registerNotificationOpened: jest.fn(() => ({ remove: jest.fn() })),
    });
    const Notifications = {
        registerRemoteNotifications: jest.fn(),
        setCategories: jest.fn(),
        postLocalNotification: jest.fn(),
        cancelLocalNotification: jest.fn(),
        getInitialNotification: jest.fn(() => Promise.resolve(undefined)),
        events,
        ios: { removeDeliveredNotifications: jest.fn() },
    };
    class NotificationAction { constructor(...args) { this.args = args; } }
    class NotificationCategory { constructor(...args) { this.args = args; } }
    return { Notifications, NotificationAction, NotificationCategory };
});

/**
 * Background geolocation / fetch build NativeEventEmitters on import. v3 reads
 * device settings and the Background App Refresh status for its health checks;
 * a suite that drives tracking itself mocks these with its own.
 */
jest.mock('react-native-background-geolocation', () => ({
    __esModule: true,
    default: {
        deviceSettings: {
            isIgnoringBatteryOptimizations: jest.fn(() => Promise.resolve(true)),
            showIgnoreBatteryOptimizations: jest.fn(() => Promise.resolve({})),
            showPowerManager: jest.fn(() => Promise.resolve({})),
            show: jest.fn(() => Promise.resolve()),
        },
        onLocation: jest.fn(() => ({ remove: jest.fn() })),
        onMotionChange: jest.fn(() => ({ remove: jest.fn() })),
        onHeartbeat: jest.fn(() => ({ remove: jest.fn() })),
        ready: jest.fn(() => Promise.resolve({ enabled: false })),
        start: jest.fn(() => Promise.resolve({})),
        stop: jest.fn(() => Promise.resolve({})),
        getCurrentPosition: jest.fn(() => Promise.resolve({ coords: { latitude: 0, longitude: 0 } })),
    },
}));

jest.mock('react-native-background-fetch', () => ({
    __esModule: true,
    default: {
        STATUS_RESTRICTED: 0,
        STATUS_DENIED: 1,
        STATUS_AVAILABLE: 2,
        status: jest.fn(() => Promise.resolve(2)),
        configure: jest.fn(),
        finish: jest.fn(),
        stop: jest.fn(),
    },
}));

/**
 * Screens read the safe-area insets themselves (heroes that run under the
 * status bar, foot bars over the home indicator). The library's mock answers
 * zero insets when a test mounts a screen without a SafeAreaProvider, and still
 * honours a provider's initialMetrics when one does.
 */
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/**
 * @sentry/react-native ships ESM and a native SDK. The crash reporter only
 * starts when a build has a DSN, which tests never do.
 */
jest.mock('@sentry/react-native', () => ({
    init: jest.fn(),
    setTag: jest.fn(),
    setTags: jest.fn(),
    captureException: jest.fn(),
    withScope: jest.fn((fn) => fn({ setTag: jest.fn(), setContext: jest.fn() })),
}));
