/**
 * One optimise run, as the optimise modal shows it (round 3, s249–s252).
 *
 *   POST /v1/manifests/{id}/optimize?dry_run=1
 *        { objective: time|distance|windows, scope: all|from|next, from_stop_id?, count?,
 *          keep_next, end_at_depot?, progress_key, latitude?, longitude? }
 *        → the proposal (OptimiseProposal) plus `phases` (each step's time), the road for
 *          the new order (`after_route`), and the road-time matrix it solved on
 *          (`matrix_ids`, `durations`, `distances`, `start_at`, each stop's `service_s`)
 *   GET  /v1/manifests/{id}/optimize/progress/{key}
 *        → { phase: waiting|matrix|solve|measure|done|failed, places?, pairs?, engine?,
 *            time_limit_s?, phases: [{ key, ms, … }] }
 *
 * While the run is out the progress is read every half second: the steps on screen are the
 * ones the server says it has reached, never a timer's guess. A server too old to report
 * them answers the read with 404 and the modal shows the steps without timings.
 *
 * Nothing here is queued: a proposal is about where the driver is now (the adapter never
 * queues optimise). Nothing is stored until the driver uses it (`useResequence`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetbase } from '../api';
import { ApiError } from '../api/NavigatorAdapter';
import { manifestStore, type ManifestRecord } from './manifestStore';
import type { OptimiseProposal, ProposedStop } from './useManifests';
import type { LatLng } from './routeGeo';

export type OptimiseAim = 'time' | 'distance' | 'windows';

export type OptimiseScope = { type: 'all' } | { type: 'from'; stopId: string } | { type: 'next'; count: number };

export interface OptimiseRunOptions {
    aim?: OptimiseAim;
    scope?: OptimiseScope;
    /** True or false for this run; left out, the vehicle's return-to-depot decides. */
    endAtDepot?: boolean | null;
    from?: LatLng | null;
}

export type OptimisePhaseKey = 'matrix' | 'solve' | 'measure';

export interface OptimisePhase {
    key: OptimisePhaseKey | string;
    ms?: number;
    places?: number;
    pairs?: number;
    engine?: string;
    measured?: string;
}

export interface OptimiseProgress {
    /** `waiting` until the server has started on the run. */
    phase: 'waiting' | 'matrix' | 'solve' | 'measure' | 'done' | 'failed' | string;
    places?: number;
    pairs?: number;
    /** While solving: the engine it is solving with. */
    engine?: string;
    timeLimitS?: number;
    /** The steps finished, with their times. */
    phases: OptimisePhase[];
}

export interface RunStop extends ProposedStop {
    /** Who keeps it where it is: arrived, dispatch, driver (a pin), scope (this run left it alone). */
    held_by?: 'arrived' | 'dispatch' | 'driver' | 'scope' | null;
    service_s?: number;
}

/** The dry run's answer, with what the modal needs beyond the plain proposal. */
export interface OptimiseRunProposal extends Omit<OptimiseProposal, 'stops'> {
    stops: RunStop[];
    objective?: OptimiseAim | string;
    scope?: { type: string; from_stop?: string | null; count?: number | null } | null;
    end_at?: { kind: 'depot' | 'start'; stop_id?: string; name?: string | null } | null;
    return_to_start?: boolean;
    phases?: OptimisePhase[];
    after_route?: unknown;
    matrix_ids?: string[];
    durations?: number[][];
    distances?: number[][];
    start_at?: string;
    solved_in_ms?: number;
}

export type RunState = 'idle' | 'running' | 'done' | 'failed';

const POLL_MS = 500;

function unwrap(raw: unknown): unknown {
    return (raw as { data?: unknown })?.data ?? raw;
}

