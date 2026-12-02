/**
 * Vehicle papers — Papers idea A (`PapersA.dc.html` frames 4–6) and the
 * states board (`PapersStates.dc.html`): names and number labels from the
 * organisation's kinds of paper, a needed paper not on file with Message
 * dispatch, amber from the server's word, and an older server's answer (no
 * kinds at all) still drawn as it was.
 */
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { TamaguiProvider, Theme } from 'tamagui';
import config, { SCHEMES, type SchemeName } from '../../theme';
import { VehiclePapersScreen } from '../vehicle/VehiclePapersScreen';
import { ShowPapersScreen } from '../vehicle/ShowPapersScreen';
import { MyVehicleScreen } from '../MyVehicleScreen';
import { FleetbaseProvider, MutationQueue } from '../../api';
import { SyncProvider } from '../../shell';
import { clearV3 } from '../../api/storage';
import { paperAttention, paperStanding, type VehiclePaper } from '../../data/useVehicleRecords';
import { clearResponseCache, setCacheScope } from '../../data/responseCache';
import { inSentence, paperName, paperNumberLabel } from '../vehicle/words';

const vehicle = { id: 'vehicle_12', name: 'Van 12', make: 'Mercedes', model: 'Sprinter 516', plate_number: 'WD68 KXR', status: 'available' };

/** `YYYY-MM-DD` this many days from today, on the phone's own calendar. */
const dayFrom = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** A paper as the reworked server sends it: the kind's name and the number's name with it. */
const insurance: VehiclePaper = {
    id: 'file_ins',
    type: 'insurance',
    title: 'Fleetsure policy 2026',
    kind_id: 'kind_ins',
    kind_name: 'Insurance certificate',
    number_label: 'Policy number',
    number: 'FS-22-0091843',
    issuer: 'Fleetsure',
    expires_at: dayFrom(12),
    status: 'expiring',
};
const mot: VehiclePaper = {
    id: 'file_mot',
    type: 'roadworthiness',
    title: 'MOT 2026',
    kind_id: 'kind_mot',
    kind_name: 'MOT certificate',
    number_label: 'Test number',
    number: '4821 7730 2215',
    issuer: 'DVSA',
    expires_at: dayFrom(90),
    status: 'valid',
};
const logbook: VehiclePaper = {
    id: 'file_log',
    type: 'registration',
    title: 'Logbook',
    kind_id: 'kind_log',
    kind_name: 'Logbook',
    number_label: 'Serial',
    number: 'KDA482X-0091',
    issuer: 'NTSA',
    expires_at: null,
    status: 'no_expiry',
};

const reworked = {
    documents: [insurance, mot, logbook],
    missing: [{ kind_id: 'kind_old', name: 'Operator licence disc' }],
};

/** Today's server: no kind fields, no `missing`. */
const oldInsurance: VehiclePaper = { id: 'file_old_ins', type: 'insurance', title: 'Fleetsure motor policy', number: 'FS-22-0091843', issuer: 'Fleetsure', expires_at: dayFrom(9), status: 'expiring' };
const oldMot: VehiclePaper = { id: 'file_old_mot', type: 'roadworthiness', title: 'MOT test certificate', number: '4821 7730 2215', issuer: 'DVSA', expires_at: dayFrom(-4), status: 'expired' };

let fetchMock: jest.Mock;

function mockApi(handlers: Record<string, unknown>) {
    fetchMock.mockImplementation((url: string) => {
        const u = String(url);
        const key = Object.keys(handlers).find((k) => u.includes(k));
        const body = key ? handlers[key] : vehicle;
        if (body === 'fail') return Promise.reject(new TypeError('Network request failed'));
        return Promise.resolve({ ok: true, status: 200, statusText: 'OK', json: () => Promise.resolve(body) });
    });
}

beforeEach(() => {
    clearV3();
    fetchMock = jest.fn();
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
    mockApi({ '/documents': reworked });
});

