/**
 * Jobs → Route, reordered by hand (route optimisation phase 2).
 *
 * There is no mockup for this: the rows are the Route view's own waypoint cards
 * (JobsSimpleRoute.dc.html, card option A), with what reordering adds:
 *
 *   - a grab handle at the right of each waypoint that can move; holding the card
 *     lifts it (a shadow, a primary border) and it follows the finger while the
 *     others make room. Done waypoints, the one the driver is at and locked ones
 *     keep their places, and say why (a lock, "You're here");
 *   - an order's points keep their order: a drop that puts a drop-off ahead of its
 *     pickup snaps back with a light tap and says which comes first;
 *   - swiping a waypoint left offers "Do this one next" (or "Unpin" on the one the
 *     driver pinned). A waypoint dispatch locked offers nothing;
 *   - "Move up" / "Move down" accessibility actions on every waypoint that can
 *     move, the same move without dragging.
 *   - a stop the driver added themselves (fuel, a break, the depot, another place;
 *     phase 3), and one saved on the phone, also offers "Remove" in the swipe: the
 *     row then opens on two buttons, tapped rather than fired by the swipe itself.
 *
 * The drag runs on the UI thread (gesture-handler + reanimated): rows are measured
 * as they lay out, and while a row is held the others are offset to where they
 * would land. On a valid drop the new order is shown at once and handed to the
 * screen to send; the server's answer (new arrival estimates) replaces it.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { XStack, useTheme } from 'tamagui';
import { Body } from '../../ui/Text';
import { haptic } from '../../ui/haptics';
import { firstPrecedenceBreak, isMovableStop, lockedByOf, moveWithin, nearestMovable, rankInfoOf, usePinStop, type LockedBy, type RankInfo } from '../../data/useRouteReorder';
import { bucketOf, type ManifestRecord, type ManifestStopRecord } from '../../data';
import { useNavigatorSettings } from '../../data/useNavigatorSettings';
import { Button } from '../../ui/Button';
import { Glyph } from './parts';
import type { JobWaypoint } from './model';

type T = (key: string, options?: Record<string, unknown>) => string;

/** What a row adds to the waypoint card while the route can be reordered. */
export interface ReorderRowExtras {
    /** `grip`: it can be dragged. `lock`: it is locked in place. */
    handle?: 'grip' | 'lock';
    /** "Pinned", "Locked by dispatch". */
    lockNote?: string;
    lifted: boolean;
    /** A "Do this one next" / "Unpin" for this row is being sent: a spinner in place of the handle. */
    busy?: boolean;
    accessibilityActions?: { name: string; label: string }[];
    onAccessibilityAction?: (event: { nativeEvent: { actionName: string } }) => void;
}

export interface RouteReorderListProps {
    waypoints: JobWaypoint[];
    stops: ManifestStopRecord[];
    /** Off: the plain list, nothing moves. */
    enabled: boolean;
    renderCard: (waypoint: JobWaypoint, index: number, extras: ReorderRowExtras) => ReactNode;
    /** A valid new order of every waypoint key. Resolves when the server has answered (or it was queued). */
    onCommit: (keys: string[]) => Promise<void>;
    /** A drop that breaks an order's points: `first` must come before `ahead`. */
    onRefused: (first: string, ahead: string) => void;
    onPin: (stopId: string, pinned: boolean) => void;
    /** The stop whose pin or unpin is being sent. */
    busyStopId?: string;
    /** While a row is held the list's scroll is stopped. */
    onDragging: (dragging: boolean) => void;
    /** Whether a row offers "Remove" (a stop the driver added, still to do). Offered even when nothing can move. */
    canRemove?: (waypoint: JobWaypoint) => boolean;
    onRemove?: (waypoint: JobWaypoint) => void;
    /**
     * While a row is held: the order it would make if dropped now, and the held row's key;
     * null when it is let go. The optimise modal prices each row's change with it (s250).
     */
    onPreview?: (keys: string[] | null, heldKey: string | null) => void;
    /** Drawn where the held row would land (behind the rows): "Drop here · becomes 4 · +3 min". */
    renderGap?: (heldKey: string, keys: string[]) => ReactNode;
    t: T;
}

