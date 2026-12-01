/**
 * A small composedPath walk that tells `attach` whether a pointer landed on a
 * node, an expander, or the background.
 *
 * A later task may replace this with a fuller hit-test helper. For the
 * `viewport` group it is enough that a drag on a node and a drag on the
 * background can both be bound to pan.
 *
 * @packageDocumentation
 */

import type { InteractTarget } from './types.ts';

/** Class the view paints on a node element, including inside the shadow root. */
const NODE_CLASS = 'jsmind-node';

/** Class the view paints on the expander control. */
const EXPANDER_CLASS = 'jsmind-node-expander';

/**
 * Returns the most specific target on the event's composed path.
 *
 * The walk stops at `container` so a click on a sibling of the map is not
 * treated as a node. Expander is checked first: it may sit next to a node and
 * must not be classified as `node`.
 *
 * @param event - The pointer, click or wheel event.
 * @param container - The host element listeners are bound on.
 * @returns `expander`, `node`, or `background`.
 */
export function hitTarget(event: Event, container: HTMLElement): InteractTarget {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (const entry of path) {
        if (entry === container) {
            break;
        }
        if (!(entry instanceof Element)) {
            continue;
        }
        if (entry.classList.contains(EXPANDER_CLASS)) {
            return 'expander';
        }
        if (entry.classList.contains(NODE_CLASS)) {
            return 'node';
        }
    }
    return 'background';
}
