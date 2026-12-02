/**
 * One fill-up, opened from the log — design round 3, combined fuel 4
 * (FuelCombinedStates F, with C), and FuelStates (A, C, D, E, G).
 *
 * The receipt (tap for full size), what was paid, where and when, and where it
 * stands: Saved on phone, Sent, Verified, Rejected. Then the facts: fuel,
 * price per litre (worked out), odometer, this tank's economy, the vehicle.
 *
 * Edit opens the form with these values (the "From receipt" marks are not
 * kept once saved). Remove asks once, then the fill-up leaves the log with six
 * seconds of Undo before the removal is sent. Once dispatch has verified,
 * rejected or is checking it, Edit and Remove go: the server would allow the
 * change, the lock is the app's.
 *
 * A fill-up still on the phone says so (C); one the server refused (E) says
 * that, and offers to try again, without the photo when it was the photo.
 */
import { useState } from 'react';
import { Modal, View } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { useTranslation } from '../i18n/useTranslation';
import { useSettings } from '../settings';
import { useFleetbase } from '../api';
import { computeEconomy, useFuelReport, useFuelWrites, type FuelReportRecord } from '../data';
import { PhotoReview } from './camera/PhotoCamera';
import { economyLabel } from './me/fuelSummary';
import { scheduleRemoval } from './fuel/session';
import { FuelMessage, FuelSheet, ReceiptThumb, Standing, StateButton, filledAt, fuelTypeLabel, isLocked, majorOf, money, odometerText, standingOf, unitPrice, unitsFor, vehicleLabel, whenText } from './fuel/parts';