const LONG_PRESS_MS = 280;
const SETTLE = { duration: 160 };

export function RouteReorderList({ waypoints, stops, enabled, renderCard, onCommit, onRefused, onPin, busyStopId, onDragging, canRemove, onRemove, onPreview, renderGap, t }: RouteReorderListProps) {
    const stopById = useMemo(() => new Map(stops.map((s) => [s.id, s])), [stops]);

    // A new order shown at once on a valid drop, until the server's answer (or the queue's) replaces it.
    const [override, setOverride] = useState<string[] | null>(null);
    const shown = useMemo(() => {
        if (!override) return waypoints;
        const byKey = new Map(waypoints.map((w) => [w.key, w]));
        const ordered = override.map((k) => byKey.get(k)).filter(Boolean) as JobWaypoint[];
        return ordered.length === waypoints.length ? ordered : waypoints;
    }, [override, waypoints]);

    const keys = useMemo(() => shown.map((w) => w.key), [shown]);
    const movable = useMemo(
        () =>
            shown.map((w) => {
                const stop = w.stopId ? stopById.get(w.stopId) : undefined;
                return Boolean(enabled && stop && isMovableStop(stop));
            }),
        [enabled, shown, stopById]
    );
    const info = useMemo<Record<string, RankInfo>>(() => rankInfoOf(stops), [stops]);

    const keysSV = useSharedValue<string[]>(keys);
    const movableSV = useSharedValue<boolean[]>(movable);
    const infoSV = useSharedValue<Record<string, RankInfo>>(info);
    const heights = useSharedValue<Record<string, number>>({});
    const offsets = useSharedValue<Record<string, number>>({});
    const active = useSharedValue('');
    const drag = useSharedValue(0);
    const target = useSharedValue(-1);
    const animate = useSharedValue(true);
    const [lifted, setLifted] = useState<string | null>(null);

    useEffect(() => {
        keysSV.value = keys;
        movableSV.value = movable;
        infoSV.value = info;
    }, [keys, movable, info, keysSV, movableSV, infoSV]);

    // A new order on screen: the offsets that previewed it are dropped in the same frame, without animating.
    useLayoutEffect(() => {
        animate.value = false;
        offsets.value = {};
        drag.value = 0;
        active.value = '';
        const id = setTimeout(() => {
            animate.value = true;
        }, 32);
        return () => clearTimeout(id);
    }, [keys, animate, offsets, drag, active]);

    // The same heights on the JS side, for where the gap is drawn.
    const rowHeights = useRef<Record<string, number>>({});
    const onLayoutRow = useCallback(
        (key: string, height: number) => {
            rowHeights.current[key] = height;
            if (heights.value[key] === height) return;
            heights.value = { ...heights.value, [key]: height };
        },
        [heights]
    );
    const [gap, setGap] = useState<{ held: string; keys: string[] } | null>(null);
    const preview = useCallback(
        (next: string[] | null, held: string | null) => {
            setGap(next && held && renderGap ? { held, keys: next } : null);
            onPreview?.(next, held);
        },
        [onPreview, renderGap]
    );

    const lift = useCallback(
        (key: string) => {
            setLifted(key);
            onDragging(true);
            haptic('light');
        },
        [onDragging]
    );
    const release = useCallback(() => {
        setLifted(null);
        onDragging(false);
    }, [onDragging]);

    const committing = useRef(false);
    const commit = useCallback(
        (next: string[]) => {
            if (committing.current) return;
            committing.current = true;
            setOverride(next);
            haptic('light');
            onCommit(next).finally(() => {
                committing.current = false;
                setOverride(null);
            });
        },
        [onCommit]
    );
    const refuse = useCallback(
        (first: string, ahead: string) => {
            haptic('light');
            onRefused(first, ahead);
        },
        [onRefused]
    );

    /** "Move up" / "Move down": the same move as a drag, one movable place at a time. */
    const moveBy = useCallback(
        (index: number, step: -1 | 1) => {
            let to = index + step;
            while (to >= 0 && to < movable.length && !movable[to]) to += step;
            if (to < 0 || to >= movable.length) return;
            const next = moveWithin(keys, movable, index, to);
            const broken = firstPrecedenceBreak(next, info);
            if (broken) refuse(broken[0], broken[1]);
            else commit(next);
        },
        [commit, info, keys, movable, refuse]
    );

    const rows = (
        <>
            {shown.map((waypoint, index) => {
                const stop = waypoint.stopId ? stopById.get(waypoint.stopId) : undefined;
                const by: LockedBy | undefined = enabled && stop && !['completed', 'skipped', 'arrived'].includes(String(stop.status)) ? lockedByOf(stop) : undefined;
                const canMove = movable[index];
                const canUp = canMove && movable.slice(0, index).some(Boolean);
                const canDown = canMove && movable.slice(index + 1).some(Boolean);
                const removable = Boolean(onRemove && canRemove?.(waypoint));
                const extras: ReorderRowExtras = {
                    handle: canMove ? 'grip' : by ? 'lock' : undefined,
                    lockNote: by === 'driver' ? t('routeReorder.pinned') : by === 'dispatch' ? t('routeReorder.lockedByDispatch') : undefined,
                    lifted: lifted === waypoint.key,
                    busy: Boolean(busyStopId && waypoint.stopId === busyStopId),
                    accessibilityActions:
                        canMove || by === 'driver' || removable
                            ? [
                                  ...(canMove && canUp ? [{ name: 'moveUp', label: t('routeReorder.moveUp') }] : []),
                                  ...(canMove && canDown ? [{ name: 'moveDown', label: t('routeReorder.moveDown') }] : []),
                                  ...(canMove ? [{ name: 'pin', label: t('routeReorder.doNext') }] : by === 'driver' ? [{ name: 'unpin', label: t('routeReorder.unpin') }] : []),
                                  ...(removable ? [{ name: 'remove', label: t('routeStops.remove.action') }] : []),
                              ]
                            : undefined,
                    onAccessibilityAction:
                        canMove || by === 'driver' || removable
                            ? (event) => {
                                  const name = event.nativeEvent.actionName;
                                  if (name === 'moveUp') moveBy(index, -1);
                                  else if (name === 'moveDown') moveBy(index, 1);
                                  else if (name === 'pin' && waypoint.stopId) onPin(waypoint.stopId, true);
                                  else if (name === 'unpin' && waypoint.stopId) onPin(waypoint.stopId, false);
                                  else if (name === 'remove') onRemove?.(waypoint);
                              }
                            : undefined,
                };
                return (
                    <DragRow
                        key={waypoint.key}
                        rowKey={waypoint.key}
                        index={index}
                        canMove={canMove}
                        swipe={canMove ? 'pin' : by === 'driver' ? 'unpin' : undefined}
                        onSwipe={waypoint.stopId ? () => onPin(waypoint.stopId as string, canMove) : undefined}
                        onRemove={removable ? () => onRemove?.(waypoint) : undefined}
                        keysSV={keysSV}
                        movableSV={movableSV}
                        infoSV={infoSV}
                        heights={heights}
                        offsets={offsets}
                        active={active}
                        drag={drag}
                        target={target}
                        animate={animate}
                        onLayoutRow={onLayoutRow}
                        lift={lift}
                        release={release}
                        commit={commit}
                        refuse={refuse}
                        preview={onPreview || renderGap ? preview : undefined}
                        t={t}
                    >
                        {renderCard(waypoint, index, extras)}
                    </DragRow>
                );
            })}
        </>
    );

    if (!renderGap) return rows;
    let gapTop = 0;
    if (gap) {
        for (const key of gap.keys) {
            if (key === gap.held) break;
            gapTop += rowHeights.current[key] ?? 0;
        }
    }
    return (
        <View>
            {gap ? (
                <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: gapTop, height: rowHeights.current[gap.held] ?? 0 }}>
                    {renderGap(gap.held, gap.keys)}
                </View>
            ) : null}
            {rows}
        </View>
    );
}

