/**
 * One issue — design round 3, Issues C ("the issue thread") with the states
 * board (C–J).
 *
 * Opened from the list, an update (Issues D), the order or a past inspection.
 * On top, where it stands in the driver's four steps (Reported, Seen, In
 * progress, Resolved) and what it is about. Under that, everything that
 * happened as one thread, newest at the bottom: the report and its photos,
 * status and urgency changes, dispatch's notes and the driver's replies. A note
 * or a photo can be added any time; both are kept on the phone without signal
 * and sent later.
 *
 * The ••• menu: "It's fixed" (a note asking dispatch to resolve it, state D)
 * and, once resolved, "Close it" or "Still happening? Reopen" (states E and F).
 * Whether a driver may close or reopen is the organisation's choice (FleetOps →
 * Settings → Navigator App); where it keeps closing for dispatch, the driver is
 * told so instead (state H). A closed issue reads only (state G).
 *
 * "Seen" is the first status past "filed", or the first thing dispatch did.
 * The server's own words for a status ("Status changed from …") are not shown:
 * the thread says it in the driver's four words.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Image, type ScrollView as RNScrollView, type TextInput } from 'react-native';
import { checkNotifications, openSettings, requestNotifications } from 'react-native-permissions';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Spinner, XStack, YStack } from 'tamagui';
import { ScrollView } from '../ui/Scroll';
import { Body } from '../ui/Text';
import { SheetModal } from '../ui/SheetModal';
import { useTranslation } from '../i18n/useTranslation';
import { useScreenStyle } from '../ui/useScreenStyle';
import { headingOf, useAttachIssuePhotos, useIssueActions, useIssueDetail, type IssueRecord } from '../data/useIssues';
import { markIssueSeen } from '../data/issueFollow';
import type { PhotoCameraOptions } from './camera/PhotoCamera';
import { FootBar, InlineInput, KeyboardFrame, RevealInput, keyboardScrollProps, useKeyboardReveal } from './inspection/parts';
import { groupOf, needsYou } from './me/issueTaxonomy';
import {
    IssueButton,
    IssueHeader,
    IssueIcon,
    IssueMessage,
    PriorityChip,
    RoundIconButton,
    StatusChip,
    StepBar,
    Sx,
    categoryText,
    dayAndClock,
    dispatchName,
    groupLabel,
    priorityLabel,
    threadTime,
    typeLabel,
    type StepState,
} from './me/issueParts';
import { buildThread, isSeen, lastStatusChange, latestNoteFromDispatch, newestAt, type ThreadItem } from './me/issueThread';
import { useTopInset } from '../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;

const MAX_PHOTOS = 5;

/** A note written here, until the history has it. */
interface PendingNote {
    key: string;
    text: string;
    state: 'sending' | 'queued' | 'sent';
}

/* -- The thread. ------------------------------------------------------------------- */

function Event({ at, children, testID }: { at?: string | null; children: ReactNode; testID?: string }) {
    return (
        <XStack gap={10} testID={testID}>
            <Body width={42} flexShrink={0} paddingTop={2} fontSize={12} lineHeight={16} tone="secondary" tabular numberOfLines={1}>
                {threadTime(at)}
            </Body>
            <YStack flex={1} minWidth={0} gap={6}>
                {children}
            </YStack>
        </XStack>
    );
}

function Bubble({ mine, from, children }: { mine?: boolean; from?: string; children: string }) {
    return (
        <YStack paddingVertical={10} paddingHorizontal={12} borderRadius={14} backgroundColor={mine ? '$primaryFill' : '$surfaceRaised'}>
            {from ? (
                <Body fontSize={13} lineHeight={18} fontWeight="800" color="$infoText">
                    {from}
                </Body>
            ) : null}
            <Body fontSize={14} lineHeight={19} selectable>
                {children}
            </Body>
        </YStack>
    );
}

/** A quiet line of what happened, with the words that matter in bold. */
function SysLine({ parts }: { parts: { text: string; bold?: 'plain' | 'info' }[] }) {
    return (
        <Body fontSize={13} lineHeight={18} tone="secondary">
            {parts.map((part, i) =>
                part.bold ? (
                    <Body key={i} fontSize={13} lineHeight={18} fontWeight="800" color={part.bold === 'info' ? '$infoText' : '$textSecondary'}>
                        {part.text}
                    </Body>
                ) : (
                    part.text
                )
            )}
        </Body>
    );
}

