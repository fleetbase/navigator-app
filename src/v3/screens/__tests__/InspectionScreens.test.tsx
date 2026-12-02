/**
 * The DVIR flow — R2 E2 gate, E3a checklist, E3b defect capture, E3c review,
 * E3d outcome, E4 history and detail — in all four schemes, with the draft
 * persisted between screens the way it is between launches.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TamaguiProvider, Theme } from 'tamagui';
import config, { SCHEMES, type SchemeName } from '../../theme';
import { InspectionScreen } from '../InspectionScreen';
import { InspectionChecklistScreen } from '../InspectionChecklistScreen';
import { InspectionReviewScreen } from '../InspectionReviewScreen';
import { InspectionResultScreen } from '../InspectionResultScreen';
import { InspectionDetailScreen } from '../InspectionDetailScreen';
import { FleetbaseProvider, MutationQueue } from '../../api';
import { SyncProvider, LocationProvider } from '../../shell';
import { clearV3 } from '../../api/storage';
import { inspectionDrafts, type InspectionFormRecord, type InspectionSubmissionRecord } from '../../data';

/*
 * The app's own signature pad draws with touches the test renderer cannot make.
 * The stub keeps its contract: it reports ink through `onInk`, and `read()`
 * gives the image. Any stroke counts as a signature here.
 */
jest.mock('../proof/SignaturePad', () => {
    const React = require('react');
    const { View } = require('react-native');
    const actual = jest.requireActual('../proof/SignaturePad');
    const SignaturePad = React.forwardRef((props: { testID?: string; onInk?: unknown }, ref: unknown) => {
        React.useImperativeHandle(ref, () => ({ read: () => Promise.resolve('SIG==') }));
        return React.createElement(View, { testID: props.testID, onInk: props.onInk });
    });
    return { ...actual, SignaturePad, isSignature: (strokes: unknown[]) => strokes.length > 0 };
});

const form: InspectionFormRecord = {
    id: 'inspection_form_1',
    name: 'LGV daily',
    type: 'pre_trip',
    frequency: 'pre_trip',
    status: 'published',
    is_published: true,
    item_count: 3,
    settings: { create_issue_on_failure: true, create_work_order_on_failure: true },
    items: [
        { key: 'ext_1', label: 'Mirrors', description: 'Both mirrors intact and adjusted.', category: 'Exterior', required: true, severity: 'medium' },
        { key: 'tyre_1', label: 'Sidewall condition — offside rear', category: 'Tyres & wheels', required: true, severity: 'high' },
        { key: 'cab_1', label: 'Horn', category: 'Interior', required: true, severity: 'low' },
    ],
};

const submission: InspectionSubmissionRecord = {
    id: 'inspection_submission_8857',
    type: 'pre_trip',
    status: 'submitted',
    result: 'failed',
    source: 'navigator',
    odometer: 112480,
    total_items: 3,
    failed_items: 1,
    has_failures: true,
    started_at: '2026-09-09T06:48:00Z',
    submitted_at: '2026-09-09T06:52:00Z',
    form_name: 'LGV daily',
    vehicle_name: 'Transit 350',
    vehicle: { id: 'vehicle_2', name: 'Transit 350', plate_number: 'WP71 HLG' },
    item_results: [
        { item_key: 'ext_1', label: 'Mirrors', category: 'Exterior', status: 'passed', passed: true },
        { item_key: 'tyre_1', label: 'Sidewall condition — offside rear', category: 'Tyres & wheels', status: 'failed', severity: 'high', passed: false, comments: 'Deep gouge across the sidewall', photos: ['a', 'b'] },
        { item_key: 'cab_1', label: 'Horn', category: 'Interior', status: 'not_applicable', passed: true },
    ],
    issue: { id: 'issue_1093', status: 'pending', priority: 'high' },
    work_order: { id: 'work_order_3318', status: 'open' },
    meta: { unsafe: true },
};
const passed: InspectionSubmissionRecord = { ...submission, id: 'inspection_submission_8841', result: 'passed', failed_items: 0, has_failures: false, issue: null, work_order: null, meta: {}, type: 'post_trip' };

let fetchMock: jest.Mock;
let queue: MutationQueue;

