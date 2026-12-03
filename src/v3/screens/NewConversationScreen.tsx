/**
 * New chat — design round 3, s271 (idea A) in s274's sheet (idea D).
 *
 * The + on the chat list raises a tall sheet over the list (the list stays
 * under it, dimmed): one search over everyone in the organisation
 * (`GET chat-channels/available-participants`), grouped the way a driver
 * thinks about them:
 *
 *   - **Dispatch**: the organisation's own people (admins and staff);
 *   - **Drivers**: other drivers;
 *   - **Customers on your orders**: customers whose email or phone is on one
 *     of the driver's orders. Other customers turn up only in a search.
 *
 * Tapping a person opens the chat with them at once: the one-to-one chat the
 * driver already has with them, or a new one. **New group** at the top switches
 * the sheet to ticking: chips show who is in, an optional name, Start.
 */
import { useCallback, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { FlatList } from '../ui/Scroll';
import { Body, Secondary } from '../ui/Text';
import { Field } from '../ui/Field';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { SheetModal } from '../ui/SheetModal';
import { space } from '../theme/tokens';
import { useSync } from '../shell';
import { useTranslation } from '../i18n/useTranslation';
import {
    channelOrderId,
    isGroupChannel,
    orderStore,
    otherParticipants,
    participantRole,
    personUserId,
    useAvailableParticipants,
    useChatChannels,
    useCreateChannel,
    type ChatChannelRecord,
    type ChatParticipant,
} from '../data';
import { Avatar } from './chat/Avatar';
import { ChatIcon } from './chat/icons';

export type Role = 'dispatch' | 'driver' | 'customer';
type Row = { section: string } | { person: ChatParticipant; role: Role };

export function roleOf(person: ChatParticipant): Role {
    const type = (person.type ?? participantRole(person) ?? '').toLowerCase();
    if (type === 'driver') return 'driver';
    if (type === 'customer' || type === 'contact') return 'customer';
    return 'dispatch';
}

const digits = (value?: string | null) => (value ?? '').replace(/\D/g, '');

/** The emails and phone numbers of the customers on the driver's orders. */
function orderCustomers(): { emails: Set<string>; phones: Set<string> } {
    const emails = new Set<string>();
    const phones = new Set<string>();
    for (const order of orderStore.all()) {
        const customer = order.customer;
        if (customer?.email) emails.add(customer.email.toLowerCase());
        const phone = digits(customer?.phone);
        if (phone.length >= 6) phones.add(phone);
    }
    return { emails, phones };
}

/** The one-to-one chat the driver already has with this person, if any. */
function existingChat(channels: ChatChannelRecord[] | null, userId: string | undefined, personId: string): ChatChannelRecord | undefined {
    return (channels ?? []).find((channel) => {
        if (isGroupChannel(channel) || channelOrderId(channel)) return false;
        const others = otherParticipants(channel, userId);
        return others.length === 1 && others[0].user === personId;
    });
}

export function RoleTag({ role, t }: { role: Role; t: (key: string) => string }) {
    const fill = role === 'dispatch' ? '$infoFill' : role === 'driver' ? '$primaryFill' : '$warningFill';
    const tone = role === 'dispatch' ? 'secondary' : role === 'driver' ? 'brand' : 'warning';
    return (
        <XStack height={20} paddingHorizontal={7} borderRadius={10} alignItems="center" backgroundColor={fill} flexShrink={0}>
            <Body fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} textTransform="uppercase" tone={tone}>
                {t(`newChat.role.${role}`)}
            </Body>
        </XStack>
    );
}

function Tick({ on }: { on: boolean }) {
    const theme = useTheme();
    return (
        <YStack width={24} height={24} borderRadius={12} alignItems="center" justifyContent="center" backgroundColor={on ? '$primary' : '$transparent'} borderWidth={on ? 0 : 2} borderColor="$border" flexShrink={0}>
            {on ? <ChatIcon name="check" size={14} color={theme.onPrimary?.val as string} strokeWidth={3.2} /> : null}
        </YStack>
    );
}

export interface NewChatSheetProps {
    visible: boolean;
    userId?: string;
    /**
     * `new` (the + on the chat list): tap a person to chat, or New group.
     * `add` (People in this chat, s275): tick people to add to this chat.
     * `group` (s275 + s277): a new group with `locked` already in it.
     */
    mode?: 'new' | 'add' | 'group';
    /** User ids left out of the list: the people already in the chat. */
    exclude?: string[];
    /** People already ticked who can't be unticked (the new group's starting members). */
    locked?: ChatParticipant[];
    /** `add` mode: adds the ticked people; true when they were added. */
    onAdd?: (people: ChatParticipant[]) => Promise<boolean>;
    onClose: () => void;
    /** A chat to open: one the driver already had, or the one just made. */
    onOpen: (channel: ChatChannelRecord) => void;
    onClosed?: () => void;
}

