import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TamaguiProvider, Theme } from 'tamagui';
import config, { SCHEMES, type SchemeName } from '../../theme';
import { TodayScreen } from '../TodayScreen';
import { FleetbaseProvider, MutationQueue } from '../../api';
import { DutyProvider, SyncProvider } from '../../shell';
import { clearV3 } from '../../api/storage';
import { settingsStore } from '../../settings';
import { orderStore } from '../../data';

// The dashboard asks the shell to give up its status-bar padding while it is in
// front (useFocusEffect); mounted alone it is simply always in front.
jest.mock('@react-navigation/native', () => {
    const actual = jest.requireActual('@react-navigation/native');
    const { useEffect } = jest.requireActual('react');
    return { ...actual, useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]) };
});

const order = {
    id: 'order_1',
    status: 'dispatched',
    tracking_number: { id: 'track_1', tracking_number: 'FLE4253599245SG' },
    payload: { dropoff: { id: 'place_drop', name: '100 Beach Road', location: { type: 'Point', coordinates: [103.85, 1.3] } } },
};

const dispatchedTracker = {
    lifecycle: { status: 'dispatched', has_started: false, show_live_eta: false, show_start_eta: true },
    eta: { start_seconds: 1956, start_at: '2026-08-22T05:03:56.805032Z', active_stop_seconds: null },
    insights: { is_delayed: false, is_location_stale: true, is_off_route: false },
    progress: { percentage: 0, completed_stops: 0, remaining_stops: 2, total_stops: 2, remaining_distance_m: 48937 },
    // The same place as the order's drop-off: Home only uses a tracker that is about the waypoint it shows.
    active_stop: { uuid: 'a', public_id: 'place_drop', type: 'dropoff', completed: false, address: '100 Beach Road', sequence: 1, latitude: 1.3, longitude: 103.85 },
};

let fetchMock: jest.Mock;
let queue: MutationQueue;

function mockApi(orders: unknown = [order], tracker: unknown = dispatchedTracker) {
    fetchMock.mockImplementation((url: string) => {
        const u = String(url);
        const body = u.includes('/tracker') ? tracker : orders;
        if (body === 'fail') return Promise.reject(new TypeError('Network request failed'));
        return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve(body) });
    });
}

beforeEach(() => {
    clearV3();
    settingsStore.reset();
    orderStore.clear();
    queue = new MutationQueue();
    fetchMock = jest.fn();
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
    mockApi();
});

async function mount(node: React.ReactNode, scheme: SchemeName = 'dark') {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
            <TamaguiProvider config={config} defaultTheme={scheme}>
                <Theme name={scheme}>
                    <SyncProvider>
                        <DutyProvider isOnline>
                            <FleetbaseProvider host="https://x.test" queue={queue}>
                                {node}
                            </FleetbaseProvider>
                        </DutyProvider>
                    </SyncProvider>
                </Theme>
            </TamaguiProvider>
        );
        await Promise.resolve();
        await Promise.resolve();
    });
    // @ts-expect-error assigned inside act
    return tree;
}

type N = { children?: unknown[]; props?: Record<string, unknown> };
function walk(node: unknown, visit: (n: N) => void): void {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach((c) => walk(c, visit));
    visit(node as N);
    (node as N).children?.forEach((c) => walk(c, visit));
}
const textOf = (t: ReactTestRenderer.ReactTestRenderer) => {
    const out: string[] = [];
    walk(t.toJSON(), (n) => n.children?.forEach((c) => typeof c === 'string' && out.push(c)));
    return out.join(' ');
};
const testIDs = (t: ReactTestRenderer.ReactTestRenderer) => {
    const out: string[] = [];
    walk(t.toJSON(), (n) => typeof n.props?.testID === 'string' && out.push(n.props.testID as string));
    return out;
};

