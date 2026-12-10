/**
 * Countries and their calling codes, for the phone field's country picker.
 *
 * Each country can be found by its English name, its own name ("Deutschland",
 * "日本"), its name in the app's language, its two-letter code, the names
 * people commonly use for it ("UK", "USA", "UAE", "Holland"), or its calling
 * code with or without the `+`. Accents never matter: "cote" finds Côte d'Ivoire.
 */
import { countries, getEmojiFlag, type TCountryCode } from 'countries-list';

export interface Country {
    /** ISO 3166-1 alpha-2, upper case. */
    code: string;
    /** Calling code without the `+`. */
    dial: string;
    /** English name. */
    name: string;
    /** The country's own name for itself. */
    native: string;
    flag: string;
}

/** Names people type that are not the country's English or native name. */
const ALIASES: Record<string, string[]> = {
    US: ['USA', 'United States of America', 'America'],
    GB: ['UK', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales', 'Northern Ireland'],
    AE: ['UAE', 'Emirates', 'Dubai', 'Abu Dhabi'],
    NL: ['Holland'],
    CZ: ['Czech Republic', 'Czechia'],
    MM: ['Burma'],
    SZ: ['Swaziland', 'Eswatini'],
    TR: ['Türkiye', 'Turkiye'],
    CI: ['Ivory Coast'],
    CD: ['DRC', 'DR Congo', 'Congo Kinshasa'],
    CG: ['Congo Brazzaville'],
    KR: ['Korea', 'South Korea'],
    KP: ['North Korea'],
    RU: ['Russian Federation'],
    VN: ['Viet Nam'],
    LA: ['Laos'],
    SA: ['KSA', 'Saudi'],
    HK: ['Hong Kong SAR'],
    MO: ['Macao', 'Macau'],
    TW: ['Taiwan'],
    MK: ['Macedonia'],
    CV: ['Cabo Verde'],
    TL: ['East Timor'],
    VA: ['Holy See', 'Vatican'],
    PS: ['Palestinian Territories'],
};

/**
 * The country a shared calling code most often means: +44 is the United Kingdom
 * before Guernsey, Jersey or the Isle of Man; +1 the United States before Canada.
 */
const MAIN_FOR_DIAL: Record<string, string> = {
    '1': 'US',
    '7': 'RU',
    '39': 'IT',
    '44': 'GB',
    '47': 'NO',
    '61': 'AU',
    '212': 'MA',
    '262': 'RE',
    '290': 'SH',
    '358': 'FI',
    '590': 'GP',
    '599': 'CW',
};

/** Whether this country is what its calling code usually means. */
const isMain = (country: Country) => MAIN_FOR_DIAL[country.dial] === country.code;

export const COUNTRIES: Country[] = (Object.entries(countries) as [TCountryCode, (typeof countries)[TCountryCode]][])
    .filter(([, country]) => country.phone.length > 0)
    .map(([code, country]) => ({ code, dial: String(country.phone[0]), name: country.name, native: country.native, flag: getEmojiFlag(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

export const COUNTRY_BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

/**
 * Longest calling code first, so +1242 (Bahamas) is tried before +1; among
 * countries sharing a code, the one it usually means first.
 */
export const COUNTRIES_BY_DIAL_LENGTH = [...COUNTRIES].sort((a, b) => b.dial.length - a.dial.length || Number(isMain(b)) - Number(isMain(a)));

/** Lower case, without accents or punctuation, so "Côte d’Ivoire" and "cote divoire" meet. */
export function fold(text: string): string {
    let out = text.toLowerCase();
    try {
        out = out.normalize('NFD').replace(/[̀-ͯ]/g, '');
    } catch {
        // An engine without normalize still matches unaccented text.
    }
    return out.replace(/[’'`.,()-]/g, '').replace(/\s+/g, ' ').trim();
}

/** A country's name in `locale` ("Allemagne" in French), when the platform can say. */
export function localName(code: string, locale: string | undefined): string | undefined {
    if (!locale || locale.startsWith('en')) return undefined;
    try {
        const DisplayNames = (Intl as unknown as { DisplayNames?: new (locales: string[], options: { type: 'region' }) => { of: (code: string) => string | undefined } })
            .DisplayNames;
        if (!DisplayNames) return undefined;
        const name = new DisplayNames([locale], { type: 'region' }).of(code);
        return name && name !== code ? name : undefined;
    } catch {
        return undefined;
    }
}

/** Everything a country can be found by, folded. */
function searchTerms(country: Country, localised?: string): string[] {
    return [country.name, country.native, localised, ...(ALIASES[country.code] ?? [])].filter((term): term is string => !!term).map(fold);
}

/**
 * The countries matching `query`, best first: a calling code ("+44", "44", "1 242")
 * matches by its digits; anything else by name, best when the name starts with
 * it, then when a word in it does, then the two-letter code, then anywhere.
 */
export function searchCountries(list: Country[], query: string, names?: Map<string, string>): Country[] {
    const raw = query.trim();
    if (!raw) return list;

    const digits = raw.replace(/[\s+()-]/g, '');
    if (/^\d+$/.test(digits)) {
        return list
            .filter((country) => country.dial.startsWith(digits))
            .sort((a, b) => Number(b.dial === digits) - Number(a.dial === digits) || a.dial.length - b.dial.length || Number(isMain(b)) - Number(isMain(a)));
    }

    const q = fold(raw);
    if (!q) return list;
    const scored: { country: Country; score: number }[] = [];
    for (const country of list) {
        const terms = searchTerms(country, names?.get(country.code));
        let score = Infinity;
        for (const term of terms) {
            if (term === q) score = Math.min(score, -1);
            else if (term.startsWith(q)) score = Math.min(score, 0);
            else if (term.split(' ').some((word) => word.startsWith(q))) score = Math.min(score, 1);
            else if (term.includes(q)) score = Math.min(score, 3);
        }
        if (country.code.toLowerCase() === q) score = Math.min(score, q.length === 2 ? -1 : 2);
        if (score < Infinity) scored.push({ country, score });
    }
    return scored.sort((a, b) => a.score - b.score).map((entry) => entry.country);
}
