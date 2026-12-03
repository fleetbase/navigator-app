/**
 * v3 shell smoke test — the replacement for __tests__/App-test.js, which
 * smoke-rendered the v2 provider pyramid and never passed.
 *
 * This mounts the real V3App (theme + providers + navigation container + tab
 * graph) with plain props, which is possible precisely because src/v3 imports
 * nothing from the v2 tree.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import V3App from '../App';
import { SCHEMES, type SchemeName } from '../theme';
import { MutationQueue } from '../api';
import { clearV3 } from '../api/storage';

/*
 * Screens load through the screen registry (src/v3/extensions), which suspends
 * the first time each one renders. Loading them up front — as the app does at
 * boot — keeps every render synchronous, so nothing resolves after a test ends.
 */
beforeAll(async () => {
    const { appScreenRegistry } = require('../extensions/app-screen-registry');
    const { SCREEN_IDS } = require('../extensions/screens/screen-ids');
    await appScreenRegistry.preload([...SCREEN_IDS]);
});

/*
 * The shell's screens fetch as they mount. Answer them here with an empty
 * success: left to the real fetch, the requests fail after the suite ends and
 * the adapter reaches for a torn-down environment.
 */
const realFetch = globalThis.fetch;
beforeEach(() => {
    (globalThis as unknown as { fetch: unknown }).fetch = jest.fn(() =>
        Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve({}), text: () => Promise.resolve('{}') })
    );
});
afterAll(() => {
    globalThis.fetch = realFetch;
});

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };

beforeEach(() => clearV3());

/*
 * Every tree is unmounted after its test, even one whose assertion threw: the
 * launch curtain and the tab entrances run timers that would otherwise fire
 * into a torn-down environment and take the worker down with them.
 */
const mounted: ReactTestRenderer.ReactTestRenderer[] = [];
afterEach(() => {
    for (const tree of mounted.splice(0)) {
        try {
            ReactTestRenderer.act(() => tree.unmount());
        } catch {
            // Already unmounted by the test.
        }
    }
});

function mount(props: Partial<React.ComponentProps<typeof V3App>> = {}) {
    // Default the gate open — most assertions are about the driver shell.
    props = { isAuthenticated: true, ...props };
    let tree: ReactTestRenderer.ReactTestRenderer;
    ReactTestRenderer.act(() => {
        tree = ReactTestRenderer.create(
            <SafeAreaProvider initialMetrics={metrics}>
                <V3App organizationName="Purbeck Couriers" {...props} />
            </SafeAreaProvider>
        );
    });
    // @ts-expect-error assigned inside act
    mounted.push(tree);
    // @ts-expect-error assigned inside act
    return tree;
}

describe('V3App', () => {
    it.each(SCHEMES)('renders end to end in the %s scheme', (scheme: SchemeName) => {
        const t = mount({ scheme });
        expect(t.toJSON()).toBeTruthy();
        ReactTestRenderer.act(() => t.unmount());
    });

    it('renders the shell, the tab bar and the four tabs', () => {
        const t = mount();
        const s = JSON.stringify(t.toJSON());
        expect(s).toContain('home-header');
        expect(s).toContain('tab-bar');
        expect(s).toContain('home-duty');
        expect(s).toContain('Purbeck Couriers');
        // Home, Jobs, Chat, Me: the route lives inside Jobs rather than on a tab.
        for (const tab of ['tab-Today', 'tab-Orders', 'tab-Inbox', 'tab-Account']) expect(s).toContain(tab);
        expect(s).not.toContain('tab-Route');
        ReactTestRenderer.act(() => t.unmount());
    });

    it('surfaces offline state, with the queued count coming from the real queue', () => {
        const queue = new MutationQueue();
        queue.enqueue({ method: 'POST', path: 'orders/1/complete', label: 'Complete stop' });
        queue.enqueue({ method: 'POST', path: 'orders/1/capture-photo', label: 'Upload proof' });
        queue.enqueue({ method: 'POST', path: 'issues', label: 'Report an issue' });

        const t = mount({ isConnected: false, queue });
        const s = JSON.stringify(t.toJSON());
        // Assert the banner and its count, not the wording — the copy is
        // translated now, so pinning the exact sentence pins the language.
        expect(s).toContain('offline-banner');
        expect(s).toContain('3 queued');
        ReactTestRenderer.act(() => t.unmount());
    });

    it('escalates to the failure banner when work could not be synced', () => {
        const queue = new MutationQueue();
        queue.enqueue({ method: 'POST', path: 'fuel-reports', label: 'Log fuel' });
        // Park it the way a 4xx would.
        queue.setSender(async () => ({ ok: false, status: 422, message: 'invalid' }));
        return queue.flush().then(() => {
            const t = mount({ queue });
            const s = JSON.stringify(t.toJSON());
            expect(s).toContain('could not be synced');
            expect(s).toContain('Retry');
            ReactTestRenderer.act(() => t.unmount());
        });
    });

    it('shows offline by default and online when the driver is online', () => {
        const off = mount();
        const offJson = JSON.stringify(off.toJSON());
        expect(offJson).toContain('Offline');
        expect(offJson).toContain('home-go-on-duty');
        ReactTestRenderer.act(() => off.unmount());

        const on = mount({ isOnline: true });
        const onJson = JSON.stringify(on.toJSON());
        expect(onJson).toContain("You're online");
        expect(onJson).not.toContain('home-go-on-duty');
        ReactTestRenderer.act(() => on.unmount());
    });

    it('gates the driver shell behind authentication', () => {
        const t = mount({ isAuthenticated: false });
        const s = JSON.stringify(t.toJSON());
        expect(s).not.toContain('tab-bar');
        expect(s).not.toContain('home-duty');
        expect(s).toContain('welcome-screen');
        expect(s).toContain('welcome-sign-in');
        ReactTestRenderer.act(() => t.unmount());
    });

    it('renders a white-labelled organisation without needing an asset', () => {
        const t = mount({ organizationName: 'Acme Logistics' });
        const s = JSON.stringify(t.toJSON());
        expect(s).toContain('Acme Logistics');
        expect(s).toContain('"A"');
        ReactTestRenderer.act(() => t.unmount());
    });
});
