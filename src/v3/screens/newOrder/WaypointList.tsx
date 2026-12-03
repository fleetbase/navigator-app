/**
 * The Waypoints step's list (s222): the pickup first (green P), anything between numbered
 * in the order's colour, the last drop-off red D, each with a handle to drag it to a new
 * place. Holding the handle lifts the row; letting go drops it where it is. Screen
 * readers get "Move up" / "Move down" instead.
 */
import { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, type LayoutChangeEvent } from 'react-native';
import { XStack, YStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { Grip, Marker, type MarkerKind } from './parts';
import { hasCustomer, roleOf, type DraftPlace } from './model';

type T = (key: string, options?: Record<string, unknown>) => string;

const GAP = 8;

export function WaypointList({ waypoints, onMove, onOpen, onDragging, t }: { waypoints: (DraftPlace | null)[]; onMove: (from: number, to: number) => void; onOpen: (index: number) => void; onDragging?: (on: boolean) => void; t: T }) {
    const [pitch, setPitch] = useState(74);
    const [dragging, setDragging] = useState<number | null>(null);
    const dy = useRef(new Animated.Value(0)).current;
    const last = waypoints.length - 1;

    const onRowLayout = (e: LayoutChangeEvent) => {
        const h = e.nativeEvent.layout.height;
        if (h > 0 && Math.abs(h + GAP - pitch) > 1) setPitch(h + GAP);
    };

    return (
        <YStack gap={GAP} accessibilityRole="list">
            {waypoints.map((place, index) => (
                <Row
                    key={index}
                    index={index}
                    place={place}
                    kind={index === 0 ? 'pickup' : index === last ? 'dropoff' : 'between'}
                    collects={roleOf(waypoints, index) === 'pickup'}
                    isLast={index === last}
                    count={waypoints.length}
                    pitch={pitch}
                    dy={dy}
                    dragging={dragging === index}
                    onDragStart={() => {
                        setDragging(index);
                        onDragging?.(true);
                    }}
                    onDragEnd={(moved) => {
                        setDragging(null);
                        onDragging?.(false);
                        dy.setValue(0);
                        const to = Math.max(0, Math.min(last, index + moved));
                        if (to !== index) onMove(index, to);
                    }}
                    onMove={onMove}
                    onOpen={() => onOpen(index)}
                    onLayout={index === 0 ? onRowLayout : undefined}
                    t={t}
                />
            ))}
        </YStack>
    );
}

function Row({
    index,
    place,
    kind,
    collects,
    isLast,
    count,
    pitch,
    dy,
    dragging,
    onDragStart,
    onDragEnd,
    onMove,
    onOpen,
    onLayout,
    t,
}: {
    index: number;
    place: DraftPlace | null;
    kind: MarkerKind;
    /** A waypoint between the first and last that collects rather than delivers. */
    collects: boolean;
    isLast: boolean;
    count: number;
    pitch: number;
    dy: Animated.Value;
    dragging: boolean;
    onDragStart: () => void;
    onDragEnd: (moved: number) => void;
    onMove: (from: number, to: number) => void;
    onOpen: () => void;
    onLayout?: (e: LayoutChangeEvent) => void;
    t: T;
}) {
    const theme = useTheme();
    const latest = useRef({ pitch, onDragStart, onDragEnd });
    latest.current = { pitch, onDragStart, onDragEnd };

    const responder = useMemo(
        () =>
            PanResponder.create({
                onStartShouldSetPanResponder: () => true,
                onMoveShouldSetPanResponder: () => true,
                onPanResponderTerminationRequest: () => false,
                onPanResponderGrant: () => latest.current.onDragStart(),
                onPanResponderMove: (_, g) => dy.setValue(g.dy),
                onPanResponderRelease: (_, g) => latest.current.onDragEnd(Math.round(g.dy / latest.current.pitch)),
                onPanResponderTerminate: () => latest.current.onDragEnd(0),
            }),
        [dy]
    );

    const role = kind === 'pickup' || collects ? t('newOrder.waypoints.pickup') : isLast ? (count > 2 ? t('newOrder.waypoints.dropoffLast') : t('newOrder.waypoints.dropoff')) : t('newOrder.waypoints.dropoff');
    const roleColor = kind === 'pickup' || collects ? '$successText' : kind === 'dropoff' ? '$dangerText' : '$textSecondary';
    const title = place ? (place.name ?? place.address ?? `${place.latitude.toFixed(5)}, ${place.longitude.toFixed(5)}`) : kind === 'pickup' ? t('newOrder.waypoints.choosePickup') : t('newOrder.waypoints.chooseDropoff');
    const line = place ? [place.name ? place.address : null, place.source === 'here' ? t('newOrder.place.youAreHere') : null, place.customer && hasCustomer(place.customer) ? place.customer.name || place.customer.phone : null].filter(Boolean).join(' · ') : t('newOrder.waypoints.tapToChoose');
    const name = place?.name ?? place?.address ?? role;

    return (
        <Animated.View style={dragging ? { transform: [{ translateY: dy }], zIndex: 10, elevation: 6 } : undefined} onLayout={onLayout}>
            <XStack
                alignItems="center"
                gap={10}
                paddingVertical={10}
                paddingLeft={12}
                paddingRight={4}
                borderRadius={16}
                backgroundColor={dragging ? '$surfaceRaised' : '$surface'}
                borderWidth={1}
                borderColor={dragging ? '$primary' : '$border'}
                accessibilityRole="none"
                testID={`new-order-waypoint-${index}`}
            >
                <XStack flex={1} minWidth={0} alignItems="center" gap={10} onPress={onOpen} pressStyle={{ opacity: 0.7 }} accessibilityRole="button" accessibilityLabel={`${role}. ${title}. ${line}`}>
                    <Marker kind={kind} number={index} />
                    <YStack flex={1} minWidth={0} gap={1}>
                        <Body fontSize={12} lineHeight={16} fontWeight="800" letterSpacing={0.7} color={roleColor as never}>
                            {role.toUpperCase()}
                        </Body>
                        <Body fontSize={15} lineHeight={20} fontWeight="800" numberOfLines={1} color={place ? '$textPrimary' : '$textMuted'}>
                            {title}
                        </Body>
                        {line ? (
                            <Body fontSize={12} lineHeight={16} tone="secondary" numberOfLines={1}>
                                {line}
                            </Body>
                        ) : null}
                    </YStack>
                </XStack>
                <YStack
                    width={36}
                    height={44}
                    alignItems="center"
                    justifyContent="center"
                    flexShrink={0}
                    {...responder.panHandlers}
                    accessible
                    accessibilityRole="adjustable"
                    accessibilityLabel={t('newOrder.waypoints.move', { name })}
                    accessibilityActions={[
                        { name: 'increment', label: t('newOrder.waypoints.moveDown') },
                        { name: 'decrement', label: t('newOrder.waypoints.moveUp') },
                    ]}
                    onAccessibilityAction={(e: { nativeEvent: { actionName: string } }) => {
                        if (e.nativeEvent.actionName === 'increment' && index < count - 1) onMove(index, index + 1);
                        if (e.nativeEvent.actionName === 'decrement' && index > 0) onMove(index, index - 1);
                    }}
                    testID={`new-order-waypoint-handle-${index}`}
                >
                    <Grip color={theme.textMuted?.val as string} />
                </YStack>
            </XStack>
        </Animated.View>
    );
}

export default WaypointList;
