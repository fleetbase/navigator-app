/**
 * Log a fill-up, step two: the form — design round 3, combined fuel 3
 * (FuelForm, s168), with states B (read in part) and E (a value looks wrong)
 * from FuelCombinedStates (s169), and editing (FuelStates B).
 *
 * Idea A's form with idea D's inputs: the label inside the box, one big
 * number. Opened filled in by the receipt camera's shutter, or empty by "Type
 * it in". What was read off the receipt is marked "From receipt", a word and a
 * mark; typing over it takes the mark away. What was not read is left empty,
 * and after a scan the two figures that matter say "Not read · type it".
 *
 * Worked out, not typed: a dashed box, and the line under it says how. Any two
 * of total, litres and price give the third (whichever two were typed last);
 * the odometer starts at the vehicle's last reading, with the distance since
 * the last fill-up. Nothing worked out is stored: the server keeps volume and
 * amount, the price per litre is arithmetic.
 *
 * Checks, not blocks: an odometer that goes backwards, more fuel than the tank
 * holds, a price far from the last few. Save asks once ("Save anyway"), and
 * what was saved anyway is sent with the fill-up as a flag for dispatch.
 *
 * Saved through the queue (data/useFuelReports, `useFuelWrites`): with no
 * signal the fill-up, its receipt photo included, waits on the phone and is
 * sent by itself; the log says "Saved on phone", then "Sent".
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, TextInput, View } from 'react-native';
import { XStack, YStack } from 'tamagui';
import { Body } from '../ui/Text';
import { ErrorState } from '../ui/Banner';
import { useTranslation } from '../i18n/useTranslation';
import { useDeviceLocation, toGeoPoint } from '../shell';
import { useSettings } from '../settings';
import { fontFaces } from '../theme/fonts';
import { useFuelWrites, useVehicle, vehicleDescription, type FuelDraft, type FuelReportRecord, type FuelSaveOutcome } from '../data';
import { formatDay, shownDigits } from '../format';
import { CurrencySheet } from './fuel/CurrencySheet';
import { FootBar, FootButton, KeyboardFrame, cleanReading, keyboardScrollProps, useInk } from './inspection/parts';
import { DateInput, formatPicked, parsePicked } from './inspection/DateInput';
import { PhotoReview } from './camera/PhotoCamera';
import { readCount } from './fuel/receipt';
import type { FuelScan } from './fuel/session';
import { VehicleSheet } from './fuel/VehicleSheet';
import {
    CardButton,
    FUEL_TYPES,
    FromReceipt,
    FuelIcon,
    FuelMessage,
    FuelSheet,
    ReceiptThumb,
    RoundBack,
    StateButton,
    currencyMark,
    filledAt,
    fuelTypeKey,
    fuelTypeLabel,
    majorOf,
    money,
    odometerText,
    unitPrice,
    unitsFor,
    vehicleLabel,
    volumeText,
    whenText,
} from './fuel/parts';
import { useTopInset } from '../navigation/useTopInset';

type T = (key: string, options?: Record<string, unknown>) => string;
type Money3 = 'total' | 'volume' | 'price';
type Check = { flag: 'odometer_behind' | 'over_tank' | 'price_off'; title: string; body: string };

/** A price this far from the median of the last few is asked about. */
const PRICE_TOLERANCE = 0.25;

const parse = (text: string): number | undefined => {
    const n = Number(text.replace(/\s/g, '').replace(',', '.'));
    return text.trim() !== '' && Number.isFinite(n) ? n : undefined;
};

export interface FormVehicle {
    id?: string;
    name?: string;
    plate?: string | null;
}

