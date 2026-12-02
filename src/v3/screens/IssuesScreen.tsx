/**
 * Issues — design round 3, Issues B ("the list").
 *
 * Me › Issues. Four tabs in the driver's words — Open, In progress, Resolved,
 * Closed — that fold the console's nineteen statuses (states board I). Open
 * lists what is waiting first and what is being worked on under it; the other
 * tabs list their own.
 *
 * Each row carries the newest thing dispatch said or did (the list's
 * `latest_update`, FleetOps 0.7.4), so most follow-up needs no tap. "New
 * reply" stays until the issue is opened (remembered on the phone: the server
 * keeps no read mark), and "Needs you" while dispatch has asked for more.
 * Without a word from dispatch, the row shows the issue number and the order.
 *
 * The list is the driver's newest hundred issues, grouped on the phone.
 */
import { useMemo, useState } from 'react';

import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../ui/Scroll';
import { Body } from '../ui/Text';
import { EmptyState, Skeleton } from '../ui/Banner';
import { FailureState } from '../ui/FailureState';
import { useTranslation } from '../i18n/useTranslation';
import { useSync } from '../shell';
import { useIssues, headingOf, type IssueRecord } from '../data/useIssues';
import { hasNewReply, useIssueSeenVersion } from '../data/issueFollow';
import { useScreenStyle } from '../ui/useScreenStyle';
import { BigButton } from '../onboarding/AuthScaffold';
import { BottomBar, Icon, SectionLabel } from './me/parts';
import { groupOf, isUntouchedStatus, needsYou, type IssueGroup } from './me/issueTaxonomy';
import { IssueHeader, IssueIcon, NeedsYouChip, NewReplyChip, PriorityChip, StatusChip, Sx, TabPill, clockOf, dispatchName, groupLabel, whenFiled } from './me/issueParts';
import { useTopInset } from '../navigation/useTopInset';
import { PullRefresh } from '../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

/** What dispatch last said or did, in a line: their note, or the status they moved it to. */
export function latestWord(issue: IssueRecord, t: T): { who: string; text: string } | undefined {
    const update = issue.latest_update;
    if (!update || update.by_you) return undefined;
    const who = `${dispatchName(update.actor_name, t)} · ${clockOf(update.created_at)}`;
    if (update.type === 'note' && update.text) return { who, text: update.text };
    if (update.type === 'status' && update.to) return { who, text: t('issues.thread.movedTo', { status: groupLabel(groupOf(update.to), t) }) };
    return undefined;
}

function IssueRow({ issue, onPress, t }: { issue: IssueRecord; onPress?: () => void; t: T }) {
    const { heading } = headingOf(issue);
    const fresh = hasNewReply(issue);
    const word = latestWord(issue, t);
    const seen = !isUntouchedStatus(issue.status) || !!issue.latest_update;
    const reference = [issue.issue_id, issue.order_tracking_number].filter(Boolean).join(' · ');
    return (
        <YStack
            gap={8}
            paddingVertical={12}
            paddingHorizontal={14}
            borderRadius={18}
            borderWidth={fresh ? 1.5 : 1}
            borderColor={fresh ? '$primary' : '$border'}
            backgroundColor="$surface"
            onPress={onPress}
            pressStyle={onPress ? { opacity: 0.8 } : undefined}
            accessibilityRole={onPress ? 'button' : 'text'}
            testID={`issue-${issue.id}`}
        >
            <XStack alignItems="flex-start" gap={10}>
                <Body flex={1} fontSize={16} lineHeight={20} fontWeight="800" numberOfLines={2}>
                    {heading || t('issues.untitled')}
                </Body>
                <Body fontSize={13} lineHeight={20} tone="secondary" numberOfLines={1}>
                    {whenFiled(issue.created_at, t)}
                </Body>
            </XStack>
            {word ? (
                <XStack gap={8} paddingVertical={8} paddingHorizontal={10} borderRadius={12} backgroundColor="$surfaceRaised" testID={`issue-word-${issue.id}`}>
                    <YStack marginTop={1}>
                        <IssueIcon name="chat" size={16} strokeWidth={2.4} color="infoText" />
                    </YStack>
                    <YStack flex={1} minWidth={0}>
                        <Body fontSize={13} lineHeight={18} fontWeight="700">
                            {word.who}
                        </Body>
                        <Body fontSize={13} lineHeight={18} color="$textSecondary" numberOfLines={3}>
                            {word.text}
                        </Body>
                    </YStack>
                </XStack>
            ) : reference ? (
                <Body fontFamily="$mono" fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                    {reference}
                </Body>
            ) : null}
            <XStack gap={6} flexWrap="wrap">
                {fresh || needsYou(issue.status) ? (
                    // Something to act on: that comes first, with what it is about.
                    <>
                        {fresh ? <NewReplyChip t={t} testID={`new-reply-${issue.id}`} /> : null}
                        {needsYou(issue.status) ? <NeedsYouChip t={t} testID={`needs-you-${issue.id}`} /> : null}
                        {issue.vehicle_name ? <Sx>{issue.vehicle_name}</Sx> : <PriorityChip priority={issue.priority} t={t} testID={`priority-${issue.id}`} />}
                    </>
                ) : (
                    // Otherwise where it stands, and how urgent it was.
                    <>
                        <StatusChip status={issue.status} seen={seen} t={t} testID={`status-${issue.id}`} />
                        <PriorityChip priority={issue.priority} t={t} testID={`priority-${issue.id}`} />
                    </>
                )}
            </XStack>
        </YStack>
    );
}

