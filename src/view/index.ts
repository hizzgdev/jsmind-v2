import type { JmMind } from '../model/mind.ts';
import { JsMindError } from '../common/error.ts';
import type { ViewOptions } from '../common/option.ts';
import { JmNodeView, resolveNodeTone } from './node.ts';
import { JmEdgeView } from './edge.ts';
import { attachViewShadowRoot, applyThemeToHost } from './view-styles.ts';
import { resolveJmStyle, JmTone, JmLinePattern, JmLineCurve, JSMIND_THEME_DEFAULT } from '../model/data/style.ts';
import { captureShadowContent, type JmExportImageOptions, type JmExportImageResult } from './export.ts';
import type { JmDragGhostBox, JmDragPlacementResult, JmDragTargetExpander, JmFitToViewMode, JmHitPlacementResult, JmHitTargetInput, JmHitTargetResult, JmViewHandle, JmViewport, JmViewportAnchor, JmViewportMode, JmViewportPoint } from './handle.ts';
import { hitTargetView } from './hit-target.ts';
import { hitPlacementView } from './hit-placement.ts';
import { dragPlacementView } from './drag-placement.ts';
import { viewportCssTransform, panViewport, panViewportTo, viewportOriginFor, zoomViewport, fitViewport, viewportCanPan, settleViewportOrigin, type JmViewportBounds, type JmViewportTransform } from './viewport.ts';
import type { JmTheme } from '../model/data/style.ts';
import type { JmResolvedLineStyle } from './edge.ts';
import { DomUtility, JmDomUtility, type JmElement } from '../common/dom.ts';
import type { JmNode } from '../model/data/node.ts';
import { JmPoint, JmSize } from '../common/index.ts';
import type { Arranger } from '../arranger/index.ts';

/**
 * View of mind map.
 * @public
 */
export class JmView implements JmViewHandle {
    private readonly container: HTMLElement;

    private readonly shadowRoot: ShadowRoot;

    private readonly innerContainer: JmElement;

    private readonly nodeView: JmNodeView;

    private readonly edgeView: JmEdgeView;

    private readonly arranger: Arranger;

    private readonly options: ViewOptions;

    /**
     * The theme resolved from the mind map's style, kept so that per-node
     * decisions at render time (tone lookup, line fallbacks) do not have to
     * re-resolve it for every node.
     *
     * Starts at the built-in default rather than null: a node can be rendered
     * before `applyTheme` runs, and a null theme would force every lookup to
     * carry an optional chain and a hardcoded colour of its own.
     */
    private theme: JmTheme = JSMIND_THEME_DEFAULT;

    private readonly viewSize: JmSize = new JmSize(1, 1);

    private readonly viewOffset: JmPoint = new JmPoint(0, 0);

    /** How the map sits in the viewport. Identity until a zoom asks for more. */
    private readonly viewport: JmViewportTransform = { x: 0, y: 0, scale: 1 };

    /**
     * Which mechanism owns the inner box, fixed when the instance is built.
     *
     * @remarks
     * A transform moves content without extending the scrollable area, so the
     * transform and native scrolling cannot both be in charge. The choice is a
     * construction option rather than a state this class flips, because
     * flipping it moves the map: the first gesture of a session used to arrive
     * with fifteen pixels of scrollbar taken away. {@link takeOverViewport}
     * applies the mode to the box; nothing ever changes it.
     */
    private readonly viewportMode: JmViewportMode;

    /**
     * Where the rendered content sits in map space, for clamping a pan.
     *
     * @remarks
     * The renderer centres the map in the canvas, so these corners are not
     * `(0, 0)` to `viewSize` - they are the map's own bounding box translated by
     * the centring offset. They are kept rather than recomputed because a pan
     * has to clamp against the same rectangle the content was laid out in, and
     * `_updateViewSize` is the only place that knows it.
     */
    private readonly contentBounds: JmViewportBounds = { left: 0, top: 0, width: 0, height: 0 };

    /**
     * The map currently on screen.
     *
     * @remarks
     * Kept because {@link JmView.centerOn} is the one viewport command that
     * names something in the map rather than a place: it needs the node by id,
     * and node ids only exist in the model. Set on every settle, which is what
     * the coordinator runs on open and after a change, so what a command reads
     * here is the map and the layout the reader is looking at.
     */
    private mind: JmMind | null = null;

    /**
     * Ids of the nodes wearing `.jsmind-node-selected`, in the order they were
     * selected. Empty when nothing is selected.
     *
     * @remarks
     * Kept here rather than on the model: selection changes what is painted and
     * nothing that is stored, so it belongs to the view the way the viewport
     * origin does. `serialize()` therefore cannot see it, and a file written
     * from a selected map is the file that was read.
     *
     * The class is what draws the state; this list is the one source of truth
     * for which nodes wear it. A relayout reuses node elements, so the class
     * survives one on its own - {@link JmView.settle} re-applies it anyway,
     * because that is what makes "the selection is on these nodes" true of an
     * element that was created after the selection was made.
     */
    private selectedNodeIds: string[] = [];

    private constructor(container: HTMLElement, shadowRoot: ShadowRoot, innerContainer: JmElement, nodeView: JmNodeView, edgeView: JmEdgeView, arranger: Arranger, options: ViewOptions) {
        this.container = container;
        this.shadowRoot = shadowRoot;
        this.innerContainer = innerContainer;
        this.nodeView = nodeView;
        this.edgeView = edgeView;
        this.arranger = arranger;
        this.options = options;
        this.viewportMode = options.viewportMode;
    }

