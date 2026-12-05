import { createSampleServer, daysSince, requestKey, shiftDateString, shiftDates, shiftStoredValue, type SampleData } from '../sample';

const data: SampleData = {
    recordedAt: '2026-12-05T06:00:00.000Z',
    storage: {},
    responses: [
        { method: 'GET', url: '/v1/orders?limit=-1&active=1', status: 200, body: [{ id: 'order_1', scheduled_at: '2026-12-05T08:30:00.000000Z' }] },
        { method: 'GET', url: '/v1/orders?on=2026-12-05', status: 200, body: [{ id: 'order_2' }] },
        { method: 'GET', url: '/v1/drivers/driver_1', status: 200, body: { id: 'driver_1', online_since: '2026-12-05 07:45:00' } },
        { method: 'GET', url: '/v1/drivers/driver_1/day-summary?date=2026-12-04', status: 200, body: { day: 'yesterday' } },
        { method: 'GET', url: '/v1/drivers/driver_1/day-summary?date=2026-12-05', status: 200, body: { day: 'today' } },
    ],
};

describe('preview sample', () => {
    test('counts whole days from the recording', () => {
        expect(daysSince(data.recordedAt, new Date('2026-12-05T23:00:00Z'))).toBe(0);
        expect(daysSince(data.recordedAt, new Date('2027-01-02T01:00:00Z'))).toBe(28);
    });

    test('moves dates by whole days, keeping the time of day and the format', () => {
        expect(shiftDateString('2026-12-05T08:30:00.000000Z', 28)).toBe('2027-01-02T08:30:00.000000Z');
        expect(shiftDateString('2026-12-05 07:45:00', 1)).toBe('2026-12-06 07:45:00');
        expect(shiftDateString('2026-12-31', 1)).toBe('2027-01-01');
        expect(shiftDateString('FLE7066306271SG', 5)).toBe('FLE7066306271SG');
        expect(shiftDates({ a: ['2026-12-05'], n: 3 }, 2)).toEqual({ a: ['2026-12-07'], n: 3 });
        expect(shiftStoredValue('{"since":"2026-12-05 07:45:00"}', 1)).toBe('{"since":"2026-12-06 07:45:00"}');
    });

    test('matches a request whatever the order of its parameters', () => {
        expect(requestKey('get', '/v1/orders?b=2&a=1')).toBe(requestKey('GET', '/v1/orders?a=1&b=2'));
    });

    test('answers from the recording, by request then by path', () => {
        const answer = createSampleServer(data, new Date('2026-12-06T09:00:00Z'));
        expect(answer('GET', 'http://localhost/v1/orders?active=1&limit=-1')).toEqual({ status: 200, body: [{ id: 'order_1', scheduled_at: '2026-12-06T08:30:00.000000Z' }] });
        // Today's list is the recording day's, its date moved with the rest.
        expect(answer('GET', 'https://anywhere.test/v1/orders?on=2026-12-06')?.body).toEqual([{ id: 'order_2' }]);
        expect(answer('GET', 'https://anywhere.test/v1/drivers/driver_1/day-summary?date=2026-12-06')).toEqual({ status: 200, body: { day: 'today' } });
        expect(answer('GET', 'https://anywhere.test/v1/orders?active=1&limit=20')?.body).toEqual([{ id: 'order_1', scheduled_at: '2026-12-06T08:30:00.000000Z' }]);
        expect(answer('GET', 'https://anywhere.test/v1/drivers/driver_1')?.body).toEqual({ id: 'driver_1', online_since: '2026-12-06 07:45:00' });
        // A change succeeds and changes nothing.
        expect(answer('PUT', 'https://anywhere.test/v1/drivers/driver_1')).toEqual({ status: 200, body: { id: 'driver_1', online_since: '2026-12-06 07:45:00' } });
        expect(answer('GET', 'https://anywhere.test/v1/fuel-reports')?.status).toBe(404);
        // With no server address the app asks relative to the page.
        expect(answer('GET', 'http://apphelm.test/p/token/null/v1/drivers/driver_1')?.status).toBe(200);
        // Not the API: left to the network.
        expect(answer('GET', 'https://tile.openstreetmap.org/12/3/4.png')).toBeNull();
    });
});
