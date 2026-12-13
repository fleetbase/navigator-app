/**
 * How strong a shadow is in the scheme on screen.
 *
 * Shadows here are tuned for the dark schemes, where a shadow at 45–60% is what reads as
 * depth on a near-black page. On a pale page the same shadow is a grey smear, and in
 * sunlight, where outlines carry every edge, it only blurs them. The shadow's colour
 * cannot soften it: Tamagui makes `shadowColor` opaque and keeps the element's own
 * `shadowOpacity`, on iOS and Android alike. So the opacity itself is scaled:
 * as given in dark and night, about a third in light, none in sunlight.
 */
import { useCallback } from 'react';
import type { SchemeName } from '../theme';
import { useResolvedScheme } from '../settings';

/** About a third: a dark scheme's 45% becomes 16% on light. */
export const LIGHT_SHADE = 0.35;

/**
 * A shadow opacity for `scheme`. Most are tuned for dark and scaled down on light; one
 * already tuned for a light page (`forLight`) is kept as it is there. Sunlight has none.
 */
export function shadeFor(scheme: SchemeName, opacity: number, forLight = false): number {
    if (scheme === 'sunlight') return 0;
    if (scheme === 'light' && !forLight) return Math.round(opacity * LIGHT_SHADE * 100) / 100;
    return opacity;
}

/** `shade(0.45)`: a dark-tuned shadow opacity, for the scheme on screen; `shade(0.08, true)`: a light-tuned one. */
export function useShade(): (opacity: number, forLight?: boolean) => number {
    const scheme = useResolvedScheme();
    return useCallback((opacity: number, forLight?: boolean) => shadeFor(scheme, opacity, forLight), [scheme]);
}
