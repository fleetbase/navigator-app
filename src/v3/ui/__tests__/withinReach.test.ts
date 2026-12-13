import { FAR_M, withinReach } from '../coveredMap';

jest.mock('react-native-maps', () => ({}));

const singapore = { latitude: 1.3, longitude: 103.85 };
const changi = { latitude: 1.36, longitude: 103.99 };
const johorBahru = { latitude: 1.46, longitude: 103.76 };
const ulaanbaatar = { latitude: 47.92, longitude: 106.92 };

describe('withinReach', () => {
    it('keeps points near a waypoint and drops a driver in another country', () => {
        expect(withinReach([changi, johorBahru, ulaanbaatar], [singapore])).toEqual([changi, johorBahru]);
    });

    it('keeps a point near any one of several waypoints', () => {
        expect(withinReach([ulaanbaatar], [singapore, { latitude: 47.5, longitude: 106.5 }])).toEqual([ulaanbaatar]);
    });

    it('keeps everything when there are no waypoints to measure from', () => {
        expect(withinReach([ulaanbaatar], [])).toEqual([ulaanbaatar]);
    });

    it('reaches about a region, not a continent', () => {
        expect(FAR_M).toBe(150_000);
    });
});