/** Where each row would land with `order`, as offsets from where it is laid out now. */
function offsetsFor(current: string[], order: string[], heights: Record<string, number>): Record<string, number> {
    'worklet';
    const was: Record<string, number> = {};
    let y = 0;
    for (let i = 0; i < current.length; i++) {
        was[current[i]] = y;
        y += heights[current[i]] ?? 0;
    }
    const out: Record<string, number> = {};
    y = 0;
    for (let i = 0; i < order.length; i++) {
        out[order[i]] = y - (was[order[i]] ?? 0);
        y += heights[order[i]] ?? 0;
    }
    return out;
}

interface DragRowProps {
    rowKey: string;
    index: number;
    canMove: boolean;
    swipe?: 'pin' | 'unpin';
    onSwipe?: () => void;
    /** "Remove" beside the pin: the swipe then opens on buttons to tap. */
    onRemove?: () => void;
    keysSV: SharedValue<string[]>;
    movableSV: SharedValue<boolean[]>;
    infoSV: SharedValue<Record<string, RankInfo>>;
    heights: SharedValue<Record<string, number>>;
    offsets: SharedValue<Record<string, number>>;
    active: SharedValue<string>;
    drag: SharedValue<number>;
    target: SharedValue<number>;
    animate: SharedValue<boolean>;
    onLayoutRow: (key: string, height: number) => void;
    lift: (key: string) => void;
    release: () => void;
    commit: (keys: string[]) => void;
    refuse: (first: string, ahead: string) => void;
    /** The order a drop here would make, while the row is held; null when it is let go. */
    preview?: (keys: string[] | null, heldKey: string | null) => void;
    t: T;
    children: ReactNode;
}