async function mount(node: React.ReactNode, scheme: SchemeName = 'dark', driverId?: string) {
    let tree: ReactTestRenderer.ReactTestRenderer;
    await ReactTestRenderer.act(async () => {
        tree = ReactTestRenderer.create(
            <TamaguiProvider config={config} defaultTheme={scheme}>
                <Theme name={scheme}>
                    <SyncProvider>
                        <FleetbaseProvider host="https://x.test" driverId={driverId} organizationId={driverId ? 'org_1' : undefined} queue={new MutationQueue()}>
                            {node}
                        </FleetbaseProvider>
                    </SyncProvider>
                </Theme>
            </TamaguiProvider>
        );
        for (let i = 0; i < 6; i++) await Promise.resolve();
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
const textUnder = (t: ReactTestRenderer.ReactTestRenderer, id: string) => {
    const node = t.root.findAll((n) => n.props?.testID === id)[0];
    const out: string[] = [];
    // Plain strings under the instance, however deep.
    const collect = (n: unknown): void => {
        if (typeof n === 'string') return void out.push(n);
        (n as ReactTestRenderer.ReactTestInstance | undefined)?.children?.forEach(collect);
    };
    collect(node);
    return out.join('');
};
const unmount = (t: ReactTestRenderer.ReactTestRenderer) => ReactTestRenderer.act(() => t.unmount());
const t = (key: string, options?: Record<string, unknown>) => String(options?.defaultValue ?? key);

describe('paper words', () => {
    it('names a paper by its kind, then its title, and only an old answer by the short name', () => {
        expect(paperName(insurance, t)).toBe('Insurance certificate');
        expect(paperName(insurance, t, { sentence: true })).toBe('Insurance certificate');
        // A kind with no name: the title, never an app-made short name.
        expect(paperName({ ...insurance, kind_name: null }, t, { sentence: true })).toBe('Fleetsure policy 2026');
        // An older server: the title in the list, today's short name in a sentence.
        expect(paperName(oldMot, t)).toBe('MOT test certificate');
        const short = (key: string, options?: Record<string, unknown>) => (key === 'myVehicle.papers.short.roadworthiness' ? 'MOT' : String(options?.defaultValue ?? key));
        expect(paperName(oldMot, short, { sentence: true })).toBe('MOT');
    });

    it('takes what the number is called from the kind', () => {
        expect(paperNumberLabel(insurance, t)).toBe('Policy number');
        expect(paperNumberLabel(logbook, t)).toBe('Serial');
        // An older server: the app's word for the type.
        expect(paperNumberLabel(oldInsurance, (key, o) => (key === 'myVehicle.papers.numberLabel.insurance' ? 'policy' : String(o?.defaultValue ?? key)))).toBe('policy');
    });

    it('lowers a name inside a sentence, but keeps capitals that mean something', () => {
        expect(inSentence('Operator licence disc')).toBe('operator licence disc');
        expect(inSentence('MOT certificate')).toBe('MOT certificate');
        expect(inSentence('IFTA licence')).toBe('IFTA licence');
        expect(inSentence('V5C logbook')).toBe('V5C logbook');
    });
});

describe('paper standing', () => {
    it('takes amber from the server, not from a fixed 30 days', () => {
        // 45 days out: the kind turns amber 60 days before, so the server says expiring.
        expect(paperStanding({ expires_at: dayFrom(45), status: 'expiring' })).toBe('expiring');
        // 12 days out on a kind that turns amber 7 days before: still valid.
        expect(paperStanding({ expires_at: dayFrom(12), status: 'valid' })).toBe('valid');
        // The kind's own days, when sent, win over both.
        expect(paperStanding({ expires_at: dayFrom(40), status: 'valid', warn_days: 60 })).toBe('expiring');
    });

    it('ends a paper by the date even if it was valid when read', () => {
        expect(paperStanding({ expires_at: dayFrom(-1), status: 'valid' })).toBe('expired');
        expect(paperStanding({ expires_at: null, status: 'valid' })).toBe('no_expiry');
    });

    it('falls back to 30 days for an answer with no word', () => {
        expect(paperStanding({ expires_at: dayFrom(20) })).toBe('expiring');
        expect(paperStanding({ expires_at: dayFrom(40) })).toBe('valid');
    });

    it('puts missing after ended and before ending soon', () => {
        const missing = [{ kind_id: 'k', name: 'Operator licence disc' }];
        expect(paperAttention([oldMot, insurance], missing)?.standing).toBe('expired');
        expect(paperAttention([insurance, mot], missing)?.standing).toBe('missing');
        expect(paperAttention([insurance, mot], [])?.standing).toBe('expiring');
        expect(paperAttention([], [])).toBeUndefined();
    });
});

describe('VehiclePapersScreen', () => {
    it.each(SCHEMES)('renders in the %s scheme', async (scheme) => {
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} onMessageDispatch={() => undefined} />, scheme);
        expect(testIDs(tree)).toContain('vehicle-papers');
        unmount(tree);
    });

    it('names each paper by its kind, with the number called as the kind calls it', async () => {
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} />);
        const text = textOf(tree);
        expect(text).toContain('Insurance certificate');
        expect(text).toContain('MOT certificate');
        expect(text).not.toContain('Fleetsure policy 2026');
        expect(textUnder(tree, 'paper-file_ins')).toContain('Fleetsure · Policy number FS-22-0091843');
        expect(textUnder(tree, 'paper-file_mot')).toContain('Test number 4821 7730 2215');
        expect(textUnder(tree, 'paper-file_log')).toContain('Serial KDA482X-0091');
        // Each standing as a word, with its glyph.
        expect(textUnder(tree, 'paper-chip-file_ins')).toMatch(/^Ends /);
        expect(textUnder(tree, 'paper-chip-file_mot')).toMatch(/^Valid to /);
        expect(textUnder(tree, 'paper-chip-file_log')).toBe('No end date');
        unmount(tree);
    });

    it('says a needed paper is not on file, with Message dispatch', async () => {
        const onMessageDispatch = jest.fn();
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} onMessageDispatch={onMessageDispatch} />);
        const ids = testIDs(tree);
        expect(ids).toContain('papers-missing-kind_old');
        expect(textUnder(tree, 'papers-missing-kind_old')).toContain('No operator licence disc on file');
        expect(textUnder(tree, 'papers-missing-kind_old')).toContain('Tell dispatch before you drive WD68 KXR.');
        expect(textUnder(tree, 'papers-missing-kind_old')).toContain('Message dispatch');
        // And a dashed place for it in the list, marked Missing.
        expect(textUnder(tree, 'paper-missing-kind_old')).toContain('Operator licence disc');
        expect(textUnder(tree, 'paper-missing-kind_old')).toContain('Needed for this vehicle');
        expect(textUnder(tree, 'paper-missing-kind_old')).toContain('Missing');
        // Missing leads; the amber "ends in" message does not also stack up.
        expect(ids).not.toContain('papers-expiring');
        const button = tree.root.findAll((n) => n.props?.testID === 'papers-missing-kind_old-message' && typeof n.props?.onPress === 'function')[0];
        await ReactTestRenderer.act(async () => button.props.onPress());
        expect(onMessageDispatch).toHaveBeenCalledTimes(1);
        unmount(tree);
    });

    it('offers no Message dispatch when there is nowhere to send it', async () => {
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} />);
        expect(testIDs(tree)).toContain('papers-missing-kind_old');
        expect(testIDs(tree)).not.toContain('papers-missing-kind_old-message');
        unmount(tree);
    });

    it('shows only the missing paper, and no Show to an officer, when nothing is on file', async () => {
        mockApi({ '/documents': { documents: [], missing: [{ kind_id: 'kind_ins', name: 'Insurance certificate' }] } });
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} onMessageDispatch={() => undefined} />);
        const ids = testIDs(tree);
        expect(ids).toContain('papers-missing-kind_ins');
        expect(ids).not.toContain('papers-empty');
        expect(ids).not.toContain('papers-show');
        unmount(tree);
    });

    it('draws an older server’s answer as it always has', async () => {
        mockApi({ '/documents': { documents: [oldInsurance, oldMot] } });
        const tree = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} onMessageDispatch={() => undefined} />);
        const ids = testIDs(tree);
        // The list keeps each paper's title; the lead sentence keeps the short name.
        expect(textOf(tree)).toContain('Fleetsure motor policy');
        expect(textOf(tree)).toContain('MOT test certificate');
        expect(textUnder(tree, 'papers-expired')).toMatch(/^MOT ended /);
        expect(textUnder(tree, 'paper-file_old_ins')).toContain('Fleetsure · policy FS-22-0091843');
        expect(ids.some((id) => id.startsWith('papers-missing-'))).toBe(false);
        expect(ids).toContain('papers-show');
        unmount(tree);
    });

    it('keeps a missing paper missing when the list cannot be read again', async () => {
        // Held answers are filed under the signed-in driver.
        const first = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} />, 'dark', 'driver_1');
        unmount(first);
        mockApi({ '/documents': 'fail' });
        const again = await mount(<VehiclePapersScreen vehicleId={vehicle.id} onShow={() => undefined} />, 'dark', 'driver_1');
        expect(testIDs(again)).toContain('papers-missing-kind_old');
        expect(textOf(again)).toContain('Insurance certificate');
        expect(textUnder(again, 'paper-file_ins')).toContain('Policy number FS-22-0091843');
        unmount(again);
        clearResponseCache();
        setCacheScope({});
    });
});