function mockApi(handlers: Record<string, unknown> = {}) {
    fetchMock.mockImplementation((url: string, init?: { method?: string }) => {
        const u = String(url);
        const method = init?.method ?? 'GET';
        const key = Object.keys(handlers).find((k) => u.includes(k));
        const body = key ? handlers[key] : u.includes('inspection-forms/') ? form : u.includes('inspection-forms') ? [form] : u.includes('/inspections/') ? submission : u.includes('/inspections') ? [submission, passed] : [];
        if (body === 'fail' || (method !== 'GET' && handlers.__mutations === 'fail')) return Promise.reject(new TypeError('Network request failed'));
        if (body === '404') return Promise.resolve({ ok: false, status: 404, statusText: 'Not Found', json: () => Promise.resolve({ errors: ['Not found'] }) });
        return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve(body) });
    });
}

beforeEach(() => {
    clearV3();
    inspectionDrafts.clear();
    queue = new MutationQueue();
    fetchMock = jest.fn();
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
    mockApi();
});

async function mount(node: React.ReactNode, scheme: SchemeName = 'dark', opts: { isOnline?: boolean; location?: unknown } = {}) {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
            <TamaguiProvider config={config} defaultTheme={scheme}>
                <Theme name={scheme}>
                    <SyncProvider isOnline={opts.isOnline ?? true}>
                        <LocationProvider location={opts.location}>
                            <FleetbaseProvider host="https://x.test" queue={queue}>
                                {node}
                            </FleetbaseProvider>
                        </LocationProvider>
                    </SyncProvider>
                </Theme>
            </TamaguiProvider>
        );
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
    });
    // @ts-expect-error assigned inside act
    return tree;
}

