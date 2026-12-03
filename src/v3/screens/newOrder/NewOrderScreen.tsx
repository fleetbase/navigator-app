/**
 * New order, idea B (s222): five short steps, one question each — Type, Waypoints, Items,
 * Customer, When — for a driver who runs their own work.
 *
 *   - The header: the way back (close on the first step), "New order" with the type and
 *     what it asks at the door under it, and Save draft (kept on the phone).
 *   - Skip to end jumps to When, where what is left to fill is named; Next moves on.
 *   - Without signal everything still works: the button reads "Save order" under "Saved on
 *     the phone until you have signal", and the create is queued (s226 E, s227 B).
 *   - Opened while the organisation has the option off (a deep link): "Your organisation
 *     creates orders for you" (s226 D).
 *
 * Opened from the + on Jobs, "A new order" in Route's add menu, and the Home tile; from
 * Route the form opens with "Now" and Best fit (s226 B), which are the defaults anyway.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { copyText } from '../../share/clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { YStack, XStack } from 'tamagui';
import { useTranslation } from '../../i18n/useTranslation';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { usePlaceSearch } from '../../data/useRouteStops';
import { useDeviceLocation, useSync } from '../../shell';
import { useSettings } from '../../settings';
import { formatMoney } from '../../format';
import { CustomerStep, dropoffsOf, ItemsStep, proofLine, TypeStep, WaypointsStep, WhenStep } from './Steps';
import { PlaceSheet } from './PlaceSheet';
import { MapPicker } from './MapPicker';
import { CustomerScreen, ItemDestinationSheet, customerLine, placeTitle } from './CustomerPicker';
import { ItemScan } from './ItemScan';
import { ResultView, type Result } from './ResultView';
import { FootButton, NewOrderHeader, Note, PillButton, RoundBack, StateCard, StepBars } from './parts';
import { draftStore, emptyDraft, hasContent, hasCustomer, minorOf, missingFieldsOf, newWaypointKey, proofsOf, STEPS, draftText, type DraftPlace, type NewOrderDraft, type WaypointRole } from './model';
import { hereOf, useBestOrder, useCreateOrder, useDrafts, useOrderTypes, useRoutePreview } from './useNewOrder';
import { useTopInset } from '../../navigation/useTopInset';

export interface NewOrderScreenProps {
    /** A saved draft to carry on with. */
    draftId?: string;
    /** Where it was opened from; from Route it opens with "Now" and Best fit. */
    from?: 'jobs' | 'route' | 'home';
    onClose: () => void;
    onOpenOrder: (orderId: string) => void;
    onOpenStop?: (manifestId: string, stopId: string) => void;
    /** "Send to dispatch" when drivers may no longer create orders: a new message, the draft copied to paste. */
    onMessageDispatch: () => void;
}

let itemCounter = 0;

