/**
 * Who an order is for, and who is at each of its waypoints (s260, idea B: one search,
 * people on the waypoints).
 *
 *   CustomerSearch   one search over the organisation's contacts and vendors (the driver's
 *                    recent customers before anything is typed), each marked Contact or
 *                    Vendor; the last row is always "New customer", which opens its own form.
 *   ChosenCustomer   the chosen one as a card with Change.
 *   CustomerScreen   full screen: a waypoint's own customer (the order's customer first), or
 *                    a new customer's form. New and existing never share a screen.
 *
 * Without signal, or when the organisation keeps its customers from drivers, the search
 * finds nothing and New customer still works.
 */
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { Skeleton } from '../../ui/Banner';
import { useCustomerSearch, type CustomerHit } from '../../data/useCustomerSearch';
import { Glyph } from '../jobs/parts';
import { FuelSheet } from '../fuel/parts';
import { FootButton, GroupLabel, LabelledInput, NewOrderIcon } from './parts';
import { hasCustomer, type DraftCustomer, type DraftPlace } from './model';

type T = (key: string, options?: Record<string, unknown>) => string;

export const NO_CUSTOMER: DraftCustomer = { id: null, name: '', phone: '', email: '' };

export function placeTitle(place: DraftPlace | null | undefined): string {
    if (!place) return '';
    return place.name ?? place.address ?? `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`;
}

export function customerLine(c?: DraftCustomer | null): string {
    if (!c) return '';
    return c.name.trim() || c.phone.trim() || c.email.trim();
}

function initials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '')).toUpperCase() || '?';
}

function Avatar({ name, icon }: { name?: string; icon?: 'plus' | 'person' }) {
    const theme = useTheme();
    return (
        <YStack width={36} height={36} borderRadius={18} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" flexShrink={0}>
            {icon ? (
                <NewOrderIcon name={icon} size={16} color={theme.primary?.val as string} strokeWidth={2.8} />
            ) : (
                <Body fontSize={13} lineHeight={16} fontWeight="800" tone="brand">
                    {initials(name ?? '')}
                </Body>
            )}
        </YStack>
    );
}

function KindBadge({ kind, t }: { kind?: 'contact' | 'vendor' | null; t: T }) {
    if (!kind) return null;
    const vendor = kind === 'vendor';
    return (
        <XStack height={20} paddingHorizontal={7} borderRadius={10} alignItems="center" backgroundColor={vendor ? '$warningFill' : '$infoFill'} flexShrink={0}>
            <Body fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} color={vendor ? '$warningText' : '$infoText'}>
                {(vendor ? t('newOrder.customer.vendor') : t('newOrder.customer.contact')).toUpperCase()}
            </Body>
        </XStack>
    );
}

export function hitToCustomer(c: CustomerHit): DraftCustomer {
    return { id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '', kind: c.kind };
}