    /**
     * Creates a view over `container`.
     *
     * @param container - The container element, or the id of one in the document.
     * @param arranger - The layout the view renders.
     * @param options - Padding, expander and viewport options. The viewport mode
     * is read from here and fixed for the life of the view.
     * @returns The view.
     */
    static async create(container: string | HTMLElement, arranger: Arranger, options: ViewOptions): Promise<JmView> {
        const jmContainer = await this._initContainer(container);
        // Rendered content lives in a shadow root: the map's structural rules
        // are installed there, so the host page cannot reach them and they
        // cannot reach the host page.
        const shadowRoot = attachViewShadowRoot(jmContainer);
        const innerContainer = this._initInnerContainer(shadowRoot);
        const nodeView = new JmNodeView(innerContainer, options);
        const edgeView = new JmEdgeView(innerContainer);
        return new JmView(jmContainer, shadowRoot, innerContainer, nodeView, edgeView, arranger, options);
    }

    private static async _initContainer(container: string | HTMLElement): Promise<HTMLElement> {
        if (!container) {
            throw new JsMindError('Container is required');
        }
        if (typeof container === 'string') {
            const element = document.getElementById(container);
            if (!element) {
                throw new JsMindError(`Container element with ID '${container}' is not found`);
            }
            await DomUtility.ensureElementVisible(element);
            return element;
        }
        return container;
    }

    private static _initInnerContainer(shadowRoot: ShadowRoot): JmElement {
        const jmElement = JmDomUtility.createElement('div', 'jsmind-inner');
        jmElement.classList.add('jsmind-inner');
        // Appended to the shadow root, not to its host: this is what puts the
        // rendered tree inside the style boundary.
        shadowRoot.appendChild(jmElement.element);
        return jmElement;
    }

    /**
     * Resolves the mind map's style and pushes it onto the rendered tree.
     *
     * @remarks
     * Must run before measuring: a node's measured size depends on its padding,
     * font size and line height, and those come from the theme. Applying it
     * afterwards would lay the map out to the previous theme's geometry and
     * leave the rendered nodes disagreeing with the coordinates beside them.
     *
     * @param mind - The mind map about to be rendered.
     */
    applyTheme(mind: JmMind): void {
        const theme = resolveJmStyle(mind.style);
        this.theme = theme;
        applyThemeToHost(this.shadowRoot, theme);
        this.nodeView.setTheme(theme);
    }

    async measureNodeSizes(mind: JmMind): Promise<void> {
        await this.measureNodeSizesOf(Object.values(mind._nodes));
    }

    /**
     * Measures a list of nodes in one unscaled pass.
     *
     * @remarks
     * Additions can carry a whole restored subtree in one public call, so the
     * coordinator measures that subtree together: settling after only the
     * event's own node would reach every other restored node before it has an
     * element to place.
     *
     * @param nodes - The nodes to measure.
     */
    async measureNodeSizesOf(nodes: JmNode[]): Promise<void> {
        await this._whileUnscaled(() =>
            Promise.all(nodes.map((node: JmNode)=>this._measureNode(node)))
        );
    }

    async measureNodeSize(node: JmNode): Promise<JmSize> {
        return await this._whileUnscaled(() => this._measureNode(node));
    }

    /**
     * Repaints the nodes whose style changed, in one pass, and records their
     * new sizes.
     *
     * @remarks
     * Batched rather than repainted one node at a time for the same reason
     * `measureNodeSizes` batches its measurements: a measurement resolves on the
     * next animation frame, so awaiting one node at a time paints a restyled map
     * one node per frame - visible as colours crawling across the map, and as a
     * map laid out to the old sizes until the last node lands.
     *
     * The whole batch sits inside a single {@link _whileUnscaled}. Each
     * `JmNodeView.refreshNodeStyle` has to measure unscaled, and letting every
     * node open its own unscaled window would restore the viewport transform as
     * soon as the first one finished, leaving the rest measuring at the zoomed
     * scale.
     *
     * The sizes are recorded because the layout is computed from them, and a
     * style is allowed to change the box. A node that stopped being rendered
     * while its measurement was in flight reports no size, and recording one
     * would hand the layout a box for an element that is not on the canvas.
     *
     * @param nodes - The nodes to repaint.
     */
    async refreshNodesStyle(nodes: JmNode[]): Promise<void> {
        if (nodes.length === 0) {
            return;
        }
        await this._whileUnscaled(async () => {
            const sizes = await Promise.all(nodes.map((node: JmNode)=>this.nodeView.refreshNodeStyle(node)));
            sizes.forEach((size: JmSize | null, index: number)=>{
                if (size) {
                    this.arranger.recordNodeSize(nodes[index], size);
                }
            });
        });
    }

    /**
     * Writes a node's current content onto its already-painted element and
     * re-measures it, then records the new size.
     *
     * @remarks
     * `createAndMeasure` cannot do this job: when the element already exists it
     * returns `cachedRect` and never reads the new text. `refreshNodeStyle`
     * re-measures, but it does not update the text either - it is the style
     * batch path, and routing content through it would skip the write the
     * layout needs.
     *
     * The measurement sits inside {@link _whileUnscaled} for the same reason a
     * style batch does: a rect includes the viewport transform, so a node
     * measured at 2x would be recorded as twice its size.
     *
     * A node that stopped being rendered while its measurement was in flight
     * reports no size, and recording one would hand the layout a box for an
     * element that is not on the canvas.
     *
     * @param node - The node whose content changed.
     */
    async refreshNodeContent(node: JmNode): Promise<void> {
        await this._whileUnscaled(async () => {
            const size = await this.nodeView.refreshNodeContent(node);
            if (size) {
                this.arranger.recordNodeSize(node, size);
            }
        });
    }