type N = { children?: unknown[]; props?: Record<string, unknown> };
function walk(node: unknown, visit: (n: N) => void): void {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) return node.forEach((c) => walk(c, visit));
    visit(node as N);
    (node as N).children?.forEach((c) => walk(c, visit));
}
const textOf = (t: ReactTestRenderer.ReactTestRenderer) => {
    const out: string[] = [];
    walk(t.toJSON(), (n) => n.children?.forEach((c) => typeof c === 'string' && out.push(c)));
    return out.join(' ');
};
const testIDs = (t: ReactTestRenderer.ReactTestRenderer) => {
    const out: string[] = [];
    walk(t.toJSON(), (n) => typeof n.props?.testID === 'string' && out.push(n.props.testID as string));
    return out;
};
async function press(t: ReactTestRenderer.ReactTestRenderer, testID: string) {
    const node = t.root.findAll((n) => n.props?.testID === testID && typeof n.props?.onPress === 'function')[0];
    if (!node) throw new Error(`no pressable ${testID}`);
    await ReactTestRenderer.act(async () => {
        node.props.onPress();
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
    });
}
async function type(t: ReactTestRenderer.ReactTestRenderer, testID: string, text: string) {
    const node = t.root.findAll((n) => n.props?.testID === testID && typeof n.props?.onChangeText === 'function')[0];
    if (!node) throw new Error(`no field ${testID}`);
    await ReactTestRenderer.act(async () => node.props.onChangeText(text));
}
const unmount = (t: ReactTestRenderer.ReactTestRenderer) => ReactTestRenderer.act(() => t.unmount());
/** A FootButton that cannot be pressed says so through accessibilityState. */
const isOff = (t: ReactTestRenderer.ReactTestRenderer, testID: string) =>
    Boolean((t.root.findAll((n) => n.props?.testID === testID && !!n.props?.accessibilityState)[0]?.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled);
async function blur(t: ReactTestRenderer.ReactTestRenderer, testID: string) {
    const node = t.root.findAll((n) => n.props?.testID === testID && typeof n.props?.onBlur === 'function')[0];
    if (!node) throw new Error(`no field ${testID}`);
    await ReactTestRenderer.act(async () => node.props.onBlur());
}
/** Signs the stubbed pad: one stroke, then the image the pad reads back after its short wait. */
async function sign(t: ReactTestRenderer.ReactTestRenderer, testID: string) {
    const pad = t.root.findAll((n) => n.props?.testID === testID && typeof n.props?.onInk === 'function')[0];
    if (!pad) throw new Error(`no pad ${testID}`);
    await ReactTestRenderer.act(async () => {
        pad.props.onInk({ strokes: [{ points: [0, 0, 200, 60] }], width: 300, height: 150, base: 110 });
        await new Promise((resolve) => setTimeout(resolve, 80));
    });
}
const lastMutation = () => {
    const calls = fetchMock.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
    const [url, init] = calls[calls.length - 1] ?? [];
    return { url: String(url ?? ''), method: init?.method, body: init?.body ? JSON.parse(init.body) : undefined };
};
const now = () => new Date('2026-09-09T06:52:00Z');

/* -- Hub (E4 + E2 gate) --------------------------------------------------- */

describe('InspectionScreen', () => {
    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" vehicleName="Transit 350" />, scheme);
        expect(testIDs(t)).toContain('inspection-hub');
        await unmount(t);
    });

    it('lists the checks for the vehicle and the history with identifiers in full', async () => {
        const onStart = jest.fn();
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" vehicleName="Transit 350" onStart={onStart} onOpenSubmission={jest.fn()} />);
        const ids = testIDs(t);
        expect(ids).toContain('inspection-form-inspection_form_1');
        expect(ids).toContain('inspection-row-inspection_submission_8857');
        expect(ids).toContain('inspection-unsafe-inspection_submission_8857');
        const text = textOf(t);
        expect(text).toContain('LGV daily');
        expect(text).toContain('Transit 350');
        expect(text).toContain('Unsafe');
        expect(text).toContain('Passed');
        await press(t, 'inspection-start-primary');
        expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'inspection_form_1' }), 'vehicle_2');
        await unmount(t);
    });

    it('says the check comes before driving after a vehicle swap', async () => {
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" afterSwap />);
        expect(testIDs(t)).toContain('inspection-start-top');
        expect(textOf(t)).toContain('Before you drive this vehicle');
        await unmount(t);
    });

    it('filters the history by segment', async () => {
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" />);
        await press(t, 'inspection-segment-defects');
        const ids = testIDs(t);
        expect(ids).toContain('inspection-row-inspection_submission_8857');
        expect(ids).not.toContain('inspection-row-inspection_submission_8841');
        await unmount(t);
    });

    it('reads a 404 on the feature as "not enabled", not as an error', async () => {
        mockApi({ 'inspection-forms': '404', '/inspections': '404' });
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" />);
        const ids = testIDs(t);
        expect(ids).toContain('inspection-not-enabled');
        expect(ids).not.toContain('inspection-forms-error');
        await unmount(t);
    });

    it('says there is nothing to inspect without a vehicle', async () => {
        const t = await mount(<InspectionScreen driverId="driver_1" />);
        expect(testIDs(t)).toContain('inspection-no-vehicle');
        await unmount(t);
    });

    it('offers to resume a draft in progress', async () => {
        inspectionDrafts.start('inspection_form_1', 'vehicle_2');
        inspectionDrafts.answer('inspection_form_1', 'vehicle_2', 'ext_1', { passed: true, photos: [] });
        const t = await mount(<InspectionScreen driverId="driver_1" vehicleId="vehicle_2" onStart={jest.fn()} />);
        // The button carries on from there, and the part says how far it has got.
        expect(testIDs(t)).toContain('inspection-start-primary');
        expect(textOf(t)).toContain('Carry on · 1 of 3 done');
        await unmount(t);
    });
});

/* -- Checklist (E3a + E3b) ------------------------------------------------ */

