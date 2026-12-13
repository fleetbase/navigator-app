/**
 * An update on an issue the driver reported — design round 3, Issues D ("the
 * update comes to you").
 *
 * When dispatch moves an issue or writes a note on it, FleetOps sends the
 * driver a push (IssueUpdated) and an `issue.updated` event on their channel.
 * A tapped push opens this sheet over whatever is on screen, the map included;
 * with the app open, a banner comes down first, and tapping it opens the sheet.
 *
 * The sheet says what changed (the status, from and to), who and when, and
 * dispatch's note; one-tap replies are sent as a note on the issue, and "Open
 * the issue" goes to the whole thread (Issues C).
 *
 * While the driver is driving, nothing comes down: the update waits, counted
 * on the Me tab, and the banner shows once they have stopped.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spinner, XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { SheetModal } from '../ui/SheetModal';
import { useTranslation } from '../i18n/useTranslation';
import { useDeviceLocation } from '../shell';
import { headingOf, useAttachIssuePhotos, useIssueActions, useIssueDetail, useIssues } from '../data/useIssues';
import { hasNewReply, markIssueSeen, setIssueNewReplies, useIssueSeenVersion, useLatestIssueUpdate, type IssueUpdateSignal } from '../data/issueFollow';
import { navigateWhenReady, navigationRef } from '../navigation/navigationRef';
import { openPhotoCamera } from './camera/session';
import { groupOf } from './me/issueTaxonomy';
import { IssueIcon, RoundIconButton, StatusChip, clockOf, groupLabel } from './me/issueParts';
import { buildThread, clockIn, latestFromDispatch, latestNoteFromDispatch, newestAt } from './me/issueThread';
import { useShade } from '../ui/shade';

type T = (key: string, options?: Record<string, unknown>) => string;

/** Faster than this between two fixes is driving: about 15 km/h. */
const DRIVING_MPS = 4;

function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
    const rad = Math.PI / 180;
    const dLat = (b.latitude - a.latitude) * rad;
    const dLng = (b.longitude - a.longitude) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Whether the phone is moving at driving speed, from the fixes the app already
 * has. Stopped once no faster move has been seen for half a minute.
 */
export function useIsDriving(): boolean {
    const coordinates = useDeviceLocation();
    const last = useRef<{ latitude: number; longitude: number; at: number } | null>(null);
    const movedAt = useRef(0);
    const [driving, setDriving] = useState(false);

    useEffect(() => {
        if (!coordinates) return;
        const now = Date.now();
        const held = last.current;
        if (held && now > held.at) {
            const speed = distanceMeters(held, coordinates) / ((now - held.at) / 1000);
            if (speed >= DRIVING_MPS) movedAt.current = now;
        }
        last.current = { latitude: coordinates.latitude, longitude: coordinates.longitude, at: now };
        setDriving(now - movedAt.current < 30_000);
    }, [coordinates]);

    // Stopped with no new fix coming in: let the half minute run out.
    useEffect(() => {
        if (!driving) return;
        const timer = setTimeout(() => setDriving(Date.now() - movedAt.current < 30_000), 31_000);
        return () => clearTimeout(timer);
    }, [driving, coordinates]);

    return driving;
}

/** The issue screen for this issue is already in front: it shows the update itself. */
function issueOnScreen(issueId: string): boolean {
    try {
        const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
        const params = (route?.params ?? {}) as { issueId?: string; issue?: { id?: string } };
        return route?.name === 'IssueDetail' && (params.issueId === issueId || params.issue?.id === issueId);
    } catch {
        return false;
    }
}

export function openIssue(issueId: string): void {
    navigateWhenReady(() => navigationRef.navigate('Account', { screen: 'IssueDetail', params: { issueId }, initial: false }));
}

/* -- The banner, when the app is open. ------------------------------------------------- */

