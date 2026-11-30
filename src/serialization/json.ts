/**
 * JSON serializer for JsMind mind maps.
 *
 * @packageDocumentation
 */
import type { JmMindSerializer } from './serializer.ts';
import { JmMind } from '../model/mind.ts';
import { JmNode } from '../model/data/node.ts';
import { JmNodeContent } from '../model/data/node-content.ts';
import { JmEdge, type JmEdgeType } from '../model/data/edge.ts';
import { JsMindError } from '../common/error.ts';
import type { MindMetadata } from '../common/option.ts';
import type { JmNodeSide } from '../model/data/node.ts';
import type { JmNodeContentType } from '../model/data/node-content.ts';
import type { JmNodeStyle, JmNodeStyleOutput, JmLineStyle, JmStyle } from '../model/data/style.ts';
import { compactNodeStyle, isMindStyleDefault, isNodeStyleEmpty } from '../model/data/style.ts';
import { copyPlain } from '../common/object.ts';
import { validateMindData, type JmValidationIssue, type JmValidationResult } from './validation.ts';

/**
 * Format identifier written to every v2 data file.
 *
 * @public
 */
export const JSMIND_FORMAT_V2 = 'jsmind_v2';

/**
 * Serialized node data structure.
 *
 * @public
 */
export interface SerializedNode {
    id: string;
    content: {
        type: JmNodeContentType;
        value: unknown;
    };
    parent: string | null;
    children: string[];
    folded: boolean;
    side: JmNodeSide;
    data: Record<string, unknown>;
    /**
     * Visual overrides for the node. Absent when the node uses the theme as-is.
     *
     * @remarks
     * `incoming` may be absent here even though the model always carries it:
     * an empty line block says nothing, so the file leaves it out rather than
     * growing `"incoming": {}` on every style.
     */
    style?: JmNodeStyleOutput;
}

/**
 * Serialized edge data structure.
 *
 * @public
 */
export interface SerializedEdge {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    type: JmEdgeType;
    label: string | null;
    /** Visual style of the edge line. */
    style?: JmLineStyle;
}

/**
 * Serialized mind map data structure.
 *
 * @public
 */
export interface SerializedMindMap {
    /** Format identifier. Always `jsmind_v2` for data written by this version. */
    format?: string;
    /** Style declaration: which theme to inherit from, plus overrides. */
    style?: JmStyle;
    meta: MindMetadata;
    root: string;
    nodes: Record<string, SerializedNode>;
    edges: Record<string, SerializedEdge>;
}

/**
 * JSON serializer for mind maps.
 *
 * @public
 */
export class JmMindJsonSerializer implements JmMindSerializer {
    /**
     * Gets the format name this serializer supports.
     *
     * @returns The format name.
     */
    getFormatName(): string {
        return 'json';
    }

    /**
     * Serializes a mind map to JSON format.
     *
     * @param mind - The mind map to serialize.
     * @returns The serialized JSON data.
     * @throws {@link JsMindError} If the mind map is not provided.
     */
    serialize(mind: JmMind): SerializedMindMap {
        if (!mind) {
            throw new JsMindError('Mind map is required for serialization');
        }

        const serializedData: SerializedMindMap = {
            format: JSMIND_FORMAT_V2,
            meta: mind.meta,
            root: mind._root.id,
            nodes: {},
            edges: {}
        };

        if (!isMindStyleDefault(mind.style)) {
            // A detached copy, for the same reason a node's style is copied:
            // the model hands the declaration out wrapped, and a serialized
            // document must not keep writing through to the live model (nor
            // carry a wrapper a caller cannot clone).
            serializedData.style = copyPlain(mind.style);
        }

        // Serialize all nodes
        Object.values(mind._nodes).forEach(node => {
            serializedData.nodes[node.id] = this._serializeNode(node);
        });

        // Serialize all additional edges
        Object.values(mind._edges).forEach(edge => {
            serializedData.edges[edge.id] = this._serializeEdge(edge);
        });

        return serializedData;
    }

    /**
     * Deserializes JSON data to a mind map.
     *
     * @param data - The JSON data to deserialize.
     * @returns The deserialized mind map.
     * @throws {@link JsMindError} If the JSON data format is invalid.
     */
    deserialize(data: SerializedMindMap): JmMind {
        const result = this.check(data);
        if (!result.valid) {
            throw new JsMindError(
                `Invalid JSON data format: ${summarise(result.errors)}`,
                { errors: result.errors },
                result.errors[0].code
            );
        }

        // Create mind map with metadata and options
        const mind = new JmMind(data.meta, { rootNodeId: data.root });
        if (data.style !== undefined) {
            mind.style = data.style;
        }

        // Restore nodes
        Object.values(data.nodes).forEach((nodeData: SerializedNode) => {
            const node = this._deserializeNode(nodeData);
            mind._nodes[node.id] = node;
        });

        // Restore additional edges
        if (data.edges) {
            Object.values(data.edges).forEach((edgeData: SerializedEdge) => {
                const edge = this._deserializeEdge(edgeData);
                mind._edges[edge.id] = edge;
            });
        }

        // Restore root
        mind._root = mind._nodes[data.root];

        // Restore parent-child relationships
        this._restoreNodeRelationships(mind, data);

        return mind;
    }

