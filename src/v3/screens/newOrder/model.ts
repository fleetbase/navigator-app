/**
 * A new order the driver makes on the fly (design AU: s222 NewOrderB, s226 NewOrderEntry,
 * s227 NewOrderStates).
 *
 * The form is a draft kept on the phone from the first tap: Save draft keeps it, the
 * Create button sends it, and whatever the server says, the draft stays until the order
 * exists or the driver deletes it. Without signal the create is queued with the rest of
 * the driver's work (src/v3/api/queue) under its own Idempotency-Key, so a create sent
 * twice is made once; the draft remembers the queue item, and goes when it is sent.
 */
import { readJSON, writeJSON } from '../../api/storage';
import type { OrderConfig } from '../../data/orderConfigCache';

export type NewOrderStep = 'type' | 'waypoints' | 'items' | 'customer' | 'when';
export const STEPS: NewOrderStep[] = ['type', 'waypoints', 'items', 'customer', 'when'];

export type When = 'now' | 'later' | 'another';
export type Join = 'best' | 'next' | 'end';

export interface DraftPlace {
    /** A saved place's id (the organisation's own); absent for a point or a geocoded address. */
    id?: string | null;
    name?: string | null;
    address?: string | null;
    latitude: number;
    longitude: number;
    source?: 'saved' | 'geocoded' | 'here';
    /** Which waypoint this is, kept when it is moved or its place changed (an item names it). */
    key?: string;
    /** Collect or deliver here. The first is the pickup and the last the drop-off; those between are chosen. */
    role?: WaypointRole;
    /** Someone other than the order's customer at this waypoint. */
    customer?: DraftCustomer | null;
}

export type WaypointRole = 'pickup' | 'dropoff';

/** One of the organisation's customers (`id`), or a new one by name and number. */
export interface DraftCustomer {
    id?: string | null;
    name: string;
    phone: string;
    email: string;
    /** An existing one's kind: a contact or a vendor. */
    kind?: 'contact' | 'vendor';
}

export function hasCustomer(c?: DraftCustomer | null): boolean {
    return Boolean(c && (c.id || c.name.trim() || c.phone.trim() || c.email.trim()));
}

/** A waypoint's role: the first collects, the last delivers, those between as chosen (deliver by default). */
export function roleOf(waypoints: (DraftPlace | null)[], index: number): WaypointRole {
    if (index === 0) return 'pickup';
    if (index === waypoints.length - 1) return 'dropoff';
    return waypoints[index]?.role ?? 'dropoff';
}

let waypointCounter = 0;
export function newWaypointKey(): string {
    waypointCounter += 1;
    return `w${Date.now().toString(36)}${waypointCounter.toString(36)}`;
}

export interface DraftItem {
    key: string;
    name: string;
    /** A scanned barcode: kept as the item's SKU and barcode, in full. */
    code?: string;
    quantity: number;
    /** The waypoint (its key) it is delivered to; none means the order's drop-off. */
    to?: string | null;
}

export interface NewOrderDraft {
    id: string;
    createdAt: number;
    updatedAt: number;
    typeId?: string;
    fields: Record<string, string>;
    /** The pickup first, the order's drop-off last, anything between numbered. */
    waypoints: (DraftPlace | null)[];
    items: DraftItem[];
    customer: DraftCustomer;
    textTracking: boolean;
    cod: boolean;
    /** What the driver typed, in the currency's major unit ("36.50"). */
    codAmount: string;
    when: When;
    /** Later today: "HH:MM". */
    laterTime?: string;
    /** Another day: "YYYY-MM-DD", and the window's "HH:MM" start and end. */
    day?: string;
    windowStart?: string;
    windowEnd?: string;
    join: Join;
    /** Saved on the phone and waiting for signal: the queue item that carries it. */
    queueId?: string;
}

/* -- Drafts on the phone ---------------------------------------------------------------- */

const STORAGE_KEY = 'newOrder.drafts';
let drafts: NewOrderDraft[] = readJSON<NewOrderDraft[]>(STORAGE_KEY, []);
const listeners = new Set<() => void>();

function persist() {
    writeJSON(STORAGE_KEY, drafts);
    for (const fn of listeners) fn();
}

export const draftStore = {
    all(): NewOrderDraft[] {
        return drafts;
    },
    get(id?: string | null): NewOrderDraft | undefined {
        return id ? drafts.find((d) => d.id === id) : undefined;
    },
    save(draft: NewOrderDraft): void {
        const next = { ...draft, updatedAt: Date.now() };
        drafts = drafts.some((d) => d.id === draft.id) ? drafts.map((d) => (d.id === draft.id ? next : d)) : [...drafts, next];
        persist();
    },
    remove(id: string): void {
        if (!drafts.some((d) => d.id === id)) return;
        drafts = drafts.filter((d) => d.id !== id);
        persist();
    },
    subscribe(fn: () => void): () => void {
        listeners.add(fn);
        return () => {
            listeners.delete(fn);
        };
    },
};