function Thumbs({ urls, label }: { urls: string[]; label: string }) {
    return (
        <XStack gap={6} flexWrap="wrap" accessibilityRole="list" accessibilityLabel={label}>
            {urls.map((url, i) => (
                <YStack key={`${i}-${url}`} width={52} height={52} borderRadius={10} overflow="hidden" borderWidth={1.5} borderColor="$textMuted" backgroundColor="$surfaceRaised">
                    <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
                </YStack>
            ))}
        </XStack>
    );
}

/** Says a status in the thread: "Amy, dispatch moved it to In progress", "You reopened it". */
function statusParts(item: Extract<ThreadItem, { kind: 'status' }>, t: T): { text: string; bold?: 'plain' | 'info' }[] {
    const word = groupLabel(groupOf(item.to), t);
    const reopened = String(item.to).replace(/-/g, '_') === 're_opened';
    if (item.mine) {
        if (reopened) return [{ text: t('issues.thread.youReopened') }];
        if (groupOf(item.to) === 'closed') return [{ text: t('issues.thread.youClosed') }];
        return [{ text: t('issues.thread.youMoved') }, { text: word, bold: 'info' }];
    }
    const who = item.actor ? dispatchName(item.actor, t) : undefined;
    if (!who) return [{ text: t('issues.thread.nowStatus') }, { text: word, bold: 'info' }];
    return [{ text: who, bold: 'plain' }, { text: t('issues.thread.movedItTo') }, { text: word, bold: 'info' }];
}

function ThreadRow({ item, issue, t, sentTick }: { item: ThreadItem; issue: IssueRecord; t: T; sentTick?: boolean }) {
    switch (item.kind) {
        case 'report':
            return (
                <Event at={item.at} testID="thread-report">
                    {item.text ? <Bubble mine>{item.text}</Bubble> : null}
                    {item.photos.length ? <Thumbs urls={item.photos} label={t('issues.thread.photos', { count: item.photos.length })} /> : null}
                    <Body fontSize={13} lineHeight={18} tone="secondary">
                        {issue.reporter_name && issue.reporter_name !== issue.driver_name ? t('issues.thread.reportedBy', { name: issue.reporter_name }) : t('issues.thread.youReported')}
                    </Body>
                </Event>
            );
        case 'note':
            return (
                <Event at={item.at} testID={`thread-note-${item.id}`}>
                    <Bubble mine={item.mine} from={item.mine ? undefined : dispatchName(item.actor, t)}>
                        {item.text}
                    </Bubble>
                    {item.mine && sentTick ? (
                        <XStack alignItems="center" gap={6}>
                            <IssueIcon name="tick" size={12} strokeWidth={3.6} color="textSecondary" />
                            <Body fontSize={13} lineHeight={18} tone="secondary">
                                {t('issues.thread.sent')}
                            </Body>
                        </XStack>
                    ) : null}
                </Event>
            );
        case 'photos':
            return (
                <Event at={item.at} testID={`thread-photos-${item.id}`}>
                    <Thumbs urls={item.urls} label={t('issues.thread.photos', { count: item.urls.length })} />
                    <SysLine parts={item.mine ? [{ text: t('issues.thread.youAddedPhotos', { count: item.urls.length }) }] : [{ text: dispatchName(item.actor, t), bold: 'plain' }, { text: t('issues.thread.addedPhotos', { count: item.urls.length }) }]} />
                </Event>
            );
        case 'removed':
            return (
                <Event at={item.at}>
                    <SysLine parts={item.mine ? [{ text: t('issues.thread.youRemovedPhoto') }] : [{ text: dispatchName(item.actor, t), bold: 'plain' }, { text: t('issues.thread.removedPhoto') }]} />
                </Event>
            );
        case 'status':
            return (
                <Event at={item.at} testID={`thread-status-${item.id}`}>
                    <SysLine parts={statusParts(item, t)} />
                </Event>
            );
        case 'priority':
            return (
                <Event at={item.at}>
                    <SysLine parts={[...(item.mine ? [{ text: t('issues.thread.youChangedUrgency') }] : [{ text: dispatchName(item.actor, t), bold: 'plain' as const }, { text: t('issues.thread.changedUrgency') }]), { text: priorityLabel(item.to, t) ?? item.to, bold: 'plain' }]} />
                </Event>
            );
        default:
            return null;
    }
}