function DragRow({ rowKey, index, canMove, swipe, onSwipe, onRemove, keysSV, movableSV, infoSV, heights, offsets, active, drag, target, animate, onLayoutRow, lift, release, commit, refuse, preview, t, children }: DragRowProps) {
    const theme = useTheme();
    const swipeable = useRef<SwipeableMethods>(null);

    const pan = useMemo(
        () =>
            Gesture.Pan()
                .enabled(canMove)
                .activateAfterLongPress(LONG_PRESS_MS)
                .onStart(() => {
                    active.value = rowKey;
                    drag.value = 0;
                    target.value = index;
                    runOnJS(lift)(rowKey);
                    if (preview) runOnJS(preview)(keysSV.value, rowKey);
                })
                .onUpdate((e) => {
                    drag.value = e.translationY;
                    const keys = keysSV.value;
                    const h = heights.value;
                    let top = 0;
                    for (let i = 0; i < index; i++) top += h[keys[i]] ?? 0;
                    const centre = top + e.translationY + (h[rowKey] ?? 0) / 2;
                    let over = keys.length - 1;
                    let y = 0;
                    for (let i = 0; i < keys.length; i++) {
                        y += h[keys[i]] ?? 0;
                        if (centre < y) {
                            over = i;
                            break;
                        }
                    }
                    const to = nearestMovable(movableSV.value, over, e.translationY > 0);
                    if (to >= 0 && to !== target.value) {
                        target.value = to;
                        const next = moveWithin(keys, movableSV.value, index, to);
                        offsets.value = offsetsFor(keys, next, h);
                        if (preview) runOnJS(preview)(next, rowKey);
                    }
                })
                .onEnd(() => {
                    const keys = keysSV.value;
                    const to = target.value < 0 ? index : target.value;
                    const next = moveWithin(keys, movableSV.value, index, to);
                    const broken = to === index ? null : firstPrecedenceBreak(next, infoSV.value);
                    if (to === index || broken) {
                        // Back where it was, and the others with it.
                        offsets.value = {};
                        drag.value = withTiming(0, SETTLE, () => {
                            active.value = '';
                        });
                        if (broken) runOnJS(refuse)(broken[0], broken[1]);
                        return;
                    }
                    const landing = offsetsFor(keys, next, heights.value)[rowKey] ?? 0;
                    drag.value = withTiming(landing, SETTLE, (finished) => {
                        if (finished) runOnJS(commit)(next);
                    });
                })
                .onFinalize(() => {
                    target.value = -1;
                    runOnJS(release)();
                    if (preview) runOnJS(preview)(null, null);
                }),
        [active, canMove, commit, drag, heights, index, infoSV, keysSV, lift, movableSV, offsets, preview, refuse, release, rowKey, target]
    );

    const style = useAnimatedStyle(() => {
        const held = active.value === rowKey;
        const offset = offsets.value[rowKey] ?? 0;
        return {
            zIndex: held ? 10 : 0,
            transform: [{ translateY: held ? drag.value : animate.value ? withTiming(offset, SETTLE) : offset }],
        };
    });

    const onLayout = useCallback((e: LayoutChangeEvent) => onLayoutRow(rowKey, e.nativeEvent.layout.height), [onLayoutRow, rowKey]);

    const row = (
        <GestureDetector gesture={pan}>
            <Animated.View>{children}</Animated.View>
        </GestureDetector>
    );

    return (
        <Animated.View style={style} onLayout={onLayout} testID={`route-reorder-row-${rowKey}`}>
            {onRemove ? (
                <ReanimatedSwipeable
                    ref={swipeable}
                    friction={1.6}
                    rightThreshold={56}
                    overshootRight={false}
                    requireExternalGestureToFail={pan}
                    renderRightActions={() => (
                        <XStack marginBottom={10} marginLeft={8} gap={8}>
                            {swipe && onSwipe ? (
                                <XStack
                                    width={112}
                                    borderRadius={16}
                                    alignItems="center"
                                    justifyContent="center"
                                    gap={6}
                                    paddingHorizontal={8}
                                    backgroundColor="$primaryFill"
                                    onPress={() => {
                                        swipeable.current?.close();
                                        onSwipe();
                                    }}
                                    pressStyle={{ opacity: 0.7 }}
                                    accessibilityRole="button"
                                    testID={`route-${swipe}-${rowKey}`}
                                >
                                    <Glyph name={swipe === 'pin' ? 'pin' : 'lock'} size={16} color={theme.primary?.val as string} strokeWidth={2.6} />
                                    <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="800" tone="brand" numberOfLines={2}>
                                        {swipe === 'pin' ? t('routeReorder.doNext') : t('routeReorder.unpin')}
                                    </Body>
                                </XStack>
                            ) : null}
                            <XStack
                                width={104}
                                borderRadius={16}
                                alignItems="center"
                                justifyContent="center"
                                gap={6}
                                paddingHorizontal={8}
                                backgroundColor="$dangerFill"
                                onPress={() => {
                                    swipeable.current?.close();
                                    onRemove();
                                }}
                                pressStyle={{ opacity: 0.7 }}
                                accessibilityRole="button"
                                testID={`route-remove-${rowKey}`}
                            >
                                <Glyph name="close" size={16} color={theme.dangerText?.val as string} strokeWidth={2.6} />
                                <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="800" tone="danger" numberOfLines={2}>
                                    {t('routeStops.remove.action')}
                                </Body>
                            </XStack>
                        </XStack>
                    )}
                >
                    {row}
                </ReanimatedSwipeable>
            ) : swipe && onSwipe ? (
                <ReanimatedSwipeable
                    ref={swipeable}
                    friction={1.6}
                    rightThreshold={56}
                    overshootRight={false}
                    // Swiping waits for the hold-to-drag to fail (the finger moved before it lifted).
                    requireExternalGestureToFail={pan}
                    onSwipeableOpen={() => {
                        onSwipe();
                        swipeable.current?.close();
                    }}
                    renderRightActions={() => (
                        <XStack
                            width={128}
                            marginBottom={10}
                            marginLeft={8}
                            borderRadius={16}
                            alignItems="center"
                            justifyContent="center"
                            gap={6}
                            paddingHorizontal={8}
                            backgroundColor="$primaryFill"
                            testID={`route-${swipe}-${rowKey}`}
                        >
                            <Glyph name={swipe === 'pin' ? 'pin' : 'lock'} size={16} color={theme.primary?.val as string} strokeWidth={2.6} />
                            <Body flexShrink={1} fontSize={14} lineHeight={18} fontWeight="800" tone="brand" numberOfLines={2}>
                                {swipe === 'pin' ? t('routeReorder.doNext') : t('routeReorder.unpin')}
                            </Body>
                        </XStack>
                    )}
                >
                    {row}
                </ReanimatedSwipeable>
            ) : (
                row
            )}
        </Animated.View>
    );
}

