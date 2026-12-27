import { JmObserverManager } from '../observer/manager.ts';
import { JmEdge, type EdgeCreationOptions, type JmEdgeType } from './data/edge.ts';
import { JmNode, type NodeCreationOptions, type NodeDestinationOptions, JmNodeSide } from './data/node.ts';
import { JmNodeContent } from './data/node-content.ts';
import { type MindMetadata, type MindOptions, DEFAULT_METADATA, DEFAULT_OPTIONS } from '../common/option.ts';
import { mergeObjects, copyPlain } from '../common/object.ts';
import { SimpleIdGenerator } from '../generation/index.ts';
import type { JmStyle } from './data/style.ts';
import { JSMIND_THEME_PRESETS, ownNodeStyle, resolveJmStyle } from './data/style.ts';
import { JmNodeManager } from './manager/node-manager.ts';

import { JmMindEvent } from './event/data.ts';
import { JsMindError } from '../common/error.ts';

/**
 * Represents a mind map with nodes and edges.
 *
 * @public
 */
export class JmMind {
    /** Metadata for the mind map. */
    meta: MindMetadata;

    /** Configuration options for the mind map. */
    options: MindOptions;

    /**
     * Style declaration for the mind map.
     *
     * @remarks
     * Always present, never null: a map whose file says nothing starts as
     * `{ theme: "default" }`, so `mind.style.defaultTone = "danger"` is a write
     * that needs no existence check.
     *
     * This mind map inherits from `style.theme` (default `"default"`) and
     * overrides whatever else the declaration lists. Resolution and deep
     * merging happen at render time via `resolveJmStyle`, not here — this
     * field stores what the file said, plus whatever a caller wrote since.
     *
     * The block is observed. Writing one of its fields, or assigning a whole
     * declaration, reports a {@link JmMindEventType.StyleUpdated} event, which
     * is what lets an open map repaint itself instead of being reopened. Only
     * the top level is wrapped: a nested section (`tones`, `node`, ...) is
     * replaced as a whole, so assigning the section is what makes it
     * observable — writing inside one is not.
     *
     * A write is checked before it is stored: the declaration must resolve to a
     * theme, so a map holding `theme: "dark"` (a preset this version does not
     * have) or a non-object is refused with a thrown `JsMindError` and the
     * declaration keeps the value it had. Storing it first would leave the map
     * in a state `resolveJmStyle` cannot render, and every later write would
     * fail in the repaint that follows it.
     *
     * Setting the declaration to `null` or `undefined` is refused: the field
     * always exists, and clearing the overrides is a declaration that states
     * none of them.
     */
    get style(): JmStyle {
        return this._manageStyle(this._style);
    }

    /**
     * Replaces the whole style declaration.
     *
     * @remarks
     * A whole assignment is reported as a change of the `style` property, with
     * detached copies of the declaration before and after — the same shape the
     * node-level style assignment reports. A declaration handed back unchanged
     * (including the wrapper this field handed out) reports nothing.
     *
     * A declaration that would not render is refused before it is stored, the
     * same way a field write is.
     *
     * @param value - The new declaration.
     * @throws {@link JsMindError} If the declaration is null, undefined, or does
     * not resolve to a theme.
     */
    set style(value: JmStyle) {
        if (value === null || value === undefined) {
            throw new JsMindError('mind.style cannot be null or undefined');
        }
        // A caller can hand back the wrapper this field produced, or a fresh
        // object containing one. Storing the raw object behind it keeps the
        // wrappers from stacking, which would report one event per layer.
        const raw = this._rawStyles.get(value) ?? value;
        if (raw === this._style) {
            return;
        }
        this._assertRenderableStyle(raw);
        const originValue = copyPlain(this._style);
        this._style = raw;
        this.observerManager.notifyObservers(
            JmMindEvent.onStyleUpdated(this, 'style', originValue, copyPlain(raw))
        );
    }

