/**
 * Reading a fuel receipt: what the phone's text recognition saw, turned into
 * the figures a fill-up needs (design round 3, FuelScan and FuelCombinedStates).
 *
 * The rule is the mockups': nothing is guessed. A figure is taken only when a
 * line says what it is ("TOTAL £78.40", "52.30 L", "DIESEL"); anything that
 * cannot be told apart is left out, and the form marks it "Not read · type it".
 *
 * Tolerant of how receipts are printed: £, €, $, ¥ and the rest, or a code
 * ("EUR 78,40"); decimal commas ("78,40", "1.234,56") as well as points;
 * litres as "L", "Ltr", "Litres", and gallons as "gal" when the driver's units
 * are gallons; dates day-first or month-first by the phone's language, unless
 * the day gives it away.
 */

export type FuelTypeKey = 'diesel' | 'adblue' | 'petrol' | 'other';

export interface ReceiptReading {
    /** The amount paid, in major units ("78.40"). */
    total?: number;
    /** A currency code printed on the receipt, when one is (a symbol alone is not enough to tell $ apart). */
    currency?: string;
    volume?: number;
    fuelType?: FuelTypeKey;
    station?: string;
    /** When the receipt says the sale was, ISO 8601. */
    at?: string;
    /** Only the time was printed: the date is today's (or yesterday's, when the time is still to come). */
    timeOnly?: boolean;
}

/** The fields of a reading, in the order the scan screen shows them. */
export const READING_FIELDS = ['total', 'volume', 'fuelType', 'station', 'at'] as const;

