/**
 * Attaches viewport gestures to a jsMind instance and tears them down.
 *
 * @packageDocumentation
 */

import {
    matchBinding,
    PIXELS_PER_WHEEL_LINE,
    resolveBindings,
    TOUCH_DOUBLE_TAP_MS,
    TOUCH_DOUBLE_TAP_PX,
    TOUCH_PAN_SLOP_PX,
    ZOOM_PER_WHEEL_PIXEL,
} from './bindings.ts';
import { hitTargetFromEvent } from './hit.ts';
import type {
    Interactable,
    InteractBinding,
    InteractCommand,
    InteractCommands,
    InteractContext,
    InteractHandle,
    InteractOptions,
    InteractTarget,
    JmHitTargetResult,
} from './types.ts';

/** One live attachment: listeners on one container, talking to one instance. */
interface Session {
    jm: Interactable;
    container: HTMLElement;
    bindings: readonly InteractBinding[];
    teardown: Array<() => void>;
    savedTouchAction: string;
}

/** A pointer being tracked for pan, pinch, or a possible touch double-tap. */
interface TrackedPointer {
    id: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    x: number;
    y: number;
    startHit: InteractContext['hit'];
    consumed: boolean;
}

/**
 * One click, kept so a `dblclick` can see where its series began. `handled`
 * means a binding matched that click; `target` records what it landed on,
 * which is the only evidence there is when no click is bound at all.
 */
interface ClickRecord {
    target: InteractTarget;
    handled: boolean;
}

/**
 * Live sessions keyed by host element. Used only so a second `attach` on the
 * same container can replace that container's listeners and not stack them.
 * A different container is never evicted.
 */
const sessions = new WeakMap<HTMLElement, Session>();

/**
 * Removes the listeners of one session and restores the host's previous
 * inline `touch-action`. Safe to call more than once.
 *
 * @param session - The session to tear down.
 */
function release(session: Session): void {
    for (const remove of session.teardown) {
        remove();
    }
    session.teardown.length = 0;
    session.container.style.touchAction = session.savedTouchAction;
}

/**
 * The host element `attach` should listen on.
 *
 * @param jm - The instance passed to `attach`.
 * @returns The container from `jm.commands.getContainer()`.
 */
function containerOf(jm: Interactable): HTMLElement {
    const commands = jm.commands;
    if (!commands || typeof commands.getContainer !== 'function') {
        throw new Error('attach(jm) needs jm.commands.getContainer()');
    }
    return commands.getContainer();
}

/**
 * Viewport commands throw in `'native'` mode. Skip them rather than letting
 * that error surface as an uncaught exception on a wheel or drag.
 *
 * @param commands - The instance's command surface.
 * @returns Whether `getViewport().mode` is `'native'`.
 */
function isNative(commands: InteractCommands): boolean {
    return commands.getViewport().mode === 'native';
}

/**
 * Whether the resolved bindings include a built-in command.
 *
 * @param bindings - The resolved list from `attach`.
 * @param command - The command to look for.
 * @returns Whether at least one binding names that command.
 */
function hasCommand(bindings: readonly InteractBinding[], command: InteractCommand): boolean {
    return bindings.some((binding) => binding.command === command);
}

/**
 * Whether this attachment should set the host `touch-action` to `'none'`.
 *
 * The lock follows the resolved bindings, not the live `canPan` flag:
 * pinch still needs to zoom when the map cannot yet pan.
 *
 * @param bindings - The resolved list from `attach`.
 * @param commands - The instance's command surface.
 * @returns Whether the host should be `'none'`.
 */
function shouldLockTouchAction(
    bindings: readonly InteractBinding[],
    commands: InteractCommands
): boolean {
    return !isNative(commands) && (hasCommand(bindings, 'zoom') || hasCommand(bindings, 'pan'));
}

/**
 * Sets the host `touch-action` to `'none'` when this attachment will handle
 * pan or zoom and the mode is not `'native'`. Does not clear the property
 * when the map cannot currently pan, and does not write `'none'` in
 * `'native'` mode or when only browse bindings are present.
 *
 * @param container - The host element.
 * @param commands - The instance's command surface.
 * @param bindings - The resolved list from `attach`.
 */
function syncTouchAction(
    container: HTMLElement,
    commands: InteractCommands,
    bindings: readonly InteractBinding[]
): void {
    if (shouldLockTouchAction(bindings, commands)) {
        container.style.touchAction = 'none';
    }
}

/**
 * Euclidean distance between two CSS-pixel points.
 *
 * @param ax - First point x.
 * @param ay - First point y.
 * @param bx - Second point x.
 * @param by - Second point y.
 * @returns The distance in CSS pixels.
 */
