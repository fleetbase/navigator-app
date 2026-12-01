const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');
const { wrapWithReanimatedMetroConfig } = require('react-native-reanimated/metro-config');

// Point the app at brand/ on every Metro start (Babel's config runs it too, but only
// when a file is transformed, which a warm cache skips).
require('./scripts/link-brand').linkBrand(__dirname);

const defaultConfig = getDefaultConfig(__dirname);
const defaultRewrite = defaultConfig.server?.rewriteRequestUrl ?? ((url) => url);

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * Screens load through `import()` (the screen registry, src/v3/extensions). In
 * development the app asks Metro for a "lazy" bundle, which splits at every
 * `import()`, so each screen would be built and downloaded the first time it
 * opened. Asking for the whole app up front avoids that wait on every new screen.
 * Release builds always contain the whole app.
 *
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
    server: {
        rewriteRequestUrl: (url) => defaultRewrite(url).replace(/([?&])lazy=true\b/, '$1lazy=false'),
    },
};

/*
 * Sentry stamps a Debug ID into the bundle and its source map so a release
 * build's uploaded map matches its crashes. It sends nothing itself; crash
 * reporting stays off unless the build has a SENTRY_DSN (src/v3/crash).
 * The web replay and feedback widgets are left out of the bundle.
 */
const { withSentryConfig } = require('@sentry/react-native/metro');

module.exports = withSentryConfig(wrapWithReanimatedMetroConfig(mergeConfig(defaultConfig, config)), {
    annotateReactComponents: false,
    includeWebReplay: false,
    includeWebFeedback: false,
});
