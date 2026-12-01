/**
 * Extracts an element or viewport coordinates from a browser event so `attach`
 * can call `jm.commands.hitTest`. This is not a second classifier: it does
 * not walk the composed path to decide the target.
 *
 * @packageDocumentation
 */

import type { JmHitTestInput, JmHitTestResult } from '../view/handle.ts';
import type { InteractCommands } from './types.ts';

/**
 * Classifies a browser event through `commands.hitTest`.
 *
 * Prefers the first `Element` in `composedPath()`. If there is no path and
 * the event has `clientX` / `clientY`, those viewport coordinates are used
 * instead. An event that yields neither is `background`.
 *
 * @param commands - The instance's command surface, which includes `hitTest`.
 * @param event - The pointer, click or wheel event.
 * @returns The result of `commands.hitTest`, or `background`.
 */
export function hitTestFromEvent(commands: InteractCommands, event: Event): JmHitTestResult {
    const input = hitTestInputFromEvent(event);
    if (!input) {
        return { target: 'background' };
    }
    return commands.hitTest(input);
}

/**
 * Pulls an element or a coordinate pair out of a browser event.
 *
 * @param event - The event to read.
 * @returns An input for `hitTest`, or `null` when neither is available.
 */
function hitTestInputFromEvent(event: Event): JmHitTestInput | null {
    if (typeof event.composedPath === 'function') {
        for (const entry of event.composedPath()) {
            if (isElement(entry)) {
                return entry;
            }
        }
    }
    if (hasClientPoint(event)) {
        return { x: event.clientX, y: event.clientY };
    }
    return null;
}

/**
 * Whether a composed-path entry is an element, without relying on a particular
 * realm's `Element` constructor.
 *
 * @param entry - An entry from `composedPath()`.
 * @returns Whether the entry is an element.
 */
function isElement(entry: EventTarget): entry is Element {
    return typeof entry === 'object' && entry !== null && (entry as Node).nodeType === 1;
}

/**
 * Whether an event carries CSS viewport coordinates.
 *
 * @param event - The event to inspect.
 * @returns Whether `clientX` and `clientY` are numbers.
 */
function hasClientPoint(event: Event): event is Event & { clientX: number; clientY: number } {
    return 'clientX' in event
        && 'clientY' in event
        && typeof (event as { clientX: unknown }).clientX === 'number'
        && typeof (event as { clientY: unknown }).clientY === 'number';
}
