import type { Arranger } from '../arranger/index.ts';
import { MindmapArranger } from '../arranger/mindmap.ts';
import type { JmMind } from '../model/mind.ts';
import type { JmNode } from '../model/data/node.ts';
import type { JmView } from '../view/index.ts';
import { JmMindObserver } from '../model/mind-observer.ts';
import { debug } from '../common/debug.ts';
import type { JmMindEvent, JmMindEventDataOnNodeRemoved, JmMindEventDataOnNodeUpdated, JmMindEventDataOnNodeMoved, JmMindEventDataOnEdgeAdded, JmMindEventDataOnEdgeRemoved, JmMindEventDataOnNodeAdded, JmMindEventDataOnStyleUpdated } from '../model/event/data.ts';
import { JmMindEventType } from '../model/event/index.ts';

export class JmMindChangeCoordinator extends JmMindObserver {

    private readonly arranger: Arranger;

    private readonly view: JmView;

    /**
     * The map this coordinator is rendering, or null while none is open.
     *
     * @remarks
     * A repaint is deferred to the next frame, so it needs to know whether the
     * map it was scheduled for is still the one on screen. Without that, a style
     * change followed by `close()` in the same turn would paint the closed map's
     * nodes back onto the canvas a frame later.
     */
    private activeMind: JmMind | null = null;

    /** Nodes whose style changed and have not been repainted yet, per map. */
    private readonly pendingStyleNodes = new Map<JmMind, Set<JmNode>>();

    /** Whether a repaint has already been scheduled for the next frame. */
    private repaintScheduled = false;

    /**
     * The map whose `folded` changes are waiting for the next frame, or null
     * while none is waiting.
     */
    private pendingFoldMind: JmMind | null = null;

    /** Whether a fold relayout has already been scheduled for the next frame. */
    private foldRelayoutScheduled = false;

    /**
     * The measurement pass in flight, and the ones queued behind it.
     *
     * @remarks
     * Measurement opens a window in which the viewport transform is cleared
     * (`JmView._whileUnscaled`): the transform goes back as soon as the pass
     * that opened it returns. Two passes in flight at once therefore overlap -
     * whichever finishes first puts the transform back while the other is still
     * reading rects, and the other records every node at the zoomed size. That
     * is not a rare shape: recolouring a map is several writes, each of them a
     * pass, and `open`, a node added and the deferred node repaint each start
     * one too. So the passes run one at a time, in the order the events
     * arrived, which is also the order the layout has to see them in.
     */
    private measuring: Promise<void> = Promise.resolve();

    constructor(arranger: Arranger, view: JmView) {
        super();
        this.arranger = arranger;
        this.view = view;
    }

    /**
     * Runs a measurement after every measurement already queued.
     *
     * @remarks
     * A pass that failed must not stall the ones behind it: the next one runs
     * whatever the last one did, and the error still reaches the caller that
     * started the failed pass.
     *
     * @param work - The measurement to run.
     * @returns What the measurement returned.
     */
    private _queueMeasurement<T>(work: () => Promise<T>): Promise<T> {
        const pass = this.measuring.then(work, work);
        this.measuring = pass.then(
            ()=>undefined,
            ()=>undefined
        );
        return pass;
    }

    /**
     * Queues a refresh that repaints nodes, and skips it if its rendering is gone.
     *
     * @remarks
     * The queued work can start long after the change was accepted, because it
     * waits for every measurement queued before it. By then the map may have
     * been closed, and `clear` has forgotten the nodes' elements. A refresh
     * that finds no element creates one, so starting it after the close would
     * paint the closed map back - or, if the same map was opened again, paint
     * the node a second time.
     *
     * The rendering count the refresh itself reads is taken when it starts, so
     * it cannot see a close that happened while the refresh was still queued.
     * The count is therefore taken by the caller when the change is accepted,
     * and compared here, when the work starts.
     *
     * @param mind - The map the change came from.
     * @param rendering - The rendering count when the change was accepted.
     * @param work - The refresh to run.
     *
     * @private
     */
    private _queueRefresh(mind: JmMind, rendering: number, work: () => Promise<void>): Promise<void> {
        return this._queueMeasurement(()=>{
            if (!this._isStillRendered(mind, rendering)) {
                return Promise.resolve();
            }
            return work();
        });
    }

    /**
     * Whether `mind` is still on screen in the rendering `rendering` names.
     *
     * @param mind - The map to ask about.
     * @param rendering - The rendering count read when the change was accepted.
     * @returns True while that rendering of that map is the one on screen.
     *
     * @private
     */
    private _isStillRendered(mind: JmMind, rendering: number): boolean {
        return this.activeMind === mind && this.view.renderingCount === rendering;
    }

