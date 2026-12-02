/**
 * The five steps of a new order (s222 idea B): one big question each, thumb-sized answers.
 *
 *   Type       the organisation's order types (the first is the default), what each asks
 *              at the door, and the type's own fields (required ones say so, s227 D)
 *   Waypoints  pickup first, the last drop-off is the order's, drag to reorder, Best order,
 *              the road distance and time
 *   Items      scanned or added by name, each with a count and, with several drop-offs, the
 *              drop-off it goes to; optional
 *   Customer   one of the organisation's customers or a new one; with several waypoints, any
 *              waypoint's own customer; the tracking text, cash on delivery held to the limit (s227 E)
 *   When       now, later today, another day (s227 F); how it joins today; what is left to fill
 */
import { useState } from 'react';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { formatDay, formatDuration, formatMeters, formatMoney } from '../../format';
import { WaypointList } from './WaypointList';
import { CheckRow, Chip, DashedAdd, FactCard, FootButton, GroupLabel, LabelledInput, NewOrderIcon, Note, Question, Segments, StateCard } from './parts';
import { ChosenCustomer, CustomerSearch, NO_CUSTOMER, customerLine, placeTitle } from './CustomerPicker';
import { hasCustomer, laterTimes, minorOf, missingFieldsOf, nextDays, proofsOf, roleOf, WINDOWS, type DraftPlace, type Join, type NewOrderDraft, type OrderType, type ProofKind, type When } from './model';
import type { RoutePreview } from './useNewOrder';

type T = (key: string, options?: Record<string, unknown>) => string;

