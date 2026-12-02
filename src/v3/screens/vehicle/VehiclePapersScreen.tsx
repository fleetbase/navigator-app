/**
 * Vehicle papers — design round 3, Vehicle idea C (`VehicleC.dc.html`), and
 * the states board's G.
 *
 * The vehicle's papers in one place, named as the organisation names its kinds
 * of paper (Papers idea A, `PapersA.dc.html` frames 4–6): "Insurance
 * certificate", its "Policy number". Each says when it ends in words and with a
 * mark — amber from the kind's own days before, red once past — and the one
 * most in need of attention leads in its own message: an ended paper, then a
 * needed paper not on file ("No operator licence disc on file", with Message
 * dispatch), then one ending soon. Drivers read papers; they do not upload
 * them. The organisation keeps them up to date in the console.
 *
 * "Show to an officer" opens them full screen, one at a time. The list and the
 * files are kept on the phone (see `useVehiclePapers`), so this works with no
 * signal; with none, the screen says when the list was read.
 */
import { useState } from 'react';

import { XStack, YStack } from 'tamagui';
import { ScrollView } from '../../ui/Scroll';
import { Body, Secondary } from '../../ui/Text';
import { EmptyState, Skeleton } from '../../ui/Banner';
import { FailureState } from '../../ui/FailureState';
import { useTranslation } from '../../i18n/useTranslation';
import { useSync } from '../../shell';
import { useScreenStyle } from '../../ui/useScreenStyle';
import { formatDateTime } from '../../format';
import { currentLocale } from '../../i18n';
import { useVehicle } from '../../data/useVehicle';
import { useVehiclePapers, paperDate, paperStanding, paperDaysLeft, worstPaper, type MissingPaper, type PaperStanding, type VehiclePaper } from '../../data/useVehicleRecords';
import { FootBar } from '../inspection/parts';
import { MessageButton, MissingGlyph, Pill, VehicleHeader, VehicleMessage, VIcon, PaperThumb, WithMono } from './parts';
import { inSentence, paperDay, paperName, paperNumberLabel } from './words';
import { useTopInset } from '../../navigation/useTopInset';
import { PullRefresh } from '../../ui/PullRefresh';

type T = (key: string, options?: Record<string, unknown>) => string;