    /** Manager for observers of this mind map. */
    observerManager: JmObserverManager<JmMind>;

    /** Manager for node operations. */
    nodeManager: JmNodeManager;

    /** @internal Internal ID generator for nodes and edges. */
    _idGenerator: SimpleIdGenerator;

    /**
     * The token shared by every event emitted by the public call in progress.
     *
     * @internal
     */
    private _changeBatch: object | null = null;

    /** @internal Dictionary of all nodes by ID. */
    _nodes: Record<string, JmNode>;

    /** @internal Dictionary of all edges by ID. */
    _edges: Record<string, JmEdge>;

    /** @internal The root node of the mind map. */
    _root: JmNode;

    /** The style declaration stored by this map, without a wrapper. */
    private _style: JmStyle;

    /** Wrappers this map handed out, one per raw declaration. */
    private readonly _styleProxies = new WeakMap<object, JmStyle>();

    /** Raw declarations behind the wrappers this map handed out. */
    private readonly _rawStyles = new WeakMap<object, JmStyle>();

    /**
     * Creates a new mind map.
     *
     * @param metadata - Metadata for the mind map.
     * @param options - Configuration options for the mind map.
     */
    constructor(metadata: Partial<MindMetadata> = {}, options: Partial<MindOptions> = {}) {
        this.meta = mergeObjects(DEFAULT_METADATA, metadata) as MindMetadata;
        this.options = mergeObjects(DEFAULT_OPTIONS.mind, options) as MindOptions;
        // Present from the start: the declaration is a field every write can
        // reach, and `{ theme: "default" }` is what "the file named no theme"
        // means. Assigned without the setter - there is nothing to report yet.
        this._style = { theme: 'default' };
        this.observerManager = new JmObserverManager<JmMind>(this);
        this.nodeManager = new JmNodeManager((node, property, originValue, newValue) =>
            this._onNodeUpdated(node, property, originValue, newValue)
        );
        this._idGenerator = new SimpleIdGenerator('jm-');
        this._nodes = {};
        this._edges = {};
        this._root = this._createRootNode();
    }

    /**
     * Gets the root node.
     *
     * @returns The root node.
     */
    get root(): JmNode {
        return this.lite(this._root);
    }

    /**
     * Adds an edge between two nodes.
     *
     * @param sourceNodeId - The source node ID.
     * @param targetNodeId - The target node ID.
     * @param type - The edge type.
     * @param options - Optional edge creation options.
     * @returns The created edge.
     * @throws {@link JsMindError} If the source or target node does not exist.
     */
    addEdge(sourceNodeId: string, targetNodeId: string, type: JmEdgeType, options?: EdgeCreationOptions): JmEdge {
        return this._runInChangeBatch(() => {
            // Validate nodes exist
            this._getNodeById(sourceNodeId);
            this._getNodeById(targetNodeId);

            const edgeId = (options && options.edgeId) || this._idGenerator.newId();
            const label = (options && options.label) || null;
            const edge = new JmEdge(edgeId, sourceNodeId, targetNodeId, type, label);
            if (options && options.style !== undefined) {
                edge.style = options.style;
            }
            this._edges[edgeId] = edge;

            // Emit event
            this.observerManager.notifyObservers(JmMindEvent.onEdgeAdded(edge));

            return edge;
        });
    }


    /**
     * Adds a child node under a parent. A string is stored as text content;
     * a {@link JmNodeContent} is used as-is.
     *
     * @param content - Text, or a {@link JmNodeContent} object.
     * @param parentId - The parent node ID.
     * @returns The created node.
     * @throws {@link JsMindError} If `parentId` is missing, `content` is missing,
     * or `content` is not a string or {@link JmNodeContent}.
     */
    addChildNode(content: unknown, parentId: string): JmNode {
        return this._runInChangeBatch(() => {
            if(!parentId) {
                throw new JsMindError('parentId is required for addChildNode');
            }
            if(!content) {
                throw new JsMindError('content is required for addChildNode');
            }

            let nodeContent: JmNodeContent;
            if(content instanceof JmNodeContent) {
                nodeContent = content;
            } else if(typeof content === 'string') {
                nodeContent = JmNodeContent.createText(content);
            } else {
                throw new JsMindError('content must be a string or a JmNodeContent object');
            }
            return this.addNode(nodeContent, { parentId: parentId });
        });
    }

