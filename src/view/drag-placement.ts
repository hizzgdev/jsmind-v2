/**
 * Chooses the parent a dragged node would join from the ghost's geometry,
 * rather than from what sits under the pointer.
 *
 * @remarks
 * The dragged node A is represented by its ghost. Its incoming point is the
 * midpoint of the ghost edge that faces the root: the ghost's left edge when
 * the ghost centre is right of the root centre, its right edge otherwise.
 * Every node that may become a parent offers its outgoing point, as the
 * arranger places it (`calculateNodeOutgoingPoint`; the root's is its centre).
 * The parent B is the candidate whose outgoing point is nearest to A.incoming,
 * with no distance limit.
 *
 * The sibling position and the root side are the ones {@link destinationOf}
 * computes, measured from the ghost's centre instead of the pointer.
 *
 * Preview and lift both read this one answer, so a drawn hint line and "the
 * lift attaches to B" are the same thing.
 *
 * @packageDocumentation
 */

import type { Arranger } from '../arranger/index.ts';
import type { JmMind } from '../model/mind.ts';
import type { JmNode } from '../model/data/node.ts';
import { destinationOf, isRendered, withOutgoingSide } from './hit-placement.ts';
import type {
    JmDragGhostBox,
    JmDragPlacementResult,
    JmViewportPoint,
} from './handle.ts';

/**
 * Maps a layout point, as the arranger reports it, to CSS viewport pixels.
 */
export type LayoutToViewport = (point: { x: number; y: number }) => JmViewportPoint;

/**
 * Works out which parent the dragged node would join, given where its ghost is.
 *
 * @param movingNodeId - Id of the node being dragged.
 * @param ghost - The ghost's box, in CSS viewport pixels.
 * @param mind - The map on screen, or null when none is open.
 * @param shadowRoot - This view's own shadow root.
 * @param arranger - The layout that places outgoing points.
 * @param toViewport - Converts a layout point to CSS viewport pixels.
 * @returns The chosen parent with the hint line ends, or why there is none.
 *
 * @internal
 */
export function dragPlacementView(
    movingNodeId: string,
    ghost: JmDragGhostBox,
    mind: JmMind | null,
    shadowRoot: ShadowRoot,
    arranger: Arranger,
    toViewport: LayoutToViewport
): JmDragPlacementResult {
    if (!mind) {
        return { allowed: false, reason: 'missing-node' };
    }
    const moving = mind.findNodeById(movingNodeId);
    if (!moving) {
        return { allowed: false, reason: 'missing-node' };
    }
    if (moving.id === mind.root.id) {
        return { allowed: false, reason: 'root' };
    }

    const rootCentre = toViewport(arranger.calculateNodeOutgoingPoint(mind.root));
    const ghostCentre = {
        x: ghost.left + ghost.width / 2,
        y: ghost.top + ghost.height / 2,
    };
    // A.incoming: the ghost edge facing the root.
    const incoming: JmViewportPoint = {
        x: ghostCentre.x >= rootCentre.x ? ghost.left : ghost.left + ghost.width,
        y: ghostCentre.y,
    };

    let best: { node: JmNode; outgoing: JmViewportPoint; distance: number } | null = null;
    for (const candidate of visibleSubtree(mind.root, arranger)) {
        if (candidate.id === moving.id || candidate.isDescendant(moving)) {
            continue;
        }
        if (!isRendered(candidate, shadowRoot)) {
            continue;
        }
        const outgoing = toViewport(arranger.calculateNodeOutgoingPoint(candidate));
        const distance = Math.hypot(outgoing.x - incoming.x, outgoing.y - incoming.y);
        if (!best || distance < best.distance) {
            best = { node: candidate, outgoing, distance };
        }
    }
    if (!best) {
        return { allowed: false, reason: 'missing-node' };
    }

    const dest = withOutgoingSide(
        destinationOf(moving, best.node, mind, ghostCentre, shadowRoot),
        best.node
    );
    return {
        allowed: true,
        dest,
        line: { from: incoming, to: best.outgoing },
    };
}

/**
 * The root and every node below it that the layout shows, in tree order.
 *
 * A folded node's descendants are left out, and so is anything under them.
 *
 * @param root - The root of the map.
 * @param arranger - The layout that knows which nodes are shown.
 * @returns The shown nodes.
 */
function visibleSubtree(root: JmNode, arranger: Arranger): JmNode[] {
    const shown: JmNode[] = [];
    const visit = (node: JmNode): void => {
        if (!arranger.isNodeVisible(node)) {
            return;
        }
        shown.push(node);
        for (const child of node.children) {
            visit(child);
        }
    };
    visit(root);
    return shown;
}
