/** Chat tab (route name `Inbox`). */
import InboxScreen from '../../screens/InboxScreen';
import ConversationScreen from '../../screens/ConversationScreen';
import NewConversationScreen from '../../screens/NewConversationScreen';
import type { ChatChannelRecord } from '../../data';
import { useDriverUserId, useFocusCount, type Nav } from '../session';

export function InboxHome({ navigation }: { navigation: Nav }) {
    const userId = useDriverUserId();
    const reloadToken = useFocusCount();
    return (
        <InboxScreen
            userId={userId}
            reloadToken={reloadToken}
            onOpenChannel={(channel) => navigation.navigate('Conversation', { channel })}
            onCompose={() => navigation.navigate('NewConversation', {})}
        />
    );
}

export function Conversation({ navigation, route }: { navigation: Nav; route: { params?: { channel?: ChatChannelRecord; channelId?: string; text?: string } } }) {
    const userId = useDriverUserId();
    const channel = route.params?.channel;
    return (
        <ConversationScreen
            onBack={navigation.goBack}
            // A push carries only the channel id; the screen fetches the rest.
            channelId={channel?.id ?? route.params?.channelId}
            channel={channel}
            initialText={route.params?.text}
            userId={userId}
            // The order lives in the Jobs tab. `initial: false` keeps the jobs list underneath, so Back from the order lands there.
            onOpenOrder={(orderId) => navigation.navigate('Orders', { screen: 'OrderDetail', params: { orderId }, initial: false })}
            // A group started from People in this chat takes this chat's place, so Back is the chat list.
            onOpenChannel={(next) => {
                const nav = navigation as Nav & { replace?: (name: string, params?: object) => void };
                if (nav.replace) nav.replace('Conversation', { channel: next });
                else navigation.navigate('Conversation', { channel: next });
            }}
            onLeft={navigation.goBack}
        />
    );
}

export function NewConversation({ navigation }: { navigation: Nav }) {
    const userId = useDriverUserId();
    return (
        <NewConversationScreen
            userId={userId}
            onCancel={navigation.goBack}
            // In place of the sheet, so Back from the chat returns to the chat list.
            onCreated={(channel) => {
                const nav = navigation as Nav & { replace?: (name: string, params?: object) => void };
                if (nav.replace) nav.replace('Conversation', { channel });
                else navigation.navigate('Conversation', { channel });
            }}
        />
    );
}
