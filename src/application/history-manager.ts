import { copyPlain } from '../common/object.ts';
import type { JmMind } from '../model/mind.ts';
import type {
    JmMindEvent,
    JmMindEventDataOnEdgeAdded,
    JmMindEventDataOnEdgeRemoved,
    JmMindEventDataOnNodeAdded,
    JmMindEventDataOnNodeMoved,
    JmMindEventDataOnNodeRemoved,
    JmMindEventDataOnNodeUpdated,
    JmMindEventDataOnStyleUpdated,
} from '../model/event/data.ts';
import { JmMindEventType } from '../model/event/index.ts';
import type { EdgeCreationOptions, JmEdge, JmEdgeType } from '../model/data/edge.ts';
import { JmNodeContent, type JmNodeContentType } from '../model/data/node-content.ts';
import type { JmNode, JmNodeSide } from '../model/data/node.ts';
import type { JmLineStyle, JmNodeStyle, JmStyle } from '../model/data/style.ts';
import type { JmObserver } from '../observer/index.ts';

interface ContentSnapshot {
    type: JmNodeContentType;
    value: unknown;
}

interface NodeSnapshot {
    id: string;
    content: ContentSnapshot;
    folded: boolean;
    side: JmNodeSide;
    data: Record<string, unknown>;
    style: JmNodeStyle;
    children: NodeSnapshot[];
}

interface EdgeSnapshot {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    type: JmEdgeType;
    label: string | null;
    style?: JmLineStyle;
}

interface NodePosition {
    parentId: string | null;
    position: number;
}

type NodeProperty = 'content' | 'folded' | 'side' | 'style';

interface NodeAddedOperation {
    kind: 'node-added';
    snapshot: NodeSnapshot;
    parentId: string;
    position: number;
}

interface NodeRemovedOperation {
    kind: 'node-removed';
    snapshot: NodeSnapshot;
    parentId: string;
    position: number;
    edges: EdgeSnapshot[];
}

interface NodeMovedOperation {
    kind: 'node-moved';
    nodeId: string;
    oldParentId: string;
    oldPosition: number;
    oldSide: JmNodeSide;
    newParentId: string;
    newPosition: number;
    newSide: JmNodeSide;
}

interface NodePropertyOperation {
    kind: 'node-property';
    nodeId: string;
    property: NodeProperty;
    before: unknown;
    after: unknown;
}

interface EdgeAddedOperation {
    kind: 'edge-added';
    snapshot: EdgeSnapshot;
}

interface EdgeRemovedOperation {
    kind: 'edge-removed';
    snapshot: EdgeSnapshot;
}

interface MindStyleOperation {
    kind: 'mind-style';
    before: JmStyle;
    after: JmStyle;
}

type HistoryOperation =
    | NodeAddedOperation
    | NodeRemovedOperation
    | NodeMovedOperation
    | NodePropertyOperation
    | EdgeAddedOperation
    | EdgeRemovedOperation
    | MindStyleOperation;

interface HistoryStep {
    operations: HistoryOperation[];
}

function snapshotContent(content: JmNodeContent): ContentSnapshot {
    return {
        type: content.type,
        value: copyPlain(content.value),
    };
}

function restoreContent(snapshot: ContentSnapshot): JmNodeContent {
    return JmNodeContent.fromObject({
        type: snapshot.type,
        value: copyPlain(snapshot.value),
    });
}

function snapshotNode(node: JmNode): NodeSnapshot {
    return {
        id: node.id,
        content: snapshotContent(node.content),
        folded: node.folded,
        side: node.side,
        data: copyPlain(node.data),
        style: copyPlain(node.style),
        children: node.children.map((child) => snapshotNode(child)),
    };
}

function snapshotEdge(edge: JmEdge): EdgeSnapshot {
    const snapshot: EdgeSnapshot = {
        id: edge.id,
        sourceNodeId: edge.sourceNodeId,
        targetNodeId: edge.targetNodeId,
        type: edge.type,
        label: edge.label,
    };
    if (edge.style !== undefined) {
        snapshot.style = copyPlain(edge.style);
    }
    return snapshot;
}