    /**
     * Adds a new node to the mind map at a specific destination.
     *
     * @param content - Content for the new node.
     * @param destOptions - Destination options (required).
     * @param nodeOptions - Optional node creation options.
     * @returns The created node.
     * @throws {@link JsMindError} If destOptions.parentId is missing.
     */
    addNode(content: JmNodeContent, destOptions: NodeDestinationOptions, nodeOptions?: NodeCreationOptions): JmNode {
        return this._runInChangeBatch(() => {
            // Validate destination options
            if (!destOptions || !destOptions.parentId) {
                throw new JsMindError('destOptions.parentId is required for addNode');
            }

            // Get target parent
            const targetParent = this._getNodeById(destOptions.parentId);

            // Create node content
            const nodeContent = content instanceof JmNodeContent ? content : JmNodeContent.fromObject(content);

            // Create and initialize the node
            const node = this._newNode(nodeContent, nodeOptions);

            // Use existing helper method for placement
            this._addNodeToParent(node, targetParent, destOptions.position);

            // Apply destination side if specified
            if (destOptions.side !== undefined && destOptions.side !== null) {
                node.side = destOptions.side;
            }

            // Emit event
            this.observerManager.notifyObservers(JmMindEvent.onNodeAdded(node));

            return this.lite(node);
        });
    }

    /**
     * Finds a node from the mind map by the given ID.
     *
     * @param nodeId - The given node ID.
     * @returns The corresponding node in this mind map if it exists, otherwise null.
     */
    findNodeById(nodeId: string): JmNode | null {
        const node = this._nodes[nodeId];
        return !!node ? this.lite(node) : null;
    }

    /**
     * Gets all edges for a specific node.
     *
     * @param nodeId - The node ID.
     * @param type - Optional edge type filter.
     * @returns Array of edges involving the node.
     */
    getEdges(nodeId: string, type: JmEdgeType | null = null): JmEdge[] {
        return Object.values(this._edges).filter(edge => {
            return (edge.sourceNodeId === nodeId || edge.targetNodeId === nodeId) &&
                   (!type || edge.type === type);
        });
    }

    /**
     * Moves a node to a new parent and position.
     *
     * @param nodeId - The ID of the node to move.
     * @param destOptions - Destination options.
     * @returns The moved node.
     * @throws {@link JsMindError} If destOptions are missing, node not found, or invalid move operation.
     */
    moveNode(nodeId: string, destOptions: NodeDestinationOptions): JmNode {
        return this._runInChangeBatch(() => {
            if (!destOptions || Object.keys(destOptions).length === 0) {
                throw new JsMindError('destOptions are required for moveNode operation');
            }

            const node = this._getNodeById(nodeId);
            if (!node) {
                throw new JsMindError(`Node with ID '${nodeId}' not found`);
            }

            // Skip all logic for root node - it cannot be moved
            if (node === this.root) {
                return this.lite(node);
            }

            // Extract options
            const targetParentId = destOptions.parentId;
            const targetPosition = destOptions.position;
            const targetSide = destOptions.side;

            // Capture original values before any changes
            const oldParent = node.parent;
            const oldPosition = node.parent ? node.parent.children.indexOf(node) : -1;
            const oldSide = node.side;

            // 1. Update parent and position if the node parent is provided and changed
            if (targetParentId && (!node.parent || node.parent.id !== targetParentId)) {
                const targetParent = this._getNodeById(targetParentId);
                if (!targetParent) {
                    throw new JsMindError(`Target parent with ID '${targetParentId}' not found`);
                }

                // Validate that we're not moving a node to be its own descendant
                if (targetParent.isDescendant(node)) {
                    throw new JsMindError('Cannot move a node to be its own descendant');
                }

                // Remove from current parent
                this._removeNodeFromParent(node);

                // Add to new parent at specified position and create edge
                this._addNodeToParent(node, targetParent, targetPosition);
            }

            // 2. Reposition if the node parent is not provided or is not changed, and the targetPosition is provided and changed
            if ((!targetParentId || (node.parent && node.parent.id === targetParentId)) &&
                targetPosition !== undefined && targetPosition !== null) {
                this._repositionNode(node, targetPosition);
            }

            // 3. Update side if the target side is provided and changed
            if (targetSide !== undefined && targetSide !== null) {
                node.side = targetSide;
            }

            // 4. Emit event only if something actually changed
            this._emitNodeMovedEventIfChanged(node, oldParent, oldPosition, oldSide);

            return this.lite(node);
        });
    }

