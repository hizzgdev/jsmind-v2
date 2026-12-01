/**
 * Attaches viewport gestures to a jsMind instance and tears them down.
 *
 * @packageDocumentation
 */

import { matchBinding, PIXELS_PER_WHEEL_LINE, resolveBindings, ZOOM_PER_WHEEL_PIXEL } from './bindings.ts';
import { hitTargetFromEvent } from './hit.ts';
import type {
    Interactable,
    InteractBinding,
    InteractCommand,
    InteractCommands,
    InteractContext,
    InteractHandle,
    InteractOptions,
} from './types.ts';

/** One live attachment: listeners on one container, talking to one instance. */
interface Session {
    jm: Interactable;
    container: HTMLElement;
    bindings: readonly InteractBinding[];
    teardown: Array<() => void>;
}

/**
 * Live sessions keyed by host element. Used only so a second `attach` on the
 * same container can replace that container's listeners and not stack them.
 * A different container is never evicted.
 */
const sessions = new WeakMap<HTMLElement, Session>();

/**
 * Removes the listeners of one session. Safe to call more than once.
 *
 * @param session - The session to tear down.
 */
function release(session: Session): void {
    for (const remove of session.teardown) {
        remove();
    }
    session.teardown.length = 0;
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
 * Sets `touch-action` from `canPan`, the same rule the previous host pages used.
 *
 * @param container - The host element.
 * @param commands - The instance's command surface.
 */
function syncTouchAction(container: HTMLElement, commands: InteractCommands): void {
    container.style.touchAction = commands.getViewport().canPan ? 'none' : '';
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
    const { commands, container, event } = context;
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
        syncTouchAction(container, commands);
        return;
    }
    if (command === 'fit') {
        commands.fitToView('shrink');
        syncTouchAction(container, commands);
        return;
    }
    // `pan` is driven from the pointermove loop so it can repeat panBy.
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

    const context = (action: InteractContext['action'], event: Event): InteractContext => {
        const hit = hitTargetFromEvent(jm.commands, event);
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
            const ctx = context('dblclick', event);
            const binding = matchBinding(bindings, 'dblclick', ctx.target);
            if (binding) {
                invoke(binding, ctx);
            }
        };
        container.addEventListener('dblclick', onDblClick);
        teardown.push(() => container.removeEventListener('dblclick', onDblClick));
    }

    if (has('click')) {
        const onClick = (event: MouseEvent): void => {
            const ctx = context('click', event);
            const binding = matchBinding(bindings, 'click', ctx.target);
            if (binding) {
                invoke(binding, ctx);
            }
        };
        container.addEventListener('click', onClick);
        teardown.push(() => container.removeEventListener('click', onClick));
    }

    if (has('drag')) {
        teardown.push(...installDrag(sessionRef, context));
    }

    return teardown;
}

/**
 * Wires delayed-capture panning: no capture or `preventDefault` on
 * `pointerdown`; no pan while `!canPan`; `setPointerCapture` only after the
 * pointer actually moves.
 *
 * @param sessionRef - The live session.
 * @param context - Builds an {@link InteractContext} for an event.
 * @returns Removers for the pointer listeners.
 */
function installDrag(
    sessionRef: Session,
    context: (action: InteractContext['action'], event: Event) => InteractContext
): Array<() => void> {
    const { container, bindings, jm } = sessionRef;
    let pointerId: number | null = null;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let startHit: InteractContext['hit'] = { target: 'background' };

    const onDown = (event: PointerEvent): void => {
        if (pointerId !== null || event.button !== 0) {
            return;
        }
        const commands = jm.commands;
        if (!commands || isNative(commands) || !commands.getViewport().canPan) {
            return;
        }
        const hit = hitTargetFromEvent(commands, event);
        const binding = matchBinding(bindings, 'drag', hit.target);
        if (!binding || (binding.command !== 'pan' && !binding.run)) {
            return;
        }
        pointerId = event.pointerId;
        dragging = false;
        lastX = event.clientX;
        lastY = event.clientY;
        startHit = hit;
        // Do not capture or preventDefault here: that would swallow a click
        // (the playground info bar depends on it) and capturing on the
        // container can drop the node from the click's composedPath.
    };

    const onMove = (event: PointerEvent): void => {
        if (event.pointerId !== pointerId) {
            return;
        }
        const commands = jm.commands;
        if (!commands) {
            return;
        }
        const dx = event.clientX - lastX;
        const dy = event.clientY - lastY;
        if (dx === 0 && dy === 0) {
            return;
        }
        if (!dragging) {
            dragging = true;
            container.setPointerCapture(event.pointerId);
        }
        lastX = event.clientX;
        lastY = event.clientY;
        event.preventDefault();
        const ctx = context('drag', event);
        // Keep the hit from pointerdown: a drag that starts on a node
        // should stay a node-drag even if the pointer leaves that node.
        ctx.hit = startHit;
        ctx.target = startHit.target;
        const binding = matchBinding(bindings, 'drag', startHit.target);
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

    const onEnd = (event: PointerEvent): void => {
        if (event.pointerId === pointerId) {
            pointerId = null;
            dragging = false;
        }
    };

    container.addEventListener('pointerdown', onDown);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onEnd);
    container.addEventListener('pointercancel', onEnd);
    container.addEventListener('lostpointercapture', onEnd);
    return [
        () => container.removeEventListener('pointerdown', onDown),
        () => container.removeEventListener('pointermove', onMove),
        () => container.removeEventListener('pointerup', onEnd),
        () => container.removeEventListener('pointercancel', onEnd),
        () => container.removeEventListener('lostpointercapture', onEnd),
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
    const next: Session = { jm, container, bindings, teardown: [] };
    next.teardown = installListeners(next);
    sessions.set(container, next);
    if (!isNative(jm.commands)) {
        syncTouchAction(container, jm.commands);
    }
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