function Banner({ title, body, onPress, onGone, t }: { title: string; body: string; onPress: () => void; onGone: () => void; t: T }) {
    const shade = useShade();
    const insets = useSafeAreaInsets();
    const drop = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        Animated.timing(drop, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        AccessibilityInfo.announceForAccessibility(`${title}. ${body}`);
        const timer = setTimeout(onGone, 7000);
        return () => clearTimeout(timer);
    }, [drop, title, body, onGone]);
    return (
        <Animated.View
            pointerEvents="box-none"
            style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 4, opacity: drop, transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }] }}
        >
            <XStack
                gap={12}
                paddingVertical={12}
                paddingHorizontal={14}
                borderRadius={20}
                backgroundColor="$surfaceRaised"
                borderWidth={1}
                borderColor="$border"
                shadowColor="$shadowColor"
                shadowOpacity={shade(0.5)}
                shadowRadius={14}
                shadowOffset={{ width: 0, height: 12 }}
                elevationAndroid={8}
                onPress={onPress}
                pressStyle={{ opacity: 0.85 }}
                accessibilityRole="button"
                accessibilityLabel={`${title}. ${body}`}
                testID="issue-update-banner"
            >
                <YStack width={36} height={36} borderRadius={10} backgroundColor="$primary" alignItems="center" justifyContent="center" flexShrink={0}>
                    <IssueIcon name="warning" size={18} strokeWidth={2.4} color="onPrimary" />
                </YStack>
                <YStack flex={1} minWidth={0} gap={2}>
                    <Body fontSize={14} lineHeight={18} fontWeight="800" numberOfLines={1}>
                        {title}
                    </Body>
                    <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={2}>
                        {body}
                    </Body>
                </YStack>
                <Body fontSize={12} lineHeight={16} tone="secondary">
                    {t('issues.update.now')}
                </Body>
            </XStack>
        </Animated.View>
    );
}

/* -- The sheet. ------------------------------------------------------------------------- */

