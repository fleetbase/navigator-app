/**
 * The work orders raised at an order's steps, on the order (s204: "the work
 * order stays on the order"): each with its code in full, what it is about and
 * where it stands. A row opens the work order with its track. Steps answered
 * without one (skipped, fixed on site) say so in a line.
 */
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import type { WorkOrderStepRecord } from '../../data/workOrderSteps';
import { Card, Section } from '../jobs/parts';
import { IssueIcon } from '../me/issueParts';
import { stageOf } from './parts';

type T = (key: string, options?: Record<string, unknown>) => string;

export function OrderWorkOrders({ steps, onOpen, t }: { steps: WorkOrderStepRecord[]; onOpen?: (activityCode: string) => void; t: T }) {
    if (!steps.length) return null;
    return (
        <Section label={t('workOrder.onOrder', { count: steps.length })} testID="order-work-orders">
            <Card padded={false}>
                {steps.map((step, i) => {
                    const workOrder = step.work_order;
                    const stage = workOrder ? stageOf(workOrder.track) : undefined;
                    const line = workOrder
                        ? workOrder.subject ?? ''
                        : step.outcome === 'fixed_on_site'
                          ? t('workOrderStep.order.fixedOnSite')
                          : t('workOrderStep.order.skipped');
                    return (
                        <XStack
                            key={step.activity}
                            alignItems="center"
                            gap={12}
                            minHeight={56}
                            paddingHorizontal={14}
                            paddingVertical={10}
                            borderTopWidth={i === 0 ? 0 : 1}
                            borderColor="$border"
                            onPress={workOrder && onOpen ? () => onOpen(step.activity) : undefined}
                            pressStyle={workOrder && onOpen ? { opacity: 0.7 } : undefined}
                            accessibilityRole={workOrder && onOpen ? 'button' : undefined}
                            testID={`order-work-order-${step.activity}`}
                        >
                            <YStack flex={1} minWidth={0} gap={2}>
                                {workOrder?.code ? (
                                    <Body fontFamily="$mono" fontSize={13} lineHeight={17} fontWeight="600" tone="secondary" numberOfLines={1} selectable>
                                        {workOrder.code}
                                    </Body>
                                ) : null}
                                <Body fontSize={15} lineHeight={20} fontWeight="700" numberOfLines={2}>
                                    {line}
                                </Body>
                            </YStack>
                            {stage ? (
                                <Body flexShrink={0} fontSize={12} lineHeight={16} fontWeight="800" color={stage === 'fixed' ? '$successText' : stage === 'canceled' ? '$textSecondary' : '$infoText'}>
                                    {t(`workOrder.stage.${stage}`)}
                                </Body>
                            ) : null}
                            {workOrder && onOpen ? <IssueIcon name="arrow" size={16} strokeWidth={2.4} color="textMuted" /> : null}
                        </XStack>
                    );
                })}
            </Card>
        </Section>
    );
}

export default OrderWorkOrders;
