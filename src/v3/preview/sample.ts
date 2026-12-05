/**
 * The hosted preview's sample server: API responses recorded from the seeded Navigator showcase
 * (fleetbase/showcase scripts/mobile/navigator-record-sample.mjs), answered in place of a
 * Fleetbase server. Pure functions, so they are tested without a browser.
 *
 * Dates are moved to today: the recording's day becomes the day the preview is opened, keeping
 * each time of day, so "today's" route, a shift that started at 07:45 and an issue reported this
 * morning read the same whenever the preview is opened.
 */

export type RecordedResponse = {
    method: string;
    /** Path and query, without the host: `/v1/orders?limit=-1`. */
    url: string;
    status: number;
    body: unknown;
};

export type SampleData = {
    /** When it was recorded (ISO). Its day is "today" in the recording. */
    recordedAt: string;
    /** localStorage as the signed-in app left it, keys and raw values. */
    storage: Record<string, string>;
    responses: RecordedResponse[];
};

export type SampleAnswer = { status: number; body: unknown };

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})([T ])(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whole days from the recording's day to now's day, in UTC. */
export function daysSince(recordedAt: string, now: Date): number {
    const recorded = new Date(recordedAt);
    if (Number.isNaN(recorded.getTime())) return 0;
    const start = Date.UTC(recorded.getUTCFullYear(), recorded.getUTCMonth(), recorded.getUTCDate());
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return Math.round((today - start) / DAY_MS);
}

function pad(value: number, width = 2): string {
    return String(value).padStart(width, '0');
}

/** One string moved by whole days, in the format it came in; anything else is left alone. */
export function shiftDateString(value: string, days: number): string {
    if (!days) return value;
    const dateTime = ISO_DATE_TIME.exec(value);
    if (dateTime) {
        const [, year, month, day, separator, hour, minute, second, fraction, zone] = dateTime;
        const moved = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)) + days * DAY_MS);
        const date = `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
        return `${date}${separator}${hour}:${minute}${second !== undefined ? `:${second}` : ''}${fraction ?? ''}${zone ?? ''}`;
    }
    const date = ISO_DATE.exec(value);
    if (date) {
        const moved = new Date(Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])) + days * DAY_MS);
        return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
    }
    return value;
}

/** A copy of a JSON value with every date string in it moved by whole days. */
export function shiftDates<T>(value: T, days: number): T {
    if (!days) return value;
    if (typeof value === 'string') return shiftDateString(value, days) as T;
    if (Array.isArray(value)) return value.map((item) => shiftDates(item, days)) as T;
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, shiftDates(item, days)])) as T;
    }
    return value;
}

/** A stored value moved by whole days: JSON is shifted inside, a plain string as a whole. */
export function shiftStoredValue(raw: string, days: number): string {
    if (!days) return raw;
    try {
        return JSON.stringify(shiftDates(JSON.parse(raw), days));
    } catch {
        return shiftDateString(raw, days);
    }
}

const API_PATH = /\/(?:int\/)?v1(?:\/|$)|\/public\/navigator(?:\/|$)/;

/**
 * The Fleetbase API path of a request (`/v1/orders`), or null for anything else (map tiles, fonts,
 * the page). Whatever comes before it is dropped: the preview build has no server address, so the
 * app asks for `null/v1/…`, relative to the page.
 */
export function apiPath(pathname: string): string | null {
    const at = pathname.search(API_PATH);
    return at < 0 ? null : pathname.slice(at);
}

/** Whether a request is for the Fleetbase API. */
export function isApiPath(pathname: string): boolean {
    return apiPath(pathname) !== null;
}

/** `path?query` with the query's parameters in a fixed order, so the same request always matches. */
export function requestKey(method: string, pathAndQuery: string): string {
    const [path, query = ''] = pathAndQuery.split('?');
    const params = new URLSearchParams(query);
    const sorted = Array.from(params.entries()).sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)));
    const search = new URLSearchParams(sorted).toString();
    return `${method.toUpperCase()} ${path}${search ? `?${search}` : ''}`;
}

/** How alike two queries are: parameters with the same value count most, the same name less. */
function likeness(asked: URLSearchParams, recorded: URLSearchParams): number {
    let score = 0;
    for (const [key, value] of asked.entries()) {
        if (recorded.getAll(key).includes(value)) score += 2;
        else if (recorded.has(key)) score += 1;
    }
    for (const key of recorded.keys()) if (!asked.has(key)) score -= 1;
    return score;
}

/** A recorded URL with the dates in its query moved by whole days, as the app would ask today. */
function shiftUrl(url: string, days: number): string {
    const [path, query] = url.split('?');
    if (!days || !query) return url;
    const params = new URLSearchParams(query);
    return `${path}?${new URLSearchParams(Array.from(params.entries()).map(([key, value]) => [key, shiftDateString(value, days)])).toString()}`;
}

/**
 * Answers API requests from the recording, with its dates moved to today (in the query too, so
 * today's summary is the recording day's). The same request answers what it answered then; one
 * asked with other parameters (a page, a time zone) gets the recorded request for its path that is
 * most like it. A change sent to the server (POST, PUT, PATCH, DELETE) succeeds and changes nothing. Anything
 * else is not in the sample: 404.
 *
 * Returns null for a request that isn't an API call, which goes to the network as usual.
 */
export function createSampleServer(data: SampleData, now: Date = new Date()) {
    const days = daysSince(data.recordedAt, now);
    const exact = new Map<string, RecordedResponse>();
    const byPath = new Map<string, RecordedResponse[]>();
    for (const recorded of data.responses) {
        const response = { ...recorded, url: shiftUrl(recorded.url, days) };
        exact.set(requestKey(response.method, response.url), response);
        const path = requestKey(response.method, response.url.split('?')[0]);
        byPath.set(path, [...(byPath.get(path) ?? []), response]);
    }
    const closest = (method: string, pathname: string, search: string): RecordedResponse | undefined => {
        const candidates = byPath.get(requestKey(method, pathname));
        if (!candidates?.length) return undefined;
        const asked = new URLSearchParams(search);
        return candidates.reduce((best, candidate) =>
            likeness(asked, new URLSearchParams(candidate.url.split('?')[1] ?? '')) > likeness(asked, new URLSearchParams(best.url.split('?')[1] ?? '')) ? candidate : best
        );
    };

    return function answer(method: string, url: string): SampleAnswer | null {
        let parsed: URL;
        try {
            parsed = new URL(url, 'http://preview.invalid');
        } catch {
            return null;
        }
        const pathname = apiPath(parsed.pathname);
        if (pathname === null) return null;
        const verb = method.toUpperCase();
        const found = exact.get(requestKey(verb, `${pathname}${parsed.search}`)) ?? closest(verb, pathname, parsed.search);
        if (found) return { status: found.status, body: shiftDates(found.body, days) };
        if (verb !== 'GET' && verb !== 'HEAD') {
            // A change: answered with the record as last read, if there is one, so the screen keeps showing it.
            const read = closest('GET', pathname, parsed.search);
            return { status: 200, body: read ? shiftDates(read.body, days) : {} };
        }
        return { status: 404, body: { error: 'Not in the preview sample.' } };
    };
}
