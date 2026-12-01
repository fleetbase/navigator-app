/**
 * Update required, as drawn: the soft banner under Home's top bar (states A),
 * idea B's sheet on Home with Later and the date (s185, states B), idea A's full
 * screen once it is needed (s184, states C), "Update after this waypoint" while a
 * waypoint is under way (states D), and "Updated to …" on the first open after
 * (states G). No signal (E) and no store (F) are the same views with the button
 * saying so.
 */
import React, { useEffect, useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XStack, YStack } from 'tamagui';
import { Body, Secondary } from '../ui/Text';
import { useTranslation } from '../i18n/useTranslation';
import { useQueue, useReachable, mutationQueue } from '../api';
import { AppMark, ShellButton, ShellIcon, ShellLabel, ShellMessage, ShellSheet } from '../appshell/parts';
import { bannerHidden, hideBannerForToday, hideSheetForADay, sheetHidden, useUpdateState, type UpdateState } from './versionPolicy';

type T = (key: string, options?: Record<string, unknown>) => string;

/** "Monday 7 December", in the driver's language. */
export function formatDay(ymd?: string, locale?: string): string {
    if (!ymd) return '';
    const [y, m, d] = ymd.split('-').map(Number);
    try {
        return new Date(y, m - 1, d).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
    } catch {
        return ymd;
    }
}

function updateLabel(state: UpdateState, t: T, reachable: boolean): string {
    if (!reachable) return t('appUpdate.needsSignal');
    if (state.via === 'link') return t('appUpdate.openLink');
    if (state.via === 'appStore') return t('appUpdate.inAppStore');
    if (state.via === 'playStore') return t('appUpdate.inPlayStore');
    return t('appUpdate.updateNow');
}

function open(url?: string) {
    if (url) void Linking.openURL(url).catch(() => undefined);
}