export function FuelReportCreateScreen({
    driverId,
    currency: driverCurrency = 'USD',
    organizationCurrency,
    vehicle: initialVehicle,
    reports,
    scan: initialScan,
    fromScan,
    editing,
    location,
    onBack,
    onRetake,
    onSaved,
}: {
    driverId?: string;
    /** The driver's currency, the default; a receipt that prints its own code wins, and the driver can choose another. */
    currency?: string;
    /** The organisation's currency: first in the currency list. */
    organizationCurrency?: string;
    /** The vehicle the fill-up is for: the one chosen at the camera, else the assigned one. */
    vehicle?: FormVehicle;
    /** The driver's fill-ups, newest first: the last one on this vehicle, and the last few prices. */
    reports?: FuelReportRecord[] | null;
    /** The receipt camera's photo and reading. */
    scan?: FuelScan;
    /** Opened by the camera: the way back is to it. */
    fromScan?: boolean;
    /** A fill-up being changed (Edit): its values, no "From receipt" marks. */
    editing?: FuelReportRecord;
    /** Overrides the device's fix; tests pass one. */
    location?: { type: 'Point'; coordinates: [number, number] } | null;
    onBack: () => void;
    /** Opens the receipt camera again; its photo and reading come back to `done`. */
    onRetake: (done: (scan: FuelScan) => void) => void;
    onSaved: (outcome: FuelSaveOutcome) => void;
}) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const ink = useInk();
    const { units: unitSetting } = useSettings();
    const coordinates = useDeviceLocation();
    const { save, busy } = useFuelWrites(driverId);

    /* -- What the form starts with. ------------------------------------------------- */
    const [scan, setScan] = useState<FuelScan | undefined>(initialScan);
    const reading = scan?.reading ?? {};
    const scanned = !!scan?.photo && !editing;
    // Chosen on the form, else as the fill-up was saved, else as the receipt prints it, else the organisation's.
    const [chosenCurrency, setChosenCurrency] = useState<string | null>(null);
    const [choosingCurrency, setChoosingCurrency] = useState(false);
    const currency = (chosenCurrency ?? editing?.currency ?? reading.currency ?? driverCurrency).toUpperCase();
    const recentCurrencies = useMemo(() => Array.from(new Set((reports ?? []).map((r) => (r.currency ?? '').toUpperCase()).filter(Boolean))).slice(0, 4), [reports]);
    const units = unitsFor(unitSetting);
    const volumeUnit = (editing?.metric_unit as 'L' | 'gal' | undefined) ?? units.volume;

    const [vehicle, setVehicle] = useState<FormVehicle | undefined>(editing?.vehicle?.id ? { id: editing.vehicle.id, name: vehicleLabel(editing.vehicle), plate: editing.vehicle.plate_number } : (scan?.vehicle ?? initialVehicle));
    const [choosingVehicle, setChoosingVehicle] = useState(false);
    const { vehicle: record } = useVehicle(vehicle?.id);

    // Typed and shown as people write it: whole tögrög, two places for dollars. Stored per the API.
    const digits = shownDigits(currency);
    const [raw, setRaw] = useState<Record<Money3, string>>(() => {
        if (editing) {
            const total = majorOf(editing.amount, editing.currency);
            return { total: total != null ? total.toFixed(digits) : '', volume: editing.volume != null ? String(editing.volume) : '', price: '' };
        }
        return { total: reading.total != null ? reading.total.toFixed(digits) : '', volume: reading.volume != null ? reading.volume.toFixed(2) : '', price: '' };
    });
    /** The three, by when they were last given (typed or read); the third is worked out from the last two. */
    const [order, setOrder] = useState<Money3[]>(() => (editing ? ['total', 'volume'] : (['total', 'volume'] as Money3[]).filter((f) => (f === 'total' ? reading.total : reading.volume) != null)));
    /** Fields that still hold what the receipt said. */
    const [fromReceipt, setFromReceipt] = useState<Set<string>>(() => new Set(editing ? [] : (['total', 'volume', 'fuelType', 'station', 'at'] as const).filter((k) => reading[k] != null)));

    const [fuelType, setFuelType] = useState<string | undefined>(editing?.fuel_type ?? reading.fuelType ?? undefined);
    const [station, setStation] = useState(editing?.station ?? reading.station ?? '');
    const [at, setAt] = useState<string>(editing ? (filledAt(editing) ?? new Date().toISOString()) : (reading.at ?? new Date().toISOString()));
    const [note, setNote] = useState(editing?.note ?? '');
    const [noteOpen, setNoteOpen] = useState(!!editing?.note);
    const [stationSheet, setStationSheet] = useState(false);
    const [focused, setFocused] = useState<string | null>(null);
    const [viewing, setViewing] = useState(false);
    const [check, setCheck] = useState<Check[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const scroll = useRef<ScrollView>(null);

    /* -- The fill-ups on this vehicle: the last one, and the last few prices. ---------- */
    const onVehicle = useMemo(() => (reports ?? []).filter((r) => r.id !== editing?.id && (!vehicle?.id || !r.vehicle?.id || r.vehicle.id === vehicle.id)), [reports, editing?.id, vehicle?.id]);
    const editingAt = editing ? new Date(filledAt(editing) ?? 0).getTime() : Infinity;
    const lastFill = useMemo(
        () =>
            [...onVehicle]
                .filter((r) => r.odometer != null && r.odometer !== '' && new Date(filledAt(r) ?? 0).getTime() < editingAt)
                .sort((a, b) => String(filledAt(b) ?? '').localeCompare(String(filledAt(a) ?? '')))[0],
        [onVehicle, editingAt]
    );
    const lastFillOdo = parse(String(lastFill?.odometer ?? ''));
    const vehicleOdo = editing ? undefined : parse(String(record?.odometer ?? ''));
    /** The highest reading the phone knows of: an odometer under it goes backwards. */
    const reference = Math.max(lastFillOdo ?? -Infinity, vehicleOdo ?? -Infinity);

    /* -- The odometer: the vehicle's last reading, worked out, until it is typed. ------ */
    const prefill = !editing && vehicleOdo != null && (lastFillOdo == null || vehicleOdo >= lastFillOdo) ? String(Math.round(vehicleOdo)) : '';
    const [odoTyped, setOdoTyped] = useState<string | null>(editing ? (editing.odometer != null ? String(editing.odometer) : '') : null);
    const odometer = odoTyped ?? prefill;
    const odoAuto = odoTyped === null && !!prefill;
    const odoValue = parse(cleanReading(odometer));

    /* -- Total, litres, price: two given, the third worked out. ------------------------ */
    const givens = order.filter((f) => parse(raw[f]) != null && parse(raw[f])! > 0).slice(-2);
    const derived: Money3 | undefined = givens.length === 2 ? (['total', 'volume', 'price'] as Money3[]).find((f) => !givens.includes(f)) : undefined;
    const valueOf = (f: Money3): number | undefined => {
        if (f !== derived) return parse(raw[f]);
        const total = parse(raw.total);
        const volume = parse(raw.volume);
        const price = parse(raw.price);
        if (f === 'price' && total != null && volume) return total / volume;
        if (f === 'volume' && total != null && price) return total / price;
        if (f === 'total' && volume != null && price != null) return volume * price;
        return undefined;
    };
    const total = valueOf('total');
    const volume = valueOf('volume');
    const price = valueOf('price');
    const shown = (f: Money3): string => {
        if (f !== derived) return raw[f];
        const v = valueOf(f);
        if (v == null) return '';
        return f === 'price' ? v.toFixed(digits === 0 ? 1 : 3) : f === 'volume' ? v.toFixed(2) : v.toFixed(digits);
    };

    const give = (f: Money3, text: string) => {
        setRaw((was) => ({ ...was, [f]: text }));
        setOrder((was) => [...was.filter((x) => x !== f), f]);
        setFromReceipt((was) => {
            if (!was.has(f)) return was;
            const next = new Set(was);
            next.delete(f);
            return next;
        });
        setError(null);
    };
    const unmark = (key: string) =>
        setFromReceipt((was) => {
            if (!was.has(key)) return was;
            const next = new Set(was);
            next.delete(key);
            return next;
        });

    /** A new photo from the camera: its reading fills what has not been typed. */
    const retake = useCallback(() => {
        onRetake((next) => {
            setScan((was) => ({ ...was, ...next, vehicle: was?.vehicle }));
            const r = next.reading ?? {};
            const marks: string[] = [];
            setRaw((was) => {
                const out = { ...was };
                if (r.total != null && (fromReceipt.has('total') || !was.total)) {
                    out.total = r.total.toFixed(digits);
                    marks.push('total');
                }
                if (r.volume != null && (fromReceipt.has('volume') || !was.volume)) {
                    out.volume = r.volume.toFixed(2);
                    marks.push('volume');
                }
                return out;
            });
            if (r.total != null || r.volume != null) setOrder((was) => [...was.filter((x) => x === 'price'), 'total', 'volume']);
            if (r.fuelType && (fromReceipt.has('fuelType') || !fuelType)) {
                setFuelType(r.fuelType);
                marks.push('fuelType');
            }
            if (r.station && (fromReceipt.has('station') || !station)) {
                setStation(r.station);
                marks.push('station');
            }
            if (r.at) {
                setAt(r.at);
                marks.push('at');
            }
            setFromReceipt((was) => new Set([...was, ...marks]));
        });
    }, [onRetake, fromReceipt, digits, fuelType, station]);

    /* -- Checks: asked once, saved anyway. --------------------------------------------- */
    const odoBehind = odoValue != null && Number.isFinite(reference) && odoValue < reference;
    const capacity = parse(String(record?.fuel_capacity ?? editing?.vehicle?.fuel_capacity ?? ''));
    const capacityUnit = record?.fuel_volume_unit ? (/gal/i.test(record.fuel_volume_unit) ? 'gal' : 'L') : volumeUnit;
    const overTank = volume != null && capacity != null && capacity > 0 && capacityUnit === volumeUnit && volume > capacity * 1.02;
    const recentPrice = useMemo(() => {
        const prices = onVehicle
            .concat((reports ?? []).filter((r) => r.id !== editing?.id))
            .filter((r, i, all) => all.findIndex((x) => x.id === r.id) === i)
            .filter((r) => (r.currency ?? '').toUpperCase() === currency && (r.metric_unit ?? volumeUnit) === volumeUnit)
            .slice(0, 5)
            .map((r) => {
                const m = majorOf(r.amount, r.currency);
                const v = parse(String(r.volume ?? ''));
                return m != null && v ? m / v : undefined;
            })
            .filter((p): p is number => p != null && p > 0)
            .sort((a, b) => a - b);
        return prices.length >= 2 ? prices[Math.floor(prices.length / 2)] : undefined;
    }, [onVehicle, reports, editing?.id, currency, volumeUnit]);
    const priceOff = price != null && recentPrice != null && Math.abs(price - recentPrice) / recentPrice > PRICE_TOLERANCE;

    const checks = (): Check[] => {
        const out: Check[] = [];
        if (odoBehind && odoValue != null) out.push({ flag: 'odometer_behind', title: t('fuel.checks.odometerTitle'), body: t('fuel.checks.odometerBody', { distance: odometerText(reference - odoValue), unit: units.distance }) });
        if (overTank && volume != null && capacity != null) out.push({ flag: 'over_tank', title: t('fuel.checks.tankTitle'), body: t('fuel.checks.tankBody', { volume: volumeText(volume), unit: volumeUnit, vehicle: vehicle?.name ?? t('fuel.checks.theVehicle'), capacity: formatCapacity(capacity), }) });
        if (priceOff && price != null && recentPrice != null) out.push({ flag: 'price_off', title: t('fuel.checks.priceTitle'), body: t('fuel.checks.priceBody', { price: unitPrice(price, currency), usual: unitPrice(recentPrice, currency), unit: unitWord(volumeUnit, t) }) });
        return out;
    };

    /* -- Saving. ------------------------------------------------------------------------ */
    const point = location ?? (toGeoPoint(coordinates) as { type: 'Point'; coordinates: [number, number] } | null);
    const missing = !vehicle?.id && !editing ? 'vehicle' : !(volume != null && volume > 0) ? 'volume' : odoValue == null ? 'odometer' : null;

    const commit = useCallback(
        async (flags: string[]) => {
            setCheck(null);
            setError(null);
            const draft: FuelDraft = {
                odometer: String(Math.round(odoValue ?? 0)),
                volume: (volume ?? 0).toFixed(2),
                metricUnit: volumeUnit,
                amount: total != null ? total.toFixed(digits) : undefined,
                currency,
                location: editing ? undefined : point,
                station,
                fuelType: fuelType ?? '',
                note: noteOpen ? note : (editing?.note ?? ''),
                vehicleId: vehicle?.id,
                filledAt: at,
                flags,
                // On a change, only a receipt taken again is sent (and replaces the old one).
                photos: editing ? (scan?.photo ? [scan.photo] : undefined) : scan?.photo ? [scan.photo] : [],
            };
            const outcome = await save(draft, editing, { vehicleName: vehicle?.name, plate: vehicle?.plate });
            if (outcome.kind === 'failed') {
                setError(outcome.message === 'sending' ? t('fuel.form.sendingNow') : outcome.message);
                return;
            }
            onSaved(outcome);
        },
        [odoValue, volume, volumeUnit, total, digits, currency, editing, point, station, fuelType, noteOpen, note, vehicle, at, scan, save, onSaved, t]
    );

    const onSave = () => {
        if (missing) return;
        const found = checks();
        if (found.length) {
            setCheck(found);
            return;
        }
        void commit([]);
    };

    /* -- Words. ------------------------------------------------------------------------- */
    const mark = currencyMark(currency);
    const vehicleLine = vehicle?.id || vehicle?.name ? { name: vehicle.name ?? (record?.name || vehicleDescription(record) || undefined), plate: vehicle.plate ?? record?.plate_number ?? null } : undefined;
    const sinceLast = odoValue != null && lastFillOdo != null && odoValue > lastFillOdo ? odoValue - lastFillOdo : undefined;
    const lastFillDay = lastFill ? formatDay(filledAt(lastFill)) : undefined;
    const partial = scanned && readCount(reading) > 0;

    const workedOut = (f: Money3): string | undefined => {
        if (f !== derived) return undefined;
        if (f === 'price' && total != null && volume) return `${money(total, currency)} ÷ ${volumeText(volume)} ${volumeUnit}`;
        if (f === 'volume' && total != null && price) return `${money(total, currency)} ÷ ${unitPrice(price, currency)}`;
        if (f === 'total' && volume != null && price != null) return `${volumeText(volume)} ${volumeUnit} × ${unitPrice(price, currency)}`;
        return undefined;
    };

    /** Under a box: From receipt, Not read · type it, Worked out · how, or nothing. */
    const under = (f: Money3) => {
        if (fromReceipt.has(f)) return <FromReceipt t={t} />;
        const how = workedOut(f);
        if (how) return <Sub icon="calc" lead={t('fuel.form.workedOut')} bold={how} />;
        if (f !== 'price' && partial && !raw[f] && focused !== f) return <Flag text={t('fuel.form.notRead')} />;
        if (f === 'price' && !derived) {
            const waits = parse(raw.total) != null && !(volume != null) ? t('fuel.form.waitsForLitres', { unit: unitWord(volumeUnit, t, true) }) : parse(raw.volume) != null && total == null ? t('fuel.form.waitsForTotal') : t('fuel.form.workedOutForYou');
            return <Sub icon="calc" lead={waits} />;
        }
        return null;
    };

    const saveLabel = editing ? t('fuel.form.saveChanges') : t('fuel.form.save');
    const offLabel = missing === 'vehicle' ? t('fuel.form.needVehicle') : missing === 'volume' ? t('fuel.form.needVolume', { unit: unitWord(volumeUnit, t, true) }) : missing === 'odometer' ? t('fuel.form.needOdometer') : null;

    return (
        <YStack flex={1} backgroundColor="$background" testID="fuel-create">
            {/* Header: back (to the camera, when it opened this), the title, the vehicle. */}
            <XStack alignItems="center" gap={12} paddingHorizontal={16} paddingTop={topInset + 8} paddingBottom={12}>
                <RoundBack label={fromScan ? t('fuel.form.backToCamera') : t('common.back')} onPress={onBack} testID="fuel-form-back" />
                <YStack flex={1} minWidth={0} gap={1}>
                    <Body fontSize={20} lineHeight={25} fontWeight="800" accessibilityRole="header" numberOfLines={1}>
                        {editing ? t('fuel.form.editTitle') : t('fuel.form.title')}
                    </Body>
                    {vehicleLine ? (
                        <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1} onPress={editing ? undefined : () => setChoosingVehicle(true)} testID="fuel-form-vehicle">
                            {vehicleLine.name ?? ''}
                            {vehicleLine.plate ? (
                                <Body fontFamily="$mono" fontSize={13} fontWeight="500" tone="secondary">
                                    {`${vehicleLine.name ? ' · ' : ''}${vehicleLine.plate}`}
                                </Body>
                            ) : null}
                        </Body>
                    ) : (
                        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="warning" onPress={() => setChoosingVehicle(true)} accessibilityRole="button" testID="fuel-form-choose-vehicle">
                            {t('fuel.form.chooseVehicleLine')}
                        </Body>
                    )}
                </YStack>
            </XStack>

            <KeyboardFrame>
                <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 14 }} {...keyboardScrollProps}>
                    {/* The receipt: tap to see it, or take it again. */}
                    <XStack alignItems="center" gap={12} padding={10} borderRadius={18} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fuel-form-receipt">
                        {scan?.photo || editing?.files?.[0]?.url || editing?.local?.photos?.[0] ? (
                            <ReceiptThumb photo={scan?.photo ?? editing?.local?.photos?.[0]} url={editing?.files?.[0]?.url} label={t('fuel.form.receiptPhoto')} onPress={scan?.photo ? () => setViewing(true) : undefined} />
                        ) : (
                            <YStack width={44} height={54} borderRadius={9} flexShrink={0} alignItems="center" justifyContent="center" borderWidth={1.5} borderStyle="dashed" borderColor="$textMuted">
                                <FuelIcon name="camera" size={20} color={ink('textSecondary')} />
                            </YStack>
                        )}
                        <YStack flex={1} minWidth={0} gap={2}>
                            <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                                {partial ? t('fuel.form.filledIn') : scan?.photo || editing?.files?.length || editing?.local?.photos?.length ? t('fuel.form.receiptAdded') : t('fuel.form.addReceipt')}
                            </Body>
                            <Body fontSize={13} lineHeight={17} tone="secondary" numberOfLines={1}>
                                {partial ? t('fuel.form.checkGreen') : scan?.photo || editing?.files?.length || editing?.local?.photos?.length ? t('fuel.form.tapToSee') : t('fuel.form.optional')}
                            </Body>
                        </YStack>
                        <CardButton label={scan?.photo || editing?.files?.length || editing?.local?.photos?.length ? t('fuel.form.retake') : t('fuel.form.add')} onPress={retake} testID="fuel-form-retake" />
                    </XStack>

                    {/* Typed or read: the total and the litres. */}
                    <XStack gap={8}>
                        <BigBox
                            label={t('fuel.form.total')}
                            labelAction={
                                <XStack
                                    height={24}
                                    paddingHorizontal={8}
                                    gap={4}
                                    borderRadius={12}
                                    alignItems="center"
                                    flexShrink={0}
                                    backgroundColor="$surfaceRaised"
                                    borderWidth={1}
                                    borderColor="$border"
                                    onPress={() => setChoosingCurrency(true)}
                                    pressStyle={{ opacity: 0.6 }}
                                    hitSlop={10}
                                    accessibilityRole="button"
                                    accessibilityLabel={t('fuel.currency.change', { code: currency })}
                                    testID="fuel-currency"
                                >
                                    <Body fontFamily="$mono" fontSize={12} lineHeight={16} fontWeight="700">
                                        {currency}
                                    </Body>
                                    <FuelIcon name="chevronDown" size={12} color={ink('textSecondary')} strokeWidth={3} />
                                </XStack>
                            }
                            prefix={mark}
                            value={shown('total')}
                            auto={derived === 'total'}
                            warn={partial && !raw.total && focused !== 'total'}
                            focused={focused === 'total'}
                            onFocus={() => setFocused('total')}
                            onBlur={() => setFocused(null)}
                            onChangeText={(text) => give('total', text)}
                            below={under('total')}
                            testID="input-amount"
                        />
                        <BigBox
                            label={volumeUnit === 'gal' ? t('fuel.form.gallons') : t('fuel.form.litres')}
                            suffix={volumeUnit}
                            value={shown('volume')}
                            auto={derived === 'volume'}
                            warn={(partial && !raw.volume && focused !== 'volume') || overTank}
                            focused={focused === 'volume'}
                            onFocus={() => setFocused('volume')}
                            onBlur={() => setFocused(null)}
                            onChangeText={(text) => give('volume', text)}
                            below={overTank && capacity != null ? <Flag text={t('fuel.checks.tankLine', { capacity: formatCapacity(capacity), unit: volumeUnit })} /> : under('volume')}
                            testID="input-volume"
                        />
                    </XStack>

                    {/* Worked out, not typed: the price, and the odometer from the last reading. */}
                    <XStack gap={8}>
                        <BigBox
                            label={volumeUnit === 'gal' ? t('fuel.form.pricePerGallon') : t('fuel.form.pricePerLitre')}
                            prefix={mark}
                            value={shown('price')}
                            auto={derived === 'price' || !raw.price}
                            focused={focused === 'price'}
                            onFocus={() => setFocused('price')}
                            onBlur={() => setFocused(null)}
                            onChangeText={(text) => give('price', text)}
                            below={under('price')}
                            testID="input-price"
                        />
                        <BigBox
                            label={t('fuel.form.odometer')}
                            suffix={units.distance}
                            mono
                            numeric
                            value={odoAuto ? odometerText(prefill) : odometer}
                            auto={odoAuto}
                            warn={odoBehind}
                            focused={focused === 'odometer'}
                            onFocus={() => setFocused('odometer')}
                            onBlur={() => setFocused(null)}
                            onChangeText={(text) => {
                                setOdoTyped(cleanReading(text));
                                setError(null);
                            }}
                            below={
                                odoBehind ? (
                                    <Flag text={t('fuel.checks.odometerLine', { last: odometerText(reference), unit: units.distance })} mono={odometerText(reference)} />
                                ) : odoAuto ? (
                                    <Sub icon="calc" lead={t('fuel.form.fromLastReading')} bold={sinceLast != null ? t('fuel.form.plusDistance', { distance: odometerText(sinceLast), unit: units.distance }) : undefined} tail={sinceLast != null && lastFillDay ? t('fuel.form.sinceDay', { day: lastFillDay }) : undefined} />
                                ) : sinceLast != null && lastFillDay ? (
                                    <Sub icon="calc" lead={t('fuel.form.sinceLastFill')} bold={t('fuel.form.plusDistance', { distance: odometerText(sinceLast), unit: units.distance })} tail={t('fuel.form.sinceDay', { day: lastFillDay })} />
                                ) : lastFillOdo != null && lastFillDay ? (
                                    <Sub icon="calc" lead={t('fuel.form.lastFill', { odometer: odometerText(lastFillOdo), unit: units.distance, day: lastFillDay })} />
                                ) : null
                            }
                            testID="input-odometer"
                        />
                    </XStack>

                    {/* Fuel type: four chips. */}
                    <YStack gap={6}>
                        <XStack alignItems="center" justifyContent="space-between">
                            <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                                {t('fuel.form.fuelType')}
                            </Body>
                            {fromReceipt.has('fuelType') ? <FromReceipt t={t} /> : null}
                        </XStack>
                        <XStack gap={8} flexWrap="wrap" accessibilityRole="radiogroup" accessibilityLabel={t('fuel.form.fuelType')}>
                            {FUEL_TYPES.map((key) => {
                                const on = fuelTypeKey(fuelType) === key;
                                return (
                                    <XStack
                                        key={key}
                                        height={40}
                                        paddingHorizontal={14}
                                        alignItems="center"
                                        borderRadius={20}
                                        borderWidth={1}
                                        borderColor={on ? '$textPrimary' : '$border'}
                                        backgroundColor={on ? '$textPrimary' : 'transparent'}
                                        onPress={() => {
                                            setFuelType(on ? undefined : key);
                                            unmark('fuelType');
                                        }}
                                        pressStyle={{ opacity: 0.7 }}
                                        accessibilityRole="radio"
                                        accessibilityState={{ checked: on }}
                                        testID={`fuel-type-${key}`}
                                    >
                                        <Body fontSize={14} lineHeight={18} fontWeight="700" color={on ? '$background' : '$textSecondary'}>
                                            {key === 'other' && on && fuelType && fuelType !== 'other' ? fuelType : t(`fuel.types.${key}`)}
                                        </Body>
                                    </XStack>
                                );
                            })}
                        </XStack>
                    </YStack>

                    {/* Where and when: from the receipt, or typed. */}
                    <XStack alignItems="center" gap={12} paddingVertical={12} paddingHorizontal={14} borderRadius={16} backgroundColor="$surface" borderWidth={1} borderColor="$border" testID="fuel-form-station">
                        <FuelIcon name="pin" size={20} strokeWidth={2.2} color={ink(station ? 'successText' : 'textSecondary')} />
                        <YStack flex={1} minWidth={0} gap={1}>
                            <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1} tone={station ? 'primary' : 'secondary'}>
                                {station || t('fuel.form.stationEmpty')}
                            </Body>
                            {fromReceipt.has('station') || fromReceipt.has('at') ? (
                                <Body fontSize={13} lineHeight={17} fontWeight="700" tone="success" numberOfLines={1}>
                                    {`${t('fuel.form.fromReceipt')} · ${whenText(at, t, true)}`}
                                </Body>
                            ) : (
                                <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary" numberOfLines={1}>
                                    {whenText(at, t, true)}
                                </Body>
                            )}
                        </YStack>
                        <CardButton label={t('fuel.form.change')} onPress={() => setStationSheet(true)} testID="fuel-form-station-change" />
                    </XStack>

                    {noteOpen ? (
                        <YStack gap={6}>
                            <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                                {t('fuel.form.note')}
                            </Body>
                            <TextInput
                                value={note}
                                onChangeText={setNote}
                                multiline
                                autoFocus={!editing?.note}
                                placeholder={t('fuel.form.notePlaceholder')}
                                placeholderTextColor={ink('textMuted')}
                                style={{ minHeight: 92, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: ink('border'), backgroundColor: ink('surface'), color: ink('textPrimary'), fontFamily: fontFaces.ui[500], fontSize: 16, lineHeight: 23, textAlignVertical: 'top' }}
                                testID="input-note"
                            />
                        </YStack>
                    ) : null}

                    {error ? <ErrorState title={t('fuel.form.saveFailed')} body={error} testID="create-error" /> : null}
                </ScrollView>

                <FootBar>
                    <FootButton label={offLabel ?? saveLabel} kind={offLabel ? 'off' : 'primary'} loading={busy} onPress={onSave} testID="create-save" />
                    {!noteOpen ? (
                        <XStack height={40} alignItems="center" justifyContent="center" marginTop={-4} onPress={() => setNoteOpen(true)} pressStyle={{ opacity: 0.6 }} accessibilityRole="button" testID="fuel-add-note">
                            <Body fontSize={15} lineHeight={20} fontWeight="700" tone="brand">
                                {t('fuel.form.addNote')}
                            </Body>
                        </XStack>
                    ) : null}
                </FootBar>
            </KeyboardFrame>

            {/* E: a value looks wrong. Asked once; saved anyway, marked for dispatch. */}
            <CurrencySheet
                visible={choosingCurrency}
                value={currency}
                defaultCurrency={driverCurrency}
                organizationCurrency={organizationCurrency}
                recent={recentCurrencies}
                onChoose={setChosenCurrency}
                onClose={() => setChoosingCurrency(false)}
                t={t}
            />
            <FuelSheet visible={!!check} onClose={() => setCheck(null)} t={t} testID="fuel-check">
                {check ? (
                    <>
                        <FuelMessage tone="warning" icon="warn" title={check[0].title} body={check.map((c) => c.body).join(' ')} testID={`fuel-check-${check[0].flag}`} />
                        <XStack gap={8}>
                            <StateButton kind="secondary" label={t('fuel.checks.fixIt')} onPress={() => setCheck(null)} testID="fuel-check-fix" />
                            <StateButton label={t('fuel.checks.saveAnyway')} onPress={() => void commit(check.map((c) => c.flag))} loading={busy} testID="fuel-check-save" />
                        </XStack>
                    </>
                ) : null}
            </FuelSheet>

            <StationSheet visible={stationSheet} station={station} at={at} t={t} onClose={() => setStationSheet(false)} onDone={(name, when) => {
                if (name !== station) {
                    setStation(name);
                    unmark('station');
                }
                if (when !== at) {
                    setAt(when);
                    unmark('at');
                }
                setStationSheet(false);
            }} />

            <VehicleSheet
                visible={choosingVehicle}
                selectedId={vehicle?.id}
                onClose={() => setChoosingVehicle(false)}
                onChoose={(picked) => {
                    setVehicle(picked);
                    setChoosingVehicle(false);
                }}
            />

            {viewing && scan?.photo ? (
                <Modal visible transparent animationType="fade" onRequestClose={() => setViewing(false)} statusBarTranslucent>
                    <View style={{ flex: 1 }}>
                        <PhotoReview photo={scan.photo} index={0} total={1} backLabel={t('photoCamera.review.back')} onBack={() => setViewing(false)} onRetake={() => {
                            setViewing(false);
                            retake();
                        }} />
                    </View>
                </Modal>
            ) : null}
        </YStack>
    );
}