    /**
     * Removes an edge by ID.
     *
     * @param edgeId - The edge ID to remove.
     * @returns True if the edge was removed, false if not found.
     */
    removeEdge(edgeId: string): boolean {
        return this._runInChangeBatch(() => {
            const edge = this._edges[edgeId];
            if (edge) {
                delete this._edges[edgeId];

                // Emit event
                this.observerManager.notifyObservers(JmMindEvent.onEdgeRemoved(edge));
                return true;
            }
            return false;
        });
    }

    /**
     * Removes a node and all its descendants.
     *
     * @param nodeId - The ID of the node to remove.
     * @throws {@link JsMindError} If trying to remove the root node.
     */
    removeNode(nodeId: string): void {
        this._runInChangeBatch(() => {
            const node = this._getNodeById(nodeId);
            if(nodeId == this._root.id) {
                throw new JsMindError('root node can not be removed');
            }

            // remove node from parent's children
            const nodeIndex = node.parent!.children.indexOf(node);
            node.parent!.children.splice(nodeIndex, 1);

            // identify all nodes that need to be cleared
            const nodeIds = node.getAllSubnodeIds();
            nodeIds.push(node.id);

            // remove those nodes
            nodeIds.forEach((id)=> delete this._nodes[id]);

            // remove all relevant edges
            const edgeIds = Object.values(this._edges)
                .filter((e)=>nodeIds.includes(e.sourceNodeId) || nodeIds.includes(e.targetNodeId))
                .map((e) => e.id);
            edgeIds.forEach((id) => delete this._edges[id]);

            // emit event
            this.observerManager.notifyObservers(JmMindEvent.onNodeRemoved(node, nodeIds, edgeIds));
        });
    }

    /**
     * Expands every node in this mind map, including the root.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Sets `folded = false` on each node that is still folded. Nodes already
     * expanded are left alone. Each node whose `folded` changes reports its
     * own change. An open view relayouts and redraws at most once, on the next frame,
     * after this call; the viewport and the selected set are unchanged.
     */
    expandAll(): void {
        this._runInChangeBatch(() => this._applyFoldedBatch(() => false));
    }

    /**
     * Collapses the map so only the root and its direct children stay visible.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * The root is expanded. Every other node is folded, including leaves. Each
     * node whose `folded` changes reports its own change. An open view
     * relayouts and redraws at most once, on the next frame, after this call;
     * the viewport and the selected set are unchanged.
     */
    collapseAll(): void {
        this._runInChangeBatch(() => this._applyFoldedBatch((node) => node !== this._root));
    }