function UpdateSheet({ issueId, onClose, t }: { issueId: string; onClose: () => void; t: T }) {
    const insets = useSafeAreaInsets();
    const { issue, events, loaded } = useIssueDetail(issueId);
    const { addNote, busy } = useIssueActions(issueId);
    const { attach } = useAttachIssuePhotos();
    const [sent, setSent] = useState<string | null>(null);
    // The reply being sent, for its spinner.
    const [replying, setReplying] = useState<string | null>(null);

    const items = useMemo(() => (issue ? buildThread(issue, events) : []), [issue, events]);
    const latest = latestFromDispatch(items);
    const note = latestNoteFromDispatch(items);
    // The status change that came with it, when there was one just before (or as) the note.
    const change = useMemo(() => {
        for (let i = items.length - 1; i >= 0; i -= 1) {
            const item = items[i];
            if (item.kind === 'status' && !item.mine) return item;
            if (item.kind === 'note' && item.mine) return undefined;
        }
        return undefined;
    }, [items]);

    const newest = issue ? newestAt(issue, events) : undefined;
    useEffect(() => {
        if (issue?.id && newest) markIssueSeen(issue.id, newest);
    }, [issue?.id, newest]);

    const reply = useCallback(
        async (text: string) => {
            if (replying) return;
            setReplying(text);
            try {
                const outcome = await addNote(text);
                if (outcome !== 'failed') setSent(text);
            } finally {
                setReplying(null);
            }
        },
        [addNote, replying]
    );

    const photo = useCallback(() => {
        if (!issue) return;
        onClose();
        // The camera lives in the Me stack; the photos go to the issue from here.
        openPhotoCamera(
            { navigate: (name: string, params?: object) => navigateWhenReady(() => navigationRef.navigate('Account', { screen: name, params, initial: false })) },
            {
                options: {
                    eyebrow: t('issues.thread.cameraEyebrow', { id: issue.issue_id ?? '' }),
                    title: headingOf(issue).heading || t('issues.untitled'),
                    instruction: t('issues.create.cameraInstruction'),
                    minimum: 0,
                    maximum: 5,
                    limitOf: 'problem',
                    closeLabel: t('issues.create.cameraClose'),
                },
                onDone: (photos) => void attach(issue.id, photos),
            }
        );
    }, [attach, issue, onClose, t]);

    const at = clockOf(latest?.at);
    const who = latest?.actor ? `${latest.actor.split(/\s+/)[0]} · ${at}` : at;
    const clock = clockIn(note?.text);
    const replies = [t('issues.update.onMyWay'), clock ? t('issues.update.cantMakeAt', { time: clock }) : t('issues.update.cantMake')];

    return (
        <YStack paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 12} gap={12} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$surface" borderTopWidth={1} borderColor="$border" testID="issue-update-sheet">
            <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} />
            {!issue ? (
                <YStack height={160} alignItems="center" justifyContent="center">
                    <Spinner />
                </YStack>
            ) : (
                <>
                    <XStack alignItems="center" justifyContent="space-between" gap={12}>
                        <YStack flex={1} minWidth={0} gap={2}>
                            <Body fontSize={22} lineHeight={28} fontWeight="800" letterSpacing={-0.44} accessibilityRole="header" numberOfLines={2}>
                                {headingOf(issue).heading || t('issues.untitled')}
                            </Body>
                            <Body fontSize={14} lineHeight={19} tone="secondary" numberOfLines={1}>
                                <Body fontFamily="$mono" fontSize={14} tone="secondary">
                                    {issue.issue_id ?? ''}
                                </Body>
                                {issue.vehicle_name ? ` · ${issue.vehicle_name}` : ''}
                            </Body>
                        </YStack>
                        <RoundIconButton icon="close" label={t('common.close')} onPress={onClose} testID="issue-update-close" />
                    </XStack>

                    <XStack alignItems="center" gap={8}>
                        {change?.from ? (
                            <>
                                <StatusChip status={change.from} t={t} />
                                <IssueIcon name="arrow" size={16} strokeWidth={2.6} color="textSecondary" />
                            </>
                        ) : null}
                        <StatusChip status={change?.to ?? issue.status} t={t} />
                        {who ? (
                            <Body marginLeft="auto" fontSize={14} lineHeight={19} tone="secondary" numberOfLines={1}>
                                {who}
                            </Body>
                        ) : null}
                    </XStack>

                    {note ? (
                        <YStack paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surfaceRaised" testID="issue-update-note">
                            <Body fontSize={16} lineHeight={22} selectable>
                                {note.text}
                            </Body>
                        </YStack>
                    ) : loaded && change ? (
                        <Body fontSize={15} lineHeight={21} color="$textSecondary">
                            {t('issues.update.nowIn', { status: groupLabel(groupOf(change.to), t) })}
                        </Body>
                    ) : null}

                    {sent ? (
                        <XStack alignItems="center" gap={8} minHeight={44} testID="issue-update-sent">
                            <IssueIcon name="tick" size={16} strokeWidth={3.4} color="successText" />
                            <Body fontSize={15} lineHeight={20} fontWeight="700" color="$successText" numberOfLines={2} flexShrink={1}>
                                {t('issues.update.sent', { text: sent })}
                            </Body>
                        </XStack>
                    ) : groupOf(issue.status) !== 'closed' ? (
                        <XStack gap={8} flexWrap="wrap" testID="issue-update-replies">
                            {replies.map((text, i) => (
                                <XStack key={i} height={44} paddingHorizontal={14} alignItems="center" borderRadius={22} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" opacity={busy && replying !== text ? 0.5 : 1} onPress={busy || replying ? undefined : () => void reply(text)} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityState={{ busy: replying === text }} testID={`issue-update-reply-${i}`}>
                                    <Body fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1} opacity={replying === text ? 0 : 1}>
                                        {text}
                                    </Body>
                                    {replying === text ? (
                                        <YStack position="absolute" top={0} right={0} bottom={0} left={0} alignItems="center" justifyContent="center">
                                            <Spinner size="small" color={'$textPrimary' as never} />
                                        </YStack>
                                    ) : null}
                                </XStack>
                            ))}
                            <XStack height={44} paddingHorizontal={14} gap={6} alignItems="center" borderRadius={22} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" onPress={photo} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" testID="issue-update-photo">
                                <IssueIcon name="camera" size={16} strokeWidth={2.4} color="textPrimary" />
                                <Body fontSize={14} lineHeight={18} fontWeight="700">
                                    {t('issues.update.photo')}
                                </Body>
                            </XStack>
                        </XStack>
                    ) : null}

                    <XStack
                        height={60}
                        marginTop={4}
                        alignItems="center"
                        justifyContent="center"
                        borderRadius={16}
                        backgroundColor="$primary"
                        onPress={() => {
                            onClose();
                            openIssue(issueId);
                        }}
                        pressStyle={{ opacity: 0.85 }}
                        accessibilityRole="button"
                        testID="issue-update-open"
                    >
                        <Body fontSize={18} lineHeight={23} fontWeight="800" color="$onPrimary">
                            {t('issues.update.open')}
                        </Body>
                    </XStack>
                </>
            )}
        </YStack>
    );
}

