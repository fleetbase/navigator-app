/**
 * Web build: crash reporting is not wired (the native SDK is not in the web
 * bundle). Same surface as ./sentry.ts, all no-ops.
 */
export function initCrashReporting(): boolean {
    return false;
}

export function isCrashReportingEnabled(): boolean {
    return false;
}

export function setCrashContext(_context: { organizationId?: string | null }): void {}

export function reportError(_error: unknown, _componentStack?: string | null, _boundary?: string): void {}