function cloneEdgeSnapshot(snapshot: EdgeSnapshot): EdgeSnapshot {
    const copy: EdgeSnapshot = {
        id: snapshot.id,
        sourceNodeId: snapshot.sourceNodeId,
        targetNodeId: snapshot.targetNodeId,
        type: snapshot.type,
        label: snapshot.label,
    };
    if (snapshot.style !== undefined) {
        copy.style = copyPlain(snapshot.style);
    }
    return copy;
}

function restoreNode(mind: JmMind, snapshot: NodeSnapshot, parentId: string, position: number): void {
    mind.addNode(
        restoreContent(snapshot.content),
        { parentId, position },
        {
            nodeId: snapshot.id,
            folded: snapshot.folded,
            side: snapshot.side,
            data: copyPlain(snapshot.data),
            style: copyPlain(snapshot.style),
        }
    );
    snapshot.children.forEach((child, index) => {
        restoreNode(mind, child, snapshot.id, index);
    });
}

function restoreEdge(mind: JmMind, snapshot: EdgeSnapshot): void {
    const options: EdgeCreationOptions = { edgeId: snapshot.id };
    if (snapshot.label !== null) {
        options.label = snapshot.label;
    }
    if (snapshot.style !== undefined) {
        options.style = copyPlain(snapshot.style);
    }
    mind.addEdge(snapshot.sourceNodeId, snapshot.targetNodeId, snapshot.type, options);
}

function applyNodeProperty(mind: JmMind, nodeId: string, property: NodeProperty, value: unknown): void {
    const node = mind.findNodeById(nodeId);
    if (!node) {
        return;
    }
    switch (property) {
        case 'content':
            node.content = restoreContent(value as ContentSnapshot);
            break;
        case 'folded':
            node.folded = value as boolean;
            break;
        case 'side':
            node.side = value as JmNodeSide;
            break;
        case 'style':
            node.style = copyPlain(value as JmNodeStyle);
            break;
    }
}

function createNodePropertyOperation(data: JmMindEventDataOnNodeUpdated): NodePropertyOperation | null {
    const property = data.property;
    if (property !== 'content' && property !== 'folded' && property !== 'side' && property !== 'style') {
        return null;
    }
    let before: unknown;
    let after: unknown;
    if (property === 'content') {
        before = snapshotContent(data.originValue as JmNodeContent);
        after = snapshotContent(data.newValue as JmNodeContent);
    } else if (property === 'style') {
        before = copyPlain(data.originValue as JmNodeStyle);
        after = copyPlain(data.newValue as JmNodeStyle);
    } else {
        before = data.originValue;
        after = data.newValue;
    }
    return {
        kind: 'node-property',
        nodeId: data.node.id,
        property,
        before,
        after,
    };
}

function undoOperation(mind: JmMind, operation: HistoryOperation): void {
    switch (operation.kind) {
        case 'node-added': {
            if (mind.findNodeById(operation.snapshot.id)) {
                mind.removeNode(operation.snapshot.id);
            }
            break;
        }
        case 'node-removed': {
            if (!mind.findNodeById(operation.parentId)) {
                return;
            }
            restoreNode(mind, operation.snapshot, operation.parentId, operation.position);
            operation.edges.forEach((edge) => restoreEdge(mind, edge));
            break;
        }
        case 'node-moved': {
            if (!mind.findNodeById(operation.nodeId)) {
                return;
            }
            mind.moveNode(operation.nodeId, {
                parentId: operation.oldParentId,
                position: operation.oldPosition,
                side: operation.oldSide,
            });
            break;
        }
        case 'node-property':
            applyNodeProperty(mind, operation.nodeId, operation.property, operation.before);
            break;
        case 'edge-added':
            mind.removeEdge(operation.snapshot.id);
            break;
        case 'edge-removed':
            restoreEdge(mind, operation.snapshot);
            break;
        case 'mind-style':
            mind.style = copyPlain(operation.before);
            break;
    }
}