/** "14 Dec 2026", always with the year: a paper's date is read by an officer too. */
export function fullDay(day?: string | null): string {
    const d = paperDate(day);
    return d ? d.toLocaleDateString(currentLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

const ACCENT: Record<PaperStanding, string> = { valid: '$successText', expiring: '$warningText', expired: '$dangerText', no_expiry: '$textMuted' };

/** The chip under a paper: "Valid to 3 Mar 2027", "Ends 14 Dec 2026", "Ended …", "No end date"; each with its own glyph. */
export function PaperChip({ paper, t }: { paper: VehiclePaper; t: T }) {
    const standing = paperStanding(paper);
    if (standing === 'no_expiry') return <Pill icon="noEnd" testID={`paper-chip-${paper.id}`}>{t('myVehicle.papers.noEnd')}</Pill>;
    if (standing === 'expired') return <Pill tone="danger" icon="paperGone" testID={`paper-chip-${paper.id}`}>{t('myVehicle.papers.endedOn', { date: fullDay(paper.expires_at) })}</Pill>;
    if (standing === 'expiring') return <Pill tone="warning" icon="history" testID={`paper-chip-${paper.id}`}>{t('myVehicle.papers.endsOn', { date: fullDay(paper.expires_at) })}</Pill>;
    return <Pill tone="success" icon="tick" testID={`paper-chip-${paper.id}`}>{t('myVehicle.papers.validTo', { date: fullDay(paper.expires_at) })}</Pill>;
}

/** What is written on it: "Fleetsure · Policy number FS-22-0091843". */
export function PaperLine({ paper, t, size = 13 }: { paper: VehiclePaper; t: T; size?: number }) {
    const label = paper.number ? paperNumberLabel(paper, t) : undefined;
    const lead = [paper.issuer, paper.holder ? t('myVehicle.papers.holder', { name: paper.holder }) : undefined].filter(Boolean).join(' · ');
    if (!lead && !paper.number) return null;
    return (
        <Body fontSize={size} color="$textSecondary">
            {lead}
            {lead && paper.number ? ' · ' : ''}
            {paper.number ? (
                <>
                    {label ? `${label} ` : ''}
                    <Body fontFamily="$mono" fontSize={size} color="$textSecondary" selectable>
                        {paper.number}
                    </Body>
                </>
            ) : null}
        </Body>
    );
}

/** A needed paper not on file, in the list: a dashed card, "Needed for this vehicle", Missing. */
function MissingCard({ missing, t }: { missing: MissingPaper; t: T }) {
    return (
        <XStack alignItems="center" gap={12} paddingVertical={12} paddingHorizontal={14} borderRadius={18} borderWidth={1} borderStyle="dashed" borderColor="$dangerBorder" backgroundColor="$surface" accessibilityLabel={`${missing.name}. ${t('myVehicle.papers.missing')}`} testID={`paper-missing-${missing.kind_id}`}>
            <PaperThumb missing />
            <YStack flex={1} minWidth={0} gap={3}>
                <Body fontSize={16} fontWeight="800">
                    {missing.name}
                </Body>
                <Body fontSize={13} color="$textSecondary">
                    {t('myVehicle.papers.needed')}
                </Body>
                <Pill tone="danger" mark={<MissingGlyph />}>
                    {t('myVehicle.papers.missing')}
                </Pill>
            </YStack>
        </XStack>
    );
}

export function VehiclePapersScreen({
    vehicleId,
    reloadToken = 0,
    onBack,
    onShow,
    onMessageDispatch,
}: {
    vehicleId?: string;
    reloadToken?: number;
    onBack?: () => void;
    /** Opens a new message to dispatch: the one thing a driver can do about a paper not on file. */
    onMessageDispatch?: () => void;
    /** Full screen, starting at this paper (or the first). */
    onShow?: (startAt?: string) => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const { isOnline } = useSync();
    const screen = useScreenStyle();
    const { vehicle } = useVehicle(vehicleId, undefined, reloadToken);
    const papers = useVehiclePapers(vehicleId, reloadToken);
    // The spinner only for a pull: a quiet re-read on coming back must not push the list down.
    const [pulled, setPulled] = useState(false);
    const name = vehicle?.name || [vehicle?.make, vehicle?.model].filter(Boolean).join(' ') || t('vehicle.unnamed');
    const plate = vehicle?.plate_number ?? undefined;

    const worst = worstPaper(papers.papers);
    const standing = worst ? paperStanding(worst) : undefined;
    const days = worst ? paperDaysLeft(worst) : undefined;
    const missing = papers.missing;
    const driving = plate ?? name;

    let body;
    if (papers.isLoading) {
        body = (
            <YStack gap={8}>
                <Skeleton height={82} borderRadius={18} />
                <Skeleton height={82} borderRadius={18} />
                <Skeleton height={82} borderRadius={18} />
            </YStack>
        );
    } else if (!papers.known && papers.failed) {
        body = <FailureState error={papers.error as never} isOnline={isOnline} onRetry={papers.retry} t={t} testID="papers-error" />;
    } else if (!papers.papers.length && !missing.length) {
        body = <EmptyState testID="papers-empty" title={t('myVehicle.papers.emptyTitle')} body={t('myVehicle.papers.emptyBody')} />;
    } else {
        const tellDispatch = <WithMono text={t('myVehicle.papers.endedBody', { plate: driving })} value={plate} lineHeight={19} />;
        body = (
            <>
                {/* Worst first: an ended paper, then each needed paper not on file, then one ending soon. */}
                {worst && standing === 'expired' ? (
                    <VehicleMessage tone="danger" icon="paperGone" alert title={t('myVehicle.papers.endedTitle', { paper: paperName(worst, t, { sentence: true }), date: paperDay(worst.expires_at) })} body={tellDispatch} testID="papers-expired" />
                ) : null}
                {missing.map((entry) => (
                    <VehicleMessage key={entry.kind_id} tone="danger" icon="paperGone" alert title={t('myVehicle.papers.missingTitle', { paper: inSentence(entry.name) })} body={tellDispatch} testID={`papers-missing-${entry.kind_id}`}>
                        {onMessageDispatch ? <MessageButton label={t('myVehicle.papers.messageDispatch')} icon="chat" onPress={onMessageDispatch} testID={`papers-missing-${entry.kind_id}-message`} /> : null}
                    </VehicleMessage>
                ))}
                {worst && standing === 'expiring' && !missing.length ? (
                    <VehicleMessage tone="warning" icon="issue" alert title={days === 0 ? t('myVehicle.papers.endsToday', { paper: paperName(worst, t, { sentence: true }) }) : t('myVehicle.papers.endsIn', { paper: paperName(worst, t, { sentence: true }), count: days ?? 0 })} body={t('myVehicle.papers.endsBody')} testID="papers-expiring" />
                ) : null}
                {!isOnline && papers.readAt ? <Secondary fontSize={13}>{t('myVehicle.papers.keptAt', { when: formatDateTime(new Date(papers.readAt).toISOString()) })}</Secondary> : null}
                {missing.map((entry) => (
                    <MissingCard key={entry.kind_id} missing={entry} t={t} />
                ))}
                {papers.papers.map((paper) => (
                    <XStack
                        key={paper.id}
                        alignItems="center"
                        gap={12}
                        paddingVertical={12}
                        paddingHorizontal={14}
                        borderRadius={18}
                        borderWidth={1}
                        borderColor="$border"
                        backgroundColor="$surface"
                        onPress={onShow ? () => onShow(paper.id) : undefined}
                        pressStyle={onShow ? { opacity: 0.8 } : undefined}
                        accessibilityRole={onShow ? 'button' : undefined}
                        accessibilityLabel={paperName(paper, t)}
                        testID={`paper-${paper.id}`}
                    >
                        <PaperThumb accent={ACCENT[paperStanding(paper)]} />
                        <YStack flex={1} minWidth={0} gap={3}>
                            <Body fontSize={16} fontWeight="800" numberOfLines={2}>
                                {paperName(paper, t)}
                            </Body>
                            <PaperLine paper={paper} t={t} />
                            <PaperChip paper={paper} t={t} />
                        </YStack>
                    </XStack>
                ))}
            </>
        );
    }

    return (
        <YStack flex={1} backgroundColor="$background" testID="vehicle-papers">
            <VehicleHeader
                topInset={topInset}
                title={t('myVehicle.papers.title')}
                backLabel={t('common.back')}
                onBack={onBack}
                sub={
                    <Secondary fontSize={13} numberOfLines={1}>
                        {name}
                        {plate ? ' · ' : ''}
                        {plate ? (
                            <Body fontFamily="$mono" fontSize={13} fontWeight="500" color="$textSecondary">
                                {plate}
                            </Body>
                        ) : null}
                    </Secondary>
                }
                testID="papers-header"
            />
            <ScrollView style={screen} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 24, gap: 8 }} refreshControl={<PullRefresh refreshing={pulled && papers.state === 'refreshing'} onRefresh={() => { setPulled(true); void papers.retry(); }} />}>
                {body}
            </ScrollView>
            {onShow && papers.papers.length ? (
                <FootBar>
                    <XStack height={60} borderRadius={16} alignItems="center" justifyContent="center" gap={10} backgroundColor="$primary" onPress={() => onShow()} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" accessibilityLabel={t('myVehicle.papers.show')} testID="papers-show">
                        <VIcon name="eye" size={20} color="onPrimary" />
                        <Body fontSize={18} fontWeight="800" color="$onPrimary">
                            {t('myVehicle.papers.show')}
                        </Body>
                    </XStack>
                </FootBar>
            ) : null}
        </YStack>
    );
}

export default VehiclePapersScreen;
