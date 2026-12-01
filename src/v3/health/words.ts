/**
 * Each problem in the phone's own words (the states board s190): one sentence on
 * what it costs the driver, then the path for this phone, iPhone or Android.
 */
import { Platform } from 'react-native';
import type { HealthId } from './checks';

type T = (key: string, options?: Record<string, unknown>) => string;

const os = () => (Platform.OS === 'ios' ? 'ios' : 'android');

/** The card's and list's title for a problem. */
export function problemTitle(id: HealthId, t: T): string {
    return t(`phoneCheck.problem.${id}.title.${os()}`);
}

/** What it costs, in one sentence. */
export function problemBody(id: HealthId, t: T): string {
    return t(`phoneCheck.problem.${id}.body.${os()}`);
}

/** The short name used in "1 thing left: Precise Location". */
export function shortName(id: HealthId, t: T): string {
    return t(`phoneCheck.short.${id}.${os()}`);
}

/** The headline once fixed: "Location: Always". */
export function fixedTitle(id: HealthId, t: T): string {
    return t(`phoneCheck.fixed.${id}.${os()}`);
}

/** "Still set to While Using". */
export function stillTitle(id: HealthId, t: T): string {
    return t(`phoneCheck.still.${id}.${os()}`);
}

/** The exact taps, after "Tap Open Settings". The last one names the choice. */
export function stepsFor(id: HealthId, t: T): string[] {
    const raw = t(`phoneCheck.steps.${id}.${os()}`);
    return raw.split('|').map((step) => step.trim()).filter(Boolean);
}

/** The full list's row title when fine: "Background App Refresh". */
export function goodTitle(id: HealthId, t: T): string {
    return t(`phoneCheck.good.${id}.${os()}`);
}