describe('ShowPapersScreen', () => {
    it('leads each page with the kind’s name and what its number is called', async () => {
        const tree = await mount(<ShowPapersScreen vehicleId={vehicle.id} />);
        const page = textUnder(tree, 'show-paper-file_ins');
        expect(page).toContain('Insurance certificate');
        expect(page).toContain('Policy number FS-22-0091843');
        expect(page).toContain('Ends ');
        // Only papers on file: a missing kind has no page.
        expect(testIDs(tree).some((id) => id.includes('kind_old'))).toBe(false);
        unmount(tree);
    });
});

describe('MyVehicleScreen — papers row', () => {
    it('says a needed paper is not on file, after an ended one', async () => {
        const tree = await mount(<MyVehicleScreen vehicleId={vehicle.id} seed={vehicle as never} />);
        expect(textUnder(tree, 'vehicle-papers')).toContain('No operator licence disc on file');
        unmount(tree);
    });

    it('names an ended paper first, by its kind', async () => {
        mockApi({ '/documents': { documents: [{ ...mot, expires_at: dayFrom(-3), status: 'expired' }], missing: [{ kind_id: 'kind_old', name: 'Operator licence disc' }] } });
        const tree = await mount(<MyVehicleScreen vehicleId={vehicle.id} seed={vehicle as never} />);
        expect(textUnder(tree, 'vehicle-papers')).toContain('MOT certificate ended');
        unmount(tree);
    });

    it('keeps the old short name for an older server', async () => {
        mockApi({ '/documents': { documents: [oldInsurance] } });
        const tree = await mount(<MyVehicleScreen vehicleId={vehicle.id} seed={vehicle as never} />);
        expect(textUnder(tree, 'vehicle-papers')).toContain('Insurance ends');
        unmount(tree);
    });
});