function progressKey(): string {
    return `opt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readProgress(raw: unknown): OptimiseProgress | null {
    const body = unwrap(raw) as Record<string, unknown> | null;
    if (!body || typeof body.phase !== 'string') return null;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    return {
        phase: body.phase,
        places: n(body.places),
        pairs: n(body.pairs),
        engine: typeof body.engine === 'string' ? body.engine : undefined,
        timeLimitS: n(body.time_limit_s),
        phases: Array.isArray(body.phases) ? (body.phases as OptimisePhase[]) : [],
    };
}

export function useOptimiseRun(manifestId?: string) {
    const { adapter } = useFleetbase();
    const [state, setState] = useState<RunState>('idle');
    const [proposal, setProposal] = useState<OptimiseRunProposal | null>(null);
    const [progress, setProgress] = useState<OptimiseProgress | null>(null);
    /** False once the server has said it cannot report its steps (an older FleetOps). */
    const [reportsProgress, setReportsProgress] = useState(true);
    const [error, setError] = useState<ApiError | null>(null);
    const [startedAt, setStartedAt] = useState<number | null>(null);
    /** An older server ignored the dry run and stored its own order. */
    const [appliedByServer, setAppliedByServer] = useState(false);
    const [lastOptions, setLastOptions] = useState<OptimiseRunOptions>({});
    // Each run has its own number: an answer to a cancelled or superseded run is dropped.
    const runId = useRef(0);

    useEffect(
        () => () => {
            runId.current += 1;
        },
        []
    );

    const run = useCallback(
        async (options: OptimiseRunOptions = {}): Promise<OptimiseRunProposal | null> => {
            if (!manifestId) return null;
            const id = ++runId.current;
            const key = progressKey();
            setState('running');
            setError(null);
            setProposal(null);
            setProgress({ phase: 'waiting', phases: [] });
            setStartedAt(Date.now());
            setLastOptions(options);

            const scope = options.scope ?? { type: 'all' };
            const body: Record<string, unknown> = {
                objective: options.aim ?? 'time',
                scope: scope.type,
                // The waypoint being headed to stays first (s249).
                keep_next: true,
                progress_key: key,
            };
            if (scope.type === 'from') body.from_stop_id = scope.stopId;
            if (scope.type === 'next') body.count = scope.count;
            if (options.endAtDepot != null) body.end_at_depot = options.endAtDepot;
            if (options.from) {
                body.latitude = options.from.latitude;
                body.longitude = options.from.longitude;
            }

            // The steps, read while the answer is out.
            let polling = true;
            let supported = true;
            const poll = async () => {
                while (polling && supported && runId.current === id) {
                    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
                    if (!polling || runId.current !== id) break;
                    try {
                        const read = readProgress(await adapter.get(`manifests/${manifestId}/optimize/progress/${key}`));
                        if (read && polling && runId.current === id) setProgress(read);
                    } catch (err) {
                        const status = (err as ApiError)?.status;
                        // An older server has no such read: the steps show without timings.
                        if (status === 404 || status === 405 || status === 403) {
                            supported = false;
                            if (runId.current === id) setReportsProgress(false);
                        }
                    }
                }
            };
            void poll();

            try {
                const raw = unwrap(await adapter.post(`manifests/${manifestId}/optimize?dry_run=1`, body)) as OptimiseRunProposal & ManifestRecord;
                polling = false;
                if (runId.current !== id) return null;
                if (raw && typeof raw.engine === 'string' && Array.isArray(raw.stops)) {
                    setProposal(raw);
                    setProgress({ phase: 'done', phases: raw.phases ?? [] });
                    setState('done');
                    return raw;
                }
                // A server from before the preview applied its own order: the route shows what it stored.
                if ((raw as ManifestRecord)?.id) manifestStore.upsert({ ...(raw as ManifestRecord), stops: (raw as ManifestRecord).stops ?? [] });
                setAppliedByServer(true);
                setState('done');
                return null;
            } catch (err) {
                polling = false;
                if (runId.current !== id) return null;
                setError(err as ApiError);
                setProgress((was) => (was ? { ...was, phase: 'failed' } : was));
                setState('failed');
                return null;
            }
        },
        [adapter, manifestId]
    );

    /** Stops waiting: the answer, if it comes, is dropped. Nothing was stored. */
    const cancel = useCallback(() => {
        runId.current += 1;
        setState('idle');
        setProgress(null);
    }, []);

    return { run, cancel, state, proposal, progress, reportsProgress, error, startedAt, lastOptions, appliedByServer };
}
