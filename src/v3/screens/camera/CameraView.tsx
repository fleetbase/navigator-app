/**
 * The live picture behind the photo camera, and the shot it takes.
 *
 * This is the one file of the photo camera that talks to
 * `react-native-vision-camera`, so it is loaded only when the camera is opened
 * (PhotoCamera requires it lazily): VisionCamera initialises its native module
 * at import time, and a screen that merely routes to the camera should not pay
 * for one (see ProofCaptureScreen). The web build has its own, cameraless,
 * `CameraView.web.tsx`.
 *
 * The permission and the camera's start are handled as the scanner handles
 * them (components/QrCodeScanner): asked only when the phone has not already
 * said yes, looked at again on the way back from Settings, the camera mounted
 * only once it is allowed, running only while its screen is in front and the
 * app in the foreground (`useCameraActive`), and a camera that has not said it
 * is running a few seconds after it is in front is reported as stalled.
 *
 * A shot is resized before it is kept: 1600 on its long side, JPEG at 70, the
 * size the inspection photos have always been sent at. It comes back as bare
 * base64, which is what both proof and an inspection send: a string the
 * mutation queue can hold until there is signal, not a file to read again.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
import ImageResizer from '@bam.tech/react-native-image-resizer';
import RNFS from 'react-native-fs';
import { useCameraActive } from '../../../hooks/use-camera-active';

export type CameraState = 'starting' | 'ready' | 'stalled' | 'denied' | 'unavailable';

export interface CameraViewHandle {
    /** Takes a photo: bare base64 of the resized JPEG, or null when none could be taken. */
    capture(): Promise<string | null>;
    /**
     * A quick, small picture of what the camera sees now, as a file path, for
     * reading text from while the camera stays live (the fuel receipt). Needs
     * `snapshots`. Null when none could be taken. The caller deletes the file.
     */
    snapshot(): Promise<string | null>;
}

export interface CameraViewProps {
    torch: boolean;
    /** 1 or 2: the "1×" / "2×" button. */
    zoom: 1 | 2;
    onState?: (state: CameraState, detail?: string) => void;
    /** What this camera can do: a light, and a zoom of twice its normal view. */
    onCapabilities?: (capabilities: { torch: boolean; zoom2: boolean }) => void;
    /** Snapshots can be taken (iOS takes them from the video pipeline, so it is turned on). */
    snapshots?: boolean;
}

/** How long the camera is given to start, once it is in front, before it is said to have stalled. */
const START_MS = 3000;
/** The long side of a kept photo, and its JPEG quality. */
const PHOTO_SIZE = 1600;
const PHOTO_QUALITY = 70;

type Permission = 'unknown' | 'granted' | 'denied';

// vision-camera 4 answers 'granted'; 'authorized' was the word before it.
const permissionOf = (status: unknown): Permission => (status === 'granted' || status === 'authorized' ? 'granted' : status === 'not-determined' ? 'unknown' : 'denied');

const permissionNow = (): Permission => {
    try {
        return permissionOf(Camera.getCameraPermissionStatus());
    } catch {
        return 'unknown';
    }
};

const asFileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);
const asPath = (uri: string) => (uri.startsWith('file://') ? uri.slice('file://'.length) : uri);

/** A photo file, resized and read as bare base64. The original is read as it is when it cannot be resized. */
async function keepablePhoto(path: string): Promise<string | null> {
    let file = path;
    try {
        const resized = await ImageResizer.createResizedImage(asFileUri(path), PHOTO_SIZE, PHOTO_SIZE, 'JPEG', PHOTO_QUALITY, 0, undefined, false, { mode: 'contain', onlyScaleDown: true });
        file = resized.path ?? asPath(resized.uri);
    } catch (error) {
        console.warn('[camera] could not resize the photo, keeping it as taken:', error);
    }
    try {
        // Line breaks are taken out: the server decodes the base64 strictly.
        const base64 = (await RNFS.readFile(asPath(file), 'base64')).replace(/\s+/g, '');
        return base64 || null;
    } catch (error) {
        console.warn('[camera] could not read the photo:', error);
        return null;
    }
}

