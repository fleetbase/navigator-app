/**
 * Opening the photo camera as a screen of its own, and getting its photos back.
 *
 * A route's params must stay plain data (the navigator may keep them, and
 * warns on a function), so what the camera is for and what to do with its
 * photos is left here, under an id, and the route is handed only the id. The
 * camera's route (navigation/routes/camera) takes the session, shows the
 * camera, hands the photos to it and goes back.
 *
 * A session is not kept on the phone: should the app be killed with the camera
 * open, there is no screen left to give the photos to, and the route simply
 * goes back.
 */
import type { PhotoCameraOptions } from './PhotoCamera';

export interface PhotoCameraSession {
    options: PhotoCameraOptions;
    onDone: (photos: string[]) => void;
    onCancel?: (photos: string[]) => void;
}

const sessions = new Map<string, PhotoCameraSession>();
let counter = 0;

/** The route name the camera is registered under, in the Jobs and Account stacks. */
export const PHOTO_CAMERA_ROUTE = 'PhotoCamera';

type Navigator = { navigate: (name: string, params?: object) => void };

/** Opens the camera over the current screen. `onDone` gets the photos once the driver uses them. */
export function openPhotoCamera(navigation: Navigator, session: PhotoCameraSession): void {
    counter += 1;
    const id = `camera-${Date.now()}-${counter}`;
    sessions.set(id, session);
    navigation.navigate(PHOTO_CAMERA_ROUTE, { session: id });
}

/** The session a route was opened for, if it is still here. */
export function photoCameraSession(id?: string): PhotoCameraSession | undefined {
    return id ? sessions.get(id) : undefined;
}

/** The camera is closed: its session is done with. */
export function endPhotoCameraSession(id?: string): void {
    if (id) sessions.delete(id);
}