const CURRENCY_CODES = ['GBP', 'EUR', 'USD', 'AUD', 'CAD', 'NZD', 'SGD', 'MYR', 'IDR', 'PHP', 'INR', 'ZAR', 'AED', 'SAR', 'QAR', 'KWD', 'JPY', 'CNY', 'HKD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'MXN', 'BRL', 'NGN', 'KES', 'GHS', 'MNT', 'THB', 'VND', 'KRW'];
const SYMBOL = /[£€$¥₹₩₦₱฿₫₮]|R\$|RM|Rp/;

const BRANDS = [
    'Shell',
    'BP',
    'Esso',
    'Texaco',
    'TotalEnergies',
    'Total',
    'Gulf',
    'Jet',
    'Murco',
    "Sainsbury's",
    'Sainsburys',
    'Tesco',
    'Asda',
    'Morrisons',
    'Applegreen',
    'Valero',
    'Chevron',
    'Exxon',
    'Mobil',
    'Sunoco',
    'Circle K',
    '7-Eleven',
    'Marathon',
    'Speedway',
    'Caltex',
    'Ampol',
    'Petronas',
    'Aral',
    'Agip',
    'Eni',
    'Repsol',
    'Cepsa',
    'Q8',
    'OMV',
    'Lukoil',
    'Costco',
    'Wawa',
    'Sheetz',
    'Pilot',
    'Flying J',
    "Love's",
    'Arco',
    'Phillips 66',
    'Conoco',
    'Citgo',
    'Puma',
    'Engen',
    'Sasol',
    'Indian Oil',
    'Pertamina',
    'Petron',
    'Sinopec',
    'Z Energy',
    'Ultramar',
    'Irving',
    'Husky',
    'Petro-Canada',
    'Ingo',
    'Preem',
    'Neste',
    'Orlen',
    'MOL',
    'Avia',
    'Elan',
    'Intermarché',
    'Carrefour',
    'Leclerc',
];

/** Words that mean a line is not the place's name. */
const NOT_A_NAME = /\b(receipt|welcome|tax|invoice|vat|reg|tel|phone|www|http|customer|copy|merchant|terminal|tid|mid|auth|date|time|pump|thank|card|sale|total)\b/i;

/* -- Numbers. ------------------------------------------------------------------- */

/** A number as printed, money or volume. */
const NUMBER = /\d{1,3}(?:[ .,'’]\d{3})+(?:[.,]\d{1,3})?|\d+(?:[.,]\d{1,3})?/g;

/**
 * "78.40", "78,40", "1,078.40", "1.078,40", "1 078,40". For money a single
 * separator followed by exactly three digits is a thousands mark ("1,078");
 * for a volume it is the decimal one ("45,123 L").
 */
export function parseNumber(raw: string, kind: 'money' | 'volume' = 'money'): number | undefined {
    const text = raw.trim().replace(/[’']/g, ' ');
    if (!/\d/.test(text)) return undefined;
    const lastDot = text.lastIndexOf('.');
    const lastComma = text.lastIndexOf(',');
    let normal: string;
    if (lastDot >= 0 && lastComma >= 0) {
        const decimal = lastDot > lastComma ? '.' : ',';
        const thousands = decimal === '.' ? ',' : '.';
        normal = text.split(thousands).join('').replace(/\s/g, '').replace(decimal, '.');
    } else {
        const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : '';
        const compact = text.replace(/\s(?=\d{3}\b)/g, '');
        if (!sep) normal = compact.replace(/\s/g, '');
        else {
            const parts = compact.split(sep);
            const tail = parts[parts.length - 1];
            const thousands = parts.length > 2 || (kind === 'money' && tail.length === 3);
            normal = thousands ? parts.join('') : `${parts.slice(0, -1).join('')}.${tail}`;
            normal = normal.replace(/\s/g, '');
        }
    }
    const n = Number(normal);
    return Number.isFinite(n) ? n : undefined;
}

function numbersIn(line: string, kind: 'money' | 'volume'): number[] {
    return (line.match(NUMBER) ?? []).map((token) => parseNumber(token, kind)).filter((n): n is number => n != null);
}

/** Money on a line: a number with two decimals (or by a currency mark). */
function moneyIn(line: string): number[] {
    const out: number[] = [];
    const tokens = line.match(NUMBER) ?? [];
    for (const token of tokens) {
        const decimals = token.match(/[.,](\d{1,3})$/)?.[1];
        const marked = SYMBOL.test(line) || CURRENCY_CODES.some((code) => line.toUpperCase().includes(code));
        if (decimals?.length === 2 || (marked && !decimals)) {
            const n = parseNumber(token, 'money');
            if (n != null && n > 0) out.push(n);
        }
    }
    return out;
}

/* -- The figures. ----------------------------------------------------------------- */

const TOTAL_STRONG = /\b(total|grand total|amount due|balance due|to pay|total due|summe|gesamt|totaal|montant|importe|totale|totalt|jumlah)\b/i;
const TOTAL_WEAK = /\b(amount|paid|sale|purchase|card|visa|mastercard|master card|amex|debit|credit|contactless|fuel sale)\b/i;
const NOT_TOTAL = /\b(sub ?total|vat|tax|gst|net|change|cash ?back|points|saving|discount|tendered|rounding|excl)\b/i;

function findTotal(lines: string[]): number | undefined {
    const look = (test: RegExp) => {
        for (let i = 0; i < lines.length; i += 1) {
            const line = lines[i];
            if (!test.test(line) || NOT_TOTAL.test(line)) continue;
            const here = moneyIn(line);
            if (here.length) return here[here.length - 1];
            // "TOTAL" alone, the figure on the line under it.
            const next = lines[i + 1];
            if (next && !/[a-z]{3,}/i.test(next.replace(SYMBOL, ''))) {
                const below = moneyIn(next);
                if (below.length) return below[below.length - 1];
            }
        }
        return undefined;
    };
    return look(TOTAL_STRONG) ?? look(TOTAL_WEAK);
}

function findCurrency(lines: string[]): string | undefined {
    const text = lines.join(' ').toUpperCase();
    return CURRENCY_CODES.find((code) => new RegExp(`\\b${code}\\b`).test(text));
}

function findVolume(lines: string[], gallons: boolean): number | undefined {
    const unit = gallons ? '(?:gal|gals|gallons?|usg)' : '(?:l|ltr|ltrs|lt|lts|litres?|liters?)';
    const after = new RegExp(`(\\d+(?:[.,]\\d{1,3})?)\\s*${unit}\\b`, 'i');
    const label = gallons ? /\b(gallons?|gal|volume|qty|quantity)\b/i : /\b(litres?|liters?|volume|qty|quantity|ltr|menge)\b/i;
    for (const line of lines) {
        const m = line.match(after);
        if (m) {
            const n = parseNumber(m[1], 'volume');
            // "@ 1.499 L" or "/1.499 L" would be a price; "1.499/L" never matches (the unit must follow the number).
            const before = line.slice(0, m.index ?? 0).trimEnd();
            if (n != null && n > 0 && !/[@/x×]$/i.test(before)) {
                if (n >= 1 && n < 2000) return n;
            }
        }
    }
    for (const line of lines) {
        if (!label.test(line) || /price|\/|@|per/i.test(line)) continue;
        const values = numbersIn(line, 'volume').filter((n) => n >= 1 && n < 2000);
        if (values.length) return values[0];
    }
    return undefined;
}

function findFuelType(lines: string[]): FuelTypeKey | undefined {
    const text = lines.join(' ');
    if (/\b(ad ?blue|def|diesel exhaust fluid|harnstoff)\b/i.test(text)) return 'adblue';
    if (/\b(diesel|derv|gasoil|gas oil|gazole|gasóleo|gasolio|solar|ulsd|v-power diesel|ultimate diesel)\b/i.test(text)) return 'diesel';
    if (/\b(unleaded|petrol|gasoline|benzin|super|e10|e5|sp95|sp98|regular|premium|essence|gasolina|benzina|v-power|ultimate|ron ?9[0-9])\b/i.test(text)) return 'petrol';
    if (/\b(lpg|autogas|cng|hvo)\b/i.test(text)) return 'other';
    return undefined;
}

const title = (text: string) =>
    text
        .toLowerCase()
        .replace(/(^|[\s\-/(])([a-zà-ÿ])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
        .replace(/\bBp\b/g, 'BP')
        .replace(/\bQ8\b/i, 'Q8')
        .replace(/\bOmv\b/g, 'OMV');

function findStation(lines: string[]): string | undefined {
    const top = lines.slice(0, 8);
    for (const line of top) {
        for (const brand of BRANDS) {
            const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const m = line.match(new RegExp(`\\b${escaped}\\b(.*)$`, 'i'));
            if (!m) continue;
            // "SHELL WAREHAM", "BP Poole Road": the brand and what follows it on the line, as words.
            const rest = (m[1] ?? '').replace(/[^A-Za-zÀ-ÿ' -]/g, ' ').replace(/\s+/g, ' ').trim();
            const place = rest && !NOT_A_NAME.test(rest) ? rest.split(' ').slice(0, 3).join(' ') : '';
            const name = brand.length <= 3 ? brand.toUpperCase() : title(brand);
            return [name === 'Sainsburys' ? "Sainsbury's" : name, place ? title(place) : ''].filter(Boolean).join(' ');
        }
    }
    // No known brand: the first line near the top that reads as a name.
    for (const line of lines.slice(0, 3)) {
        const words = line.replace(/[^A-Za-zÀ-ÿ'& -]/g, ' ').replace(/\s+/g, ' ').trim();
        if (words.length >= 3 && words.length <= 32 && !NOT_A_NAME.test(words) && words.replace(/[^A-Za-zÀ-ÿ]/g, '').length >= line.replace(/\s/g, '').length * 0.7) return title(words);
    }
    return undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Day first ("27/11/2026") everywhere but where the month comes first (the US, the Philippines). */
function dayFirstIn(locale: string): boolean {
    return !/^en[-_](us|ph)\b/i.test(locale);
}

function findWhen(lines: string[], now: Date, locale: string): { at?: string; timeOnly?: boolean } {
    const text = lines.join(' ');
    let y: number | undefined;
    let mo: number | undefined;
    let d: number | undefined;

    const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    const numeric = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/);
    const named = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?[\s-,]+(\d{2,4})\b/) ?? null;
    const namedUS = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/) ?? null;

    if (iso) {
        y = Number(iso[1]);
        mo = Number(iso[2]);
        d = Number(iso[3]);
    } else if (named && MONTHS.includes(named[2].slice(0, 3).toLowerCase())) {
        d = Number(named[1]);
        mo = MONTHS.indexOf(named[2].slice(0, 3).toLowerCase()) + 1;
        y = Number(named[3]);
    } else if (namedUS && MONTHS.includes(namedUS[1].slice(0, 3).toLowerCase())) {
        mo = MONTHS.indexOf(namedUS[1].slice(0, 3).toLowerCase()) + 1;
        d = Number(namedUS[2]);
        y = Number(namedUS[3]);
    } else if (numeric) {
        const a = Number(numeric[1]);
        const b = Number(numeric[2]);
        y = Number(numeric[3]);
        const dayFirst = a > 12 ? true : b > 12 ? false : dayFirstIn(locale);
        d = dayFirst ? a : b;
        mo = dayFirst ? b : a;
    }
    if (y != null && y < 100) y += 2000;

    const clock = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)(?::([0-5]\d))?\s*(am|pm|AM|PM)?\b/);
    let h: number | undefined;
    let mi: number | undefined;
    if (clock) {
        h = Number(clock[1]);
        mi = Number(clock[2]);
        const half = clock[4]?.toLowerCase();
        if (half === 'pm' && h < 12) h += 12;
        if (half === 'am' && h === 12) h = 0;
    }

    if (y != null && mo != null && d != null && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        const at = new Date(y, mo - 1, d, h ?? 12, mi ?? 0);
        const age = now.getTime() - at.getTime();
        // A receipt from the future, or from months ago, was misread.
        if (age > -36e5 * 24 && age < 36e5 * 24 * 62) return { at: at.toISOString() };
        return {};
    }
    if (h != null && mi != null) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, mi);
        if (at.getTime() - now.getTime() > 15 * 60 * 1000) at.setDate(at.getDate() - 1);
        return { at: at.toISOString(), timeOnly: true };
    }
    return {};
}

/** Everything that can be read off the receipt's lines. */
export function parseReceipt(lines: string[], options: { gallons?: boolean; now?: Date; locale?: string } = {}): ReceiptReading {
    const clean = lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const now = options.now ?? new Date();
    const when = findWhen(clean, now, options.locale ?? 'en-GB');
    const reading: ReceiptReading = {
        total: findTotal(clean),
        currency: findCurrency(clean),
        volume: findVolume(clean, !!options.gallons),
        fuelType: findFuelType(clean),
        station: findStation(clean),
        at: when.at,
        timeOnly: when.timeOnly,
    };
    // A "total" no bigger than the litres is the litres read twice, not money.
    if (reading.total != null && reading.volume != null && Math.abs(reading.total - reading.volume) < 0.001) delete reading.total;
    return reading;
}

/**
 * Two readings of the same receipt (the camera reads it again and again while
 * it is held still): what either found, the newer one where both did.
 */
export function mergeReadings(was: ReceiptReading, next: ReceiptReading): ReceiptReading {
    const out: ReceiptReading = { ...was };
    for (const key of Object.keys(next) as (keyof ReceiptReading)[]) {
        const value = next[key];
        if (value != null) (out as Record<string, unknown>)[key] = value;
    }
    return out;
}

/** How many of the five figures the reading has. */
export const readCount = (reading: ReceiptReading) => READING_FIELDS.filter((key) => reading[key] != null).length;
