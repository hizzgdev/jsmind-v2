import { JsMindError } from '../../common/error.ts';
import { copyPlain } from '../../common/object.ts';
import type { JmNode } from '../data/node.ts';
import type { JmLineStyle, JmNodeStyle } from '../data/style.ts';
import type { NodeChangeHandler } from './types.ts';

/**
 * Returns a detached copy of a style block, for reporting a change.
 *
 * @remarks
 * Both sides of a `style` update are the whole style, so a listener compares
 * "how it was" against "how it is" rather than the one field that moved. The
 * copy is what makes the two sides still readable after later writes: the raw
 * style object is the store of record and keeps changing, so handing it out
 * would leave both sides pointing at the same mutated object.
 *
 * @param style - The style block at one point in time.
 * @returns A detached copy.
 *
 * @internal
 */
export function snapshotStyle(style: JmNodeStyle): JmNodeStyle {
    return copyPlain(style);
}

/**
 * Wraps a node's style so that writes to its fields are observable.
 *
 * @remarks
 * `JmNodeManager` proxies the node itself, which catches `node.style = {...}`
 * but not `node.style.background = '...'`: the second statement reads the raw
 * style object and mutates it directly. Wrapping the style object (and, one
 * level deeper, `style.incoming`) turns both into the same `style` update - and
 * that update reports the whole style, before and after, so every path emits
 * one payload shape (see {@link snapshotStyle}).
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
export class JmNodeStyleManager {
    /** Callback invoked for every observed field change. */
    private readonly _onNodeChange: NodeChangeHandler;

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
     * @param onNodeChange - Callback invoked when a field changes.
     * @param node - The node the style belongs to.
     */
    constructor(onNodeChange: NodeChangeHandler, node: JmNode) {
        this._onNodeChange = onNodeChange;
        this._node = node;
    }

    /**
     * Returns an observing wrapper for a style object.
     *
     * @remarks
     * `incoming` is required, so the wrapper refuses to take it away: setting
     * it to `null` or `undefined`, or deleting it, throws. Clearing the line
     * overrides is `node.style.incoming = {}` - the block stays, it just stops
     * saying anything. A whole-object assignment that omits the block is a
     * different case and is filled in by `ownNodeStyle` instead.
     *
     * @param style - The node's style. Always present: a node without overrides
     * carries an empty style, never nothing.
     * @returns The managed style.
     * @throws {@link JsMindError} If `incoming` is set to `null`/`undefined`
     * or deleted.
     */
    manage(style: JmNodeStyle): JmNodeStyle {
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
                if (prop === 'incoming' && (value === null || value === undefined)) {
                    // Required on the model side: a node always has a line to
                    // its parent. Naming the empty block is the way to clear
                    // the overrides; this would remove the field itself.
                    throw new JsMindError('node.style.incoming cannot be null or undefined');
                }
                const record = target as unknown as Record<string | symbol, unknown>;
                const old = record[prop];
                if (old !== value) {
                    const before = snapshotStyle(target);
                    record[prop] = value;
                    this._onNodeChange(this._node, 'style', before, snapshotStyle(target));
                }
                return true;
            },
            deleteProperty: (target: JmNodeStyle, prop: string | symbol): boolean => {
                if (prop === 'incoming') {
                    // `node.style.incoming = {}` clears the overrides; deleting
                    // the block would leave `node.style.incoming.color` a
                    // TypeError again, which is what the field being required
                    // exists to prevent.
                    throw new JsMindError('node.style.incoming cannot be deleted');
                }
                const record = target as unknown as Record<string | symbol, unknown>;
                if (!(prop in record)) {
                    return true;
                }
                const before = snapshotStyle(target);
                delete record[prop];
                this._onNodeChange(this._node, 'style', before, snapshotStyle(target));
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
                    // The event is about the node, so both sides are the node's
                    // whole style - not this line object and not the one field
                    // that moved.
                    const before = snapshotStyle(this._node.style);
                    record[prop] = value;
                    this._onNodeChange(this._node, 'style', before, snapshotStyle(this._node.style));
                }
                return true;
            },
            deleteProperty: (target: JmLineStyle, prop: string | symbol): boolean => {
                const record = target as unknown as Record<string | symbol, unknown>;
                if (!(prop in record)) {
                    return true;
                }
                const before = snapshotStyle(this._node.style);
                delete record[prop];
                this._onNodeChange(this._node, 'style', before, snapshotStyle(this._node.style));
                return true;
            }
        });
        this._incomingProxies.set(raw, proxy);
        this._rawIncoming.set(proxy, target);
        return proxy;
    }
}
