/**
 * v3 localisation.
 *
 * Built directly on i18n-js rather than reusing src/utils/localize.js: that
 * module imports `../utils`, which imports the **v2 tamagui.config**, so
 * pulling it into v3 would load a second Tamagui config.
 *
 * The translation catalogue itself is shared — `translations/en.json` — so v2
 * and v3 keys live in one file and a translator sees one job.
 *
 * Interpolation and pluralisation go through i18n-js, never string
 * concatenation: "1 stop" / "2 stops" is a plural rule and `%{count} of
 * %{total}` is interpolation. Concatenating those breaks every language whose
 * word order or plural categories differ from English.
 */
import { I18nManager } from 'react-native';
import I18n from 'i18n-js';
import en from '../../../translations/en.json';
import es from '../../../translations/es.json';
import fr from '../../../translations/fr.json';
import de from '../../../translations/de.json';
import ar from '../../../translations/ar.json';
import mn from '../../../translations/mn.json';
import zh from '../../../translations/zh.json';
import brandTranslations from '../generated/brand-translations';
import { pseudolocalize } from './pseudo';
import { DEFAULT_LOCALE, isRtlLocale, localeInfo } from './locales';

export * from './locales';
export * from './direction';
export { pseudolocalize, pseudolocalizeString } from './pseudo';

/**
 * Deep-merges a build's strings over a catalogue: a brand may replace any key or
 * add its own (by convention under `Brand.*`) without copying the file.
 */
export function mergeCatalogue(base: object, overrides: object): object {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [key, value] of Object.entries(overrides ?? {})) {
        const current = out[key];
        out[key] =
            value && typeof value === 'object' && !Array.isArray(value) && current && typeof current === 'object' && !Array.isArray(current)
                ? mergeCatalogue(current, value)
                : value;
    }
    return out;
}

/*
 * brand/translations/<locale>.json (linked by scripts/link-brand.js) merge over
 * the shipped catalogues; a locale the app doesn't ship is added as is, and is
 * offered once it is in LOCALES (locales.ts).
 */
const shipped: Record<string, object> = { en, es, fr, de, ar, mn, zh };
for (const [locale, strings] of Object.entries(brandTranslations)) {
    shipped[locale] = shipped[locale] ? mergeCatalogue(shipped[locale], strings) : strings;
}

export const catalogues: Record<string, object> = shipped;

/*
 * The pseudo-locales are built, not shipped: a development build gets them
 * for free and a release build never carries them. See locales.ts.
 */
if (typeof __DEV__ !== 'undefined' && __DEV__) {
    catalogues['en-XA'] = pseudolocalize(catalogues.en);
    catalogues['ar-XB'] = pseudolocalize(catalogues.en, { rtl: true });
}

I18n.fallbacks = true;
I18n.defaultLocale = DEFAULT_LOCALE;
I18n.locale = DEFAULT_LOCALE;
I18n.translations = catalogues;

/** Missing keys must be loud in dev and harmless in production. */
I18n.missingTranslation = (scope: string) => {
    if (__DEV__) {
        // eslint-disable-next-line no-console
        console.warn(`[i18n] missing key: ${scope}`);
    }
    return undefined as unknown as string;
};

export interface TranslateOptions {
    /** Drives plural selection. */
    count?: number;
    /** Used when the key is absent — never a hardcoded English literal in JSX. */
    defaultValue?: string;
    [key: string]: unknown;
}

/**
 * `t('ordersScreen.stopCount', { count: 2 })`
 * `t('ordersScreen.progress', { completed: 2, total: 7 })`
 */
export function t(key: string, options: TranslateOptions = {}): string {
    const { defaultValue, ...rest } = options;
    const result = I18n.t(key, rest);
    // i18n-js says a key is absent as "[missing "en.key" translation]"; a real
    // string may well contain the word "missing" ("Send the ones still missing").
    if (result === undefined || result === null || /^\[missing ".*" translation\]$/.test(String(result))) {
        return defaultValue ?? key;
    }
    return String(result);
}

/** The catalogue in use. */
export function catalogueLocale(): string {
    return I18n.locale || I18n.defaultLocale || 'en';
}

/** BCP-47 tag for Intl formatting (dates, numbers, currency). */
export function currentLocale(): string {
    const tag = catalogueLocale();
    return localeInfo(tag)?.intl ?? tag;
}

export function setLocale(locale: string): void {
    I18n.locale = locale;
}

/**
 * The device's languages, most preferred first, as BCP-47 tags.
 *
 * `react-native-localize` is native; under Jest, or on a platform where the
 * module has not linked, it throws rather than returning nothing. An empty
 * list means "no preference known", and the resolver falls back to English.
 */
export function deviceLanguageTags(): string[] {
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const localize = require('react-native-localize') as { getLocales?: () => { languageTag: string }[] };
        return (localize.getLocales?.() ?? []).map((l) => l.languageTag).filter(Boolean);
    } catch {
        return [];
    }
}

export interface ApplyLocaleResult {
    locale: string;
    /**
     * Direction is applied by React Native at launch, not at the moment it is
     * forced. When switching between an LTR and an RTL locale the app has to
     * be restarted for rows, chevrons and gestures to flip, and the caller
     * should say so rather than leave the driver looking at a half-flipped
     * screen.
     */
    needsRestart: boolean;
}

/**
 * Make `locale` current: the catalogue, and the layout direction it needs.
 * Idempotent — calling it with the current locale changes nothing.
 */
export function applyLocale(locale: string): ApplyLocaleResult {
    const target = localeInfo(locale) ? locale : DEFAULT_LOCALE;
    setLocale(target);

    const rtl = isRtlLocale(target);
    let needsRestart = false;
    if (I18nManager.isRTL !== rtl) {
        I18nManager.allowRTL(rtl);
        I18nManager.forceRTL(rtl);
        needsRestart = true;
    }
    return { locale: target, needsRestart };
}

export function availableLocales(): string[] {
    return Object.keys(catalogues);
}

/** Register a catalogue at runtime — used when a locale is lazily loaded. */
export function addCatalogue(locale: string, catalogue: object): void {
    catalogues[locale] = catalogue;
    I18n.translations = catalogues;
}

export default I18n;