    /**
     * Removes everything rendered for a mind map and forgets it.
     *
     * @remarks
     * Called when a map leaves this view - closed, or replaced by another one.
     * Both halves matter: the elements so nothing of the old map stays painted,
     * and the per-node cache so the map can be rendered here again. A node that
     * kept its cached element and size would be measured to its old dimensions
     * and never appended, which reads as a map that renders nothing.
     *
     * The map itself is forgotten too: commands that need one - `fitToView`,
     * `centerOn`, `selectNodes` - report "no map open" afterwards instead of
     * acting on the map that was just closed. The model is left untouched, so
     * the same map can be opened here again.
     *
     * The nodes layer and the edges layer are emptied whole, rather than walked
     * over the model: a node already removed from the map is no longer in it,
     * so a walk would leave its element and line painted. Emptying the layers
     * takes those off the canvas too, and leaves the layers themselves in
     * place for the next open to paint into.
     *
     * The nodes still in the model are then forgotten one by one - their
     * cached element, expander and line - so the next open paints them again
     * instead of trusting elements that are no longer in the document. Nodes
     * already removed from the model need no such visit: nothing of them is
     * painted any more.
     *
     * @param mind - The map whose rendering should go.
     */
    clear(mind: JmMind): void {
        // The selection goes with the painted map: the elements it was drawn on
        // are about to be released, and a map opened next must not inherit a
        // highlight from the one that closed.
        this._setSelection([]);
        this.nodeView.clear();
        this.edgeView.clear();
        Object.values(mind._nodes).forEach((node: JmNode)=>this._forgetNode(node));
        this.mind = null;
    }

    /**
     * Which rendering the canvas currently holds.
     *
     * @remarks
     * Moves on with every {@link clear}. An open that measured the map can read
     * it before and after the measurement: a different value means the map was
     * closed, or another one opened, while it waited, and settling it now would
     * draw a map that is no longer the one on screen.
     *
     * @returns The current rendering count.
     */
    get renderingCount(): number {
        return this.nodeView.renderingCount;
    }

    /**
     * Whether this map has been laid out and settled on the canvas.
     *
     * @remarks
     * False between a {@link clear} and the next settle, which is the window in
     * which an open is still measuring. A removal delivered in that window must
     * not settle the map: its nodes have no elements yet, and the open settles
     * it once it has measured them.
     *
     * @param mind - The map to ask about.
     * @returns True if the last settle was for this map and nothing cleared it since.
     */
    isSettled(mind: JmMind): boolean {
        return this.mind === mind;
    }

    /**
     * Drops what a node remembers of its rendering, without touching the canvas.
     *
     * @remarks
     * For {@link clear}, which has already emptied the layers the elements
     * lived in.
     *
     * @param node - Node whose cached rendering should be forgotten.
     *
     * @private
     */
    private _forgetNode(node: JmNode): void {
        node._data.view.element = null;
        node._data.view.expander = null;
        node._data.view.leadingLine = null;
    }

    /**
     * Removes a node and its whole subtree from the rendered tree, and forgets
     * them.
     *
     * @remarks
     * For a node that left the model while the map is open. `clear` empties the
     * canvas when the map is closed, but a node deleted from an open map has to
     * leave the canvas while the rest of the map stays painted.
     *
     * The subtree goes too because the model removes descendants with their
     * parent, and the parent link is what the event still carries.
     *
     * @param node - The removed node, root of the subtree to release.
     */
    releaseNode(node: JmNode): void {
        // A node that leaves the map cannot stay selected: the id would point
        // at nothing, and the next `getSelectedNodeIds()` would name a node the
        // caller cannot find. The other selected nodes stay selected. Written
        // directly rather than through `_setSelection`, because the element is
        // released on the next line. The subtree is visited by the recursion
        // below, so a selected descendant of the removed node goes too.
        this.selectedNodeIds = this.selectedNodeIds.filter((id: string) => id !== node.id);
        this._releaseNode(node);
        node.children.forEach((child: JmNode)=>this.releaseNode(child));
    }

    /**
     * Removes one node's element and line, and drops its cached element.
     *
     * @param node - Node whose rendering should go.
     *
     * @private
     */
    private _releaseNode(node: JmNode): void {
        this.nodeView.releaseNode(node);
        this.edgeView.releaseLine(node);
    }

    /**
     * Measures one node and records its size for the layout.
     *
     * @param node - Node to measure.
     * @returns The measured size, in layout pixels.
     */
    private async _measureNode(node: JmNode): Promise<JmSize> {
        return this.nodeView.createAndMeasure(node)
            .then((size: JmSize)=>{
                this.arranger.recordNodeSize(node, size);
                return size;
            });
    }

    /**
     * Runs a measurement with the viewport transform out of the way.
     *
     * @remarks
     * Measurement reads `getBoundingClientRect()`, and a rect includes every
     * transform above the element: a node measured at 2x would be recorded as
     * twice its size, and the layout computed from that would be wrong. So the
     * transform is cleared for the measurement and put back afterwards.
     *
     * No flicker: the wait inside a measurement is a `requestAnimationFrame`
     * callback, and callbacks run before paint, so the transform is back in
     * place before the frame that would have shown the unscaled tree.
     *
     * Nothing to do for a native instance, which never writes a transform: a
     * view that has not taken the box over has nothing to put back, and
     * clearing a transform it never wrote would be a write of its own.
     *
     * @param work - Measurement to run.
     * @returns What the measurement returned.
     */
    private async _whileUnscaled<T>(work: () => Promise<T>): Promise<T> {
        if (this.viewportMode === 'native') {
            return await work();
        }
        this.innerContainer.element.style.transform = 'none';
        try {
            return await work();
        } finally {
            this._applyViewport();
        }
    }

    async settle(mind: JmMind, _changedNodeIds: string[] = []): Promise<void> {
        this.mind = mind;
        // The centring offset is about to be recomputed from the new layout.
        // Keep the old one: the canvas is about to move under a viewport that
        // has not, and the difference is exactly what the compensation below
        // has to cancel.
        const previousOffset = new JmPoint(this.viewOffset.x, this.viewOffset.y);
        this._updateViewSize(mind);
        this.nodeView.updateCanvasSize(this.viewSize);
        this.edgeView.updateEdgeViewsSize(this.viewSize);
        this._settleNode(mind, this.viewOffset);
        this._reapplySelection();
        this._renderEdges(mind, this.viewOffset);
        this._compensateViewport(previousOffset);
    }

