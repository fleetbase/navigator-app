/**
 * Driver-facing names for queued work.
 *
 * The queue's default label was `"${method} ${path}"` — "POST issues" — which is
 * fine in a log and useless on a screen the driver reads to decide whether to
 * wait for signal or discard something.
 *
 * A **key** is stored rather than a translated string, because the label is
 * written at enqueue time and read much later: freezing English at enqueue
 * would survive a language change, and a queue that outlives a flight is
 * exactly where that shows.
 */
export interface MutationDescription {
    labelKey: string;
    /** Shown when the key has no translation — never a raw path. */
    fallback: string;
}

interface Rule {
    method?: string;
    /** Matched against the request path. */
    test: RegExp;
    labelKey: string;
    fallback: string;
}

const RULES: Rule[] = [
    { method: 'POST', test: /^orders\/[^/]+\/update-activity$/, labelKey: 'sync.work.advanceOrder', fallback: 'Order progress' },
    // A new order for the route's waypoints, saved on the phone with the route's revision.
    { method: 'POST', test: /^manifests\/[^/]+\/sequence$/, labelKey: 'routeOptimise.sync', fallback: 'New waypoint order' },
    // "Do this one next" (or unpinning it), sent as POST so it is told apart from an arrival (PATCH).
    { method: 'POST', test: /^manifest-stops\/[^/]+$/, labelKey: 'routeReorder.syncPin', fallback: 'Waypoint pinned' },
    // A stop of the driver's own added to the route, or taken off it; asking dispatch to add a waypoint to an order.
    { method: 'POST', test: /^manifests\/[^/]+\/stops$/, labelKey: 'routeStops.sync.add', fallback: 'Stop added' },
    { method: 'DELETE', test: /^manifest-stops\/[^/]+$/, labelKey: 'routeStops.sync.remove', fallback: 'Stop removed' },
    { method: 'POST', test: /^orders\/[^/]+\/waypoint-requests$/, labelKey: 'routeStops.sync.request', fallback: 'Waypoint request' },
    // A new order the driver made (offline: saved on the phone, sent with signal).
    { method: 'POST', test: /^orders$/, labelKey: 'newOrder.sync', fallback: 'New order' },
    { method: 'POST', test: /^orders\/[^/]+\/work-orders$/, labelKey: 'workOrderStep.sync', fallback: 'Work order' },
    // A failed delivery, and its parcel handed in at the depot.
    { method: 'POST', test: /^orders\/[^/]+\/fail$/, labelKey: 'failedDelivery.sync.fail', fallback: "Can't deliver" },
    { method: 'POST', test: /^orders\/[^/]+\/returned$/, labelKey: 'failedDelivery.sync.returned', fallback: 'Handed in at the depot' },
    { method: 'POST', test: /^orders\/[^/]+\/capture-(qr|scan)$/, labelKey: 'sync.work.scan', fallback: 'Scan' },
    { method: 'PUT', test: /^entities\//, labelKey: 'sync.work.editItem', fallback: 'Item details' },
    { method: 'POST', test: /^fuel-reports$/, labelKey: 'sync.work.fuelReport', fallback: 'Fuel report' },
    { method: 'PUT', test: /^fuel-reports\//, labelKey: 'sync.work.editFuelReport', fallback: 'Fuel report change' },
    { method: 'DELETE', test: /^fuel-reports\//, labelKey: 'sync.work.removeFuelReport', fallback: 'Removed fill-up' },
    { method: 'POST', test: /^issues$/, labelKey: 'sync.work.issue', fallback: 'Reported issue' },
    { method: 'PUT', test: /^issues\//, labelKey: 'sync.work.editIssue', fallback: 'Issue change' },
    // A note on an issue (or another record), and a photo added to one.
    { method: 'POST', test: /^comments$/, labelKey: 'sync.work.note', fallback: 'Note' },
    { method: 'POST', test: /^files\/base64$/, labelKey: 'sync.work.photo', fallback: 'Photo' },
    { method: 'POST', test: /^chat-channels\/[^/]+\/send-message$/, labelKey: 'sync.work.message', fallback: 'Message' },
    { method: 'POST', test: /^chat-channels\/[^/]+\/add-participant$/, labelKey: 'sync.work.addParticipant', fallback: 'Added someone to a conversation' },
    { method: 'DELETE', test: /^chat-channels\/remove-participant\/[^/]+$/, labelKey: 'sync.work.removeParticipant', fallback: 'Took someone out of a conversation' },
    { method: 'POST', test: /^chat-channels$/, labelKey: 'sync.work.newConversation', fallback: 'New conversation' },
    // Notifications read, undone or cleared offline: sent with signal.
    { method: 'POST', test: /^drivers\/[^/]+\/notifications\/(read|unread)$/, labelKey: 'notifications.sync.read', fallback: 'Notifications read' },
    { test: /^drivers\/[^/]+\/notifications(\/|$)/, labelKey: 'notifications.sync.clear', fallback: 'Cleared notification' },
    // Breaks and what the driver asks dispatch about their shifts (design AJ).
    { method: 'POST', test: /^drivers\/[^/]+\/break\/start$/, labelKey: 'shifts.sync.breakStart', fallback: 'Break started' },
    { method: 'POST', test: /^drivers\/[^/]+\/break\/end$/, labelKey: 'shifts.sync.breakEnd', fallback: 'Break ended' },
    { method: 'POST', test: /^drivers\/[^/]+\/availability$/, labelKey: 'shifts.sync.availability', fallback: 'Hours you can work' },
    { method: 'DELETE', test: /^drivers\/[^/]+\/availability\/request$/, labelKey: 'shifts.sync.withdraw', fallback: 'Request taken back' },
    { method: 'POST', test: /^drivers\/[^/]+\/time-away$/, labelKey: 'shifts.sync.timeAway', fallback: 'Time away' },
    { method: 'DELETE', test: /^drivers\/[^/]+\/time-away\//, labelKey: 'shifts.sync.withdraw', fallback: 'Request taken back' },
    { method: 'POST', test: /^drivers\/[^/]+\/shifts\/[^/]+\/seen$/, labelKey: 'shifts.sync.seen', fallback: 'Shift change seen' },
    { method: 'PUT', test: /^drivers\//, labelKey: 'sync.work.profile', fallback: 'Your details' },
    // Cash on delivery: taken at the door, and handed in at the depot.
    { method: 'POST', test: /^orders\/[^/]+\/cash-collected$/, labelKey: 'money.sync.cashCollected', fallback: 'Cash collected' },
    { method: 'POST', test: /^cash-handovers(\/[^/]+\/confirm)?$/, labelKey: 'money.sync.handIn', fallback: 'Cash hand-in' },
];

export function describeMutation(method: string, path: string): MutationDescription {
    const cleaned = path.replace(/^\/+/, '').split('?')[0];
    const upper = method.toUpperCase();

    for (const rule of RULES) {
        if (rule.method && rule.method !== upper) continue;
        if (rule.test.test(cleaned)) return { labelKey: rule.labelKey, fallback: rule.fallback };
    }

    // Unrecognised, but still not a raw path: name the resource it touches.
    const resource = cleaned.split('/')[0] || 'work';
    const humanised = resource.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    return { labelKey: 'sync.work.other', fallback: humanised };
}
