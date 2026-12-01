/**
 * What an issue can be about, how urgent it is, and when it counts as open.
 *
 * The server stores `type`, `category` and `priority` as free text
 * (CreateIssueRequest only says `nullable`), and no endpoint lists the allowed
 * values. The one authority is the console, which offers fixed lists and
 * filters by them (fleetops `addon/utils/fleet-ops-options.js`: `issueTypes`,
 * `issueCategories`, `issuePriorities`, `issueStatuses`). The values below are
 * those lists, spelled exactly as the console spells them, so an issue filed
 * here shows up under the right type, category and priority there.
 *
 * The app's older list (`src/constants/IssueCategory`) had drifted: it sent
 * `payload_cargo` where the console says `payload-cargo`, `documentation`
 * where it says `driver_documentation`, and so on, and those issues sat outside
 * every console filter.
 *
 * Labels are English defaults; screens read them through
 * `t('me.issue.type.<value>', { defaultValue })` so a translation can replace them.
 */
import type { IssueRecord } from '../../data/useIssues';
import type { IconName } from './parts';

export interface Term {
    value: string;
    label: string;
    /** The one or two words on a category chip (Issues A): "Tyres", "Body". */
    short?: string;
}

export interface IssueType extends Term {
    icon: IconName;
    /** Shown as a tile; the rest sit behind "Other". */
    primary?: boolean;
}

export const ISSUE_TYPES: IssueType[] = [
    { value: 'vehicle', label: 'Vehicle', icon: 'vehicle', primary: true },
    // The tiles say "Order" and "Road" (Issues A); the console's words are Cargo and Route.
    { value: 'payload-cargo', label: 'Order', icon: 'box', primary: true },
    { value: 'route', label: 'Road', icon: 'road', primary: true },
    { value: 'customer', label: 'Customer', icon: 'person' },
    { value: 'driver', label: 'Driver', icon: 'person' },
    { value: 'operational', label: 'Operations', icon: 'check' },
    { value: 'software-technical', label: 'App or device', icon: 'settings' },
    { value: 'security', label: 'Security', icon: 'shield' },
    { value: 'environmental-sustainability', label: 'Environment', icon: 'pin' },
];