function distance(ax: number, ay: number, bx: number, by: number): number {
    return Math.hypot(bx - ax, by - ay);
}

/**
 * Whether a pointer should use the touch slop and the synthetic double-tap.
 *
 * @param pointerType - The event's `pointerType`, or an empty string if unmarked.
 * @returns Whether the pointer is `'touch'` or `'pen'`.
 */
function isTouchLike(pointerType: string): boolean {
    return pointerType === 'touch' || pointerType === 'pen';
}

/**
 * Runs a resolved binding, if it has a command or a `run` function.
 *
 * @param binding - The matched binding.
 * @param context - The event context.
 */
function invoke(binding: InteractBinding, context: InteractContext): void {
    if (binding.run) {
        binding.run(context);
        return;
    }
    if (!binding.command) {
        return;
    }
    runCommand(binding.command, context);
}

/**
 * Dispatches a built-in command. `'native'` mode skips only `zoom`, `pan`
 * and `fit`, so those throws never surface as uncaught errors. `toggleFold`
 * is document data and still runs.
 *
 * @param command - The built-in command name.
 * @param context - The event context.
 */
function runCommand(command: InteractCommand, context: InteractContext): void {
    if (command === 'toggleFold') {
        toggleFold(context);
        return;
    }
    const { commands, container, event, jm } = context;
    if (isNative(commands)) {
        return;
    }
    if (command === 'zoom') {
        const wheel = event as WheelEvent;
        if (wheel.deltaY === 0) {
            return;
        }
        event.preventDefault();
        const delta = wheel.deltaMode === 1
            ? wheel.deltaY * PIXELS_PER_WHEEL_LINE
            : wheel.deltaY;
        const current = commands.getViewport().scale;
        const box = container.getBoundingClientRect();
        commands.zoomTo(current * Math.exp(-delta * ZOOM_PER_WHEEL_PIXEL), {
            x: wheel.clientX - box.left,
            y: wheel.clientY - box.top,
        });
        syncTouchAction(container, commands, resolveSessionBindings(container, jm));
        return;
    }
    if (command === 'fit') {
        commands.fitToView('shrink');
        syncTouchAction(container, commands, resolveSessionBindings(container, jm));
        return;
    }
    // `pan` is driven from the pointermove loop so it can repeat panBy.
}

/**
 * The resolved bindings of the live session on this container, if any.
 * Fallbacks to an empty list so a detached host is a no-op for sync.
 *
 * @param container - The host element.
 * @param jm - The instance the event belongs to.
 * @returns The session bindings, or an empty list.
 */
function resolveSessionBindings(container: HTMLElement, jm: Interactable): readonly InteractBinding[] {
    const session = sessions.get(container);
    if (session && session.jm === jm) {
        return session.bindings;
    }
    return [];
}

/**
 * Toggles `node.folded` from the hit on this event. No-ops when the hit is
 * not an expander, the map is not open, or the id is not in the map.
 *
 * @param context - The event context, including the hit from `hitTarget`.
 */
function toggleFold(context: InteractContext): void {
    const { hit, jm } = context;
    if (hit.target !== 'expander') {
        return;
    }
    const mind = jm.mind;
    if (!mind) {
        return;
    }
    const node = mind.findNodeById(hit.nodeId);
    if (!node) {
        return;
    }
    node.folded = !node.folded;
}

/**
 * Binds listeners for the resolved bindings and returns a list of removers.
 *
 * @param sessionRef - The session being installed.
 * @returns Functions that each undo one listener.
 */
