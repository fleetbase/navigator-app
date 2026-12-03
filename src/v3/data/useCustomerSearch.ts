/**
 * The organisation's customers a driver may pick for a new order
 * (GET v1/navigator/customers/search): name, phone and email only. With no text,
 * the driver's own recent customers. Closed (403) when drivers may not create orders:
 * the app then offers a new customer only.
 */
import { useEffect, useRef, useState } from 'react';
import { useFleetbase } from '../api';

export interface CustomerHit {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    kind: 'contact' | 'vendor';
}

export function useCustomerSearch(query: string, enabled = true) {
    const { adapter } = useFleetbase();
    const [customers, setCustomers] = useState<CustomerHit[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [failed, setFailed] = useState(false);
    const seq = useRef(0);
    const text = query.trim();

    useEffect(() => {
        if (!enabled) {
            seq.current++;
            setCustomers([]);
            setIsSearching(false);
            return undefined;
        }
        const mine = ++seq.current;
        setIsSearching(true);
        setFailed(false);
        const timer = setTimeout(
            () => {
                (adapter as unknown as { get: (path: string, params?: Record<string, unknown>) => Promise<unknown> })
                    .get('navigator/customers/search', { query: text, limit: 6 })
                    .then((raw) => {
                        if (mine !== seq.current) return;
                        const rows = ((raw as { data?: unknown })?.data ?? raw) as unknown;
                        setCustomers(
                            (Array.isArray(rows) ? rows : [])
                                .map((row) => row as Record<string, unknown>)
                                .filter((row) => typeof row.id === 'string' && typeof row.name === 'string')
                                .map((row) => ({ id: row.id as string, name: row.name as string, phone: typeof row.phone === 'string' ? row.phone : null, email: typeof row.email === 'string' ? row.email : null, kind: row.kind === 'vendor' ? ('vendor' as const) : ('contact' as const) }))
                        );
                    })
                    .catch(() => {
                        if (mine === seq.current) {
                            setCustomers([]);
                            setFailed(true);
                        }
                    })
                    .finally(() => {
                        if (mine === seq.current) setIsSearching(false);
                    });
            },
            text ? 250 : 0
        );
        return () => clearTimeout(timer);
    }, [adapter, enabled, text]);

    return { customers, isSearching, failed };
}
