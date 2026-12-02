/**
 * What dispatch did to the driver's route, said where the driver looks (route
 * optimisation phase 4): Jobs › Route and Home.
 *
 *   - "Dispatch reordered your route · 3 waypoints moved" (the server's own line), when
 *     someone other than the driver changed the route's shape; it stays until dismissed
 *     (Home's opens Jobs › Route);
 *   - "Dispatch approved your route change" / "… declined …" with dispatch's reason, the
 *     answer to a change the driver proposed;
 *   - "Waiting for dispatch to approve · …", one line per change the driver proposed that
 *     dispatch has not decided yet (organisations that hold drivers' route changes).
 *
 * The same Banner as every other notice on these screens; no new look.
 */
import { YStack } from 'tamagui';
import { Banner } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { formatClock } from '../../format';
import { dismissRouteNotice, useRouteNotice } from '../../realtime/routeChanges';
import type { ManifestRecord, ManifestStopRecord } from '../../data';

type T = (key: string, options?: Record<string, unknown>) => string;

/** A change the driver proposed, as GET manifests/{id} lists it (`pending_proposals`). */
export interface PendingRouteProposal {
    id: string;
    change: 'sequence' | 'pin' | 'stop_added' | 'order_waypoint' | string;
    moved?: number;
    pinned?: string;
    stop?: { kind?: string; label?: string; name?: string };
    order?: { id?: string; tracking_number?: string; place?: string };
    created_at?: string;
}

export function pendingProposalsOf(manifest?: ManifestRecord | null): PendingRouteProposal[] {
    const list = (manifest as { pending_proposals?: unknown } | null | undefined)?.pending_proposals;
    return Array.isArray(list) ? (list.filter((p) => p && typeof p === 'object' && typeof (p as PendingRouteProposal).id === 'string') as PendingRouteProposal[]) : [];
}

function stopName(stops: ManifestStopRecord[] | undefined, id: string | undefined, t: T): string {
    const stop = id ? stops?.find((s) => s.id === id) : undefined;
    return (stop?.place?.name as string | undefined) ?? (stop?.label as string | undefined) ?? stop?.place?.address ?? t('jobs.kind.waypoint');
}

/** "your new order · 3 waypoints moved", "doing Riverside Depot next", "a fuel waypoint at Shell", "a waypoint on order TRK…". */
export function describeProposal(proposal: PendingRouteProposal, manifest: ManifestRecord | null | undefined, t: T): string {
    switch (proposal.change) {
        case 'pin':
            return t('routeLive.pending.pin', { name: stopName(manifest?.stops, proposal.pinned, t) });
        case 'stop_added': {
            const kind = proposal.stop?.kind ? t(`routePlan.kind.${proposal.stop.kind}`) : t('jobs.kind.waypoint');
            const name = proposal.stop?.label ?? proposal.stop?.name;
            return name ? t('routeLive.pending.stopAt', { kind, name }) : t('routeLive.pending.stop', { kind });
        }
        case 'order_waypoint':
            return t('routeLive.pending.orderWaypoint', { order: proposal.order?.tracking_number ?? proposal.order?.id ?? '' });
        default:
            return proposal.moved ? t('routeLive.pending.sequenceMoved', { count: proposal.moved }) : t('routeLive.pending.sequence');
    }
}

/** The latest word about the route: changed by dispatch, or a proposal approved or declined. */
export function RouteChangeBanner({ manifestId, onOpen, testID = 'route-change-notice' }: { manifestId?: string; onOpen?: () => void; testID?: string }) {
    const { t } = useTranslation();
    const notice = useRouteNotice(manifestId);
    if (!notice) return null;

    // A waypoint the driver asked to add to an order (AZ, s248 B and C): named, with who answered and when.
    const who = [notice.decidedBy, notice.decidedAt ? formatClock(notice.decidedAt) : null].filter(Boolean).join(', ');
    const orderWaypoint = notice.change === 'order_waypoint' && notice.kind !== 'changed';
    const meta = orderWaypoint
        ? notice.kind === 'approved'
            ? notice.decidedBy
                ? notice.decidedAt
                    ? t('addWaypoint.answer.agreedAt', { name: notice.decidedBy, time: formatClock(notice.decidedAt) })
                    : t('addWaypoint.answer.agreed', { name: notice.decidedBy })
                : undefined
            : [notice.reason ? `"${notice.reason}"` : null, who || null].filter(Boolean).join(' · ') || undefined
        : undefined;
    const message = orderWaypoint
        ? notice.kind === 'approved'
            ? t('addWaypoint.answer.added', { place: notice.place ?? t('addWaypoint.answer.theWaypoint') })
            : t('addWaypoint.answer.kept')
        : notice.kind === 'approved'
            ? t('routeLive.approved')
            : notice.kind === 'declined'
              ? notice.reason
                  ? t('routeLive.declinedWithReason', { reason: notice.reason })
                  : t('routeLive.declined')
              : (notice.summary ?? (notice.movedCount ? t('routeLive.changedMoved', { count: notice.movedCount }) : t('routeLive.changed')));

    return (
        <Banner
            tone={notice.kind === 'declined' ? (orderWaypoint ? 'neutral' : 'warning') : notice.kind === 'approved' ? 'success' : 'brand'}
            message={message}
            meta={meta}
            action={
                onOpen
                    ? {
                          label: t('routeLive.view'),
                          onPress: () => {
                              dismissRouteNotice();
                              onOpen();
                          },
                      }
                    : { label: t('common.ok'), onPress: dismissRouteNotice }
            }
            testID={testID}
        />
    );
}

/** "Waiting for dispatch to approve · …", one per proposal still undecided. */
export function PendingProposalBanners({ manifest, testID = 'route-pending' }: { manifest?: ManifestRecord | null; testID?: string }) {
    const { t } = useTranslation();
    const proposals = pendingProposalsOf(manifest);
    if (!proposals.length) return null;
    return (
        <YStack gap={8}>
            {proposals.map((proposal) => (
                <Banner key={proposal.id} tone="neutral" message={`${t('routeLive.pending.title')} · ${describeProposal(proposal, manifest, t)}`} testID={`${testID}-${proposal.id}`} />
            ))}
        </YStack>
    );
}