export function IssuesScreen({
    driverId,
    reloadToken,
    onBack,
    onOpenIssue,
    onCreate,
    vehicleId,
}: {
    driverId?: string;
    reloadToken?: number;
    /** From My vehicle: only the issues raised on this vehicle. */
    vehicleId?: string;
    onBack?: () => void;
    onOpenIssue?: (issue: IssueRecord) => void;
    onCreate?: () => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const screen = useScreenStyle();
    const { issues, isLoading, isRefreshing, failed, error, refresh, retry } = useIssues(driverId, reloadToken);
    // "New reply" goes as soon as an issue is opened.
    useIssueSeenVersion();
    const [tab, setTab] = useState<IssueGroup>('open');

    const all = useMemo(() => (issues ?? []).filter((issue) => !vehicleId || issue.vehicle_id === vehicleId), [issues, vehicleId]);
    const byGroup = useMemo(() => {
        const out: Record<IssueGroup, IssueRecord[]> = { open: [], in_progress: [], resolved: [], closed: [] };
        for (const issue of all) out[groupOf(issue.status)].push(issue);
        return out;
    }, [all]);

    const header = <IssueHeader title={t('issues.listTitle')} onBack={onBack} backLabel={t('common.back')} topInset={topInset} testID="issues-header" />;
    const action = onCreate ? (
        <BottomBar>
            <BigButton onPress={onCreate} icon={<Icon name="plus" size={20} color="onPrimary" strokeWidth={2.8} />} testID="issue-add">
                {t('issues.report')}
            </BigButton>
        </BottomBar>
    ) : null;

    if (isLoading) {
        return (
            <YStack flex={1} backgroundColor="$background" testID="issues-loading">
                {header}
                <YStack paddingHorizontal={16} gap={8}>
                    <Skeleton height={36} width={300} borderRadius={18} />
                    <Skeleton height={130} borderRadius={18} />
                    <Skeleton height={100} borderRadius={18} />
                </YStack>
            </YStack>
        );
    }

    if (failed && !issues) {
        // A failed read must not take away reporting: that works offline.
        return (
            <YStack flex={1} backgroundColor="$background" testID="issues-error">
                {header}
                <YStack flex={1} padding={16} justifyContent="center">
                    <FailureState error={error} isOnline={isOnline} onRetry={retry} t={t} testID="issues-error" />
                </YStack>
                {action}
            </YStack>
        );
    }

    const row = (issue: IssueRecord) => <IssueRow key={issue.id} issue={issue} t={t} onPress={onOpenIssue ? () => onOpenIssue(issue) : undefined} />;
    const shown = tab === 'open' ? byGroup.open : byGroup[tab];
    const underneath = tab === 'open' ? byGroup.in_progress : [];

    return (
        <YStack flex={1} backgroundColor="$background" testID="issues-screen">
            {header}
            {all.length ? (
                <XStack gap={6} paddingHorizontal={16} paddingBottom={12} accessibilityRole="tablist" accessibilityLabel={t('issues.tabsLabel')} testID="issue-tabs">
                    {(['open', 'in_progress', 'resolved', 'closed'] as IssueGroup[]).map((group) => (
                        <TabPill
                            key={group}
                            label={groupLabel(group, t)}
                            // The closed ones are not counted: nothing more will happen to them.
                            count={group === 'closed' ? undefined : byGroup[group].length || undefined}
                            selected={tab === group}
                            onPress={() => setTab(group)}
                            testID={`issue-tab-${group}`}
                        />
                    ))}
                </XStack>
            ) : null}
            <ScrollView
                style={screen}
                contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingBottom: 12, gap: 8 }}
                refreshControl={<PullRefresh refreshing={isRefreshing} onRefresh={refresh} />}
                testID="issues-list"
            >
                {shown.map(row)}
                {underneath.length ? (
                    <YStack paddingTop={8} paddingHorizontal={2}>
                        <SectionLabel>{t('issues.group.in_progress')}</SectionLabel>
                    </YStack>
                ) : null}
                {underneath.map(row)}
                {!shown.length && !underneath.length ? (
                    <YStack flex={1} justifyContent="center">
                        {all.length ? (
                            <Body center tone="secondary" testID="issues-none-in-tab">
                                {t(`issues.none.${tab}`)}
                            </Body>
                        ) : (
                            <EmptyState testID="issues-empty" title={t('issues.emptyTitle')} body={t('issues.emptyBody')} />
                        )}
                    </YStack>
                ) : null}
            </ScrollView>
            {action}
        </YStack>
    );
}

export default IssuesScreen;
