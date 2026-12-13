/**
 * In a release build, console.log, info and debug print nothing.
 *
 * On Android they go to the system log, which any app with log access or a USB cable can read;
 * a log of the location SDK's state once printed the driver's sign-in token there. Warnings and
 * errors still print, and crash reports do not read the console (see v3/crash/scrub.ts).
 * Imported first by the entry file, before anything else can log.
 */
declare const __DEV__: boolean;

if (!__DEV__) {
    const silent = () => {};
    console.log = silent;
    console.info = silent;
    console.debug = silent;
}

export {};
