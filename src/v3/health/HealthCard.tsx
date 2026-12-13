/**
 * Phone check, idea B (s188): a card at the top of Home, only while online and
 * only when something stops live tracking. Folded, one line; opened, one problem
 * at a time with the exact taps for this phone, then Open Settings. Back in the
 * app it re-checks (J), thanks the driver and offers the next one (H), or folds
 * away with "All set". A setting the company's profile locks stops nagging (I).
 *
 * Amber items (Low Power Mode, Battery Saver, notifications, Background App
 * Refresh) never take the card; they are in the full list on the Permissions screen.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { useTranslation } from '../i18n/useTranslation';
import { ShellButton, ShellIcon, ShellMessage, TapSteps } from '../appshell/parts';
import { problemsOf, type HealthId } from './checks';
import { clearJustFixed, setHealthFolded, skipHealth, startFix, useHealth } from './healthStore';
import { fixedTitle, problemBody, problemTitle, shortName, stepsFor, stillTitle } from './words';
import { useShade } from '../ui/shade';

/** "Choose **Always**": the choice in bold, as the board draws it. */
export function StepText({ text }: { text: string }) {
    const parts = text.split('**');
    return (
        <>
            {parts.map((part, index) =>
                index % 2 === 1 ? (
                    <Body key={index} fontSize={14} lineHeight={19} fontWeight="800">
                        {part}
                    </Body>
                ) : (
                    part
                )
            )}
        </>
    );
}