    /**
     * Moves the viewport by however far `settle` moved the map's canvas.
     *
     * @remarks
     * A node's canvas coordinate is its layout point plus `viewOffset`, and the
     * transform maps a canvas point `p` to `scale * (p - origin)` on screen.
     * When a relayout rewrites `viewOffset`, leaving the origin alone would drag
     * every node by the same amount - the jump a reader reports as "it went
     * back to the centre". Adding the offset's change to the origin cancels it,
     * so a layout point that did not move stays where it was on screen. The
     * zoom is untouched: nothing here asks for another factor.
     *
     * The compensated origin then goes through {@link settleViewportOrigin},
     * which keeps it in the origins that show the content: inside the pan band
     * while the content overflows, and inside the (wider) fully-visible range
     * while it fits. Without that, a relayout could leave a map that now fits
     * hanging off the box, where no pan can reach it.
     *
     * Native instances have no transform to compensate - the browser scrolls,
     * and that displacement is not this state - so they return before writing
     * either the origin or a transform.
     *
     * @param previousOffset - The centring offset from before `_updateViewSize`.
     */
    private _compensateViewport(previousOffset: JmPoint): void {
        if (this.viewportMode !== 'viewport') {
            return;
        }
        const candidate = new JmPoint(
            this.viewport.x + (this.viewOffset.x - previousOffset.x),
            this.viewport.y + (this.viewOffset.y - previousOffset.y)
        );
        const settled = settleViewportOrigin(
            new JmPoint(this.viewport.x, this.viewport.y),
            candidate,
            this.contentBounds,
            this._viewportSize(),
            this.viewport.scale
        );
        this.viewport.x = settled.x;
        this.viewport.y = settled.y;
        this._applyViewport();
    }

    private _settleNode(mind: JmMind, viewOffset: JmPoint): void {
        Object.values(mind._nodes).forEach((node: JmNode)=>{
            if(this.arranger.isNodeVisible(node)) {
                // reset custom style
                const nodePoint = this.arranger.calculateNodePoint(node);
                const absolutePoint = nodePoint.offset(viewOffset);
                this.nodeView.placeNode(node, absolutePoint);

                const nodeExpanderPoint = this.arranger.calculateNodeExpanderPoint(node);
                const absoluteExpanderPoint = nodeExpanderPoint.offset(viewOffset);
                this.nodeView.placeNodeExpander(node, absoluteExpanderPoint);
            }else{
                this.nodeView.hideNode(node);
                this.nodeView.hideNodeExpander(node);
            }
        });
    }

    private _renderEdges(mind: JmMind, viewOffset: JmPoint): void {
        Object.values(mind._nodes)
            .filter((node: JmNode)=>!node.isRoot())
            .forEach((node: JmNode)=>{
                if(this.arranger.isNodeVisible(node)) {
                    const sourcePoint = this.arranger.calculateNodeOutgoingPoint(node.parent!);
                    const targetPoint = this.arranger.calculateNodeIncomingPoint(node);
                    const absoluteSourcePoint = sourcePoint.offset(viewOffset);
                    const absoluteTargetPoint = targetPoint.offset(viewOffset);
                    this.edgeView.drawLine(node, absoluteSourcePoint, absoluteTargetPoint, this._resolveLineStyle(node));
                }else{
                    this.edgeView.eraseLine(node);
                }
            });
    }

    /**
     * Resolves the style of the line that connects a node to its parent.
     *
     * @remarks
     * Three layers, most specific first:
     *
     * 1. `node.style.incoming` — this one line.
     * 2. The node's tone — a subtree reads as one visual grouping, because the
     *    tone's `lineColor` differs from the fill rather than repeating it.
     * 3. The theme's `line` block — width, pattern and curve for the map.
     *
     * The line belongs to the child, not the parent: a line connects exactly one
     * child, so the child is the natural owner and can restyle its own
     * connection without touching its siblings. v1 did the same, reading
     * `leading-line-color` off the child's `data`.
     *
     * `curve` deliberately does not fall back to the tone. A tone is a colour,
     * and letting it carry geometry would make two nodes of the same tone but
     * different shapes impossible to express.
     */
    private _resolveLineStyle(node: JmNode): JmResolvedLineStyle {
        const theme = this.theme;
        const incoming = node.style?.incoming;
        // Same fallback the node's own fill uses - a node without a tone wears
        // the document's defaultTone, and the line leading to it follows.
        const tone = resolveNodeTone(node.style, theme);
        // The default palette is the last resort for an unknown or unstyled
        // tone, and it comes from the same constant the theme was built from, so
        // an untoned node never falls through to a colour of its own.
        const palette = theme.tones?.[tone as JmTone] ?? JSMIND_THEME_DEFAULT.tones?.[JmTone.Default];

        // Every fallback reads the theme. The final literal is unreachable while
        // JSMIND_THEME_DEFAULT defines a default tone - it exists so the type is
        // `string`, not as a second source of truth that could drift.
        return {
            color: incoming?.color ?? palette?.lineColor ?? '#b0b0b0',
            width: incoming?.width ?? theme.line?.width ?? 2,
            pattern: incoming?.pattern ?? theme.line?.pattern ?? JmLinePattern.Solid,
            curve: incoming?.curve ?? theme.line?.curve ?? JmLineCurve.Bezier,
        };
    }

    /**
     * Renders the current content to an image.
     *
     * Kept on the view rather than reached into from outside: the host element
     * and the shadow root are both private, and they are exactly what the
     * capture needs.
     *
     * @param options - Scale, format and quality.
     * @returns The encoded image plus its dimensions.
     */
    async capture(options?: JmExportImageOptions): Promise<JmExportImageResult> {
        return await captureShadowContent(this.container, this.shadowRoot, this.viewSize, options);
    }