export function FuelReportScreen({
    report: row,
    previous,
    onEdit,
    onRemoved,
    onMessageDispatch,
}: {
    report: FuelReportRecord;
    /** The prior fill on the same vehicle, so this tank's economy can be shown. */
    previous?: FuelReportRecord | null;
    onEdit?: (report: FuelReportRecord) => void;
    /** Removed (Undo waits on the log). */
    onRemoved?: () => void;
    /** "Something wrong? Message dispatch", once it is locked. */
    onMessageDispatch?: () => void;
}) {
    const { t } = useTranslation();
    const { units } = useSettings();
    const { queue } = useFleetbase();
    // A fill-up still on the phone has nothing to read from the server.
    const fetched = useFuelReport(row.local ? undefined : row.id, row);
    const report = (row.local ? row : fetched) ?? row;
    const { remove } = useFuelWrites();
    const [confirming, setConfirming] = useState(false);
    const [viewing, setViewing] = useState(false);
    // Which retry is being sent, for its spinner.
    const [retrying, setRetrying] = useState<'again' | 'withoutPhoto' | null>(null);

    const standing = standingOf(report);
    const locked = isLocked(report);
    const amount = majorOf(report.amount, report.currency);
    const volume = report.volume != null && report.volume !== '' ? Number(report.volume) : undefined;
    const unit = report.metric_unit ?? unitsFor(units).volume;
    const price = amount != null && volume ? amount / volume : undefined;
    const economy = economyLabel(computeEconomy(previous, report));
    const localPhoto = report.local?.photos?.[0];
    const receiptUrl = report.files?.find((f) => !!f?.url)?.url ?? undefined;
    const when = whenText(filledAt(report), t, true);
    const where = [report.station, when].filter(Boolean).join(' · ');
    const typeWord = fuelTypeLabel(report.fuel_type, t);

    const facts: { key: string; label: string; value: string; mono?: boolean; plate?: string | null }[] = [];
    facts.push({ key: 'fuel', label: t('fuel.detail.fuel'), value: [volume != null ? `${volume.toFixed(2)} ${unit}` : '—', typeWord].filter(Boolean).join(' ') });
    if (price != null) facts.push({ key: 'price', label: t('fuel.detail.price'), value: t('fuel.detail.perUnit', { price: unitPrice(price, report.currency), unit: unit === 'gal' ? t('fuel.units.gallon') : t('fuel.units.litre') }) });
    facts.push({ key: 'odometer', label: t('fuel.detail.odometer'), value: `${odometerText(report.odometer)} ${unitsFor(units).distance}`, mono: true });
    if (economy) facts.push({ key: 'economy', label: t('fuel.detail.thisTank'), value: economy });
    facts.push({ key: 'vehicle', label: t('fuel.detail.vehicle'), value: vehicleLabel(report.vehicle) ?? t('fuel.log.noVehicle'), plate: report.vehicle?.plate_number });

    const confirmRemove = () => {
        setConfirming(false);
        const target = report;
        // Out of the log now; sent once the Undo has run out.
        scheduleRemoval(target, () => void remove(target));
        onRemoved?.();
    };

    /** E: the server said no. Again as it is, or without the photo when the photo was the trouble. */
    const retry = (withoutPhoto: boolean) => {
        if (!report.local || retrying) return;
        if (withoutPhoto) {
            const item = queue.snapshot().items.find((i) => i.id === report.local!.queueId);
            const body = { ...((item?.body ?? {}) as Record<string, unknown>) };
            delete body.photos;
            queue.amend(report.local.queueId, body);
        } else {
            queue.retryFailed();
        }
        setRetrying(withoutPhoto ? 'withoutPhoto' : 'again');
        void queue.flush().finally(() => setRetrying(null));
    };

    return (
        <YStack flex={1} backgroundColor="$background" testID="fuel-report">
            <YStack flex={1} paddingHorizontal={16} paddingTop={4} gap={12}>
                {/* The receipt, what was paid, where and when, where it stands. */}
                <XStack gap={12} alignItems="center">
                    {localPhoto || receiptUrl ? <ReceiptThumb photo={localPhoto} url={receiptUrl} width={64} height={80} label={t('fuel.detail.receiptLabel')} onPress={() => setViewing(true)} /> : null}
                    <YStack flex={1} minWidth={0} gap={4}>
                        <Body fontSize={28} lineHeight={32} fontWeight="800" tabular numberOfLines={1} adjustsFontSizeToFit>
                            {amount != null ? money(amount, report.currency) : volume != null ? `${volume.toFixed(2)} ${unit}` : '—'}
                        </Body>
                        {where ? (
                            <Body fontSize={14} lineHeight={19} tone="secondary" numberOfLines={2}>
                                {where}
                            </Body>
                        ) : null}
                        <Standing standing={standing} t={t} pill testID="fuel-status" />
                    </YStack>
                </XStack>

                {/* C: still on the phone. E: the server said no. */}
                {standing === 'saved' ? <FuelMessage tone="calm" icon="phone" title={t('fuel.states.savedTitle')} body={localPhoto ? t('fuel.states.savedBodyRead') : t('fuel.states.savedBody')} testID="fuel-saved-on-phone" /> : null}
                {standing === 'failed' ? (
                    <YStack gap={8}>
                        <FuelMessage tone="warning" icon="warn" title={t('fuel.states.notSentTitle')} body={localPhoto ? t('fuel.states.notSentPhoto') : t('fuel.states.notSentBody')} testID="fuel-not-sent" />
                        <XStack gap={8}>
                            {localPhoto ? <StateButton kind="secondary" label={t('fuel.states.sendWithoutPhoto')} onPress={() => retry(true)} loading={retrying === 'withoutPhoto'} testID="fuel-send-without-photo" /> : null}
                            <StateButton label={t('fuel.states.tryAgain')} onPress={() => retry(false)} loading={retrying === 'again'} testID="fuel-try-again" />
                        </XStack>
                    </YStack>
                ) : null}

                <YStack borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fuel-detail-rows">
                    {facts.map((fact, i) => (
                        <XStack key={fact.key} alignItems="center" justifyContent="space-between" gap={10} height={40} paddingHorizontal={14} borderTopWidth={i === 0 ? 0 : 1} borderColor="$border" testID={`fuel-row-${fact.key}`}>
                            <Body fontSize={14} lineHeight={18} tone="secondary">
                                {fact.label}
                            </Body>
                            <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="800" tabular fontFamily={fact.mono ? '$mono' : undefined} numberOfLines={1}>
                                {fact.value}
                                {fact.plate ? (
                                    <Body fontFamily="$mono" fontSize={14} fontWeight="800">
                                        {` · ${fact.plate}`}
                                    </Body>
                                ) : null}
                            </Body>
                        </XStack>
                    ))}
                </YStack>

                {report.note ? (
                    <YStack padding={14} gap={4} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fuel-note">
                        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                            {t('fuel.form.note')}
                        </Body>
                        <Body fontSize={15} lineHeight={21}>
                            {report.note}
                        </Body>
                    </YStack>
                ) : null}

                {locked ? (
                    // G: dispatch has looked at it. Edit and Remove are gone.
                    <XStack alignItems="center" gap={8} minHeight={44} onPress={onMessageDispatch} pressStyle={onMessageDispatch ? { opacity: 0.6 } : undefined} accessibilityRole={onMessageDispatch ? 'button' : 'text'} testID="fuel-locked">
                        <Body flex={1} fontSize={14} lineHeight={19} tone="secondary">
                            {t('fuel.detail.locked')}
                            {onMessageDispatch ? (
                                <Body fontSize={14} lineHeight={19} fontWeight="700" tone="brand">
                                    {` ${t('fuel.detail.messageDispatch')}`}
                                </Body>
                            ) : null}
                        </Body>
                    </XStack>
                ) : (
                    <XStack gap={8}>
                        <StateButton kind="secondary" icon="pencil" label={t('fuel.detail.edit')} onPress={onEdit ? () => onEdit(report) : undefined} testID="fuel-edit" />
                        <StateButton kind="danger" icon="trash" label={t('fuel.detail.remove')} onPress={() => setConfirming(true)} testID="fuel-remove" />
                    </XStack>
                )}
            </YStack>

            {/* C (FuelStates): ask once, then Undo for six seconds on the log. */}
            <FuelSheet
                visible={confirming}
                onClose={() => setConfirming(false)}
                title={t('fuel.detail.removeTitle')}
                body={t('fuel.detail.removeBody', { what: [[amount != null ? money(amount, report.currency) : undefined, report.station ? t('fuel.detail.atStation', { station: report.station }) : undefined].filter(Boolean).join(' '), when ? when.charAt(0).toLowerCase() + when.slice(1) : undefined].filter(Boolean).join(', ') })}
                t={t}
                testID="fuel-remove-confirm"
            >
                <XStack gap={8}>
                    <StateButton kind="secondary" label={t('fuel.detail.keep')} onPress={() => setConfirming(false)} testID="fuel-remove-keep" />
                    <StateButton kind="danger" icon="trash" label={t('fuel.detail.remove')} onPress={confirmRemove} testID="fuel-remove-yes" />
                </XStack>
            </FuelSheet>

            {viewing && (localPhoto || receiptUrl) ? (
                <Modal visible transparent animationType="fade" onRequestClose={() => setViewing(false)} statusBarTranslucent>
                    <View style={{ flex: 1 }}>
                        <PhotoReview photo={(localPhoto ?? receiptUrl) as string} index={0} total={1} backLabel={t('photoCamera.review.back')} onBack={() => setViewing(false)} />
                    </View>
                </Modal>
            ) : null}
        </YStack>
    );
}

export default FuelReportScreen;