export function proofLine(kinds: ProofKind[], t: T): string {
    if (!kinds.length) return t('newOrder.type.noProof');
    const names = kinds.map((k) => t(`newOrder.type.proof.${k}`));
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ${t('newOrder.type.and')} ${names[names.length - 1]}`;
}

/* -- Type ----------------------------------------------------------------------------------- */

export function TypeStep({
    draft,
    types,
    isLoading,
    failed,
    onRetry,
    showNeeded,
    onPick,
    onField,
    otherDrafts,
    onOpenDraft,
    t,
}: {
    draft: NewOrderDraft;
    types: OrderType[];
    isLoading: boolean;
    failed: boolean;
    onRetry: () => void;
    showNeeded: boolean;
    onPick: (type: OrderType) => void;
    onField: (name: string, value: string) => void;
    otherDrafts: NewOrderDraft[];
    onOpenDraft: (draft: NewOrderDraft) => void;
    t: T;
}) {
    const type = types.find((x) => x.id === draft.typeId) ?? types[0];
    const missing = missingFieldsOf(draft, type);
    return (
        <YStack gap={14}>
            <Question>{t('newOrder.type.question')}</Question>
            {isLoading ? (
                <Note>{t('newOrder.type.loading')}</Note>
            ) : failed && !types.length ? (
                <YStack gap={10}>
                    <Note>{t('newOrder.type.failed')}</Note>
                    <XStack>
                        <FootButton kind="secondary" label={t('common.tryAgain')} onPress={onRetry} height={52} />
                    </XStack>
                </YStack>
            ) : (
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden" accessibilityRole="radiogroup">
                    {types.map((x, index) => {
                        const on = x.id === type?.id;
                        return (
                            <XStack key={x.id} minHeight={60} alignItems="center" gap={12} paddingHorizontal={14} paddingVertical={8} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" onPress={() => onPick(x)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="radio" accessibilityState={{ selected: on }} testID={`new-order-type-${index}`}>
                                <YStack flex={1} minWidth={0}>
                                    <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                                        {x.name ?? x.key ?? x.id}
                                    </Body>
                                    <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                        {t('newOrder.type.atTheDoor', { proof: proofLine(proofsOf(x), t) })}
                                    </Body>
                                </YStack>
                                <YStack width={24} height={24} borderRadius={12} borderWidth={on ? 7 : 1.5} borderColor={on ? '$primary' : '$textMuted'} />
                            </XStack>
                        );
                    })}
                </YStack>
            )}

            {type?.custom_fields?.length ? (
                <YStack gap={10}>
                    <Note>{t('newOrder.type.asks', { type: type.name ?? '' })}</Note>
                    {type.custom_fields.map((field) => {
                        const needed = showNeeded && missing.some((m) => m.name === field.name);
                        return (
                            <YStack key={field.name} gap={4}>
                                <LabelledInput
                                    label={field.required ? t('newOrder.type.requiredBy', { label: field.label || field.name, type: type.name ?? '' }) : field.label || field.name}
                                    value={draft.fields[field.name] ?? ''}
                                    onChangeText={(v) => onField(field.name, v)}
                                    needed={needed}
                                    autoCapitalize="sentences"
                                    testID={`new-order-field-${field.name}`}
                                />
                                {needed ? <Note tone="danger">{t('newOrder.type.needed')}</Note> : null}
                            </YStack>
                        );
                    })}
                    <Note>{t('newOrder.type.proofNote')}</Note>
                </YStack>
            ) : null}

            {otherDrafts.length ? (
                <YStack gap={8} marginTop={6}>
                    <GroupLabel>{t('newOrder.drafts.title')}</GroupLabel>
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                        {otherDrafts.map((d, index) => {
                            const last = [...d.waypoints].reverse().find(Boolean);
                            return (
                                <XStack key={d.id} minHeight={52} alignItems="center" gap={10} paddingHorizontal={14} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" onPress={() => onOpenDraft(d)} pressStyle={{ backgroundColor: '$surfaceRaised' }} accessibilityRole="button" testID={`new-order-draft-${index}`}>
                                    <Body flex={1} fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={1}>
                                        {last?.name ?? last?.address ?? d.customer.name ?? t('newOrder.drafts.untitled')}
                                    </Body>
                                    <Body fontSize={13} lineHeight={17} tone="secondary">
                                        {d.queueId ? t('newOrder.drafts.waiting') : t('newOrder.drafts.open')}
                                    </Body>
                                </XStack>
                            );
                        })}
                    </YStack>
                </YStack>
            ) : null}
        </YStack>
    );
}

/* -- Waypoints ------------------------------------------------------------------------------ */

export function WaypointsStep({
    draft,
    preview,
    units,
    canBestOrder,
    isSolving,
    onMove,
    onOpen,
    onAdd,
    onBestOrder,
    onDragging,
    t,
}: {
    draft: NewOrderDraft;
    preview: RoutePreview | null;
    units: 'metric' | 'imperial';
    canBestOrder: boolean;
    isSolving: boolean;
    onMove: (from: number, to: number) => void;
    onOpen: (index: number) => void;
    onAdd: () => void;
    onBestOrder: () => void;
    onDragging: (on: boolean) => void;
    t: T;
}) {
    const theme = useTheme();
    const line = preview
        ? preview.measured === 'road'
            ? preview.durationS != null
                ? t('newOrder.waypoints.road', { distance: formatMeters(preview.distanceM, units), time: formatDuration(preview.durationS) })
                : t('newOrder.waypoints.roadNoTime', { distance: formatMeters(preview.distanceM, units) })
            : t('newOrder.waypoints.straight', { distance: formatMeters(preview.distanceM, units) })
        : t('newOrder.waypoints.noDistance');
    return (
        <YStack gap={14}>
            <Question>{t('newOrder.waypoints.question')}</Question>
            <YStack gap={8}>
                <WaypointList waypoints={draft.waypoints} onMove={onMove} onOpen={onOpen} onDragging={onDragging} t={t} />
                <DashedAdd label={t('newOrder.waypoints.add')} onPress={onAdd} testID="new-order-add-waypoint" />
            </YStack>
            <XStack alignItems="center" gap={10} padding={12} borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="new-order-route-line">
                <NewOrderIcon name="route" size={18} color={theme.primary?.val as string} strokeWidth={2.6} />
                <Body flex={1} fontSize={14} lineHeight={19} tabular tone="secondary">
                    {line}
                </Body>
                {canBestOrder ? (
                    <XStack height={36} paddingHorizontal={12} borderRadius={18} alignItems="center" borderWidth={1} borderColor="$primaryBorder" opacity={isSolving ? 0.6 : 1} onPress={isSolving ? undefined : onBestOrder} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityState={{ busy: isSolving }} testID="new-order-best-order">
                        <Body fontSize={13} lineHeight={17} fontWeight="800" tone="brand">
                            {t('newOrder.waypoints.bestOrder')}
                        </Body>
                    </XStack>
                ) : null}
            </XStack>
        </YStack>
    );
}

/* -- Items ---------------------------------------------------------------------------------- */

/** The order's drop-offs that have a place, numbered as the list shows them; the last is the order's own. */
export function dropoffsOf(draft: NewOrderDraft): { key: string; place: DraftPlace; number: number; isLast: boolean }[] {
    const last = draft.waypoints.length - 1;
    return draft.waypoints
        .map((place, index) => ({ place, index }))
        .filter((x): x is { place: DraftPlace; index: number } => Boolean(x.place) && x.index > 0 && roleOf(draft.waypoints, x.index) === 'dropoff')
        .map(({ place, index }) => ({ key: place.key ?? `#${index}`, place, number: index + 1, isLast: index === last }));
}

