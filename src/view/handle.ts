/**
 * The view's capabilities, as the application layer sees them.
 *
 * `JsMind` needs to render the map to an image, and will later need to move the
 * viewport around. Those are things only the view can do, and things the mind
 * model knows nothing about. Rather than hold a `JmView` - which would make the
 * application layer depend on a concrete class, its lifecycle and its internals
 * - it holds this.
 *
 * What belongs here: operations that change **only how the map is displayed**.
 * Panning does not change the map. Zooming does not change the map. Exporting
 * does not change the map.
 *
 * What does not belong here: anything that changes the mind. Folding a node is a
 * change to `node.folded`; moving a node is a change to the tree. Both already
 * have a path - mutate the model, and the registered observer updates the view.
 * Routing them through here instead would give the same data two ways to reach
 * the renderer, and the interactive path would stop being the path an agent
 * takes when it edits the same file.
 *
 * Also not here: coordinate arithmetic. Mapping a pointer position to a node or
 * to a map position depends on the view's own offsets, and the view is what
 * handles pointers; exposing those helpers would expose the internals without
 * the callers needing them.
 *
 * @packageDocumentation
 */

import type { JmExportImageOptions, JmExportImageResult } from './export.ts';
import type { JmNodeSide } from '../model/data/node.ts';
import type { JmViewportMode } from '../common/option.ts';

export type { JmViewportMode };

/**
 * Which mismatch between the map and its box a fit corrects.
 *
 * @remarks
 * A map and a box can disagree in two ways, and they want different answers: a
 * map too large to show whole has to be scaled down, and a map smaller than the
 * box may be scaled up to fill it - or left at its natural size, which is what
 * a viewer showing text wants. {@link JmViewHandle.fitToView} takes one of these
 * and does that one thing, never the other; leaving it out corrects both.
 *
 * @public
 */
export type JmFitToViewMode = 'shrink' | 'expand';

/**
 * Where the view is looking, how large it renders the map, and how much of it the box shows.
 *
 * @public
 */
export interface JmViewport {
    /**
     * Map-space x shown at the viewport's left edge.
     *
     * @remarks
     * A position in the map, not a scroll offset: it is the number
     * {@link JmViewHandle.panTo} writes, so what a caller reads here is what it
     * can put back there. In `'native'` mode it is always 0 - nothing writes it
     * there, and the browser's scroll offset is not reported as an origin. See
     * {@link JmViewport.mode}.
     */
    x: number;
    /** Map-space y shown at the viewport's top edge. See {@link JmViewport.x}. */
    y: number;
    /** Current zoom factor, 1 being unscaled. */
    scale: number;
    /** Visible width in CSS pixels. */
    width: number;
    /** Visible height in CSS pixels. */
    height: number;
    /**
     * Whether the library can move the map at this zoom.
     *
     * @remarks
     * In `'viewport'` mode, `true` while the content overflows the visible box
     * on at least one axis - exactly when {@link JmViewHandle.panTo} is allowed
     * to change the origin. A caller deciding *before* a gesture starts needs
     * this, because the browser settles `touch-action` before the first
     * touchmove: a map that fits should hand the gesture to the page rather
     * than swallow a drag that can only be a no-op. Asking here is also what
     * keeps that caller from measuring the content itself, which would fork the
     * layout from the view's own.
     *
     * In `'native'` mode it is always `false`: the browser is scrolling the
     * map, and the clamp that would otherwise answer this has no band to work
     * in. The question it answers is "can the library move the map", not "can
     * the picture move" - in that mode the browser moves it.
     */
    canPan: boolean;
    /**
     * Which mechanism owns the box. See {@link JmViewportMode}.
     *
     * @remarks
     * Reported so a host or a test can assert the mode instead of reading
     * `overflow`, which is an implementation detail. In `'native'` mode `x`,
     * `y` and `scale` are the identity: no command can move the origin there,
     * and the browser's scroll offset is deliberately not reported as one.
     */
    mode: JmViewportMode;
}

/**
 * A point in the view's own box, measured from its top-left corner.
 *
 * @remarks
 * This is not a map coordinate and not a page coordinate: it is what a pointer
 * event carries once the box's own origin has been subtracted, which is the one
 * thing a caller holding a pointer has to work out. Turning it into a map
 * position is the view's job, and {@link JmViewHandle.zoomTo} is the only place
 * it crosses back in.
 *
 * @public
 */
