import type { JmElement } from '../../common/dom.ts';
import { JsMindError } from '../../common/error.ts';
import { JmPoint } from '../../common/index.ts';
import { JmSize } from '../../common/index.ts';
import type { JmNodeContent } from './node-content.ts';
import { createEmptyNodeStyle } from './style.ts';
import type { JmNodeStyle } from './style.ts';

/**
 * Options for creating a new node.
 *
 * @public
 */
export interface NodeCreationOptions {
    /** Optional custom node ID. */
    nodeId?: string;
    /** Whether the node is folded (default: false). */
    folded?: boolean;
    /** Direction of the node (default: null). */
    side?: JmNodeSide;
    /** Additional data for the node (default: {}). */
    data?: Record<string, unknown>;
    /** Visual overrides for the node (default: none). */
    style?: JmNodeStyle;
}

/**
 * Options for specifying node destination.
 *
 * @public
 */
export interface NodeDestinationOptions {
    /** The ID of the target parent node (required). */
    parentId: string;
    /** The position index among siblings (if not provided, adds to end). */
    position?: number
    /** The direction of the node (if not provided, keeps current direction). */
    side?: JmNodeSide;
}


export class JmNodeViewData {
    element: JmElement | null = null;

    expander: JmElement | null = null;

    leadingLine: SVGPathElement | null = null;
}

export class JmNodeLayoutData {
    side: JmNodeSide = JmNodeSide.Center;

    visible: boolean = true;

    size: JmSize = new JmSize(0, 0);

    withDescendantsSize: JmSize = new JmSize(0, 0);

    offsetToParent: JmPoint = new JmPoint(0, 0);
}

class NodeInternalData {
    view: JmNodeViewData = new JmNodeViewData();

    layout: JmNodeLayoutData = new JmNodeLayoutData();
}
/**
 * Node of mind map.
 *
 * @public
 */
export class JmNode {
    /** The unique identifier of the node. */
    id: string;

    /** The content of the node. */
    content: JmNodeContent;

    /** The parent node, or null if this is the root node. */
    parent: JmNode | null;

    /** Array of child nodes. */
    children: JmNode[];

    /** Whether the node is folded (collapsed). */
    folded: boolean;

    /** Backing field for {@link JmNode.side}. */
    private _side!: JmNodeSide;

    /**
     * The direction of the node.
     *
     * @throws {@link JsMindError} If the value is not `-1`, `0`, or `1`.
     */
    get side(): JmNodeSide {
        return this._side;
    }

    set side(value: JmNodeSide) {
        if (value !== -1 && value !== 0 && value !== 1) {
            throw new JsMindError(
                `side must be -1, 0 or 1 (jsMind.NodeSide.Left, Center, or Right), got ${JSON.stringify(value)}`
            );
        }
        this._side = value;
    }

    /** Additional data associated with the node. */
    data: Record<string, unknown>;

    /**
     * Visual overrides for this node.
     *
     * @remarks
     * Unset fields fall back to the theme. Storing only the difference keeps
     * theme changes propagating to every node that did not override anything.
     *
     * Always present, and always the node's own object: it starts as an empty
     * style, so `node.style.tone = ...` and `node.style.incoming.color = ...`
     * are writes that need no existence check. An empty style means "the theme
     * decides" - the same thing `undefined` used to mean.
     */
    style: JmNodeStyle;

    /** View data associated with the node. */
    _data: NodeInternalData;

    /**
     * Creates a new node.
     *
     * @param id - The unique identifier of the node.
     * @param content - The content of the node.
     * @throws {@link JsMindError} If the node ID or content is invalid.
     */
    constructor(id: string, content: JmNodeContent) {
        if (!id) {
            throw new JsMindError('Invalid node id');
        }
        if (!content) {
            throw new JsMindError('Content is required');
        }

        this.id = id;
        this.content = content;
        this.parent = null;
        this.children = [];
        this.folded = false;
        this.side = JmNodeSide.SideA;
        this.data = {};
        this.style = createEmptyNodeStyle();
        this._data = new NodeInternalData();
    }

    /**
     * Lists all subnode IDs recursively.
     *
     * @returns Array of all subnode IDs including this node's children and their descendants.
     */
    getAllSubnodeIds(): string[] {
        const nodeIds: string[] = [];
        if(this.children.length > 0) {
            this.children.forEach((node)=>{
                nodeIds.push(node.id);
                nodeIds.push(...node.getAllSubnodeIds());
            });
        }
        return nodeIds;
    }

    /**
     * Compares this node with another node.
     *
     * @param other - The other node to compare with.
     * @returns True if they are equal, false otherwise.
     */
    equals(other: JmNode): boolean {
        return this.id === other.id
        && this.content.type === other.content.type
        && this.content.value === other.content.value
        && this.folded === other.folded
        && this.side === other.side
        && ((this.parent === null && other.parent === null) || (this.parent!.id === other.parent!.id))
        && this.children.length === other.children.length
        && this.children.every((child, idx, _)=>{ return child.id === other.children[idx].id; });
    }

    /**
     * Checks if this node is a descendant of another node.
     *
     * @param potentialAncestor - The potential ancestor node.
     * @returns True if this node is a descendant of potentialAncestor.
     */
    isDescendant(potentialAncestor: JmNode): boolean {
        if (!potentialAncestor || !potentialAncestor.children) {
            return false;
        }

        for (const child of potentialAncestor.children) {
            if (child.id === this.id) {
                return true;
            }
            if (this.isDescendant(child)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Checks whether this node is the root (it has no parent).
     *
     * @returns True if this node has no parent.
     */
    isRoot(): boolean {
        return this.parent === null;
    }
}

/**
 * Enumeration for directions of a node.
 *
 * `SideA`, `SideB`, and `Center` are the canonical, business-agnostic,
 * orientation-independent model values (`SideB = -1`, `Center = 0`,
 * `SideA = 1`). Runtime access is `jsMind.NodeSide`; `JmNodeSide` is the
 * typings name for the same object.
 *
 * `Left` and `Right` are aliases of those values for the current horizontal
 * mind map: `Left = SideB = -1`, `Right = SideA = 1`. Docs and the playground
 * may use `jsMind.NodeSide.Left` / `Right` as the preferred spelling for that
 * layout. If `Up` / `Down` are added later for a vertical layout, they are
 * also aliases of the same canonical values, not new model values.
 *
 * @public
 */
export const JmNodeSide = {
    /** Canonical, orientation-independent model value (`-1`). Horizontal alias: `Left`. */
    SideB: -1,
    /** Horizontal-layout alias of `SideB` (`-1`). Preferred spelling in docs and the playground for the current mind map. */
    Left: -1,
    /** Canonical, orientation-independent model value (`0`). Root only. */
    Center: 0,
    /** Canonical, orientation-independent model value (`1`). Horizontal alias: `Right`. */
    SideA: 1,
    /** Horizontal-layout alias of `SideA` (`1`). Preferred spelling in docs and the playground for the current mind map. */
    Right: 1,
} as const;

export type JmNodeSide = typeof JmNodeSide[keyof typeof JmNodeSide];
