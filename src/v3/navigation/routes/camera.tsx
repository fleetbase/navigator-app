/**
 * The photo camera as a screen (screens/camera/PhotoCamera), for whatever
 * opened it with `openPhotoCamera` (screens/camera/session): an inspection's
 * problem and its photo fields. Registered in the Jobs and Account stacks,
 * beside the inspection screens, since `navigate` resolves within the stack.
 *
 * Full screen: the camera runs under the status bar (the shell gives up its
 * padding while it is in front), there is no tab bar past a stack's first
 * screen, and the swipe back is off (the close button is the way out).
 */
import { useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useShell } from '../DriverShell';
import { PhotoCamera } from '../../screens/camera/PhotoCamera';
import { endPhotoCameraSession, photoCameraSession } from '../../screens/camera/session';
import type { Nav } from '../session';

export function PhotoCameraRoute({ route, navigation }: { route: { params?: { session?: string } }; navigation: Nav }) {
    const id = route.params?.session;
    const session = photoCameraSession(id);
    const { setBleedTop } = useShell();
    useFocusEffect(
        useCallback(() => {
            setBleedTop(true);
            return () => setBleedTop(false);
        }, [setBleedTop])
    );

    // Once: a camera is closed by one button only, whichever it is.
    const closed = useRef(false);
    const finish = useCallback(
        (hand: () => void) => {
            if (closed.current) return;
            closed.current = true;
            hand();
            endPhotoCameraSession(id);
            navigation.goBack();
        },
        [id, navigation]
    );

    // Nothing to take photos for (the app was restarted with the camera open): straight back.
    useEffect(() => {
        if (!session && !closed.current) {
            closed.current = true;
            navigation.goBack();
        }
    }, [session, navigation]);

    // Left some other way (Android's back): the session is done with, and its photos are not used.
    useEffect(
        () => () => {
            if (!closed.current) session?.onCancel?.([]);
            endPhotoCameraSession(id);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        []
    );

    if (!session) return null;
    return <PhotoCamera {...session.options} onDone={(photos) => finish(() => session.onDone(photos))} onCancel={(photos) => finish(() => session.onCancel?.(photos))} />;
}

export default PhotoCameraRoute;
