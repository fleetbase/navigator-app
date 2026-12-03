/**
 * The same checks as Home's card, as one list (idea A's layout, s187), on the
 * Permissions screen: what stops tracking (red, square), what slows it (amber,
 * diamond), what's fine (green, round). Fix opens the app's page in Settings or
 * the app's own dialog; Low Power Mode and Battery Saver get "How", which says
 * where the switch is, because no app can open it.
 */
import React, { useState } from 'react';
import { Platform } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { formatClock } from '../format';
import { useTranslation } from '../i18n/useTranslation';
import { ShellLabel } from '../appshell/parts';
import { FIXABLE, SEVERITY, checksFor, openMakerPowerManager, type HealthId } from './checks';
import { startFix, useHealth } from './healthStore';
import { goodTitle, problemBody, problemTitle, stillTitle } from './words';

function Mark({ kind }: { kind: 'bad' | 'warn' | 'ok' | 'locked' }) {
    if (kind === 'warn') {
        return (
            <YStack width={28} height={28} alignItems="center" justifyContent="center" flexShrink={0} accessibilityLabel="Warning">
                <YStack width={20} height={20} borderRadius={4} backgroundColor="$warningText" rotate="45deg" alignItems="center" justifyContent="center">
                    <Body fontSize={13} fontWeight="800" color="$background" rotate="-45deg">
                        !
                    </Body>
                </YStack>
            </YStack>
        );
    }
    const look = kind === 'bad' ? { bg: '$dangerText', r: 6, c: '!' } : kind === 'ok' ? { bg: '$successText', r: 14, c: '✓' } : { bg: '$textMuted', r: 14, c: '–' };
    return (
        <YStack width={28} height={28} borderRadius={look.r} backgroundColor={look.bg as never} alignItems="center" justifyContent="center" flexShrink={0}>
            <Body fontSize={14} fontWeight="800" color="$background">
                {look.c}
            </Body>
        </YStack>
    );
}

function FixButton({ label, primary, onPress, testID }: { label: string; primary: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack
            height={36}
            paddingHorizontal={14}
            borderRadius={12}
            alignItems="center"
            justifyContent="center"
            flexShrink={0}
            backgroundColor={primary ? '$primary' : '$transparent'}
            borderWidth={primary ? 0 : 1}
            borderColor="$border"
            onPress={onPress}
            pressStyle={{ opacity: 0.8 }}
            accessibilityRole="button"
            testID={testID}
        >
            <Body fontSize={14} fontWeight="800" color={primary ? '$onPrimary' : '$textPrimary'}>
                {label}
            </Body>
        </XStack>
    );
}

export function PhoneCheckList({ testID = 'phone-check' }: { testID?: string }) {
    const { t } = useTranslation();
    const health = useHealth();
    const [howOpen, setHowOpen] = useState(false);
    const ids = checksFor();
    if (!ids.length) return null;

    const bad = ids.filter((id) => health.readings[id] === false);
    const good = ids.filter((id) => health.readings[id] === true);
    const red = bad.filter((id) => SEVERITY[id] === 'red' && !health.locked[id]).length;
    const amber = bad.length - red;

    const row = (id: HealthId, first: boolean) => {
        const problem = health.readings[id] === false;
        const locked = !!health.locked[id];
        const kind = !problem ? 'ok' : locked ? 'locked' : SEVERITY[id] === 'red' ? 'bad' : 'warn';
        return (
            <YStack key={id} borderTopWidth={first ? 0 : 1} borderTopColor="$border">
                <XStack alignItems="center" gap={12} minHeight={problem ? 64 : 52} paddingVertical={10} paddingHorizontal={14} testID={`${testID}-${id}`}>
                    <Mark kind={kind} />
                    <YStack flex={1} minWidth={0} gap={2}>
                        <Body fontSize={15} lineHeight={20} fontWeight="800">
                            {problem ? (health.unchanged === id ? stillTitle(id, t) : problemTitle(id, t)) : goodTitle(id, t)}
                        </Body>
                        {problem ? (
                            <Secondary fontSize={13} lineHeight={17}>
                                {locked ? t('phoneCheck.lockedRow') : problemBody(id, t)}
                            </Secondary>
                        ) : null}
                    </YStack>
                    {problem && !locked ? (
                        FIXABLE[id] ? (
                            <FixButton label={t('phoneCheck.fix')} primary onPress={() => void startFix(id)} testID={`${testID}-${id}-fix`} />
                        ) : (
                            <FixButton label={t('phoneCheck.how')} primary={false} onPress={() => setHowOpen((open) => !open)} testID={`${testID}-${id}-how`} />
                        )
                    ) : null}
                </XStack>
                {problem && !FIXABLE[id] && howOpen ? (
                    <Secondary paddingHorizontal={14} paddingBottom={12} fontSize={13} lineHeight={18}>
                        {t(`phoneCheck.howText.${Platform.OS === 'ios' ? 'ios' : 'android'}`)}
                    </Secondary>
                ) : null}
                {problem && id === 'battery' && !locked ? (
                    <Secondary paddingHorizontal={14} paddingBottom={12} fontSize={13} lineHeight={18} color="$primary" onPress={() => void openMakerPowerManager()} accessibilityRole="button">
                        {t('phoneCheck.makerSteps')}
                    </Secondary>
                ) : null}
            </YStack>
        );
    };

    return (
        <YStack gap={12} testID={testID}>
            <YStack gap={2}>
                <Body fontSize={20} lineHeight={24} fontWeight="800">
                    {red ? t('phoneCheck.card.title', { count: red }) : bad.length ? t('phoneCheck.list.slowTitle', { count: amber }) : t('phoneCheck.ready.title')}
                </Body>
                <Secondary fontSize={14} lineHeight={19}>
                    {red ? (amber ? t('phoneCheck.list.redBodyMore', { count: amber }) : t('phoneCheck.list.redBody')) : bad.length ? t('phoneCheck.list.amberBody') : t('phoneCheck.ready.body')}
                </Secondary>
            </YStack>
            {bad.length ? (
                <>
                    <ShellLabel>{t('phoneCheck.list.needsFixing')}</ShellLabel>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                        {bad.map((id, index) => row(id, index === 0))}
                    </YStack>
                </>
            ) : null}
            {good.length ? (
                <>
                    <ShellLabel>{t('phoneCheck.list.allGood')}</ShellLabel>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" overflow="hidden">
                        {good.map((id, index) => row(id, index === 0))}
                    </YStack>
                </>
            ) : null}
            {health.checkedAt ? (
                <Secondary fontSize={13} tabular testID={`${testID}-checked`}>
                    {t('phoneCheck.list.checked', { time: formatClock(new Date(health.checkedAt).toISOString()) })}
                </Secondary>
            ) : null}
        </YStack>
    );
}

export default PhoneCheckList;