let counter = 0;
export function newDraftId(): string {
    counter += 1;
    return `draft_${Date.now().toString(36)}_${counter.toString(36)}`;
}

export function emptyDraft(options: { typeId?: string; pickup?: DraftPlace | null; textTracking?: boolean; when?: When; join?: Join } = {}): NewOrderDraft {
    const now = Date.now();
    return {
        id: newDraftId(),
        createdAt: now,
        updatedAt: now,
        typeId: options.typeId,
        fields: {},
        waypoints: [options.pickup ?? null, null],
        items: [],
        customer: { name: '', phone: '', email: '' },
        textTracking: options.textTracking ?? true,
        cod: false,
        codAmount: '',
        when: options.when ?? 'now',
        join: options.join ?? 'best',
    };
}

/** Whether the driver has put anything in it beyond what the form starts with. */
export function hasContent(draft: NewOrderDraft): boolean {
    return Boolean(draft.waypoints.slice(1).some(Boolean) || draft.items.length || hasCustomer(draft.customer) || Object.values(draft.fields).some((v) => v.trim()));
}

/* -- Order types -------------------------------------------------------------------------- */

export interface CustomFieldSpec {
    name: string;
    label: string;
    type?: string;
    required: boolean;
    options?: unknown;
}

export type OrderType = OrderConfig & { id: string; custom_fields?: CustomFieldSpec[]; namespace?: string };

export type ProofKind = 'photo' | 'signature' | 'scan';

/** What the type asks for at the door, from its flow's proof steps (shown, never chosen). */
export function proofsOf(type?: OrderType | null): ProofKind[] {
    const out: ProofKind[] = [];
    for (const step of type?.flow ?? []) {
        const s = step as { require_pod?: boolean; pod_method?: string | null };
        if (!s.require_pod) continue;
        const method = String(s.pod_method ?? '').toLowerCase();
        const kind: ProofKind | null = method.includes('sign') ? 'signature' : method.includes('photo') ? 'photo' : method.includes('scan') || method.includes('qr') ? 'scan' : null;
        if (kind && !out.includes(kind)) out.push(kind);
    }
    return out;
}

export function requiredFieldsOf(type?: OrderType | null): CustomFieldSpec[] {
    return (type?.custom_fields ?? []).filter((f) => f.required);
}

export function missingFieldsOf(draft: NewOrderDraft, type?: OrderType | null): CustomFieldSpec[] {
    return requiredFieldsOf(type).filter((f) => !(draft.fields[f.name] ?? '').trim());
}

/* -- Money ---------------------------------------------------------------------------------- */

// As format.ts reads amounts: these currencies have no minor unit.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

/** What the driver typed, in the currency's minor unit; null when it is not an amount. */
export function minorOf(text: string, currency?: string): number | null {
    const clean = text.replace(/[^0-9.,]/g, '').replace(/,/g, '.');
    if (!clean) return null;
    const value = Number(clean);
    if (!Number.isFinite(value) || value < 0) return null;
    return Math.round(ZERO_DECIMAL.has((currency ?? '').toUpperCase()) ? value : value * 100);
}

/* -- When ----------------------------------------------------------------------------------- */

function pad(n: number): string {
    return n < 10 ? `0${n}` : String(n);
}

export function dayKey(date: Date): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function at(day: string, time: string): Date {
    const [y, m, d] = day.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    return new Date(y, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0, 0, 0);
}

/** The next few half hours today, from about half an hour from now. */
export function laterTimes(now = new Date(), count = 6): string[] {
    const start = new Date(now.getTime() + 30 * 60_000);
    start.setMinutes(start.getMinutes() < 30 ? 30 : 60, 0, 0);
    const out: string[] = [];
    for (let i = 0; i < count; i += 1) {
        const t = new Date(start.getTime() + i * 30 * 60_000);
        if (t.getDate() !== now.getDate()) break;
        out.push(`${pad(t.getHours())}:${pad(t.getMinutes())}`);
    }
    return out;
}

export function nextDays(now = new Date(), count = 7): string[] {
    const out: string[] = [];
    for (let i = 1; i <= count; i += 1) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
        out.push(dayKey(d));
    }
    return out;
}

export const WINDOWS: [string, string][] = [
    ['09:00', '12:00'],
    ['12:00', '15:00'],
    ['15:00', '18:00'],
];

/* -- What is sent --------------------------------------------------------------------------- */

function placeBody(place: DraftPlace): Record<string, unknown> | string {
    if (place.id) return place.id;
    const body: Record<string, unknown> = { latitude: place.latitude, longitude: place.longitude };
    if (place.name) body.name = place.name;
    if (place.address) body.street1 = place.address;
    if (!place.name && !place.address) body.name = 'Pickup';
    return body;
}

/** One of the organisation's customers by id, or a new one by what was typed. */
function customerBody(c?: DraftCustomer | null): string | Record<string, string> | null {
    if (!c) return null;
    if (c.id) return c.id;
    const name = c.name.trim();
    const phone = c.phone.trim();
    const email = c.email.trim();
    if (!name && !phone && !email) return null;
    return { ...(name ? { name } : {}), ...(phone ? { phone } : {}), ...(email ? { email } : {}) };
}