describe('InspectionChecklistScreen', () => {
    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_1" vehicleId="vehicle_2" seedForm={form} />, scheme);
        expect(testIDs(t)).toContain('inspection-checklist');
        await unmount(t);
    });

    it('walks the items, writing every answer to the persisted draft as it goes', async () => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_1" vehicleId="vehicle_2" seedForm={form} />, 'dark', { isOnline: false });
        expect(textOf(t)).toContain('No signal · saved');
        expect(textOf(t)).toContain('Part 1 of 3');
        expect(textOf(t)).toContain('0 of 1');
        await press(t, 'checklist-pass-ext_1');
        expect(inspectionDrafts.get('inspection_form_1', 'vehicle_2')?.answers.ext_1.passed).toBe(true);
        expect(textOf(t)).toContain('1 of 1');
        expect(textOf(t)).toContain('Next: Tyres & wheels');
        await press(t, 'checklist-next');
        expect(textOf(t)).toContain('Part 2 of 3');
        await unmount(t);
    });

    /** Part 1 answered, then on to part 2, where the tyre check is. */
    async function toTyres(t: ReactTestRenderer.ReactTestRenderer) {
        await press(t, 'checklist-pass-ext_1');
        await press(t, 'checklist-next');
    }

    it('requires a level, a note, and a photo when unsafe before a problem saves', async () => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_1" vehicleId="vehicle_2" seedForm={form} />);
        await toTyres(t);
        await press(t, 'checklist-defect-tyre_1');
        expect(testIDs(t)).toContain('defect-sheet');
        // No level is picked for the driver.
        expect(isOff(t, 'defect-save')).toBe(true);
        expect(textOf(t)).toContain('Say how bad it is to save');
        // Unsafe is high severity, which needs a photo.
        await press(t, 'defect-level-unsafe');
        expect(textOf(t)).toContain('Add a photo to save');
        await type(t, 'defect-notes', 'Deep gouge across the sidewall');
        expect(isOff(t, 'defect-save')).toBe(true);
        // Needs repair is medium: no photo needed, the note is there, so it saves.
        await press(t, 'defect-level-repair');
        expect(isOff(t, 'defect-save')).toBe(false);
        await press(t, 'defect-save');
        const a = inspectionDrafts.get('inspection_form_1', 'vehicle_2')?.answers.tyre_1;
        expect(a).toMatchObject({ passed: false, severity: 'medium', comments: 'Deep gouge across the sidewall', unsafe: false });
        // Folded on its card with its level.
        expect(textOf(t)).toContain('Needs repair · 0 photos');
        await unmount(t);
    });

    it('opens the camera first for a problem, and puts its photos into the answer', async () => {
        const onOpenCamera = jest.fn();
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_1" vehicleId="vehicle_2" seedForm={form} onOpenCamera={onOpenCamera} />);
        await toTyres(t);
        await press(t, 'checklist-defect-tyre_1');
        expect(onOpenCamera).toHaveBeenCalledTimes(1);
        const [, done] = onOpenCamera.mock.calls[0];
        await ReactTestRenderer.act(async () => done(['AAAA', 'BBBB']));
        await press(t, 'defect-level-unsafe');
        await type(t, 'defect-notes', 'Deep gouge');
        await press(t, 'defect-save');
        const a = inspectionDrafts.get('inspection_form_1', 'vehicle_2')?.answers.tyre_1;
        expect(a).toMatchObject({ passed: false, severity: 'high', unsafe: true, photos: ['AAAA', 'BBBB'] });
        expect(textOf(t)).toContain('2 photos');
        await unmount(t);
    });

    it('offers review only once every required item is answered, and pauses without losing anything', async () => {
        const onReview = jest.fn();
        const onPause = jest.fn();
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_1" vehicleId="vehicle_2" seedForm={form} onReview={onReview} onPause={onPause} />);
        expect(testIDs(t)).toContain('checklist-next');
        expect(isOff(t, 'checklist-next')).toBe(true);
        await press(t, 'checklist-pass-ext_1');
        await press(t, 'checklist-next');
        await press(t, 'checklist-na-tyre_1');
        await press(t, 'checklist-next');
        await press(t, 'checklist-pass-cab_1');
        expect(testIDs(t)).toContain('checklist-review');
        await press(t, 'checklist-review');
        expect(onReview).toHaveBeenCalledWith('inspection_form_1', 'vehicle_2');
        // Back walks the parts back; from the first part it leaves, and the draft stays.
        await press(t, 'inspection-back');
        await press(t, 'inspection-back');
        expect(onPause).not.toHaveBeenCalled();
        await press(t, 'inspection-back');
        expect(onPause).toHaveBeenCalled();
        expect(Object.keys(inspectionDrafts.get('inspection_form_1', 'vehicle_2')?.answers ?? {})).toHaveLength(3);
        await unmount(t);
    });
});

/* -- Review (E3c) --------------------------------------------------------- */

