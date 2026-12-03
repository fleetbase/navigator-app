/**
 * Proof by photo (design round 3: PhotoA "full-screen camera with a tray of
 * shots", and PhotoStates E and F).
 *
 * The camera is the screen (screens/camera/PhotoCamera). What this adds is
 * what the photos are proof for, and what becomes of them:
 *
 *   - the photos are kept on the phone as they are taken (data/heldPhotos),
 *     so closing the camera keeps them, as its close button says;
 *   - "Use 3 photos" sends them all in one request to `capture-photo`, as
 *     base64, which is what that endpoint takes (`photos: [base64…]`);
 *   - sent: the proof is recorded against the step, and back to the order,
 *     which completes the step;
 *   - no signal: the app keeps the request to send (the queue's answer); the
 *     proof is recorded as waiting, the driver is told calmly that the step is
 *     done on this phone, with the photos marked as waiting for signal, and is
 *     taken back to the order a moment later (or at a tap);
 *   - refused, or could not be sent or kept: the server's own reason, the
 *     photos still held, and "Try again" sends the same ones.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { XStack } from 'tamagui';
import { Body } from '../../ui/Text';
import { haptic } from '../../ui/haptics';
import { useTranslation } from '../../i18n/useTranslation';
import { useProofCapture, type ProofOutcome } from '../../data/useProofCapture';
import { recordProof } from '../../data/proofLedger';
import { clearHeldPhotos, heldPhotosFor, keepHeldPhotos } from '../../data/heldPhotos';
import { useOrder } from '../../data/useOrders';
import { payloadOf, trackingNumberOf } from '../../data/accessors';
import { orderStops } from '../../data/orderStops';
import { placeLines } from '../../data/placeText';
import { CamIcon, PhotoCamera, type PhotoCameraPhase } from '../camera/PhotoCamera';
import { MessageCard, Rise, type MessageLine } from './parts';

/** "Saved on this phone" is shown this long before going back to the order by itself (as on the scan and signature screens). */
const SAVED_MS = 4000;
/** How many photos one step's proof may carry. */
export const MAX_PROOF_PHOTOS = 5;

/** Why the photos did not go. `server` carries what the server said. */
type Problem = { kind: 'server'; message: string } | { kind: 'noSignal' } | { kind: 'unknown' };

export interface ProofPhotoProps {
    orderId: string;
    /** The activity being advanced into: it is the one asking for the photos. */
    activityCode: string;
    activityLabel: string;
    /** Proof for one entity rather than the whole order. */
    subjectId?: string;
    /** The shell's strip about signal and syncing floats under the top row. */
    stripShowing?: boolean;
    onCaptured?: (outcome: ProofOutcome) => void;
    onCancel?: () => void;
}

