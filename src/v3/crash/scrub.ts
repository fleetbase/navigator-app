/**
 * What a crash report may carry. Pure functions, so the rules can be read (and
 * tested) without the SDK.
 *
 * A report says what broke and where — never who was driving. No user, no IP,
 * no request or response bodies, no headers (the driver's bearer token rides in
 * `Authorization`), no query strings (identifiers and search text ride in them),
 * no console output (screens log orders, places and people).
 */

/** Keys whose values are never sent, wherever they appear in an event. */
const SECRET_KEY = /authori[sz]ation|cookie|token|password|passcode|secret|api[-_]?key|session|email|phone|mobile|^name$|first_?name|last_?name|address|signature|^otp|verification_?code/i;

const REDACTED = '[redacted]';

/** Removes the query string and fragment from a URL; identifiers and search text ride in them. */
export function stripQuery(url: unknown): unknown {
    if (typeof url !== 'string') return url;
    const cut = url.search(/[?#]/);
    return cut === -1 ? url : url.slice(0, cut);
}

/** Copies a plain value, replacing anything under a sensitive key. Depth-limited. */
export function scrubValue(value: unknown, depth = 0): unknown {
    if (depth > 6 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        out[key] = SECRET_KEY.test(key) ? REDACTED : scrubValue(item, depth + 1);
    }
    return out;
}

type Crumb = { category?: string; type?: string; message?: string; data?: Record<string, unknown> } & Record<string, unknown>;

/**
 * Breadcrumbs: console output is dropped; HTTP crumbs keep only method, status
 * and the path; everything else keeps its category and message with its data
 * scrubbed. Returns null to drop.
 */
export function scrubBreadcrumb<T extends Crumb>(crumb: T): T | null {
    const category = crumb.category ?? '';
    if (category === 'console') return null;
    if (category === 'xhr' || category === 'fetch' || crumb.type === 'http') {
        const data = crumb.data ?? {};
        return {
            ...crumb,
            message: undefined,
            data: {
                method: data.method,
                status_code: data.status_code,
                url: stripQuery(data.url),
            },
        };
    }
    return { ...crumb, data: crumb.data ? (scrubValue(crumb.data) as Record<string, unknown>) : undefined };
}

type ScrubbableEvent = {
    user?: unknown;
    request?: { url?: string; data?: unknown; headers?: unknown; cookies?: unknown; query_string?: unknown; env?: unknown } & Record<string, unknown>;
    breadcrumbs?: Crumb[];
    extra?: Record<string, unknown>;
    contexts?: Record<string, Record<string, unknown> | undefined>;
    server_name?: string;
};

/** Applies every rule above to one event, in place, and returns it. */
export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
    // Nobody: no id, no IP, no name. The organisation travels as a tag instead.
    delete event.user;
    // The phone's own name ("Sam's iPhone") is a person's name.
    delete event.server_name;
    if (event.contexts?.device) delete event.contexts.device.name;

    if (event.request) {
        event.request = { url: stripQuery(event.request.url) as string | undefined, method: event.request.method } as T['request'];
    }
    if (event.breadcrumbs) {
        event.breadcrumbs = event.breadcrumbs.map((crumb) => scrubBreadcrumb(crumb)).filter((crumb): crumb is Crumb => crumb !== null);
    }
    if (event.extra) event.extra = scrubValue(event.extra) as Record<string, unknown>;
    if (event.contexts) {
        for (const [key, context] of Object.entries(event.contexts)) {
            // The SDK's own device/os/app/react contexts are kept; anything else is scrubbed by key.
            if (context && !['device', 'os', 'app', 'react', 'runtime', 'culture', 'trace'].includes(key)) {
                event.contexts[key] = scrubValue(context) as Record<string, unknown>;
            }
        }
    }
    return event;
}

/**
 * An organisation identifier is tagged only when it is an opaque id (a uuid or a
 * public id such as `company_x1y2z3`), never a free-text name.
 */
export function safeOrganizationId(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const id = value.trim();
    return /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : null;
}
