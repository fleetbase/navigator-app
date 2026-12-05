/**
 * The hosted preview (see hosted.web.ts). Native builds never run as one.
 */
export type HostedPreview = {
    branding?: Record<string, unknown>;
    logo?: string;
};

export const hostedPreview: HostedPreview | null = null;
