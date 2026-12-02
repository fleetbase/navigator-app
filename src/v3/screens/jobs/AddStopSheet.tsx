/**
 * "Add a stop" on Jobs → Route (route optimisation phase 3).
 *
 * There is no mockup for this sheet. It is built from the app's existing sheet parts so it
 * reads as one of them:
 *
 *   - the frame is the fuel flow's sheet (FuelSheet: handle, 20/800 title, 14 secondary body);
 *   - what kind of stop is the Report an issue screen's row of four 72-high tiles;
 *   - where it is: the search field, then one bordered list in the vehicle sheet's rows
 *     (56 high, a ring that fills when chosen), "Here" (the phone's position) first;
 *   - how long, for a break or a fill-up: the issue screen's 36-high choice chips;
 *   - one primary button that says where it goes: "Add — fits best after {waypoint}".
 *
 * Where it goes is the server's answer (a dry run) with signal; without, the phone's own
 * straight-line estimate, and the stop is saved on the phone and sent with signal.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Field } from '../../ui/Field';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Banner';
import { useTranslation } from '../../i18n/useTranslation';
import { formatLatLng, type ManifestRecord, type ManifestStopRecord } from '../../data';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { fitOnPhone, STOP_KINDS, useAddStop, usePlaceSearch, useStopFit, type AddStopInput, type StopFit, type StopKind, type StopPlace } from '../../data/useRouteStops';
import { useDeviceLocation } from '../../shell';
import { formatMeters } from '../../format';
import { FuelSheet } from '../fuel/parts';
import { KindIcon, breakMinutesFor, type KindIconName } from './StopKinds';

type T = (key: string, options?: Record<string, unknown>) => string;

/** Minutes offered for each kind; the first chosen is the default. */
const DURATIONS: Record<StopKind, number[]> = {
    fuel: [5, 10, 15],
    break: [15, 30, 45, 60],
    depot: [10, 15, 30],
    custom: [5, 10, 15, 30],
};

function defaultMinutes(kind: StopKind, hoursRules?: string | null): number | null {
    if (kind === 'break') return breakMinutesFor(hoursRules);
    if (kind === 'fuel') return 10;
    return null;
}

/** What the sheet hands back: a line for the route's toast. */
export type AddStopResult = { message: string };

