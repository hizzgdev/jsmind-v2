import type { JmNode } from './node.ts';
import type { JmLineStyle, JmNodeStyle } from './style.ts';

/**
 * Callback invoked when a style field changes through a managed proxy.
 *
 * @remarks
 * The manager reports every sub-field write as a change of the `style`
 * property itself. Callers that only care whether a node needs repainting do
 * not have to know which field moved, and the event shape stays the one the
 * node setter already produces for a whole-object assignment.
 *
 * A callback rather than a reference to {@link JmMind} keeps this module free
 * of `model/mind.ts` - `mind.ts` imports it, so importing back would be a
 * cycle.
 *
 * @internal
 */
export type StyleChangeHandler = (
    node: JmNode,
    property: string,
    oldValue: unknown,
    newValue: unknown
) => void;

/**
 * Wraps a node's style so that writes to its fields are observable.
 *
 * @remarks
 * `JmNodeManager` proxies the node itself, which catches `node.style = {...}`
 * but not `node.style.background = '...'`: the second statement reads the raw
 * style object and mutates it directly. Wrapping the style object (and, one
 * level deeper, `style.incoming`) turns both into the same `style` update.
 *
 * The raw objects stay the store of record - the proxies only relay reads and
 * writes - so `JSON.stringify`, spreading and deep merges keep seeing the
 * values the model actually holds.
 *
 * Proxies are cached per raw object, so reading `node.style` twice hands back
 * the same reference and `node.style === node.style` holds. A proxy handed back
 * in - `node.style = Object.assign({}, node.style, {...})` copies
 * `style.incoming` into the new object - resolves to its raw object first, so
 * the wrapper never stacks: one field write stays one event.
 *
 * @internal
 */
export class NodeStyleManager {
    /** Callback invoked for every observed field change. */
    private readonly _onStyleChange: StyleChangeHandler;

    /** The node whose style this manager wraps. */
    private readonly _node: JmNode;

    /** Proxies created for raw style objects. */
    private readonly _styleProxies = new WeakMap<object, JmNodeStyle>();

    /** Proxies created for raw `incoming` line style objects. */
    private readonly _incomingProxies = new WeakMap<object, JmLineStyle>();

    /** Raw style objects behind the style proxies this manager handed out. */
    private readonly _rawStyles = new WeakMap<object, JmNodeStyle>();

    /** Raw `incoming` objects behind the line style proxies this manager handed out. */
    private readonly _rawIncoming = new WeakMap<object, JmLineStyle>();

    /**
     * Creates a manager for one node.
     *
     * @param onStyleChange - Callback invoked when a field changes.
     * @param node - The node the style belongs to.
     */
    constructor(onStyleChange: StyleChangeHandler, node: JmNode) {
        this._onStyleChange = onStyleChange;
        this._node = node;
    }

    /**
     * Returns an observing wrapper for a style object.
     *
     * @remarks
     * `null` and `undefined` both mean "this node overrides nothing", so both
     * normalise to `undefined` here rather than in the node setter: a node is
     * allowed to clear its style by assigning either.
     *
     * @param style - The raw style object, if the node carries one.
     * @returns The managed style, or `undefined` when there is none.
     */
    manage(style: JmNodeStyle | undefined): JmNodeStyle | undefined {
        if (style === undefined || style === null) {
            return undefined;
        }
        // A caller can hand back a proxy this manager produced: the usual
        // `node.style = Object.assign({}, node.style, {...})` pattern copies
        // `style.incoming` - a proxy - into a new style and assigns it back.
        // Resolving it to the raw object first turns that into a cache hit, so
        // the wrapper is never stacked on top of itself. A stack would emit one
        // more event per layer for the same field write.
        const raw = (this._rawStyles.get(style as unknown as object) ?? style) as unknown as object;
        const cached = this._styleProxies.get(raw);
        if (cached) {
            return cached;
        }
        const target = raw as unknown as JmNodeStyle;
        const proxy = new Proxy(target, {
            get: (target: JmNodeStyle, prop: string | symbol): unknown => {
                const value = (target as unknown as Record<string | symbol, unknown>)[prop];
                if (prop === 'incoming' && value !== null && typeof value === 'object') {
                    return this._manageIncoming(value as JmLineStyle);
                }
                return value;
            },
            set: (target: JmNodeStyle, prop: string | symbol, value: unknown): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                const old = record[prop];
                if (old !== value) {
                    record[prop] = value;
                    this._onStyleChange(this._node, 'style', old, value);
                }
                return true;
            },
            deleteProperty: (target: JmNodeStyle, prop: string | symbol): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                if (!(prop in record)) {
                    return true;
                }
                const old = record[prop];
                delete record[prop];
                this._onStyleChange(this._node, 'style', old, undefined);
                return true;
            }
        });
        this._styleProxies.set(raw, proxy);
        this._rawStyles.set(proxy, target);
        return proxy;
    }

    /**
     * Returns an observing wrapper for a raw `incoming` line style.
     *
     * @param incoming - The raw line style object.
     * @returns The managed line style.
     *
     * @private
     */
    private _manageIncoming(incoming: JmLineStyle): JmLineStyle {
        // Same idempotency rule as `manage`: an `incoming` copied into a new
        // style object arrives here as one of our own proxies.
        const raw = (this._rawIncoming.get(incoming as unknown as object) ?? incoming) as unknown as object;
        const cached = this._incomingProxies.get(raw);
        if (cached) {
            return cached;
        }
        const target = raw as unknown as JmLineStyle;
        const proxy = new Proxy(target, {
            set: (target: JmLineStyle, prop: string | symbol, value: unknown): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                const old = record[prop];
                if (old !== value) {
                    record[prop] = value;
                    this._onStyleChange(this._node, 'style', old, value);
                }
                return true;
            },
            deleteProperty: (target: JmLineStyle, prop: string | symbol): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                if (!(prop in record)) {
                    return true;
                }
                const old = record[prop];
                delete record[prop];
                this._onStyleChange(this._node, 'style', old, undefined);
                return true;
            }
        });
        this._incomingProxies.set(raw, proxy);
        this._rawIncoming.set(proxy, target);
        return proxy;
    }
}
