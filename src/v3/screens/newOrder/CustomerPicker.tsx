/**
 * Who an order (or one of its waypoints) is for: one of the organisation's customers, or a
 * new one. Typing the name looks for customers already known by that name or number and
 * lists them under the field; tapping one picks them (their card, with Change). With nothing
 * typed, the driver's own recent customers are offered. Without signal, or when the
 * organisation keeps its customers from drivers, the fields make a new customer.
 *
 * Also the two small sheets of the new order that use it: a waypoint's own customer, and
 * which drop-off an item goes to.
 */
import { useEffect, useState } from 'react';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { useCustomerSearch } from '../../data/useCustomerSearch';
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
    return [c.name.trim(), c.phone.trim()].filter(Boolean).join(' · ') || c.email.trim();
}

export function CustomerPicker({ value, onChange, isOnline, testID = 'new-order-customer', t }: { value: DraftCustomer; onChange: (next: DraftCustomer) => void; isOnline: boolean; testID?: string; t: T }) {
    const theme = useTheme();
    const search = useCustomerSearch(value.name, isOnline && !value.id);

    if (value.id) {
        return (
            <XStack alignItems="center" gap={12} padding={14} borderRadius={16} borderWidth={1} borderColor="$primaryBorder" backgroundColor="$surface" testID={`${testID}-chosen`}>
                <YStack width={40} height={40} borderRadius={20} backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center">
                    <NewOrderIcon name="person" size={20} color={theme.primary?.val as string} />
                </YStack>
                <YStack flex={1} minWidth={0}>
                    <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                        {value.name}
                    </Body>
                    <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                        {[value.phone, value.email].filter(Boolean).join(' · ') || t('newOrder.customer.known')}
                    </Body>
                </YStack>
                <XStack height={36} paddingHorizontal={12} borderRadius={18} alignItems="center" borderWidth={1} borderColor="$border" onPress={() => onChange(NO_CUSTOMER)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('newOrder.customer.change')} testID={`${testID}-change`}>
                    <Body fontSize={13} lineHeight={17} fontWeight="800">
                        {t('newOrder.customer.change')}
                    </Body>
                </XStack>
            </XStack>
        );
    }

    const typed = value.name.trim();
    const matches = search.customers.slice(0, 4);
    return (
        <YStack gap={10}>
            <LabelledInput label={t('newOrder.customer.name')} value={value.name} onChangeText={(v) => onChange({ ...value, id: null, name: v })} testID={`${testID}-name`} />
            {matches.length ? (
                <YStack gap={6}>
                    <GroupLabel>{typed ? t('newOrder.customer.matches') : t('newOrder.customer.recent')}</GroupLabel>
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                        {matches.map((c, index) => (
                            <XStack key={c.id} minHeight={52} alignItems="center" gap={10} paddingHorizontal={14} paddingVertical={8} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" onPress={() => onChange({ id: c.id, name: c.name, phone: c.phone ?? '', email: c.email ?? '' })} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" accessibilityLabel={[c.name, c.phone].filter(Boolean).join(', ')} testID={`${testID}-match-${index}`}>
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
                                <Body fontSize={13} lineHeight={17} fontWeight="800" tone="brand">
                                    {t('newOrder.customer.pick')}
                                </Body>
                            </XStack>
                        ))}
                    </YStack>
                </YStack>
            ) : null}
            <LabelledInput label={t('newOrder.customer.phone')} value={value.phone} onChangeText={(v) => onChange({ ...value, id: null, phone: v })} keyboardType="phone-pad" autoCapitalize="none" testID={`${testID}-phone`} />
        </YStack>
    );
}

/** A waypoint's own customer: the order's customer (the default), or someone else. */
export function WaypointCustomerSheet({ visible, place, orderCustomer, value, isOnline, onSave, onClose, t }: { visible: boolean; place: DraftPlace | null; orderCustomer: DraftCustomer; value: DraftCustomer | null | undefined; isOnline: boolean; onSave: (customer: DraftCustomer | null) => void; onClose: () => void; t: T }) {
    const [own, setOwn] = useState(false);
    const [who, setWho] = useState<DraftCustomer>(NO_CUSTOMER);
    useEffect(() => {
        if (!visible) return;
        setOwn(hasCustomer(value));
        setWho(value ?? NO_CUSTOMER);
    }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
    const orders = customerLine(orderCustomer);
    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('newOrder.customer.atTitle', { place: placeTitle(place) })} t={t} testID="new-order-waypoint-customer">
            <YStack gap={12}>
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" accessibilityRole="radiogroup">
                    <Radio first on={!own} title={t('newOrder.customer.sameAsOrder')} line={orders || t('newOrder.customer.orderNone')} onPress={() => setOwn(false)} testID="new-order-waypoint-customer-same" />
                    <Radio on={own} title={t('newOrder.customer.someoneElse')} onPress={() => setOwn(true)} testID="new-order-waypoint-customer-own" />
                </YStack>
                {own ? <CustomerPicker value={who} onChange={setWho} isOnline={isOnline} testID="new-order-waypoint-customer" t={t} /> : null}
                <XStack>
                    <FootButton label={t('newOrder.customer.done')} onPress={() => onSave(own && hasCustomer(who) ? who : null)} off={own && !hasCustomer(who)} height={52} testID="new-order-waypoint-customer-done" />
                </XStack>
            </YStack>
        </FuelSheet>
    );
}

/** Which drop-off an item is delivered to. */
export function ItemDestinationSheet({ visible, itemName, stops, value, onPick, onClose, t }: { visible: boolean; itemName: string; stops: { key: string; place: DraftPlace; number: number; isLast: boolean }[]; value: string | null | undefined; onPick: (key: string | null) => void; onClose: () => void; t: T }) {
    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('newOrder.items.whereTitle', { name: itemName })} t={t} testID="new-order-item-where">
            <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" accessibilityRole="radiogroup">
                {stops.map((s, index) => {
                    const on = value ? value === s.key : s.isLast;
                    return <Radio key={s.key} first={index === 0} on={on} title={placeTitle(s.place)} line={s.isLast ? t('newOrder.items.lastDropoff', { number: s.number }) : t('newOrder.items.dropoffNumber', { number: s.number })} onPress={() => onPick(s.isLast ? null : s.key)} testID={`new-order-item-where-${index}`} />;
                })}
            </YStack>
        </FuelSheet>
    );
}

function Radio({ title, line, on, first, onPress, testID }: { title: string; line?: string; on: boolean; first?: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderTopWidth={first ? 0 : 1} borderColor="$border" onPress={onPress} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={testID}>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
            <YStack width={24} height={24} borderRadius={12} borderWidth={on ? 7 : 1.5} borderColor={on ? '$primary' : '$textMuted'} />
        </XStack>
    );
}
