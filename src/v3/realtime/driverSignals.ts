/**
 * Things the server tells the driver about themselves rather than an order:
 * a message from dispatch (`driver.message` / `driver_message`) and a review
 * of one of their documents (`driver.document_reviewed`).
 *
 * Both can arrive by socket and by push, often both at once, so the signal
 * here is the one place they meet. Small stores read with
 * useSyncExternalStore, like liveRefresh.
 */
import { useSyncExternalStore } from 'react';

/* -- Messages from dispatch. ------------------------------------------------------------ */

export interface DispatchMessage {
    title?: string;
    body: string;
    /** Who sent it, when the server says. */
    sentBy?: string;
    /** The driver tapped the push: show the whole message now. */
    opened?: boolean;
    /** When it was heard; also tells one signal from the next. */
    at: number;
}

let latestMessage: DispatchMessage | null = null;
const messageListeners = new Set<() => void>();

export function noteDispatchMessage(message: Omit<DispatchMessage, 'at'>): void {
    if (!message.body && !message.title) return;
    // The same message by socket and by push, seconds apart: once, unless this one is the tap.
    const previous = latestMessage;
    if (previous && !message.opened && previous.body === message.body && previous.title === message.title && Date.now() - previous.at < 10_000) return;
    latestMessage = { ...message, at: Date.now() };
    for (const listener of messageListeners) listener();
}

function subscribeMessages(listener: () => void): () => void {
    messageListeners.add(listener);
    return () => {
        messageListeners.delete(listener);
    };
}

const readMessage = () => latestMessage;

export function useLatestDispatchMessage(): DispatchMessage | null {
    return useSyncExternalStore(subscribeMessages, readMessage, readMessage);
}

/* -- Document reviews. ------------------------------------------------------------------ */

let documentsRevision = 0;
const documentListeners = new Set<() => void>();

/** A document was approved or sent back: the documents list and the Me summary ask again. */
export function bumpDocumentsRefresh(): void {
    documentsRevision += 1;
    for (const listener of documentListeners) listener();
}

function subscribeDocuments(listener: () => void): () => void {
    documentListeners.add(listener);
    return () => {
        documentListeners.delete(listener);
    };
}

const readDocuments = () => documentsRevision;

export function useDocumentsRefresh(): number {
    return useSyncExternalStore(subscribeDocuments, readDocuments, readDocuments);
}