    /**
     * Routes the events of a mind map.
     *
     * @remarks
     * `StyleUpdated` is routed here instead of being added to the base class's
     * switch: that switch dispatches node and edge events, which are the same
     * for every observer, while a map-level style change is this coordinator's
     * concern alone — nothing else observes a whole mind map.
     *
     * @param observedObject - The mind map that changed.
     * @param event - The event, as the model sent it.
     */
    override update(observedObject: JmMind, event: unknown): void {
        const mindEvent = event as JmMindEvent;
        if (mindEvent.type === JmMindEventType.StyleUpdated) {
            void this.onStyleUpdated(observedObject, mindEvent.data as JmMindEventDataOnStyleUpdated);
            return;
        }
        super.update(observedObject, event);
    }

    /**
     * Repaints the map after its own style declaration changed.
     *
     * @remarks
     * The whole map, not one node: `mind.style` decides the theme every node
     * resolves against, so a write to it can change the fill of every untoned
     * node, the geometry of all of them, and the colour of every line.
     *
     * Three parts, in this order. The theme goes on first, because a node's
     * measured size depends on the font size and line height it resolves —
     * measuring before applying it would lay the map out to the previous
     * theme's geometry. Then every node is repainted: each element carries its
     * resolved colours inline, so a new `defaultTone` never reaches them
     * through the host alone; the same pass re-measures and records the sizes
     * the new geometry produced. Finally the map is laid out and settled, which
     * is also what redraws the lines with the theme's line colours.
     *
     * No `clear()`: the nodes' elements are reusable, and a style change does
     * not touch the content they hold.
     *
     * A map that is no longer on screen is dropped, for the same reason a
     * queued node repaint is: the events of a map that was just replaced can
     * still arrive.
     *
     * @param mind - The map whose style changed.
     * @param event - The change, with the field that changed.
     */
    async onStyleUpdated(mind: JmMind, event: JmMindEventDataOnStyleUpdated): Promise<void> {
        // The field name only: the debug formatter JSON-stringifies every
        // argument, and a field a caller had not set reports `undefined` as its
        // origin, which it cannot print.
        debug('onStyleUpdated', mind.meta.name, event.property);
        if (this.activeMind !== mind) {
            return;
        }
        this.view.applyTheme(mind);
        // Taken when the change is accepted, not when the refresh starts: the
        // refresh may be queued behind another measurement and only start after
        // the map was closed, and a count read then would already be the one
        // after the close. See {@link _queueRefresh}.
        const rendering = this.view.renderingCount;
        await this._queueRefresh(mind, rendering, ()=>this.view.refreshNodesStyle(Object.values(mind._nodes)));
        if (!this._isStillRendered(mind, rendering)) {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    async onMindMapOpened(mind: JmMind): Promise<void> {
        this.activeMind = mind;
        // The whole map is about to be painted, so a repaint waiting for the
        // next frame is redundant and must not run against a map that is being
        // rebuilt underneath it.
        this.pendingStyleNodes.clear();
        // The map is painted from scratch, so nothing an earlier rendering left
        // on these nodes may survive: `createAndMeasure` trusts an element and a
        // size it finds, and an open is exactly the moment to stop trusting
        // them. This is what makes reopening a map show the style it has now
        // rather than the style it had when it was first rendered.
        this.view.clear(mind);
        // Before measuring, not after: a node's measured size depends on the
        // theme's padding, font size and line height. Applying it later would
        // lay the map out to the previous theme's geometry.
        this.view.applyTheme(mind);
        const rendering = this.view.renderingCount;
        await this._queueMeasurement(()=>{
            // Closed, or replaced, while this measurement waited its turn: the
            // map is not the one on screen any more, so do not start painting it.
            if (this.activeMind !== mind || this.view.renderingCount !== rendering) {
                return Promise.resolve();
            }
            return this.view.measureNodeSizes(mind);
        });
        // Measuring waited a frame, and a frame is long enough for the map to be
        // closed or replaced. The rendering count also catches the same map
        // being opened again, which the active map alone cannot tell apart.
        if (this.activeMind !== mind || this.view.renderingCount !== rendering) {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
        if (this.arranger instanceof MindmapArranger) {
            this.arranger.printCacheStats();
        }
    }

    onMindMapClosed(mind: JmMind): void {
        // A closed map must leave no painted nodes and no per-node cache behind:
        // the elements would sit on the canvas under the next map opened here,
        // and the cache would stop the next open from painting those nodes at
        // all. The observer goes too, or a closed map would keep repainting this
        // view.
        this.activeMind = null;
        this.pendingStyleNodes.clear();
        this.pendingFoldMind = null;
        mind.observerManager.removeObserver(this);
        this.view.clear(mind);
    }

    async onNodeAdded(mind: JmMind, event: JmMindEventDataOnNodeAdded): Promise<void> {
        debug('onNodeAdded', mind.meta.name, event);
        if (this.activeMind !== mind) {
            return;
        }
        // The addition was undone before this event was delivered: the node is
        // no longer in the map, so painting it would leave an element on the
        // canvas that no later event removes. Compare objects, not ids: undoing
        // and redoing in the same turn puts a new node under the same id.
        if (mind._nodes[event.node.id] !== event.node) {
            return;
        }
        const added: JmNode[] = [];
        const collect = (node: JmNode): void => {
            added.push(node);
            node.children.forEach(collect);
        };
        collect(event.node);
        await this._queueMeasurement(()=>this.view.measureNodeSizesOf(added));
        // Measuring waited a frame, and a frame is long enough for the map to be
        // closed or replaced. The measurement has by now created this node's
        // element after the close emptied the nodes layer, so the element is
        // sitting on a canvas that no longer shows this map. Release it here,
        // where the event still names the node: settling instead would place it,
        // or throw in `placeNode` on the elements `clear` already released.
        if (this.activeMind !== mind) {
            this.view.releaseNode(event.node);
            return;
        }
        // The node was undone while the measurement was in flight: its element
        // exists now, so it has to go the same way a close sends it.
        if (mind._nodes[event.node.id] !== event.node) {
            this.view.releaseNode(event.node);
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
        if (this.arranger instanceof MindmapArranger) {
            this.arranger.printCacheStats();
        }
    }

    async onNodeRemoved(mind: JmMind, event: JmMindEventDataOnNodeRemoved): Promise<void> {
        debug('onNodeRemoved', mind.meta.name, event);
        // A map that is closed or replaced has already had its layers emptied,
        // so there is nothing left to release, and nothing to lay out.
        if (this.activeMind !== mind) {
            return;
        }
        // The removal was undone before this event was delivered: the map has a
        // node with this id again, and that node has not been measured yet.
        // Release the old node's element, which is still on the canvas, and stop
        // here - settling would reach the restored nodes before they have
        // elements to place and throw in `placeNode`.
        if (Object.prototype.hasOwnProperty.call(mind._nodes, event.node.id)) {
            this.view.releaseNode(event.node);
            return;
        }
        // The model has already dropped the node and its subtree, so what was
        // painted for them is released here, while the event still names them.
        // Otherwise deleting a node leaves it on the canvas of the open map.
        const pending = this.pendingStyleNodes.get(mind);
        if (pending) {
            const removedIds = new Set(event.removedNodeIds);
            pending.forEach((node: JmNode)=>{
                if (removedIds.has(node.id)) {
                    pending.delete(node);
                }
            });
            if (pending.size === 0) {
                this.pendingStyleNodes.delete(mind);
            }
        }
        this.view.releaseNode(event.node);
        if (!this.view.isSettled(mind)) {
            // The map was closed and opened again before this removal arrived,
            // and the new open is still measuring. Settling now would place
            // nodes that have no elements yet; the open settles the map, with
            // this removal already in the model, once it has measured them.
            return;
        }
        // The nodes that stayed close over the hole the removed subtree left,
        // and the canvas shrinks with them. No size changed - every remaining
        // node is the one that was already measured - so the layout is
        // recomputed, not measured again.
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    async onNodeUpdated(mind: JmMind, event: JmMindEventDataOnNodeUpdated): Promise<void> {
        // No debug() here, unlike the other handlers: a style change is the one
        // node event a caller makes in a loop (recolouring a whole map), and that
        // dump prints the entire node graph per call - enough to bury the console
        // it is meant to help.
        // Checked before the style is recorded: a style change that arrives
        // after its map was closed or replaced must not be remembered as a
        // pending repaint.
        if (this.activeMind !== mind) {
            return;
        }
        // The node was replaced or removed before this event was delivered: an
        // undo that restored it put a new object under the same id, and the
        // event still names the old one. Painting that stale object would
        // either append a second element for the id (style) or settle onto the
        // restored node before it has been measured (content). Compare objects,
        // not ids, as `onNodeAdded` does.
        if (mind._nodes[event.node.id] !== event.node) {
            return;
        }
        if (event.property === 'style') {
            let pending = this.pendingStyleNodes.get(mind);
            if (!pending) {
                pending = new Set<JmNode>();
                this.pendingStyleNodes.set(mind, pending);
            }
            pending.add(event.node);
            this._scheduleStyleRepaint();
            return;
        }
        if (event.property === 'folded') {
            // Deferred like a style change: a batch fold writes one node after
            // another, and laying the map out per write would recalculate and
            // settle the whole map once per node. The changes are coalesced
            // into one pass on the next frame instead.
            this.pendingFoldMind = mind;
            this._scheduleFoldRelayout();
            return;
        }
        if (event.property === 'content') {
            // The painted element still holds the old text, and createAndMeasure
            // returns the cached box when the element already exists. The new
            // width is only visible after the text is written and the node is
            // measured again, unscaled, before the layout runs.
            const rendering = this.view.renderingCount;
            await this._queueRefresh(mind, rendering, ()=>this.view.refreshNodeContent(event.node));
            if (!this._isStillRendered(mind, rendering)) {
                return;
            }
        } else if (event.property !== 'folded' && event.property !== 'side') {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    /**
     * Lays the map out once, on the next frame, for the `folded` changes
     * collected since the last frame.
     *
     * @private
     */
    private _scheduleFoldRelayout(): void {
        if (this.foldRelayoutScheduled) {
            return;
        }
        this.foldRelayoutScheduled = true;
        requestAnimationFrame(() => {
            void this._relayoutFoldedMind();
        });
    }

    /**
     * Runs the one layout pass and page update for the pending `folded` changes.
     *
     * @remarks
     * A frame is long enough for the map to be closed or replaced, so the pass
     * only runs while the map the changes came from is still the one on screen.
     *
     * @private
     */
    private async _relayoutFoldedMind(): Promise<void> {
        this.foldRelayoutScheduled = false;
        const mind = this.pendingFoldMind;
        this.pendingFoldMind = null;
        if (!mind || this.activeMind !== mind) {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    /**
     * Repaints every node whose style changed, once, on the next frame.
     *
     * @remarks
     * Deferred rather than painted per event: the callers say "recolour this
     * map" by writing a style on each node in a loop, and repainting per write
     * would re-arrange and settle the whole map once per node. One pass per
     * frame also means the repeat writes that land in the same turn cost
     * nothing, while a later write still gets its own pass.
     *
     * The colours themselves are only half of it: a style can change a node's
     * box (font size, border width), so the nodes are re-measured and the map
     * re-arranged - the neighbours of a node that grew have to move out of its
     * way.
     *
     * @private
     */
    private _scheduleStyleRepaint(): void {
        if (this.repaintScheduled) {
            return;
        }
        this.repaintScheduled = true;
        requestAnimationFrame(() => {
            void this._repaintStyledNodes();
        });
    }

    /**
     * Runs one repaint pass over the nodes collected since the last frame.
     *
     * @private
     */
    private async _repaintStyledNodes(): Promise<void> {
        this.repaintScheduled = false;
        const mind = this.activeMind;
        const pending = mind ? this.pendingStyleNodes.get(mind) : undefined;
        // Anything else queued here belongs to a map that is not the one on
        // screen - the events of a map that was just replaced can still arrive,
        // because they reach this method through a timer `close` cannot cancel.
        this.pendingStyleNodes.clear();
        if (!mind || !pending || pending.size === 0) {
            return;
        }
        const nodes = [...pending];
        // Taken now, while the map is still the one on screen: the repaint may
        // wait behind another measurement and start only after a close.
        const rendering = this.view.renderingCount;
        await this._queueRefresh(mind, rendering, ()=>this.view.refreshNodesStyle(nodes));
        // Measuring waited a frame, and a frame is long enough for the map to be
        // closed or replaced. The repaint drops what it cannot paint any more,
        // so laying the map out and settling it here would place the nodes of a
        // map that is gone - under, or over, whatever the view shows now. The
        // rendering count also tells apart the same map opened again.
        if (!this._isStillRendered(mind, rendering)) {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    async onNodeMoved(mind: JmMind, event: JmMindEventDataOnNodeMoved): Promise<void> {
        debug('onNodeMoved', mind.meta.name, event);
        if (this.activeMind !== mind) {
            return;
        }
        this.arranger.calculate(mind);
        await this.view.settle(mind);
    }

    onEdgeAdded(mind: JmMind, event: JmMindEventDataOnEdgeAdded): void {
        debug('onEdgeAdded', mind.meta.name, event);
    }

    onEdgeRemoved(mind: JmMind, event: JmMindEventDataOnEdgeRemoved): void {
        debug('onEdgeRemoved', mind.meta.name, event);
    }
}