export interface JmViewportAnchor {
    /** Horizontal position in the view's own box, in pixels. */
    x: number;
    /** Vertical position in the view's own box, in pixels. */
    y: number;
}


/**
 * An element, or a point in CSS viewport coordinates, to classify.
 *
 * @remarks
 * `x` / `y` are the same coordinates as `MouseEvent.clientX` / `clientY` and
 * `ShadowRoot.elementFromPoint`. They are not map-space coordinates, and they
 * are not offsets from the container; a caller that has container offsets
 * converts them first. This query does not accept an `Event`.
 *
 * @public
 */
export type JmHitTargetInput = Element | { x: number; y: number };

/**
 * What {@link JmViewHandle.hitTarget} found at an element or a point.
 *
 * @remarks
 * `expander` and `node` include the id from the winning element's
 * `data-jm-node-id`. A miss, a point outside the host, a hit with no id, or a
 * `visibility: hidden` expander or node — including hidden expanders parked
 * at `(0, 0)` — is `{ target: 'background' }`.
 *
 * @public
 */
export type JmHitTargetResult =
    | { target: 'expander'; nodeId: string }
    | { target: 'node'; nodeId: string }
    | { target: 'background' };

/**
 * Where a dragged node would land, in the shape {@link JmMind.moveNode} takes.
 *
 * @remarks
 * `position` is an index into the new parent's `children` with the dragged
 * node taken out, which is exactly the index `moveNode` reads. `side` is
 * written only when the new parent is the root: below the root the arranger
 * decides the layout side from the parent's branch, so a side there would mean
 * nothing.
 *
 * @public
 */
export interface JmHitPlacementDest {
    /** Id of the node that would become the dragged node's parent. */
    parentId: string;
    /** Index among that parent's children, the dragged node removed. */
    position: number;
    /** Which side of the root the node would join, when the parent is the root. */
    side?: JmNodeSide;
}

/**
 * Why a drop cannot be handed to `moveNode`.
 *
 * @remarks
 * `missing-node` means the map is not open or the id is not in it, `root` that
 * the drag started on the root, `self` and `descendant` that the candidate
 * parent is the dragged node or one of its descendants, and `empty` that
 * nothing visible was hit.
 *
 * @public
 */
export type JmHitPlacementReason = 'missing-node' | 'root' | 'self' | 'descendant' | 'empty';

/**
 * The answer to {@link JmViewHandle.hitPlacement}.
 *
 * @remarks
 * A refused placement can still carry `dest`. This happens when the drop is on
 * the dragged node itself, or on one of its descendants. `dest` says which node
 * it would be placed under, and at which position.
 *
 * @public
 */
export type JmHitPlacementResult =
    | { allowed: true; dest: JmHitPlacementDest }
    | { allowed: false; reason: JmHitPlacementReason; dest?: JmHitPlacementDest };

/**
 * A point in CSS viewport pixels, the space `getBoundingClientRect()` reports.
 *
 * @internal
 */
export interface JmViewportPoint {
    x: number;
    y: number;
}

/**
 * The box of the drag ghost, in CSS viewport pixels.
 *
 * @internal
 */
export interface JmDragGhostBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * A stand-in expander drawn beside a drop target that shows none of its own.
 *
 * @remarks
 * A leaf wears no expander, but a lift would make it a parent, so the gesture
 * draws a translucent copy beside it. `left`/`top` are the box the real
 * control would occupy, in CSS viewport pixels: the same layout point
 * `placeNodeExpander` paints it at, mapped to the viewport. `size` and `style`
 * are the control's own geometry, taken before the map's scale — the preview
 * applies `scale` itself, the way the map's transform does to the real
 * control, so the copy keeps the stylesheet's metrics (radius, glyph, border)
 * at any zoom.
 *
 * @internal
 */
export interface JmDragTargetExpander {
    /** Left edge of the control, in CSS viewport pixels. */
    left: number;
    /** Top edge of the control, in CSS viewport pixels. */
    top: number;
    /** Side length of the control before the map's scale, in layout pixels. */
    size: number;
    /** The factor the map paints at, which the preview scales the copy by. */
    scale: number;
    /** Which of the two expander drawings this map uses. */
    style: 'char' | 'number';
}