describe('InspectionReviewScreen', () => {
    function completeDraft(withDefect = true) {
        inspectionDrafts.start('inspection_form_1', 'vehicle_2', () => new Date('2026-09-09T06:48:00Z'));
        inspectionDrafts.answer('inspection_form_1', 'vehicle_2', 'ext_1', { passed: true, photos: [] });
        inspectionDrafts.answer('inspection_form_1', 'vehicle_2', 'tyre_1', withDefect ? { passed: false, severity: 'high', comments: 'Deep gouge', photos: ['x'], unsafe: false } : { passed: true, photos: [] });
        inspectionDrafts.answer('inspection_form_1', 'vehicle_2', 'cab_1', { passed: true, photos: [] });
    }

    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        completeDraft();
        const t = await mount(<InspectionReviewScreen formId="inspection_form_1" vehicleId="vehicle_2" driverId="driver_1" seedForm={form} now={now} />, scheme);
        expect(testIDs(t)).toContain('inspection-review');
        await unmount(t);
    });

    it('shows the counts and every defect, and blocks submit until certified', async () => {
        completeDraft();
        const t = await mount(<InspectionReviewScreen formId="inspection_form_1" vehicleId="vehicle_2" driverId="driver_1" driverName="Ronald McDonald" seedForm={form} odometerSeed={112480} now={now} />);
        const text = textOf(t);
        expect(testIDs(t)).toEqual(expect.arrayContaining(['review-passed', 'review-defects', 'review-skipped']));
        expect(text).toContain('2 OK');
        expect(text).toContain('1 Problem');
        expect(testIDs(t)).toContain('review-defect-tyre_1');
        // High severity reads as unsafe to drive.
        expect(text).toContain('Unsafe to drive');
        expect(text).toContain('112,480 km');
        expect(text).toContain('took 4 min');
        // Signing is the certification.
        expect(isOff(t, 'review-submit')).toBe(true);
        expect(text).toContain('Sign to send the check');
        await sign(t, 'review-signature-pad');
        expect(isOff(t, 'review-submit')).toBe(false);
        await unmount(t);
    });

    it('submits the contract body with the driver, vehicle, odometer, position and signature', async () => {
        completeDraft();
        mockApi({ '/inspections': { submission } });
        const onSubmitted = jest.fn();
        const t = await mount(
            <InspectionReviewScreen formId="inspection_form_1" vehicleId="vehicle_2" driverId="driver_1" driverName="Ronald McDonald" seedForm={form} odometerSeed={112480} onSubmitted={onSubmitted} now={now} />,
            'dark',
            { location: { latitude: 50.685012, longitude: -2.113847 } }
        );
        await sign(t, 'review-signature-pad');
        await press(t, 'review-submit');
        const m = lastMutation();
        expect(m.method).toBe('POST');
        expect(m.url).toContain('/v1/inspections');
        expect(m.body).toMatchObject({ inspection_form: 'inspection_form_1', driver: 'driver_1', vehicle: 'vehicle_2', odometer: 112480 });
        expect(m.body.item_results).toHaveLength(3);
        expect(m.body.location.coordinates).toEqual([-2.113847, 50.685012]);
        expect(m.body.signature).toMatchObject({ name: 'Ronald McDonald', signed_at: '2026-09-09T06:52:00.000Z' });
        expect(m.body.meta.unsafe).toBe(true);
        expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ kind: 'sent' }), expect.anything(), true, expect.anything());
        // The draft is done with.
        expect(inspectionDrafts.get('inspection_form_1', 'vehicle_2')).toBeUndefined();
        await unmount(t);
    });

    it('queues offline, keeps a receipt for the history, and clears the draft', async () => {
        completeDraft(false);
        mockApi({ __mutations: 'fail' });
        const onSubmitted = jest.fn();
        const t = await mount(<InspectionReviewScreen formId="inspection_form_1" vehicleId="vehicle_2" driverId="driver_1" seedForm={form} onSubmitted={onSubmitted} now={now} />, 'dark', { isOnline: false });
        expect(testIDs(t)).toContain('review-offline');
        expect(textOf(t)).toContain('kept on this phone');
        await sign(t, 'review-signature-pad');
        await press(t, 'review-submit');
        expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ kind: 'queued' }), expect.anything(), false, expect.anything());
        expect(queue.snapshot().items.length).toBe(1);
        expect(inspectionDrafts.pendingReceipts()).toHaveLength(1);
        expect(inspectionDrafts.pendingReceipts()[0]).toMatchObject({ queued: true, result: 'passed', total_items: 3 });
        expect(inspectionDrafts.get('inspection_form_1', 'vehicle_2')).toBeUndefined();
        await unmount(t);
    });

    it('takes the signature back when the pad is cleared', async () => {
        completeDraft(false);
        const t = await mount(<InspectionReviewScreen formId="inspection_form_1" vehicleId="vehicle_2" driverId="driver_1" seedForm={form} now={now} />);
        expect(isOff(t, 'review-submit')).toBe(true);
        await sign(t, 'review-signature-pad');
        expect(isOff(t, 'review-submit')).toBe(false);
        await press(t, 'review-signature-clear');
        expect(isOff(t, 'review-submit')).toBe(true);
        expect(inspectionDrafts.get('inspection_form_1', 'vehicle_2')?.certified).toBe(false);
        await unmount(t);
    });
});