/* -- Notifications off (state J). ---------------------------------------------------- */

function useNotificationsOff(): { off: boolean; turnOn: () => void } {
    const [off, setOff] = useState(false);
    useEffect(() => {
        let live = true;
        checkNotifications()
            .then(({ status }) => {
                if (live) setOff(status === 'denied' || status === 'blocked');
            })
            .catch(() => undefined);
        return () => {
            live = false;
        };
    }, []);
    const turnOn = useCallback(() => {
        requestNotifications(['alert', 'sound', 'badge'])
            .then(({ status }) => {
                if (status === 'granted') setOff(false);
                else void openSettings().catch(() => undefined);
            })
            .catch(() => void openSettings().catch(() => undefined));
    }, []);
    return { off, turnOn };
}

/* -- A sheet with one note to write (states D and F). --------------------------------- */

function NoteSheet({
    visible,
    title,
    label,
    placeholder,
    caption,
    action,
    busy,
    required,
    onSubmit,
    onClose,
    t,
    testID,
}: {
    visible: boolean;
    title: string;
    label: string;
    placeholder?: string;
    caption: string;
    action: string;
    busy?: boolean;
    required?: boolean;
    onSubmit: (text: string) => void;
    onClose: () => void;
    t: T;
    testID: string;
}) {
    const insets = useSafeAreaInsets();
    const [text, setText] = useState('');
    useEffect(() => {
        if (visible) setText('');
    }, [visible]);
    const ready = !required || text.trim().length > 0;
    return (
        <SheetModal visible={visible} onClose={onClose} dismissLabel={t('common.dismiss')} testID={testID}>
            {/* Rides up with the keyboard (SheetModal): the note is typed with the sheet in view. */}
            <>
                <YStack>
                    <YStack paddingTop={8} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={12} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$surface" borderTopWidth={1} borderColor="$border">
                        <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" />
                        <XStack alignItems="center" gap={12}>
                            <Body flex={1} fontSize={20} lineHeight={26} fontWeight="800" accessibilityRole="header">
                                {title}
                            </Body>
                            <RoundIconButton icon="close" label={t('common.close')} onPress={onClose} testID={`${testID}-close`} />
                        </XStack>
                        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                            {label}
                        </Body>
                        <InlineInput value={text} onChangeText={setText} multiline rows={2} placeholder={placeholder} autoFocus accessibilityLabel={label} testID={`${testID}-input`} />
                        <IssueButton label={action} onPress={ready && !busy ? () => onSubmit(text.trim()) : undefined} disabled={!ready && !busy} busy={busy} testID={`${testID}-submit`} />
                        <Body fontSize={13} lineHeight={18} tone="secondary">
                            {caption}
                        </Body>
                    </YStack>
                </YStack>
            </>
        </SheetModal>
    );
}

/* -- The ••• menu. -------------------------------------------------------------------- */

