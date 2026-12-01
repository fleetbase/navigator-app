/**
 * The failed check asks what now — design round 3, s203 (idea B).
 *
 * A step whose check raises a work order on a failure (`raise_work_order`
 * with `require_inspection`) does not add a step: when the check sent with
 * the order finds problems, this sheet rises over it and asks what happens
 * next. Three ways out, as many as the organisation offers
 * (`work_order_answers`):
 *
 *   - **a work order, and carry on**: every failed item goes in one work
 *     order; the delivery goes ahead;
 *   - **a work order, and stop here**: the waypoint goes to Can't deliver
 *     with "unsafe" picked (the failed-delivery flow takes over);
 *   - **fixed on site**: what the driver did and an after photo; no work
 *     order.
 *
 * The next screen is the short confirm (WorkOrderStepScreen), with the note
 * and the date. A check that found the vehicle unsafe cannot carry on (the
 * server holds the step), so that answer is not offered then.
 */
import { useState } from 'react';
import { XStack, YStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { SheetModal } from '../../ui/SheetModal';
import { useTranslation } from '../../i18n/useTranslation';
import { failedCheckFor, useWorkOrderLedgerRevision, type WorkOrderAnswer } from '../../data/workOrderSteps';
import Svg, { Path, Rect } from 'react-native-svg';
import { IssueIcon } from '../me/issueParts';
import { useColor } from '../me/parts';
import { useStepContext } from './parts';

export interface WorkOrderChoiceSheetProps {
    visible: boolean;
    orderId: string;
    activityCode: string;
    /** The driver's vehicle, named when the check did not say which it was. */
    vehicleName?: string;
    vehiclePlate?: string;
    onChoose: (answer: WorkOrderAnswer) => void;
    onClose: () => void;
}

const LOOK: Record<WorkOrderAnswer, { fill: string; ink: string; icon: 'wrench' | 'stop' | 'tick' }> = {
    carry_on: { fill: '$infoFill', ink: 'infoText', icon: 'wrench' },
    stop: { fill: '$dangerFill', ink: 'dangerText', icon: 'stop' },
    fixed_on_site: { fill: '$successFill', ink: 'successText', icon: 'tick' },
};

export function WorkOrderChoiceSheet({ visible, orderId, activityCode, vehicleName, vehiclePlate, onChoose, onClose }: WorkOrderChoiceSheetProps) {
    const { t } = useTranslation();
    useWorkOrderLedgerRevision();
    const ctx = useStepContext(orderId, activityCode);
    const check = failedCheckFor(orderId);
    const offered = (ctx.settings?.answers ?? ['carry_on', 'stop', 'fixed_on_site']).filter((answer) => !(answer === 'carry_on' && check?.unsafe));
    const [choice, setChoice] = useState<WorkOrderAnswer | undefined>(undefined);
    const picked = choice && offered.includes(choice) ? choice : offered[0];

    const assetName = check?.vehicleName ?? vehicleName;
    const assetPlate = check?.vehiclePlate ?? vehiclePlate;
    const items = check?.items ?? [];

    const primary = picked === 'stop' ? t('workOrderChoice.goStop') : picked === 'fixed_on_site' ? t('workOrderChoice.goFixed') : t('workOrderChoice.goCarryOn');

    return (
        <SheetModal visible={visible} onClose={onClose} dismissLabel={t('common.cancel')} testID="work-order-choice">
            <YStack backgroundColor="$background" borderTopLeftRadius={26} borderTopRightRadius={26} borderTopWidth={1} borderColor="$border" paddingHorizontal={16} paddingBottom={28} gap={12}>
                <YStack alignSelf="center" width={40} height={5} borderRadius={3} backgroundColor="$textMuted" marginTop={8} marginBottom={2} />
                <YStack gap={4}>
                    <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.72} textTransform="uppercase" tone="danger">
                        {t('workOrderChoice.eyebrow', { count: items.length })}
                    </Body>
                    <Body fontSize={24} lineHeight={28} fontWeight="800" letterSpacing={-0.24} accessibilityRole="header">
                        {assetName ? t('workOrderChoice.title', { asset: assetName }) : t('workOrderChoice.titlePlain')}
                    </Body>
                    {assetName || assetPlate || ctx.place ? (
                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                            {assetName ?? ''}
                            {assetName && assetPlate ? ' · ' : ''}
                            {assetPlate ? (
                                <Body fontFamily="$mono" fontSize={13} tone="secondary">
                                    {assetPlate}
                                </Body>
                            ) : null}
                            {ctx.place ? `${assetName || assetPlate ? ' · ' : ''}${ctx.place}` : ''}
                        </Body>
                    ) : null}
                </YStack>

                {items.length ? (
                    <YStack borderRadius={14} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="work-order-choice-items">
                        {items.map((item, i) => (
                            <XStack key={`${i}-${item.label}`} alignItems="center" gap={10} height={40} paddingHorizontal={12} borderTopWidth={i === 0 ? 0 : 1} borderColor="$border">
                                <YStack width={10} height={10} borderRadius={2} backgroundColor="$dangerText" />
                                <Body flex={1} minWidth={0} fontSize={14} lineHeight={18} fontWeight="700" numberOfLines={1}>
                                    {item.label}
                                </Body>
                                {item.photos ? (
                                    <Body flexShrink={0} fontSize={13} lineHeight={17} tone="secondary">
                                        {t('workOrderChoice.photos', { count: item.photos })}
                                    </Body>
                                ) : null}
                            </XStack>
                        ))}
                    </YStack>
                ) : null}

                <YStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={t('workOrderChoice.label')}>
                    {offered.map((answer) => {
                        const on = picked === answer;
                        const look = LOOK[answer];
                        return (
                            <XStack
                                key={answer}
                                alignItems="flex-start"
                                gap={12}
                                padding={14}
                                borderRadius={16}
                                borderWidth={on ? 2 : 1}
                                borderColor={on ? '$primary' : '$border'}
                                backgroundColor={on ? '$primaryFill' : '$surface'}
                                onPress={() => setChoice(answer)}
                                pressStyle={{ opacity: 0.8 }}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: on }}
                                testID={`work-order-choice-${answer}`}
                            >
                                <YStack width={40} height={40} borderRadius={12} flexShrink={0} alignItems="center" justifyContent="center" backgroundColor={look.fill as never}>
                                    <ChoiceIcon name={look.icon} ink={look.ink} />
                                </YStack>
                                <YStack flex={1} minWidth={0} gap={2}>
                                    <Body fontSize={16} lineHeight={21} fontWeight="800">
                                        {t(`workOrderChoice.${answer}.title`)}
                                    </Body>
                                    <Body fontSize={13} lineHeight={18} tone="secondary">
                                        {answer === 'carry_on' && items.length < 2 ? t('workOrderChoice.carry_on.bodyOne') : t(`workOrderChoice.${answer}.body`)}
                                    </Body>
                                </YStack>
                                <YStack width={22} height={22} borderRadius={11} flexShrink={0} marginTop={9} borderWidth={on ? 7 : 2} borderColor={on ? '$primary' : '$textMuted'} />
                            </XStack>
                        );
                    })}
                </YStack>

                <YStack marginTop={4} gap={6}>
                    <XStack height={60} alignItems="center" justifyContent="center" borderRadius={16} backgroundColor="$primary" onPress={() => picked && onChoose(picked)} pressStyle={{ opacity: 0.85 }} accessibilityRole="button" accessibilityLabel={primary} testID="work-order-choice-go">
                        <Body fontSize={18} lineHeight={23} fontWeight="800" tone="onPrimary">
                            {primary}
                        </Body>
                    </XStack>
                    <Body center fontSize={13} lineHeight={17} tone="secondary">
                        {t('workOrderChoice.note')}
                    </Body>
                </YStack>
            </YStack>
        </SheetModal>
    );
}

/** The mockup's marks: a wrench, a stop square, a tick. */
function ChoiceIcon({ name, ink }: { name: 'wrench' | 'stop' | 'tick'; ink: string }) {
    if (name === 'tick') return <IssueIcon name="tick" size={20} strokeWidth={2.6} color={ink} />;
    if (name === 'stop') return <StopMark ink={ink} />;
    return <WrenchMark ink={ink} />;
}

function StopMark({ ink }: { ink: string }) {
    const color = useColor(ink);
    return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
            <Rect x={5} y={5} width={14} height={14} rx={2} />
        </Svg>
    );
}

function WrenchMark({ ink }: { ink: string }) {
    const color = useColor(ink);
    return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z" />
        </Svg>
    );
}

export default WorkOrderChoiceSheet;