function redoOperation(mind: JmMind, operation: HistoryOperation): void {
    switch (operation.kind) {
        case 'node-added': {
            if (!mind.findNodeById(operation.parentId)) {
                return;
            }
            if (!mind.findNodeById(operation.snapshot.id)) {
                restoreNode(mind, operation.snapshot, operation.parentId, operation.position);
            }
            break;
        }
        case 'node-removed': {
            if (mind.findNodeById(operation.snapshot.id)) {
                mind.removeNode(operation.snapshot.id);
            }
            break;
        }
        case 'node-moved': {
            if (!mind.findNodeById(operation.nodeId)) {
                return;
            }
            mind.moveNode(operation.nodeId, {
                parentId: operation.newParentId,
                position: operation.newPosition,
                side: operation.newSide,
            });
            break;
        }
        case 'node-property':
            applyNodeProperty(mind, operation.nodeId, operation.property, operation.after);
            break;
        case 'edge-added':
            restoreEdge(mind, operation.snapshot);
            break;
        case 'edge-removed':
            mind.removeEdge(operation.snapshot.id);
            break;
        case 'mind-style':
            mind.style = copyPlain(operation.after);
            break;
    }
}

/**
 * Records document changes of the open mind map so they can be undone and
 * redone.
 *
 * `Since: 2.5.0`
 *
 * @remarks
 * Reach it as `jm.historyManager`, alongside `jm.commander`. It observes the
 * open map's model events and applies undo and redo through `jm.mind`, never
 * through the commander. Undo and redo changes are not recorded as new steps;
 * a new document change after an undo clears the redo entries.
 *
 * Recording is off by default: call {@link JmHistoryManager.enable} first.
 * `disable()` stops recording and clears the history; `clear()` clears it
 * without changing the recording toggle. Neither changes the map.
 *
 * One public model call is one step. A batch fold (`expandAll`,
 * `collapseAll`, `expandToDepth`, `expandToNode`) is one step across every
 * node it changed, and a call that changes nothing creates no step. Other
 * events from one call are grouped into one step as well. An undo or redo call
 * made right after a model call returns applies that change immediately,
 * without waiting for the asynchronous observer notifications.
 *
 * Opening another map, reopening the same map or closing the current map
 * clears the history and keeps the recording toggle. Restored nodes are not
 * selected; selection, panning, zooming and export are not part of history.
 * Keyboard shortcuts and toolbar buttons belong to the host: they call
 * {@link JmHistoryManager.undo} and {@link JmHistoryManager.redo}.
 *
 * Recorded document changes are adding and removing nodes (including a removed
 * subtree and the edges removed with it), moving nodes, changing a node's
 * content, `folded`, `side` or style, adding or removing edges, and changing
 * the map's own style declaration.
 *
 * @public
 */
export class JmHistoryManager implements JmObserver<JmMind> {
    /** Whether new document changes are being recorded. */
    private enabled = false;

    /** The map whose events are currently observed. */
    private mind: JmMind | null = null;

    /** Steps that can still be undone. */
    private undoStack: HistoryStep[] = [];

    /** Steps that can still be redone. */
    private redoStack: HistoryStep[] = [];

    /** The step currently receiving events from one public call. */
    private currentStep: HistoryStep | null = null;

    /** The token of the batch that opened `currentStep`, or null. */
    private currentToken: object | null = null;

    /** True while undo or redo is writing to the model. */
    private applying = false;

    /** Parent id and sibling index of every node in the open map. */
    private readonly positions = new Map<string, NodePosition>();

    /** Snapshot of every edge in the open map, by id. */
    private readonly edges = new Map<string, EdgeSnapshot>();

    /**
     * Creates a history manager with no map attached and recording off.
     *
     * @internal Callers receive `jm.historyManager` from the facade; they do not construct one.
     */
    constructor() {
        // Nothing to set up: the map is attached by `JsMind.open`.
    }

