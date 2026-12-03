/**
 * The documents an organisation asks of its drivers.
 *
 *   - `GET  drivers/{id}/documents` lists each one and where the driver's copy stands;
 *   - `POST drivers/{id}/documents` sends, or sends again, the file for one of them.
 *
 * The organisation approves each document or sends it back with a reason. A
 * driver who signed themselves up cannot go online until all are approved.
 * Sending is never queued: a document that lands hours later, after the driver
 * thought it had gone, is worse than being told there is no signal.
 */
import { useCallback, useEffect, useState } from 'react';
import { useFleetbase, isQueuedAck } from '../api';
import type { ApiError } from '../api/NavigatorAdapter';
import { cachedGet, peekCache, putCache } from './responseCache';
import { useDocumentsRefresh } from '../realtime/driverSignals';

export type DocumentStatus = 'missing' | 'submitted' | 'approved' | 'rejected';

export interface DriverDocument {
    key: string;
    name: string;
    status: DocumentStatus;
    /** Why it was sent back. */
    note?: string | null;
    submitted_at?: string | null;
    reviewed_at?: string | null;
    file?: { id: string; url?: string | null; content_type?: string | null; original_filename?: string | null } | null;
}

export interface DocumentsSummary {
    /** `none` nothing asked · `needed` something to send · `in_review` waiting on the organisation · `approved`. */
    state: 'none' | 'needed' | 'in_review' | 'approved';
    required: number;
    approved: number;
    submitted: number;
    rejected: number;
    missing: number;
    complete: boolean;
    /** The driver cannot go online until the documents are approved. */
    held: boolean;
}

interface Payload {
    documents?: DriverDocument[];
    summary?: DocumentsSummary;
}

export type SendDocumentOutcome = { kind: 'sent' } | { kind: 'needs-connection' } | { kind: 'failed'; message?: string };

const unwrap = (raw: unknown): Payload => ((raw as { data?: unknown })?.data ?? raw ?? {}) as Payload;

const documentsPath = (driverId: string) => `drivers/${driverId}/documents`;

/** The documents as last read, for the screen to open on. */
function keptPayload(driverId?: string | null): Payload | undefined {
    const raw = driverId ? peekCache(documentsPath(driverId)) : undefined;
    return raw === undefined ? undefined : unwrap(raw);
}

/**
 * The content type a document is sent as, in the standard spelling. iOS's photo
 * picker reports a resized JPEG as `image/jpg`, which the server (rightly)
 * doesn't know, so a real photo came back "Send a photo or a PDF".
 */
const CONTENT_TYPE_ALIASES: Record<string, string> = {
    'image/jpg': 'image/jpeg',
    'image/pjpeg': 'image/jpeg',
    'image/heif': 'image/heic',
    'image/x-png': 'image/png',
};
const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heic', webp: 'image/webp', pdf: 'application/pdf' };

export function documentContentType(contentType?: string | null, fileName?: string | null): string {
    const type = (contentType ?? '').trim().toLowerCase();
    if (type && type !== 'application/octet-stream') return CONTENT_TYPE_ALIASES[type] ?? type;
    const extension = (fileName ?? '').split('.').pop()?.toLowerCase() ?? '';
    return CONTENT_TYPE_BY_EXTENSION[extension] ?? 'image/jpeg';
}

export function useDriverDocuments(driverId?: string | null, reloadToken?: unknown) {
    const { adapter } = useFleetbase();
    // Seeded from the last answer: the list and the account screen's summary line show at once, and the load below refreshes them.
    const [documents, setDocuments] = useState<DriverDocument[] | null>(() => {
        const kept = keptPayload(driverId)?.documents;
        return Array.isArray(kept) ? kept : null;
    });
    const [summary, setSummary] = useState<DocumentsSummary | null>(() => keptPayload(driverId)?.summary ?? null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(false);
    const [sending, setSending] = useState<string | null>(null);

    const apply = useCallback((payload: Payload) => {
        if (Array.isArray(payload.documents)) setDocuments(payload.documents);
        if (payload.summary) setSummary(payload.summary);
    }, []);

    const reload = useCallback(async () => {
        if (!driverId) return;
        setIsLoading(true);
        try {
            apply(unwrap(await cachedGet(adapter, documentsPath(driverId))));
            setError(false);
        } catch {
            setError(true);
        } finally {
            setIsLoading(false);
        }
    }, [adapter, apply, driverId]);

    // A review from dispatch (socket or push) is asked about at once, not at the next visit.
    const reviewed = useDocumentsRefresh();
    useEffect(() => {
        void reload();
    }, [reload, reloadToken, reviewed]);

    const send = useCallback(
        async (documentKey: string, file: { base64: string; contentType?: string; fileName?: string }): Promise<SendDocumentOutcome> => {
            if (!driverId) return { kind: 'failed' };
            setSending(documentKey);
            try {
                const result = await adapter.post(`drivers/${driverId}/documents`, {
                    document: documentKey,
                    data: file.base64,
                    content_type: documentContentType(file.contentType, file.fileName),
                    file_name: file.fileName,
                });
                if (isQueuedAck(result)) return { kind: 'needs-connection' };
                const payload = unwrap(result);
                apply(payload);
                // The answer is the whole list again; kept, so the screen reopens on the document as sent.
                if (Array.isArray(payload.documents)) putCache(documentsPath(driverId), undefined, result);
                return { kind: 'sent' };
            } catch (err) {
                if ((err as ApiError).isTransport) {
                    // The answer may be what was lost, not the file: ask whether it arrived before saying it didn't.
                    try {
                        const payload = unwrap(await adapter.get(documentsPath(driverId)));
                        apply(payload);
                        const now = (payload.documents ?? []).find((d) => d.key === documentKey);
                        if (now?.status === 'submitted' && now.submitted_at && Date.now() - new Date(now.submitted_at).getTime() < 10 * 60_000) return { kind: 'sent' };
                    } catch {
                        // Really no way through: say so below.
                    }
                    return { kind: 'needs-connection' };
                }
                return { kind: 'failed', message: (err as Error)?.message };
            } finally {
                setSending(null);
            }
        },
        [adapter, apply, driverId]
    );

    return { documents, summary, isLoading, error, sending, reload, send };
}

export default useDriverDocuments;
