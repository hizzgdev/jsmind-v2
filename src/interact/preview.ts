/**
 * The floating node and the hint line shown while a node is being dragged.
 *
 * @remarks
 * This is preview only: it lives in the host page, never in the view's shadow
 * root, it takes no pointer events, and nothing here touches the model. The
 * real node stays where it is until the pointer is lifted and the gesture hands
 * the destination to `mind.moveNode`.
 *
 * @packageDocumentation
 */

import type { JmHitPlacementResult } from './types.ts';

/** Class on the overlay that holds the ghost and the line. */
export const DRAG_PREVIEW_CLASS = 'jsmind-interact-preview';

/** Class on the ghost node. */
export const DRAG_GHOST_CLASS = 'jsmind-interact-ghost';

/** Class on the hint line SVG. */
export const DRAG_LINE_CLASS = 'jsmind-interact-line';

/** How transparent the ghost is. */
const GHOST_OPACITY = '0.7';

/** Stroke of a placement that would be accepted. */
const LINE_COLOUR_ALLOWED = 'rgba(0, 0, 0, 0.3)';

/** Stroke of a placement that would be refused. */
const LINE_COLOUR_REFUSED = 'rgba(255, 51, 51, 0.6)';

/** Stroke width of the hint line, in CSS pixels. */
const LINE_WIDTH = 4;

/**
 * `outgoingSide` of a parent whose children grow to its right
 * (`JmNodeSide.SideA`). The other value, `SideB` (`-1`), is to the left.
 */
const OUTGOING_SIDE_RIGHT = 1;

/**
 * Above the map's own layers. The host creates no stacking context of its own,
 * so the shadow root's `.jsmind-nodes` (z-index 2) and `.jsmind-edges`
 * (z-index 1) compete in the document's, and an overlay at 1 would paint under
 * them.
 */
const OVERLAY_Z_INDEX = '3';

/**
 * A live preview: one ghost following the pointer and one line to the node a
 * drop would land on, if any.
 *
 * @public
 */
export interface DragPreview {
    /**
     * Moves the ghost to the pointer and redraws the line.
     *
     * @param x - Pointer x, in CSS viewport coordinates.
     * @param y - Pointer y, in CSS viewport coordinates.
     * @param placement - The latest `hitPlacement` answer for this point.
     * @returns Whether a lift now would attach the dragged node to the
     * candidate parent: the placement is allowed and the hint line is drawn,
     * which is only when the ghost sits wholly on the parent's outgoing side.
     */
    update(x: number, y: number, placement: JmHitPlacementResult): boolean;

    /** Removes the overlay from the document. Safe to call more than once. */
    destroy(): void;
}

/**
 * What the preview needs to draw itself.
 *
 * @public
 */
export interface DragPreviewOptions {
    /** The map's host element, used to find the node a drop would land on. */
    container: HTMLElement;
    /** The dragged node's text, copied into the ghost. */
    text: string;
    /** Width of the ghost, from the source node's box. */
    width: number;
    /** Height of the ghost, from the source node's box. */
    height: number;
    /** Offset from the pointer to the ghost's left edge, from `pointerdown`. */
    grabX: number;
    /** Offset from the pointer to the ghost's top edge, from `pointerdown`. */
    grabY: number;
    /** Pointer x when the ghost is created. */
    x: number;
    /** Pointer y when the ghost is created. */
    y: number;
}

/**
 * Creates the overlay, puts it in the document, and returns the handle the
 * gesture updates and tears down.
 *
 * @param options - The source node's box, text and grab offset.
 * @returns The live preview.
 */