/**
 * The answer to {@link JmViewHandle.dragPlacement}: the parent a dragged node
 * would join on the lift, the two ends of the hint line that shows it, and -
 * when that parent shows no expander of its own - where to draw a stand-in.
 *
 * @remarks
 * `line.from` is the dragged node's incoming point (the ghost edge facing the
 * root) and `line.to` is the chosen parent's outgoing point. A line is present
 * exactly when `allowed` is true.
 *
 * `expander` is present only when the chosen parent is a non-root node with no
 * children: it shows nothing beside it yet, so the preview has to say that the
 * lift will put a parent there. The root never gets one, and neither does a
 * node that already wears a real expander.
 *
 * @internal
 */
export type JmDragPlacementResult =
    | {
        allowed: true;
        dest: JmHitPlacementDest;
        line: { from: JmViewportPoint; to: JmViewportPoint };
        expander?: JmDragTargetExpander;
    }
    | {
        allowed: false;
        reason: 'missing-node' | 'root';
    };

/**
 * What the application layer is allowed to ask of the view.
 *
 * @public
 */
export interface JmViewHandle {
    /**
     * Renders the currently displayed map to an image.
     *
     * @param options - Scale, format and quality.
     * @returns The encoded image plus its dimensions.
     */
    capture(options?: JmExportImageOptions): Promise<JmExportImageResult>;

    /**
     * Changes the zoom factor: a point stays put on an axis the map overflows, and an axis the map fits is centred.
     *
     * @remarks
     * The anchor is explicit because a zoom has to keep something fixed, and
     * which something decides how the gesture feels: a wheel zooms about the
     * pointer, a control without a pointer position zooms about the middle of
     * the box. Passing the anchor in keeps the two from being mixed by accident,
     * and keeps the mapping from a screen point to a map point inside the view.
     *
     * The held point is honoured while the map still overflows the box on that
     * axis. Where the map fits an axis, the origin is the middle instead - so a
     * zoom cannot leave a map off a box it would otherwise fit, the state no
     * pan can bring back. A zoom to the factor already in effect writes the
     * state it found, origin included.
     *
     * @param scale - Requested factor, clamped to the range the view accepts.
     * @param anchor - Point to hold still, in the view's own pixels. Defaults to
     * the middle of the viewport.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. Native scrolling is in charge then, and this
     * command would have to switch modes to do anything - which is the one
     * thing a running instance does not do.
     */
    zoomTo(scale: number, anchor?: JmViewportAnchor): void;

    /**
     * The host element this view was created in.
     *
     * Callers that bind input listeners use this query rather than holding the view or passing the container again. The view itself does not listen; optional modules such as [jsmind/interact](/en/reference/interact) bind their listeners here. Same query as {@link JmCommander.getContainer}.
     *
     * @returns The container element given to `jsMind.create`.
     */
    getContainer(): HTMLElement;

    /**
     * Selects a set of nodes, replacing the current selection, or clears it.
     *
     * @remarks
     * Selection is display state, not document state: it paints the selected
     * style on each selected node and leaves the model untouched, so it is not
     * written by `serialize()` and cannot change what a save contains. The
     * array replaces the whole selection — several ids select all of those
     * nodes at once, `[id]` selects that one node, and a node that was
     * selected but is not in the array loses the state. `[]` and `null` clear
     * the selection.
     *
     * The class is re-applied on every settle, so a node that is hidden and
     * shown again by folding an ancestor comes back selected rather than losing
     * the state with an element that was re-created.
     *
     * @param nodeIds - Ids of nodes in the open mind map, or `[]` or null to
     * clear.
     * @throws {@link JsMindError} When the array is not empty and this view has
     * not been given a map yet, or when any id is not one of that map's nodes.
     * The previous selection is left unchanged. `[]` and `null` never throw.
     *
     * Closing the map clears it here as well, so an id of a map that was
     * closed is no longer one of this view's nodes: the call throws instead of
     * selecting on the last map shown.
     */
    selectNodes(nodeIds: readonly string[] | null): void;

    /**
     * Reads which nodes are selected.
     *
     * @returns A copy of the selected node ids, in the order they were given.
     * Empty when nothing is selected.
     */
    getSelectedNodeIds(): string[];