function call(phone?: string) {
    if (phone) void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`).catch(() => undefined);
}

/** A: one line under Home's top bar, "A new version is ready · Update ×". */
export function UpdateBanner({ testID = 'update-banner' }: { testID?: string }) {
    const { t } = useTranslation();
    const state = useUpdateState();
    const [, redraw] = useState(0);
    if (state.level !== 'soft' || bannerHidden(state.target) || !state.url) return null;
    return (
        <XStack height={48} alignItems="center" gap={10} paddingLeft={14} paddingRight={6} borderRadius={14} backgroundColor="$background" borderWidth={1} borderColor="$primaryBorder" testID={testID}>
            <YStack position="absolute" top={0} left={0} right={0} bottom={0} borderRadius={14} backgroundColor="$primaryFill" />
            <ShellIcon name="download" size={18} color="primary" strokeWidth={2.6} />
            <Body flex={1} fontSize={14} fontWeight="700" numberOfLines={1}>
                {t('appUpdate.ready')}
            </Body>
            <XStack height={36} paddingHorizontal={12} borderRadius={10} backgroundColor="$primary" alignItems="center" onPress={() => open(state.url)} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" testID={`${testID}-update`}>
                <Body fontSize={14} fontWeight="800" color="$onPrimary">
                    {t('appUpdate.update')}
                </Body>
            </XStack>
            <YStack
                width={36}
                height={36}
                alignItems="center"
                justifyContent="center"
                onPress={() => {
                    hideBannerForToday(state.target);
                    redraw((n) => n + 1);
                }}
                accessibilityRole="button"
                accessibilityLabel={t('appUpdate.hideToday')}
                testID={`${testID}-hide`}
            >
                <ShellIcon name="close" size={18} color="textSecondary" strokeWidth={2.6} />
            </YStack>
        </XStack>
    );
}

function WhatsNew({ notes, t }: { notes: string[]; t: T }) {
    if (!notes.length) return null;
    return (
        <YStack gap={8} testID="update-whats-new">
            <ShellLabel>{t('appUpdate.whatsNew')}</ShellLabel>
            {notes.map((note, index) => (
                <XStack key={index} alignItems="flex-start" gap={10}>
                    <YStack paddingTop={2}>
                        <ShellIcon name="tick" size={16} color="successText" strokeWidth={2.8} />
                    </YStack>
                    <Body flex={1} fontSize={14} lineHeight={19} color="$textSecondary">
                        {note}
                    </Body>
                </XStack>
            ))}
        </YStack>
    );
}

/**
 * B: idea B's sheet. Rises on Home once while nothing is in progress; Later hides
 * it for a day (on the last day Later reads "Tomorrow"). `whatsNew` reuses it for
 * the three lines after an update.
 */
export function UpdateSheet({ visible, onClose, whatsNew, testID = 'update-sheet' }: { visible: boolean; onClose: () => void; whatsNew?: boolean; testID?: string }) {
    const { t, locale } = useTranslation();
    const state = useUpdateState();
    const reachable = useReachable();
    const tomorrow = state.level === 'dated' && state.daysLeft === 1;
    const name = state.appName;
    return (
        <ShellSheet visible={visible} onClose={onClose} dismissLabel={t('appUpdate.later')} testID={testID}>
            <XStack alignItems="center" gap={14}>
                <AppMark name={name} size={56} radius={14} fontSize={26} />
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={20} lineHeight={24} fontWeight="800" accessibilityRole="header">
                        {whatsNew ? t('appUpdate.updatedTo', { version: state.installed }) : tomorrow ? t('appUpdate.neededTomorrow') : t('appUpdate.ready')}
                    </Body>
                    {tomorrow && !whatsNew ? (
                        <Secondary fontSize={13} lineHeight={18} color="$warningText">
                            {t('appUpdate.stopsFrom', { date: formatDay(state.requiredFrom, locale) })}
                        </Secondary>
                    ) : (
                        <Secondary fontSize={14}>
                            {name} <Secondary fontSize={14} fontFamily="$mono">{whatsNew ? state.installed : state.target}</Secondary>
                        </Secondary>
                    )}
                </YStack>
            </XStack>
            {!whatsNew && state.level === 'dated' && !tomorrow ? (
                <XStack alignItems="center" gap={10} paddingVertical={10} paddingHorizontal={12} borderRadius={12} backgroundColor="$warningFill" borderWidth={1} borderColor="$warningBorder" testID={`${testID}-date`}>
                    <ShellIcon name="calendar" size={18} color="warningText" strokeWidth={2.4} />
                    <Body flex={1} fontSize={14} lineHeight={19} color="$textPrimary">
                        {t('appUpdate.neededFromBefore')}
                        <Body fontSize={14} lineHeight={19} fontWeight="800" color="$warningText">
                            {formatDay(state.requiredFrom, locale)}
                        </Body>
                        {t('appUpdate.neededFromAfter')}
                    </Body>
                </XStack>
            ) : null}
            <WhatsNew notes={state.notes} t={t} />
            {whatsNew ? (
                <XStack>
                    <ShellButton label={t('appUpdate.done')} onPress={onClose} height={56} testID={`${testID}-done`} />
                </XStack>
            ) : (
                <XStack gap={8}>
                    <ShellButton
                        kind="secondary"
                        label={tomorrow ? t('appUpdate.tomorrow') : t('appUpdate.later')}
                        height={56}
                        onPress={() => {
                            hideSheetForADay(state.target);
                            onClose();
                        }}
                        testID={`${testID}-later`}
                    />
                    <ShellButton flex={2} label={state.via === 'link' ? t('appUpdate.openLink') : t('appUpdate.updateNow')} height={56} disabled={!reachable || !state.url} onPress={() => open(state.url)} testID={`${testID}-update`} />
                </XStack>
            )}
        </ShellSheet>
    );
}

/** Whether idea B's sheet should rise now (dated, not hidden with Later today). */
export function useUpdateSheetDue(): boolean {
    const state = useUpdateState();
    return state.level === 'dated' && !!state.url && !sheetHidden(state.target);
}

/** What the waiting work is, "a photo, a signature, 1 waypoint completed", as far as the queue can say. */
function useWaiting(): number {
    const { pendingCount, failedCount } = useQueue(mutationQueue);
    return pendingCount + failedCount;
}

/**
 * C: idea A's full screen. Covers everything: no tab bar, no back. Calling
 * dispatch and signing out stay reachable. Without a store (F) the button opens
 * the company's link; with no signal (E) it says it needs signal.
 */
export function ForcedUpdateScreen({ organizationName, onSignOut, testID = 'update-forced' }: { organizationName: string; onSignOut?: () => void; testID?: string }) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const state = useUpdateState();
    const reachable = useReachable();
    const waiting = useWaiting();
    const org = organizationName || t('appUpdate.yourCompany');
    const noStore = state.via === 'link';
    return (
        <YStack position="absolute" top={0} left={0} right={0} bottom={0} backgroundColor="$background" zIndex={1000} testID={testID}>
            <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 52, paddingBottom: Math.max(insets.bottom, 16) + 12 }} bounces={false}>
                <YStack paddingHorizontal={16} alignItems="center" gap={18}>
                    <YStack>
                        <AppMark name={state.appName} size={96} radius={24} fontSize={44} />
                        <YStack position="absolute" right={-10} bottom={-10} width={40} height={40} borderRadius={20} backgroundColor="$primary" borderWidth={3} borderColor="$background" alignItems="center" justifyContent="center">
                            <ShellIcon name="download" size={18} color="onPrimary" strokeWidth={2.8} />
                        </YStack>
                    </YStack>
                    <YStack gap={8} alignItems="center">
                        <ShellLabel tone="brand">{t('appUpdate.forced.label')}</ShellLabel>
                        <Body fontSize={28} lineHeight={32} fontWeight="800" textAlign="center" letterSpacing={-0.5} accessibilityRole="header">
                            {noStore ? t('appUpdate.noStore.title', { organization: org }) : t('appUpdate.forced.title', { app: state.appName })}
                        </Body>
                        <Secondary fontSize={15} lineHeight={21} textAlign="center">
                            {noStore ? t('appUpdate.noStore.body') : t('appUpdate.forced.body', { organization: org })}
                        </Secondary>
                    </YStack>
                </YStack>
                <YStack paddingHorizontal={16} paddingTop={24} gap={12}>
                    <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border">
                        <XStack minHeight={48} alignItems="center" paddingHorizontal={14} gap={12}>
                            <Secondary flex={1} fontSize={14}>
                                {t('appUpdate.forced.onPhone')}
                            </Secondary>
                            <Body fontSize={14} fontFamily="$mono" fontWeight="600">
                                {state.build ? `${state.installed} (${state.build})` : state.installed}
                            </Body>
                        </XStack>
                        <XStack minHeight={48} alignItems="center" paddingHorizontal={14} gap={12} borderTopWidth={1} borderTopColor="$border">
                            <Secondary flex={1} fontSize={14}>
                                {t('appUpdate.forced.needed')}
                            </Secondary>
                            <Body fontSize={14} fontFamily="$mono" fontWeight="600" color="$successText">
                                {t('appUpdate.forced.orLater', { version: state.target ?? '' })}
                            </Body>
                        </XStack>
                    </YStack>
                    <XStack alignItems="flex-start" gap={12} padding={14} borderRadius={16} backgroundColor="$successFill" borderWidth={1} borderColor="$successBorder">
                        <ShellIcon name="shield" size={20} color="successText" strokeWidth={2.4} />
                        <Body flex={1} fontSize={14} lineHeight={20} color="$textPrimary">
                            {waiting ? t('appUpdate.forced.safeWaiting', { count: waiting }) : t('appUpdate.forced.safe')}
                        </Body>
                    </XStack>
                </YStack>
                <YStack flex={1} />
                <YStack paddingHorizontal={16} paddingTop={12} gap={8}>
                    <XStack>
                        <ShellButton label={updateLabel(state, t, reachable)} height={60} fontSize={18} disabled={!reachable || !state.url} onPress={() => open(state.url)} testID={`${testID}-update`} />
                    </XStack>
                    {state.dispatchPhone ? (
                        <XStack height={48} alignItems="center" justifyContent="center" onPress={() => call(state.dispatchPhone)} accessibilityRole="button" testID={`${testID}-call`}>
                            <Body fontSize={15} fontWeight="700" color="$textSecondary" tabular>
                                {t('appUpdate.callDispatch', { phone: state.dispatchPhone })}
                            </Body>
                        </XStack>
                    ) : null}
                    {onSignOut ? (
                        <XStack height={40} alignItems="center" justifyContent="center" onPress={onSignOut} accessibilityRole="button" testID={`${testID}-sign-out`}>
                            <Body fontSize={14} fontWeight="700" color="$textMuted">
                                {t('appUpdate.signOut')}
                            </Body>
                        </XStack>
                    ) : null}
                </YStack>
            </ScrollView>
        </YStack>
    );
}

/** D: forced, but a waypoint is under way: finish it first. Never lands mid-signature or mid-scan. */
export function DeferredUpdateCard({ testID = 'update-deferred' }: { testID?: string }) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    return (
        <YStack position="absolute" left={12} right={12} top={insets.top + 8} zIndex={900} pointerEvents="none" testID={testID}>
            <YStack borderRadius={16} backgroundColor="$background" overflow="hidden">
                <ShellMessage tone="amber" mark="download" title={t('appUpdate.deferred.title')} body={t('appUpdate.deferred.body')} />
            </YStack>
        </YStack>
    );
}

/** G: a toast for five seconds on the first open after an update; What's new opens the three lines. */
export function UpdatedToast({ version, onWhatsNew, onDone, testID = 'update-updated' }: { version: string; onWhatsNew?: () => void; onDone: () => void; testID?: string }) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    useEffect(() => {
        const timer = setTimeout(onDone, 5000);
        return () => clearTimeout(timer);
    }, [onDone]);
    return (
        <YStack position="absolute" left={16} right={16} bottom={insets.bottom + 96} zIndex={900} testID={testID}>
            <XStack height={52} alignItems="center" gap={12} paddingHorizontal={16} borderRadius={16} backgroundColor="$background" borderWidth={1} borderColor="$successBorder" overflow="hidden">
                <YStack position="absolute" top={0} left={0} right={0} bottom={0} backgroundColor="$successFill" />
                <ShellIcon name="tick" size={18} color="successText" strokeWidth={2.8} />
                <Body flex={1} fontSize={15} fontWeight="700" color="$successText" numberOfLines={1}>
                    {t('appUpdate.updatedTo', { version })}
                </Body>
                {onWhatsNew ? (
                    <Body fontSize={14} fontWeight="800" color="$primary" onPress={onWhatsNew} accessibilityRole="button" testID={`${testID}-whats-new`}>
                        {t('appUpdate.whatsNewLink')}
                    </Body>
                ) : null}
            </XStack>
        </YStack>
    );
}

