/**
 * Signed out, idea A (s191): say why, keep the work, come back where you were.
 * Shown instead of the sign-in screen after the server ended the session.
 */
import React, { useState } from 'react';
import { ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { formatClock } from '../format';
import { useTranslation } from '../i18n/useTranslation';
import { useQueue } from '../api';
import { ShellButton, ShellIcon, ShellLabel, type ShellIconName } from '../appshell/parts';
import type { SignOutNotice } from './signedOut';

function Row({ icon, text, right, first, strong }: { icon: ShellIconName; text: string; right?: string; first?: boolean; strong?: boolean }) {
    return (
        <XStack minHeight={48} alignItems="center" gap={12} paddingVertical={8} paddingHorizontal={14} borderTopWidth={first ? 0 : 1} borderTopColor="$border">
            <ShellIcon name={icon} size={18} color="textSecondary" strokeWidth={2.4} />
            <Body flex={1} fontSize={14} lineHeight={19} fontWeight={strong ? '700' : '400'}>
                {text}
            </Body>
            {right ? (
                <Secondary fontSize={13} flexShrink={0}>
                    {right}
                </Secondary>
            ) : null}
        </XStack>
    );
}

export function SignedOutScreen({ notice, onSignIn, onDifferentAccount }: { notice: SignOutNotice; onSignIn: () => void; /** After the driver agreed the kept work goes. */ onDifferentAccount: () => void }) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const queue = useQueue();
    const [confirming, setConfirming] = useState(false);
    const kept = queue.items.filter((item) => !notice.driverId || item.ownerId === undefined || item.ownerId === notice.driverId).length;
    const reason = notice.reason ?? 'none';
    const removed = reason === 'removed_from_organization' || reason === 'account_deleted' || reason === 'account_deactivated';
    const organization = notice.organizationName || t('signedOut.yourOrganisation');
    const who = notice.identity ?? '';

    const bodyKey = `signedOut.reason.${reason}.body`;
    const MARK = '\u0001';
    const body = t(bodyKey, { organization, who: who ? MARK : t('signedOut.thisAccount') });
    // The number or email whose session ended, in bold, where the sentence names it.
    const [before, after] = body.includes(MARK) ? body.split(MARK) : [body, undefined];

    return (
        <YStack flex={1} backgroundColor="$background" testID="signed-out">
            <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 40, paddingBottom: Math.max(insets.bottom, 16) + 12 }} bounces={false}>
                <YStack paddingHorizontal={16} gap={16}>
                    <YStack width={64} height={64} borderRadius={20} backgroundColor="$surfaceRaised" borderWidth={1} borderColor="$border" alignItems="center" justifyContent="center">
                        <ShellIcon name={removed ? 'lock' : 'signOut'} size={28} color="textSecondary" strokeWidth={2.2} />
                    </YStack>
                    <YStack gap={8}>
                        <ShellLabel tone="brand">{t('signedOut.label', { time: formatClock(notice.at) })}</ShellLabel>
                        <Body fontSize={28} lineHeight={32} fontWeight="800" letterSpacing={-0.5} accessibilityRole="header" testID="signed-out-title">
                            {t(`signedOut.reason.${reason}.title`, { organization })}
                        </Body>
                        <Secondary fontSize={15} lineHeight={21}>
                            {before}
                            {after !== undefined ? (
                                <Secondary fontSize={15} lineHeight={21} fontWeight="700" color="$textPrimary">
                                    {who}
                                </Secondary>
                            ) : null}
                            {after}
                        </Secondary>
                    </YStack>
                </YStack>

                <YStack paddingHorizontal={16} paddingTop={20}>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                        <Row first strong icon="upload" text={kept ? t('signedOut.kept', { count: kept }) : t('signedOut.nothingKept')} right={kept ? (removed ? t('signedOut.keptCantSend') : t('signedOut.keptSend')) : undefined} />
                        {notice.where ? <Row icon="pin" text={t('signedOut.youWereAt', { where: notice.where })} /> : null}
                        <Row icon="pause" text={t('signedOut.locationPaused')} right={t('signedOut.youreOffline')} />
                    </YStack>
                </YStack>

                <YStack flex={1} />

                <YStack paddingHorizontal={16} paddingTop={12} gap={8}>
                    {confirming ? (
                        <YStack gap={10} padding={14} borderRadius={16} backgroundColor="$warningFill" borderWidth={1} borderColor="$warningBorder" testID="signed-out-confirm">
                            <Body fontSize={15} lineHeight={20} fontWeight="700">
                                {t('signedOut.differentConfirm', { count: kept })}
                            </Body>
                            <XStack gap={8}>
                                <ShellButton kind="secondary" label={t('signedOut.keep')} height={48} fontSize={15} onPress={() => setConfirming(false)} />
                                <ShellButton label={t('signedOut.remove')} height={48} fontSize={15} onPress={onDifferentAccount} testID="signed-out-remove" />
                            </XStack>
                        </YStack>
                    ) : (
                        <>
                            <XStack>
                                <ShellButton label={removed ? t('signedOut.chooseOrganisation') : t('signedOut.signInAgain')} height={60} fontSize={18} onPress={onSignIn} testID="signed-out-sign-in" />
                            </XStack>
                            {!removed && notice.where ? (
                                <Secondary textAlign="center" fontSize={13} lineHeight={18}>
                                    {t('signedOut.sameNumber', { where: notice.where })}
                                </Secondary>
                            ) : null}
                            <XStack height={44} alignItems="center" justifyContent="center" onPress={() => (kept ? setConfirming(true) : onDifferentAccount())} accessibilityRole="button" testID="signed-out-different">
                                <Body fontSize={15} fontWeight="700" color="$textSecondary">
                                    {t('signedOut.differentAccount')}
                                </Body>
                            </XStack>
                        </>
                    )}
                </YStack>
            </ScrollView>
        </YStack>
    );
}

export default SignedOutScreen;