function installListeners(sessionRef: Session): Array<() => void> {
    const { jm, container, bindings } = sessionRef;
    const teardown: Array<() => void> = [];
    const has = (action: InteractBinding['action']): boolean =>
        bindings.some((binding) => binding.action === action);

    const context = (
        action: InteractContext['action'],
        event: Event,
        hitOverride?: JmHitTargetResult
    ): InteractContext => {
        const hit = hitOverride ?? hitTargetFromEvent(jm.commands, event);
        return {
            action,
            hit,
            target: hit.target,
            event,
            jm,
            commands: jm.commands,
            container,
        };
    };

    /**
     * The last two clicks, so a `dblclick` can tell whether its series began
     * on a control. A `dblclick` does not carry where the series started: its
     * target is whatever sits under the pointer when it fires, and a fold
     * relayouts the map between the two clicks. Keeping only two entries makes
     * `previousClick` the first click of the pair the browser paired, so the
     * double-click window itself stays the browser's business.
     */
    let previousClick: ClickRecord | null = null;
    let lastClick: ClickRecord | null = null;
    /**
     * The hit of a touch double-tap, handed over by `recognizeDoubleTap`. The
     * synthesized event is dispatched on the container, whose hit is always
     * `background`, so the handler must not recompute it from that event.
     */
    let pendingDoubleClickHit: JmHitTargetResult | null = null;

    if (has('wheel')) {
        const onWheel = (event: WheelEvent): void => {
            const ctx = context('wheel', event);
            const binding = matchBinding(bindings, 'wheel', ctx.target);
            if (binding) {
                invoke(binding, ctx);
            }
        };
        container.addEventListener('wheel', onWheel, { passive: false });
        teardown.push(() => container.removeEventListener('wheel', onWheel));
    }

    if (has('dblclick')) {
        const onDblClick = (event: MouseEvent): void => {
            const hit = pendingDoubleClickHit ?? undefined;
            // A touch double-tap is dispatched from the second tap's
            // `pointerup`, before the browser emits that tap's click, so the
            // pair's first click is still `lastClick` there. A mouse
            // `dblclick` arrives after both clicks, so it is `previousClick`.
            const firstClick = hit ? lastClick : previousClick;
            pendingDoubleClickHit = null;
            previousClick = null;
            lastClick = null;
            const ctx = context('dblclick', event, hit);
            const binding = matchBinding(bindings, 'dblclick', ctx.target);
            if (binding?.target === 'background'
                && firstClick
                && (firstClick.handled || firstClick.target !== 'background')) {
                // The series began on a control: either a binding claimed that
                // click, or it simply landed off the background - which is the
                // whole story when the attachment binds no click at all, as
                // `groups: ['viewport']` does. Either way it is that control's
                // gesture and does not escalate into the default viewport one.
                // Only the background binding is held back: a caller's own
                // dblclick binding keeps firing, exactly as it does without
                // this rule.
                return;
            }
            if (binding) {
                invoke(binding, ctx);
            }
        };
        container.addEventListener('dblclick', onDblClick);
        teardown.push(() => container.removeEventListener('dblclick', onDblClick));
    }

    // The click history belongs to the `dblclick` rule, so it is recorded
    // whenever either gesture is bound: with no click binding `matchBinding`
    // finds nothing, `invoke` never runs, and only the history is kept.
    if (has('click') || has('dblclick')) {
        const onClick = (event: MouseEvent): void => {
            const ctx = context('click', event);
            const binding = matchBinding(bindings, 'click', ctx.target);
            if (binding) {
                invoke(binding, ctx);
            }
            previousClick = lastClick;
            lastClick = { target: ctx.target, handled: Boolean(binding) };
        };
        container.addEventListener('click', onClick);
        teardown.push(() => container.removeEventListener('click', onClick));
    }

    const needsPointers = has('drag')
        || has('dblclick')
        || hasCommand(bindings, 'zoom');
    if (needsPointers) {
        teardown.push(...installPointers(
            sessionRef,
            context,
            (hit) => {
                pendingDoubleClickHit = hit;
            }
        ));
    }

    return teardown;
}

/**
 * Wires pointer and touch listeners for delayed-capture panning, two-finger
 * pinch zoom, and touch double-tap. No capture or `preventDefault` on the
 * first finger's `pointerdown`. Single-finger pan is skipped while
 * `'native'` or `!canPan`. Pinch still runs when `canPan` is false, as
 * long as a `zoom` command is bound and the mode is not `'native'`.
 *
 * @param sessionRef - The live session.
 * @param context - Builds an {@link InteractContext} for an event.
 * @param rememberDoubleTapHit - Hands the lifted finger's hit to the
 * synthesized `dblclick`, whose own target is always the container.
 * @returns Removers for the pointer and touch listeners.
 */