    /**
     * Classifies what sits at an element or a viewport point: a node, its expander, or the background.
     *
     * This is a query, not a DOM listener. The official entry is
     * {@link JmCommander.hitTarget}, the same layer as {@link JmCommander.getContainer}.
     * Callers do not hold the view.
     *
     * Given an `Element`, the walk starts at that element, continues through a
     * shadow root if needed, and stops at the host from {@link JmViewHandle.getContainer}.
     * A `jsmind-node-expander` wins over a `jsmind-node`. The `nodeId` is read
     * from the winning element's `data-jm-node-id`; a missing id is reported as
     * `background`.
     *
     * Given `{ x, y }`, the point is looked up with `elementFromPoint` on this
     * view's own `shadowRoot`, never on `document`, then classified by the same
     * rules. A point outside the host, nothing at that point, or a
     * `visibility: hidden` expander or node (including hidden expanders parked
     * at `(0, 0)`) is `{ target: 'background' }`.
     *
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns The most specific target at that element or point.
     */
    hitTarget(input: JmHitTargetInput): JmHitTargetResult;

    /**
     * Works out where a dragged node would land: the destination `mind.moveNode` takes, or why it cannot be handed over.
     *
     * This is a query, not a DOM listener, and the official entry is
     * {@link JmCommander.hitPlacement}, the same layer as
     * {@link JmCommander.hitTarget}. Callers do not hold the view, and the
     * result is not applied here - writing still goes through `mind.moveNode`.
     *
     * The candidate parent is found by the {@link JmViewHandle.hitTarget} rules,
     * so hidden nodes and folded-away children cannot become one: a hit on a
     * node or its expander names that node as the parent, and a hit on the
     * background is `empty`. Nothing snaps to a nearby node.
     *
     * `position` is worked out from the visible siblings' boxes: they are
     * ordered by the vertical centre of their boxes, and the dragged node goes
     * in before the first one whose centre is below the drop point, or after
     * all of them. When the new parent is the root only the children that would
     * share the dropped side are counted, and `side` is the one the drop point
     * is on relative to the root's box: `JmNodeSide.SideA` at or right of its
     * horizontal centre, `JmNodeSide.SideB` otherwise.
     *
     * With an `Element` input there is no pointer position, so the centre of
     * that element's box stands in for it.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns Whether the drop is allowed, and the destination either way when
     * there is a candidate parent to name.
     */
    hitPlacement(movingNodeId: string, input: JmHitTargetInput): JmHitPlacementResult;

    /**
     * Chooses the parent a dragged node would join from where its ghost is,
     * and gives both ends of the hint line that shows it.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param ghost - The ghost's box, in CSS viewport pixels.
     * @returns The chosen parent and the hint line, or why there is none.
     *
     * @internal
     */
    dragPlacement(movingNodeId: string, ghost: JmDragGhostBox): JmDragPlacementResult;

    /**
     * Reads the current viewport.
     *
     * @returns The origin, the zoom factor, the visible size and the mode.
     */
    getViewport(): JmViewport;

    /**
     * Puts a map-space point at the viewport's top-left corner.
     *
     * @remarks
     * `x`/`y` are the same pair {@link JmViewHandle.getViewport} reports, so a
     * caller can read where the view is looking, keep it, and put it back. The
     * move is clamped to the content's bounds: the map cannot be sent into an
     * empty viewport it would then be unable to leave.
     *
     * A clamp needs a band to clamp into, and there is one only while the map is
     * larger than the viewport. When the whole map fits at the current zoom the
     * band is empty, and this call leaves the origin unchanged: no-op, not a
     * move to the nearest edge and not a centring. No pan writes an origin
     * outside that band, which is also the answer for a `centerOn` built on top
     * of this one: a node can only be brought to the middle while the map
     * overflows the view, and while the map fits there is nothing to bring into
     * view.
     *
     * @param x - Map-space x to show at the left edge.
     * @param y - Map-space y to show at the top edge.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. See {@link JmViewHandle.zoomTo}.
     */
    panTo(x: number, y: number): void;

    /**
     * Moves the viewport by a distance on screen.
     *
     * @remarks
     * The delta is in viewport pixels, not map pixels: a drag reports how far
     * the pointer travelled, and dividing by the zoom is arithmetic the view
     * already owns. Positive `dx` moves the map right, which shows map points
     * further left. Clamped the same way as {@link JmViewHandle.panTo}, including
     * its no-op while the map fits the viewport.
     *
     * @param dx - Horizontal travel in viewport pixels.
     * @param dy - Vertical travel in viewport pixels.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. See {@link JmViewHandle.zoomTo}.
     */
    panBy(dx: number, dy: number): void;

