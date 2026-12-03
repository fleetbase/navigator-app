/**
 * Guards every screen's root against painting the platform background instead
 * of the theme's.
 *
 * A bare `<ScrollView style={{ flex: 1 }}>` shows the platform default behind
 * its content. All twenty screens did that, so in dark, night and sunlight the
 * page stayed light wherever content did not cover it. It survived the entire
 * build because the simulator's system scheme is light — every "dark scheme"
 * screenshot was of a light app, and the unit tests render trees rather than
 * pixels.
 */
const fs = require('fs');
const path = require('path');

const SCREENS = path.resolve(__dirname, '..');

function screenFiles() {
    return fs
        .readdirSync(SCREENS, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.tsx'))
        .map((e) => path.join(SCREENS, e.name));
}

/**
 * The root a ScrollView paints over: the element the enclosing `return (` (or a
 * `body = (` slot) opens with. A slot that is a bare fragment is rendered into
 * the component's own root: the last `return (` before the component closes. A screen whose
 * root is themed (the shared screen style, or a token background) may nest
 * plain ScrollViews under its header; only a ScrollView that is itself the
 * root, or sits under an unthemed one, shows the platform.
 */
const THEMED = /style=\{screen\}|backgroundColor="\$\w*[bB]ackground"/;
function openingTag(src, at) {
    const open = src.indexOf('<', at);
    return src.slice(open, src.indexOf('\n', open)).trim();
}
function rootBefore(src, index) {
    const at = Math.max(src.lastIndexOf('return (', index), src.lastIndexOf('= (', index));
    if (at < 0) return '';
    const root = openingTag(src, at);
    if (root !== '<>') return root;
    const close = src.slice(index).search(/^\}/m);
    const end = close < 0 ? src.length : index + close;
    const last = src.lastIndexOf('return (', end);
    return last < index ? root : openingTag(src, last);
}

describe('screen roots', () => {
    it('never leaves a vertical ScrollView root unthemed', () => {
        const offenders = [];
        for (const file of screenFiles()) {
            const src = fs.readFileSync(file, 'utf8');
            for (const m of src.matchAll(/<ScrollView\b[\s\S]*?>/g)) {
                const tag = m[0];
                // A type argument (useRef<ScrollView>), not an element.
                if (tag === '<ScrollView>' && src[m.index + tag.length] === '(') continue;
                // Horizontal scrollers sit inside an already-themed parent.
                if (/\bhorizontal\b/.test(tag)) continue;
                if (/style=\{screen\}/.test(tag)) continue;
                const root = rootBefore(src, m.index);
                if (!root.startsWith('<ScrollView') && THEMED.test(root)) continue;
                offenders.push(`${path.basename(file)}: ${tag.replace(/\s+/g, ' ').slice(0, 70)}`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it('uses the shared hook rather than a hand-rolled colour', () => {
        // One place to change, and it reads the token rather than a literal.
        const offenders = [];
        for (const file of screenFiles()) {
            const src = fs.readFileSync(file, 'utf8');
            if (src.includes('style={screen}') && !src.includes('useScreenStyle')) {
                offenders.push(path.basename(file));
            }
        }
        expect(offenders).toEqual([]);
    });
});