    /**
     * Expands nodes shallower than `depth` and folds the nodes at `depth`.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * The root's direct children are level 1. The root is always expanded.
     * Nodes whose level is less than `depth` are expanded. Nodes whose level
     * equals `depth` are folded. The walk stops at `depth`, so deeper nodes
     * are not visited and keep whatever `folded` they already had. Each node
     * whose `folded` changes reports its own change. An open view relayouts
     * and redraws at most once, on the next frame, after this call; the
     * viewport and the selected set are unchanged.
     *
     * @param depth - Target level; must be an integer >= 1.
     * @throws {@link JsMindError} If `depth` is not an integer >= 1. No node
     * is changed in that case.
     */
    expandToDepth(depth: number): void {
        this._runInChangeBatch(() => {
            if (!Number.isInteger(depth) || depth < 1) {
                throw new JsMindError(`depth must be an integer >= 1, got ${String(depth)}`);
            }

            const changes: Array<{ node: JmNode; folded: boolean }> = [];
            const visit = (node: JmNode, level: number): void => {
                const target = level >= depth;
                if (node.folded !== target) {
                    changes.push({ node, folded: target });
                }
                if (level < depth) {
                    for (const child of node.children) {
                        visit(child, level + 1);
                    }
                }
            };

            visit(this._root, 0);
            this._writeFoldedChanges(changes);
        });
    }

    /**
     * Expands a node and every ancestor on the way up to the root.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * The node's descendants and other branches are left alone. Each node
     * whose `folded` changes reports its own change. An open view relayouts
     * and redraws at most once, on the next frame, after this call; the
     * viewport and the selected set are unchanged.
     *
     * Existence is checked with the map's own keys, the same way
     * `centerOn` does: a prototype name such as `constructor` is not a node.
     *
     * @param nodeId - Id of a node in this mind map.
     * @throws {@link JsMindError} If `nodeId` is not in this mind map. No
     * node is changed in that case.
     */
    expandToNode(nodeId: string): void {
        this._runInChangeBatch(() => {
            if (!Object.prototype.hasOwnProperty.call(this._nodes, nodeId)) {
                throw new JsMindError(`node[id=${nodeId}] does not exist`);
            }

            const changes: Array<{ node: JmNode; folded: boolean }> = [];
            let current: JmNode | null = this._nodes[nodeId];
            while (current) {
                if (current.folded !== false) {
                    changes.push({ node: current, folded: false });
                }
                current = current.parent;
            }
            this._writeFoldedChanges(changes);
        });
    }

    /**
     * Runs a public mutation as one change batch, so every event it emits
     * shares one token.
     *
     * @internal
     * @param work - The mutation to run.
     * @returns What the mutation returned.
     */
    _runInChangeBatch<T>(work: () => T): T {
        if (this._changeBatch !== null) {
            return work();
        }
        this._changeBatch = {};
        try {
            return work();
        } finally {
            this._changeBatch = null;
        }
    }

    /**
     * Returns the token of the public call currently emitting events.
     *
     * @internal
     * @returns The active batch token, or null outside a batched call.
     */
    _getChangeBatchToken(): object | null {
        return this._changeBatch;
    }

    /**
     * Collects every node whose `folded` differs from a target and writes it.
     *
     * @param targetFolded - Returns the folded value this node should have.
     * @private
     */
    private _applyFoldedBatch(targetFolded: (node: JmNode) => boolean): void {
        const changes: Array<{ node: JmNode; folded: boolean }> = [];
        for (const node of Object.values(this._nodes)) {
            const next = targetFolded(node);
            if (node.folded !== next) {
                changes.push({ node, folded: next });
            }
        }
        this._writeFoldedChanges(changes);
    }

    /**
     * Writes each collected `folded` change through the node's managed form.
     *
     * @remarks
     * The write goes through the wrapper `nodeManager.manage` hands to
     * callers, so each node reports its own `folded` change, the same way a
     * caller's `node.folded = ...` does. Writing the raw node stored in
     * `_nodes` would change the value without reporting anything.
     *
     * @param changes - Nodes that need `folded` changed, with the new value.
     * @private
     */
    private _writeFoldedChanges(changes: Array<{ node: JmNode; folded: boolean }>): void {
        for (const change of changes) {
            this.lite(change.node).folded = change.folded;
        }
    }

