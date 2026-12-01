/**
 * What passes between the fuel screens that cannot ride in a route's params.
 *
 * Route params stay plain and small (the navigator may keep them), so a
 * receipt photo (a few hundred kilobytes of base64) and the reading made of it
 * wait here under an id, and the form is handed only the id. Nothing here is
 * kept on the phone: a fill-up the app is killed in the middle of starts again
 * at the camera, as a photo camera session does (screens/camera/session).
 *
 * Also here: a removal waiting out its six seconds of Undo (FuelStates C). The
 * fill-up leaves the log at once; the removal itself is sent only once the six
 * seconds are up, so Undo needs nothing from the server.
 */
import { useSyncExternalStore } from 'react';
import type { FuelReportRecord } from '../../data';
import type { ReceiptReading } from './receipt';

/* -- The scan, handed to the form. ---------------------------------------------- */

export interface FuelScan {
    /** The receipt photo, bare base64. */
    photo?: string;
    /** What was read off it; empty when nothing could be (the form then marks every figure "Not read"). */
    reading?: ReceiptReading;
    /** The vehicle chosen before the camera, when the driver has none assigned. */
    vehicle?: { id: string; name?: string; plate?: string | null };
}

const scans = new Map<string, FuelScan>();
let counter = 0;

export function keepScan(scan: FuelScan): string {
    counter += 1;
    const id = `fuel-scan-${Date.now()}-${counter}`;
    // Only the newest few: a form opened, left and opened again does not pile photos up.
    if (scans.size > 4) scans.delete(scans.keys().next().value as string);
    scans.set(id, scan);
    return id;
}

export const scanOf = (id?: string): FuelScan | undefined => (id ? scans.get(id) : undefined);

/** A retake asked for from the form: the camera hands its photo and reading back here. */
const retakes = new Map<string, (scan: FuelScan) => void>();

export function openRetake(onDone: (scan: FuelScan) => void): string {
    counter += 1;
    const id = `fuel-retake-${Date.now()}-${counter}`;
    retakes.set(id, onDone);
    return id;
}

export function finishRetake(id: string | undefined, scan: FuelScan | null): void {
    if (!id) return;
    const done = retakes.get(id);
    retakes.delete(id);
    if (scan && done) done(scan);
}

/* -- A removal, waiting for its Undo to run out. -------------------------------- */

export const UNDO_MS = 6000;

interface Pending {
    report: FuelReportRecord;
    run: () => void;
    timer: ReturnType<typeof setTimeout>;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

/** Takes a fill-up out of the log now and sends its removal in six seconds, unless undone. */
export function scheduleRemoval(report: FuelReportRecord, run: () => void): void {
    // One at a time: an earlier one still waiting is sent now.
    if (pending) {
        clearTimeout(pending.timer);
        pending.run();
    }
    const timer = setTimeout(() => {
        const was = pending;
        pending = null;
        notify();
        was?.run();
    }, UNDO_MS);
    pending = { report, run, timer };
    notify();
}

/** Undo: the fill-up comes back, and nothing is sent. */
export function undoRemoval(): void {
    if (!pending) return;
    clearTimeout(pending.timer);
    pending = null;
    notify();
}

export function usePendingRemoval(): FuelReportRecord | null {
    return useSyncExternalStore(
        (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
        },
        () => pending?.report ?? null
    );
}