export function ItemsStep({ draft, onScan, onAdd, onQuantity, onWhere, t }: { draft: NewOrderDraft; onScan: () => void; onAdd: (name: string) => void; onQuantity: (key: string, quantity: number) => void; onWhere: (key: string) => void; t: T }) {
    const theme = useTheme();
    // With more than one drop-off, each item says which one it goes to (the order's own by default).
    const dropoffs = dropoffsOf(draft);
    const whereOf = (to?: string | null) => {
        const stop = (to && dropoffs.find((d) => d.key === to)) || dropoffs[dropoffs.length - 1];
        return stop ? t('newOrder.items.goesTo', { number: stop.number, place: placeTitle(stop.place) }) : '';
    };
    const [typing, setTyping] = useState(false);
    const [name, setName] = useState('');
    const add = () => {
        if (!name.trim()) return;
        onAdd(name.trim());
        setName('');
    };
    return (
        <YStack gap={14}>
            <Question>{t('newOrder.items.question')}</Question>
            {draft.items.length ? (
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                    {draft.items.map((item, index) => (
                        <XStack key={item.key} minHeight={56} alignItems="center" gap={10} paddingHorizontal={14} paddingVertical={dropoffs.length > 1 ? 8 : 0} borderTopWidth={index === 0 ? 0 : 1} borderColor="$border" testID={`new-order-item-${index}`}>
                            <YStack flex={1} minWidth={0} gap={2}>
                                <Body fontSize={15} lineHeight={20} fontWeight={item.code && item.name === item.code ? '600' : '800'} fontFamily={item.code && item.name === item.code ? '$mono' : undefined} numberOfLines={1}>
                                    {item.name}
                                </Body>
                                {dropoffs.length > 1 ? (
                                    <XStack alignSelf="flex-start" alignItems="center" gap={4} minHeight={28} onPress={() => onWhere(item.key)} pressStyle={{ opacity: 0.6 }} hitSlop={6} accessibilityRole="button" accessibilityLabel={t('newOrder.items.changeWhere', { name: item.name, where: whereOf(item.to) })} testID={`new-order-item-where-open-${index}`}>
                                        <NewOrderIcon name="pin" size={14} color={theme.primary?.val as string} strokeWidth={2.4} />
                                        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="brand" numberOfLines={1}>
                                            {whereOf(item.to)}
                                        </Body>
                                    </XStack>
                                ) : null}
                            </YStack>
                            <Stepper label={t('newOrder.items.less', { name: item.name })} icon="minus" onPress={() => onQuantity(item.key, item.quantity - 1)} color={theme.textPrimary?.val as string} />
                            <Body width={34} textAlign="center" fontSize={15} lineHeight={20} fontWeight="800" tabular>
                                {`× ${item.quantity}`}
                            </Body>
                            <Stepper label={t('newOrder.items.more', { name: item.name })} icon="plus" onPress={() => onQuantity(item.key, item.quantity + 1)} color={theme.textPrimary?.val as string} />
                        </XStack>
                    ))}
                </YStack>
            ) : (
                <Note>{t('newOrder.items.none')}</Note>
            )}
            {typing ? (
                <XStack gap={8} alignItems="center">
                    <YStack flex={1}>
                        <Field value={name} onChangeText={setName} placeholder={t('newOrder.items.namePlaceholder')} autoCapitalize="sentences" testID="new-order-item-name" />
                    </YStack>
                    <FootButton label={t('newOrder.items.add')} onPress={add} width={88} height={48} off={!name.trim()} testID="new-order-item-add" />
                </XStack>
            ) : null}
            <XStack gap={8}>
                <ItemButton icon="scan" label={t('newOrder.items.scan')} onPress={onScan} testID="new-order-item-scan-open" />
                <ItemButton icon="plus" label={t('newOrder.items.type')} onPress={() => setTyping(true)} testID="new-order-item-type" />
            </XStack>
        </YStack>
    );
}