export const ISSUE_CATEGORIES: Record<string, Term[]> = {
    // Most reported first.
    vehicle: [
        { value: 'tire_issues', label: 'Tyres', short: 'Tyres' },
        { value: 'mechanical_problems', label: 'Mechanical problems', short: 'Mechanical' },
        { value: 'electrical_faults', label: 'Electrical faults', short: 'Electrical' },
        { value: 'cosmetic_damages', label: 'Cosmetic damage', short: 'Body' },
        { value: 'accidents_collisions', label: 'Accidents and collisions', short: 'Accident' },
        { value: 'electronics_instruments', label: 'Electronics and instruments', short: 'Dashboard' },
        { value: 'maintenance_alerts', label: 'Maintenance alerts', short: 'Service due' },
        { value: 'fuel_shortage', label: 'Fuel shortage', short: 'Out of fuel' },
        { value: 'fuel_efficiency', label: 'Fuel efficiency', short: 'Fuel use' },
    ],
    driver: [
        { value: 'behavior_concerns', label: 'Behaviour concerns', short: 'Behaviour' },
        { value: 'driver_documentation', label: 'Documentation', short: 'Documents' },
        { value: 'time_management', label: 'Time management', short: 'Time' },
        { value: 'driver_communication', label: 'Communication', short: 'Communication' },
        { value: 'training_needs', label: 'Training needs', short: 'Training' },
        { value: 'health_safety', label: 'Health and safety', short: 'Health and safety' },
    ],
    route: [
        { value: 'route_deviation', label: 'Route deviation', short: 'Off route' },
        { value: 'inefficient_routes', label: 'Inefficient route', short: 'Slow route' },
        { value: 'route_safety', label: 'Safety concerns', short: 'Unsafe road' },
        { value: 'blocked_routes', label: 'Blocked route', short: 'Road blocked' },
        { value: 'unfavorable_weather', label: 'Bad weather', short: 'Weather' },
        { value: 'environmental_considerations', label: 'Environmental considerations', short: 'Environment' },
    ],
    'payload-cargo': [
        { value: 'cargo_damage', label: 'Cargo damaged or lost', short: 'Damaged or lost' },
        { value: 'damaged_goods', label: 'Damaged goods', short: 'Damaged goods' },
        { value: 'misplaced_goods', label: 'Misplaced goods', short: 'Misplaced' },
        { value: 'cargo_documentation', label: 'Paperwork problems', short: 'Paperwork' },
        { value: 'temperature_sensitive_goods', label: 'Temperature-sensitive goods', short: 'Temperature' },
        { value: 'incorrect_cargo_loading', label: 'Loaded incorrectly', short: 'Loaded wrong' },
    ],
    'software-technical': [
        { value: 'bugs', label: 'Bugs', short: 'Bug' },
        { value: 'system_outage', label: 'System outage', short: 'Outage' },
        { value: 'integration_failures', label: 'Integration failures', short: 'Integration' },
        { value: 'performance', label: 'Performance', short: 'Slow' },
        { value: 'feature_requests', label: 'Feature requests', short: 'Idea' },
        { value: 'security_vulnerabilities', label: 'Security vulnerabilities', short: 'Security' },
    ],
    operational: [
        { value: 'compliance', label: 'Compliance', short: 'Compliance' },
        { value: 'paperwork_permits', label: 'Paperwork and permits', short: 'Paperwork' },
        { value: 'resource_allocation', label: 'Resource allocation', short: 'Resources' },
        { value: 'cost_overruns', label: 'Cost overruns', short: 'Costs' },
        { value: 'operational_communication', label: 'Communication', short: 'Communication' },
        { value: 'vendor_management', label: 'Vendor management', short: 'Vendor' },
    ],
    customer: [
        { value: 'customer_complaint', label: 'Customer complaint', short: 'Complaint' },
        { value: 'service_quality', label: 'Service quality', short: 'Service' },
        { value: 'billing_discrepancies', label: 'Billing discrepancies', short: 'Billing' },
        { value: 'customer_communication', label: 'Communication breakdown', short: 'Communication' },
        { value: 'order_errors', label: 'Order errors', short: 'Order error' },
    ],
    security: [
        { value: 'unauthorized_access', label: 'Unauthorised access', short: 'Unauthorised access' },
        { value: 'theft', label: 'Theft or vandalism', short: 'Theft' },
        { value: 'data_concerns', label: 'Data concerns', short: 'Data' },
        { value: 'physical_security', label: 'Physical security', short: 'Physical security' },
        { value: 'data_integrity', label: 'Data integrity', short: 'Data integrity' },
    ],
    'environmental-sustainability': [
        { value: 'fuel_consumption', label: 'Fuel consumption', short: 'Fuel' },
        { value: 'carbon_footprint', label: 'Carbon footprint', short: 'Carbon' },
        { value: 'waste_management', label: 'Waste management', short: 'Waste' },
        { value: 'green_initiatives', label: 'Green initiatives', short: 'Green ideas' },
    ],
};

/**
 * The console's severity levels. The mockup words urgency as "Can wait / Today
 * / Stop now", which promises a response time nobody has agreed to; the server
 * knows only these four words, so these are what the driver picks from.
 * (`scheduled_maintenance` and `operational_suggestion` also exist, for issues
 * dispatch plans rather than ones a driver reports.)
 */
export type Priority = 'low' | 'medium' | 'high' | 'critical';
export const PRIORITIES: Priority[] = ['low', 'medium', 'high', 'critical'];

/**
 * How urgent, in the driver's words (Issues A): "Stop now", "Today", "Can
 * wait", each with its own shape. Filed as the console's priorities: Stop now
 * is critical, Today is high and Can wait is low. Read back, medium is Today
 * too, so an issue dispatch filed as medium reads in the same three words.
 */
export type Urgency = 'stopNow' | 'today' | 'canWait';
export const URGENCIES: { key: Urgency; priority: Priority }[] = [
    { key: 'stopNow', priority: 'critical' },
    { key: 'today', priority: 'high' },
    { key: 'canWait', priority: 'low' },
];