export function HealthCard({ online, onMessageDispatch, testID = 'home-phone-check' }: { online: boolean; onMessageDispatch?: () => void; testID?: string }) {
    const shade = useShade();
    const { t } = useTranslation();
    const health = useHealth();
    const [allSet, setAllSet] = useState(false);

    const problems = useMemo(() => problemsOf(health.readings, 'red').filter((id) => !health.locked[id]), [health.readings, health.locked]);
    const lockedProblem = useMemo(() => problemsOf(health.readings, 'red').find((id) => health.locked[id]), [health.readings, health.locked]);
    // Next moves the skipped one to the back of the queue.
    const ordered = useMemo(() => [...problems.filter((id) => !health.skipped.includes(id)), ...health.skipped.filter((id) => problems.includes(id))], [problems, health.skipped]);
    const current: HealthId | undefined = health.unchanged && problems.includes(health.unchanged) ? health.unchanged : ordered[0];

    // The last one fixed: "All set", then the card folds away.
    useEffect(() => {
        if (health.justFixed && problems.length === 0) {
            setAllSet(true);
            const timer = setTimeout(() => {
                setAllSet(false);
                clearJustFixed();
            }, 3000);
            return () => clearTimeout(timer);
        }
        return undefined;
    }, [health.justFixed, problems.length]);

    if (!online) return null;
    if (!problems.length && !allSet && !health.justFixed && !lockedProblem) return null;
    // Locked and nothing else: shown once, then left to the full list.
    if (!problems.length && lockedProblem && !health.unchanged && !allSet) return null;

    const total = problems.length + (health.justFixed && !allSet ? 1 : 0);
    const position = current ? Math.max(1, problems.indexOf(current) + 1) : 1;

    const frame = (children: React.ReactNode, tone: 'red' | 'green' | 'grey' = 'red') => (
        <YStack
            borderRadius={22}
            backgroundColor="$background"
            borderWidth={1.5}
            borderColor={tone === 'red' ? '$dangerBorder' : tone === 'green' ? '$successBorder' : '$border'}
            shadowColor="$shadowColor"
            shadowOpacity={shade(0.45)}
            shadowRadius={17}
            shadowOffset={{ width: 0, height: 14 }}
            elevationAndroid={8}
            overflow="hidden"
            testID={testID}
        >
            <YStack padding={14} gap={12} backgroundColor={tone === 'red' ? '$dangerFill' : tone === 'green' ? '$successFill' : '$surface'}>
                {children}
            </YStack>
        </YStack>
    );

    if (allSet) {
        return frame(<ShellMessage tone="green" mark="tick" title={t('phoneCheck.allSet.title')} body={t('phoneCheck.allSet.body')} testID={`${testID}-all-set`} />, 'green');
    }

    // J: the moment the app comes back.
    if (health.checking && health.fixing) {
        return frame(<ShellMessage tone="grey" mark="checking" title={t('phoneCheck.checking.title')} body={t('phoneCheck.checking.body')} testID={`${testID}-checking`} />, 'grey');
    }

    // H: fixed just now, thanked, the next one offered.
    if (health.justFixed && problems.length > 0) {
        const next = problems[0];
        return frame(
            <>
                <ShellMessage tone="green" mark="tick" title={fixedTitle(health.justFixed, t)} body={t('phoneCheck.fixedLeft', { count: problems.length, next: shortName(next, t) })} testID={`${testID}-fixed`} />
                <XStack gap={8}>
                    <ShellButton kind="secondary" label={t('phoneCheck.later')} onPress={() => setHealthFolded(true)} testID={`${testID}-later`} />
                    <ShellButton label={t('phoneCheck.fixNext')} onPress={() => clearJustFixed()} testID={`${testID}-fix-next`} />
                </XStack>
            </>,
            'green'
        );
    }

    // I: the company's profile locks it.
    if (lockedProblem && health.unchanged === lockedProblem) {
        return frame(
            <>
                <ShellMessage tone="grey" mark="lock" title={t('phoneCheck.locked.title')} body={t('phoneCheck.locked.body', { setting: shortName(lockedProblem, t) })} testID={`${testID}-locked`} />
                <XStack gap={8}>
                    {onMessageDispatch ? <ShellButton kind="secondary" label={t('phoneCheck.messageDispatch')} onPress={onMessageDispatch} testID={`${testID}-message`} /> : null}
                    <ShellButton kind="secondary" label={t('phoneCheck.later')} onPress={() => setHealthFolded(true)} testID={`${testID}-locked-later`} />
                </XStack>
            </>,
            'grey'
        );
    }

    if (!current) return null;

    const head = (
        <XStack alignItems="center" gap={10}>
            <YStack width={32} height={32} borderRadius={8} backgroundColor="$dangerText" alignItems="center" justifyContent="center" flexShrink={0}>
                <Body fontSize={16} fontWeight="800" color="$background">
                    !
                </Body>
            </YStack>
            <YStack flex={1} minWidth={0}>
                <Body fontSize={16} lineHeight={20} fontWeight="800" numberOfLines={1}>
                    {t('phoneCheck.card.title', { count: total })}
                </Body>
                {health.folded ? null : (
                    <Body fontSize={12} lineHeight={16} color="$dangerText" tabular>
                        {t('phoneCheck.card.position', { index: position, count: problems.length })}
                    </Body>
                )}
            </YStack>
            <YStack
                width={36}
                height={36}
                borderRadius={18}
                backgroundColor="$surfaceRaised"
                alignItems="center"
                justifyContent="center"
                onPress={() => setHealthFolded(!health.folded)}
                pressStyle={{ opacity: 0.7 }}
                accessibilityRole="button"
                accessibilityLabel={health.folded ? t('phoneCheck.card.open') : t('phoneCheck.card.fold')}
                testID={`${testID}-fold`}
            >
                <ShellIcon name={health.folded ? 'chevronDown' : 'chevronUp'} size={18} color="textPrimary" strokeWidth={2.6} />
            </YStack>
        </XStack>
    );

    // Folded: one line, "2 things stop live tracking ›".
    if (health.folded) {
        return (
            <YStack borderRadius={22} backgroundColor="$background" borderWidth={1.5} borderColor="$dangerBorder" overflow="hidden" onPress={() => setHealthFolded(false)} accessibilityRole="button" testID={`${testID}-folded`}>
                <YStack padding={12} backgroundColor="$dangerFill">
                    {head}
                </YStack>
            </YStack>
        );
    }

    const steps = [t('phoneCheck.tapOpenSettings'), ...stepsFor(current, t)];
    const unchanged = health.unchanged === current;

    return frame(
        <>
            {head}
            <XStack gap={4} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {problems.map((id, index) => (
                    <YStack key={id} flex={1} height={4} borderRadius={2} backgroundColor={index < position ? '$dangerText' : '$border'} />
                ))}
            </XStack>
            <YStack gap={4}>
                <Body fontSize={20} lineHeight={24} fontWeight="800" testID={`${testID}-problem`}>
                    {unchanged ? stillTitle(current, t) : problemTitle(current, t)}
                </Body>
                <Body fontSize={14} lineHeight={19} color="$textSecondary">
                    {problemBody(current, t)}
                </Body>
            </YStack>
            <TapSteps steps={steps.map((step, index) => <StepText key={index} text={step} />)} testID={`${testID}-steps`} />
            <XStack gap={8}>
                <ShellButton kind="outline" flex={1} label={t('phoneCheck.next')} disabled={problems.length < 2} onPress={() => skipHealth(current)} testID={`${testID}-next`} />
                <ShellButton flex={2} label={t('phoneCheck.openSettings')} onPress={() => void startFix(current)} testID={`${testID}-fix`} />
            </XStack>
        </>
    );
}

export default HealthCard;