    /**
     * Validates if the data can be deserialized by this serializer.
     *
     * @param data - The data to validate.
     * @returns True if the data is valid for this format.
     */
    validate(data: unknown): data is SerializedMindMap {
        return this.check(data).valid;
    }

    /**
     * Validates data and returns every problem found.
     *
     * @remarks
     * Use this instead of `validate` when the caller needs to know *why* data
     * was rejected. Each issue carries a stable `code`, a `path` into the
     * document, and a message written for humans.
     *
     * @param data - The data to validate.
     * @returns Every issue found; `valid` is true only when there are none.
     */
    check(data: unknown): JmValidationResult {
        return validateMindData(data);
    }

    /**
     * Serializes a single node.
     *
     * @private
     * @param node - The node to serialize.
     * @returns The serialized node data.
     */
    _serializeNode(node: JmNode): SerializedNode {
        return {
            id: node.id,
            content: {
                type: node.content.type,
                value: node.content.value
            },
            parent: node.parent ? node.parent.id : null,
            children: node.children.map(child => child.id),
            folded: node.folded,
            side: node.side,
            data: { ...node.data },
            ...(!isNodeStyleEmpty(node.style) ? { style: compactNodeStyle(node.style) } : {})
        };
    }

    /**
     * Deserializes a single node.
     *
     * @private
     * @param nodeData - The node data to deserialize.
     * @returns The deserialized node.
     */
    _deserializeNode(nodeData: SerializedNode): JmNode {
        const content = new JmNodeContent(nodeData.content.type, nodeData.content.value);
        const node = new JmNode(nodeData.id, content);

        node.folded = nodeData.folded;
        node.side = nodeData.side;
        node.data = { ...nodeData.data };
        if (nodeData.style) {
            node.style = deserializeNodeStyle(nodeData.style);
        }

        return node;
    }

    /**
     * Serializes a single edge.
     *
     * @private
     * @param edge - The edge to serialize.
     * @returns The serialized edge data.
     */
    _serializeEdge(edge: JmEdge): SerializedEdge {
        return {
            id: edge.id,
            sourceNodeId: edge.sourceNodeId,
            targetNodeId: edge.targetNodeId,
            type: edge.type,
            label: edge.label,
            ...(edge.style ? { style: copyLineStyle(edge.style) } : {})
        };
    }

    /**
     * Deserializes a single edge.
     *
     * @private
     * @param edgeData - The edge data to deserialize.
     * @returns The deserialized edge.
     */
    _deserializeEdge(edgeData: SerializedEdge): JmEdge {
        const edge = new JmEdge(
            edgeData.id,
            edgeData.sourceNodeId,
            edgeData.targetNodeId,
            edgeData.type,
            edgeData.label
        );
        if (edgeData.style) {
            edge.style = copyLineStyle(edgeData.style);
        }
        return edge;
    }

    /**
     * Restores parent-child relationships between nodes.
     *
     * @private
     * @param mind - The mind map to restore relationships for.
     * @param data - The serialized data containing parent and children information.
     */
    _restoreNodeRelationships(mind: JmMind, data: SerializedMindMap): void {
        // Restore parent relationships
        Object.values(data.nodes).forEach((nodeData: SerializedNode) => {
            const node = mind._nodes[nodeData.id];
            if (nodeData.parent !== null) {
                const parentNode = mind._nodes[nodeData.parent];
                if (parentNode) {
                    node.parent = parentNode;
                }
            } else {
                node.parent = null;
            }
        });

        // Restore children relationships
        Object.values(data.nodes).forEach((nodeData: SerializedNode) => {
            const node = mind._nodes[nodeData.id];
            node.children = nodeData.children
                .map((childId: string) => mind._nodes[childId])
                .filter((child: JmNode | undefined) => child !== undefined) as JmNode[];
        });
    }
}

/**
 * Summarises validation issues into one readable sentence.
 *
 * @remarks
 * The first issue carries the most useful detail; the remaining count tells
 * the reader whether to expect more. Full detail is in `error.data.errors`.
 *
 * @param errors - Issues to summarise.
 * @returns A single human-readable line.
 */
function summarise(errors: JmValidationIssue[]): string {
    const first = errors[0];
    const rest = errors.length - 1;
    const suffix = rest > 0 ? ` (and ${rest} more)` : '';
    return `${first.code} at ${first.path || '<root>'}: ${first.message}${suffix}`;
}

/**
 * Builds the model's style from the one stored in a data file.
 *
 * @remarks
 * The file may leave `incoming` out - an empty line block says nothing - while
 * the model always carries it, so the default fills the gap. The result is a
 * copy: the serialized object belongs to the caller, and the node writes its
 * own `incoming` from now on.
 *
 * @param style - The style as read from the file.
 * @returns A style the node can own.
 */
function deserializeNodeStyle(style: JmNodeStyleOutput): JmNodeStyle {
    const { incoming, ...rest } = style;
    return { ...rest, incoming: incoming === undefined ? {} : copyLineStyle(incoming) };
}

/**
 * Copies a line style.
 *
 * @remarks
 * `JmLineStyle` holds scalars only, so a spread is a full copy. Kept as a
 * named function so node styles and edge styles go through one path — if the
 * shape ever grows a nested field, only this function needs to change.
 *
 * @param style - The line style to copy.
 * @returns A detached copy.
 */
function copyLineStyle(style: JmLineStyle): JmLineStyle {
    return { ...style };
}