export function urgencyOf(priority?: string | null): Urgency | undefined {
    switch (normalizeTerm(priority)) {
        case 'critical':
            return 'stopNow';
        case 'high':
        case 'medium':
            return 'today';
        case 'low':
            return 'canWait';
        default:
            return undefined;
    }
}

/** Colour family and mark for a priority — never colour alone. */
export function priorityLook(priority?: string | null): { tone: 'info' | 'warning' | 'danger' | 'neutral'; shape: 'round' | 'diamond' | 'square' } {
    switch (normalizeTerm(priority)) {
        case 'critical':
            return { tone: 'danger', shape: 'square' };
        // "Today": a diamond in amber, whichever of the two it was filed as.
        case 'high':
        case 'medium':
            return { tone: 'warning', shape: 'diamond' };
        case 'low':
            return { tone: 'info', shape: 'round' };
        default:
            return { tone: 'neutral', shape: 'round' };
    }
}

/** `In Progress`, `in-progress` and `in_progress` are one status. */
export function normalizeTerm(value?: string | null): string {
    return typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s_-]+/g, '_') : '';
}

/**
 * Statuses after which nothing more is expected. The Issue model slugs whatever
 * it is given (`won't fix` is stored as `wont-fix`), hence the normalising.
 * Anything else — including a status this list has never heard of — is open, so
 * an organisation's own vocabulary cannot hide a live issue.
 */
const CLOSED = new Set(['resolved', 'completed', 'monitoring', 'closed', 'wont_fix', 'canceled', 'cancelled', 'duplicate']);

export function isOpenIssue(issue?: Pick<IssueRecord, 'status' | 'resolved_at'> | null): boolean {
    if (!issue) return false;
    if (issue.resolved_at && CLOSED.has(normalizeTerm(issue.status))) return false;
    return !CLOSED.has(normalizeTerm(issue.status));
}

/**
 * The four words a driver reads (Issues, states board I): the console's
 * nineteen statuses fold into Open, In progress, Resolved and Closed. A status
 * the app has not heard of is Open, so it can never hide a live issue (the
 * server groups the same way: FleetOps `DriverIssues`).
 */
export type IssueGroup = 'open' | 'in_progress' | 'resolved' | 'closed';
export const ISSUE_GROUPS: IssueGroup[] = ['open', 'in_progress', 'resolved', 'closed'];

const IN_PROGRESS = new Set(['in_progress', 'in_review', 'pending_review', 'escalated', 'awaiting_parts', 'awaiting_vendor']);
const RESOLVED = new Set(['resolved', 'completed', 'monitoring']);
const ENDED = new Set(['closed', 'wont_fix', 'duplicate', 'canceled', 'cancelled']);

export function groupOf(status?: string | null): IssueGroup {
    const key = normalizeTerm(status);
    if (ENDED.has(key)) return 'closed';
    if (RESOLVED.has(key)) return 'resolved';
    if (IN_PROGRESS.has(key)) return 'in_progress';
    return 'open';
}

/** Dispatch asked the driver for more ("requires update"). */
export function needsYou(status?: string | null): boolean {
    return normalizeTerm(status) === 'requires_update';
}

/** Statuses that only say "filed": anything else means somebody has looked at it. */
const UNSEEN = new Set(['', 'pending', 'open']);
export function isUntouchedStatus(status?: string | null): boolean {
    return UNSEEN.has(normalizeTerm(status));
}

export function typeOf(value?: string | null): IssueType | undefined {
    const wanted = normalizeTerm(value);
    return ISSUE_TYPES.find((type) => normalizeTerm(type.value) === wanted);
}

/** The label for a stored category, whichever type it sits under. */
export function categoryLabel(value?: string | null): string | undefined {
    const wanted = normalizeTerm(value);
    if (!wanted) return undefined;
    for (const list of Object.values(ISSUE_CATEGORIES)) {
        const hit = list.find((term) => term.value === wanted);
        if (hit) return hit.label;
    }
    return undefined;
}