/* -- Result (E3d) and detail (E4/E5) --------------------------------------- */

describe('InspectionResultScreen', () => {
    it.each(SCHEMES)('renders the unsafe outcome in the %s scheme', async (scheme) => {
        const t = await mount(<InspectionResultScreen submission={submission} vehicleName="Transit 350" unsafe />, scheme);
        expect(testIDs(t)).toContain('inspection-result-unsafe');
        await unmount(t);
    });

    it('names the vehicle out of service with every record identifier in full and the three next steps', async () => {
        const onChooseVehicle = jest.fn();
        const t = await mount(<InspectionResultScreen submission={submission} vehicleName="Transit 350" unsafe onChooseVehicle={onChooseVehicle} onMessageDispatch={jest.fn()} onDone={jest.fn()} />);
        const text = textOf(t);
        expect(text).toContain('Unsafe to drive');
        expect(text).toContain("Don't drive Transit 350 until it has been fixed");
        expect(text).toContain('inspection_submission_8857');
        expect(text).toContain('issue_1093');
        expect(text).toContain('work_order_3318');
        expect(testIDs(t)).toContain('result-what-now');
        await press(t, 'result-choose-vehicle');
        expect(onChooseVehicle).toHaveBeenCalled();
        await unmount(t);
    });

    it('is calm for a pass and honest about a queued receipt', async () => {
        const t = await mount(<InspectionResultScreen submission={{ ...passed, id: 'queued:1', queued: true }} unsafe={false} onDone={jest.fn()} />);
        expect(testIDs(t)).toContain('inspection-result-passed');
        expect(testIDs(t)).toContain('result-queued');
        expect(textOf(t)).not.toContain('queued:1');
        await unmount(t);
    });
});

describe('InspectionDetailScreen', () => {
    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const t = await mount(<InspectionDetailScreen submissionId="inspection_submission_8857" seed={submission} />, scheme);
        expect(testIDs(t)).toContain('inspection-detail');
        await unmount(t);
    });

    it('puts defects first, with severity, note and photo count, and the linked records', async () => {
        const t = await mount(<InspectionDetailScreen submissionId="inspection_submission_8857" seed={submission} />);
        const ids = testIDs(t);
        expect(ids).toContain('inspection-detail-defects');
        expect(ids).toContain('inspection-detail-issue');
        expect(ids).toContain('inspection-detail-work-order');
        expect(ids).toContain('inspection-detail-unsafe');
        const text = textOf(t);
        expect(text).toContain('Deep gouge across the sidewall');
        expect(text).toContain('2 photos');
        expect(text).toContain('112,480 km');
        expect(text).toContain('WP71 HLG');
        await unmount(t);
    });
});

/* -- Second cut: typed fields ---------------------------------------------- */