    /**
     * Changes the zoom factor, holding one point still.
     *
     * @remarks
     * The anchored point is held while the content still overflows this axis -
     * that is the wheel gesture's promise. On an axis the content fits there is
     * no band for a pan to move in, so the map is centred instead: the anchor
     * would otherwise divide by the new zoom and push the map off a box it fits,
     * where no pan can bring it back.
     *
     * A zoom to the factor already in effect changes nothing, origin included:
     * every point is already still, so there is no new factor to settle against.
     *
     * @param scale - Requested factor, clamped to the range the view accepts.
     * @param anchor - Point to hold still, in the view's own pixels. Defaults to
     * the middle of the viewport, which is what a control without a pointer
     * position wants.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before anything is measured.
     */
    zoomTo(scale: number, anchor?: JmViewportAnchor): void {
        this._requireViewport('zoomTo');
        this._setViewport(
            zoomViewport(
                this.viewport,
                scale,
                anchor ?? this._viewportCentre(),
                this.contentBounds,
                this._viewportSize()
            )
        );
    }

    /**
     * Reads the current viewport.
     *
     * @remarks
     * `x`/`y` are the origin the pan commands write, and `mode` says which
     * mechanism owns the box. Read-only, so it is allowed in both modes: a
     * host that has to decide `touch-action` before a gesture asks here, and
     * the answer for a native instance is `canPan: false` - the browser is
     * doing the scrolling, the library is not.
     *
     * The browser's scroll offset is deliberately not folded into `x`/`y`: in
     * native mode that displacement belongs to the browser, and reporting it as
     * a viewport origin would make the same number mean two things depending on
     * whose scroll it is. A native instance therefore reports the identity.
     *
     * @returns The origin, the zoom factor, the visible size and the mode.
     */
    getViewport(): JmViewport {
        const size = this._viewportSize();
        return {
            x: this.viewport.x,
            y: this.viewport.y,
            scale: this.viewport.scale,
            width: size.width,
            height: size.height,
            canPan: this.viewportMode === 'viewport'
                && viewportCanPan(this.contentBounds, size, this.viewport.scale),
            mode: this.viewportMode,
        };
    }

    /**
     * The host element this view was created in.
     *
     * Callers that bind input listeners use this query rather than holding the
     * view or passing the container again. The view itself does not listen.
     *
     * @returns The container element given to `jsMind.create`.
     */
    getContainer(): HTMLElement {
        return this.container;
    }

    /**
     * Selects a set of nodes, replacing the current selection, or clears it.
     *
     * @remarks
     * Selection is view state: it paints `.jsmind-node-selected` on each
     * selected node's element and changes nothing in the model, so a save made
     * while nodes are selected writes the same document a save made before it
     * did.
     *
     * The array replaces the whole selection: nodes in it are selected, and
     * nodes that were selected but are not in it lose the class in the same
     * call. `[id]` selects that one node. Several ids select all of them at
     * once. A repeated id is kept once, at its first position, so the order
     * read back follows the order given.
     *
     * Passing `[]` or `null` clears it. That is also what a click on the
     * background does, through the `jsmind/interact` module - the view never
     * listens for input itself.
     *
     * Re-applied on every settle, so a selected node that is hidden and shown
     * again (an ancestor folded and unfolded) comes back wearing the class
     * instead of losing the state to an element that was re-created.
     *
     * @param nodeIds - Ids of nodes in the open mind map, or `[]` or null to
     * clear the selection.
     * @throws {@link JsMindError} When the array is not empty and this view has
     * not been given a map yet, or when any id is not one of that map's nodes.
     * Nothing changes then: the selection stays as it was. An empty array or a
     * `null` argument is never an error: clearing is valid in every state,
     * including with no map open.
     *
     * Closing the map clears it here as well, so an id of a map that was
     * closed is no longer one of this view's nodes: the call throws instead of
     * selecting on the last map shown.
     */
    selectNodes(nodeIds: readonly string[] | null): void {
        if (nodeIds === null || nodeIds.length === 0) {
            this._setSelection([]);
            return;
        }
        const mind = this.mind;
        if (!mind) {
            throw new JsMindError('No mind map is currently open');
        }
        const next: string[] = [];
        for (const nodeId of nodeIds) {
            // Same own-property check `centerOn` makes, for the same reason: an id
            // such as `constructor` would otherwise resolve to a prototype member
            // and read as a node.
            const node = Object.prototype.hasOwnProperty.call(mind._nodes, nodeId) ? mind._nodes[nodeId] : undefined;
            if (!node) {
                throw new JsMindError(`Node '${nodeId}' is not in the open mind map`);
            }
            if (!next.includes(nodeId)) {
                next.push(nodeId);
            }
        }
        this._setSelection(next);
    }

    /**
     * Reads which nodes are selected.
     *
     * @returns A copy of the selected node ids, in selection order. Empty when
     * nothing is selected.
     */
    getSelectedNodeIds(): string[] {
        return [...this.selectedNodeIds];
    }

    /**
     * Adopts a selection and paints the difference.
     *
     * @remarks
     * The class is taken off the nodes that are no longer selected and added to
     * the nodes that are newly selected in the same call. A node selected
     * before and after is left alone, which keeps a repeated click from
     * touching its element.
     *
     * @param nodeIds - The ids to select, or an empty array to clear.
     * @private
     */
    private _setSelection(nodeIds: string[]): void {
        const previous = this.selectedNodeIds;
        this.selectedNodeIds = nodeIds;
        for (const id of previous) {
            if (!nodeIds.includes(id)) {
                this._paintSelection(id, false);
            }
        }
        for (const id of nodeIds) {
            if (!previous.includes(id)) {
                this._paintSelection(id, true);
            }
        }
    }

    /**
     * Applies the stored selection to the elements that carry it now.
     *
     * @remarks
     * A settle reuses the node elements it already painted, so the class would
     * survive one on its own. This runs after `_settleNode` anyway: an element
     * created after the selection was made (a node added to the map, a map
     * reopened on the same view) has never worn the class, and the settle is the
     * only point that knows it exists.
     *
     * @private
     */
    private _reapplySelection(): void {
        for (const id of this.selectedNodeIds) {
            this._paintSelection(id, true);
        }
    }

