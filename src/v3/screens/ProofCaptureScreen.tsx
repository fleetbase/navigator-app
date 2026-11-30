/**
 * Proof of delivery capture — R1 s08/s19, the dynamic half.
 *
 * The design draws a fixed ARRIVE → SCAN → PHOTO → SIGN → DONE sequence. Real
 * flows do not work that way: each activity in an order config declares its own
 * `require_pod` and `pod_method`, so what a driver is asked for depends on the
 * step they are advancing into, and a config may ask for nothing at all. This
 * renders the method the config named, and nothing else.
 *
 * Each method is a screen of its own, edge to edge: scanning
 * (screens/proof/ProofScan) and photos (screens/proof/ProofPhoto) are the
 * camera, signing (screens/proof/ProofSignature) is the pad. The pad is drawn
 * by the app, so it is the one that works in a simulator; a simulator has no
 * camera, so the photo camera offers its library there — worth knowing when
 * reading any verification claim about this screen.
 *
 * Capture happens **before** the activity update, never after, so a driver is
 * never left holding an order marked delivered with no proof attached to it.
 */
import { proofMethodOf, type ProofMethod, type ProofOutcome } from '../data/useProofCapture';
import { ProofScan } from './proof/ProofScan';
import { ProofSignature } from './proof/ProofSignature';
import { ProofPhoto } from './proof/ProofPhoto';

/** One array for "no list", so the items are not rebuilt on every render. */
const NO_EXPECTED: string[] = [];

export interface ProofCaptureScreenProps {
    orderId: string;
    /** The activity being advanced into — it is the one demanding proof. */
    activityCode: string;
    activityLabel: string;
    podMethod?: string | null;
    /** Tracking numbers the scan is checked against, when the order has them. */
    expected?: string[];
    /** Proof for one entity rather than the whole order. */
    subjectId?: string;
    /** The shell's strip about signal and syncing is showing over the top of the screen (the scan and signature screens make room for it). */
    stripShowing?: boolean;
    onCaptured?: (outcome: ProofOutcome) => void;
    onCancel?: () => void;
}

export function ProofCaptureScreen({
    orderId,
    activityCode,
    activityLabel,
    podMethod,
    expected = NO_EXPECTED,
    subjectId,
    stripShowing,
    onCaptured,
    onCancel,
}: ProofCaptureScreenProps) {
    const method: ProofMethod = proofMethodOf(podMethod);

    /*
     * Scanning is its own screen: the camera edge to edge, with its own close
     * button, its drawer and its states (screens/proof/ProofScan).
     */
    if (method === 'scan') {
        return (
            <ProofScan
                orderId={orderId}
                activityCode={activityCode}
                activityLabel={activityLabel}
                expected={expected}
                subjectId={subjectId}
                stripShowing={stripShowing}
                onCaptured={onCaptured}
                onCancel={onCancel}
            />
        );
    }

    /*
     * Signing is its own screen too: the pad edge to edge, upright or with the
     * phone on its side, with its own close button and its states
     * (screens/proof/ProofSignature).
     */
    if (method === 'signature') {
        return (
            <ProofSignature
                orderId={orderId}
                activityCode={activityCode}
                activityLabel={activityLabel}
                expected={expected}
                subjectId={subjectId}
                stripShowing={stripShowing}
                onCaptured={onCaptured}
                onCancel={onCancel}
            />
        );
    }

    /*
     * Photos are the camera too, with a tray of the shots taken, kept on the
     * phone as they are taken (screens/proof/ProofPhoto).
     */
    return <ProofPhoto orderId={orderId} activityCode={activityCode} activityLabel={activityLabel} subjectId={subjectId} stripShowing={stripShowing} onCaptured={onCaptured} onCancel={onCancel} />;
}

export default ProofCaptureScreen;
