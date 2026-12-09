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

import type { JmDragGhostBox, JmDragPlacementResult } from './types.ts';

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

/** Stroke width of the hint line, in CSS pixels. */
const LINE_WIDTH = 4;

/**
 * Above the map's own layers. The host creates no stacking context of its own,
 * so the shadow root's `.jsmind-nodes` (z-index 2) and `.jsmind-edges`
 * (z-index 1) compete in the document's, and an overlay at 1 would paint under
 * them.
 */
const OVERLAY_Z_INDEX = '3';

/**
 * A live preview: one ghost following the pointer and one line to the parent
 * a lift would attach the dragged node to, if any.
 *
 * @public
 */
export interface DragPreview {
    /**
     * Moves the ghost to the pointer.
     *
     * @param x - Pointer x, in CSS viewport coordinates.
     * @param y - Pointer y, in CSS viewport coordinates.
     * @returns The ghost's box after the move, in CSS viewport coordinates.
     */
    moveGhost(x: number, y: number): JmDragGhostBox;

    /**
     * Redraws the hint line from a drag placement answer.
     *
     * @param placement - The latest `dragPlacement` answer for the ghost.
     * @returns Whether a lift now would attach the dragged node to the parent
     * the answer names: the answer is allowed and carries a hint line.
     */
    drawLine(placement: JmDragPlacementResult): boolean;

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

    const drawLine = (placement: JmDragPlacementResult): boolean => {
        if (!placement.allowed) {
            line.setAttribute('visibility', 'hidden');
            return false;
        }
        // The gesture commits this same answer on the lift, so the line is on
        // screen exactly while a lift would attach the dragged node to the
        // parent it ends on.
        line.setAttribute('x1', String(placement.line.from.x));
        line.setAttribute('y1', String(placement.line.from.y));
        line.setAttribute('x2', String(placement.line.to.x));
        line.setAttribute('y2', String(placement.line.to.y));
        line.setAttribute('stroke', LINE_COLOUR_ALLOWED);
        line.setAttribute('visibility', 'visible');
        return true;
    };

    return {
        moveGhost(x: number, y: number): JmDragGhostBox {
            positionGhost(x, y);
            return { ...box };
        },
        drawLine,
        destroy(): void {
            overlay.remove();
        },
    };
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
