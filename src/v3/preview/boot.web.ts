/**
 * Starts a hosted preview (see hosted.web.ts), before any other module of the app loads:
 * index.web.tsx imports this first.
 *
 * - Storage is kept in memory, seeded with the recording's: the app opens signed in as the sample
 *   driver, past onboarding, and nothing is kept between visits. The preview's origin is shared
 *   with other apps' previews, so its real localStorage is never touched.
 * - fetch answers Fleetbase API calls from the recording. Map tiles, fonts and the page itself
 *   go to the network as usual.
 */
import { createSampleServer, daysSince, shiftStoredValue, type SampleData } from './sample';

declare const __NAVIGATOR_PREVIEW__: boolean;

function memoryStorage(seed: Record<string, string>): Storage {
    const values = new Map<string, string>(Object.entries(seed));
    return {
        get length() {
            return values.size;
        },
        clear: () => values.clear(),
        getItem: (key: string) => (values.has(key) ? (values.get(key) as string) : null),
        key: (index: number) => Array.from(values.keys())[index] ?? null,
        removeItem: (key: string) => {
            values.delete(key);
        },
        setItem: (key: string, value: string) => {
            values.set(key, String(value));
        },
    };
}

/** The storage, with its keys as Object.keys would list them (some libraries enumerate it). */
function enumerableStorage(storage: Storage): Storage {
    return new Proxy(storage, {
        ownKeys: () => Array.from({ length: storage.length }, (_, i) => storage.key(i) as string),
        getOwnPropertyDescriptor: (target, key) => {
            if (typeof key === 'string' && storage.getItem(key) !== null) return { value: storage.getItem(key), enumerable: true, configurable: true };
            return Reflect.getOwnPropertyDescriptor(target, key);
        },
    });
}

// A plain constant, so webpack leaves the sample out of every other build.
if (__NAVIGATOR_PREVIEW__) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const data = require('./sample-data.json') as SampleData;
    const now = new Date();
    const days = daysSince(data.recordedAt, now);
    const seed = Object.fromEntries(Object.entries(data.storage).map(([key, value]) => [key, shiftStoredValue(value, days)]));
    Object.defineProperty(window, 'localStorage', { value: enumerableStorage(memoryStorage(seed)), configurable: true });

    const answer = createSampleServer(data, now);
    const networkFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const method = init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET');
        const reply = answer(method, url);
        if (!reply) return networkFetch(input, init);
        return new Response(method.toUpperCase() === 'HEAD' ? null : JSON.stringify(reply.body), {
            status: reply.status,
            headers: { 'Content-Type': 'application/json' },
        });
    };
}

export {};