/** "75", "13.5": a tank's size as the vehicle record has it. */
const formatCapacity = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** "litre" / "gallon", for "per litre" and "Type the litres". */
function unitWord(unit: string, t: T, plural = false): string {
    return unit === 'gal' ? t(plural ? 'fuel.units.gallons' : 'fuel.units.gallon') : t(plural ? 'fuel.units.litres' : 'fuel.units.litre');
}

/** Idea D's input: the label inside the box, one big number. Dashed when it is worked out, not typed. */
function BigBox({
    label,
    labelAction,
    prefix,
    suffix,
    value,
    auto,
    warn,
    focused,
    mono,
    numeric,
    below,
    onChangeText,
    onFocus,
    onBlur,
    testID,
}: {
    label: string;
    /** Beside the label: the Total's currency, which can be changed. */
    labelAction?: React.ReactNode;
    prefix?: string;
    suffix?: string;
    value: string;
    auto?: boolean;
    warn?: boolean;
    focused?: boolean;
    mono?: boolean;
    numeric?: boolean;
    below?: React.ReactNode;
    onChangeText: (text: string) => void;
    onFocus: () => void;
    onBlur: () => void;
    testID?: string;
}) {
    const ink = useInk();
    const input = useRef<TextInput>(null);
    const border = warn ? ink('warningText') : focused ? ink('primary') : auto ? ink('textMuted') : ink('border');
    return (
        <YStack flex={1} flexBasis={0} minWidth={0} gap={6}>
            <YStack
                gap={4}
                paddingVertical={12}
                paddingHorizontal={14}
                borderRadius={16}
                backgroundColor={auto && !focused ? '$background' : '$surface'}
                borderWidth={warn || focused ? 1.5 : 1}
                borderStyle={auto && !focused && !warn ? 'dashed' : 'solid'}
                style={{ borderColor: border }}
                onPress={() => input.current?.focus()}
                testID={testID ? `${testID}-box` : undefined}
            >
                <XStack alignItems="center" gap={6}>
                    <Body flexShrink={1} fontSize={13} lineHeight={17} fontWeight="700" tone="secondary" numberOfLines={1}>
                        {label}
                    </Body>
                    {labelAction}
                </XStack>
                <XStack alignItems="baseline" gap={4}>
                    {prefix ? (
                        <Body fontSize={16} lineHeight={20} fontWeight="700" tone="secondary">
                            {prefix}
                        </Body>
                    ) : null}
                    <TextInput
                        ref={input}
                        value={value}
                        onChangeText={onChangeText}
                        onFocus={onFocus}
                        onBlur={onBlur}
                        keyboardType={numeric ? 'number-pad' : 'decimal-pad'}
                        placeholder={numeric ? '0' : '0.00'}
                        placeholderTextColor={ink('textMuted')}
                        selectTextOnFocus={auto}
                        accessibilityLabel={label}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            padding: 0,
                            color: ink('textPrimary'),
                            fontFamily: mono ? fontFaces.mono[600] : fontFaces.ui[800],
                            fontSize: mono ? 24 : 26,
                            lineHeight: 30,
                            height: 32,
                            fontVariant: ['tabular-nums'],
                        }}
                        testID={testID}
                    />
                    {suffix ? (
                        <Body fontSize={16} lineHeight={20} fontWeight="700" tone="secondary">
                            {suffix}
                        </Body>
                    ) : null}
                </XStack>
            </YStack>
            {below}
        </YStack>
    );
}