    /**
     * Adds or removes the selected class on one node's painted element.
     *
     * @param nodeId - Id of the node to paint.
     * @param selected - Whether the node should wear the class.
     * @private
     */
    private _paintSelection(nodeId: string, selected: boolean): void {
        const element = this.mind?.findNodeById(nodeId)?._data.view.element;
        element?.classList.toggle('jsmind-node-selected', selected);
    }


    /**
     * Classifies what sits at an element or a viewport point: a node, its expander, or the background.
     *
     * This is a query, not a DOM listener. See {@link JmCommander.hitTarget}.
     *
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns The most specific target at that element or point.
     */
    hitTarget(input: JmHitTargetInput): JmHitTargetResult {
        return hitTargetView(input, this.container, this.shadowRoot);
    }

    /**
     * Works out where a dragged node would land at an element or point.
     *
     * This is a query, not a DOM listener. See {@link JmCommander.hitPlacement}.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param input - An element, or CSS viewport coordinates. Not an `Event`.
     * @returns Whether the drop is allowed, with the destination when there is
     * a candidate parent to name.
     */
    hitPlacement(movingNodeId: string, input: JmHitTargetInput): JmHitPlacementResult {
        return hitPlacementView(movingNodeId, input, this.mind, this.container, this.shadowRoot);
    }

    /**
     * Chooses the parent a dragged node would join from where its ghost is.
     *
     * Unlike {@link JmCommander.hitPlacement}, the pointer plays no part. The
     * dragged node's incoming point is the midpoint of the ghost edge facing
     * the root, and the parent is the shown node (not the dragged node or one
     * of its descendants; the root may be) whose outgoing point, from
     * `arranger.calculateNodeOutgoingPoint`, is nearest to it. There is no
     * distance limit. The sibling position and the root side are measured from
     * the ghost's centre with the same rules `hitPlacement` uses.
     *
     * The answer carries both ends of the hint line in CSS viewport pixels, and
     * - when the chosen parent is a leaf that shows no expander of its own -
     * the box a translucent stand-in expander belongs in.
     *
     * @param movingNodeId - Id of the node being dragged.
     * @param ghost - The ghost's box, in CSS viewport pixels.
     * @returns The chosen parent and the hint line, or why there is none.
     *
     * @internal
     */
    dragPlacement(movingNodeId: string, ghost: JmDragGhostBox): JmDragPlacementResult {
        const placement = dragPlacementView(
            movingNodeId,
            ghost,
            this.mind,
            this.shadowRoot,
            this.arranger,
            (point) => this._layoutPointToViewport(point)
        );
        if (!placement.allowed) {
            return placement;
        }
        const expander = this._dragTargetExpander(placement.dest.parentId);
        return expander ? { ...placement, expander } : placement;
    }

    /**
     * The stand-in expander a drop target that shows none of its own needs.
     *
     * @remarks
     * Only a leaf gets one. The root has no expander element at all, and a node
     * with children already wears the real control, so a copy would sit on top
     * of it and say nothing.
     *
     * The box is the point `arranger.calculateNodeExpanderPoint` names - the
     * same point `placeNodeExpander` paints the real control at - mapped to the
     * viewport the way every other layout point is. Its side is the theme's
     * expander size, and it travels with the scale the map is painted at so the
     * copy can be drawn at the same zoom.
     *
     * @param parentId - Id of the parent the lift would attach to.
     * @returns The box and drawing to use, or null when the lift would leave a
     * real expander beside the node.
     */
    private _dragTargetExpander(parentId: string): JmDragTargetExpander | null {
        const target = this.mind?.findNodeById(parentId);
        if (!target || target.isRoot() || target.children.length > 0) {
            return null;
        }
        const topLeft = this._layoutPointToViewport(this.arranger.calculateNodeExpanderPoint(target));
        return {
            left: topLeft.x,
            top: topLeft.y,
            size: this.theme.expander?.size ?? JSMIND_THEME_DEFAULT.expander?.size ?? 0,
            scale: this._referenceNodeBox()?.scale ?? 1,
            style: this.options.expander.style,
        };
    }

    /**
     * Maps a layout point to CSS viewport pixels through a painted node.
     *
     * A node's canvas coordinate is its layout point plus `viewOffset`, and the
     * node element's `left`/`top` are that canvas coordinate. Its bounding rect
     * is where that same corner is painted, after the viewport transform and
     * any native scrolling, so the two together give the offset and the painted
     * scale.
     *
     * @param point - A point in layout coordinates.
     * @returns The point in CSS viewport pixels.
     */
    private _layoutPointToViewport(point: { x: number; y: number }): JmViewportPoint {
        const canvas = {
            x: point.x + this.viewOffset.x,
            y: point.y + this.viewOffset.y,
        };
        const reference = this._referenceNodeBox();
        if (!reference) {
            return canvas;
        }
        return {
            x: reference.rect.left + reference.scale * (canvas.x - reference.canvas.x),
            y: reference.rect.top + reference.scale * (canvas.y - reference.canvas.y),
        };
    }

    /**
     * A painted node with its canvas position, painted box and painted scale.
     *
     * @returns The reference, or null when no shown node is painted.
     */
    private _referenceNodeBox(): {
        canvas: { x: number; y: number };
        rect: DOMRect;
        scale: number;
    } | null {
        const mind = this.mind;
        if (!mind) {
            return null;
        }
        const candidates: JmNode[] = [mind.root];
        for (const node of candidates) {
            for (const child of node.children) {
                candidates.push(child);
            }
            if (!this.arranger.isNodeVisible(node)) {
                continue;
            }
            const element = node._data.view.element?.element;
            if (!element || element.style.visibility === 'hidden') {
                continue;
            }
            const canvas = {
                x: Number.parseFloat(element.style.left),
                y: Number.parseFloat(element.style.top),
            };
            if (!Number.isFinite(canvas.x) || !Number.isFinite(canvas.y)) {
                continue;
            }
            const rect = element.getBoundingClientRect();
            // The layout size is the measured border-box width the node was
            // placed with; `offsetWidth` would round it to whole pixels.
            const unscaledWidth = node._data.layout.size.width;
            const scale = unscaledWidth > 0 && rect.width > 0
                ? rect.width / unscaledWidth
                : this.viewport.scale;
            return { canvas, rect, scale };
        }
        return null;
    }