/* -- The host: hears updates, holds them while driving. ------------------------------------- */

/** The Me tab's count: issues with a new reply from dispatch (Issues B). */
function NewReplyCounter({ driverId }: { driverId?: string }) {
    const { issues } = useIssues(driverId);
    const version = useIssueSeenVersion();
    useEffect(() => {
        setIssueNewReplies((issues ?? []).filter((issue) => hasNewReply(issue)).length);
    }, [issues, version]);
    return null;
}

export function IssueUpdateHost({ driverId }: { driverId?: string }) {
    const { t } = useTranslation();
    const signal = useLatestIssueUpdate();
    const driving = useIsDriving();
    const [banner, setBanner] = useState<IssueUpdateSignal | null>(null);
    const [held, setHeld] = useState<IssueUpdateSignal | null>(null);
    const [sheet, setSheet] = useState<string | null>(null);
    const handled = useRef(0);
    const lastShown = useRef<{ issueId: string; at: number } | null>(null);

    useEffect(() => {
        if (!signal || signal.at === handled.current) return;
        handled.current = signal.at;
        // The same update by push and by socket: once.
        const dup = lastShown.current && lastShown.current.issueId === signal.issueId && signal.at - lastShown.current.at < 10_000 && !signal.opened;
        if (dup) return;
        if (signal.opened) {
            // The driver tapped it: open now, whatever they are doing.
            setBanner(null);
            setHeld(null);
            setSheet(signal.issueId);
        } else if (issueOnScreen(signal.issueId)) {
            return;
        } else if (driving) {
            // Kept for later; the Me tab's count says it is there.
            setHeld(signal);
        } else {
            setBanner(signal);
        }
        lastShown.current = { issueId: signal.issueId, at: signal.at };
    }, [signal, driving]);

    // Stopped: what came in on the road comes down now.
    useEffect(() => {
        if (!driving && held) {
            setBanner(held);
            setHeld(null);
        }
    }, [driving, held]);

    const closeBanner = useCallback(() => setBanner(null), []);

    return (
        <>
            <NewReplyCounter driverId={driverId} />
            {banner && !sheet ? (
                <BannerFor
                    signal={banner}
                    t={t}
                    onPress={() => {
                        setSheet(banner.issueId);
                        setBanner(null);
                    }}
                    onGone={closeBanner}
                />
            ) : null}
            <SheetModal visible={!!sheet} onClose={() => setSheet(null)} dismissLabel={t('common.dismiss')} testID="issue-update">
                {sheet ? <UpdateSheet issueId={sheet} onClose={() => setSheet(null)} t={t} /> : null}
            </SheetModal>
        </>
    );
}

/** The banner's words: the push's own, or, for a socket event, read from the issue. */
function BannerFor({ signal, onPress, onGone, t }: { signal: IssueUpdateSignal; onPress: () => void; onGone: () => void; t: T }) {
    const { issue, events } = useIssueDetail(signal.title && signal.body ? undefined : signal.issueId);
    let title = signal.title;
    let body = signal.body;
    if ((!title || !body) && issue) {
        const items = buildThread(issue, events);
        const latest = latestFromDispatch(items);
        title = t('issues.update.title', { status: groupLabel(groupOf(issue.status), t) });
        const heading = headingOf(issue).heading || t('issues.untitled');
        body = latest?.kind === 'note' ? `${heading}: "${latest.text}"` : `${heading}: ${t('issues.update.nowIn', { status: groupLabel(groupOf(issue.status), t) })}`;
    }
    if (!title || !body) return null;
    return <Banner title={title} body={body} onPress={onPress} onGone={onGone} t={t} />;
}

export default IssueUpdateHost;