/** The quiet line under a worked-out box: "Worked out · £78.40 ÷ 52.30 L". */
function Sub({ icon, lead, bold, tail }: { icon: 'calc'; lead: string; bold?: string; tail?: string }) {
    const ink = useInk();
    return (
        <XStack alignItems="flex-start" gap={6}>
            <View style={{ marginTop: 2 }}>
                <FuelIcon name={icon} size={13} color={ink('textSecondary')} />
            </View>
            <Body flex={1} fontSize={13} lineHeight={17} tone="secondary">
                {bold ? `${lead} · ` : lead}
                {bold ? (
                    <Body fontSize={13} lineHeight={17} fontWeight="700">
                        {bold}
                    </Body>
                ) : null}
                {tail ? ` ${tail}` : null}
            </Body>
        </XStack>
    );
}

/** Amber, with a mark: "Not read · type it", "Less than the last reading (84 212 km). Check the dash." */
function Flag({ text, mono }: { text: string; mono?: string }) {
    const ink = useInk();
    const [before, after] = mono && text.includes(mono) ? text.split(mono) : [text, undefined];
    return (
        <XStack alignItems="flex-start" gap={5}>
            <View style={{ marginTop: 2 }}>
                <FuelIcon name="warn" size={12} strokeWidth={2.6} color={ink('warningText')} />
            </View>
            <Body flex={1} fontSize={12} lineHeight={17} fontWeight="800" tone="warning">
                {before}
                {after !== undefined ? (
                    <Body fontFamily="$mono" fontSize={12} fontWeight="600" tone="warning">
                        {mono}
                    </Body>
                ) : null}
                {after}
            </Body>
        </XStack>
    );
}