export function createDragPreview(options: DragPreviewOptions): DragPreview {
    const doc = options.container.ownerDocument;
    const overlay = doc.createElement('div');
    overlay.className = DRAG_PREVIEW_CLASS;
    setStyle(overlay, {
        'position': 'fixed',
        'inset': '0',
        'pointer-events': 'none',
        'z-index': OVERLAY_Z_INDEX,
    });

    const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', DRAG_LINE_CLASS);
    setStyle(svg as unknown as HTMLElement, {
        'position': 'absolute',
        'left': '0',
        'top': '0',
        'width': '100%',
        'height': '100%',
        'pointer-events': 'none',
    });
    const line = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('stroke-width', String(LINE_WIDTH));
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('visibility', 'hidden');
    svg.append(line);

    const ghost = doc.createElement('div');
    ghost.className = DRAG_GHOST_CLASS;
    setStyle(ghost, {
        'position': 'fixed',
        'left': '0',
        'top': '0',
        'box-sizing': 'border-box',
        'width': `${Math.round(options.width)}px`,
        'height': `${Math.round(options.height)}px`,
        'pointer-events': 'none',
        'opacity': GHOST_OPACITY,
        'overflow': 'hidden',
        'display': 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        'border-radius': '4px',
        'border': '1px solid rgba(0, 0, 0, 0.25)',
        'background': '#ffffff',
    });
    // Text only: the source node's markup is the view's business and must not
    // be copied into the host page.
    ghost.textContent = options.text;

    overlay.append(svg, ghost);
    doc.body.append(overlay);

    let box = {
        left: options.x - options.grabX,
        top: options.y - options.grabY,
        width: Math.round(options.width),
        height: Math.round(options.height),
    };

    const positionGhost = (x: number, y: number): void => {
        box = {
            left: x - options.grabX,
            top: y - options.grabY,
            width: Math.round(options.width),
            height: Math.round(options.height),
        };
        ghost.style.left = `${box.left}px`;
        ghost.style.top = `${box.top}px`;
    };
    positionGhost(options.x, options.y);

    const drawLine = (placement: JmHitPlacementResult): boolean => {
        const reason = placement.allowed ? null : placement.reason;
        const parentId = placement.dest?.parentId;
        if (parentId === undefined || reason === 'empty' || reason === 'root' || reason === 'missing-node') {
            line.setAttribute('visibility', 'hidden');
            return false;
        }
        const parent = nodeElementOf(options.container, parentId);
        if (!parent) {
            line.setAttribute('visibility', 'hidden');
            return false;
        }
        const target = parent.getBoundingClientRect();
        // The parent end sits on the parent's outgoing edge, where the real
        // line to a new child starts. That edge follows the parent's branch,
        // not where the ghost happens to be: a left-branch parent (SideB)
        // grows children to its left, a right-branch one (SideA) to its right.
        // The ghost end is the ghost's edge facing that point.
        const outgoingSide = placement.dest?.outgoingSide;
        if (outgoingSide === undefined) {
            // Without the parent's outgoing side there is no honest edge to
            // anchor to, and guessing from where the ghost is would pick the
            // incoming edge half the time.
            line.setAttribute('visibility', 'hidden');
            return false;
        }
        const outgoingToTheRight = outgoingSide === OUTGOING_SIDE_RIGHT;
        const from = {
            x: outgoingToTheRight ? box.left : box.left + box.width,
            y: box.top + box.height / 2,
        };
        const to = {
            x: outgoingToTheRight ? target.right : target.left,
            y: target.top + target.height / 2,
        };
        line.setAttribute('x1', String(from.x));
        line.setAttribute('y1', String(from.y));
        line.setAttribute('x2', String(to.x));
        line.setAttribute('y2', String(to.y));
        line.setAttribute('stroke', placement.allowed ? LINE_COLOUR_ALLOWED : LINE_COLOUR_REFUSED);
        // The line is only meaningful while the ghost (A) sits wholly on the
        // parent's (B) outgoing side, clear of B. Then, and only then, A's
        // incoming edge (the ghost edge facing B) is beyond B's outgoing edge:
        //   left branch:  A.incoming.x < B.outgoing.x
        //   right branch: A.incoming.x > B.outgoing.x
        // While the ghost overlaps B, or sits on B's incoming side (towards
        // the root), those no longer hold and the line would run back across
        // the nodes, so it is not drawn.
        //
        // The gesture applies the same answer on the lift: it only hands the
        // placement to `moveNode` when this returns true, so a hint line to an
        // allowed parent and "a lift attaches to that parent" are one thing.
        const ghostClearsParent = outgoingToTheRight ? from.x > to.x : from.x < to.x;
        if (!ghostClearsParent) {
            line.setAttribute('visibility', 'hidden');
            return false;
        }
        line.setAttribute('visibility', 'visible');
        return placement.allowed;
    };

    return {
        update(x: number, y: number, placement: JmHitPlacementResult): boolean {
            positionGhost(x, y);
            return drawLine(placement);
        },
        destroy(): void {
            overlay.remove();
        },
    };
}

/**
 * Finds the element the view painted for one node id.
 *
 * @param container - The map's host element.
 * @param nodeId - The node id from a placement.
 * @returns The element, or null when it is not painted.
 */
function nodeElementOf(container: HTMLElement, nodeId: string): Element | null {
    const root = container.shadowRoot;
    if (!root) {
        return null;
    }
    const escaped = nodeId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return root.querySelector(`.jsmind-node[data-jm-node-id="${escaped}"]`);
}

/**
 * Writes a set of style declarations without going through `cssText`, so a
 * future value cannot break the rest of them.
 *
 * @param element - The element to style.
 * @param declarations - Property/value pairs.
 */
function setStyle(element: HTMLElement, declarations: Record<string, string>): void {
    for (const [property, value] of Object.entries(declarations)) {
        element.style.setProperty(property, value);
    }
}
