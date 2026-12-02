/**
 * What the organisation has chosen for its drivers' app (FleetOps → Settings →
 * Navigator App). Read with the driver's token and kept for the session; a
 * screen that opens later asks again when what it holds is more than half a
 * minute old, so a switch turned in the console reaches the app without a
 * restart.
 *
 * What a driver may *see* defaults to the permissive value, so an older server
 * without the endpoint, or a request that fails, changes nothing a driver
 * sees. What a driver may *do* that is normally dispatch's to do (dispatching
 * an order) defaults to off, as it does on the server.
 */
import { useEffect, useState } from 'react';
import { useFleetbase } from '../api';

export interface NavigatorSettings {
    /** Whether drivers see what an order is charged at (its service rate). */
    showServiceRate: boolean;
    /** The organisation's routing distance unit; undefined until the server says. */
    distanceUnit?: 'metric' | 'imperial';
    /** Whether a driver may dispatch an order themselves. Off unless the organisation turned it on. */
    allowDriverDispatch: boolean;
    /** Whether a driver may close an issue they reported once it is resolved. Off: dispatch closes them. */
    allowDriverCloseIssues: boolean;
    /** Whether a driver may reopen an issue they reported that was resolved or closed. */
    allowDriverReopenIssues: boolean;
    /** What a driver who cannot deliver is asked for, and may do with the parcel. */
    failedDelivery: FailedDeliverySettings;
    /** Shifts: whether the driver sees their shifts and can send when they can work. Off until the server says. */
    shifts: boolean;
    /** Whether the driver can take a break from the app. Off until the server says. */
    breaks: boolean;
    /** The drivers' hours rules counted against (`eu`, `us_fmcsa`), or null for none. */
    hoursRules: string | null;
    /** Whether the driver sees their pay (Me › Earnings). Off until the server says: salaried drivers see no pay. */
    showDriverPay?: boolean;
    /** Whether the app offers "Optimise route". On unless the organisation turned it off. */
    allowDriverOptimise?: boolean;
    /** Whether the driver may drag today's waypoints into a new order and pin one ("Do this one next"). */
    allowDriverReorder?: boolean;
    /** Whether a new order the driver chooses for their route waits for dispatch to approve it. */
    routeChangesNeedApproval?: boolean;
    /** Whether the driver may add a stop of their own to today's route (fuel, break, depot, other) and take it off. */
    allowDriverAddStops?: boolean;
    /** Whether an order offers "Ask to add a waypoint" (a request dispatch approves). Off unless the organisation turned it on. */
    allowDriverAddOrderWaypoints?: boolean;
    /** Whether a waypoint the driver adds to an order waits for dispatch ("Ask dispatch"). On unless the server says it applies at once. */
    orderWaypointsNeedApproval?: boolean;
    /** Whether the driver may create a new order (+ on Jobs, Home tile, "A new order" in Route's add menu). Off unless the server says so. */
    allowDriverCreateOrders?: boolean;
    /** What a driver's new order may be (FleetOps → Settings → Navigator App → Drivers who run their own work). */
    driverCreateOrders?: DriverCreateOrderSettings;
}

export interface DriverCreateOrderSettings {
    /** The order types the driver may use, the first being the default. Empty: the organisation's default type. */
    orderTypes: { id: string; key?: string; namespace?: string; name?: string }[];
    /** Where the pickup starts: where the driver is, or the organisation's depot. */
    pickupFrom: 'driver' | 'depot';
    /** Whether the order may take cash on delivery. */
    allowCod: boolean;
    /** The most cash on delivery per order, in minor units of `currency`; null for no limit. */
    codLimit: number | null;
    currency: string;
    /** Whether the customer is texted the tracking link. */
    sendTrackingLink: boolean;
    /** Whether dispatch reviews the new order before it is sent to the customer. */
    needsReview: boolean;
}

export interface FailedDeliverySettings {
    /** Dispatch decides what happens to the parcel; the driver gives the reason and proof, then waits. */
    dispatchDecides: boolean;
    /** Minutes dispatch has before the waypoint falls back to "try again later". */
    decideMinutes: number;
    /** The driver calls the customer from the app before leaving (not when the place is unsafe). */
    callFirst: boolean;
    allowNeighbour: boolean;
    allowSafePlace: boolean;
}

const DEFAULT_FAILED_DELIVERY: FailedDeliverySettings = { dispatchDecides: false, decideMinutes: 5, callFirst: false, allowNeighbour: true, allowSafePlace: true };

export const DEFAULT_NAVIGATOR_SETTINGS: NavigatorSettings = { showServiceRate: true, allowDriverDispatch: false, allowDriverCloseIssues: false, allowDriverReopenIssues: true, failedDelivery: DEFAULT_FAILED_DELIVERY, shifts: false, breaks: false, hoursRules: null };

/** How long an answer is used before a newly opened screen asks again. */
const FRESH_MS = 30_000;

let cached: { key: string; settings: NavigatorSettings; at: number } | null = null;

