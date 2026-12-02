import { SCHEMES } from '../theme/palette';
import { CORE_TABS } from '../extensions/tabs';

/**
 * What the app looks like with no branding at all — the Waypoint design as
 * shipped. Every resolved value starts here.
 */
export const DEFAULT_BRANDING = {
    schemaVersion: 1 as const,
    name: undefined as string | undefined,
    colors: { preset: 'fleetbase', tokens: {} as Record<string, Record<string, string>> },
    appearance: { defaultScheme: 'system', schemes: [...SCHEMES], allowUserToggle: true },
    typography: { scale: 1 },
    shape: { radius: { compact: 10, hero: 18 } },
    assets: {} as { logo?: { url: string } | null },
    boot: { background: '#04060B' },
    // Four tabs: Home, Jobs, Chat, Me. The route lives inside Jobs; a build may still give it a tab of its own.
    navigation: { tabs: CORE_TABS.filter((tab) => tab !== 'Route') as string[], defaultTab: 'Today', tabOverrides: {} },
    // Legal links shown in Settings, Help and on sign-up. A white-label build points them at its own.
    account: { hiddenLinks: [] as string[], privacyPolicyUrl: 'https://fleetbase.io/privacy', termsUrl: 'https://fleetbase.io/terms' as string | null },
    features: { earnings: false },
    statuses: {},
    screens: {},
};
