/**
 * The background location SDK's calls, one at a time.
 *
 * On iOS the SDK's `start` (and `ready`) do their work on the main thread, and
 * `getCurrentPosition` on React Native's module thread. Asked for together as
 * the app opens (tracking starts while the first position is fetched), both
 * set the SDK up for the first time at once; its setup waits on the main
 * thread, which is waiting on the setup, and iOS ends the frozen app. Drivers
 * saw this as the app closing by itself, mostly while it was in the background.
 *
 * Each call here waits for the one before it to finish, so the SDK is never
 * entered from two threads at once.
 */
let tail: Promise<unknown> = Promise.resolve();

export function geolocationCall<T>(call: () => Promise<T>): Promise<T> {
    const run = tail.then(call, call);
    tail = run.catch(() => undefined);
    return run;
}
