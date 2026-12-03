/**
 * The web build has no camera of its own here: the photo camera says so ("No
 * camera found") and offers the library, which the browser opens as a file
 * picker. See CameraView.tsx for the phone.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';
import type { CameraViewHandle, CameraViewProps } from './CameraView';

export type { CameraState, CameraViewHandle, CameraViewProps } from './CameraView';

export const CameraView = forwardRef<CameraViewHandle, CameraViewProps>(function CameraView({ onState, onCapabilities }, ref) {
    const said = useRef({ onState, onCapabilities });
    said.current = { onState, onCapabilities };
    useEffect(() => {
        said.current.onState?.('unavailable');
        said.current.onCapabilities?.({ torch: false, zoom2: false });
    }, []);
    useImperativeHandle(ref, () => ({ capture: async () => null, snapshot: async () => null }), []);
    return <View style={{ flex: 1, backgroundColor: '#000000' }} />;
});

export default CameraView;