function Stepper({ label, icon, onPress, color }: { label: string; icon: 'plus' | 'minus'; onPress: () => void; color: string }) {
    return (
        <YStack width={36} height={36} borderRadius={18} alignItems="center" justifyContent="center" borderWidth={1} borderColor="$border" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label}>
            <NewOrderIcon name={icon} size={16} color={color} strokeWidth={2.6} />
        </YStack>
    );
}

function ItemButton({ icon, label, onPress, testID }: { icon?: 'scan' | 'plus'; label: string; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack flex={1} height={52} borderRadius={14} alignItems="center" justifyContent="center" gap={8} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$textMuted" onPress={onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
            {icon ? <NewOrderIcon name={icon} size={18} color={theme.textPrimary?.val as string} /> : null}
            <Body fontSize={15} lineHeight={20} fontWeight="800">
                {label}
            </Body>
        </XStack>
    );
}

/* -- Customer ------------------------------------------------------------------------------- */

export function CustomerStep({
    draft,
    onChange,
    isOnline,
    onOpenCustomer,
    trackingText,
    allowCod,
    codLimit,
    currency,
    serverCashLimit,
    t,
}: {
    draft: NewOrderDraft;
    onChange: (patch: Partial<NewOrderDraft>) => void;
    isOnline: boolean;
    /** Opens the full-screen customer screen: for the order (on its new customer's form) or for one waypoint. */
    onOpenCustomer: (target: 'order' | number, typed?: string) => void;
    trackingText: boolean;
    allowCod: boolean;
    codLimit: number | null;
    currency: string;
    serverCashLimit?: number | null;
    t: T;
}) {
    const amount = draft.cod ? minorOf(draft.codAmount, currency) : null;
    const limit = serverCashLimit ?? codLimit;
    const over = amount != null && limit != null && amount > limit;
    const theme = useTheme();
    // Every waypoint shows who is there: the order's customer until another is chosen.
    const filled = draft.waypoints.map((place, index) => ({ place, index })).filter((x): x is { place: DraftPlace; index: number } => Boolean(x.place));
    return (
        <YStack gap={14}>
            <Question>{t('newOrder.customer.question')}</Question>
            {hasCustomer(draft.customer) ? (
                <ChosenCustomer value={draft.customer} onChange={() => onChange({ customer: NO_CUSTOMER })} testID="new-order-customer" t={t} />
            ) : (
                <CustomerSearch isOnline={isOnline} onPick={(customer) => onChange({ customer })} onNew={(typed) => onOpenCustomer('order', typed)} testID="new-order-customer" t={t} />
            )}
            {filled.length >= 2 ? (
                <YStack gap={8}>
                    <GroupLabel>{t('newOrder.customer.atWaypoints')}</GroupLabel>
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                        {filled.map(({ place, index }, row) => {
                            const own = hasCustomer(place.customer);
                            const role = roleOf(draft.waypoints, index);
                            const last = index === draft.waypoints.length - 1;
                            const who = own ? customerLine(place.customer) : customerLine(draft.customer) || t('newOrder.customer.sameAsOrder');
                            return (
                                <XStack key={place.key ?? index} minHeight={60} alignItems="center" gap={10} paddingHorizontal={14} paddingVertical={8} borderTopWidth={row === 0 ? 0 : 1} borderColor="$border" testID={`new-order-waypoint-customer-${index}`}>
                                    <YStack flex={1} minWidth={0}>
                                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color={role === 'pickup' ? '$successText' : last ? '$dangerText' : '$textSecondary'}>
                                            {(role === 'pickup' ? t('newOrder.waypoints.pickup') : last && draft.waypoints.length > 2 ? t('newOrder.waypoints.dropoffLast') : t('newOrder.waypoints.dropoff')).toUpperCase()}
                                        </Body>
                                        <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1}>
                                            {placeTitle(place)}
                                        </Body>
                                    </YStack>
                                    <XStack maxWidth={150} height={34} paddingHorizontal={12} borderRadius={17} alignItems="center" borderWidth={1} borderColor={own ? '$primaryBorder' : '$border'} onPress={() => onOpenCustomer(index)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('newOrder.customer.changeAt', { place: placeTitle(place), name: who })} testID={`new-order-waypoint-customer-chip-${index}`}>
                                        <Body fontSize={13} lineHeight={17} fontWeight="800" numberOfLines={1} color={own ? '$primary' : '$textSecondary'}>
                                            {who}
                                        </Body>
                                    </XStack>
                                </XStack>
                            );
                        })}
                    </YStack>
                    <Note>{t('newOrder.customer.atWaypointsNote')}</Note>
                </YStack>
            ) : null}
            {trackingText ? (
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                    <CheckRow first label={t('newOrder.customer.textLink')} on={draft.textTracking} onPress={() => onChange({ textTracking: !draft.textTracking })} testID="new-order-text-link" />
                </YStack>
            ) : null}
            {allowCod ? (
                <YStack gap={8}>
                    <GroupLabel>{t('newOrder.customer.codLabel')}</GroupLabel>
                    <YStack borderRadius={16} borderWidth={1} borderColor="$border" backgroundColor="$surface" overflow="hidden">
                        <CheckRow first tone="warning" label={t('newOrder.customer.collect')} on={draft.cod} onPress={() => onChange({ cod: !draft.cod })} testID="new-order-cod" />
                        {draft.cod ? (
                            <XStack minHeight={52} alignItems="center" gap={12} paddingHorizontal={14} borderTopWidth={1} borderColor="$border">
                                <Body flex={1} fontSize={15} lineHeight={20} fontWeight="600" tone="secondary">
                                    {t('newOrder.customer.amount', { currency })}
                                </Body>
                                <YStack width={120}>
                                    <Field value={draft.codAmount} onChangeText={(v) => onChange({ codAmount: v })} keyboardType="decimal-pad" tabular placeholder="0.00" testID="new-order-cod-amount" />
                                </YStack>
                            </XStack>
                        ) : null}
                    </YStack>
                    {over ? (
                        <StateCard
                            tone="warning"
                            icon="cash"
                            title={t('newOrder.states.cashLimit.title', { amount: formatMoney(amount, currency) })}
                            body={t('newOrder.states.cashLimit.body', { limit: formatMoney(limit, currency) })}
                            testID="new-order-cash-limit"
                        />
                    ) : limit != null && draft.cod ? (
                        <Note>{t('newOrder.customer.upTo', { limit: formatMoney(limit, currency) })}</Note>
                    ) : null}
                </YStack>
            ) : null}
        </YStack>
    );
}