export function AddStopSheet({
    visible,
    onClose,
    manifest,
    stops,
    isOnline,
    onDone,
    units,
}: {
    visible: boolean;
    onClose: () => void;
    manifest: ManifestRecord;
    stops: ManifestStopRecord[];
    isOnline: boolean;
    onDone: (result: AddStopResult) => void;
    units: 'metric' | 'imperial';
}) {
    const { t } = useTranslation();
    const settings = useNavigatorSettings();
    const position = useDeviceLocation();
    const [kind, setKind] = useState<StopKind>('fuel');
    const [place, setPlace] = useState<StopPlace | null>(null);
    const [label, setLabel] = useState('');
    const [minutes, setMinutes] = useState<number | null>(defaultMinutes('fuel', settings.hoursRules));
    const [error, setError] = useState<string | null>(null);

    // A fresh sheet each time it opens.
    useEffect(() => {
        if (!visible) return;
        setKind('fuel');
        setPlace(null);
        setLabel('');
        setMinutes(defaultMinutes('fuel', settings.hoursRules));
        setError(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    const pickKind = (next: StopKind) => {
        setKind(next);
        setMinutes(defaultMinutes(next, settings.hoursRules));
    };

    const near = position ? { latitude: position.latitude, longitude: position.longitude } : null;
    const input: AddStopInput | null = useMemo(
        () => (place ? { kind, place, label, plannedDurationS: minutes != null ? minutes * 60 : null, from: near } : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [kind, place, label, minutes, near?.latitude, near?.longitude]
    );
    const serverFit = useStopFit(manifest.id, input, isOnline && visible);
    const phoneFit = useMemo<StopFit | null>(() => (place ? fitOnPhone(stops, { latitude: place.latitude, longitude: place.longitude }, near) : null), [near, place, stops]);
    const fit = isOnline ? serverFit.fit : phoneFit;

    const { add, isSaving } = useAddStop(manifest.id);

    const fitsLabel = !place
        ? t('routeStops.add.choosePlace')
        : fit?.afterName
          ? t('routeStops.add.fitsAfter', { name: fit.afterName })
          : fit && fit.position === 0
            ? t('routeStops.add.fitsFirst')
            : t('routeStops.add.add');

    const submitting = useRef(false);
    const submit = async () => {
        if (!input || submitting.current) return;
        submitting.current = true;
        setError(null);
        const outcome = await add(input, fit).finally(() => {
            submitting.current = false;
        });
        if (outcome.kind === 'added') {
            const after = outcome.afterStopId ? stops.find((s) => s.id === outcome.afterStopId) : undefined;
            const afterName = (after?.place?.name as string | undefined) ?? after?.label ?? fit?.afterName ?? undefined;
            onDone({ message: afterName ? t('routeStops.add.addedAfter', { name: afterName }) : t('routeStops.add.added') });
        } else if (outcome.kind === 'queued') onDone({ message: t('routeStops.savedOnPhone') });
        else if (outcome.kind === 'pending') onDone({ message: t('routeStops.sentForApproval') });
        else if (outcome.kind === 'refused')
            setError(
                outcome.code === 'add_stops_not_allowed'
                    ? t('routeStops.add.notAllowed')
                    : outcome.code === 'place_has_no_location'
                      ? t('routeStops.add.noLocation')
                      : outcome.code === 'manifest_not_today'
                        ? t('routeStops.add.notToday')
                        : (outcome.message ?? t('routeStops.add.failed'))
            );
        else setError(t('routeStops.add.failed'));
    };

    const durations = DURATIONS[kind];

    return (
        <FuelSheet visible={visible} onClose={onClose} title={t('routeStops.add.title')} body={t('routeStops.add.body')} t={t} testID="add-stop-sheet">
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <YStack gap={14}>
                    <XStack gap={8} accessibilityRole="radiogroup" accessibilityLabel={t('routeStops.add.kindLabel')} testID="add-stop-kinds">
                        {STOP_KINDS.map((key) => (
                            <KindTile key={key} kind={key} on={key === kind} onPress={() => pickKind(key)} t={t} />
                        ))}
                    </XStack>

                    <PlacePicker question={t('routeStops.add.where')} icon={kind} place={place} onPlace={setPlace} isOnline={isOnline} visible={visible} units={units} t={t} />

                    <Field value={label} onChangeText={setLabel} placeholder={t('routeStops.add.labelPlaceholder')} autoCapitalize="sentences" testID="add-stop-label" />

                    <YStack gap={8}>
                        <Question>{t('routeStops.add.howLong')}</Question>
                        <XStack gap={6} flexWrap="wrap" accessibilityRole="radiogroup" testID="add-stop-durations">
                            {durations.map((m) => (
                                <ChoiceChip key={m} label={t('routeStops.add.minutes', { count: m })} on={minutes === m} onPress={() => setMinutes(minutes === m ? null : m)} testID={`add-stop-duration-${m}`} />
                            ))}
                        </XStack>
                    </YStack>

                    {error ? (
                        <Body fontSize={14} lineHeight={18} fontWeight="700" tone="danger" testID="add-stop-error">
                            {error}
                        </Body>
                    ) : !isOnline && place ? (
                        <Body fontSize={14} lineHeight={18} tone="secondary" testID="add-stop-offline-note">
                            {t('routeStops.add.offlineNote')}
                        </Body>
                    ) : null}

                    <Button onPress={() => void submit()} disabled={!place} loading={isSaving} testID="add-stop-submit">
                        {fitsLabel}
                    </Button>
                </YStack>
            </KeyboardAvoidingView>
        </FuelSheet>
    );
}

/**
 * Where: the search field, then one bordered list in the vehicle sheet's rows, "Here" (the
 * phone's position) first. Search needs signal; "Here" does not. Also used by "Ask to add a
 * waypoint" on an order.
 */
export function PlacePicker({ question, icon, place, onPlace, isOnline, visible, units, t }: { question: string; icon: KindIconName; place: StopPlace | null; onPlace: (place: StopPlace) => void; isOnline: boolean; visible: boolean; units: 'metric' | 'imperial'; t: T }) {
    const position = useDeviceLocation();
    const [query, setQuery] = useState('');
    useEffect(() => {
        if (visible) setQuery('');
    }, [visible]);
    const near = position ? { latitude: position.latitude, longitude: position.longitude } : null;
    const search = usePlaceSearch(query, near, visible && isOnline);
    const here: StopPlace | null = near ? { ...near, source: 'here' } : null;
    return (
        <YStack gap={8}>
            <Question>{question}</Question>
            <Field value={query} onChangeText={setQuery} placeholder={t('routeStops.add.searchPlaceholder')} autoCapitalize="words" testID="place-picker-search" />
            <ScrollView style={{ maxHeight: 232 }} keyboardShouldPersistTaps="handled">
                <YStack borderRadius={16} borderWidth={1} borderColor="$border" overflow="hidden">
                    <PlaceRow
                        first
                        icon="here"
                        title={t('routeStops.add.here')}
                        line={here ? formatLatLng(here) ?? '' : t('routeStops.add.noPosition')}
                        selected={place?.source === 'here'}
                        disabled={!here}
                        onPress={() => here && onPlace(here)}
                        testID="place-picker-here"
                    />
                    {!isOnline ? (
                        <Note text={t('routeStops.add.searchNeedsSignal')} testID="place-picker-offline" />
                    ) : search.isSearching && !search.places.length ? (
                        <YStack padding={12} borderTopWidth={1} borderColor="$border">
                            <Skeleton height={32} borderRadius={10} />
                        </YStack>
                    ) : search.failed ? (
                        <Note text={t('routeStops.add.searchFailed')} testID="place-picker-failed" />
                    ) : query.trim() && !search.places.length ? (
                        <Note text={t('routeStops.add.noResults')} testID="place-picker-no-results" />
                    ) : (
                        search.places.map((p, index) => {
                            const title = p.name ?? p.address ?? formatLatLng(p) ?? '';
                            const line = [p.name ? p.address : null, p.distanceM != null ? formatMeters(p.distanceM, units) : null].filter(Boolean).join(' · ');
                            const selected = Boolean(place && place.source !== 'here' && place.latitude === p.latitude && place.longitude === p.longitude);
                            return <PlaceRow key={`${p.id ?? 'g'}:${p.latitude},${p.longitude}`} icon={icon} title={title} line={line} selected={selected} onPress={() => onPlace(p)} testID={`place-picker-place-${index}`} />;
                        })
                    )}
                </YStack>
            </ScrollView>
        </YStack>
    );
}

/** 13/700 secondary: the question over a group (the issue screen's). */
function Question({ children }: { children: string }) {
    return (
        <Body fontSize={13} lineHeight={17} fontWeight="700" tone="secondary">
            {children}
        </Body>
    );
}

/** One of four, 72 high: the Report an issue screen's tiles. */
function KindTile({ kind, on, onPress, t }: { kind: StopKind; on: boolean; onPress: () => void; t: T }) {
    const theme = useTheme();
    return (
        <YStack
            flex={1}
            flexBasis={0}
            height={72}
            alignItems="center"
            justifyContent="center"
            gap={6}
            borderRadius={16}
            borderWidth={on ? 2 : 1}
            borderColor={on ? '$primary' : '$border'}
            backgroundColor={on ? '$primaryFill' : '$surface'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            testID={`add-stop-kind-${kind}`}
        >
            <KindIcon name={kind} size={22} strokeWidth={2.2} color={(on ? theme.textPrimary?.val : theme.textSecondary?.val) as string} />
            <Body fontSize={13} lineHeight={17} fontWeight="800" color={on ? '$textPrimary' : '$textSecondary'} numberOfLines={1}>
                {t(`routeStops.kind.${kind}`)}
            </Body>
        </YStack>
    );
}

/** A place to choose: the vehicle sheet's row, with the kind's icon and a second line. */
function PlaceRow({ icon, title, line, selected, first, disabled, onPress, testID }: { icon: KindIconName; title: string; line?: string; selected: boolean; first?: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
    const theme = useTheme();
    return (
        <XStack
            alignItems="center"
            gap={12}
            minHeight={56}
            paddingHorizontal={14}
            paddingVertical={8}
            borderTopWidth={first ? 0 : 1}
            borderColor="$border"
            opacity={disabled ? 0.5 : 1}
            onPress={disabled ? undefined : onPress}
            pressStyle={disabled ? undefined : { backgroundColor: '$surfaceRaised' }}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled }}
            accessibilityLabel={[title, line].filter(Boolean).join(', ')}
            testID={testID}
        >
            <KindIcon name={icon} size={20} color={theme.textSecondary?.val as string} />
            <YStack flex={1} minWidth={0}>
                <Body fontSize={16} lineHeight={21} fontWeight="800" numberOfLines={1}>
                    {title}
                </Body>
                {line ? (
                    <Body fontSize={13} lineHeight={17} tone="secondary" tabular numberOfLines={1}>
                        {line}
                    </Body>
                ) : null}
            </YStack>
            <YStack width={24} height={24} borderRadius={12} borderWidth={selected ? 7 : 1.5} borderColor={selected ? '$primary' : '$textMuted'} />
        </XStack>
    );
}

function Note({ text, testID }: { text: string; testID?: string }) {
    return (
        <YStack paddingHorizontal={14} paddingVertical={12} borderTopWidth={1} borderColor="$border" testID={testID}>
            <Body fontSize={14} lineHeight={20} tone="secondary">
                {text}
            </Body>
        </YStack>
    );
}

/** 36 high, filled when chosen: the issue screen's choice chip. */
function ChoiceChip({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
    return (
        <XStack
            height={36}
            paddingHorizontal={12}
            alignItems="center"
            borderRadius={18}
            borderWidth={1}
            borderColor={on ? '$textPrimary' : '$border'}
            backgroundColor={on ? '$textPrimary' : '$transparent'}
            onPress={onPress}
            pressStyle={{ opacity: 0.7 }}
            hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            testID={testID}
        >
            <Body fontSize={14} lineHeight={18} fontWeight="700" color={on ? '$background' : '$textSecondary'} numberOfLines={1}>
                {label}
            </Body>
        </XStack>
    );
}

export default AddStopSheet;