export function NewChatSheet({ visible, userId, mode = 'new', exclude, locked, onAdd, onClose, onOpen, onClosed }: NewChatSheetProps) {
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const { isOnline } = useSync();
    const { people, isLoading, failed, retry } = useAvailableParticipants(visible);
    const { channels } = useChatChannels(0, { enabled: visible });
    const { create, isCreating, error } = useCreateChannel();

    const [query, setQuery] = useState('');
    const fixed = mode !== 'new';
    const lockedIds = useMemo(() => new Set((locked ?? []).map(personUserId).filter((u): u is string => !!u)), [locked]);
    const seed = useCallback(() => Object.fromEntries((locked ?? []).map((p) => [personUserId(p) as string, p]).filter(([id]) => !!id)) as Record<string, ChatParticipant>, [locked]);
    const [grouping, setGrouping] = useState(fixed);
    const [picked, setPicked] = useState<Record<string, ChatParticipant>>(seed);
    const [adding, setAdding] = useState(false);
    const [addFailed, setAddFailed] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [opening, setOpening] = useState<string | null>(null);

    const rows = useMemo<Row[]>(() => {
        const needle = query.trim().toLowerCase();
        const { emails, phones } = orderCustomers();
        const buckets: Record<Role, ChatParticipant[]> = { dispatch: [], driver: [], customer: [] };
        for (const person of people ?? []) {
            const id = personUserId(person);
            // Never the driver themselves, and never someone the chat could not add.
            if (!id || id === userId) continue;
            if (exclude?.includes(id) && !lockedIds.has(id)) continue;
            if (needle && ![person.name, person.email, person.username, person.phone].some((f) => typeof f === 'string' && f.toLowerCase().includes(needle))) continue;
            const role = roleOf(person);
            // Customers not on the driver's orders turn up only in a search.
            if (role === 'customer' && !needle && !(person.email && emails.has(person.email.toLowerCase())) && !phones.has(digits(person.phone))) continue;
            buckets[role].push(person);
        }
        const out: Row[] = [];
        (['dispatch', 'driver', 'customer'] as Role[]).forEach((role) => {
            const list = buckets[role].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''));
            if (!list.length) return;
            out.push({ section: t(role === 'customer' && !needle ? 'newChat.section.customersOnOrders' : `newChat.section.${role}`) });
            list.forEach((person) => out.push({ person, role }));
        });
        return out;
    }, [exclude, lockedIds, people, query, t, userId]);

    const chosen = Object.values(picked);

    const reset = useCallback(() => {
        setQuery('');
        setGrouping(fixed);
        setPicked(seed());
        setGroupName('');
        setOpening(null);
        setAddFailed(false);
    }, [fixed, seed]);

    const chatWith = useCallback(
        async (person: ChatParticipant) => {
            const id = personUserId(person);
            if (!id || opening) return;
            const had = existingChat(channels, userId, id);
            if (had) {
                onOpen(had);
                return;
            }
            setOpening(id);
            const created = await create(person.name ?? t('newConversation.untitledName'), [id]);
            setOpening(null);
            if (created) onOpen(created);
        },
        [channels, create, onOpen, opening, t, userId]
    );

    const toggle = useCallback((person: ChatParticipant) => {
        const id = personUserId(person);
        if (!id || lockedIds.has(id)) return;
        setPicked((current) => {
            const next = { ...current };
            if (next[id]) delete next[id];
            else next[id] = person;
            return next;
        });
    }, [lockedIds]);

    const added = chosen.filter((p) => !lockedIds.has(personUserId(p) ?? ''));
    const addPicked = useCallback(async () => {
        if (!onAdd || !added.length) return;
        setAdding(true);
        setAddFailed(false);
        const ok = await onAdd(added);
        setAdding(false);
        if (ok) onClose();
        else setAddFailed(true);
    }, [added, onAdd, onClose]);

    const startGroup = useCallback(async () => {
        const name = groupName.trim() || chosen.map((p) => (p.name ?? '').split(/\s+/)[0]).filter(Boolean).join(', ');
        const created = await create(name || t('newConversation.untitledName'), chosen.map(personUserId).filter((u): u is string => !!u));
        if (created) onOpen(created);
    }, [chosen, create, groupName, onOpen, t]);

    const renderItem = useCallback(
        ({ item }: { item: Row }) => {
            if ('section' in item) {
                return (
                    <Secondary fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} textTransform="uppercase" paddingTop={space[3]} paddingBottom={space[2]} accessibilityRole="header">
                        {item.section}
                    </Secondary>
                );
            }
            const { person, role } = item;
            const id = personUserId(person) ?? person.id;
            const on = !!picked[id];
            const line = role === 'customer' ? person.email ?? person.phone : person.is_online ? t('newConversation.online') : person.email;
            return (
                <XStack
                    minHeight={60}
                    paddingHorizontal={space[3]}
                    paddingVertical={space[2]}
                    gap={space[3]}
                    alignItems="center"
                    borderRadius={16}
                    backgroundColor="$surface"
                    borderWidth={1}
                    borderColor="$border"
                    marginBottom={space[2]}
                    opacity={opening && opening !== id ? 0.5 : 1}
                    onPress={() => (grouping ? toggle(person) : void chatWith(person))}
                    pressStyle={{ opacity: 0.7 }}
                    accessibilityRole={grouping ? 'checkbox' : 'button'}
                    accessibilityState={grouping ? { checked: on } : { busy: opening === id }}
                    accessibilityLabel={`${person.name ?? ''}, ${t(`newChat.role.${role}`)}`}
                    testID={`person-${id}`}
                >
                    <Avatar name={person.name ?? person.email} seed={id} size={40} />
                    <YStack flex={1} minWidth={0}>
                        <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                            {person.name ?? person.username ?? person.email}
                        </Body>
                        {line ? (
                            <Secondary fontSize={13} lineHeight={17} numberOfLines={1}>
                                {line}
                            </Secondary>
                        ) : null}
                    </YStack>
                    {grouping ? <Tick on={on} /> : <RoleTag role={role} t={t} />}
                </XStack>
            );
        },
        [chatWith, grouping, opening, picked, t, toggle]
    );

    const list = isLoading ? (
        <YStack gap={space[2]} paddingTop={space[3]}>
            <Skeleton height={60} borderRadius={16} />
            <Skeleton height={60} borderRadius={16} />
            <Skeleton height={60} borderRadius={16} />
        </YStack>
    ) : failed ? (
        <YStack flex={1} justifyContent="center">
            <FailureState error={{ isTransport: true }} isOnline={isOnline} onRetry={retry} t={t} testID="people-error" />
        </YStack>
    ) : (
        <FlatList
            data={rows}
            keyExtractor={(row) => ('section' in row ? `s-${row.section}` : personUserId(row.person) ?? row.person.id)}
            renderItem={renderItem}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingBottom: space[4] }}
            ListHeaderComponent={
                grouping ? null : (
                    <XStack
                        minHeight={64}
                        marginTop={space[3]}
                        paddingHorizontal={space[3]}
                        gap={space[3]}
                        alignItems="center"
                        borderRadius={18}
                        backgroundColor="$surface"
                        borderWidth={1}
                        borderColor="$border"
                        onPress={() => setGrouping(true)}
                        pressStyle={{ opacity: 0.7 }}
                        accessibilityRole="button"
                        testID="new-group"
                    >
                        <YStack width={44} height={44} borderRadius={22} alignItems="center" justifyContent="center" backgroundColor="$primaryFill">
                            <ChatIcon name="plus" size={20} color={theme.primary?.val as string} strokeWidth={2.6} />
                        </YStack>
                        <YStack flex={1}>
                            <Body fontSize={17} lineHeight={22} fontWeight="800">
                                {t('newChat.newGroup')}
                            </Body>
                            <Secondary fontSize={13} lineHeight={18}>
                                {t('newChat.newGroupHint')}
                            </Secondary>
                        </YStack>
                        <ChatIcon name="chevron" size={18} color={theme.textMuted?.val as string} />
                    </XStack>
                )
            }
            ListEmptyComponent={
                <YStack paddingVertical={space[6]} gap={space[2]} alignItems="center" testID="people-empty">
                    <Body fontSize={18} lineHeight={24} fontWeight="800" textAlign="center">
                        {query ? t('newConversation.noMatchesTitle') : t('newConversation.noneTitle')}
                    </Body>
                    <Secondary textAlign="center">{query ? t('newConversation.noMatchesBody', { query }) : t('newConversation.noneBody')}</Secondary>
                </YStack>
            }
            testID="people-list"
        />
    );

    return (
        <SheetModal
            visible={visible}
            onClose={onClose}
            onClosed={() => {
                reset();
                onClosed?.();
            }}
            dismissLabel={t('common.cancel')}
            testID="new-conversation"
        >
            <YStack height={Math.round(height * 0.9)} backgroundColor="$background" borderTopLeftRadius={26} borderTopRightRadius={26} borderTopWidth={1} borderColor="$border" paddingHorizontal={space[4]} paddingBottom={Math.max(insets.bottom, space[3])}>
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} marginBottom={space[3]} />
                <XStack alignItems="center" gap={space[3]} paddingBottom={space[3]}>
                    <YStack
                        width={44}
                        height={44}
                        borderRadius={22}
                        alignItems="center"
                        justifyContent="center"
                        backgroundColor="$surface"
                        borderWidth={1}
                        borderColor="$border"
                        onPress={grouping && !fixed ? () => { setGrouping(false); setPicked({}); } : onClose}
                        pressStyle={{ opacity: 0.6 }}
                        accessibilityRole="button"
                        accessibilityLabel={grouping && !fixed ? t('newChat.back') : t('common.cancel')}
                        testID="cancel-conversation"
                    >
                        <ChatIcon name={grouping && !fixed ? 'back' : 'close'} size={18} color={theme.textPrimary?.val as string} strokeWidth={2.6} />
                    </YStack>
                    <YStack flex={1} minWidth={0}>
                        <Body fontSize={22} lineHeight={28} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                            {mode === 'add' ? t('chatPeople.addTitle') : grouping ? t('newChat.newGroup') : t('newChat.title')}
                        </Body>
                        {grouping ? (
                            <Secondary fontSize={13} lineHeight={17} testID="selected-count">
                                {t('newConversation.selected', { count: mode === 'add' ? added.length : chosen.length })}
                            </Secondary>
                        ) : null}
                    </YStack>
                </XStack>

                {grouping && chosen.length ? (
                    <XStack flexWrap="wrap" gap={space[2]} paddingBottom={space[3]}>
                        {chosen.map((person) => {
                            const isLocked = lockedIds.has(personUserId(person) ?? '');
                            return (
                                <XStack
                                    key={personUserId(person)}
                                    height={32}
                                    paddingLeft={4}
                                    paddingRight={8}
                                    gap={6}
                                    alignItems="center"
                                    borderRadius={16}
                                    backgroundColor="$primaryFill"
                                    onPress={isLocked ? undefined : () => toggle(person)}
                                    accessibilityRole={isLocked ? 'text' : 'button'}
                                    accessibilityLabel={isLocked ? t('chatPeople.alreadyIn', { name: person.name ?? '' }) : t('newChat.remove', { name: person.name ?? '' })}
                                >
                                    <Avatar name={person.name} seed={personUserId(person)} size={24} />
                                    <Body fontSize={14} lineHeight={18} fontWeight="700">
                                        {(person.name ?? '').split(/\s+/)[0]}
                                    </Body>
                                    <ChatIcon name={isLocked ? 'lock' : 'close'} size={12} color={theme.primary?.val as string} strokeWidth={2.8} />
                                </XStack>
                            );
                        })}
                    </XStack>
                ) : null}

                <Field value={query} onChangeText={setQuery} placeholder={grouping ? t('newChat.addSomeone') : t('newChat.search')} autoCapitalize="none" testID="people-search" />

                <YStack flex={1}>{list}</YStack>

                {mode === 'add' && exclude?.length ? (
                    <Secondary fontSize={13} lineHeight={18} paddingBottom={space[2]} testID="already-in">
                        {t('chatPeople.alreadyInHint')}
                    </Secondary>
                ) : null}

                {addFailed ? (
                    <Body fontSize={14} lineHeight={19} tone="danger" paddingBottom={space[2]} testID="add-error">
                        {t('chatPeople.addFailed')}
                    </Body>
                ) : null}

                {error ? (
                    <Body fontSize={14} lineHeight={19} tone="danger" paddingBottom={space[2]} testID="create-error">
                        {t('newConversation.createFailed')}
                    </Body>
                ) : null}

                {mode === 'add' ? (
                    <YStack paddingTop={space[2]}>
                        <Button disabled={!added.length} loading={adding} onPress={addPicked} testID="add-people">
                            {added.length ? t('chatPeople.addCount', { count: added.length }) : t('chatPeople.addTitle')}
                        </Button>
                    </YStack>
                ) : grouping ? (
                    <YStack gap={space[2]} paddingTop={space[2]}>
                        <Field value={groupName} onChangeText={setGroupName} placeholder={t('newChat.groupName')} testID="group-name" />
                        <Button disabled={chosen.length < 2} loading={isCreating} onPress={startGroup} testID="start-conversation">
                            {t('newChat.startGroup')}
                        </Button>
                    </YStack>
                ) : null}
            </YStack>
        </SheetModal>
    );
}

/** The route: the sheet over the chat list, and the chat it leads to in its place. */
export function NewConversationScreen({ userId, onCancel, onCreated }: { userId?: string; onCreated?: (channel: ChatChannelRecord) => void; onCancel?: () => void }) {
    const [visible, setVisible] = useState(true);
    const [next, setNext] = useState<ChatChannelRecord | null>(null);
    return (
        <YStack flex={1} backgroundColor="transparent" testID="new-conversation-route">
            <NewChatSheet
                visible={visible}
                userId={userId}
                onClose={() => setVisible(false)}
                onOpen={(channel) => {
                    setNext(channel);
                    setVisible(false);
                }}
                onClosed={() => (next ? onCreated?.(next) : onCancel?.())}
            />
        </YStack>
    );
}

export default NewConversationScreen;