export function useNavigatorSettings(organizationId?: string): NavigatorSettings {
    const { adapter } = useFleetbase();
    const key = organizationId ?? 'current';
    const [settings, setSettings] = useState<NavigatorSettings>(cached?.key === key ? cached.settings : DEFAULT_NAVIGATOR_SETTINGS);

    useEffect(() => {
        if (cached?.key === key) {
            setSettings(cached.settings);
            // Recent enough: nothing to ask. Older: shown as it is while the server is asked again.
            if (Date.now() - cached.at < FRESH_MS) return;
        }
        let live = true;
        adapter
            .get('navigator/settings')
            .then((raw) => {
                const body = ((raw as { data?: unknown })?.data ?? raw) as { show_service_rate?: unknown; distance_unit?: unknown; allow_driver_dispatch?: unknown; allow_driver_close_issues?: unknown; allow_driver_reopen_issues?: unknown; failed_delivery?: Record<string, unknown> };
                const next: NavigatorSettings = {
                    showServiceRate: body?.show_service_rate !== false,
                    distanceUnit: body?.distance_unit === 'mi' ? 'imperial' : body?.distance_unit === 'km' ? 'metric' : undefined,
                    // Only an explicit yes: a server that does not know the setting does not let a driver dispatch.
                    allowDriverDispatch: body?.allow_driver_dispatch === true,
                    // As the server defaults: closing only when turned on, reopening unless turned off.
                    allowDriverCloseIssues: body?.allow_driver_close_issues === true,
                    allowDriverReopenIssues: body?.allow_driver_reopen_issues !== false,
                    failedDelivery: failedDeliveryOf(body?.failed_delivery),
                    // Shifts, breaks and hours only when the server says so: an older server has none of their routes.
                    shifts: (body as Record<string, unknown>)?.driver_shifts === true,
                    breaks: (body as Record<string, unknown>)?.driver_breaks === true,
                    hoursRules: typeof (body as Record<string, unknown>)?.hours_rules === 'string' ? ((body as Record<string, unknown>).hours_rules as string) : null,
                    // Pay only when the organisation says drivers see it.
                    showDriverPay: (body as Record<string, unknown>)?.show_driver_pay === true,
                    // Optimising unless the organisation said no: older servers had the optimise endpoint for everyone.
                    allowDriverOptimise: (body as Record<string, unknown>)?.allow_driver_optimise !== false,
                    // Only when the server says so: an older one cannot pin, and checks no order the driver chose.
                    allowDriverReorder: (body as Record<string, unknown>)?.allow_driver_reorder === true,
                    routeChangesNeedApproval: (body as Record<string, unknown>)?.driver_route_changes_need_approval === true,
                    // Only when the server says so: an older one has no route for adding stops.
                    allowDriverAddStops: (body as Record<string, unknown>)?.allow_driver_add_stops === true,
                    allowDriverAddOrderWaypoints: (body as Record<string, unknown>)?.allow_driver_add_order_waypoints === true,
                    // Asking dispatch unless the server says an order waypoint applies at once (older servers only take requests).
                    orderWaypointsNeedApproval: (body as Record<string, unknown>)?.driver_order_waypoints_need_approval !== false,
                    allowDriverCreateOrders: (body as Record<string, unknown>)?.allow_driver_create_orders === true,
                    driverCreateOrders: driverCreateOrdersOf((body as Record<string, unknown>)?.driver_create_orders),
                };
                cached = { key, settings: next, at: Date.now() };
                if (live) setSettings(next);
            })
            .catch(() => {
                // Older server, or offline: keep the defaults.
            });
        return () => {
            live = false;
        };
    }, [adapter, key]);

    return settings;
}

/** What a driver's new order may be, as the server sends it; undefined from an older server. */
function driverCreateOrdersOf(raw: unknown): DriverCreateOrderSettings | undefined {
    if (!raw || typeof raw !== 'object') return undefined;
    const r = raw as Record<string, unknown>;
    const types = Array.isArray(r.order_types) ? r.order_types : [];
    const limit = Number(r.cod_limit);
    return {
        orderTypes: types
            .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object' && typeof (x as Record<string, unknown>).id === 'string')
            .map((x) => ({ id: x.id as string, key: typeof x.key === 'string' ? x.key : undefined, namespace: typeof x.namespace === 'string' ? x.namespace : undefined, name: typeof x.name === 'string' ? x.name : undefined })),
        pickupFrom: r.pickup_from === 'depot' ? 'depot' : 'driver',
        allowCod: r.allow_cod === true,
        codLimit: r.cod_limit != null && Number.isFinite(limit) && limit > 0 ? limit : null,
        currency: typeof r.currency === 'string' ? r.currency : 'USD',
        sendTrackingLink: r.send_tracking_link !== false,
        needsReview: r.needs_review === true,
    };
}

/** The failed delivery rules as the server sends them; an older server's absence is the defaults. */
function failedDeliveryOf(raw?: Record<string, unknown>): FailedDeliverySettings {
    if (!raw || typeof raw !== 'object') return DEFAULT_FAILED_DELIVERY;
    const minutes = Number(raw.decide_minutes);
    return {
        dispatchDecides: raw.dispatch_decides === true,
        decideMinutes: Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_FAILED_DELIVERY.decideMinutes,
        callFirst: raw.call_first === true,
        allowNeighbour: raw.allow_neighbour !== false,
        allowSafePlace: raw.allow_safe_place !== false,
    };
}

export default useNavigatorSettings;