    /**
     * Puts a map-space point at the viewport's top-left corner.
     *
     * @remarks
     * The box is already the viewport's: {@link takeOverViewport} ran when the
     * map was opened, which is why the origin is written against the same box
     * the size is read from.
     *
     * @param x - Map-space x to show at the left edge.
     * @param y - Map-space y to show at the top edge.
     */
    panTo(x: number, y: number): void {
        this._requireViewport('panTo');
        this._setViewport(panViewportTo(this.viewport, new JmPoint(x, y), this.contentBounds, this._viewportSize()));
    }

    /**
     * Moves the viewport by a drag, in viewport pixels.
     *
     * @param dx - Horizontal travel in viewport pixels.
     * @param dy - Vertical travel in viewport pixels.
     */
    panBy(dx: number, dy: number): void {
        this._requireViewport('panBy');
        this._setViewport(panViewport(this.viewport, dx, dy, this.contentBounds, this._viewportSize()));
    }

    /**
     * Moves the map so that one node's centre sits in the middle of the
     * viewport, leaving the zoom alone.
     *
     * @remarks
     * The node's box lives in two spaces that differ by `viewOffset`: the
     * arranger gives its corner in layout space, and what the viewport's
     * `x`/`y` are written against - the same space the renderer puts in
     * `style.left/top` - is that plus the centring offset. Without the offset
     * the map misses the middle by however far the content's own centre has
     * been shifted, which is hundreds of pixels on a wide map.
     *
     * The box is the viewport's already: the handover ran when the map was
     * opened, so the middle this reads and the origin it writes are measured
     * against the same box. Doing it here instead would move the map twice for
     * one command.
     *
     * The origin then goes through {@link JmView.panTo}, so it is clamped to the
     * content exactly as a pan is: an edge node stops short of the middle rather
     * than pulling empty canvas into view, and a map that fits its box does not
     * move at all.
     *
     * @param nodeId - Id of a node in the open mind map.
     */
    centerOn(nodeId: string): void {
        this._requireViewport('centerOn');
        const mind = this.mind;
        if (!mind) {
            throw new JsMindError('No mind map is currently open');
        }
        // `_nodes` is a plain object, so `_nodes['constructor']` answers with
        // `Object.prototype.constructor` rather than `undefined`: the lookup
        // succeeds and the failure surfaces later as a `TypeError` from reading
        // `layout` off a function. Asking the object whether it owns the key is
        // what keeps an id that only exists on the prototype outside the map.
        const node = Object.prototype.hasOwnProperty.call(mind._nodes, nodeId) ? mind._nodes[nodeId] : undefined;
        if (!node) {
            throw new JsMindError(`Node '${nodeId}' is not in the open mind map`);
        }
        const corner = this.arranger.calculateNodePoint(node).offset(this.viewOffset);
        const size = node._data.layout.size;
        const focus = new JmPoint(corner.x + size.width / 2, corner.y + size.height / 2);
        const origin = viewportOriginFor(focus, this._viewportCentre(), this.viewport.scale);
        this.panTo(origin.x, origin.y);
    }

    /**
     * Fits the map to the viewport, shrinking, expanding, or both.
     *
     * @remarks
     * Two steps, both composed from the arithmetic beside them: the zoom the
     * mode allows, and the origin that puts the content's middle in the middle
     * of the box.
     *
     * The mode is optional and narrows the fit rather than defining it: with
     * none, a map too large for the box is scaled down and one too small is
     * scaled up, which is what a single "fit" button asks for. `'shrink'` and
     * `'expand'` each name one of those and leave the other state at its
     * natural size.
     *
     * The origin is written rather than handed to {@link JmView.panTo}, and
     * that is the answer the whole design turns on. At exactly-fitting zoom the
     * pan's band is empty - `span == 0` on the binding axis, `span < 0` on the
     * loose one - so `panTo` keeps the origin it had, and `centerOn` (which is
     * built on it) does not move either. A fit composed from `zoomTo` and
     * `centerOn` would therefore leave a map in whatever corner it was dragged
     * to, and no drag could bring it back, because the band stays empty. So
     * this composes the same arithmetic with the clamp left out: there is
     * nothing to clamp into, and the only origin that shows the content the way
     * the mode asks is the one that shows its middle.
     *
     * The box is the viewport's already - the handover ran when the map was
     * opened - so there is no scrollbar in the size read here and the first fit
     * of a map answers what the second one answers.
     *
     * @param mode - `'shrink'` for a map too large for the box, `'expand'` for
     * one too small. Omit it to correct both directions.
     * @throws {@link JsMindError} When the instance was created with
     * `{ view: { viewportMode: 'native' } }`, before the mode or the map is looked at.
     * @throws {@link JsMindError} When `mode` is given as neither of those two,
     * before the box is touched, so a refused call leaves the view exactly as
     * it was.
     * @throws {@link JsMindError} When this view has not been given a map yet:
     * there is no content to fit, and the scale and origin a zero-sized box
     * produces would shift the first map that is opened afterwards. Closing
     * the map clears it here as well, so a fit after `close()` throws too.
     */
    fitToView(mode?: JmFitToViewMode): void {
        this._requireViewport('fitToView');
        if (mode !== undefined && mode !== 'shrink' && mode !== 'expand') {
            throw new JsMindError(`Unknown fit mode '${String(mode)}'; expected 'shrink', 'expand' or no mode`);
        }
        if (this.mind === null) {
            throw new JsMindError('No mind map is currently open');
        }
        this._setViewport(fitViewport(this.contentBounds, this._viewportSize(), mode));
    }