    /**
     * Starts recording document changes.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Calling it while already recording does nothing and keeps the history
     * that is already there. Recording starts off, so a host that wants undo
     * calls this once; opening or closing a map keeps the toggle as it is.
     */
    enable(): void {
        if (this.enabled) {
            return;
        }
        this.enabled = true;
        if (this.mind) {
            this._initMirrors(this.mind);
        }
    }

    /**
     * Stops recording and clears the history.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Calling `enable()` afterwards starts again from an empty history.
     */
    disable(): void {
        this.enabled = false;
        this.positions.clear();
        this.edges.clear();
        this.clear();
    }

    /**
     * Whether recording is currently on.
     *
     * `Since: 2.5.0`
     *
     * @returns `false` until `enable()` is called.
     */
    isEnabled(): boolean {
        return this.enabled;
    }

    /**
     * Undoes the most recent step.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * It can be called right after a model call returns, without waiting for
     * the asynchronous events. Undo and redo changes are not recorded as new
     * steps. Undoing does not change the selected set, viewport or zoom, and a
     * restored node is not selected automatically.
     *
     * @returns `true` if a step was undone; `false` when no map is open or
     * there is nothing to undo, leaving the map unchanged.
     */
    undo(): boolean {
        if (!this.mind) {
            return false;
        }
        const step = this.undoStack.pop();
        if (!step) {
            return false;
        }
        this.applying = true;
        try {
            for (let index = step.operations.length - 1; index >= 0; index--) {
                undoOperation(this.mind, step.operations[index]);
            }
        } finally {
            this.applying = false;
        }
        this.redoStack.push(step);
        this.currentStep = null;
        this.currentToken = null;
        return true;
    }

    /**
     * Redoes the most recently undone step.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * It can be called right after `undo()`. Redo changes are not recorded as
     * new steps. Redoing does not change the selected set, viewport or zoom.
     *
     * @returns `true` if a step was redone; `false` when no map is open or
     * there is nothing to redo, leaving the map unchanged.
     */
    redo(): boolean {
        if (!this.mind) {
            return false;
        }
        const step = this.redoStack.pop();
        if (!step) {
            return false;
        }
        this.applying = true;
        try {
            for (const operation of step.operations) {
                redoOperation(this.mind, operation);
            }
        } finally {
            this.applying = false;
        }
        this.undoStack.push(step);
        this.currentStep = null;
        this.currentToken = null;
        return true;
    }

    /**
     * Whether there is a step that can be undone.
     *
     * `Since: 2.5.0`
     *
     * @returns `false` after `open`, `close`, `disable()` or `clear()`.
     */
    canUndo(): boolean {
        return this.undoStack.length > 0;
    }

    /**
     * Whether there is a step that can be redone.
     *
     * `Since: 2.5.0`
     *
     * @returns `false` after a new document change, `open`, `close`, `disable()` or `clear()`.
     */
    canRedo(): boolean {
        return this.redoStack.length > 0;
    }

    /**
     * Clears the undo and redo history without changing the toggle or the map.
     *
     * `Since: 2.5.0`
     */
    clear(): void {
        this.undoStack = [];
        this.redoStack = [];
        this.currentStep = null;
        this.currentToken = null;
    }

    /**
     * Starts observing a map and clears any history from the previous one.
     *
     * @internal
     * @param mind - The map being opened.
     */
    onMindMapOpened(mind: JmMind): void {
        if (this.mind) {
            this.onMindMapClosed(this.mind);
        }
        this.clear();
        this.mind = mind;
        if (this.enabled) {
            this._initMirrors(mind);
        }
        mind.observerManager._addSynchronousObserver(this);
    }

    /**
     * Stops observing a map and clears the history, keeping the toggle.
     *
     * @internal
     * @param mind - The map being closed.
     */
    onMindMapClosed(mind: JmMind | null = this.mind): void {
        if (mind) {
            mind.observerManager._removeSynchronousObserver(this);
        }
        if (this.mind === mind) {
            this.mind = null;
        }
        this.positions.clear();
        this.edges.clear();
        this.clear();
    }