    /**
     * Adds a node to a new parent at a specific position.
     *
     * @private
     * @param node - The node to add.
     * @param targetParent - The new parent node.
     * @param targetPosition - The position index among siblings.
     */
    _addNodeToParent(node: JmNode, targetParent: JmNode, targetPosition?: number | null): void {
        node.parent = targetParent;

        if (targetPosition === undefined || targetPosition === null) {
            // Add to the end if no position specified
            targetParent.children.push(node);
        } else {
            // Insert at specific position
            const position = Math.max(0, Math.min(targetPosition, targetParent.children.length));
            targetParent.children.splice(position, 0, node);
        }
    }

    /**
     * Creates the root node.
     *
     * @private
     * @returns The created root node.
     */
    _createRootNode(): JmNode {
        const nodeOptions = {
            nodeId: this.options.rootNodeId,
            side: JmNodeSide.Center
        };
        return this._newNode(JmNodeContent.createText(this.meta.name), nodeOptions);
    }

    /**
     * Emits NodeMoved event only if something actually changed.
     *
     * @private
     * @param node - The node that was moved.
     * @param oldParent - The old parent node.
     * @param oldPosition - The old position index.
     * @param oldSide - The old side.
     */
    _emitNodeMovedEventIfChanged(node: JmNode, oldParent: JmNode | null, oldPosition: number, oldSide: JmNodeSide | null): void {
        // Compare actual updated node properties with old values
        const parentChanged = oldParent!.id !== node.parent!.id;
        const positionChanged = oldPosition !== node.parent!.children.indexOf(node);
        const sideChanged = oldSide !== node.side;

        if (parentChanged || positionChanged || sideChanged) {
            const oldParentId = parentChanged ? oldParent!.id : null;
            const oldPositionData = positionChanged ? oldPosition : null;
            const oldSideData = sideChanged ? oldSide : null;
            this.observerManager.notifyObservers(JmMindEvent.onNodeMoved(node, oldParentId, oldPositionData, oldSideData));
        }
    }

    /**
     * Creates a new node and adds it to the mind map.
     *
     * @private
     * @param content - Content for the node.
     * @param nodeOptions - Optional node creation options.
     * @returns The created node.
     */
    _newNode(content: JmNodeContent, nodeOptions?: NodeCreationOptions): JmNode {
        const nodeId = (nodeOptions && nodeOptions.nodeId) || this._idGenerator.newId();
        const node = new JmNode(nodeId, content);
        if (nodeOptions) {
            if (nodeOptions.folded !== undefined) {
                node.folded = nodeOptions.folded;
            }
            if (nodeOptions.side !== undefined) {
                node.side = nodeOptions.side;
            }
            if (nodeOptions.data !== undefined) {
                node.data = nodeOptions.data;
            }
            if (nodeOptions.style !== undefined) {
                node.style = ownNodeStyle(nodeOptions.style);
            }
        }
        this._nodes[nodeId] = node;
        return node;
    }

    /**
     * Handles node update events.
     *
     * @private
     * @param node - The node that was updated.
     * @param prop - The property that was updated.
     * @param originValue - The original value.
     * @param newValue - The new value.
     */
    _onNodeUpdated(node: JmNode, prop: string, originValue: unknown, newValue: unknown): void {
        this.observerManager.notifyObservers(JmMindEvent.onNodeUpdated(node, prop, originValue, newValue));
    }

    /**
     * Removes a node from its current parent.
     *
     * @private
     * @param node - The node to remove from parent.
     */
    _removeNodeFromParent(node: JmNode): void {
        if (!node.parent) {
            return;
        }

        const parent = node.parent;
        const index = parent.children.indexOf(node);
        if (index > -1) {
            parent.children.splice(index, 1);
        }
        node.parent = null;
    }

