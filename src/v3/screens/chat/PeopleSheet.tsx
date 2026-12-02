/**
 * People in this chat — design s275 (idea A), with s277's "Start a new group".
 *
 * Tapping a chat's name raises this tall sheet: everyone in the chat with their
 * role tag, the driver marked "You". At the top, **Add people** (they join this
 * chat and see the messages so far) and **Start a new group** (a fresh chat with
 * the same people, where more can be added and nothing earlier is shown).
 * Whoever started the chat can swipe a person left to remove them; anyone can
 * leave. Nobody sees a control they can't use.
 */
import { useWindowDimensions, ScrollView } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body, Secondary } from '../../ui/Text';
import { Button } from '../../ui/Button';
import { SheetModal } from '../../ui/SheetModal';
import { space } from '../../theme/tokens';
import { useTranslation } from '../../i18n/useTranslation';
import type { ChatChannelRecord, ChatParticipant } from '../../data';
import { Avatar } from './Avatar';
import { ChatIcon, type ChatGlyph } from './icons';
import { SwipeAction } from './SwipeAction';
import { RoleTag, roleOf } from '../NewConversationScreen';

function ActionRow({ icon, title, hint, onPress, testID }: { icon: ChatGlyph; title: string; hint: string; onPress: () => void; testID: string }) {
    const theme = useTheme();
    return (
        <XStack
            minHeight={64}
            paddingHorizontal={space[3]}
            gap={space[3]}
            alignItems="center"
            borderRadius={18}
            backgroundColor="$surface"
            borderWidth={1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="button"
            accessibilityHint={hint}
            testID={testID}
        >
            <YStack width={44} height={44} borderRadius={22} alignItems="center" justifyContent="center" backgroundColor="$primaryFill">
                <ChatIcon name={icon} size={22} color={theme.primary?.val as string} />
            </YStack>
            <YStack flex={1} paddingVertical={space[2]}>
                <Body fontSize={17} lineHeight={22} fontWeight="800">
                    {title}
                </Body>
                <Secondary fontSize={13} lineHeight={18}>
                    {hint}
                </Secondary>
            </YStack>
            <ChatIcon name="chevron" size={18} color={theme.textMuted?.val as string} />
        </XStack>
    );
}

function PersonRow({ person, mine, startedIt, t }: { person: ChatParticipant; mine: boolean; startedIt: boolean; t: (key: string, options?: Record<string, unknown>) => string }) {
    const role = roleOf(person);
    const line = [t(`newChat.role.${role}`), startedIt ? t('chatPeople.startedIt') : person.is_online ? t('newConversation.online') : null].filter(Boolean).join(' · ');
    return (
        <XStack minHeight={60} paddingHorizontal={space[3]} paddingVertical={space[2]} gap={space[3]} alignItems="center" backgroundColor="$surface" testID={`member-${person.id}`}>
            <Avatar name={person.name ?? person.email} seed={person.user ?? person.id} size={40} />
            <YStack flex={1} minWidth={0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                    {person.name ?? person.username ?? person.email}
                </Body>
                <Secondary fontSize={13} lineHeight={17} numberOfLines={1}>
                    {line}
                </Secondary>
            </YStack>
            {mine ? (
                <XStack height={20} paddingHorizontal={7} borderRadius={10} alignItems="center" backgroundColor="$surfaceRaised" flexShrink={0}>
                    <Body fontSize={11} lineHeight={14} fontWeight="800" letterSpacing={0.4} textTransform="uppercase" tone="secondary">
                        {t('chatPeople.you')}
                    </Body>
                </XStack>
            ) : (
                <RoleTag role={role} t={t} />
            )}
        </XStack>
    );
}

export interface PeopleSheetProps {
    visible: boolean;
    channel: ChatChannelRecord;
    userId?: string;
    /** False once the chat has ended: nobody can be added to it. */
    canAdd: boolean;
    onClose: () => void;
    onClosed?: () => void;
    onAdd: () => void;
    onNewGroup: () => void;
    onRemove: (person: ChatParticipant) => void;
    onLeave: () => void;
}

export function PeopleSheet({ visible, channel, userId, canAdd, onClose, onClosed, onAdd, onNewGroup, onRemove, onLeave }: PeopleSheetProps) {
    const { t } = useTranslation();
    const theme = useTheme();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const people = [...(channel.participants ?? [])].sort((a, b) => {
        // You last, the person who started the chat first, the rest by name.
        if (a.user === userId) return 1;
        if (b.user === userId) return -1;
        if (a.user === channel.created_by) return -1;
        if (b.user === channel.created_by) return 1;
        return (a.name ?? '').localeCompare(b.name ?? '');
    });
    const iStartedIt = !!userId && channel.created_by === userId;
    const me = people.find((p) => p.user === userId);

    return (
        <SheetModal visible={visible} onClose={onClose} onClosed={onClosed} dismissLabel={t('common.cancel')} testID="chat-people">
            <GestureHandlerRootView style={{ flexShrink: 1 }}>
                <YStack maxHeight={Math.round(height * 0.88)} backgroundColor="$background" borderTopLeftRadius={26} borderTopRightRadius={26} borderTopWidth={1} borderColor="$border" paddingHorizontal={space[4]} paddingBottom={Math.max(insets.bottom, space[3])}>
                    <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} marginBottom={space[3]} />
                    <XStack alignItems="center" gap={space[3]} paddingBottom={space[3]}>
                        <XStack flex={1} alignItems="baseline" gap={space[2]}>
                            <Body fontSize={22} lineHeight={28} fontWeight="800" accessibilityRole="header">
                                {t('chatPeople.title')}
                            </Body>
                            <Secondary fontSize={15} lineHeight={20} fontVariant={['tabular-nums']} testID="people-count">
                                {people.length}
                            </Secondary>
                        </XStack>
                        <YStack
                            width={44}
                            height={44}
                            borderRadius={22}
                            alignItems="center"
                            justifyContent="center"
                            backgroundColor="$surface"
                            borderWidth={1}
                            borderColor="$border"
                            onPress={onClose}
                            pressStyle={{ opacity: 0.6 }}
                            accessibilityRole="button"
                            accessibilityLabel={t('common.close')}
                            testID="close-people"
                        >
                            <ChatIcon name="close" size={18} color={theme.textPrimary?.val as string} strokeWidth={2.6} />
                        </YStack>
                    </XStack>

                    <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: space[3], paddingBottom: space[3] }} bounces={false}>
                        {canAdd ? <ActionRow icon="addPerson" title={t('chatPeople.add')} hint={t('chatPeople.addHint')} onPress={onAdd} testID="people-add" /> : null}
                        <ActionRow icon="people" title={t('chatPeople.newGroup')} hint={t('chatPeople.newGroupHint')} onPress={onNewGroup} testID="people-new-group" />

                        <YStack borderRadius={18} borderWidth={1} borderColor="$border" overflow="hidden">
                            {people.map((person, index) => {
                                const mine = person.user === userId;
                                const row = <PersonRow person={person} mine={mine} startedIt={person.user === channel.created_by} t={t} />;
                                return (
                                    <YStack key={person.id} borderTopWidth={index ? 1 : 0} borderColor="$border">
                                        {iStartedIt && !mine ? (
                                            <SwipeAction label={t('chatPeople.remove')} tone="danger" onAction={() => onRemove(person)} testID={`remove-${person.id}`}>
                                                {row}
                                            </SwipeAction>
                                        ) : (
                                            row
                                        )}
                                    </YStack>
                                );
                            })}
                        </YStack>

                        {iStartedIt && people.length > 1 ? (
                            <Secondary fontSize={13} lineHeight={18} testID="remove-hint">
                                {t('chatPeople.removeHint')}
                            </Secondary>
                        ) : null}
                    </ScrollView>

                    {me ? (
                        <Button variant="destructive" onPress={onLeave} testID="leave-chat">
                            {t('chatPeople.leave')}
                        </Button>
                    ) : null}
                </YStack>
            </GestureHandlerRootView>
        </SheetModal>
    );
}

export default PeopleSheet;
