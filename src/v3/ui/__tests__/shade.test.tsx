/**
 * Shadows per scheme, as rendered (Jest renders as iOS).
 *
 * Two traps made light-mode shadows heavy on iPhone as well as Android: Tamagui's
 * `elevation` shorthand replaces an element's shadow with one at the theme colour's full
 * opacity, and Tamagui makes `shadowColor` opaque, so a see-through colour softens nothing.
 * Only the opacity scales a shadow.
 */
import fs from 'fs';
import path from 'path';
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TamaguiProvider, Theme, XStack } from 'tamagui';
import config from '../../theme';
import { shadeFor } from '../shade';

function resolved(node: React.ReactElement): Record<string, unknown> {
    let tree: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
        tree = ReactTestRenderer.create(
            <TamaguiProvider config={config} defaultTheme="light">
                <Theme name="light">{node}</Theme>
            </TamaguiProvider>
        );
    });
    // @ts-expect-error assigned inside act
    const style = tree.root.findAll((n) => n.props?.testID === 'probe').pop()?.props?.style;
    // @ts-expect-error assigned inside act
    ReactTestRenderer.act(() => tree.unmount());
    return (Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : style) ?? {};
}

describe('shadeFor', () => {
    it('keeps a dark-tuned shadow on dark and night, about a third on light, none in sunlight', () => {
        expect(shadeFor('dark', 0.45)).toBe(0.45);
        expect(shadeFor('night', 0.45)).toBe(0.45);
        expect(shadeFor('light', 0.45)).toBe(0.16);
        expect(shadeFor('sunlight', 0.45)).toBe(0);
    });

    it('keeps a light-tuned shadow on light, and none in sunlight', () => {
        expect(shadeFor('light', 0.08, true)).toBe(0.08);
        expect(shadeFor('sunlight', 0.08, true)).toBe(0);
    });
});

describe('resolved shadows', () => {
    it('Tamagui elevation shorthand overrides the opacity asked for (why it is not used)', () => {
        const style = resolved(<XStack testID="probe" shadowColor="$shadowColor" shadowOpacity={0.08} shadowRadius={8} elevation={2} />);
        expect(style.shadowOpacity).not.toBe(0.08);
    });

    it('elevationAndroid leaves the opacity asked for alone', () => {
        const style = resolved(<XStack testID="probe" shadowColor="$shadowColor" shadowOpacity={0.08} shadowRadius={8} elevationAndroid={2} />);
        expect(style.shadowOpacity).toBe(0.08);
        expect(style.shadowRadius).toBe(8);
    });

    it('no screen uses the elevation shorthand on a Tamagui element', () => {
        const offenders: string[] = [];
        const walk = (dir: string) => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                    if (entry.name !== '__tests__') walk(full);
                } else if (/\.tsx$/.test(entry.name) && /\selevation=\{/.test(fs.readFileSync(full, 'utf8'))) offenders.push(full);
            }
        };
        walk(path.join(__dirname, '..', '..'));
        expect(offenders).toEqual([]);
    });
});