const typedForm: InspectionFormRecord = {
    id: 'inspection_form_2',
    name: 'LGV daily',
    type: 'pre_trip',
    status: 'published',
    is_published: true,
    settings: { create_issue_on_failure: true },
    grouped_fields: [
        {
            id: 'cat_1', name: 'Exterior', order: 1,
            fields: [
                { id: 'cf_mirrors', name: 'mirrors', label: 'Mirrors', type: 'pass-fail', required: true, order: 1, meta: { severity: 'medium', require_photo_on_fail: false, require_comment_on_fail: true, unsafe_on_fail: false } },
                { id: 'cf_coupled', name: 'trailer_coupled', label: 'Trailer coupled', type: 'boolean', required: true, order: 2 },
                { id: 'cf_photo', name: 'body_photo', label: 'Body damage photo', type: 'file-upload', required: false, order: 3 },
            ],
        },
        {
            id: 'cat_2', name: 'Sign-off', order: 2,
            fields: [
                { id: 'cf_odo', name: 'odometer', label: 'Odometer', type: 'number', required: true, order: 1, meta: { unit: 'km', role: 'odometer' } },
                { id: 'cf_fuel', name: 'fuel_level', label: 'Fuel level', type: 'select', required: true, order: 2, options: ['Quarter', 'Half', 'Full'] },
                { id: 'cf_sig', name: 'driver_signature', label: 'Driver signature', type: 'signature', required: true, order: 3 },
            ],
        },
    ],
};

describe('InspectionChecklistScreen — typed fields', () => {
    beforeEach(() => mockApi({ 'inspection-forms/': typedForm }));

    it.each(SCHEMES)('renders a typed form in the %s scheme', async (scheme) => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_2" vehicleId="vehicle_2" seedForm={typedForm} />, scheme);
        expect(testIDs(t)).toEqual(expect.arrayContaining(['checklist-item-cf_mirrors', 'checklist-item-cf_coupled', 'checklist-item-cf_photo']));
        expect(textOf(t)).toContain('Part 1 of 2');
        expect(textOf(t)).toContain('Exterior');
        await unmount(t);
    });

    it('walks every field type, writing each typed value to the draft', async () => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_2" vehicleId="vehicle_2" seedForm={typedForm} />);
        // 1 · pass/fail
        await press(t, 'checklist-pass-cf_mirrors');
        // 2 · boolean
        await press(t, 'field-no-cf_coupled');
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.values?.cf_coupled).toBe(false);
        // 3 · the optional photo may stay empty: the part can be left.
        expect(textOf(t)).toContain('Next: Sign-off');
        await press(t, 'checklist-next');
        // 4 · number, kept when the field is left
        await type(t, 'field-number-cf_odo', '112480');
        await blur(t, 'field-number-cf_odo');
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.values?.cf_odo).toBe(112480);
        // 5 · select
        await press(t, 'field-option-cf_fuel-Half');
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.values?.cf_fuel).toBe('Half');
        // 6 · signature, read off the pad
        await sign(t, 'field-signature-pad-cf_sig');
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.values?.cf_sig).toBe('SIG==');
        // Every required field is answered; the optional photo may stay blank.
        expect(testIDs(t)).toContain('checklist-review');
        await unmount(t);
    });

    it('captures a photo field through the camera', async () => {
        const onOpenCamera = jest.fn();
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_2" vehicleId="vehicle_2" seedForm={typedForm} onOpenCamera={onOpenCamera} />);
        await press(t, 'field-photo-cf_photo');
        expect(onOpenCamera).toHaveBeenCalledWith(expect.objectContaining({ limitOf: 'field', title: 'Body damage photo' }), expect.any(Function));
        const [, done] = onOpenCamera.mock.calls[0];
        await ReactTestRenderer.act(async () => done(['UEhPVE8=']));
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.values?.cf_photo).toBe('UEhPVE8=');
        expect(testIDs(t)).toContain('field-photo-thumb-cf_photo');
        await unmount(t);
    });

    it('applies the field’s own fail rules: no photo needed, a note needed', async () => {
        const t = await mount(<InspectionChecklistScreen formId="inspection_form_2" vehicleId="vehicle_2" seedForm={typedForm} />);
        await press(t, 'checklist-defect-cf_mirrors');
        expect(textOf(t)).toContain('Take photo (Optional)');
        await press(t, 'defect-level-unsafe');
        // Even unsafe asks no photo here; the note is asked for.
        expect(textOf(t)).toContain('Say what you saw to save');
        await press(t, 'defect-level-repair');
        expect(isOff(t, 'defect-save')).toBe(true);
        await type(t, 'defect-notes', 'Cracked glass');
        expect(isOff(t, 'defect-save')).toBe(false);
        await press(t, 'defect-save');
        expect(inspectionDrafts.get('inspection_form_2', 'vehicle_2')?.answers.cf_mirrors).toMatchObject({ passed: false, severity: 'medium', comments: 'Cracked glass' });
        await unmount(t);
    });
});