/** The search box and its results; the last row is always New customer. */
export function CustomerSearch({ isOnline, onPick, onNew, testID, t }: { isOnline: boolean; onPick: (c: DraftCustomer) => void; onNew: (typed: string) => void; testID: string; t: T }) {
    const theme = useTheme();
    const [query, setQuery] = useState('');
    const search = useCustomerSearch(query, isOnline);
    const typed = query.trim();
    const rows = search.customers.slice(0, 6);
    return (
        <YStack gap={10}>
            <Field
                value={query}
                onChangeText={setQuery}
                placeholder={t('newOrder.customer.search')}
                autoCapitalize="words"
                leading={<Glyph name="search" size={18} color={theme.textSecondary?.val as string} />}
                testID={`${testID}-search`}
            />
            {!typed && rows.length ? <GroupLabel>{t('newOrder.customer.recent')}</GroupLabel> : null}
            <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                {search.isSearching && !rows.length ? (
                    <YStack padding={12} gap={8}>
                        <Skeleton height={36} borderRadius={10} />
                        <Skeleton height={36} borderRadius={10} />
                    </YStack>
                ) : (
                    rows.map((c, index) => (
                        <XStack key={c.id} minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" onPress={() => onPick(hitToCustomer(c))} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" accessibilityLabel={[c.name, c.kind === 'vendor' ? t('newOrder.customer.vendor') : null, c.phone].filter(Boolean).join(', ')} testID={`${testID}-match-${index}`}>
                            <Avatar name={c.name} />
                            <YStack flex={1} minWidth={0}>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                    {c.name}
                                </Body>
                                {c.phone || c.email ? (
                                    <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                                        {[c.phone, c.email].filter(Boolean).join(' · ')}
                                    </Body>
                                ) : null}
                            </YStack>
                            <KindBadge kind={c.kind} t={t} />
                        </XStack>
                    ))
                )}
                <XStack minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderTopWidth={rows.length || search.isSearching ? 1 : 0} borderColor="$border" onPress={() => onNew(typed)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" testID={`${testID}-new`}>
                    <Avatar icon="plus" />
                    <YStack flex={1} minWidth={0}>
                        <Body fontSize={15} lineHeight={20} fontWeight="800" tone="brand" numberOfLines={1}>
                            {typed ? t('newOrder.customer.newNamed', { name: typed }) : t('newOrder.customer.new')}
                        </Body>
                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                            {t('newOrder.customer.newLine')}
                        </Body>
                    </YStack>
                </XStack>
            </YStack>
            {typed && !search.isSearching && !rows.length ? (
                <Body fontSize={13} lineHeight={18} tone="secondary">
                    {isOnline ? t('newOrder.customer.noMatch') : t('newOrder.customer.needsSignal')}
                </Body>
            ) : null}
        </YStack>
    );
}

/** The chosen customer, with Change. */
export function ChosenCustomer({ value, onChange, testID, t }: { value: DraftCustomer; onChange: () => void; testID: string; t: T }) {
    return (
        <XStack alignItems="center" gap={12} minHeight={72} paddingHorizontal={14} paddingVertical={10} borderRadius={16} borderWidth={1} borderColor="$primaryBorder" backgroundColor="$surface" testID={`${testID}-chosen`}>
            <Avatar name={value.name || value.phone} />
            <YStack flex={1} minWidth={0}>
                <XStack alignItems="center" gap={8}>
                    <Body flexShrink={1} fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                        {value.name || value.phone || value.email}
                    </Body>
                    <KindBadge kind={value.id ? value.kind ?? 'contact' : null} t={t} />
                </XStack>
                <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                    {[value.name ? value.phone : null, value.email].filter(Boolean).join(' · ') || (value.id ? '' : t('newOrder.customer.isNew'))}
                </Body>
            </YStack>
            <XStack height={36} paddingHorizontal={12} borderRadius={18} alignItems="center" borderWidth={1} borderColor="$border" onPress={onChange} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('newOrder.customer.change')} testID={`${testID}-change`}>
                <Body fontSize={13} lineHeight={17} fontWeight="800">
                    {t('newOrder.customer.change')}
                </Body>
            </XStack>
        </XStack>
    );
}

/**
 * Full screen: choosing someone (for the order, or for one waypoint) or making a new
 * customer. A waypoint's screen offers the order's customer first.
 */