/**
 * POST /v1/orders as a driver (FleetOps DriverOrders): the driver and their vehicle are
 * the server's to set; the body says what, where, for whom and when.
 */
export function bodyOf(draft: NewOrderDraft, options: { currency?: string; confirmDuplicate?: boolean; textTrackingAllowed?: boolean } = {}): Record<string, unknown> {
    const points = draft.waypoints.filter((p): p is DraftPlace => Boolean(p));
    const body: Record<string, unknown> = {};

    // The pickup is the first row; with no pickup chosen, the server starts it where the organisation says.
    // Several waypoints, or one with its own customer, go as `waypoints`, each with its role and customer.
    const pickup = draft.waypoints[0];
    const filled = draft.waypoints.map((p, i) => ({ p, role: roleOf(draft.waypoints, i) })).filter((x): x is { p: DraftPlace; role: WaypointRole } => Boolean(x.p));
    const asWaypoints = points.length > 2 || (!pickup && points.length === 2) || (points.length === 2 && points.some((p) => hasCustomer(p.customer)));
    if (asWaypoints) {
        body.waypoints = filled.map(({ p, role }) => {
            const place = placeBody(p);
            const row: Record<string, unknown> = typeof place === 'string' ? { place: { id: place } } : { ...place };
            row.type = role;
            const who = customerBody(p.customer);
            if (who) row.customer = who;
            return row;
        });
    } else {
        if (pickup) body.pickup = placeBody(pickup);
        const dropoff = points[points.length - 1];
        if (dropoff && dropoff !== pickup) body.dropoff = placeBody(dropoff);
    }

    if (draft.typeId) body.order_config = draft.typeId;
    const fields = Object.fromEntries(Object.entries(draft.fields).filter(([, v]) => v.trim()));
    if (Object.keys(fields).length) body.custom_fields = fields;

    if (draft.items.length) {
        body.entities = draft.items.map((item) => {
            // An item for a waypoint other than the order's drop-off names it by its place in the list sent.
            const at = asWaypoints && item.to ? filled.findIndex(({ p }) => p.key === item.to) : -1;
            return {
                name: item.name || item.code,
                ...(item.code ? { sku: item.code, barcode: item.code } : {}),
                ...(at >= 0 ? { destination: at } : {}),
                meta: { quantity: item.quantity },
            };
        });
    }

    const customer = customerBody(draft.customer);
    if (customer) body.customer = customer;
    body.notify_customer = Boolean(options.textTrackingAllowed && draft.textTracking);

    const cash = draft.cod ? minorOf(draft.codAmount, options.currency) : null;
    if (cash && cash > 0) {
        body.cod_amount = cash;
        if (options.currency) body.cod_currency = options.currency;
    }

    const today = dayKey(new Date());
    if (draft.when === 'later' && draft.laterTime) {
        body.scheduled_at = at(today, draft.laterTime).toISOString();
    } else if (draft.when === 'another' && draft.day) {
        const start = draft.windowStart ?? WINDOWS[0][0];
        body.scheduled_at = at(draft.day, start).toISOString();
        if (draft.windowStart && draft.windowEnd) {
            body.time_window_start = at(draft.day, draft.windowStart).toISOString();
            body.time_window_end = at(draft.day, draft.windowEnd).toISOString();
        }
    }
    body.join = draft.when === 'another' ? 'end' : draft.join;

    body.meta = { client_id: draft.id };
    if (options.confirmDuplicate) body.confirm_duplicate = true;
    return body;
}

/** A plain-text version for a message to dispatch ("Send to dispatch"). */
export function draftText(draft: NewOrderDraft, typeName?: string): string {
    const lines: string[] = [];
    if (typeName) lines.push(`New order: ${typeName}`);
    const nameOf = (p: DraftPlace) => [p.name, p.address].filter(Boolean).join(', ') || `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`;
    draft.waypoints.forEach((p, i) => {
        if (!p) return;
        const role = roleOf(draft.waypoints, i) === 'pickup' ? 'Pickup' : 'Drop-off';
        const who = p.customer && hasCustomer(p.customer) ? ` (${[p.customer.name, p.customer.phone].filter(Boolean).join(', ')})` : '';
        lines.push(`${role} ${i + 1}: ${nameOf(p)}${who}`);
    });
    for (const item of draft.items) {
        const to = item.to ? draft.waypoints.find((p) => p?.key === item.to) : null;
        lines.push(`Item: ${item.name || item.code} x ${item.quantity}${to ? ` to ${nameOf(to)}` : ''}`);
    }
    const c = draft.customer;
    if (c.name || c.phone) lines.push(`Customer: ${[c.name, c.phone, c.email].filter(Boolean).join(', ')}`);
    if (draft.cod && draft.codAmount) lines.push(`Cash on delivery: ${draft.codAmount}`);
    return lines.join('\n');
}
