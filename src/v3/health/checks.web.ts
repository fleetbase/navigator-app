/** The browser build has no phone settings to check: everything reads as fine and nothing is offered. */
export type HealthId = 'locationAlways' | 'precise' | 'battery' | 'backgroundRefresh' | 'notifications' | 'lowPower';
export type HealthSeverity = 'red' | 'amber';
export type HealthReadings = Partial<Record<HealthId, boolean>>;

export const HEALTH_ORDER: HealthId[] = ['locationAlways', 'precise', 'battery', 'backgroundRefresh', 'notifications', 'lowPower'];
export const SEVERITY: Record<HealthId, HealthSeverity> = { locationAlways: 'red', precise: 'red', battery: 'red', backgroundRefresh: 'amber', notifications: 'amber', lowPower: 'amber' };
export const FIXABLE: Record<HealthId, boolean> = { locationAlways: true, precise: true, battery: true, backgroundRefresh: true, notifications: true, lowPower: false };

export function checksFor(): HealthId[] {
    return [];
}

export async function readHealth(): Promise<HealthReadings> {
    return {};
}

export function problemsOf(readings: HealthReadings, severity?: HealthSeverity): HealthId[] {
    return HEALTH_ORDER.filter((id) => readings[id] === false && (!severity || SEVERITY[id] === severity));
}

export async function fixHealth(): Promise<void> {}

export async function openMakerPowerManager(): Promise<boolean> {
    return false;
}
