/**
 * Handing a waypoint over to Can't deliver (design section AH) from a work
 * order: "Raise it and stop here" on the failed-check sheet (s203), and
 * "Leave and come back" / "Can't deliver" while a step waits for its fix
 * (s204).
 *
 * The failed-delivery flow is its own screen, registered as
 * `FAILED_DELIVERY_ROUTE` in the Jobs stack. It is opened with these params:
 *
 *   - `orderId`   the order's public id
 *   - `reason`    `'unsafe'` when the waypoint stops for a work order: the
 *                 reason is picked already
 *   - `outcome`   `'try_later'` for Leave and come back: the waypoint moves to
 *                 the end of the route
 *   - `workOrder` the work order's public id (absent while it waits for
 *                 signal), to go with the attempt as its note's reference
 *   - `source`    `'work_order'`
 *
 * Until that route exists in the running navigator, the driver goes back to
 * the order instead, which still offers the step's other ways out.
 */
export const FAILED_DELIVERY_ROUTE = 'FailedDelivery';

export interface FailedDeliveryHandoff {
    orderId: string;
    reason?: 'unsafe';
    outcome?: 'try_later';
    workOrder?: string;
    source: 'work_order';
}

type Nav = {
    navigate: (name: string, params?: object) => void;
    getState?: () => { routeNames?: string[] } | undefined;
    popTo?: (name: string, params?: object) => void;
};

/** Opens Can't deliver for the order; returns false (and goes back to the order) when there is no such screen. */
export function openFailedDelivery(navigation: Nav, params: Omit<FailedDeliveryHandoff, 'source'>): boolean {
    const routes = navigation.getState?.()?.routeNames ?? [];
    if (routes.includes(FAILED_DELIVERY_ROUTE)) {
        navigation.navigate(FAILED_DELIVERY_ROUTE, { ...params, source: 'work_order' });
        return true;
    }
    if (navigation.popTo) navigation.popTo('OrderDetail', { orderId: params.orderId });
    else navigation.navigate('OrderDetail', { orderId: params.orderId });
    return false;
}
