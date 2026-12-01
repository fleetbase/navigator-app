/**
 * Deleting the driver's own account (App Store guideline 5.1.1(v)).
 *
 * The same sheet as signing out, and the same buttons, with two differences
 * that fit what it does: it says plainly what is removed and that it cannot be
 * undone, and the destructive button stays off until the driver types the
 * confirmation word, so it cannot happen from one stray tap.
 *
 * The server (`DELETE drivers/me`, fleetops) removes the driver profile and the
 * membership of this organisation, deletes the login when it belongs to no
 * other organisation, revokes every token and tells the organisation's
 * administrators. Here, once it answers, anything this driver still has
 * waiting to send is dropped (it could never be sent now) and the app signs
 * out.
 */
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { SheetModal } from '../../ui/SheetModal';
import { Body, Secondary } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { space } from '../../theme/tokens';
import { useTranslation } from '../../i18n/useTranslation';
import { useFleetbase } from '../../api';
import { useCurrentOrganization } from '../../data';
import { ACTION_RADIUS } from '../../onboarding/AuthScaffold';

/** What the server asks for in `confirm`, whatever word the driver typed in their language. */
const SERVER_CONFIRMATION = 'DELETE';

export interface DeleteAccountSheetProps {
    visible: boolean;
    onClose: () => void;
    /** Called once the server has deleted the account; the host signs out. */
    onDeleted: () => void;
    driverId?: string;
    organizationName?: string;
}

export function DeleteAccountSheet({ visible, onClose, onDeleted, driverId, organizationName }: DeleteAccountSheetProps) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { adapter, queue } = useFleetbase();
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | undefined>();
    // Named in the warning, so the driver knows which organisation they are leaving.
    const { organization } = useCurrentOrganization();
    const organisation = organizationName ?? organization?.name;

    // Every opening starts empty: a word typed last time must not arm it now.
    useEffect(() => {
        if (visible) {
            setTyped('');
            setError(undefined);
        }
    }, [visible]);

    const word = t('account.deleteWord');
    const armed = typed.trim().toUpperCase() === word.toUpperCase();

    const close = () => {
        if (!busy) onClose();
    };

    const confirm = async () => {
        if (!armed || busy) return;
        if (!adapter.isReachable()) {
            setError(t('account.deleteOffline'));
            return;
        }
        setBusy(true);
        setError(undefined);
        try {
            await adapter.request('drivers/me', 'DELETE', { body: JSON.stringify({ confirm: SERVER_CONFIRMATION }) });
        } catch (err) {
            const failure = err as { status?: number; message?: string; isTransport?: boolean };
            setBusy(false);
            if (failure?.isTransport) {
                setError(t('account.deleteOffline'));
                return;
            }
            // The server names the two refusals a driver can act on (owner, administrator).
            setError(failure?.status === 403 || failure?.status === 409 ? failure.message || t('account.deleteFailed') : t('account.deleteFailed'));
            return;
        }
        // Nothing this driver queued can be sent any more.
        for (const item of queue.snapshot().items) {
            if (!item.ownerId || item.ownerId === driverId) queue.discard(item.id);
        }
        setBusy(false);
        onDeleted();
    };

    return (
        <SheetModal visible={visible} onClose={close} dismissLabel={t('common.dismiss')} testID="delete-account">
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <YStack
                    paddingTop={10}
                    paddingHorizontal={space[4]}
                    paddingBottom={Math.max(insets.bottom, space[4]) + space[2]}
                    gap={space[4]}
                    borderTopLeftRadius={26}
                    borderTopRightRadius={26}
                    backgroundColor="$surface"
                    borderTopWidth={1}
                    borderColor="$border"
                >
                    <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$border" />
                    <YStack gap={6}>
                        <Body fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header">
                            {t('account.deleteTitle')}
                        </Body>
                        <Secondary fontSize={14} lineHeight={20}>
                            {organisation ? t('account.deleteBody', { organization: organisation }) : t('account.deleteBodyNoOrg')}
                        </Secondary>
                        <Secondary fontSize={14} lineHeight={20}>
                            {t('account.deleteKept')}
                        </Secondary>
                        <Body fontSize={14} lineHeight={20} fontWeight="800" tone="danger">
                            {t('account.deleteCannotUndo')}
                        </Body>
                    </YStack>
                    <Field
                        label={t('account.deleteTypeLabel', { word })}
                        value={typed}
                        placeholder={word}
                        autoCapitalize="characters"
                        autoComplete="off"
                        disabled={busy}
                        onChangeText={(text) => {
                            setTyped(text);
                            setError(undefined);
                        }}
                        testID="delete-account-word"
                    />
                    {error ? <Banner tone="danger" message={error} testID="delete-account-error" /> : null}
                    <XStack gap={space[2]}>
                        <Button flex={1} height={52} borderRadius={ACTION_RADIUS} variant="secondary" disabled={busy} onPress={close} testID="delete-account-cancel">
                            {t('common.cancel')}
                        </Button>
                        <Button flex={1} height={52} borderRadius={ACTION_RADIUS} variant="destructive" disabled={!armed} loading={busy} onPress={() => void confirm()} testID="delete-account-confirm">
                            {t('account.deleteConfirm')}
                        </Button>
                    </XStack>
                </YStack>
            </KeyboardAvoidingView>
        </SheetModal>
    );
}

export default DeleteAccountSheet;