    /**
     * Moves the map so that one node's centre sits in the middle of the
     * viewport.
     *
     * @remarks
     * The zoom is left alone. This is a move, and a caller that centred a node
     * at the factor the reader had chosen should still be at that factor
     * afterwards - a command with "zoom to fit" in its name is a different one.
     *
     * The origin is the one {@link JmViewHandle.panTo} would write for that
     * position, so it is clamped the same way: a node near the content's edge
     * gets as close to the middle as the band allows, and while the whole map
     * fits the viewport the call is a no-op because there is nowhere to move to.
     *
     * A node whose ancestor is folded still has the layout position it is not
     * drawn at, and this centres that position. Expanding the ancestor would be
     * a change to the mind, which a display command does not make.
     *
     * @param nodeId - Id of a node in the open mind map.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before the id is looked at. See
     * {@link JmViewHandle.zoomTo}.
     * @throws {@link JsMindError} When this view has not been given a map yet,
     * or when the id is not one of that map's nodes.
     *
     * Closing the map clears it here as well, so centring afterwards throws
     * instead of acting on the last map shown.
     */
    centerOn(nodeId: string): void;

    /**
     * Fits the map to the viewport, centred, in the directions the caller
     * allows.
     *
     * @remarks
     * The zoom is chosen from the content and the box alone, so two calls on
     * the same map and box give the same numbers - which is what a toolbar
     * button pressed twice, or a gesture repeated, relies on.
     *
     * With no mode both disagreements between a map and a box are corrected: a
     * map too large to show whole is scaled down until all of it fits, and one
     * smaller than its box is scaled up until it fills it. That is the
     * unqualified "fit" a viewer with a single button offers.
     *
     * Naming a mode narrows it to one direction, for callers that already know
     * which state they are in and must leave the other one alone:
     *
     * - `'shrink'` is for a map too large to show whole: the zoom is scaled down
     *   until all of it fits, and never past its natural size - a map that
     *   already fits stays at 1x rather than being blown up. This is the one to
     *   call from a "show me everything" button or a return-from-a-corner
     *   gesture.
     * - `'expand'` is for a map smaller than its box: the zoom is scaled up
     *   until the map fills it, and never down - a map that already overflows
     *   stays at 1x rather than being shrunk. This is the one for a page whose
     *   canvas is the frame and wants no empty margin in it.
     *
     * Every call centres the map. The two modes are bounds on the same fit -
     * `'shrink'` takes the natural size as a ceiling, `'expand'` as a floor -
     * and calling with neither takes it as no bound at all. So each call
     * corrects exactly what it was asked to and does nothing to the rest.
     *
     * Unlike {@link JmViewHandle.centerOn} this does move a map that fits: the
     * pan's band is empty at exactly-fitting zoom, and a fit that waited for a
     * clamp to move it would leave the map wherever the last gesture left it.
     *
     * @param mode - Which mismatch to correct. Omit it to correct both.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before `mode` is looked at. See
     * {@link JmViewHandle.zoomTo}.
     * @throws {@link JsMindError} When `mode` is given as neither of the two
     * values, so a typo in a JavaScript caller fails loudly instead of quietly
     * shrinking.
     * @throws {@link JsMindError} When this view has not been given a map yet -
     * there is no content to fit. Closing the map clears it here as well, so a
     * fit after `close()` throws too.
     */
    fitToView(mode?: JmFitToViewMode): void;

    // The rest of the viewport surface is not implemented yet. It is declared
    // here as one block rather than added one method at a time because the
    // shape is what matters: the application layer holds a handle whose surface
    // grows by adding methods, not by widening a constructor with another
    // callback per feature.
    //
    // Interaction will arrive as semantic events, not as coordinate helpers.
    // Turning a pointer position into a node id, or into a map position, needs
    // the view's own offsets and scroll state - publishing that machinery would
    // publish the view's internals under a different name, and it is the view
    // that owns pointer handling anyway. What crosses the boundary is the
    // meaning of the gesture, not the arithmetic behind it:
    //
    // onNodeClick(handler: (nodeId: string) => void): () => void;
    // onNodeDragEnd(handler: (nodeId: string, destination: JmNodeDestination) => void): () => void;
    //
    // `onNodeDragEnd` deliberately hands back a destination rather than applying
    // it: the view reports what the user did, and the mutation still goes
    // through `mind.moveNode` like every other change. That is what keeps the
    // pointer path and the editing-a-file path the same path.
}
