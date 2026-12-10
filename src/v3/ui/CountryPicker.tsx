/**
 * Choosing a country for a phone number.
 *
 * Drivers sign in from anywhere, so this has to be quick for every one of them:
 *
 *   - a native sheet (a page sheet on iOS that swipes down to close, full screen
 *     on Android), so scrolling the list and dismissing it are the platform's own;
 *   - search always at the top: by name in English, in the country's own
 *     language or in the app's, by the names people use ("UK", "UAE"), by the
 *     two-letter code, or by calling code with or without the `+`;
 *   - the driver's own country and the current choice first, as "Suggested";
 *   - every colour from the theme, so it reads the same in dark, light,
 *     sunlight and night.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, TextInput, View, type ListRenderItemInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from 'tamagui';
import { Body, Caption, Heading, Secondary } from './Text';
import { COUNTRIES, COUNTRY_BY_CODE, fold, localName, searchCountries, type Country } from './countries';
import { useTranslation } from '../i18n/useTranslation';
import { hitTarget, radius, space } from '../theme/tokens';

const ROW = 60;
const HEADER = 40;

type Item = { kind: 'header'; key: string; title: string } | { kind: 'country'; key: string; country: Country };

export interface CountryPickerProps {
    visible: boolean;
    /** ISO code of the country chosen now. */
    selected?: string;
    /** ISO code of the phone's own region, offered first. */
    suggested?: string;
    onSelect: (code: string) => void;
    onClose: () => void;
    testID?: string;
}

function SearchGlyph({ color }: { color: string }) {
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round">
            <Circle cx={11} cy={11} r={7} />
            <Path d="M20 20l-3.5-3.5" />
        </Svg>
    );
}

function ClearGlyph({ color, fill }: { color: string; fill: string }) {
    return (
        <Svg width={18} height={18} viewBox="0 0 24 24">
            <Circle cx={12} cy={12} r={10} fill={fill} />
            <Path d="M9 9l6 6M15 9l-6 6" stroke={color} strokeWidth={2} strokeLinecap="round" />
        </Svg>
    );
}

function CheckGlyph({ color }: { color: string }) {
    return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M5 12.5l4.5 4.5L19 7.5" />
        </Svg>
    );
}

const CountryRow = memo(function CountryRow({
    country,
    name,
    selected,
    onPress,
    colors,
}: {
    country: Country;
    name: string;
    selected: boolean;
    onPress: (code: string) => void;
    colors: { primary: string; border: string; pressed: string; selectedBg: string };
}) {
    // The country's own name beneath, when it reads differently: "Deutschland" under Germany.
    const native = fold(country.native) !== fold(name) ? country.native : undefined;
    return (
        <Pressable
            onPress={() => onPress(country.code)}
            style={({ pressed }) => [styles.row, { borderBottomColor: colors.border }, selected && { backgroundColor: colors.selectedBg }, pressed && { backgroundColor: colors.pressed }]}
            accessibilityRole="button"
            accessibilityLabel={`${name}, +${country.dial}`}
            accessibilityState={{ selected }}
            testID={`country-${country.code}`}
        >
            <Body fontSize={26} lineHeight={32} style={styles.flag}>
                {country.flag}
            </Body>
            <View style={styles.names}>
                <Body fontSize={16} fontWeight={selected ? '700' : '500'} numberOfLines={1}>
                    {name}
                </Body>
                {native ? (
                    <Caption numberOfLines={1} marginTop={1}>
                        {native}
                    </Caption>
                ) : null}
            </View>
            <Secondary fontSize={16} fontWeight="600" tabular style={styles.dial}>
                +{country.dial}
            </Secondary>
            <View style={styles.check}>{selected ? <CheckGlyph color={colors.primary} /> : null}</View>
        </Pressable>
    );
});