/* -- When ----------------------------------------------------------------------------------- */

export function WhenStep({
    draft,
    onChange,
    summary,
    missing,
    t,
}: {
    draft: NewOrderDraft;
    onChange: (patch: Partial<NewOrderDraft>) => void;
    summary: { key: string; label: string; value: string; muted?: boolean; tone?: 'danger' }[];
    missing: string[];
    t: T;
}) {
    const times = laterTimes();
    const days = nextDays();
    const pickWhen = (when: When) => {
        if (when === 'later' && !draft.laterTime) onChange({ when, laterTime: times[0] });
        else if (when === 'another' && !draft.day) onChange({ when, day: days[0], windowStart: WINDOWS[0][0], windowEnd: WINDOWS[0][1] });
        else onChange({ when });
    };
    const joins: { value: Join; label: string }[] = [
        { value: 'best', label: t('newOrder.when.best') },
        { value: 'next', label: t('newOrder.when.next') },
        { value: 'end', label: t('newOrder.when.end') },
    ];
    return (
        <YStack gap={14}>
            <Question>{t('newOrder.when.question')}</Question>
            <Segments
                label={t('newOrder.when.label')}
                value={draft.when}
                onChange={pickWhen}
                options={[
                    { value: 'now', label: t('newOrder.when.now') },
                    { value: 'later', label: t('newOrder.when.later') },
                    { value: 'another', label: t('newOrder.when.another') },
                ]}
                testID="new-order-when"
            />
            {draft.when === 'later' ? (
                <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup">
                    {times.map((time) => (
                        <Chip key={time} label={time} on={draft.laterTime === time} onPress={() => onChange({ laterTime: time })} testID={`new-order-later-${time}`} />
                    ))}
                </XStack>
            ) : null}
            {draft.when === 'another' ? (
                <YStack gap={10}>
                    <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup">
                        {days.map((day) => (
                            <Chip key={day} label={formatDay(day, { weekday: true })} on={draft.day === day} onPress={() => onChange({ day })} testID={`new-order-day-${day}`} />
                        ))}
                    </XStack>
                    <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup">
                        {WINDOWS.map(([start, end]) => (
                            <Chip key={start} label={`${start}–${end}`} on={draft.windowStart === start} onPress={() => onChange({ windowStart: start, windowEnd: end })} testID={`new-order-window-${start}`} />
                        ))}
                    </XStack>
                    <FactCard
                        rows={[
                            { key: 'when', label: t('newOrder.states.anotherDay.when'), value: draft.day ? `${formatDay(draft.day, { weekday: true })} · ${draft.windowStart ?? ''}–${draft.windowEnd ?? ''}` : '—' },
                            { key: 'shows', label: t('newOrder.states.anotherDay.showsOn'), value: t('newOrder.states.anotherDay.schedule') },
                        ]}
                        testID="new-order-another-day"
                    />
                    <Note>{t('newOrder.states.anotherDay.note')}</Note>
                </YStack>
            ) : (
                <YStack gap={8}>
                    <GroupLabel>{t('newOrder.when.joins')}</GroupLabel>
                    <XStack gap={8} flexWrap="wrap" accessibilityRole="radiogroup">
                        {joins.map((j) => (
                            <Chip key={j.value} label={j.label} on={draft.join === j.value} onPress={() => onChange({ join: j.value })} testID={`new-order-join-${j.value}`} />
                        ))}
                    </XStack>
                </YStack>
            )}
            <YStack gap={8} marginTop={4}>
                <GroupLabel>{t('newOrder.when.check')}</GroupLabel>
                <FactCard rows={summary} testID="new-order-summary" />
                {missing.length ? <Note tone="danger">{t('newOrder.when.missing', { what: missing.join(', ') })}</Note> : null}
            </YStack>
        </YStack>
    );
}

export type { DraftPlace };
