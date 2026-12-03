/**
 * What comes of Create (s227 NewOrderStates): created with its tracking number (A), saved
 * on the phone without signal (B), another day (F, with A), looks like a duplicate (G),
 * not allowed now (H), an error with the draft kept (I). The sending banner (C) is on Jobs
 * (SendingBanner); the type's fields (D) and the cash limit (E) are answered in their steps.
 */
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { formatClock, formatDay } from '../../format';
import { FactCard, FootButton, Note, StateCard } from './parts';
import type { Duplicate, Placed } from './useNewOrder';

type T = (key: string, options?: Record<string, unknown>) => string;

export type Result =
    | { kind: 'created'; orderId: string; trackingNumber?: string | null; placed: Placed; customerTexted: boolean; anotherDay?: { day: string; window?: string } | null }
    | { kind: 'queued' }
    | { kind: 'duplicate'; duplicate: Duplicate; customerName?: string }
    | { kind: 'notAllowed' }
    | { kind: 'failed'; message?: string };

export function ResultView({
    result,
    busy,
    onOpenOrder,
    onStart,
    onAddToThat,
    onCreateAnyway,
    onDeleteDraft,
    onSendToDispatch,
    onTryAgain,
    t,
}: {
    result: Result;
    busy?: boolean;
    onOpenOrder: (orderId: string) => void;
    onStart?: () => void;
    onAddToThat: (orderId: string) => void;
    onCreateAnyway: () => void;
    onDeleteDraft: () => void;
    onSendToDispatch: () => void;
    onTryAgain: () => void;
    t: T;
}) {
    if (result.kind === 'created') {
        const { placed } = result;
        const onRoute =
            placed.position != null && placed.stopCount != null
                ? [t('newOrder.states.created.position', { position: placed.position, count: placed.stopCount }), placed.eta ? formatClock(placed.eta) : null].filter(Boolean).join(' · ')
                : t('newOrder.states.created.joining');
        const rows = result.anotherDay
            ? [
                  { key: 'when', label: t('newOrder.states.anotherDay.when'), value: [formatDay(result.anotherDay.day, { weekday: true }), result.anotherDay.window].filter(Boolean).join(' · ') },
                  { key: 'shows', label: t('newOrder.states.anotherDay.showsOn'), value: t('newOrder.states.anotherDay.schedule') },
              ]
            : [
                  { key: 'route', label: t('newOrder.states.created.onRoute'), value: onRoute },
                  {
                      key: 'customer',
                      label: t('newOrder.states.created.customer'),
                      value: placed.review ? t('newOrder.states.created.afterReview') : result.customerTexted ? t('newOrder.states.created.linkSent') : t('newOrder.states.created.noLink'),
                      muted: !result.customerTexted && !placed.review,
                  },
                  { key: 'assigned', label: t('newOrder.states.created.assigned'), value: t('newOrder.states.created.you') },
              ];
        return (
            <YStack gap={10} testID="new-order-created">
                <StateCard tone="success" icon="tick" title={t('newOrder.states.created.title')}>
                    {result.trackingNumber ? (
                        <Body fontFamily="$mono" fontSize={15} lineHeight={20} fontWeight="600" selectable testID="new-order-tracking-number">
                            {result.trackingNumber}
                        </Body>
                    ) : null}
                </StateCard>
                <FactCard rows={rows} />
                {placed.review ? <Note>{t('newOrder.states.created.reviewNote')}</Note> : result.anotherDay ? <Note>{t('newOrder.states.anotherDay.note')}</Note> : null}
                <XStack gap={8}>
                    <FootButton kind="secondary" label={t('newOrder.states.created.open')} onPress={() => onOpenOrder(result.orderId)} height={52} testID="new-order-open" />
                    {onStart && !placed.review && !result.anotherDay ? <FootButton label={t('newOrder.states.created.start')} onPress={onStart} height={52} testID="new-order-start" /> : null}
                </XStack>
            </YStack>
        );
    }

    if (result.kind === 'queued') {
        return (
            <YStack gap={10} testID="new-order-queued">
                <StateCard tone="neutral" icon="noSignal" title={t('newOrder.states.offline.title')} body={t('newOrder.states.offline.body')} />
                <FactCard
                    rows={[
                        { key: 'number', label: t('newOrder.states.offline.number'), value: t('newOrder.states.offline.notNumbered'), muted: true },
                        { key: 'saved', label: t('newOrder.states.offline.savedOn'), value: t('newOrder.states.offline.thisPhone') },
                    ]}
                />
                <Note>{t('newOrder.states.offline.note')}</Note>
            </YStack>
        );
    }

    if (result.kind === 'duplicate') {
        const who = result.duplicate.customerName ?? result.customerName ?? result.duplicate.dropoffName ?? t('newOrder.states.duplicate.someone');
        return (
            <YStack gap={10} testID="new-order-duplicate">
                <StateCard tone="brand" icon="copy" title={t('newOrder.states.duplicate.title', { name: who })}>
                    {result.duplicate.trackingNumber ? (
                        <Body fontFamily="$mono" fontSize={13} lineHeight={18} tone="secondary">
                            {result.duplicate.trackingNumber}
                        </Body>
                    ) : null}
                </StateCard>
                <XStack gap={8}>
                    <FootButton kind="secondary" label={t('newOrder.states.duplicate.addToThat')} onPress={() => onAddToThat(result.duplicate.id)} height={52} off={!result.duplicate.id} testID="new-order-add-to-that" />
                    <FootButton label={t('newOrder.states.duplicate.createAnyway')} onPress={onCreateAnyway} height={52} busy={busy} testID="new-order-create-anyway" />
                </XStack>
            </YStack>
        );
    }

    if (result.kind === 'notAllowed') {
        return (
            <YStack gap={10} testID="new-order-not-allowed">
                <StateCard tone="danger" icon="alert" title={t('newOrder.states.notAllowed.title')} body={t('newOrder.states.notAllowed.body')} />
                <XStack gap={8}>
                    <FootButton kind="secondary" label={t('newOrder.states.notAllowed.delete')} onPress={onDeleteDraft} height={52} testID="new-order-delete-draft" />
                    <FootButton label={t('newOrder.states.notAllowed.send')} onPress={onSendToDispatch} height={52} testID="new-order-send-dispatch" />
                </XStack>
            </YStack>
        );
    }

    return (
        <YStack gap={10} testID="new-order-error">
            <StateCard tone="danger" icon="alert" title={t('newOrder.states.error.title')} body={result.message ?? t('newOrder.states.error.body')} />
            <XStack>
                <FootButton label={t('newOrder.states.error.retry')} onPress={onTryAgain} height={52} busy={busy} testID="new-order-try-again" />
            </XStack>
        </YStack>
    );
}

export default ResultView;