    /**
     * Handles one model event synchronously.
     *
     * @internal
     * @param observedObject - The map that changed.
     * @param event - The event, as the model sent it.
     */
    update(observedObject: JmMind, event: unknown): void {
        if (observedObject !== this.mind || !this.enabled) {
            return;
        }
        const mindEvent = event as JmMindEvent;
        const record = !this.applying;
        const token = observedObject._getChangeBatchToken();
        switch (mindEvent.type) {
            case JmMindEventType.NodeAdded:
                this._onNodeAdded(observedObject, mindEvent.data as JmMindEventDataOnNodeAdded, record, token);
                break;
            case JmMindEventType.NodeRemoved:
                this._onNodeRemoved(observedObject, mindEvent.data as JmMindEventDataOnNodeRemoved, record, token);
                break;
            case JmMindEventType.NodeUpdated:
                this._onNodeUpdated(mindEvent.data as JmMindEventDataOnNodeUpdated, record, token);
                break;
            case JmMindEventType.NodeMoved:
                this._onNodeMoved(observedObject, mindEvent.data as JmMindEventDataOnNodeMoved, record, token);
                break;
            case JmMindEventType.EdgeAdded:
                this._onEdgeAdded(mindEvent.data as JmMindEventDataOnEdgeAdded, record, token);
                break;
            case JmMindEventType.EdgeRemoved:
                this._onEdgeRemoved(mindEvent.data as JmMindEventDataOnEdgeRemoved, record, token);
                break;
            case JmMindEventType.StyleUpdated:
                this._onStyleUpdated(observedObject, mindEvent.data as JmMindEventDataOnStyleUpdated, record, token);
                break;
        }
    }

    /**
     * Records a node addition and keeps sibling positions current.
     *
     * @private
     */
    private _onNodeAdded(mind: JmMind, data: JmMindEventDataOnNodeAdded, record: boolean, token: object | null): void {
        const node = data.node;
        const parentId = node.parent?.id ?? null;
        const position = node.parent ? node.parent.children.indexOf(node) : 0;
        if (record && parentId !== null) {
            this._record({
                kind: 'node-added',
                snapshot: snapshotNode(node),
                parentId,
                position,
            }, token);
        }
        this._syncParentPositions(mind, parentId);
    }

    /**
     * Records a node removal with its subtree and removed edges.
     *
     * @private
     */
    private _onNodeRemoved(mind: JmMind, data: JmMindEventDataOnNodeRemoved, record: boolean, token: object | null): void {
        const root = data.node;
        const known = this.positions.get(root.id);
        const parentId = known?.parentId ?? root.parent?.id ?? null;
        const position = known?.position ?? 0;
        if (record && parentId !== null) {
            const edges: EdgeSnapshot[] = [];
            for (const edgeId of data.removedEdgeIds) {
                const edge = this.edges.get(edgeId);
                if (edge) {
                    edges.push(cloneEdgeSnapshot(edge));
                }
            }
            this._record({
                kind: 'node-removed',
                snapshot: snapshotNode(root),
                parentId,
                position,
                edges,
            }, token);
        }
        for (const nodeId of data.removedNodeIds) {
            this.positions.delete(nodeId);
        }
        for (const edgeId of data.removedEdgeIds) {
            this.edges.delete(edgeId);
        }
        this._syncParentPositions(mind, parentId);
    }

    /**
     * Records a node field change.
     *
     * @private
     */
    private _onNodeUpdated(data: JmMindEventDataOnNodeUpdated, record: boolean, token: object | null): void {
        if (!record) {
            return;
        }
        const operation = createNodePropertyOperation(data);
        if (operation) {
            this._record(operation, token);
        }
    }

