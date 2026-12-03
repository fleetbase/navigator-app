/**
 * What the Waypoint screen works out about one waypoint (design round 3, WaypointA s205 and
 * WaypointStates s209). Pure: the screen reads the records, these say what they mean.
 *
 *   - which of an order's items are handled here: the entities bound for this place, or, on an
 *     order whose entities name no destination, all of them at the pickup and the drop-off;
 *   - the other orders' waypoints at the same place, next to this one in driving order (one
 *     arrival for all of them, each order finished on its own);
 *   - the road and the figures "from you": the driver's legs up to this waypoint.
 */
import { payloadOf, type ManifestStopRecord, type OrderRecord } from '../../data';
import { isStopDone } from '../../data/routeGeo';
import type { ManifestRoute } from '../../data/useManifestRoute';
import type { LatLng } from '../../data/routeGeo';

type Rec = Record<string, unknown>;

function str(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** What the waypoint is to its order: the server's word (`role`, also sent as `type`). */
export type WaypointRole = 'pickup' | 'waypoint' | 'dropoff' | 'return';

export function roleOf(stop?: Pick<ManifestStopRecord, 'role' | 'type'> | null): WaypointRole | undefined {
    const role = stop?.role ?? stop?.type;
    return role === 'pickup' || role === 'waypoint' || role === 'dropoff' || role === 'return' ? role : undefined;
}

/** The place an entity is bound for: a place id on the driver API, or an expanded place on some responses. */
export function destinationOf(entity: Rec): string | undefined {
    const raw = entity.destination;
    if (typeof raw === 'string') return str(raw);
    const place = raw as Rec | null | undefined;
    return str(place?.id) ?? str(place?.public_id);
}

/**
 * The order's items handled at this waypoint. An entity names the place it is bound for
 * (`destination`, Entity.php); when one of the order's entities does, the waypoint's items are
 * the ones bound for its place (a pickup still collects everything). When none does (a plain
 * pickup → drop-off order), every item is collected at the pickup and delivered at the drop-off,
 * or at the last waypoint of an order that has no drop-off.
 */
export function itemsAtStop(order: Partial<OrderRecord> | null | undefined, stop: Pick<ManifestStopRecord, 'role' | 'type' | 'place'>): Rec[] {
    const entities = ((payloadOf(order).entities ?? []) as unknown[]).filter((e): e is Rec => !!e && typeof e === 'object');
    if (!entities.length) return [];
    const role = roleOf(stop);
    if (role === 'pickup' || role === 'return') return entities;
    const placeId = str(stop.place?.id);
    const anyBound = entities.some((e) => destinationOf(e));
    if (anyBound) return placeId ? entities.filter((e) => destinationOf(e) === placeId) : [];
    if (role === 'dropoff') return entities;
    const payload = payloadOf(order) as { dropoff?: unknown; waypoints?: { id?: string }[] | null };
    if (role === 'waypoint' && !payload.dropoff) {
        const waypoints = payload.waypoints ?? [];
        const last = waypoints[waypoints.length - 1];
        return last?.id && last.id === placeId ? entities : [];
    }
    return [];
}

/** Collected here, delivered here, or brought back here. */
export function itemDirectionOf(role?: WaypointRole): 'collect' | 'deliver' | 'return' {
    return role === 'pickup' ? 'collect' : role === 'return' ? 'return' : 'deliver';
}

/**
 * The orders' waypoints at the same place as this one, next to it in driving order: the
 * waypoint the driver arrives at once. A stop of no order stands alone.
 */
export function waypointGroupOf(stops: ManifestStopRecord[], stop?: ManifestStopRecord): ManifestStopRecord[] {
    if (!stop) return [];
    const placeId = str(stop.place?.id);
    if (!placeId || !stop.order?.id) return [stop];
    const index = stops.findIndex((s) => s.id === stop.id);
    if (index < 0) return [stop];
    const same = (s?: ManifestStopRecord) => !!s && !!s.order?.id && str(s.place?.id) === placeId;
    let first = index;
    while (same(stops[first - 1])) first -= 1;
    let last = index;
    while (same(stops[last + 1])) last += 1;
    return stops.slice(first, last + 1);
}

/** The waypoint in a group still to finish first: the one being worked on. */
export function firstOpen(group: ManifestStopRecord[]): ManifestStopRecord | undefined {
    return group.find((s) => !isStopDone(s));
}

export interface FromYou {
    distanceM?: number;
    durationS?: number;
    /** The road the driver takes to this waypoint, and on to the next. */
    leg: LatLng[];
    beyond: LatLng[];
}

/**
 * From where the driver is to this waypoint, along the remaining route (`remaining=1`: its
 * first leg starts at the driver). Summed over the legs up to this waypoint, so a waypoint
 * further down the route says how far it really is.
 */
export function fromYouOf(route: ManifestRoute | null, stopId: string): FromYou {
    const legs = route?.legs ?? [];
    const at = legs.findIndex((leg) => leg.toStop === stopId);
    if (at < 0) return { leg: [], beyond: [] };
    let distanceM = 0;
    let durationS = 0;
    let measured = true;
    for (let i = 0; i <= at; i++) {
        const leg = legs[i];
        if (leg.distanceM == null || leg.durationS == null) measured = false;
        distanceM += leg.distanceM ?? 0;
        durationS += leg.durationS ?? 0;
    }
    return {
        distanceM: measured && legs[0]?.fromStop == null ? distanceM : undefined,
        durationS: measured && legs[0]?.fromStop == null ? durationS : undefined,
        leg: legs[at].coordinates,
        beyond: legs[at + 1]?.coordinates ?? [],
    };
}

/** Minutes between two times, rounded; undefined when either is missing. */
export function minutesBetween(from?: string | null, to?: string | null): number | undefined {
    if (!from || !to) return undefined;
    const a = Date.parse(from);
    const b = Date.parse(to);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
    return Math.round((b - a) / 60000);
}

/** When a waypoint was finished: the phone's own record of it, else the server's last change. */
export function finishedAtOf(stop: ManifestStopRecord): string | undefined {
    const meta = (stop.meta ?? {}) as Rec;
    return str(meta.completed_at_device) ?? str(meta.skipped_at) ?? str(stop.updated_at);
}

/** The reason a waypoint was skipped, as the driver gave it. */
export function skipReasonOf(stop: ManifestStopRecord): string | undefined {
    return str(((stop.meta ?? {}) as Rec).skip_reason);
}

/** "1st", "2nd", "3rd", "4th": English ordinals by the plural rules of the language. */
export function ordinalKey(n: number, locale?: string): 'one' | 'two' | 'few' | 'other' {
    try {
        const rule = new Intl.PluralRules(locale ?? 'en', { type: 'ordinal' }).select(n);
        return rule === 'one' || rule === 'two' || rule === 'few' ? rule : 'other';
    } catch {
        return 'other';
    }
}

/**
 * A route change of the driver's waiting for dispatch (`pending_proposals` on the manifest's
 * read, FleetOps 0.7.4+ with driverRouteChangesNeedApproval): `change` is sequence, pin,
 * stop_added or order_waypoint; a pin names the waypoint asked to be next.
 */
export interface PendingProposal {
    id?: string | null;
    change?: string | null;
    at?: string | null;
    pinned?: string | null;
}

export function pendingProposalsOf(manifest?: Rec | null): PendingProposal[] {
    const rows = manifest?.pending_proposals;
    if (!Array.isArray(rows)) return [];
    return rows
        .filter((row): row is Rec => !!row && typeof row === 'object')
        .map((row) => ({ id: str(row.id) ?? null, change: str(row.change) ?? null, at: str(row.created_at) ?? null, pinned: str(row.pinned) ?? null }));
}

/** The driver's "Do this one next" on this waypoint, waiting for dispatch. */
export function pendingPinOf(manifest: Rec | null | undefined, stopId: string): PendingProposal | undefined {
    return pendingProposalsOf(manifest).find((proposal) => proposal.change === 'pin' && proposal.pinned === stopId);
}