export function CustomerScreen({
    visible,
    title,
    sub,
    startNew,
    orderCustomer,
    isOnline,
    onPick,
    onClose,
    t,
}: {
    visible: boolean;
    title: string;
    sub?: string;
    /** Open on the new customer's form, with this name typed. */
    startNew?: string | null;
    /** For a waypoint: the order's customer, offered first ("Same as the order"). */
    orderCustomer?: DraftCustomer | null;
    isOnline: boolean;
    /** The customer chosen; null for "the order's customer". */
    onPick: (customer: DraftCustomer | null) => void;
    onClose: () => void;
    t: T;
}) {
    const insets = useSafeAreaInsets();
    const [stage, setStage] = useState<'search' | 'new'>('search');
    const [draft, setDraft] = useState<DraftCustomer>(NO_CUSTOMER);
    useEffect(() => {
        if (!visible) return;
        if (startNew != null) {
            setStage('new');
            setDraft({ ...NO_CUSTOMER, name: startNew });
        } else {
            setStage('search');
            setDraft(NO_CUSTOMER);
        }
    }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
    const back = () => (stage === 'new' && startNew == null ? setStage('search') : onClose());
    const ready = Boolean(draft.name.trim() && (draft.phone.trim() || draft.email.trim()));

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={back}>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <YStack flex={1} backgroundColor="$background" paddingTop={insets.top + 8}>
                    <XStack alignItems="center" gap={10} paddingHorizontal={16} paddingBottom={12}>
                        <XStack width={44} height={44} borderRadius={22} backgroundColor="$surface" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center" onPress={back} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={6} testID="customer-screen-back">
                            <Glyph name="chevronLeft" size={18} strokeWidth={2.8} />
                        </XStack>
                        <YStack flex={1} minWidth={0}>
                            <Body fontSize={20} lineHeight={26} fontWeight="800" numberOfLines={1} accessibilityRole="header">
                                {stage === 'new' ? t('newOrder.customer.newTitle') : title}
                            </Body>
                            {sub || stage === 'new' ? (
                                <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                    {stage === 'new' ? sub ?? title : sub}
                                </Body>
                            ) : null}
                        </YStack>
                    </XStack>
                    {stage === 'search' ? (
                        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: Math.max(insets.bottom, 16) + 16, gap: 12 }} keyboardShouldPersistTaps="handled">
                            {orderCustomer !== undefined ? (
                                <XStack minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" onPress={() => onPick(null)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" testID="customer-screen-same">
                                    <Avatar icon="person" />
                                    <YStack flex={1} minWidth={0}>
                                        <Body fontSize={15} lineHeight={20} fontWeight="800">
                                            {t('newOrder.customer.sameAsOrder')}
                                        </Body>
                                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                            {customerLine(orderCustomer) || t('newOrder.customer.orderNone')}
                                        </Body>
                                    </YStack>
                                </XStack>
                            ) : null}
                            <CustomerSearch
                                isOnline={isOnline}
                                onPick={onPick}
                                onNew={(typed) => {
                                    setDraft({ ...NO_CUSTOMER, name: typed });
                                    setStage('new');
                                }}
                                testID="customer-screen"
                                t={t}
                            />
                        </ScrollView>
                    ) : (
                        <YStack flex={1} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={12}>
                            <LabelledInput label={t('newOrder.customer.name')} value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} testID="customer-new-name" />
                            <LabelledInput label={t('newOrder.customer.phone')} value={draft.phone} onChangeText={(v) => setDraft({ ...draft, phone: v })} keyboardType="phone-pad" autoCapitalize="none" testID="customer-new-phone" />
                            <LabelledInput label={t('newOrder.customer.email')} value={draft.email} onChangeText={(v) => setDraft({ ...draft, email: v })} keyboardType="email-address" autoCapitalize="none" testID="customer-new-email" />
                            <Body fontSize={13} lineHeight={18} tone="secondary">
                                {t('newOrder.customer.newNote')}
                            </Body>
                            <XStack marginTop="auto">
                                <FootButton label={draft.name.trim() ? t('newOrder.customer.addNamed', { name: draft.name.trim() }) : t('newOrder.customer.add')} onPress={() => ready && onPick({ ...draft, id: null })} off={!ready} height={56} testID="customer-new-add" />
                            </XStack>
                        </YStack>
                    )}
                </YStack>
            </KeyboardAvoidingView>
        </Modal>
    );
}

/** Which drop-off an item is delivered to. */
export function ItemDestinationSheet({ visible, itemName, stops, value, onPick, onClose, t }: { visible: boolean; itemName: string; stops: { key: string; place: DraftPlace; number: number; isLast: boolean }[]; value: string | null | undefined; onPick: (key: string | null) => void; onClose: () => void; t: T }) {
    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('newOrder.items.whereTitle', { name: itemName })} t={t} testID="new-order-item-where">
            <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" accessibilityRole="radiogroup">
                {stops.map((s, index) => {
                    const on = value ? value === s.key : s.isLast;
                    return (
                        <XStack key={s.key} minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" onPress={() => onPick(s.isLast ? null : s.key)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`new-order-item-where-${index}`}>
                            <YStack flex={1} minWidth={0}>
                                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                    {placeTitle(s.place)}
                                </Body>
                                <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                    {s.isLast ? t('newOrder.items.lastDropoff', { number: s.number }) : t('newOrder.items.dropoffNumber', { number: s.number })}
                                </Body>
                            </YStack>
                            <YStack width={24} height={24} borderRadius={12} borderWidth={on ? 7 : 1.5} borderColor={on ? '$primary' : '$textMuted'} />
                        </XStack>
                    );
                })}
            </YStack>
        </FuelSheet>
    );
}

export { hasCustomer };
