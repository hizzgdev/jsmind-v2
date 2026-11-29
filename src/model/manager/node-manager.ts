import { JsMindError } from '../../common/error.ts';
import type { JmNode } from '../data/node.ts';
import type { JmNodeStyle } from '../data/style.ts';
import { JmNodeStyleManager, snapshotStyle } from './style-manager.ts';
import type { NodeChangeHandler } from './types.ts';

/**
 * Manager for node operations with proxy-based access control.
 *
 * @remarks
 * `manage()` wraps a node in a Proxy, so a write to one of its fields becomes
 * observable: the setter reports the old and the new value through the callback
 * this manager was built with. `style` is handled one level deeper - the getter
 * hands out a wrapper from {@link JmNodeStyleManager}, so a write to a style
 * field is reported as a change of the `style` property itself.
 *
 * The manager holds no reference to {@link JmMind}: the callback is supplied by
 * whoever owns the event stream, which keeps this module free of
 * `model/mind.ts` (that file imports it, so importing back would be a cycle).
 *
 * @internal
 */
export class JmNodeManager {
    /** Callback invoked for every observed field change. */
    private readonly _onNodeChange: NodeChangeHandler;

    /** Set of readonly field names. */
    readonlyFields: Set<string>;

    /** Set of unsafe array method names. */
    unsafeArrayMethods: Set<string>;

    /** Per-node managers that wrap the node's style object. */
    private _styleManagers = new WeakMap<JmNode, JmNodeStyleManager>();

    /**
     * Creates a new JmNodeManager instance.
     *
     * @param onNodeChange - Callback invoked for every observed field change.
     */
    constructor(onNodeChange: NodeChangeHandler) {
        this._onNodeChange = onNodeChange;
        this.readonlyFields = new Set(['id', 'parent', 'children', 'data']);
        this.unsafeArrayMethods = new Set(['fill', 'pop', 'push', 'shift', 'unshift', 'reverse', 'sort', 'splice']);
    }

    /**
     * Manages a node with proxy-based access control.
     *
     * @param node - The node to manage.
     * @returns The managed node with proxy.
     */
    manage(node: JmNode): JmNode {
        return new Proxy(node, {
            get: this.getterTrap.bind(this),
            set: this.setterTrap.bind(this)
        }) as JmNode;
    }

    /**
     * Getter trap for the proxy.
     *
     * @param node - The node.
     * @param prop - The property name.
     * @returns The property value.
     */
    getterTrap(node: JmNode, prop: string | symbol): unknown {
        const ori = (node as unknown as Record<string | symbol, unknown>)[prop];
        if(prop === 'style') {
            // A whole-object assignment already reaches the setter trap; the
            // wrapper is what makes `node.style.background = x` observable too.
            // Normalising null to undefined happens in the manager, so the
            // setter stays the single place that decides "this changed".
            return this._styleManagerFor(node).manage(ori as JmNodeStyle | undefined);
        }
        if(prop === 'children') {
            const itemManagedArray = (ori as JmNode[]).map((n: JmNode)=>this.manage(n));
            return new Proxy(itemManagedArray, {
                get: (arr: JmNode[], prop: string | symbol) =>{
                    if(this.unsafeArrayMethods.has(prop as string)) {
                        return function() {
                            throw new JsMindError(`unsupported method ${String(prop)} on node.children, please follow the document to operate the mindmap.`);
                        };
                    }
                    return arr[prop as keyof typeof arr];
                }
            });
        }
        if(prop === 'parent') {
            return !!ori ? this.manage(ori as JmNode) : null;
        }
        return ori;
    }

    /**
     * Returns the style manager for a node, creating it on first use.
     *
     * @remarks
     * One manager per node, because the wrapper reports the owning node in its
     * callback and because caching the created proxies only makes sense within
     * one node's style history.
     *
     * @param node - The node whose style is being read.
     * @returns The node's style manager.
     *
     * @private
     */
    private _styleManagerFor(node: JmNode): JmNodeStyleManager {
        let manager = this._styleManagers.get(node);
        if (!manager) {
            manager = new JmNodeStyleManager(this._onNodeChange, node);
            this._styleManagers.set(node, manager);
        }
        return manager;
    }

    /**
     * Setter trap for the proxy.
     *
     * @remarks
     * A `style` assignment reports the same payload as a style field write: the
     * whole style, before and after, as detached copies. See
     * {@link snapshotStyle}.
     *
     * @param node - The node.
     * @param prop - The property name.
     * @param value - The new value.
     * @returns True if the operation succeeded.
     * @throws {@link JsMindError} If trying to set a readonly property.
     */
    setterTrap(node: JmNode, prop: string | symbol, value: unknown): boolean {
        if(this.readonlyFields.has(prop as string)) {
            throw new JsMindError(`the property[${String(prop)}] is readonly`);
        }
        const ori = (node as unknown as Record<string | symbol, unknown>)[prop];
        if(ori !== value) {
            (node as unknown as Record<string | symbol, unknown>)[prop] = value;
            if(prop === 'style') {
                this._onNodeChange(
                    node,
                    prop,
                    snapshotStyle(ori as JmNodeStyle | undefined),
                    snapshotStyle(value as JmNodeStyle | null | undefined)
                );
            } else {
                this._onNodeChange(node, prop as string, ori, value);
            }
        }
        return true;
    }

}