    /**
     * Repositions a node within the same parent (optimized operation).
     *
     * @private
     * @param node - The node to reposition.
     * @param targetPosition - The new position index among siblings.
     */
    _repositionNode(node: JmNode, targetPosition: number): void {
        if (targetPosition === undefined || targetPosition === null) {
            return;
        }

        const parent = node.parent!;
        const currentIndex = parent.children.indexOf(node);
        const newPosition = Math.max(0, Math.min(targetPosition, parent.children.length));

        if (currentIndex !== newPosition) {
            parent.children.splice(currentIndex, 1);
            parent.children.splice(newPosition, 0, node);
        }
    }

    /**
     * Retrieves a node by node ID.
     *
     * @private
     * @param nodeId - The node ID.
     * @returns The corresponding node.
     * @throws {@link JsMindError} If the node doesn't exist.
     */
    _getNodeById(nodeId: string): JmNode {
        const node = this._nodes[nodeId];
        if(!!node) {
            return node;
        }
        throw new JsMindError(`node[id=${nodeId}] does not exist`);
    }

    /**
     * Returns an observing wrapper for a style declaration.
     *
     * @remarks
     * Only the `set` trap: a read passes straight through. Wrapping the nested
     * sections as well would turn one `tones` assignment into a graph of
     * observable children, and a section is replaced as a whole anyway - the
     * declaration is not a place callers write into field by field.
     *
     * The wrapper is cached per raw declaration, so `mind.style ===
     * mind.style`, and handing the wrapper back for assignment is a no-op
     * rather than one more event layer.
     *
     * @private
     * @param raw - The declaration to wrap.
     * @returns The wrapper for that declaration.
     */
    private _manageStyle(raw: JmStyle): JmStyle {
        const cached = this._styleProxies.get(raw);
        if (cached) {
            return cached;
        }
        const proxy = new Proxy(raw, {
            set: (target: JmStyle, property: string | symbol, value: unknown): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                const originValue = record[property];
                // Checked before the write lands, so a refused value reaches
                // the caller here and the declaration keeps the field it had -
                // a stored `theme: "dark"` would make every later repaint fail.
                if (typeof property === 'string') {
                    this._assertRenderableStyle({ ...target, [property]: value } as JmStyle);
                }
                const applied = Reflect.set(target, property, value);
                // Unchanged writes are silent, like a node's: a caller that
                // restates a value has not changed what the map looks like.
                if (applied && originValue !== value) {
                    this.observerManager.notifyObservers(
                        JmMindEvent.onStyleUpdated(this, String(property), originValue, value)
                    );
                }
                return applied;
            }
        });
        this._styleProxies.set(raw, proxy);
        this._rawStyles.set(proxy, raw);
        return proxy;
    }

    /**
     * Refuses a style declaration that would not render.
     *
     * @remarks
     * The check is the same resolution the view performs (`resolveJmStyle`),
     * run before a write lands rather than during the repaint that follows it,
     * so the failure reaches the caller synchronously and the map keeps the
     * declaration it had.
     *
     * The preset name is checked against the record's own keys first: the
     * presets are a plain object, so `resolveJmStyle` would accept an inherited
     * name such as `toString` and merge `Object.prototype`'s function into the
     * theme.
     *
     * @private
     * @param candidate - The declaration the write would produce.
     * @throws {@link JsMindError} If the declaration does not name a known
     * theme, or is not a style declaration at all.
     */
    private _assertRenderableStyle(candidate: JmStyle): void {
        const themeName = candidate.theme;
        if (typeof themeName === 'string' && !Object.prototype.hasOwnProperty.call(JSMIND_THEME_PRESETS, themeName)) {
            throw new JsMindError(`unknown theme: ${themeName}`);
        }
        try {
            resolveJmStyle(candidate);
        } catch (error) {
            throw new JsMindError(error instanceof Error ? error.message : String(error));
        }
    }

    private lite(node: JmNode): JmNode {
        return this.nodeManager.manage(node);
    }
}