export const CameraView = forwardRef<CameraViewHandle, CameraViewProps>(function CameraView({ torch, zoom, onState, onCapabilities, snapshots }, ref) {
    const device = useCameraDevice('back');
    const camera = useRef<Camera>(null);
    const [permission, setPermission] = useState<Permission>(permissionNow);
    const live = useCameraActive();
    const [started, setStarted] = useState(false);
    const startedRef = useRef(false);
    const [stalled, setStalled] = useState<{ detail?: string } | null>(null);
    const markStarted = useCallback(() => {
        startedRef.current = true;
        setStarted(true);
        setStalled(null);
    }, []);
    const markStopped = useCallback(() => {
        startedRef.current = false;
        setStarted(false);
    }, []);

    useEffect(() => {
        let alive = true;
        (async () => {
            if (permissionNow() === 'granted') {
                if (alive) setPermission('granted');
                return;
            }
            try {
                const status = await Camera.requestCameraPermission();
                if (alive) setPermission(permissionOf(status));
            } catch {
                if (alive) setPermission('denied');
            }
        })();
        // Back from the phone's Settings, where the driver may just have allowed the camera.
        const subscription = AppState.addEventListener('change', (next) => {
            if (next !== 'active') return;
            try {
                const status = permissionOf(Camera.getCameraPermissionStatus());
                if (alive && status !== 'unknown') setPermission(status);
            } catch {
                // Left as it was.
            }
        });
        return () => {
            alive = false;
            subscription.remove();
        };
    }, []);

    const hasDevice = !!device;
    const awaited = hasDevice && permission !== 'denied';
    const state: CameraState = permission === 'denied' ? 'denied' : !hasDevice ? 'unavailable' : started ? 'ready' : stalled ? 'stalled' : 'starting';
    const detail = stalled?.detail;

    // In front, allowed, and still not running after a few seconds: stalled. Not counted out of sight.
    useEffect(() => {
        if (!live) {
            setStalled(null);
            return undefined;
        }
        if (!awaited || started) return undefined;
        const timer = setTimeout(() => {
            if (!startedRef.current) setStalled((was) => was ?? {});
        }, START_MS);
        return () => clearTimeout(timer);
    }, [live, awaited, started]);

    const onStateRef = useRef(onState);
    onStateRef.current = onState;
    const onCapabilitiesRef = useRef(onCapabilities);
    onCapabilitiesRef.current = onCapabilities;

    useEffect(() => {
        onStateRef.current?.(state, state === 'stalled' ? detail : undefined);
    }, [state, detail]);

    const neutral = device?.neutralZoom ?? 1;
    const maxZoom = device?.maxZoom ?? 1;
    const hasTorch = !!device?.hasTorch && permission !== 'denied';
    const zoom2 = maxZoom >= neutral * 2;
    useEffect(() => {
        onCapabilitiesRef.current?.({ torch: hasTorch, zoom2 });
    }, [hasTorch, zoom2]);

    useImperativeHandle(
        ref,
        () => ({
            capture: async () => {
                if (!camera.current) return null;
                try {
                    const photo = await camera.current.takePhoto({ flash: 'off' });
                    return await keepablePhoto(photo.path);
                } catch (error) {
                    console.warn('[camera] could not take the photo:', error);
                    return null;
                }
            },
            snapshot: async () => {
                if (!camera.current || !snapshots || !startedRef.current) return null;
                try {
                    const shot = await camera.current.takeSnapshot({ quality: 70 });
                    return shot?.path ?? null;
                } catch {
                    // Not ready yet, or busy: the next one is a moment away.
                    return null;
                }
            },
        }),
        [snapshots]
    );

    if (!device || permission !== 'granted') {
        // Nothing to show yet, or at all: the host says why in its own words.
        return <View style={{ flex: 1, backgroundColor: '#000000' }} />;
    }

    return (
        <View style={{ flex: 1, backgroundColor: '#000000' }}>
            <Camera
                ref={camera}
                // Written out: the style sheet's absolute-fill object no longer exists in this React Native.
                style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
                device={device}
                isActive={live}
                photo
                video={!!snapshots}
                photoQualityBalance="balanced"
                zoom={zoom === 2 && zoom2 ? neutral * 2 : neutral}
                torch={live && torch && hasTorch ? 'on' : 'off'}
                onStarted={markStarted}
                onPreviewStarted={markStarted}
                onStopped={markStopped}
                onError={(error) => {
                    console.warn(`[camera] camera error: ${error?.code ?? 'unknown'}: ${error?.message ?? ''}`);
                    if (!startedRef.current) setStalled({ detail: error?.code ? String(error.code) : undefined });
                }}
            />
        </View>
    );
});

export default CameraView;