    /**
     * Refuses a viewport command on an instance that never took the box over.
     *
     * @remarks
     * The mode is a construction option, so there is nothing to switch here and
     * nothing to fall back to. Throwing is what keeps the failure at the call
     * site: a command that quietly did nothing would surface much later, as a
     * map that does not move, and only the person clicking would notice.
     *
     * The message names the option because the caller has to rebuild the
     * instance with it - no argument to this command can fix the mode.
     *
     * @param action - Name of the command that was called.
     * @private
     */
    private _requireViewport(action: string): void {
        if (this.viewportMode === 'native') {
            throw new JsMindError(
                `${action} needs the transform viewport, but this JsMind uses native scrolling; ` +
                'construct it with { view: { viewportMode: \'viewport\' } }'
            );
        }
    }

    /**
     * Stores a computed viewport state and paints it.
     *
     * @param state - State to adopt, already clamped by the arithmetic.
     */
    private _setViewport(state: JmViewportTransform): void {
        this.viewport.x = state.x;
        this.viewport.y = state.y;
        this.viewport.scale = state.scale;
        this._applyViewport();
    }

    /**
     * Applies the instance's viewport mode to the inner box, and puts the map
     * back at the identity.
     *
     * @remarks
     * Called by `JsMind.open` on every open, and on no other occasion. The mode
     * is fixed at construction, so the box has to be the viewport's before the
     * reader can move anything - waiting for the first command is what made the
     * box grow by a scrollbar's width at the moment of the first gesture. Doing
     * it on every open is also what keeps a second map from inheriting the
     * corner and the zoom the first one was left at.
     *
     * Idempotent: the origin is reset, and the only thing that could differ
     * between two calls is the scroll offset, which the first call removes.
     *
     * Nothing here measures the box. The handover reads `scrollLeft`/`scrollTop`
     * and writes `overflow` and `transform`; the size read by pan, zoom, fit and
     * `getViewport()` comes later, from a box that is already the viewport's.
     *
     * A native instance does nothing at all: the browser keeps the box, and its
     * transform is never written.
     */
    takeOverViewport(): void {
        if (this.viewportMode === 'native') {
            return;
        }
        const element = this.innerContainer.element;
        // Every map starts at the identity. A reopened map is laid out from the
        // model, so an origin and a zoom inherited from the previous one would
        // show this map from wherever the reader happened to leave that one.
        this.viewport.x = 0;
        this.viewport.y = 0;
        this.viewport.scale = 1;
        // Whatever the box had already scrolled to is the same displacement an
        // origin describes, so folding one into the other is what keeps the
        // picture from jumping at the moment the transform takes over. It is
        // zero from the second open on, because a taken-over box does not
        // scroll; the fold is here for the first one.
        this.viewport.x += element.scrollLeft / this.viewport.scale;
        this.viewport.y += element.scrollTop / this.viewport.scale;
        element.scrollLeft = 0;
        element.scrollTop = 0;
        // `visible`, not `hidden`: native scrolling has to go, but clipping must
        // not move to this box. An `overflow` that clips does so in the element's
        // own coordinate space, and this box is only as big as the view - so
        // below 1x it would keep showing the same slice of the map, merely
        // smaller, and the rest of the map would be neither painted nor, before
        // pan exists, reachable. `visible` produces no scrollbars either, so it
        // ends native scrolling just as `hidden` does. Clipping stays on `:host`,
        // which is the same size as the view and already has it.
        element.style.overflow = 'visible';
        this._applyViewport();
    }

    /**
     * Writes the viewport state onto the inner box.
     *
     * @remarks
     * The transform lives on the inner box rather than on a wrapper of its own
     * for two reasons: the box is already there and the content is positioned
     * inside it, and `export.ts` resets `transform` on the box it clones, which
     * is what keeps a capture independent of where the view happens to be
     * looking.
     */
    private _applyViewport(): void {
        const element = this.innerContainer.element;
        element.style.transformOrigin = '0 0';
        element.style.transform = viewportCssTransform(this.viewport);
    }

    /**
     * The visible box's size, in CSS pixels.
     *
     * @returns Width and height of the inner box, read from layout so the
     * viewport transform cannot change what it reports.
     */
    private _viewportSize(): JmSize {
        return new JmSize(this.innerContainer.element.clientWidth, this.innerContainer.element.clientHeight);
    }

    /**
     * The middle of the visible box, in the view's own pixels.
     *
     * @returns The default zoom anchor.
     */
    private _viewportCentre(): JmViewportAnchor {
        const size = this._viewportSize();
        return { x: size.width / 2, y: size.height / 2 };
    }

    private _updateViewSize(mind: JmMind): void {
        const mindBounds = this.arranger.calculateMindBounds(mind);
        const mindViewSize = mindBounds.size;
        const minWidth = mindViewSize.width + this.options.padding.left + this.options.padding.right;
        const minHeight = mindViewSize.height + this.options.padding.top + this.options.padding.bottom;
        this.viewSize.width = Math.max(this.innerContainer.clientWidth, minWidth);
        this.viewSize.height = Math.max(this.innerContainer.clientHeight, minHeight);

        const centerOffset = mindBounds.center;
        this.viewOffset.x = this.viewSize.width / 2 - centerOffset.x;
        this.viewOffset.y = this.viewSize.height / 2 - centerOffset.y;

        // The same centring `viewOffset` just applied, read back as a rectangle:
        // the content's middle lands on the canvas's middle, so its corners are
        // half of each size away from it. A pan clamps against this - after the
        // transform takes the inner box over, the box is only as big as the
        // view and nothing else stops the map from being dragged out of it.
        this.contentBounds.left = this.viewSize.width / 2 - mindViewSize.width / 2;
        this.contentBounds.top = this.viewSize.height / 2 - mindViewSize.height / 2;
        this.contentBounds.width = mindViewSize.width;
        this.contentBounds.height = mindViewSize.height;
    }
}
