/**
 * Share live tracking (design section AO, s196 + s197): the customer's tracking
 * link for an order, whether it was sent and opened, and whether the customer is
 * watching now.
 *
 *   GET  v1/orders/{id}/tracking-link
 *   POST v1/orders/{id}/tracking-link  { channel: sms | email | text | whatsapp | share }
 *
 * sms / email are sent by the server ("Send again"); text, whatsapp and share are
 * the driver's own apps, recorded so the history says so. "Watching" is the
 * tracking page having been looked at by the customer in the last minute (the
 * page polls every 20 s while open); the first open also arrives on the driver's
 * channel as `order.tracking_opened`, which bumps the live-refresh signal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFleetbase } from '../api';
import { useLiveRefresh } from '../realtime/liveRefresh';

export type ShareChannel = 'sms' | 'email' | 'text' | 'whatsapp' | 'share';

export interface TrackingHistoryEntry {
    type: 'opened' | 'sent';
    at: string;
    channel: ShareChannel | null;
    by: 'auto' | 'driver' | null;
}

export interface TrackingLink {
    url: string;
    expiresAt: string | null;
    message: string;
    customer: { firstName: string | null; canSms: boolean; canEmail: boolean };
    autoSend: boolean;
    openedAt: string | null;
    lastViewedAt: string | null;
    watching: boolean;
    history: TrackingHistoryEntry[];
}

function parse(raw: unknown): TrackingLink | null {
    const body = ((raw as { data?: unknown })?.data ?? raw) as Record<string, any> | null;
    if (!body || typeof body.url !== 'string' || !body.url) return null;
    const customer = (body.customer ?? {}) as Record<string, unknown>;
    return {
        url: body.url,
        expiresAt: typeof body.expires_at === 'string' ? body.expires_at : null,
        message: typeof body.message === 'string' && body.message ? body.message : body.url,
        customer: { firstName: typeof customer.first_name === 'string' && customer.first_name ? customer.first_name : null, canSms: customer.can_sms === true, canEmail: customer.can_email === true },
        autoSend: body.auto_send === true,
        openedAt: typeof body.opened_at === 'string' ? body.opened_at : null,
        lastViewedAt: typeof body.last_viewed_at === 'string' ? body.last_viewed_at : null,
        watching: body.watching === true,
        history: Array.isArray(body.history)
            ? body.history
                  .filter((entry: any) => entry && typeof entry.at === 'string' && (entry.type === 'opened' || entry.type === 'sent'))
                  .map((entry: any) => ({ type: entry.type, at: entry.at, channel: entry.channel ?? null, by: entry.by ?? null }))
            : [],
    };
}

/** While Home shows it, the line is kept current: "watching" changes within a minute. */
const POLL_MS = 30_000;

const memory = new Map<string, TrackingLink>();

export function useTrackingLink(orderId?: string, enabled = true) {
    const { adapter } = useFleetbase();
    const [link, setLink] = useState<TrackingLink | null>(orderId ? (memory.get(orderId) ?? null) : null);
    const [failed, setFailed] = useState(false);
    const live = useLiveRefresh();
    const orderRef = useRef(orderId);
    orderRef.current = orderId;

    const load = useCallback(async () => {
        if (!orderId) return;
        try {
            const next = parse(await adapter.get(`orders/${orderId}/tracking-link`));
            if (orderRef.current !== orderId) return;
            setFailed(!next);
            if (next) {
                memory.set(orderId, next);
                setLink(next);
            }
        } catch {
            if (orderRef.current === orderId) setFailed(true);
        }
    }, [adapter, orderId]);

    useEffect(() => {
        setLink(orderId ? (memory.get(orderId) ?? null) : null);
    }, [orderId]);

    useEffect(() => {
        if (!enabled || !orderId) return;
        void load();
        const timer = setInterval(() => void load(), POLL_MS);
        return () => clearInterval(timer);
    }, [enabled, orderId, load, live]);

    /** Records (or, for sms / email, sends) a share; resolves with the server's message on refusal. */
    const record = useCallback(
        async (channel: ShareChannel): Promise<{ ok: true } | { ok: false; message: string }> => {
            if (!orderId) return { ok: false, message: '' };
            try {
                const next = parse(await adapter.post(`orders/${orderId}/tracking-link`, { channel }));
                if (next) {
                    memory.set(orderId, next);
                    setLink(next);
                }
                return { ok: true };
            } catch (error) {
                return { ok: false, message: (error as Error)?.message ?? '' };
            }
        },
        [adapter, orderId]
    );

    return { link, failed, reload: load, record };
}