/** The column at the right of a card's header: the grab handle, or a lock. */
export function RowHandle({ handle }: { handle: 'grip' | 'lock' }) {
    const theme = useTheme();
    return (
        <XStack width={24} alignSelf="stretch" alignItems="center" justifyContent="center" marginRight={-4} testID={`route-handle-${handle}`}>
            <Glyph name={handle} size={handle === 'grip' ? 20 : 16} color={(handle === 'grip' ? theme.textMuted?.val : theme.textSecondary?.val) as string} strokeWidth={handle === 'grip' ? 3.2 : 2.4} />
        </XStack>
    );
}

/* -- On a waypoint's own screen ------------------------------------------------------- */

/**
 * "Do this one next" on the Waypoint screen (StopDetailScreen), under its actions:
 * pins a waypoint still to do; "Unpin" on the one the driver pinned; a waypoint
 * dispatch locked only says so. Absent when the organisation does not let drivers
 * reorder, on any day but today's, and on an older server (no revision).
 */
export function StopPinAction({ manifest, stop, t }: { manifest?: ManifestRecord; stop: ManifestStopRecord; t: T }) {
    const theme = useTheme();
    const { allowDriverReorder } = useNavigatorSettings();
    const { setPinned, isSaving } = usePinStop(manifest?.id);
    const [message, setMessage] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null);

    const revision = typeof manifest?.revision === 'number' ? manifest.revision : undefined;
    const pending = !['completed', 'skipped', 'arrived'].includes(String(stop.status ?? 'pending'));
    if (!manifest || revision === undefined || allowDriverReorder !== true || bucketOf(manifest) !== 'today' || !pending || manifest.status === 'cancelled' || manifest.status === 'completed') return null;

    const by = lockedByOf(stop);
    if (by === 'dispatch') {
        return (
            <XStack alignItems="center" justifyContent="center" gap={6} minHeight={36} testID="stop-locked-by-dispatch">
                <Glyph name="lock" size={15} color={theme.textSecondary?.val as string} strokeWidth={2.4} />
                <Body fontSize={14} lineHeight={18} fontWeight="700" tone="secondary">
                    {t('routeReorder.lockedByDispatch')}
                </Body>
            </XStack>
        );
    }

    const pinned = by === 'driver';
    const press = async () => {
        setMessage(null);
        const outcome = await setPinned(stop, !pinned, revision);
        if (outcome.kind === 'queued') setMessage({ tone: 'neutral', text: t('routeReorder.savedOnPhone') });
        else if (outcome.kind === 'pending') setMessage({ tone: 'neutral', text: t('routeReorder.sentForApproval') });
        else if (outcome.kind === 'conflict') setMessage({ tone: 'neutral', text: t('routeOptimise.dispatchChanged') });
        else if (outcome.kind === 'refused') {
            haptic('light');
            const first = outcome.mustComeFirst ? manifest.stops?.find((s) => s.id === outcome.mustComeFirst) : undefined;
            setMessage({
                tone: 'danger',
                text:
                    outcome.code === 'precedence'
                        ? first?.role === 'pickup' || first?.type === 'pickup'
                            ? t('routeReorder.pickupFirst')
                            : t('routeReorder.mustComeFirst', { name: first?.place?.name ?? first?.label ?? t('jobs.kind.waypoint') })
                        : outcome.code === 'locked_by_dispatch'
                          ? t('routeReorder.lockedByDispatch')
                          : outcome.code === 'reorder_not_allowed'
                            ? t('routeReorder.notAllowed')
                            : t('routeReorder.failed'),
            });
        } else if (outcome.kind === 'failed') setMessage({ tone: 'danger', text: t('routeReorder.failed') });
        else setMessage({ tone: 'neutral', text: pinned ? t('routeReorder.unpinned') : t('routeReorder.pinnedNextShort') });
    };

    return (
        <>
            {message ? (
                <Body textAlign="center" fontSize={14} lineHeight={18} fontWeight="700" tone={message.tone === 'danger' ? 'danger' : 'secondary'} testID="stop-pin-message">
                    {message.text}
                </Body>
            ) : null}
            <Button variant="ghost" onPress={() => void press()} loading={isSaving} testID={pinned ? 'stop-unpin' : 'stop-do-next'}>
                {pinned ? t('routeReorder.unpin') : t('routeReorder.doNext')}
            </Button>
        </>
    );
}
