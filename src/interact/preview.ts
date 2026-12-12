/**
 * The floating node, the hint line and the stand-in expander shown while a
 * node is being dragged.
 *
 * @remarks
 * This is preview only: it lives in the host page, never in the view's shadow
 * root, it takes no pointer events, and nothing here touches the model. The
 * real node stays where it is until the pointer is lifted and the gesture hands
 * the destination to `mind.moveNode`.
 *
 * @packageDocumentation
 */

import type { JmDragGhostBox, JmDragPlacementResult, JmDragTargetExpander } from './types.ts';

/** Class on the overlay that holds the ghost and the line. */
export const DRAG_PREVIEW_CLASS = 'jsmind-interact-preview';

/** Class on the ghost node. */
export const DRAG_GHOST_CLASS = 'jsmind-interact-ghost';

/** Class on the hint line SVG. */
export const DRAG_LINE_CLASS = 'jsmind-interact-line';

/** Class on the translucent expander drawn beside a target that has none. */
export const DRAG_EXPANDER_CLASS = 'jsmind-interact-expander';

/** How transparent the ghost is. */
const GHOST_OPACITY = '0.7';

/**
 * How transparent the stand-in expander is.
 *
 * @remarks
 * It is a promise about the lift, not a control: the reader is being told a
 * parent is about to exist there. Strong enough to read, lighter than the real
 * expander it will be replaced by.
 */
const EXPANDER_OPACITY = '0.5';

/**
 * The glyph a char-style expander draws once its node has children.
 *
 * From `src/view/view-styles.ts`, where it is the `content` of
 * `.jsmind-node-expander-expanded::after`. The lift gives the target its first
 * child, so the copy wears the expanded drawing rather than the folded one.
 */
const EXPANDER_EXPANDED_GLYPH = '\u229D';

/**
 * The count a number-style expander draws once the lift lands.
 *
 * The target is a leaf, so the node being dragged becomes its only child.
 */
const EXPANDER_CHILD_COUNT = '1';

/** Font and size the char glyph is drawn at, both fixed by the stylesheet. */
const EXPANDER_GLYPH_FONT = 'Arial, sans-serif';
const EXPANDER_GLYPH_SIZE = '18px';

/**
 * Border of a number-style expander, from `src/view/view-styles.ts`.
 *
 * Deliberately not a theme colour: the control is an affordance drawn beside
 * the node, so it keeps a neutral ring whatever tone the node wears.
 */
const EXPANDER_NUMBER_BORDER_COLOUR = '#666666';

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
     * Redraws the hint line and the stand-in expander from a drag placement
     * answer.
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

    // The stand-in expander. Its rules live in the map's shadow root, so the
    // appearance is written inline below instead of inherited; the map's scale
    // is applied as a transform, which is also how the real control gets it.
    const expander = doc.createElement('div');
    expander.className = DRAG_EXPANDER_CLASS;
    setStyle(expander, {
        'position': 'fixed',
        'left': '0',
        'top': '0',
        'box-sizing': 'border-box',
        'pointer-events': 'none',
        'overflow': 'hidden',
        'display': 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        'transform-origin': 'top left',
        'opacity': EXPANDER_OPACITY,
        'visibility': 'hidden',
    });

    overlay.append(svg, expander, ghost);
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

    /**
     * The expander's own metrics, read from the host once per drag.
     *
     * @remarks
     * The control's rules live in the map's shadow root, and the overlay sits
     * in the host page, so nothing here inherits them: they are read out and
     * written inline instead. Every length stays in layout pixels - the copy
     * carries the map's scale as a transform, exactly like the real control, so
     * none of them is multiplied by hand.
     *
     * The theme writes these onto the host as custom properties
     * (`applyThemeToHost`), which is why one read serves every target.
     *
     * @returns The declarations to copy, with the stylesheet's own values as
     * fallbacks for a host that carries no theme.
     */
    let look: {
        radius: string;
        fontSize: string;
        lineHeight: string;
        borderWidth: string;
        colour: string;
        fontFamily: string;
    } | null = null;
    const expanderLook = (): NonNullable<typeof look> => {
        if (look) {
            return look;
        }
        const view = doc.defaultView;
        const host = view ? view.getComputedStyle(options.container) : null;
        const custom = (name: string, fallback: string): string => {
            const value = host?.getPropertyValue(name).trim() ?? '';
            return value === '' ? fallback : value;
        };
        look = {
            radius: custom('--jm-expander-radius', '50%'),
            // The built-in theme's own values, for a host that carries none.
            fontSize: custom('--jm-expander-font-size', '8px'),
            lineHeight: custom('--jm-expander-line-height', '11px'),
            borderWidth: custom('--jm-expander-border-width', '1px'),
            // The control sets no colour of its own in the stylesheet; it wears
            // whatever the page hands the host, which is what this reads.
            colour: host?.color || 'inherit',
            fontFamily: host?.fontFamily || 'inherit',
        };
        return look;
    };

    /**
     * Puts the stand-in expander where the lift will give the target a real one.
     *
     * @param target - The box and drawing the placement answer asked for.
     */
    const showExpander = (target: JmDragTargetExpander): void => {
        const metrics = expanderLook();
        setStyle(expander, {
            'left': `${target.left}px`,
            'top': `${target.top}px`,
            'width': `${target.size}px`,
            'height': `${target.size}px`,
            'transform': `scale(${target.scale})`,
            'border-radius': metrics.radius,
            'color': metrics.colour,
        });
        if (target.style === 'number') {
            setStyle(expander, {
                'font-family': metrics.fontFamily,
                'font-size': metrics.fontSize,
                'line-height': metrics.lineHeight,
                'border': `${metrics.borderWidth} solid ${EXPANDER_NUMBER_BORDER_COLOUR}`,
            });
            expander.textContent = EXPANDER_CHILD_COUNT;
        } else {
            setStyle(expander, {
                'font-family': EXPANDER_GLYPH_FONT,
                'font-size': EXPANDER_GLYPH_SIZE,
                'line-height': '1',
                'border': 'none',
            });
            expander.textContent = EXPANDER_EXPANDED_GLYPH;
        }
        expander.style.visibility = 'visible';
    };

    const hideExpander = (): void => {
        expander.style.visibility = 'hidden';
    };

    const drawLine = (placement: JmDragPlacementResult): boolean => {
        if (!placement.allowed) {
            line.setAttribute('visibility', 'hidden');
            hideExpander();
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
        // A parent that already wears an expander needs no copy, and the root
        // never gets one: the answer carries a target only for a leaf.
        if (placement.expander) {
            showExpander(placement.expander);
        } else {
            hideExpander();
        }
        return true;
    };

    return {
        moveGhost(x: number, y: number): JmDragGhostBox {
            positionGhost(x, y);
            return { ...box };
        },
        drawLine,
        destroy(): void {
            // The stand-in expander is a child of the overlay, so it leaves the
            // page with it - no separate teardown to forget.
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