describe('InspectionReviewScreen — typed fields', () => {
    function typedDraft() {
        inspectionDrafts.start('inspection_form_2', 'vehicle_2', () => new Date('2026-09-09T06:48:00Z'));
        inspectionDrafts.answer('inspection_form_2', 'vehicle_2', 'cf_mirrors', { passed: true, photos: [] });
        inspectionDrafts.setValue('inspection_form_2', 'vehicle_2', 'cf_coupled', false);
        inspectionDrafts.setValue('inspection_form_2', 'vehicle_2', 'cf_odo', 112480);
        inspectionDrafts.setValue('inspection_form_2', 'vehicle_2', 'cf_fuel', 'Half');
        inspectionDrafts.setValue('inspection_form_2', 'vehicle_2', 'cf_sig', 'U0lH');
    }

    it('takes the odometer and signature from the form’s own fields and sends custom field values', async () => {
        typedDraft();
        mockApi({ 'inspection-forms/': typedForm, '/inspections': { submission } });
        const onSubmitted = jest.fn();
        const t = await mount(<InspectionReviewScreen formId="inspection_form_2" vehicleId="vehicle_2" driverId="driver_1" seedForm={typedForm} onSubmitted={onSubmitted} now={now} />);
        // The odometer is the form's own field: shown, not typed again.
        expect(textOf(t)).toContain('112,480 km');
        expect(testIDs(t)).not.toContain('review-odometer-input');
        expect(testIDs(t)).toContain('review-signed-on-form');
        expect(testIDs(t)).not.toContain('review-signature');
        await press(t, 'review-certify');
        await press(t, 'review-submit');
        const m = lastMutation();
        expect(m.body.odometer).toBe(112480);
        expect(m.body.signature).toMatchObject({ image: 'U0lH' });
        expect(m.body.custom_field_values).toHaveLength(5);
        expect(m.body.custom_field_values[0]).toMatchObject({ custom_field: 'cf_mirrors', value_type: 'object', value: { passed: true } });
        expect(m.body.custom_field_values.find((v: { custom_field: string }) => v.custom_field === 'cf_coupled')).toMatchObject({ value_type: 'boolean', value: false });
        expect(onSubmitted).toHaveBeenCalledWith(expect.objectContaining({ kind: 'sent' }), expect.anything(), false, expect.anything());
        await unmount(t);
    });
});

describe('InspectionDetailScreen — answers and files', () => {
    it('lists the typed answers with file values as images, and the attached files', async () => {
        const rich: InspectionSubmissionRecord = {
            ...passed,
            custom_field_values: [
                { custom_field: 'cf_mirrors', label: 'Mirrors', type: 'pass-fail', value: { passed: true } },
                { custom_field: 'cf_odo', label: 'Odometer', type: 'number', value: 112480 },
                { custom_field: 'cf_coupled', label: 'Trailer coupled', type: 'boolean', value: false },
                { custom_field: 'cf_photo', label: 'Body damage photo', type: 'file-upload', value: { id: 'file_1', url: 'https://x.test/p.jpg' } },
            ],
            files: [
                { id: 'file_1', url: 'https://x.test/p.jpg', original_filename: 'p.jpg', content_type: 'image/jpeg', type: 'inspection_photo' },
                { id: 'file_2', url: 'https://x.test/s.png', original_filename: 'signature.png', content_type: 'image/png', type: 'inspection_signature' },
            ],
        };
        mockApi({ '/inspections/': rich });
        const t = await mount(<InspectionDetailScreen submissionId={rich.id} seed={rich} />);
        const ids = testIDs(t);
        expect(ids).toContain('inspection-detail-values');
        expect(ids).toContain('inspection-detail-value-cf_odo');
        expect(ids).not.toContain('inspection-detail-value-cf_mirrors');
        expect(ids).toContain('inspection-detail-files');
        const text = textOf(t);
        expect(text).toContain('112480');
        expect(text).toContain('No');
        await unmount(t);
    });
});