function MenuRow({ label, icon, onPress, busy, testID }: { label: string; icon: 'tick' | 'lock' | 'progress'; onPress: () => void; busy?: boolean; testID?: string }) {
    return (
        <XStack minHeight={56} alignItems="center" gap={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surfaceRaised" onPress={busy ? undefined : onPress} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityState={{ busy: !!busy, disabled: !!busy }} testID={testID}>
            {busy ? <Spinner size="small" color={'$textPrimary' as never} /> : <IssueIcon name={icon} size={20} strokeWidth={2.6} color="textPrimary" />}
            <Body flex={1} fontSize={16} lineHeight={21} fontWeight="800">
                {label}
            </Body>
        </XStack>
    );
}

/* -- The screen. ------------------------------------------------------------------------- */

export function IssueDetailScreen({
    issueId,
    seed,
    driverName,
    canClose = false,
    canReopen = true,
    onBack,
    onOpenOrder,
    onOpenCamera,
    onReportAgain,
}: {
    issueId: string;
    seed?: IssueRecord | null;
    /** For a server too old to say which events were the driver's own. */
    driverName?: string | null;
    /** The organisation lets drivers close resolved issues. */
    canClose?: boolean;
    /** The organisation lets drivers reopen resolved and closed issues. */
    canReopen?: boolean;
    onBack?: () => void;
    onOpenOrder?: (orderId: string) => void;
    onOpenCamera?: (options: PhotoCameraOptions, onDone: (photos: string[]) => void) => void;
    /** Closed and back again: a new report, filled in from this one. */
    onReportAgain?: (issue: IssueRecord) => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const screen = useScreenStyle();
    const scroll = useRef<RNScrollView>(null);
    const input = useRef<TextInput>(null);
    const { reveal, onScroll } = useKeyboardReveal(scroll);
    const detail = useIssueDetail(issueId, seed);
    const issue = detail.issue;
    const events = detail.events;
    const { addNote, setStatus, busy, error } = useIssueActions(issue?.id ?? issueId);
    const { attach } = useAttachIssuePhotos();
    const notifications = useNotificationsOff();

    const [draft, setDraft] = useState('');
    const [pending, setPending] = useState<PendingNote[]>([]);
    const [upload, setUpload] = useState<{ sent: number; total: number } | null>(null);
    const [unsent, setUnsent] = useState<string[]>([]);
    const [menu, setMenu] = useState(false);
    const [sheet, setSheet] = useState<'fixed' | 'reopen' | null>(null);
    /*
     * A sheet chosen from the ••• menu opens once the menu has gone. Two modals
     * changing in the same moment leave iOS with the closing one still on
     * screen, invisible, taking every touch: the app froze on "It's fixed".
     */
    const afterMenu = useRef<(() => void) | null>(null);
    const fromMenu = useCallback((next: () => void) => {
        afterMenu.current = next;
        setMenu(false);
    }, []);
    const [statusQueued, setStatusQueued] = useState<string | null>(null);
    // A typed note on its way: the send button spins until it is answered (or saved on the phone).
    const [noteSending, setNoteSending] = useState(false);

    const items = useMemo(() => (issue ? buildThread(issue, events, driverName) : []), [issue, events, driverName]);
    const group = groupOf(statusQueued ?? issue?.status);
    const seen = issue ? isSeen(issue, events, driverName) : false;

    // Opened: whatever is on it now has been seen ("New reply" goes from the list and the Me tab).
    const newest = issue ? newestAt(issue, events) : undefined;
    useEffect(() => {
        if (issue?.id && newest) markIssueSeen(issue.id, newest);
    }, [issue?.id, newest]);

    // A note the history now has is no longer pending.
    useEffect(() => {
        setPending((held) => held.filter((note) => note.state === 'sending' || !items.some((item) => item.kind === 'note' && item.mine && item.text === note.text)));
    }, [items]);

    const sendNote = useCallback(
        async (text: string) => {
            const content = text.trim();
            if (!content) return false;
            const key = `${Date.now()}`;
            setPending((held) => [...held, { key, text: content, state: 'sending' }]);
            const outcome = await addNote(content);
            if (outcome === 'failed') {
                setPending((held) => held.filter((note) => note.key !== key));
                return false;
            }
            setPending((held) => held.map((note) => (note.key === key ? { ...note, state: outcome === 'queued' ? 'queued' : 'sent' } : note)));
            return true;
        },
        [addNote]
    );

    const submitDraft = useCallback(async () => {
        const text = draft;
        if (!text.trim() || noteSending) return;
        setDraft('');
        setNoteSending(true);
        let ok = false;
        try {
            ok = await sendNote(text);
        } finally {
            setNoteSending(false);
        }
        if (!ok) setDraft(text);
    }, [draft, noteSending, sendNote]);

    const sendPhotos = useCallback(
        async (photos: string[]) => {
            if (!issue?.id || !photos.length) return;
            setUnsent([]);
            setUpload({ sent: 0, total: photos.length });
            const failed = await attach(issue.id, photos, (sent, total) => setUpload({ sent, total }));
            setUpload(null);
            setUnsent(failed);
        },
        [attach, issue?.id]
    );

    const addPhotos = useCallback(() => {
        if (!issue) return;
        onOpenCamera?.(
            {
                eyebrow: t('issues.thread.cameraEyebrow', { id: issue.issue_id ?? '' }),
                title: headingOf(issue).heading || t('issues.untitled'),
                instruction: t('issues.create.cameraInstruction'),
                minimum: 0,
                maximum: MAX_PHOTOS,
                limitOf: 'problem',
                closeLabel: t('issues.create.cameraClose'),
            },
            (photos) => void sendPhotos(photos)
        );
    }, [issue, onOpenCamera, sendPhotos, t]);

    const changeStatus = useCallback(
        async (status: 'closed' | 're_opened', note?: string) => {
            const outcome = await setStatus(status);
            if (outcome === 'failed') return;
            if (outcome === 'queued') setStatusQueued(status);
            if (note) await sendNote(note);
            setSheet(null);
            setMenu(false);
        },
        [setStatus, sendNote]
    );

    // Newest at the bottom: the thread opens there and follows what is added.
    const toEnd = useCallback(() => scroll.current?.scrollToEnd({ animated: false }), []);

    if (!issue) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="issue-detail-loading">
                <IssueHeader title={t('issues.untitled')} backLabel={t('common.back')} onBack={onBack} topInset={topInset} />
                <YStack flex={1} alignItems="center" justifyContent="center">
                    {detail.failed ? (
                        <Body tone="secondary">{t('issues.thread.notFound')}</Body>
                    ) : (
                        <Spinner />
                    )}
                </YStack>
            </YStack>
        );
    }

    const { heading } = headingOf(issue);
    const closed = group === 'closed';
    const resolved = group === 'resolved';
    const stage = group === 'in_progress' ? 2 : group === 'resolved' || (closed && issue.resolved_at) ? 3 : seen ? 1 : 0;
    const stepState = (index: number): StepState => (index < stage ? 'done' : index === stage ? (index === 2 ? 'now' : 'done') : 'todo');
    const steps = ['reported', 'seen', 'in_progress', 'resolved'].map((key, i) => ({ label: t(`issues.steps.${key}`), state: stepState(i) }));
    const about = [typeLabel(issue.type, t), categoryText(issue.category, t)].filter(Boolean).join(' · ');
    const lastNote = latestNoteFromDispatch(items);
    const resolvedBy = lastStatusChange(items, 'resolved');
    const closedBy = lastStatusChange(items, 'closed');
    const lastMine = [...items].reverse().find((item) => item.kind === 'note' && item.mine);

    const menuOptions = [
        !closed && !resolved ? { key: 'fixed', label: t('issues.menu.fixed'), icon: 'tick' as const, onPress: () => fromMenu(() => setSheet('fixed')) } : null,
        resolved && canClose ? { key: 'close', label: t('issues.menu.close'), icon: 'lock' as const, busy, onPress: () => void changeStatus('closed') } : null,
        (resolved || closed) && canReopen ? { key: 'reopen', label: t('issues.menu.reopen'), icon: 'progress' as const, onPress: () => fromMenu(() => setSheet('reopen')) } : null,
    ].filter(Boolean) as { key: string; label: string; icon: 'tick' | 'lock' | 'progress'; busy?: boolean; onPress: () => void }[];

    return (
        <YStack flex={1} backgroundColor="$background" testID="issue-detail">
            <IssueHeader
                title={heading || t('issues.untitled')}
                sub={issue.issue_id ?? undefined}
                backLabel={t('common.back')}
                onBack={onBack}
                topInset={topInset}
                aside={<RoundIconButton icon="dots" label={t('issues.menu.label')} onPress={() => setMenu(true)} testID="issue-menu" />}
            />

            <YStack paddingHorizontal={16} paddingBottom={12} gap={12} borderBottomWidth={1} borderColor="$border">
                {closed ? (
                    <XStack alignItems="center" gap={10} testID="issue-closed-line">
                        <StatusChip status={statusQueued ?? issue.status} t={t} />
                        <Body flex={1} fontSize={14} lineHeight={19} tone="secondary" numberOfLines={1}>
                            {closedBy ? (closedBy.mine ? t('issues.closedByYou', { when: dayAndClock(closedBy.at, t) }) : t('issues.closedBy', { name: dispatchName(closedBy.actor, t), when: dayAndClock(closedBy.at, t) })) : ''}
                        </Body>
                    </XStack>
                ) : (
                    <StepBar steps={steps} label={t('issues.steps.label', { step: groupLabel(group, t) })} testID="issue-steps" />
                )}
                <XStack gap={6} flexWrap="wrap">
                    <PriorityChip priority={issue.priority} t={t} testID="issue-priority" />
                    {about ? <Sx>{about}</Sx> : null}
                    {issue.vehicle_name ? <Sx>{issue.vehicle_name}</Sx> : null}
                    {issue.order_id ? (
                        <XStack onPress={onOpenOrder ? () => onOpenOrder(issue.order_id as string) : undefined} pressStyle={{ opacity: 0.7 }} accessibilityRole={onOpenOrder ? 'button' : undefined} testID="issue-order">
                            <Sx lead={<IssueIcon name="parcel" size={12} strokeWidth={2.6} color="textSecondary" />}>
                                <Body fontFamily="$mono" fontSize={12} lineHeight={16} fontWeight="600" tone="secondary" numberOfLines={1}>
                                    {issue.order_tracking_number ?? issue.order_id}
                                </Body>
                            </Sx>
                        </XStack>
                    ) : null}
                </XStack>
            </YStack>

            <KeyboardFrame>
                <RevealInput value={reveal}>
                    <ScrollView ref={scroll} style={screen} onScroll={onScroll} onContentSizeChange={toEnd} {...keyboardScrollProps} contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 14, gap: 14 }} testID="issue-thread">
                        {items.map((item) => (
                            <ThreadRow key={item.id} item={item} issue={issue} t={t} sentTick={item === lastMine && item === items[items.length - 1] && pending.length === 0} />
                        ))}

                        {pending.map((note) => (
                            <Event key={note.key} at={new Date().toISOString()} testID="thread-pending">
                                <Bubble mine>{note.text}</Bubble>
                                <XStack alignItems="center" gap={6}>
                                    {note.state === 'queued' ? <IssueIcon name="phone" size={12} strokeWidth={2.6} color="textSecondary" /> : note.state === 'sent' ? <IssueIcon name="tick" size={12} strokeWidth={3.6} color="textSecondary" /> : null}
                                    <Body fontSize={13} lineHeight={18} tone="secondary">
                                        {note.state === 'queued' ? t('issues.thread.savedOnPhone') : note.state === 'sent' ? t('issues.thread.sent') : t('issues.thread.sending')}
                                    </Body>
                                </XStack>
                            </Event>
                        ))}

                        {/* States board B: photos on their way, or one that did not go. */}
                        {upload ? (
                            <YStack gap={8} padding={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" accessibilityRole="progressbar" testID="issue-photos-sending">
                                <XStack justifyContent="space-between">
                                    <Body fontSize={15} lineHeight={20} fontWeight="800">
                                        {t('issues.photos.sending')}
                                    </Body>
                                    <Body fontSize={15} lineHeight={20} fontWeight="800" tabular>
                                        {t('photoCamera.countOf', { count: Math.min(upload.sent + 1, upload.total), total: upload.total })}
                                    </Body>
                                </XStack>
                                <XStack height={6} borderRadius={3} backgroundColor="$border">
                                    <YStack width={`${Math.round((upload.sent / Math.max(1, upload.total)) * 100)}%`} borderRadius={3} backgroundColor="$primary" />
                                </XStack>
                                <Body fontSize={13} lineHeight={17} tone="secondary">
                                    {t('issues.photos.canLeave')}
                                </Body>
                            </YStack>
                        ) : null}
                        {unsent.length ? (
                            <YStack gap={8}>
                                <IssueMessage tone="danger" icon="warning" title={t('issues.photos.failedTitle', { count: unsent.length })} body={t('issues.photos.failedBody')} alert testID="issue-photos-failed" />
                                <XStack>
                                    <IssueButton label={t('issues.photos.tryAgain')} onPress={() => void sendPhotos(unsent)} testID="issue-photos-retry" />
                                </XStack>
                            </YStack>
                        ) : null}

                        {/* State C: dispatch asked for more. */}
                        {needsYou(issue.status) && !closed ? (
                            <YStack gap={8} testID="issue-needs-you">
                                <IssueMessage tone="warning" icon="needs" title={t('issues.needsYou')} body={lastNote ? `${dispatchName(lastNote.actor, t)}: "${lastNote.text}"` : t('issues.needsYouBody')} />
                                <XStack gap={8}>
                                    <IssueButton kind="secondary" label={t('issues.reply')} onPress={() => input.current?.focus()} testID="issue-needs-reply" />
                                    {onOpenCamera ? <IssueButton label={t('issues.addPhoto')} icon="camera" onPress={addPhotos} testID="issue-needs-photo" /> : null}
                                </XStack>
                            </YStack>
                        ) : null}

                        {/* States E and H: resolved, and who closes it. */}
                        {resolved ? (
                            <YStack gap={8} testID="issue-resolved">
                                <IssueMessage
                                    tone="success"
                                    icon="tick"
                                    title={t('issues.group.resolved')}
                                    body={[resolvedBy && !resolvedBy.mine ? dispatchName(resolvedBy.actor, t) : undefined, resolvedBy ? dayAndClock(resolvedBy.at, t) : undefined, lastNote && resolvedBy && lastNote.at && resolvedBy.at && lastNote.at >= resolvedBy.at ? `"${lastNote.text}"` : undefined].filter(Boolean).join(' · ') || undefined}
                                />
                                {canReopen || canClose ? (
                                    <XStack gap={8}>
                                        {canReopen ? <IssueButton kind="secondary" label={t('issues.stillHappening')} onPress={() => setSheet('reopen')} testID="issue-still-happening" /> : null}
                                        {canClose ? <IssueButton label={t('issues.closeIt')} onPress={() => void changeStatus('closed')} busy={busy} testID="issue-close" /> : null}
                                    </XStack>
                                ) : null}
                                {!canClose ? (
                                    <Body fontSize={14} lineHeight={19} color="$textSecondary" testID="issue-dispatch-closes">
                                        {t('issues.dispatchCloses')}
                                    </Body>
                                ) : null}
                            </YStack>
                        ) : null}

                        {/* State G: closed, read only. */}
                        {closed ? (
                            <YStack gap={8} testID="issue-closed">
                                <Body fontSize={14} lineHeight={19} color="$textSecondary">
                                    {t('issues.closedBody')}
                                </Body>
                                <XStack gap={8}>
                                    {canReopen ? <IssueButton kind="secondary" label={t('issues.stillHappening')} onPress={() => setSheet('reopen')} testID="issue-closed-reopen" /> : null}
                                    {onReportAgain ? <IssueButton label={t('issues.reportAgain')} onPress={() => onReportAgain(issue)} testID="issue-report-again" /> : null}
                                </XStack>
                            </YStack>
                        ) : null}

                        {/* State J: no notifications, so no word back until the driver looks. */}
                        {notifications.off && !closed ? (
                            <YStack gap={8} testID="issue-notifications-off">
                                <IssueMessage tone="calm" icon="bellOff" title={t('issues.notificationsOff.title')} body={t('issues.notificationsOff.body')} />
                                <XStack>
                                    <IssueButton kind="secondary" label={t('issues.notificationsOff.turnOn')} onPress={notifications.turnOn} testID="issue-notifications-on" />
                                </XStack>
                            </YStack>
                        ) : null}

                        {error ? <IssueMessage tone="danger" icon="warning" title={t('issues.thread.notSent')} body={error} alert testID="issue-action-error" /> : null}
                    </ScrollView>
                </RevealInput>

                {/* Add to it: a note or a photo. One field, the camera beside it. Gone once closed. */}
                {!closed ? (
                    <FootBar divided row testID="issue-composer">
                        {onOpenCamera ? (
                            <YStack width={52} height={52} borderRadius={16} borderWidth={1} borderColor="$textMuted" backgroundColor="$surfaceRaised" alignItems="center" justifyContent="center" onPress={addPhotos} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={t('issues.addPhoto')} testID="issue-add-photo">
                                <IssueIcon name="camera" size={22} strokeWidth={2.2} color="textPrimary" />
                            </YStack>
                        ) : null}
                        <YStack flex={1} minWidth={0}>
                            <InlineInput ref={input} value={draft} onChangeText={setDraft} height={52} placeholder={t('issues.thread.notePlaceholder')} accessibilityLabel={t('issues.thread.notePlaceholder')} returnKeyType="send" onSubmitEditing={() => void submitDraft()} testID="issue-note-input" />
                        </YStack>
                        <YStack width={52} height={52} borderRadius={16} backgroundColor="$primary" opacity={draft.trim() || noteSending ? 1 : 0.5} alignItems="center" justifyContent="center" onPress={draft.trim() && !noteSending ? () => void submitDraft() : undefined} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" accessibilityLabel={t('issues.thread.send')} accessibilityState={{ disabled: !draft.trim() || noteSending, busy: noteSending }} testID="issue-note-send">
                            {noteSending ? <Spinner size="small" color={'$onPrimary' as never} /> : <IssueIcon name="send" size={22} strokeWidth={2.6} color="onPrimary" />}
                        </YStack>
                    </FootBar>
                ) : null}
            </KeyboardFrame>

            {/* The ••• menu. */}
            <SheetModal
                visible={menu}
                onClose={() => {
                    afterMenu.current = null;
                    setMenu(false);
                }}
                onClosed={() => {
                    const next = afterMenu.current;
                    afterMenu.current = null;
                    next?.();
                }}
                dismissLabel={t('common.dismiss')}
                testID="issue-menu-sheet"
            >
                <MenuSheet options={menuOptions} note={(resolved || closed) && !canClose ? t('issues.dispatchCloses') : undefined} t={t} />
            </SheetModal>

            <NoteSheet
                visible={sheet === 'fixed'}
                title={t('issues.fixed.title')}
                label={t('issues.fixed.label')}
                placeholder={t('issues.fixed.placeholder')}
                caption={t('issues.fixed.caption')}
                action={t('issues.fixed.action')}
                busy={busy}
                onSubmit={(text) => {
                    // Kept open when it didn't go, so the words aren't lost.
                    void sendNote(text ? t('issues.fixed.note', { text }) : t('issues.fixed.noteBare')).then((ok) => {
                        if (ok) setSheet(null);
                    });
                }}
                onClose={() => setSheet(null)}
                t={t}
                testID="issue-fixed-sheet"
            />
            <NoteSheet
                visible={sheet === 'reopen'}
                title={t('issues.reopen.title')}
                label={t('issues.reopen.label')}
                caption={t('issues.reopen.caption')}
                action={t('issues.reopen.action')}
                busy={busy}
                required
                onSubmit={(text) => void changeStatus('re_opened', text)}
                onClose={() => setSheet(null)}
                t={t}
                testID="issue-reopen-sheet"
            />
        </YStack>
    );
}

function MenuSheet({ options, note, t }: { options: { key: string; label: string; icon: 'tick' | 'lock' | 'progress'; busy?: boolean; onPress: () => void }[]; note?: string; t: T }) {
    const insets = useSafeAreaInsets();
    return (
        <YStack paddingTop={8} paddingHorizontal={16} paddingBottom={Math.max(insets.bottom, 16) + 8} gap={10} borderTopLeftRadius={26} borderTopRightRadius={26} backgroundColor="$surface" borderTopWidth={1} borderColor="$border">
            <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" />
            {options.map((option) => (
                <MenuRow key={option.key} label={option.label} icon={option.icon} busy={option.busy} onPress={option.onPress} testID={`issue-menu-${option.key}`} />
            ))}
            {note ? (
                <Body fontSize={14} lineHeight={19} color="$textSecondary" testID="issue-menu-dispatch-closes">
                    {note}
                </Body>
            ) : null}
            {!options.length && !note ? (
                <Body fontSize={14} lineHeight={19} color="$textSecondary">
                    {t('issues.menu.nothing')}
                </Body>
            ) : null}
        </YStack>
    );
}

export default IssueDetailScreen;
