/**
 * Choosing the currency of a fill-up. The driver's currency comes first (the default), then
 * the organisation's, the ones this driver has paid in before, then every other currency,
 * found by code or name. A driver abroad pays in the money of the pump.
 */
import { useMemo, useState } from 'react';
import { ScrollView, TextInput, useWindowDimensions } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { currentLocale } from '../../i18n';
import { useInk } from '../inspection/parts';
import { FuelSheet } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;

/** ISO 4217 codes in use: the list when the phone's Intl can't give one. */
const ISO_CODES =
    'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XOF XPF YER ZAR ZMW ZWL'.split(' ');

function allCodes(): string[] {
    try {
        const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
        const codes = fn ? fn('currency') : [];
        return codes.length ? codes : ISO_CODES;
    } catch {
        return ISO_CODES;
    }
}

/** "Singapore Dollar" in the driver's language, or the code when the phone can't name it. */
export function currencyName(code: string): string {
    try {
        const DN = (Intl as unknown as { DisplayNames?: new (l: string[], o: { type: string }) => { of: (c: string) => string | undefined } }).DisplayNames;
        if (DN) return new DN([currentLocale()], { type: 'currency' }).of(code) ?? code;
    } catch {
        // fall through
    }
    return code;
}

export interface CurrencySheetProps {
    visible: boolean;
    value: string;
    /** What fill-ups start in: the driver's currency. */
    defaultCurrency?: string | null;
    organizationCurrency?: string | null;
    recent: string[];
    onChoose: (code: string) => void;
    onClose: () => void;
    t: T;
}

export function CurrencySheet({ visible, value, defaultCurrency, organizationCurrency, recent, onChoose, onClose, t }: CurrencySheetProps) {
    const ink = useInk();
    const { height } = useWindowDimensions();
    const [query, setQuery] = useState('');
    const org = organizationCurrency?.toUpperCase() || null;

    const rows = useMemo(() => {
        const seen = new Set<string>();
        const out: { code: string; name: string; group: 'org' | 'recent' | 'all' }[] = [];
        const push = (code: string, group: 'org' | 'recent' | 'all') => {
            const c = code.toUpperCase();
            if (!c || seen.has(c)) return;
            seen.add(c);
            out.push({ code: c, name: currencyName(c), group });
        };
        if (defaultCurrency) push(defaultCurrency, defaultCurrency.toUpperCase() === org ? 'org' : 'recent');
        if (org) push(org, 'org');
        recent.forEach((c) => push(c, 'recent'));
        allCodes().forEach((c) => push(c, 'all'));
        const q = query.trim().toLowerCase();
        return q ? out.filter((r) => r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)) : out;
    }, [org, recent, query]);

    const close = () => {
        setQuery('');
        onClose();
    };

    return (
        <FuelSheet visible={visible} onClose={close} title={t('fuel.currency.title')} body={defaultCurrency ? t('fuel.currency.body', { code: defaultCurrency.toUpperCase() }) : undefined} t={t} testID="fuel-currency-sheet">
            <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={t('fuel.currency.search')}
                placeholderTextColor={ink('textMuted')}
                autoCorrect={false}
                autoCapitalize="none"
                style={{ height: 48, borderRadius: 14, borderWidth: 1, borderColor: ink('border'), paddingHorizontal: 14, fontSize: 16, color: ink('textPrimary') }}
                testID="fuel-currency-search"
            />
            <YStack maxHeight={Math.round(height * 0.5)} borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden">
                <ScrollView keyboardShouldPersistTaps="handled">
                    {rows.length ? (
                        rows.map((row, i) => (
                            <XStack
                                key={row.code}
                                alignItems="center"
                                gap={12}
                                minHeight={56}
                                paddingHorizontal={14}
                                borderTopWidth={i === 0 ? 0 : 1}
                                borderColor="$border"
                                onPress={() => {
                                    onChoose(row.code);
                                    close();
                                }}
                                pressStyle={{ backgroundColor: '$surfaceRaised' }}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: row.code === value.toUpperCase() }}
                                accessibilityLabel={`${row.name} ${row.code}`}
                                testID={`fuel-currency-${row.code}`}
                            >
                                <Body fontFamily="$mono" fontSize={15} lineHeight={20} fontWeight="700" width={44} flexShrink={0}>
                                    {row.code}
                                </Body>
                                <YStack flex={1} minWidth={0}>
                                    <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                                        {row.name}
                                    </Body>
                                    {row.group === 'org' ? (
                                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                            {t('fuel.currency.organisation')}
                                        </Body>
                                    ) : null}
                                </YStack>
                                <YStack width={24} height={24} borderRadius={12} flexShrink={0} borderWidth={row.code === value.toUpperCase() ? 7 : 1.5} borderColor={row.code === value.toUpperCase() ? '$primary' : '$textMuted'} />
                            </XStack>
                        ))
                    ) : (
                        <Body padding={14} fontSize={15} lineHeight={20} tone="secondary">
                            {t('fuel.currency.none')}
                        </Body>
                    )}
                </ScrollView>
            </YStack>
        </FuelSheet>
    );
}