export function ProofPhoto({ orderId, activityCode, activityLabel, subjectId, stripShowing, onCaptured, onCancel }: ProofPhotoProps) {
    const { t } = useTranslation();
    const { capture, lastProofId, lastFailure } = useProofCapture(orderId);
    const order = useOrder(orderId || undefined);

    /* -- What the photos are proof for. ----------------------------------------------- */

    const payload = payloadOf(order);
    const stops = orderStops(payload);
    // The waypoint the order is at, when the order says; otherwise its drop-off, where proof is asked for.
    const stopIndex = (() => {
        const atCurrent = stops.findIndex((candidate) => !!candidate.id && candidate.id === payload.current_waypoint);
        if (atCurrent >= 0) return atCurrent;
        const dropoff = stops.findIndex((candidate) => candidate.type === 'dropoff');
        return dropoff >= 0 ? dropoff : stops.length - 1;
    })();
    const stop = stopIndex >= 0 ? stops[stopIndex] : undefined;
    const place = placeLines(stop as Record<string, unknown> | undefined).title;
    const eyebrow = [t('proof.scan.proofFor', { step: activityLabel }), stops.length > 1 && stopIndex >= 0 ? t('photoCamera.proof.waypoint', { index: stopIndex + 1, total: stops.length }) : null].filter(Boolean).join(' · ');

    /* -- The photos, and what came of sending them. ------------------------------------ */

    const initialPhotos = useMemo(() => heldPhotosFor(orderId, activityCode, subjectId), [orderId, activityCode, subjectId]);
    const [phase, setPhase] = useState<PhotoCameraPhase>('capturing');
    const [problem, setProblem] = useState<Problem | null>(null);
    const [sentCount, setSentCount] = useState(0);
    const busy = useRef(false);
    const alive = useRef(true);
    const left = useRef(false);
    const leavingWith = useRef<ProofOutcome | null>(null);
    const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            if (leaveTimer.current) clearTimeout(leaveTimer.current);
        };
    }, []);

    /** Back to the order, once. */
    const leave = useCallback(() => {
        if (left.current || !leavingWith.current) return;
        left.current = true;
        if (leaveTimer.current) clearTimeout(leaveTimer.current);
        onCaptured?.(leavingWith.current);
    }, [onCaptured]);

    const keep = useCallback((photos: string[]) => keepHeldPhotos(orderId, activityCode, photos, subjectId), [orderId, activityCode, subjectId]);

    const send = useCallback(
        async (photos: string[]) => {
            if (busy.current || leavingWith.current || !photos.length) return;
            busy.current = true;
            setProblem(null);
            setSentCount(photos.length);
            setPhase('sending');
            const outcome = await capture({ method: 'photo', photos }, subjectId);
            busy.current = false;
            if (outcome === 'failed') {
                if (!alive.current) return;
                const failure = lastFailure();
                setProblem(failure?.transport ? { kind: 'noSignal' } : failure?.message ? { kind: 'server', message: failure.message } : { kind: 'unknown' });
                setPhase('failed');
                haptic('rejected');
                return;
            }
            /*
             * Recorded against the activity it was captured for, so the order
             * screen completes the step on return instead of opening this screen
             * again. Whole-order proof only: a per-item capture does not satisfy
             * the activity.
             */
            if (!subjectId) recordProof(orderId, activityCode, { proofId: lastProofId(), queued: outcome === 'queued' });
            // Spent: sent, or held by the queue now.
            clearHeldPhotos(orderId, activityCode, subjectId);
            leavingWith.current = outcome;
            // Closed while it was sending: the proof stands, and there is no screen left to go back from.
            if (!alive.current) return;
            if (outcome === 'queued') {
                setPhase('saved');
                AccessibilityInfo.announceForAccessibility(`${t('photoCamera.proof.savedTitle', { count: photos.length })}. ${t('photoCamera.proof.savedBody', { count: photos.length })}`);
                leaveTimer.current = setTimeout(leave, SAVED_MS);
                return;
            }
            haptic('success');
            leave();
        },
        [capture, subjectId, lastFailure, lastProofId, orderId, activityCode, leave, t]
    );

    const onDone = useCallback(
        (photos: string[]) => {
            if (phase === 'saved') {
                leave();
                return;
            }
            void send(photos);
        },
        [phase, leave, send]
    );

    const close = useCallback(() => {
        // The proof is already recorded: closing is going back with it.
        if (leavingWith.current) leave();
        else onCancel?.();
    }, [leave, onCancel]);

    /* -- What the host says over the foot of the camera. -------------------------------- */

    let notice: ReactNode = null;
    if (phase === 'saved') {
        notice = (
            <Rise key="saved" from={80}>
                <MessageCard
                    tone="calm"
                    icon="noSignal"
                    title={t('photoCamera.proof.savedTitle', { count: sentCount })}
                    lines={[{ text: t('photoCamera.proof.savedBody', { count: sentCount }), look: 'bright' }]}
                    footer={
                        <XStack alignItems="center" gap={6} paddingTop={6}>
                            <CamIcon name="check" size={14} strokeWidth={3.4} color="#7BE0A8" />
                            <Body flexShrink={1} fontSize={14} lineHeight={19} fontWeight="700" color="#7BE0A8">
                                {t('photoCamera.proof.stepDone')}
                            </Body>
                        </XStack>
                    }
                    testID="proof-photo-saved"
                />
            </Rise>
        );
    } else if (phase === 'failed' && problem) {
        const lines: MessageLine[] = [];
        if (problem.kind === 'server') {
            // The server's own reason, as it gave it.
            lines.push({ text: t('photoCamera.proof.serverSaid'), look: 'soft' });
            lines.push({ text: t('photoCamera.proof.serverQuote', { reason: problem.message }), look: 'strong' });
        } else {
            lines.push({ text: t(`photoCamera.proof.failure.${problem.kind}`), look: 'bright' });
        }
        lines.push({ text: t('photoCamera.proof.kept', { count: sentCount }) });
        notice = (
            <Rise key="failed" from={80}>
                <MessageCard tone="danger" icon="alert" alert title={t('photoCamera.proof.failedTitle', { count: sentCount })} lines={lines} testID="proof-error" />
            </Rise>
        );
    }

    return (
        <PhotoCamera
            eyebrow={eyebrow}
            code={trackingNumberOf(order) || undefined}
            place={place}
            instruction={t('photoCamera.proof.instruction')}
            minimum={1}
            maximum={MAX_PROOF_PHOTOS}
            initialPhotos={initialPhotos}
            limitOf="step"
            closeLabel={t('photoCamera.proof.close')}
            savedOnPhone
            onChange={keep}
            onDone={onDone}
            onCancel={close}
            phase={phase}
            notice={notice}
            doneLabel={phase === 'saved' ? t('photoCamera.proof.continue') : phase === 'failed' ? t('photoCamera.proof.tryAgain') : undefined}
            doneIcon={phase === 'failed' ? 'retry' : undefined}
            stripShowing={stripShowing}
        />
    );
}

export default ProofPhoto;