describe('TodayScreen', () => {
    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const t = await mount(<TodayScreen driverId="driver_1" />, scheme);
        expect(t.toJSON()).toBeTruthy();
        ReactTestRenderer.act(() => t.unmount());
    });

    it('shows nothing about features the organisation has not switched on', async () => {
        // A card listing what is unavailable gave a driver nothing to act on.
        const t = await mount(<TodayScreen driverId="driver_1" />);
        expect(testIDs(t)).not.toContain('today-not-enabled');
        expect(textOf(t)).not.toContain('Not enabled');
        ReactTestRenderer.act(() => t.unmount());
    });

    it('shows an estimated start, not an arrival, for a job not yet begun', async () => {
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            // An order in hand is drawn as its journey; an estimated start is not an arrival time on it.
            expect(testIDs(t)).toContain('home-trip');
            expect(textOf(t)).not.toMatch(/Arrive \d/);
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('labels an ETA computed from a stale position', async () => {
        // The live instance answered with a position ~12 hours old.
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('today-stale-location');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('does not warn about a stale position when no estimate is shown', async () => {
        // An unexplained warning with no number beside it just looks like a fault.
        mockApi([order], {
            ...dispatchedTracker,
            lifecycle: { show_live_eta: false, show_start_eta: false },
            eta: {},
        });
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(textOf(t)).not.toMatch(/Arrive \d/);
            expect(testIDs(t)).not.toContain('today-stale-location');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('shows a live arrival once the job has started', async () => {
        mockApi([{ ...order, status: 'enroute' }], {
            ...dispatchedTracker,
            lifecycle: { has_started: true, show_live_eta: true, show_start_eta: false },
            eta: { active_stop_seconds: 420, active_stop_at: '2026-08-22T05:10:00Z' },
            insights: { is_delayed: false, is_location_stale: false },
        });
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(textOf(t)).toMatch(/Arrive \d/);
            expect(testIDs(t)).not.toContain('today-stale-location');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('says there is no arrival time rather than showing a zero', async () => {
        mockApi([order], { ...dispatchedTracker, lifecycle: { show_live_eta: false, show_start_eta: false }, eta: {} });
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('home-trip');
            expect(textOf(t)).not.toMatch(/Arrive \d/);
            expect(textOf(t)).not.toMatch(/\b0 min\b/);
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('surfaces being off route', async () => {
        // The tracker's `is_delayed` is a constant false, so Home no longer shows a delay of its own.
        mockApi([{ ...order, status: 'enroute' }], {
            ...dispatchedTracker,
            lifecycle: { has_started: true, show_live_eta: true },
            eta: { active_stop_seconds: 420 },
            insights: { is_delayed: true, delay_seconds: 300, is_off_route: true, is_location_stale: false },
        });
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('today-off-route');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('shows progress through the waypoints', async () => {
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('today-progress');
            expect(textOf(t)).toContain('0 of 1 waypoints done');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('keeps the order usable when only its tracker fails', async () => {
        mockApi([order], 'fail');
        const t = await mount(<TodayScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('home-trip');
            expect(testIDs(t)).not.toContain('today-error');
            expect(textOf(t)).toContain('FLE4253599245SG');
        } finally {
            ReactTestRenderer.act(() => t.unmount());
        }
    });

    it('is empty, not broken, with nothing assigned', async () => {
        mockApi([]);
        const t = await mount(<TodayScreen driverId="driver_1" />);
        expect(testIDs(t)).toContain('today-empty');
        ReactTestRenderer.act(() => t.unmount());
    });

    describe('vehicle papers', () => {
        const driver = { id: 'driver_1', name: 'Sam', vehicle: { id: 'vehicle_12', name: 'Van 12', plate_number: 'WD68 KXR' } };
        const day = (days: number) => {
            const d = new Date();
            d.setDate(d.getDate() + days);
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };
        function mockPapers(papers: unknown) {
            fetchMock.mockImplementation((url: string) => {
                const u = String(url);
                const body = u.includes('/documents') ? papers : u.includes('/drivers/') ? driver : u.includes('/tracker') ? dispatchedTracker : [order];
                return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve(body) });
            });
        }

        it('says a needed paper is not on file, by the organisation’s name for it', async () => {
            mockPapers({ documents: [], missing: [{ kind_id: 'kind_old', name: 'Operator licence disc' }] });
            const t = await mount(<TodayScreen driverId="driver_1" />);
            try {
                expect(testIDs(t)).toContain('home-attention-paper-missing');
                expect(textOf(t)).toContain('No operator licence disc on file');
            } finally {
                ReactTestRenderer.act(() => t.unmount());
            }
        });

        it('puts an ended paper before a missing one', async () => {
            mockPapers({
                documents: [{ id: 'file_mot', type: 'roadworthiness', title: 'MOT 2026', kind_id: 'kind_mot', kind_name: 'MOT certificate', expires_at: day(-2), status: 'expired' }],
                missing: [{ kind_id: 'kind_old', name: 'Operator licence disc' }],
            });
            const t = await mount(<TodayScreen driverId="driver_1" />);
            try {
                expect(testIDs(t)).toContain('home-attention-paper');
                expect(testIDs(t)).not.toContain('home-attention-paper-missing');
                expect(textOf(t)).toContain('MOT certificate ended');
            } finally {
                ReactTestRenderer.act(() => t.unmount());
            }
        });
    });
});