function installPointers(
    sessionRef: Session,
    context: (action: InteractContext['action'], event: Event) => InteractContext,
    rememberDoubleTapHit: (hit: InteractContext['hit']) => void
): Array<() => void> {
    const { container, bindings, jm } = sessionRef;
    const pointers = new Map<number, TrackedPointer>();
    let dragging = false;
    let pinching = false;
    let pinchIds: [number, number] | null = null;
    let scaleAtStart = 1;
    let distanceAtStart = 0;
    let lastTap: { time: number; x: number; y: number } | null = null;

    const canPinchNow = (commands: InteractCommands): boolean =>
        !isNative(commands) && hasCommand(bindings, 'zoom');

    const canPanNow = (commands: InteractCommands): boolean =>
        !isNative(commands) && commands.getViewport().canPan;

    const panBindingFor = (hit: InteractContext['hit']): InteractBinding | undefined => {
        const binding = matchBinding(bindings, 'drag', hit.target);
        if (!binding || (binding.command !== 'pan' && !binding.run)) {
            return undefined;
        }
        return binding;
    };

    const beginPinch = (
        commands: InteractCommands,
        first: TrackedPointer,
        second: TrackedPointer,
        event: PointerEvent
    ): void => {
        dragging = false;
        pinching = true;
        pinchIds = [first.id, second.id];
        first.consumed = true;
        second.consumed = true;
        scaleAtStart = commands.getViewport().scale;
        distanceAtStart = distance(first.x, first.y, second.x, second.y);
        event.preventDefault();
        container.setPointerCapture(first.id);
        container.setPointerCapture(second.id);
    };

    const updatePinch = (commands: InteractCommands): void => {
        if (!pinchIds) {
            return;
        }
        const first = pointers.get(pinchIds[0]);
        const second = pointers.get(pinchIds[1]);
        if (!first || !second) {
            return;
        }
        if (distanceAtStart === 0) {
            distanceAtStart = distance(first.x, first.y, second.x, second.y);
            return;
        }
        const currentDistance = distance(first.x, first.y, second.x, second.y);
        const newScale = scaleAtStart * (currentDistance / distanceAtStart);
        const midX = (first.x + second.x) / 2;
        const midY = (first.y + second.y) / 2;
        const box = container.getBoundingClientRect();
        commands.zoomTo(newScale, {
            x: midX - box.left,
            y: midY - box.top,
        });
        syncTouchAction(container, commands, bindings);
    };

    const endPinch = (liftedId: number): void => {
        pinching = false;
        pinchIds = null;
        dragging = false;
        const remaining = [...pointers.values()].find((pointer) => pointer.id !== liftedId);
        if (!remaining) {
            return;
        }
        remaining.startX = remaining.x;
        remaining.startY = remaining.y;
        remaining.lastX = remaining.x;
        remaining.lastY = remaining.y;
        remaining.consumed = true;
    };

    const startPanIfNeeded = (
        event: PointerEvent,
        pointer: TrackedPointer,
        commands: InteractCommands
    ): boolean => {
        if (dragging) {
            return true;
        }
        if (!canPanNow(commands) || !panBindingFor(pointer.startHit)) {
            return false;
        }
        const dx = event.clientX - pointer.lastX;
        const dy = event.clientY - pointer.lastY;
        if (dx === 0 && dy === 0) {
            return false;
        }
        if (isTouchLike(pointer.pointerType) && !pointer.consumed) {
            if (distance(pointer.startX, pointer.startY, event.clientX, event.clientY) < TOUCH_PAN_SLOP_PX) {
                return false;
            }
        }
        dragging = true;
        pointer.consumed = true;
        container.setPointerCapture(event.pointerId);
        return true;
    };

    const panWith = (event: PointerEvent, pointer: TrackedPointer, commands: InteractCommands): void => {
        const dx = event.clientX - pointer.lastX;
        const dy = event.clientY - pointer.lastY;
        pointer.lastX = event.clientX;
        pointer.lastY = event.clientY;
        if (dx === 0 && dy === 0) {
            return;
        }
        event.preventDefault();
        const ctx = context('drag', event);
        ctx.hit = pointer.startHit;
        ctx.target = pointer.startHit.target;
        const binding = panBindingFor(pointer.startHit);
        if (!binding) {
            return;
        }
        if (binding.run) {
            binding.run(ctx);
            return;
        }
        if (binding.command === 'pan' && !isNative(commands)) {
            commands.panBy(dx, dy);
        }
    };

    const recognizeDoubleTap = (event: PointerEvent, pointer: TrackedPointer): void => {
        if (pointer.consumed || !isTouchLike(pointer.pointerType)) {
            return;
        }
        if (!bindings.some((binding) => binding.action === 'dblclick')) {
            return;
        }
        const time = event.timeStamp;
        const x = event.clientX;
        const y = event.clientY;
        if (
            lastTap
            && time - lastTap.time <= TOUCH_DOUBLE_TAP_MS
            && distance(lastTap.x, lastTap.y, x, y) <= TOUCH_DOUBLE_TAP_PX
        ) {
            lastTap = null;
            rememberDoubleTapHit(pointer.startHit);
            container.dispatchEvent(new MouseEvent('dblclick', {
                bubbles: true,
                cancelable: true,
                clientX: x,
                clientY: y,
                view: window,
            }));
            return;
        }
        lastTap = { time, x, y };
    };

    const onDown = (event: PointerEvent): void => {
        if (event.button !== 0) {
            return;
        }
        const commands = jm.commands;
        if (!commands || isNative(commands)) {
            return;
        }
        if (pointers.has(event.pointerId)) {
            return;
        }
        if (pinching || pointers.size >= 2) {
            if (pinching) {
                event.preventDefault();
            }
            return;
        }

        const hit = hitTargetFromEvent(commands, event);
        const tracked: TrackedPointer = {
            id: event.pointerId,
            pointerType: event.pointerType ?? '',
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            x: event.clientX,
            y: event.clientY,
            startHit: hit,
            consumed: false,
        };

        if (pointers.size === 1 && canPinchNow(commands)) {
            const first = [...pointers.values()][0];
            pointers.set(event.pointerId, tracked);
            beginPinch(commands, first, tracked, event);
            return;
        }

        const mayPan = canPanNow(commands) && !!panBindingFor(hit);
        const mayPinch = canPinchNow(commands);
        const mayDoubleTap = bindings.some((binding) => binding.action === 'dblclick');
        if (!mayPan && !mayPinch && !mayDoubleTap) {
            return;
        }
        // Do not capture or preventDefault here: that would swallow a click
        // (the playground info bar depends on it) and capturing on the
        // container can drop the node from the click's composedPath.
        pointers.set(event.pointerId, tracked);
    };

    const onMove = (event: PointerEvent): void => {
        const pointer = pointers.get(event.pointerId);
        if (!pointer) {
            return;
        }
        const commands = jm.commands;
        if (!commands) {
            return;
        }
        pointer.x = event.clientX;
        pointer.y = event.clientY;

        if (pinching) {
            if (pinchIds && (event.pointerId === pinchIds[0] || event.pointerId === pinchIds[1])) {
                event.preventDefault();
                updatePinch(commands);
            }
            return;
        }

        if (!startPanIfNeeded(event, pointer, commands)) {
            return;
        }
        panWith(event, pointer, commands);
    };

    const onEnd = (event: PointerEvent, cancelled: boolean): void => {
        const pointer = pointers.get(event.pointerId);
        if (!pointer) {
            return;
        }
        pointers.delete(event.pointerId);

        if (pinching && pinchIds && (event.pointerId === pinchIds[0] || event.pointerId === pinchIds[1])) {
            endPinch(event.pointerId);
            return;
        }

        if (dragging) {
            dragging = false;
            return;
        }

        if (!cancelled) {
            recognizeDoubleTap(event, pointer);
        }
    };

    const onUp = (event: PointerEvent): void => {
        onEnd(event, false);
    };
    const onCancel = (event: PointerEvent): void => {
        onEnd(event, true);
    };
    const onTouchMove = (event: TouchEvent): void => {
        if (dragging || pinching) {
            event.preventDefault();
        }
    };

    container.addEventListener('pointerdown', onDown);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onUp);
    container.addEventListener('pointercancel', onCancel);
    container.addEventListener('lostpointercapture', onCancel);
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    return [
        () => container.removeEventListener('pointerdown', onDown),
        () => container.removeEventListener('pointermove', onMove),
        () => container.removeEventListener('pointerup', onUp),
        () => container.removeEventListener('pointercancel', onCancel),
        () => container.removeEventListener('lostpointercapture', onCancel),
        () => container.removeEventListener('touchmove', onTouchMove),
    ];
}