/** Where and when, typed: the station's name and the time of the fill-up. */
function StationSheet({ visible, station, at, t, onClose, onDone }: { visible: boolean; station: string; at: string; t: T; onClose: () => void; onDone: (station: string, at: string) => void }) {
    const ink = useInk();
    const [name, setName] = useState(station);
    const [when, setWhen] = useState(at);
    const [wasVisible, setWasVisible] = useState(visible);
    if (visible !== wasVisible) {
        setWasVisible(visible);
        if (visible) {
            setName(station);
            setWhen(at);
        }
    }
    const picked = new Date(when);
    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('fuel.form.stationTitle')} t={t} testID="fuel-station-sheet">
            <YStack gap={6}>
                <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                    {t('fuel.form.stationName')}
                </Body>
                <TextInput
                    value={name}
                    onChangeText={setName}
                    placeholder={t('fuel.form.stationPlaceholder')}
                    placeholderTextColor={ink('textMuted')}
                    autoCapitalize="words"
                    style={{ height: 56, paddingHorizontal: 16, borderRadius: 16, borderWidth: 1, borderColor: ink('border'), backgroundColor: ink('background'), color: ink('textPrimary'), fontFamily: fontFaces.ui[500], fontSize: 16 }}
                    testID="input-station"
                />
            </YStack>
            <YStack gap={6}>
                <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
                    {t('fuel.form.when')}
                </Body>
                <DateInput
                    value={Number.isNaN(picked.getTime()) ? '' : formatPicked(picked, true)}
                    withTime
                    label={t('fuel.form.when')}
                    t={t}
                    onCommit={(value) => {
                        const d = parsePicked(value);
                        if (d) setWhen(d.toISOString());
                    }}
                    testID="input-when"
                />
            </YStack>
            <XStack gap={8}>
                <StateButton kind="secondary" label={t('common.cancel')} onPress={onClose} testID="fuel-station-cancel" />
                <StateButton label={t('common.done')} onPress={() => onDone(name.trim(), when)} testID="fuel-station-done" />
            </XStack>
        </FuelSheet>
    );
}

export default FuelReportCreateScreen;
