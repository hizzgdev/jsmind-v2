/**
 * Works out where a dragged node would land: the destination `mind.moveNode`
 * takes, or the reason it cannot be handed over.
 *
 * This is a query used by {@link JmViewHandle.hitPlacement}. It does not
 * register listeners, it does not accept an `Event`, and it does not write to
 * the model: applying the answer stays `moveNode`'s job, which is what keeps
 * the pointer path and the edit-a-file path the same path.
 *
 * @packageDocumentation
 */

import { JmNodeSide, type JmNode } from '../model/data/node.ts';
import type { JmMind } from '../model/mind.ts';
import { hitTargetView } from './hit-target.ts';
import type { JmHitPlacementDest, JmHitPlacementResult, JmHitTargetInput } from './handle.ts';

/** Class the view paints on a node element, including inside the shadow root. */
const NODE_CLASS = 'jsmind-node';

/** Attribute the view writes on both the node and its expander. */
const NODE_ID_ATTR = 'data-jm-node-id';

/**
 * Works out the placement of one node at one element or point.
 *
 * @param movingNodeId - Id of the node being dragged.
 * @param input - An element, or CSS viewport coordinates. Not an `Event`.
 * @param mind - The map on screen, or null when none is open.
 * @param host - The host element from {@link JmViewHandle.getContainer}.
 * @param shadowRoot - This view's own shadow root.
 * @returns Whether the drop is allowed, with the destination when there is a
 * candidate parent to name.
 */
export function hitPlacementView(
    movingNodeId: string,
    input: JmHitTargetInput,
    mind: JmMind | null,
    host: HTMLElement,
    shadowRoot: ShadowRoot
): JmHitPlacementResult {
    if (!mind) {
        return { allowed: false, reason: 'missing-node' };
    }
    const moving = mind.findNodeById(movingNodeId);
    if (!moving) {
        return { allowed: false, reason: 'missing-node' };
    }
    if (moving.id === mind.root.id) {
        // The root is not movable, and `moveNode` answers it with a silent
        // no-op. Reporting it here keeps a gesture from even trying.
        return { allowed: false, reason: 'root' };
    }

    // The candidate parent comes from the existing classification, so a
    // hidden node or a folded-away child can never become one.
    const hit = hitTargetView(input, host, shadowRoot);
    if (hit.target === 'background') {
        return { allowed: false, reason: 'empty' };
    }
    const parent = mind.findNodeById(hit.nodeId);
    if (!parent) {
        return { allowed: false, reason: 'empty' };
    }

    const point = dropPointOf(input);
    const dest = withOutgoingSide(destinationOf(moving, parent, mind, point, shadowRoot), parent);

    if (parent.id === moving.id) {
        return { allowed: false, reason: 'self', dest };
    }
    if (parent.isDescendant(moving)) {
        // This is the one destination `moveNode` throws on, so the query has
        // to refuse it before a gesture can hand it over.
        return { allowed: false, reason: 'descendant', dest };
    }
    return { allowed: true, dest };
}

/**
 * The point a drop is measured from.
 *
 * A coordinate pair is used as given. An element carries no pointer position,
 * so the centre of its own box stands in for one - the same point a reader who
 * clicked that element would be looking at.
 *
 * @param input - The value passed to {@link hitPlacementView}.
 * @returns A point in CSS viewport coordinates.
 */
function dropPointOf(input: JmHitTargetInput): { x: number; y: number } {
    if (isElementInput(input)) {
        const box = input.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    }
    return { x: input.x, y: input.y };
}

/**
 * Whether the input is an element rather than a coordinate pair.
 *
 * Uses `nodeType` so the check does not depend on which realm `Element` was
 * loaded from.
 *
 * @param input - The value passed to {@link hitPlacementView}.
 * @returns Whether `input` is an element.
 */
function isElementInput(input: JmHitTargetInput): input is Element {
    return typeof input === 'object' && input !== null && (input as Node).nodeType === 1;
}

/**
 * Builds the destination for one candidate parent.
 *
 * The position is computed against the parent's children with the dragged node
 * taken out, which is the array `moveNode` reads: `_repositionNode` removes the
 * node before inserting at that index, and `_addNodeToParent` inserts into a
 * list the node is not in yet.
 *
 * @param moving - The node being dragged.
 * @param parent - The candidate new parent.
 * @param mind - The map on screen.
 * @param point - The drop point, in CSS viewport coordinates.
 * @param shadowRoot - This view's own shadow root.
 * @returns The destination.
 */
export function destinationOf(
    moving: JmNode,
    parent: JmNode,
    mind: JmMind,
    point: { x: number; y: number },
    shadowRoot: ShadowRoot
): JmHitPlacementDest {
    const isRoot = parent.id === mind.root.id;
    const side = isRoot ? sideFor(point, parent, shadowRoot) : undefined;
    const order = parent.children.filter((child) => child.id !== moving.id);
    const siblings = order
        .filter((child) => !isRoot || child.side === side)
        .filter((child) => isRendered(child, shadowRoot))
        .sort((a, b) => centreY(a, shadowRoot) - centreY(b, shadowRoot));

    let position = order.length;
    for (const sibling of siblings) {
        if (point.y < centreY(sibling, shadowRoot)) {
            position = order.findIndex((child) => child.id === sibling.id);
            break;
        }
    }

    if (isRoot && position === order.length) {
        // Below the root the children of one side keep their array order, so
        // appending on that side means right after its last visible child
        // rather than at the end of the interleaved list.
        const last = lastIndexOnSide(order, side);
        if (last >= 0) {
            position = last + 1;
        }
    }

    if (side === undefined) {
        return { parentId: parent.id, position };
    }
    return { parentId: parent.id, position, side };
}