/**
 * Binds the optional gesture module to a jsMind instance.
 *
 * Listeners go on `jm.commands.getContainer()`. The default groups are
 * {@link DEFAULT_GROUPS}. Each call returns an independent
 * {@link InteractHandle}; two maps on the same page each keep their own
 * listeners. `handle.detach()` removes only that attachment.
 *
 * Calling `attach` again on the same container replaces that container's
 * previous attachment so listeners are not stacked. A different container's
 * session is left alone. Hosts that attach once and never need to tear down
 * can ignore the return value.
 *
 * @param jm - The instance to drive. A host does not pass the container.
 * @param options - Optional group list and additional or overriding bindings.
 * @returns A handle whose `detach()` removes this attachment.
 */
export function attach(jm: Interactable, options?: InteractOptions): InteractHandle {
    const container = containerOf(jm);
    const existing = sessions.get(container);
    if (existing) {
        release(existing);
        sessions.delete(container);
    }
    const bindings = resolveBindings(options);
    const next: Session = {
        jm,
        container,
        bindings,
        teardown: [],
        savedTouchAction: container.style.touchAction,
    };
    next.teardown = installListeners(next);
    sessions.set(container, next);
    syncTouchAction(container, jm.commands, bindings);
    return {
        detach(): void {
            if (sessions.get(container) !== next) {
                return;
            }
            release(next);
            sessions.delete(container);
        },
    };
}
