/**
 * Classifies a pointer hit as a node, an expander, or the background.
 *
 * This is a query used by {@link JmViewHandle.hitTarget}. It does not register
 * listeners, and it does not accept an `Event`.
 *
 * @packageDocumentation
 */

import type { JmHitTargetInput, JmHitTargetResult } from './handle.ts';

/** Class the view paints on a node element, including inside the shadow root. */
const NODE_CLASS = 'jsmind-node';

/** Class the view paints on the expander control. */
const EXPANDER_CLASS = 'jsmind-node-expander';

/** Attribute the view writes on both the node and its expander. */
const NODE_ID_ATTR = 'data-jm-node-id';

/**
 * Classifies an element or a viewport point against one view's host and shadow root.
 *
 * @param input - An element, or CSS viewport coordinates. Not an `Event`.
 * @param host - The host element from {@link JmViewHandle.getContainer}.
 * @param shadowRoot - This view's own shadow root.
 * @returns The most specific target at that element or point.
 */
export function hitTargetView(
    input: JmHitTargetInput,
    host: HTMLElement,
    shadowRoot: ShadowRoot
): JmHitTargetResult {
    if (isElementInput(input)) {
        return classifyElement(input, host);
    }
    return hitTargetPoint(input.x, input.y, host, shadowRoot);
}

/**
 * Whether the input is an element rather than a coordinate pair.
 *
 * Uses `nodeType` so the check does not depend on which realm `Element` was
 * loaded from — tests and the page can disagree on that constructor.
 *
 * @param input - The value passed to {@link hitTargetView}.
 * @returns Whether `input` is an element.
 */
function isElementInput(input: JmHitTargetInput): input is Element {
    return typeof input === 'object' && input !== null && (input as Node).nodeType === 1;
}

/**
 * Whether a node is an element, without using `instanceof Element`.
 *
 * @param node - A node on the ancestor walk.
 * @returns Whether the node is an element.
 */
function isElementNode(node: Node): node is Element {
    return node.nodeType === 1;
}

/**
 * Whether a node is a shadow root, so the walk can continue at its host.
 *
 * @param node - A node on the ancestor walk.
 * @returns Whether the node is a shadow root.
 */
function isShadowRoot(node: Node): node is ShadowRoot {
    return node.nodeType === 11 && 'host' in node;
}

/**
 * Looks up the topmost element at a viewport point in this view's shadow root.
 *
 * @param x - CSS viewport x, the same coordinate as `MouseEvent.clientX`.
 * @param y - CSS viewport y, the same coordinate as `MouseEvent.clientY`.
 * @param host - The host element from {@link JmViewHandle.getContainer}.
 * @param shadowRoot - This view's own shadow root.
 * @returns The classified hit, or `background` when nothing visible is there.
 */
function hitTargetPoint(
    x: number,
    y: number,
    host: HTMLElement,
    shadowRoot: ShadowRoot
): JmHitTargetResult {
    if (!isPointInsideHost(x, y, host)) {
        return { target: 'background' };
    }
    const hit = shadowRoot.elementFromPoint(x, y);
    if (!hit) {
        return { target: 'background' };
    }
    const classified = classifyElement(hit, host);
    if (classified.target !== 'background' && isWinningTargetHidden(hit, host)) {
        return { target: 'background' };
    }
    return classified;
}

/**
 * Whether a viewport point falls inside the host's bounding box.
 *
 * @param x - CSS viewport x.
 * @param y - CSS viewport y.
 * @param host - The host element.
 * @returns Whether the point is inside the host, inclusive of the edges.
 */
function isPointInsideHost(x: number, y: number, host: HTMLElement): boolean {
    const box = host.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

/**
 * Whether the expander or node that would win the walk is `visibility: hidden`.
 *
 * Hidden expanders are parked at `(0, 0)` and must not count as an expander
 * hit when a coordinate lands on them.
 *
 * @param start - The element `elementFromPoint` returned.
 * @param host - The host that bounds the walk.
 * @returns Whether the winning expander or node is hidden.
 */
function isWinningTargetHidden(start: Element, host: HTMLElement): boolean {
    let current: Node | null = start;
    while (current && current !== host) {
        if (isShadowRoot(current)) {
            current = current.host;
            continue;
        }
        if (isElementNode(current)) {
            if (
                current.classList.contains(EXPANDER_CLASS)
                || current.classList.contains(NODE_CLASS)
            ) {
                return isVisibilityHidden(current);
            }
        }
        current = current.parentNode;
    }
    return false;
}

/**
 * Whether an element is `visibility: hidden`.
 *
 * @param element - The expander or node to inspect.
 * @returns Whether its computed or inline visibility is `hidden`.
 */
function isVisibilityHidden(element: Element): boolean {
    const view = element.ownerDocument.defaultView;
    if (view && typeof view.getComputedStyle === 'function') {
        const visibility = view.getComputedStyle(element).visibility;
        if (visibility) {
            return visibility === 'hidden';
        }
    }
    return (element as HTMLElement).style.visibility === 'hidden';
}

/**
 * Walks from an element through ancestors, including a shadow root, and stops
 * at the host. Elements that are not inside this host are `background`.
 *
 * @param start - The element to classify.
 * @param host - The host that bounds the walk.
 * @returns The classified hit.
 */
function classifyElement(start: Element, host: HTMLElement): JmHitTargetResult {
    let current: Node | null = start;
    let result: JmHitTargetResult | null = null;
    while (current && current !== host) {
        if (isShadowRoot(current)) {
            current = current.host;
            continue;
        }
        if (isElementNode(current) && result === null) {
            if (current.classList.contains(EXPANDER_CLASS)) {
                result = resultFrom(current, 'expander');
            } else if (current.classList.contains(NODE_CLASS)) {
                result = resultFrom(current, 'node');
            }
        }
        current = current.parentNode;
    }
    if (current !== host) {
        return { target: 'background' };
    }
    return result ?? { target: 'background' };
}

/**
 * Reads `data-jm-node-id` from the winning element. A missing id is background.
 *
 * @param element - The expander or node that won the walk.
 * @param target - Which kind of target it is.
 * @returns The typed result, or `background` when the id is missing.
 */
function resultFrom(
    element: Element,
    target: 'expander' | 'node'
): JmHitTargetResult {
    const nodeId = element.getAttribute(NODE_ID_ATTR);
    if (!nodeId) {
        return { target: 'background' };
    }
    return { target, nodeId };
}
