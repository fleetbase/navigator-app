import { COUNTRIES, fold, searchCountries } from '../countries';
import { splitPhone } from '../PhoneField';

const codes = (query: string) => searchCountries(COUNTRIES, query).map((country) => country.code);

describe('country search', () => {
    it('finds a country by the start of its name, first', () => {
        expect(codes('germ')[0]).toBe('DE');
        expect(codes('Singa')[0]).toBe('SG');
    });

    it('finds a country by its own name and ignores accents', () => {
        expect(codes('deutschland')).toContain('DE');
        expect(codes('cote')).toContain('CI');
        expect(fold('Côte d’Ivoire')).toBe('cote divoire');
    });

    it('finds a country by the names people use', () => {
        expect(codes('uk')[0]).toBe('GB');
        expect(codes('USA')[0]).toBe('US');
        expect(codes('uae')[0]).toBe('AE');
        expect(codes('holland')).toContain('NL');
    });

    it('finds a country by its calling code, with or without the plus', () => {
        expect(codes('+44')[0]).toBe('GB');
        expect(codes('65')[0]).toBe('SG');
        expect(codes('1 242')).toEqual(['BS']);
        // A code shared by several countries lists every one, exact matches first.
        expect(codes('+1').slice(0, 3)).toEqual(expect.arrayContaining(['CA', 'US']));
    });

    it('reads a pasted number as the country its code usually means', () => {
        expect(splitPhone('+447700900123').country?.code).toBe('GB');
        expect(splitPhone('+12025550100').country?.code).toBe('US');
        expect(splitPhone('+61412345678').country?.code).toBe('AU');
    });

    it('returns everything for an empty search and nothing for nonsense', () => {
        expect(searchCountries(COUNTRIES, '   ')).toHaveLength(COUNTRIES.length);
        expect(codes('zzzzqq')).toEqual([]);
    });

    it('has a flag and a calling code for every country', () => {
        expect(COUNTRIES.length).toBeGreaterThan(200);
        for (const country of COUNTRIES) {
            expect(country.dial).toMatch(/^\d+$/);
            expect(country.flag.length).toBeGreaterThan(0);
        }
    });
});