    /**
     * Records a node move and updates the position mirror.
     *
     * @private
     */
    private _onNodeMoved(mind: JmMind, data: JmMindEventDataOnNodeMoved, record: boolean, token: object | null): void {
        const node = data.node;
        const newParentId = node.parent?.id ?? null;
        const newPosition = node.parent ? node.parent.children.indexOf(node) : 0;
        const newSide = node.side;
        const oldParentId = data.oldParentId ?? newParentId;
        const oldPosition = data.oldPosition ?? newPosition;
        const oldSide = data.oldSide ?? newSide;
        if (record && oldParentId !== null && newParentId !== null) {
            this._record({
                kind: 'node-moved',
                nodeId: node.id,
                oldParentId,
                oldPosition,
                oldSide,
                newParentId,
                newPosition,
                newSide,
            }, token);
        }
        this._syncParentPositions(mind, newParentId);
        if (oldParentId !== newParentId) {
            this._syncParentPositions(mind, oldParentId);
        }
    }

    /**
     * Records an edge addition and updates the edge mirror.
     *
     * @private
     */
    private _onEdgeAdded(data: JmMindEventDataOnEdgeAdded, record: boolean, token: object | null): void {
        const snapshot = snapshotEdge(data.edge);
        this.edges.set(snapshot.id, snapshot);
        if (record) {
            this._record({ kind: 'edge-added', snapshot: cloneEdgeSnapshot(snapshot) }, token);
        }
    }

    /**
     * Records an edge removal and updates the edge mirror.
     *
     * @private
     */
    private _onEdgeRemoved(data: JmMindEventDataOnEdgeRemoved, record: boolean, token: object | null): void {
        const snapshot = snapshotEdge(data.edge);
        this.edges.delete(snapshot.id);
        if (record) {
            this._record({ kind: 'edge-removed', snapshot: cloneEdgeSnapshot(snapshot) }, token);
        }
    }

    /**
     * Records a change to the map's own style declaration.
     *
     * @private
     */
    private _onStyleUpdated(mind: JmMind, data: JmMindEventDataOnStyleUpdated, record: boolean, token: object | null): void {
        if (!record) {
            return;
        }
        let before: JmStyle;
        let after: JmStyle;
        if (data.property === 'style') {
            before = copyPlain(data.originValue as JmStyle);
            after = copyPlain(data.newValue as JmStyle);
        } else {
            after = copyPlain(mind.style);
            before = copyPlain(mind.style);
            const fields = before as unknown as Record<string, unknown>;
            if (data.originValue === undefined) {
                delete fields[data.property];
            } else {
                fields[data.property] = copyPlain(data.originValue);
            }
        }
        this._record({ kind: 'mind-style', before, after }, token);
    }

    /**
     * Adds an operation to the current step, or starts a new step.
     *
     * @private
     */
    private _record(operation: HistoryOperation, token: object | null): void {
        if (token !== null && this.currentStep !== null && this.currentToken === token) {
            this.currentStep.operations.push(operation);
            return;
        }
        const step: HistoryStep = { operations: [operation] };
        this.undoStack.push(step);
        this.redoStack = [];
        this.currentStep = step;
        this.currentToken = token;
    }

    /**
     * Refreshes the recorded sibling index of a parent's children.
     *
     * @private
     */
    private _syncParentPositions(mind: JmMind, parentId: string | null): void {
        if (!parentId) {
            return;
        }
        const parent = mind._nodes[parentId];
        if (!parent) {
            return;
        }
        parent.children.forEach((child, position) => {
            this.positions.set(child.id, { parentId, position });
        });
    }

    /**
     * Takes the initial node positions and edge snapshots of a map.
     *
     * @private
     */
    private _initMirrors(mind: JmMind): void {
        this.positions.clear();
        this.edges.clear();
        const visit = (node: JmNode, parentId: string | null, position: number): void => {
            this.positions.set(node.id, { parentId, position });
            node.children.forEach((child, index) => visit(child, node.id, index));
        };
        visit(mind._root, null, -1);
        Object.values(mind._edges).forEach((edge) => {
            this.edges.set(edge.id, snapshotEdge(edge));
        });
    }
}