/**
 * Records which edge of the candidate parent its children grow out of.
 *
 * This only adds `outgoingSide` for the drag preview; `parentId`, `position`
 * and `side` are returned exactly as {@link destinationOf} decided them.
 *
 * @param dest - The destination {@link destinationOf} built.
 * @param parent - The candidate new parent.
 * @returns The same destination, with `outgoingSide` when it is known.
 */
export function withOutgoingSide(dest: JmHitPlacementDest, parent: JmNode): JmHitPlacementDest {
    // The root has children on both sides, so the drop side decides. Any other
    // parent is laid out on one branch, which is the side the arranger uses
    // for its outgoing point.
    const outgoingSide = parent.isRoot() ? dest.side : branchSideOf(parent);
    if (outgoingSide !== JmNodeSide.SideA && outgoingSide !== JmNodeSide.SideB) {
        return dest;
    }
    return { ...dest, outgoingSide };
}

/**
 * The branch a non-root parent is laid out on.
 *
 * The arranger copies the root child's side down its subtree into the layout
 * side, so that is read first. Before a layout has run it is still `Center`,
 * and then the branch is found by walking up to the root's child.
 *
 * @param parent - A candidate parent that is not the root.
 * @returns `SideA` or `SideB`, or `Center` when neither can be told.
 */
function branchSideOf(parent: JmNode): JmNodeSide {
    const layoutSide = parent._data.layout.side;
    if (layoutSide === JmNodeSide.SideA || layoutSide === JmNodeSide.SideB) {
        return layoutSide;
    }
    let branch = parent;
    while (branch.parent && !branch.parent.isRoot()) {
        branch = branch.parent;
    }
    return branch.side;
}

/**
 * Which side of the root a drop point falls on.
 *
 * @param point - The drop point, in CSS viewport coordinates.
 * @param root - The root node.
 * @param shadowRoot - This view's own shadow root.
 * @returns `SideA` at or right of the root's horizontal centre, `SideB` left
 * of it. With no root box to read, `SideA`, which is the side a new child
 * defaults to.
 */
function sideFor(
    point: { x: number; y: number },
    root: JmNode,
    shadowRoot: ShadowRoot
): JmNodeSide {
    const box = boxOf(root, shadowRoot);
    if (!box) {
        return JmNodeSide.SideA;
    }
    return point.x >= box.left + box.width / 2 ? JmNodeSide.SideA : JmNodeSide.SideB;
}

/**
 * Index of the last child on one root side.
 *
 * @param order - The parent's children with the dragged node taken out.
 * @param side - The side being appended to.
 * @returns The index, or -1 when that side has no children.
 */
function lastIndexOnSide(order: readonly JmNode[], side: JmNodeSide | undefined): number {
    for (let index = order.length - 1; index >= 0; index -= 1) {
        if (order[index]?.side === side) {
            return index;
        }
    }
    return -1;
}

/**
 * Whether a node is drawn rather than hidden by a fold.
 *
 * Only a hidden node is skipped: a node whose box has not been measured yet
 * still holds its place in the order.
 *
 * @param node - The node to check.
 * @param shadowRoot - This view's own shadow root.
 * @returns Whether the node has an element that is not `visibility: hidden`.
 */
export function isRendered(node: JmNode, shadowRoot: ShadowRoot): boolean {
    const element = nodeElement(node.id, shadowRoot);
    if (!element) {
        return false;
    }
    const view = element.ownerDocument.defaultView;
    if (view && typeof view.getComputedStyle === 'function') {
        return view.getComputedStyle(element).visibility !== 'hidden';
    }
    return (element as HTMLElement).style.visibility !== 'hidden';
}

/**
 * The vertical centre of a node's box.
 *
 * @param node - The node to measure.
 * @param shadowRoot - This view's own shadow root.
 * @returns The centre in CSS viewport coordinates, or 0 with no box to read.
 */
function centreY(node: JmNode, shadowRoot: ShadowRoot): number {
    const box = boxOf(node, shadowRoot);
    return box ? box.top + box.height / 2 : 0;
}

/**
 * The box of a node's element.
 *
 * @param node - The node to measure.
 * @param shadowRoot - This view's own shadow root.
 * @returns The rectangle, or null when the node has no element.
 */
function boxOf(node: JmNode, shadowRoot: ShadowRoot): DOMRect | null {
    const element = nodeElement(node.id, shadowRoot);
    return element ? element.getBoundingClientRect() : null;
}

/**
 * Finds the element the view painted for one node id.
 *
 * @param nodeId - The node id read from a hit or from the model.
 * @param shadowRoot - This view's own shadow root.
 * @returns The element, or null when that node is not painted.
 */
function nodeElement(nodeId: string, shadowRoot: ShadowRoot): Element | null {
    const escaped = nodeId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return shadowRoot.querySelector(`.${NODE_CLASS}[${NODE_ID_ATTR}="${escaped}"]`);
}
