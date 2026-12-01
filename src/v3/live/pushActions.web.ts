/** The web build has no notification buttons and no Live Activity to answer from: everything here does nothing. */
export type { PushActionInput } from './pushActions';

export function bindActionSession(): void {}
export function forgetActionSession(): void {}
export function setActionPosition(): void {}
export function registerActionCategories(): void {}
export function postArrivalQuestion(): void {}
export function setOpenWaypointHandler(): void {}
export async function performPushAction(): Promise<void> {}
export async function arrive(): Promise<'failed'> {
    return 'failed';
}
export async function runPushActionTask(): Promise<void> {}
export async function drainBufferedActions(): Promise<void> {}
export function clearArrivalQuestion(): void {}