export function NewOrderScreen({ draftId, from, onClose, onOpenOrder, onOpenStop, onMessageDispatch }: NewOrderScreenProps) {
    const topInset = useTopInset();
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { isOnline } = useSync();
    const { units } = useSettings();
    const settings = useNavigatorSettings();
    const options = settings.driverCreateOrders;
    const currency = options?.currency ?? 'USD';
    const position = useDeviceLocation();
    const near = position ? { latitude: position.latitude, longitude: position.longitude } : null;
    const { types, isLoading: typesLoading, failed: typesFailed, retry: retryTypes } = useOrderTypes(options);
    const drafts = useDrafts();

    // Where the driver is, named after the organisation's own place there when there is one.
    const nearby = usePlaceSearch('', near, isOnline);
    const here = useMemo(() => hereOf(near, nearby.places as DraftPlace[]), [near?.latitude, near?.longitude, nearby.places]); // eslint-disable-line react-hooks/exhaustive-deps

    const [draft, setDraft] = useState<NewOrderDraft>(() => draftStore.get(draftId) ?? emptyDraft({ textTracking: options?.sendTrackingLink !== false, when: 'now', join: 'best' }));
    const [step, setStep] = useState(0);
    const [showNeeded, setShowNeeded] = useState(false);
    const [result, setResult] = useState<Result | null>(null);
    const [serverCashLimit, setServerCashLimit] = useState<number | null>(null);
    const [placeSheet, setPlaceSheet] = useState<{ index: number | 'new' } | null>(null);
    // Pick on the map: the place sheet closes first, then the map opens (one modal at a time on iOS).
    const [mapStage, setMapStage] = useState<'off' | 'closing' | 'open'>('off');
    // A waypoint between the first and last collects or delivers; chosen in the place sheet.
    const [sheetRole, setSheetRole] = useState<WaypointRole>('dropoff');
    const [whereItem, setWhereItem] = useState<string | null>(null);
    const [customerFor, setCustomerFor] = useState<{ target: 'order' | number; typed?: string | null } | null>(null);
    const [scanning, setScanning] = useState(false);
    const [dragging, setDragging] = useState(false);

    const update = useCallback((patch: Partial<NewOrderDraft>) => setDraft((d) => ({ ...d, ...patch })), []);

    // The default type once the types are known, and the pickup where the driver is when the organisation starts it there.
    useEffect(() => {
        if (!draft.typeId && types[0]) update({ typeId: types[0].id });
    }, [types, draft.typeId, update]);
    const pickupSet = useRef(Boolean(draft.waypoints[0]));
    useEffect(() => {
        if (pickupSet.current || options?.pickupFrom === 'depot' || !here) return;
        pickupSet.current = true;
        setDraft((d) => (d.waypoints[0] ? d : { ...d, waypoints: [here, ...d.waypoints.slice(1)] }));
    }, [here, options?.pickupFrom]);
    // A better name for "here" may arrive after the point did.
    useEffect(() => {
        if (!here?.name) return;
        setDraft((d) => (d.waypoints[0]?.source === 'here' && !d.waypoints[0]?.name ? { ...d, waypoints: [here, ...d.waypoints.slice(1)] } : d));
    }, [here]);
    // Every placed waypoint has a key (items going to it name it); drafts from before keys get theirs.
    useEffect(() => {
        if (draft.waypoints.every((p) => !p || p.key)) return;
        setDraft((d) => ({ ...d, waypoints: d.waypoints.map((p) => (p && !p.key ? { ...p, key: newWaypointKey() } : p)) }));
    }, [draft.waypoints]);
    // A draft carried on with keeps its place in the drafts list as it changes.
    useEffect(() => {
        if (draftStore.get(draft.id)) draftStore.save(draft);
    }, [draft]);

    const type = types.find((x) => x.id === draft.typeId) ?? types[0];
    const proofs = proofsOf(type);
    const subtitle = type ? `${type.name ?? type.key ?? ''} · ${proofLine(proofs, t)}` : undefined;
    const points = draft.waypoints.filter((p): p is DraftPlace => Boolean(p));
    const preview = useRoutePreview(points, isOnline);
    const { solve, isSolving } = useBestOrder();
    const { create, isCreating } = useCreateOrder();

    const missingFields = missingFieldsOf(draft, type);
    const hasDropoff = draft.waypoints.slice(1).some(Boolean);
    const cash = draft.cod ? minorOf(draft.codAmount, currency) : null;
    const limit = serverCashLimit ?? options?.codLimit ?? null;
    const overLimit = cash != null && limit != null && cash > limit;
    const missing = [
        ...missingFields.map((f) => f.label || f.name),
        ...(hasDropoff ? [] : [t('newOrder.when.missingDropoff')]),
        ...(draft.cod && !cash ? [t('newOrder.when.missingCash')] : []),
    ];

    const stepNames = STEPS.map((key) => ({ key, label: t(`newOrder.steps.${key}`) }));
    const stepDone = (index: number): boolean => {
        switch (STEPS[index]) {
            case 'type':
                return Boolean(type) && !missingFields.length;
            case 'waypoints':
                return hasDropoff;
            case 'items':
                return draft.items.length > 0;
            case 'customer':
                return hasCustomer(draft.customer) && !overLimit;
            default:
                return false;
        }
    };

    /* -- Waypoints -- */
    const move = (fromIndex: number, to: number) =>
        setDraft((d) => {
            const list = [...d.waypoints];
            const [row] = list.splice(fromIndex, 1);
            list.splice(to, 0, row);
            return { ...d, waypoints: list };
        });
    const openPlace = (index: number | 'new') => {
        const at = index === 'new' ? null : draft.waypoints[index];
        setSheetRole(at?.role ?? 'dropoff');
        setPlaceSheet({ index });
    };
    // Whether the sheet asks pickup or drop-off: a waypoint between the first and last, or a new one that will be.
    const sheetAsksRole = placeSheet !== null && (placeSheet.index === 'new' ? Boolean(draft.waypoints[draft.waypoints.length - 1]) : placeSheet.index > 0 && placeSheet.index < draft.waypoints.length - 1);
    const pickPlace = (place: DraftPlace) => {
        if (!placeSheet) return;
        setDraft((d) => {
            const list = [...d.waypoints];
            if (placeSheet.index === 'new') {
                const added: DraftPlace = { ...place, key: newWaypointKey(), role: sheetAsksRole ? sheetRole : undefined };
                // A new waypoint fills an empty last row; else a drop-off becomes the last and a pickup goes before it.
                if (!list[list.length - 1]) list[list.length - 1] = { ...added, role: undefined };
                else if (sheetRole === 'pickup') list.splice(list.length - 1, 0, added);
                else list.push(added);
            } else {
                // A new place for a waypoint keeps what it is: its key (items name it), its role and its customer.
                const was = list[placeSheet.index];
                list[placeSheet.index] = { ...place, key: was?.key ?? newWaypointKey(), role: sheetAsksRole ? sheetRole : was?.role, customer: was?.customer ?? null };
            }
            return { ...d, waypoints: list };
        });
        setPlaceSheet(null);
        setMapStage('off');
    };
    const removePlace = (index: number) => {
        setDraft((d) => {
            if (d.waypoints.length <= 2) {
                const list = [...d.waypoints];
                list[index] = null;
                return { ...d, waypoints: list };
            }
            const gone = d.waypoints[index]?.key;
            return { ...d, waypoints: d.waypoints.filter((_, i) => i !== index), items: gone ? d.items.map((i) => (i.to === gone ? { ...i, to: null } : i)) : d.items };
        });
        setPlaceSheet(null);
    };
    const bestOrder = async () => {
        const indexed = draft.waypoints.map((p, i) => ({ p, i })).filter((x): x is { p: DraftPlace; i: number } => Boolean(x.p));
        const order = await solve(indexed.map((x) => x.p));
        if (!order) return;
        setDraft((d) => ({ ...d, waypoints: [...order.map((k) => indexed[k].p), ...d.waypoints.filter((p) => !p)] }));
    };

    /* -- Items -- */
    const addItem = (name: string, code?: string) =>
        setDraft((d) => {
            if (code) {
                const same = d.items.find((i) => i.code === code);
                if (same) return { ...d, items: d.items.map((i) => (i === same ? { ...i, quantity: i.quantity + 1 } : i)) };
            }
            itemCounter += 1;
            return { ...d, items: [...d.items, { key: `i${Date.now().toString(36)}${itemCounter}`, name, code, quantity: 1 }] };
        });
    const setQuantity = (key: string, quantity: number) => setDraft((d) => ({ ...d, items: quantity <= 0 ? d.items.filter((i) => i.key !== key) : d.items.map((i) => (i.key === key ? { ...i, quantity } : i)) }));

    /* -- Saving and sending -- */
    const saveDraft = () => {
        draftStore.save(draft);
        onClose();
    };

    const submit = async (confirmDuplicate = false) => {
        if (missing.length || overLimit) {
            setShowNeeded(true);
            if (missingFields.length) setStep(0);
            else if (!hasDropoff) setStep(1);
            else if (overLimit || (draft.cod && !cash)) setStep(3);
            return;
        }
        // Kept on the phone before it is sent: whatever the answer, nothing is lost.
        draftStore.save(draft);
        const outcome = await create(draft, { currency, confirmDuplicate, textTrackingAllowed: options?.sendTrackingLink !== false });
        switch (outcome.kind) {
            case 'created':
                setResult({
                    kind: 'created',
                    orderId: outcome.orderId,
                    trackingNumber: outcome.trackingNumber,
                    placed: outcome.placed,
                    customerTexted: outcome.placed.trackingTextSent,
                    anotherDay: draft.when === 'another' && draft.day ? { day: draft.day, window: draft.windowStart && draft.windowEnd ? `${draft.windowStart}–${draft.windowEnd}` : undefined } : null,
                });
                break;
            case 'queued':
                setResult({ kind: 'queued' });
                break;
            case 'duplicate':
                setResult({ kind: 'duplicate', duplicate: outcome.duplicate, customerName: draft.customer.name || undefined });
                break;
            case 'notAllowed':
                setResult({ kind: 'notAllowed' });
                break;
            case 'cashLimit':
                if (outcome.limit != null) setServerCashLimit(outcome.limit);
                setResult(null);
                setStep(3);
                break;
            case 'needsFields':
                setShowNeeded(true);
                setResult(null);
                setStep(0);
                break;
            case 'refused':
                setResult({ kind: 'failed', message: outcome.message });
                break;
            default:
                setResult({ kind: 'failed' });
        }
    };

    const close = () => {
        // A form left with nothing in it, or one never saved as a draft, is let go; a saved draft stays.
        if (!draftStore.get(draft.id) || !hasContent(draft)) draftStore.remove(draft.id);
        onClose();
    };

    const isLast = step === STEPS.length - 1;
    const bottom = Math.max(insets.bottom, 16);
    const allowed = settings.allowDriverCreateOrders === true;
    // Drafts to carry on with; one already queued is on its way and is not sent twice.
    const otherDrafts = drafts.filter((d) => d.id !== draft.id && !d.queueId);

    if (scanning) {
        return <ItemScan onCode={(code) => addItem(code, code)} onClose={() => setScanning(false)} count={draft.items.filter((i) => i.code).length} t={t} />;
    }

    const body = result ? (
        <ResultView
            result={result}
            busy={isCreating}
            onOpenOrder={onOpenOrder}
            onStart={result.kind === 'created' && result.placed.manifestId && result.placed.stopId && onOpenStop ? () => onOpenStop(result.placed.manifestId as string, result.placed.stopId as string) : undefined}
            onAddToThat={(orderId) => onOpenOrder(orderId)}
            onCreateAnyway={() => void submit(true)}
            onDeleteDraft={() => {
                draftStore.remove(draft.id);
                onClose();
            }}
            onSendToDispatch={() => {
                void copyText(draftText(draft, type?.name)).then(onMessageDispatch);
            }}
            onTryAgain={() => void submit(false)}
            t={t}
        />
    ) : !allowed ? (
        <YStack gap={10} testID="new-order-option-off">
            <StateCard tone="danger" icon="alert" title={t('newOrder.states.notAllowed.title')} body={hasContent(draft) ? t('newOrder.states.notAllowed.body') : t('newOrder.states.notAllowed.off')} />
        </YStack>
    ) : STEPS[step] === 'type' ? (
        <TypeStep
            draft={draft}
            types={types}
            isLoading={typesLoading}
            failed={typesFailed}
            onRetry={retryTypes}
            showNeeded={showNeeded}
            onPick={(x) => update({ typeId: x.id })}
            onField={(name, value) => setDraft((d) => ({ ...d, fields: { ...d.fields, [name]: value } }))}
            otherDrafts={otherDrafts}
            onOpenDraft={(d) => {
                setDraft(d);
                setStep(0);
            }}
            t={t}
        />
    ) : STEPS[step] === 'waypoints' ? (
        <WaypointsStep
            draft={draft}
            preview={preview}
            units={units}
            canBestOrder={isOnline && points.length >= 3}
            isSolving={isSolving}
            onMove={move}
            onOpen={openPlace}
            onAdd={() => openPlace('new')}
            onBestOrder={() => void bestOrder()}
            onDragging={setDragging}
            t={t}
        />
    ) : STEPS[step] === 'items' ? (
        <ItemsStep draft={draft} onScan={() => setScanning(true)} onAdd={(name) => addItem(name)} onQuantity={setQuantity} onWhere={setWhereItem} t={t} />
    ) : STEPS[step] === 'customer' ? (
        <CustomerStep draft={draft} onChange={update} isOnline={isOnline} onOpenCustomer={(target, typed) => setCustomerFor({ target, typed: target === 'order' ? (typed ?? '') : null })} trackingText={options?.sendTrackingLink !== false} allowCod={options?.allowCod === true} codLimit={options?.codLimit ?? null} currency={currency} serverCashLimit={serverCashLimit} t={t} />
    ) : (
        <WhenStep
            draft={draft}
            onChange={update}
            missing={missing}
            summary={[
                { key: 'type', label: t('newOrder.steps.type'), value: type?.name ?? '—' },
                { key: 'waypoints', label: t('newOrder.steps.waypoints'), value: hasDropoff ? t('newOrder.when.waypointCount', { count: points.length }) : t('newOrder.when.required'), tone: hasDropoff ? undefined : 'danger' },
                { key: 'items', label: t('newOrder.steps.items'), value: draft.items.length ? t('newOrder.when.itemCount', { count: draft.items.reduce((n, i) => n + i.quantity, 0) }) : t('newOrder.when.none'), muted: !draft.items.length },
                { key: 'customer', label: t('newOrder.steps.customer'), value: customerLine(draft.customer) || t('newOrder.when.none'), muted: !hasCustomer(draft.customer) },
                ...(draft.cod && cash ? [{ key: 'cash', label: t('newOrder.when.cash'), value: formatMoney(cash, currency), tone: overLimit ? ('danger' as const) : undefined }] : []),
            ]}
            t={t}
        />
    );

    const showForm = !result && allowed;
    return (
        <YStack flex={1} backgroundColor="$background" paddingTop={topInset + 8} testID="new-order-screen">
            <YStack paddingHorizontal={16} gap={14}>
                <NewOrderHeader
                    back={
                        showForm && step > 0 ? (
                            <RoundBack icon="back" label={t('newOrder.backTo', { step: stepNames[step - 1].label })} onPress={() => setStep(step - 1)} testID="new-order-back" />
                        ) : (
                            <RoundBack icon="close" label={t('common.close')} onPress={result?.kind === 'created' || result?.kind === 'queued' ? onClose : close} testID="new-order-close" />
                        )
                    }
                    title={t('newOrder.title')}
                    subtitle={subtitle}
                    action={showForm ? <PillButton label={t('newOrder.saveDraft')} onPress={saveDraft} testID="new-order-save-draft" /> : undefined}
                />
                {showForm ? <StepBars steps={stepNames} current={step} done={stepDone} onPick={setStep} label={t('newOrder.stepsLabel')} /> : null}
            </YStack>
            <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 24 }} keyboardShouldPersistTaps="handled" scrollEnabled={!dragging}>
                    {body}
                </ScrollView>
                {showForm ? (
                    <YStack paddingHorizontal={16} paddingTop={8} paddingBottom={bottom} gap={8}>
                        {isLast && !isOnline ? <Note testID="new-order-offline-note">{t('newOrder.offlineNote')}</Note> : null}
                        {isLast ? (
                            <XStack>
                                <FootButton label={isOnline ? t('newOrder.create') : t('newOrder.saveOrder')} onPress={() => void submit(false)} busy={isCreating} height={60} testID="new-order-create" />
                            </XStack>
                        ) : (
                            <XStack gap={8}>
                                <FootButton kind="secondary" label={t('newOrder.skipToEnd')} onPress={() => setStep(STEPS.length - 1)} width={120} testID="new-order-skip" />
                                <FootButton label={t('newOrder.next', { step: stepNames[step + 1].label.toLowerCase() })} onPress={() => setStep(step + 1)} testID="new-order-next" />
                            </XStack>
                        )}
                    </YStack>
                ) : null}
            </KeyboardAvoidingView>
            <PlaceSheet
                visible={placeSheet !== null && mapStage === 'off'}
                title={placeSheet?.index === 0 ? t('newOrder.place.pickupTitle') : t('newOrder.place.title')}
                here={here}
                near={near}
                isOnline={isOnline}
                units={units}
                onPick={pickPlace}
                onRemove={placeSheet && placeSheet.index !== 'new' && (draft.waypoints[placeSheet.index] || draft.waypoints.length > 2) ? () => removePlace(placeSheet.index as number) : undefined}
                onPickOnMap={() => setMapStage('closing')}
                role={sheetAsksRole ? sheetRole : undefined}
                onRole={(role) => {
                    setSheetRole(role);
                    // A waypoint already placed changes at once; a new one takes it when its place is picked.
                    const index = placeSheet?.index;
                    if (typeof index === 'number' && draft.waypoints[index]) setDraft((d) => ({ ...d, waypoints: d.waypoints.map((p, i) => (i === index && p ? { ...p, role } : p)) }));
                }}
                onClose={() => setPlaceSheet(null)}
                onClosed={() => setMapStage((m) => (m === 'closing' ? 'open' : m))}
                t={t}
            />
            <MapPicker
                visible={placeSheet !== null && mapStage === 'open'}
                title={placeSheet?.index === 0 ? t('newOrder.place.pickupTitle') : t('newOrder.place.title')}
                start={(placeSheet && placeSheet.index !== 'new' ? draft.waypoints[placeSheet.index] : null) ?? near}
                here={near}
                isOnline={isOnline}
                units={units}
                onPick={pickPlace}
                onBack={() => setMapStage('off')}
                t={t}
            />
            <ItemDestinationSheet
                visible={whereItem !== null}
                itemName={draft.items.find((i) => i.key === whereItem)?.name ?? ''}
                stops={dropoffsOf(draft)}
                value={draft.items.find((i) => i.key === whereItem)?.to}
                onPick={(to) => {
                    setDraft((d) => ({ ...d, items: d.items.map((i) => (i.key === whereItem ? { ...i, to } : i)) }));
                    setWhereItem(null);
                }}
                onClose={() => setWhereItem(null)}
                t={t}
            />
            <CustomerScreen
                visible={customerFor !== null}
                title={customerFor && customerFor.target !== 'order' ? t('newOrder.customer.atTitle', { place: placeTitle(draft.waypoints[customerFor.target]) }) : t('newOrder.customer.question')}
                sub={customerFor && customerFor.target !== 'order' ? t('newOrder.customer.atSub', { number: customerFor.target + 1 }) : t('newOrder.customer.forOrder')}
                startNew={customerFor?.typed ?? null}
                orderCustomer={customerFor && customerFor.target !== 'order' ? draft.customer : undefined}
                isOnline={isOnline}
                onPick={(customer) => {
                    const target = customerFor?.target;
                    if (target === 'order') update({ customer: customer ?? draft.customer });
                    else if (typeof target === 'number') setDraft((d) => ({ ...d, waypoints: d.waypoints.map((p, i) => (i === target && p ? { ...p, customer } : p)) }));
                    setCustomerFor(null);
                }}
                onClose={() => setCustomerFor(null)}
                t={t}
            />
        </YStack>
    );
}

export default NewOrderScreen;
