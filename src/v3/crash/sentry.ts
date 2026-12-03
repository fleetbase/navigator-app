/**
 * Crash reporting (Sentry). Off unless the build carries a DSN.
 *
 * `SENTRY_DSN` comes from the build's .env through react-native-config. Empty or
 * missing, `initCrashReporting` returns without touching the SDK: the native SDK
 * is never started, nothing is captured and nothing leaves the phone. Every
 * other export is a no-op until it has run.
 *
 * What a report carries is decided in ./scrub: what broke and where, the build,
 * the brand and the organisation's id — never the driver's name, phone, email,
 * IP, request bodies or headers.
 */
import * as Sentry from '@sentry/react-native';
import Config from 'react-native-config';
import DeviceInfo from 'react-native-device-info';

import { getBuildBranding } from '../branding/build-branding';
import { safeOrganizationId, scrubBreadcrumb, scrubEvent } from './scrub';

let enabled = false;

function readDsn(): string {
    const value = (Config as Record<string, string | undefined>)?.SENTRY_DSN;
    return typeof value === 'string' ? value.trim() : '';
}

function buildTag(): string | undefined {
    try {
        return `${DeviceInfo.getVersion()} (${DeviceInfo.getBuildNumber()})`;
    } catch {
        return undefined;
    }
}

function brandTags(): Record<string, string> {
    try {
        const { branding } = getBuildBranding();
        const tags: Record<string, string> = {};
        if (branding?.name) tags.brand = String(branding.name);
        if (branding?.colors?.preset) tags.brand_preset = String(branding.colors.preset);
        return tags;
    } catch {
        return {};
    }
}

/** Starts crash reporting when the build has a DSN. Safe to call more than once. */
export function initCrashReporting(): boolean {
    if (enabled) return true;
    const dsn = readDsn();
    if (!dsn) return false;

    try {
        Sentry.init({
            dsn,
            environment: (Config as Record<string, string | undefined>)?.SENTRY_ENVIRONMENT || (__DEV__ ? 'development' : 'production'),
            // Who was driving is never sent: no user, no IP, no device name.
            sendDefaultPii: false,
            // Crashes and errors only. No tracing, replays, screenshots or view
            // hierarchies — a screenshot of a job screen is a customer's address.
            tracesSampleRate: 0,
            enableAutoPerformanceTracing: false,
            enableAppStartTracking: false,
            enableUserInteractionTracing: false,
            attachScreenshot: false,
            attachViewHierarchy: false,
            reportAccessibilityIdentifier: false,
            enableCaptureFailedRequests: false,
            replaysSessionSampleRate: 0,
            replaysOnErrorSampleRate: 0,
            maxBreadcrumbs: 50,
            beforeBreadcrumb: (breadcrumb) => scrubBreadcrumb(breadcrumb as never),
            beforeSend: (event) => scrubEvent(event as never),
        });
        const build = buildTag();
        Sentry.setTags({ ...(build ? { build } : {}), ...brandTags() });
        enabled = true;
    } catch {
        // A reporter that cannot start must never be the reason the app does not.
        enabled = false;
    }
    return enabled;
}

export function isCrashReportingEnabled(): boolean {
    return enabled;
}

/**
 * What the host knows about the session. Called when a driver signs in, signs
 * out or switches organisation; `organizationId: null` clears it. Only an
 * opaque id is ever tagged.
 */
export function setCrashContext({ organizationId }: { organizationId?: string | null }): void {
    if (!enabled) return;
    try {
        Sentry.setTag('organization_id', safeOrganizationId(organizationId) ?? undefined);
    } catch {
        // ignore
    }
}

/** Reports an error an error boundary caught, with the component stack. */
export function reportError(error: unknown, componentStack?: string | null, boundary?: string): void {
    if (!enabled) return;
    try {
        Sentry.withScope((scope) => {
            if (boundary) scope.setTag('boundary', boundary);
            if (componentStack) scope.setContext('react', { componentStack });
            Sentry.captureException(error);
        });
    } catch {
        // ignore
    }
}
