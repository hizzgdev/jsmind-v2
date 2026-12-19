/**
 * Application-level commands.
 *
 * The counterpart to the change coordinator. The coordinator answers "the mind
 * changed, update the view"; the commander answers "the caller asked for
 * something, do it". Between them they cover both directions of traffic, and
 * both hold the view the same way - as a narrow handle, not as the class.
 *
 * Existing as its own object rather than as methods on `JsMind` is what makes
 * these commands addressable: a menu item, a keyboard shortcut or a future
 * toolbar can hold a reference to one and call it without knowing where the
 * view lives or how it works. Methods buried in the facade are reachable only
 * by whoever holds the facade.
 *
 * @packageDocumentation
 */

import type { JmExportImageOptions, JmExportImageResult } from '../view/export.ts';
import type { JmDragGhostBox, JmDragPlacementResult, JmFitToViewMode, JmHitPlacementResult, JmHitTargetInput, JmHitTargetResult, JmViewHandle, JmViewport, JmViewportAnchor } from '../view/handle.ts';

/**
 * Issues commands that change what is displayed, never what is stored.
 *
 * @public
 */
export class JmCommander {
    /** What commands may ask of the view. */
    private readonly view: JmViewHandle;

    /**
     * Creates a commander.
     *
     * @param view - The view's capabilities.
     */
    constructor(view: JmViewHandle) {
        this.view = view;
    }

    /**
     * Renders the displayed map to an image.
     *
     * With no map open the view paints nothing, so the result is an empty
     * picture rather than an error - there is no mind to insist on, only
     * whatever the view is showing.
     *
     * @param options - Scale, format and quality.
     * @returns The encoded image plus its dimensions.
     */
    async exportImage(options?: JmExportImageOptions): Promise<JmExportImageResult> {
        return await this.view.capture(options);
    }

    /**
     * Changes the zoom factor: a point stays put on an axis the map overflows, and an axis the map fits is centred.
     *
     * @param scale - Requested factor, clamped by the view.
     * @param anchor - Point to hold still, in the view's own pixels. Defaults to
     * the middle of the viewport.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. Native scrolling is in charge then, and this
     * command would have to switch modes to do anything - which is the one
     * thing a running instance does not do.
     */
    zoomTo(scale: number, anchor?: JmViewportAnchor): void {
        this.view.zoomTo(scale, anchor);
    }

    /**
     * Reads the current viewport.
     *
     * @returns The origin, the zoom factor, the visible size and the mode.
     */
    getViewport(): JmViewport {
        return this.view.getViewport();
    }

    /**
     * The host element this instance was created in.
     *
     * Callers that bind input listeners use this query rather than holding the view or passing the container again. The view itself does not listen; optional modules such as [jsmind/interact](/en/reference/interact) bind their listeners here.
     *
     * @returns The container element given to `jsMind.create`.
     */
    getContainer(): HTMLElement {
        return this.view.getContainer();
    }

    /**
     * Classifies what sits at an element or a viewport point: a node, its expander, or the background.
     *
     * This is a query, not a DOM listener, and the official entry for hosts and
     * for `jsmind/interact`. Same layer as {@link JmCommander.getContainer};
     * callers do not hold the view. Same query as {@link JmViewHandle.hitTarget}.
     *
     * Given an `Element`, the walk starts at that element, continues through a
     * shadow root if needed, and stops at the host from {@link JmCommander.getContainer}.
     * A `jsmind-node-expander` wins over a `jsmind-node`. The `nodeId` is read
     * from the winning element's `data-jm-node-id`; a missing id is reported as
     * `background`.
     *
     * Given `{ x, y }`, the point is looked up with `elementFromPoint` on the
     * view's own `shadowRoot`, never on `document`, then classified by the same
     * rules. A point outside the host, nothing at that point, or a
     * `visibility: hidden` expander or node (including hidden expanders parked
     * at `(0, 0)`) is `{ target: 'background' }`.
     *
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns The most specific target at that element or point.
     */
    hitTarget(input: JmHitTargetInput): JmHitTargetResult {
        return this.view.hitTarget(input);
    }

    /**
     * Works out where a dragged node would land: the destination `mind.moveNode` takes, or why it cannot be handed over.
     *
     * This is a query, not a DOM listener, and it is the official entry for
     * hosts and for [jsmind/interact](/en/reference/interact). Same layer as
     * {@link JmCommander.getContainer}; callers do not hold the view. Same query
     * as {@link JmViewHandle.hitPlacement}.
     *
     * The candidate parent comes from the {@link JmCommander.hitTarget} rules, so
     * a hidden node or a folded-away child can never become one: a hit on a node
     * or its expander names that node as the parent, and a hit on the background
     * is `empty`. Nothing snaps to a nearby node.
     *
     * `position` is worked out from the visible siblings' boxes: they are ordered
     * by the vertical centre of their boxes, and the dragged node goes in before
     * the first one whose centre is below the drop point, or after all of them.
     * When the new parent is the root only the children that would share the
     * dropped side are counted, and `side` is the one the drop point is on
     * relative to the root's box.
     *
     * A refused placement can still carry `dest`. This happens when the drop is
     * on the dragged node itself, or on one of its descendants. `dest` says which
     * node it would be placed under, and at which position. Applying the answer
     * stays `mind.moveNode`'s job; this query never writes.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns Whether the drop is allowed, with the destination when there is a
     * candidate parent to name.
     */
    hitPlacement(movingNodeId: string, input: JmHitTargetInput): JmHitPlacementResult {
        return this.view.hitPlacement(movingNodeId, input);
    }

