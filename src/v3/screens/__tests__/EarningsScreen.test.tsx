/**
 * Earnings: the period's total, pay and tips, the jobs by day and the next
 * payout, from the driver's earnings endpoint. Money is minor units end to end
 * and formatted once.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TamaguiProvider, Theme } from 'tamagui';
import config, { SCHEMES, type SchemeName } from '../../theme';
import { EarningsScreen } from '../EarningsScreen';
import { FleetbaseProvider, MutationQueue } from '../../api';
import { SyncProvider } from '../../shell';
import { clearV3 } from '../../api/storage';
import { periodStart, signedAmount } from '../../data/useWallet';

const balance = { balance: 128400, formatted_balance: '$1,284.00', currency: 'USD', status: 'active' };
const transactions = [
    { id: 'txn_1', type: 'earning', direction: 'credit', status: 'completed', amount: 4250, net_amount: 4250, currency: 'USD', description: 'Order FLE0636178718SG', created_at: '2026-09-08T14:40:00Z' },
    { id: 'txn_2', type: 'payout', direction: 'debit', status: 'pending', amount: 100000, net_amount: 100000, currency: 'USD', created_at: '2026-09-05T09:00:00Z', gateway_transaction_id: 'po_1Q2W3E4R5T6Y' },
];

let fetchMock: jest.Mock;

function mockApi(handlers: Record<string, unknown>) {
    fetchMock.mockImplementation((url: string) => {
        const u = String(url);
        const key = Object.keys(handlers).find((k) => u.includes(k));
        const body = key ? handlers[key] : [];
        if (body === 'fail') return Promise.reject(new TypeError('Network request failed'));
        return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve(body) });
    });
}

beforeEach(() => {
    clearV3();
    fetchMock = jest.fn();
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
    mockApi({ 'wallet/balance': balance, 'wallet/transactions': { data: transactions } });
});

async function mount(node: React.ReactNode, scheme: SchemeName = 'dark') {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
            <TamaguiProvider config={config} defaultTheme={scheme}>
                <Theme name={scheme}>
                    <SyncProvider>
                        <FleetbaseProvider host="https://x.test" queue={new MutationQueue()}>
                            {node}
                        </FleetbaseProvider>
                    </SyncProvider>
                </Theme>
            </TamaguiProvider>
        );
        await Promise.resolve();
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
const unmount = (t: ReactTestRenderer.ReactTestRenderer) => ReactTestRenderer.act(() => t.unmount());

describe('wallet helpers', () => {
    it('signs amounts by direction, in minor units', () => {
        expect(signedAmount(transactions[0] as never)).toBe(4250);
        expect(signedAmount(transactions[1] as never)).toBe(-100000);
        expect(signedAmount({ id: 'x', amount: 'nope' })).toBe(0);
    });

    it('starts the week on Monday and the month on the first', () => {
        const wed = new Date(2026, 8, 9); // Wednesday 9 Sep 2026
        expect(periodStart('week', wed)).toBe('2026-09-07');
        expect(periodStart('month', wed)).toBe('2026-09-01');
        expect(periodStart('all', wed)).toBeUndefined();
    });
});

const earnings = {
    visible: true,
    period: 'week',
    from: '2026-09-07',
    to: '2026-09-13',
    currency: 'USD',
    total: 12840,
    pay: 11840,
    tips: 1000,
    jobs_count: 2,
    cash_held: [{ amount: 2500, currency: 'USD' }],
    days: [
        {
            date: '2026-09-08',
            jobs: [
                { id: 'order_1', tracking_number: 'FLE0636178718SG', place: 'Harbour Road', finished_at: '2026-09-08T14:40:00Z', status: 'completed', currency: 'USD', pay: 4250, tip: 0, payment: 'card' },
                { id: 'order_2', tracking_number: 'FLE0636178719SG', place: 'Mill Lane', finished_at: '2026-09-08T16:10:00Z', status: 'not_delivered', currency: 'USD', pay: 1200, tip: 0 },
            ],
        },
    ],
    payout: { date: '2026-09-14', from: '2026-09-07', to: '2026-09-13', jobs: 2, amount: 12840, currency: 'USD', status: 'upcoming' },
};

describe('EarningsScreen', () => {
    beforeEach(() => mockApi({ 'drivers/driver_1/earnings': earnings, 'drivers/driver_1/cash': { orders: [] } }));

    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const t = await mount(<EarningsScreen driverId="driver_1" />, scheme);
        try {
            expect(testIDs(t)).toContain('earnings-screen');
        } finally {
            await unmount(t);
        }
    });

    it("reads the driver's earnings for the week and formats minor units once", async () => {
        const t = await mount(<EarningsScreen driverId="driver_1" />);
        try {
            const urls = fetchMock.mock.calls.map(([u]) => String(u));
            expect(urls.some((u) => u.includes('drivers/driver_1/earnings') && u.includes('period=week'))).toBe(true);
            expect(urls.every((u) => !u.includes('wallet/'))).toBe(true);
            const text = textOf(t);
            expect(text).toContain('$128.40');
            expect(text).toContain('$118.40');
            expect(text).toContain('$10.00');
            expect(text).toContain('$42.50');
            const ids = testIDs(t);
            expect(ids).toContain('earnings-day-2026-09-08');
            expect(ids).toContain('earnings-job-order_1');
            expect(ids).toContain('earnings-payout');
        } finally {
            await unmount(t);
        }
    });

    it('opens an order from its row', async () => {
        const onOpenOrder = jest.fn();
        const t = await mount(<EarningsScreen driverId="driver_1" onOpenOrder={onOpenOrder} />);
        try {
            await ReactTestRenderer.act(async () => {
                t.root.findAll((n) => n.props.testID === 'earnings-job-order_1' && typeof n.props.onPress === 'function')[0].props.onPress();
            });
            expect(onOpenOrder).toHaveBeenCalledWith('order_1');
        } finally {
            await unmount(t);
        }
    });

    it('is honest about an empty period', async () => {
        mockApi({ 'drivers/driver_1/earnings': { ...earnings, total: 0, pay: 0, tips: 0, jobs_count: 0, days: [], payout: null } });
        const t = await mount(<EarningsScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('earnings-empty');
        } finally {
            await unmount(t);
        }
    });

    it("says so when the organisation doesn't show drivers their pay", async () => {
        mockApi({ 'drivers/driver_1/earnings': { visible: false, cash_held: [] } });
        const t = await mount(<EarningsScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('earnings-hidden');
        } finally {
            await unmount(t);
        }
    });

    it('fails honestly when earnings are unreachable', async () => {
        mockApi({ 'drivers/driver_1/earnings': 'fail', 'drivers/driver_1/cash': 'fail' });
        const t = await mount(<EarningsScreen driverId="driver_1" />);
        try {
            expect(testIDs(t)).toContain('earnings-error');
        } finally {
            await unmount(t);
        }
    });
});