export function CountryPicker({ visible, selected, suggested, onSelect, onClose, testID = 'country-picker' }: CountryPickerProps) {
    const { t, locale } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const [query, setQuery] = useState('');
    const listRef = useRef<FlatList<Item>>(null);
    const pageSheet = Platform.OS === 'ios';

    const colors = useMemo(
        () => ({
            text: theme.textPrimary?.val as string,
            muted: theme.textMuted?.val as string,
            primary: theme.primary?.val as string,
            border: theme.border?.val as string,
            surface: theme.surface?.val as string,
            background: theme.background?.val as string,
            pressed: (theme.surfaceRaised?.val ?? theme.surface?.val) as string,
            selectedBg: theme.surface?.val as string,
        }),
        [theme]
    );

    // Names in the app's language, where the platform knows them, and the list in that language's order.
    const names = useMemo(() => {
        const map = new Map<string, string>();
        for (const country of COUNTRIES) {
            const local = localName(country.code, locale);
            if (local) map.set(country.code, local);
        }
        return map;
    }, [locale]);
    const nameOf = useCallback((country: Country) => names.get(country.code) ?? country.name, [names]);
    const ordered = useMemo(() => {
        if (!names.size) return COUNTRIES;
        return [...COUNTRIES].sort((a, b) => {
            try {
                return nameOf(a).localeCompare(nameOf(b), locale);
            } catch {
                return nameOf(a).localeCompare(nameOf(b));
            }
        });
    }, [names, nameOf, locale]);

    const items = useMemo<Item[]>(() => {
        if (query.trim()) {
            return searchCountries(ordered, query, names).map((country) => ({ kind: 'country', key: country.code, country }));
        }
        const first = [...new Set([selected, suggested].filter((code): code is string => !!code))]
            .map((code) => COUNTRY_BY_CODE.get(code.toUpperCase()))
            .filter((country): country is Country => !!country);
        const all: Item[] = ordered.map((country) => ({ kind: 'country', key: country.code, country }));
        if (!first.length) return all;
        return [
            { kind: 'header', key: 'h-suggested', title: t('ui.phone.suggested') },
            ...first.map((country): Item => ({ kind: 'country', key: `s-${country.code}`, country })),
            { kind: 'header', key: 'h-all', title: t('ui.phone.allCountries') },
            ...all,
        ];
    }, [query, ordered, names, selected, suggested, t]);

    // Fixed heights, so the list can jump anywhere without measuring.
    const offsets = useMemo(() => {
        let at = 0;
        return items.map((item) => {
            const length = item.kind === 'header' ? HEADER : ROW;
            const entry = { length, offset: at };
            at += length;
            return entry;
        });
    }, [items]);
    const getItemLayout = useCallback((_: unknown, index: number) => ({ ...offsets[index], index }), [offsets]);

    // Each opening starts fresh: no old search, back at the top.
    useEffect(() => {
        if (visible) {
            setQuery('');
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
        }
    }, [visible]);

    const choose = useCallback(
        (code: string) => {
            onSelect(code);
            onClose();
        },
        [onSelect, onClose]
    );

    const renderItem = useCallback(
        ({ item }: ListRenderItemInfo<Item>) =>
            item.kind === 'header' ? (
                <View style={styles.header}>
                    <Caption fontWeight="700" letterSpacing={0.6} textTransform="uppercase">
                        {item.title}
                    </Caption>
                </View>
            ) : (
                <CountryRow country={item.country} name={nameOf(item.country)} selected={item.country.code === selected} onPress={choose} colors={colors} />
            ),
        [nameOf, selected, choose, colors]
    );

    return (
        <Modal
            visible={visible}
            animationType="slide"
            presentationStyle={pageSheet ? 'pageSheet' : 'fullScreen'}
            onRequestClose={onClose}
            statusBarTranslucent={!pageSheet}
            testID={testID}
        >
            <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: pageSheet ? space[2] : insets.top + space[2] }]}>
                {pageSheet ? <View style={[styles.grabber, { backgroundColor: colors.border }]} /> : null}
                <View style={styles.titleRow}>
                    <Heading flex={1} numberOfLines={1}>
                        {t('ui.phone.countryTitle')}
                    </Heading>
                    <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" style={styles.close} testID={`${testID}-close`}>
                        <Body fontSize={16} fontWeight="600" tone="brand">
                            {t('common.close')}
                        </Body>
                    </Pressable>
                </View>

                <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <SearchGlyph color={colors.muted} />
                    <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder={t('ui.phone.countrySearch')}
                        placeholderTextColor={colors.muted}
                        style={[styles.searchInput, { color: colors.text }]}
                        autoCorrect={false}
                        autoCapitalize="none"
                        autoComplete="off"
                        returnKeyType="search"
                        clearButtonMode="never"
                        selectionColor={colors.primary}
                        accessibilityLabel={t('ui.phone.countrySearch')}
                        testID={`${testID}-search`}
                    />
                    {query ? (
                        <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('ui.phone.clearSearch')} testID={`${testID}-clear`}>
                            <ClearGlyph color={colors.background} fill={colors.muted} />
                        </Pressable>
                    ) : null}
                </View>

                <FlatList
                    ref={listRef}
                    data={items}
                    keyExtractor={(item) => item.key}
                    renderItem={renderItem}
                    getItemLayout={getItemLayout}
                    initialNumToRender={16}
                    maxToRenderPerBatch={24}
                    windowSize={11}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    contentContainerStyle={{ paddingBottom: insets.bottom + space[6] }}
                    ListEmptyComponent={
                        <View style={styles.empty} testID={`${testID}-empty`}>
                            <Body fontSize={16} fontWeight="600" textAlign="center">
                                {t('ui.phone.noMatch', { query: query.trim() })}
                            </Body>
                            <Secondary textAlign="center" marginTop={space[2]}>
                                {t('ui.phone.noMatchHint')}
                            </Secondary>
                        </View>
                    }
                    testID={`${testID}-list`}
                />
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, marginBottom: space[2] },
    titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space[4], minHeight: hitTarget.min, gap: space[3] },
    close: { minHeight: hitTarget.min, justifyContent: 'center' },
    search: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        marginHorizontal: space[4],
        marginTop: space[1],
        marginBottom: space[2],
        paddingHorizontal: space[3],
        height: 48,
        borderRadius: radius.compact + 2,
        borderWidth: 1,
    },
    searchInput: { flex: 1, fontSize: 16, paddingVertical: 0, height: '100%', textAlign: 'auto' },
    header: { height: HEADER, justifyContent: 'flex-end', paddingHorizontal: space[4], paddingBottom: space[1] },
    row: {
        height: ROW,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space[4],
        gap: space[3],
        borderBottomWidth: StyleSheet.hairlineWidth,
    },
    flag: { width: 34, textAlign: 'center' },
    names: { flex: 1, minWidth: 0 },
    dial: { minWidth: 56, textAlign: 'right' },
    check: { width: 20, alignItems: 'center' },
    empty: { paddingHorizontal: space[6], paddingTop: space[7], alignItems: 'center' },
});

export default CountryPicker;