    /**
     * Chooses the parent a dragged node would join from where its ghost is.
     *
     * Same query as {@link JmViewHandle.dragPlacement}.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param ghost - The ghost's box, in CSS viewport pixels.
     * @returns The chosen parent and the hint line, or why there is none.
     *
     * @internal
     */
    dragPlacement(movingNodeId: string, ghost: JmDragGhostBox): JmDragPlacementResult {
        return this.view.dragPlacement(movingNodeId, ghost);
    }

    /**
     * Puts a map-space point at the viewport's top-left corner.
     *
     * @param x - Map-space x to show at the left edge.
     * @param y - Map-space y to show at the top edge.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. See {@link JmCommander.zoomTo}.
     */
    panTo(x: number, y: number): void {
        this.view.panTo(x, y);
    }

    /**
     * Moves the viewport by a distance on screen.
     *
     * @param dx - Horizontal travel in viewport pixels.
     * @param dy - Vertical travel in viewport pixels.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`. See {@link JmCommander.zoomTo}.
     */
    panBy(dx: number, dy: number): void {
        this.view.panBy(dx, dy);
    }

    /**
     * Moves the map so that one node's centre sits in the middle of the
     * viewport, leaving the zoom alone.
     *
     * @param nodeId - Id of a node in the open mind map.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before the id is looked at. See
     * {@link JmCommander.zoomTo}.
     * @throws {@link JsMindError} When this view has not been given a map yet,
     * or the id is not one of that map's nodes. Closing the map empties the
     * view, so centring after `close()` throws instead.
     */
    centerOn(nodeId: string): void {
        this.view.centerOn(nodeId);
    }

    /**
     * Fits the map to the viewport, in the directions the caller allows.
     *
     * @remarks
     * With no mode both mismatches are corrected: a map too large for the box
     * is shrunk until it fits, and one too small is magnified until it fills
     * the box - the fit a single "show me the whole map" button asks for.
     * `'shrink'` and `'expand'` each name one direction by taking the map's
     * natural size as a bound, so a caller that knows which state it is in can
     * correct that one and leave the other alone.
     *
     * Nothing on the open path calls this. Opening a map shows it as laid out;
     * fitting it is a decision for whoever is showing it, made when they want
     * it - which is why a page either calls it after `open` or does not.
     *
     * @param mode - `'shrink'` for a map too large for the box, `'expand'` for
     * one too small. Omit it to correct both.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before `mode` or the map is looked at. See
     * {@link JmCommander.zoomTo}.
     * @throws {@link JsMindError} When `mode` is given as neither of the two
     * values, so a typo in a JavaScript caller fails loudly instead of quietly
     * shrinking.
     * @throws {@link JsMindError} When this view has not been given a map yet -
     * there is no content to fit. Closing the map empties the view, so a fit
     * after `close()` throws too.
     */
    fitToView(mode?: JmFitToViewMode): void {
        this.view.fitToView(mode);
    }

    /**
     * Selects a set of nodes, replacing the current selection, or clears it.
     *
     * @remarks
     * Selection changes what is displayed and nothing that is stored. Each
     * selected node wears a highlighted style; `serialize()` output is
     * identical before and after, and no field of the model records it —
     * reopening the same file shows no selection.
     *
     * The array replaces the whole selection: several ids select all of those
     * nodes at once, and `[id]` selects that one node. A node that was
     * selected but is not in the array loses the state. A repeated id is kept
     * once. Passing `[]` or `null` clears the selection, which is what a click
     * on the empty background does through
     * [jsmind/interact](/en/reference/interact).
     *
     * The state survives a relayout: it is re-applied whenever the map settles,
     * including after a node was hidden by folding an ancestor and shown
     * again.
     *
     * @param nodeIds - Ids of nodes in the open mind map, or `[]` or null to
     * clear.
     * @throws {@link JsMindError} When the array is not empty and this view has
     * not been given a map yet, or when any id is not one of that map's nodes.
     * The previous selection is left unchanged. `[]` and `null` never throw, so
     * clearing is safe in every state.
     *
     * Closing the map empties the view, so after `close()` an id of the map
     * that was closed throws rather than selecting on the last map shown.
     */
    selectNodes(nodeIds: readonly string[] | null): void {
        this.view.selectNodes(nodeIds);
    }

    /**
     * Reads which nodes are selected.
     *
     * @returns A copy of the selected node ids, in the order they were given.
     * Empty when nothing is selected.
     */
    getSelectedNodeIds(): string[] {
        return this.view.getSelectedNodeIds();
    }

    // The rest of the viewport commands land here, next to these.
    //
    // Folding and moving do not, for the reason given in the handle: they change
    // the mind, and the mind already notifies the view. A command that reached
    // past the model would be a second way to write the same data.
}
