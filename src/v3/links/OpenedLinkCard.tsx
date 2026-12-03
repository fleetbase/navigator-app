/**
 * Signed out, idea B (s192): a link opened while signed out shows what was
 * tapped above the sign-in — the kind, the full identifier and the organisation
 * from the link, nothing private — and the app goes there after the code.
 * An offer keeps counting down; if it closes during sign-in the card says so.
 */
import React, { useEffect, useState } from 'react';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { useTranslation } from '../i18n/useTranslation';
import { formatCountdown } from '../offers/offerModel';
import { ShellIcon, ShellLabel } from '../appshell/parts';
import { offerClosed, type AppLink } from './appLinks';

export function OpenedLinkCard({ link, testID = 'opened-link' }: { link: AppLink; testID?: string }) {
    const { t } = useTranslation();
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (link.kind !== 'offer' || !link.expiresAt) return undefined;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [link]);

    const closed = offerClosed(link, now);
    const left = link.kind === 'offer' && link.expiresAt ? Math.max(0, Math.round((Date.parse(link.expiresAt) - now) / 1000)) : undefined;
    const offer = link.kind === 'offer' && !closed;
    const icon = link.kind === 'chat' ? 'chat' : link.kind === 'offer' ? 'bolt' : 'order';

    return (
        <YStack gap={10} paddingBottom={14} testID={testID}>
            <ShellLabel>{t('openedLink.youOpened')}</ShellLabel>
            <YStack
                borderRadius={18}
                padding={14}
                gap={10}
                backgroundColor={offer ? '$warningFill' : '$surface'}
                borderWidth={1.5}
                borderColor={closed ? '$border' : offer ? '$warningBorder' : '$primary'}
                opacity={closed ? 0.7 : 1}
            >
                <XStack alignItems="center" gap={10}>
                    <YStack width={36} height={36} borderRadius={12} backgroundColor={offer ? '$warningFill' : '$primaryFill'} alignItems="center" justifyContent="center">
                        <ShellIcon name={icon} size={18} color={offer ? 'warningText' : 'primary'} strokeWidth={2.4} />
                    </YStack>
                    <YStack flex={1} minWidth={0} gap={1}>
                        <Secondary fontSize={13} fontWeight="700">
                            {t(`openedLink.kind.${link.kind}`)}
                        </Secondary>
                        <Body fontSize={16} fontWeight="600" fontFamily="$mono" numberOfLines={1} selectable>
                            {link.id}
                        </Body>
                    </YStack>
                    {offer && left !== undefined ? (
                        <Body fontSize={13} fontWeight="800" color="$warningText" tabular flexShrink={0}>
                            {t('openedLink.expiresIn', { time: formatCountdown(left) })}
                        </Body>
                    ) : link.organizationName ? (
                        <XStack height={26} paddingHorizontal={10} borderRadius={13} backgroundColor="$surfaceRaised" alignItems="center" flexShrink={1} maxWidth="45%">
                            <Body fontSize={12} fontWeight="800" color="$textSecondary" numberOfLines={1}>
                                {link.organizationName}
                            </Body>
                        </XStack>
                    ) : null}
                </XStack>
                <Secondary fontSize={14} lineHeight={20}>
                    {closed ? t('openedLink.offerClosed') : t(`openedLink.signInToSee.${link.kind}`)}
                </Secondary>
            </YStack>
        </YStack>
    );
}

export default OpenedLinkCard;
