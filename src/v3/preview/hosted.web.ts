/**
 * Hosted preview mode, for a web build that runs inside another site's frame, such as AppHelm's
 * brand preview and its store screenshots. It is off unless the bundle was built with
 * NAVIGATOR_PREVIEW=true (webpack.config.js).
 *
 * Before the bundle loads, the host page may set `window.__NAVIGATOR_PREVIEW__` to:
 *
 *   {
 *     branding: { ...a brand file's contents },   // layered over navigator.brand.ts
 *     logo: 'https://…/logo.png',                 // optional, replaces brand/logo.png
 *   }
 *
 * A hosted preview always runs on the sample data in sample-data.json, with no server: the app
 * opens signed in as the sample driver, and every API call is answered from the recording
 * (see boot.web.ts and sample.ts). Builds without the flag behave exactly as before.
 */
import type { HostedPreview } from './hosted';

export type { HostedPreview } from './hosted';

declare const __NAVIGATOR_PREVIEW__: boolean;

const isUrl = (value: unknown): value is string => typeof value === 'string' && /^(https?:\/\/|\/)/.test(value);

/** Keeps only the shapes it knows, so a malformed host page can't inject anything else. */
export function readHostedPreview(raw: unknown): HostedPreview {
    if (!raw || typeof raw !== 'object') return {};
    const { branding, logo } = raw as Record<string, unknown>;
    return {
        branding: branding && typeof branding === 'object' && !Array.isArray(branding) ? (branding as Record<string, unknown>) : undefined,
        logo: isUrl(logo) ? logo : undefined,
    };
}

export const hostedPreview: HostedPreview | null = __NAVIGATOR_PREVIEW__
    ? readHostedPreview((window as unknown as { __NAVIGATOR_PREVIEW__?: unknown }).__NAVIGATOR_PREVIEW__)
    : null;
