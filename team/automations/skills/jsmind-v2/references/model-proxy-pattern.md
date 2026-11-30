# Extending Proxy-based observation to nested model objects

`JmNodeManager` wraps every `JmNode` in a `Proxy` so that top-level property
assignments (`node.style = x`, `node.folded = true`) fire `_onNodeUpdated`.
Nested objects (`JmNodeStyle`, `JmLineStyle`) are NOT wrapped, so sub-field
writes (`node.style.background = '#f00'`) silently skip the observer.

This reference covers the pattern for extending the proxy one level down,
using `style` and `style.incoming` as the worked example.

## The pattern

### 1. New manager class in `src/model/data/`

Create a class (e.g. `NodeStyleManager`) that holds an `onStyleChange` callback
and a `node` reference. It provides `manage(rawStyle) → Proxy`.

**Circular dependency avoidance**: do NOT import `JmMind` from `model/data/`.
The import chain would be `model/mind.ts` → `model/data/style-manager.ts` →
`model/mind.ts`. Instead, accept a callback typed as:

```typescript
export type StyleChangeHandler = (
    node: JmNode,
    property: string,
    oldValue: unknown,
    newValue: unknown
) => void;
```

`JmNodeManager` instantiates the manager with
`(n, p, o, v) => this.mind._onNodeUpdated(n, p, o, v)`, which closes over
`this.mind` without importing the type. `_onNodeUpdated` is a `_`-prefix
convention (not TypeScript `private`), so it is accessible from the same
package — `JmNodeManager` already calls it this way (`mind.ts:567`).

### 2. Proxy traps

Three traps on the style proxy, all calling `onStyleChange(node, 'style', ...)`:

- **`get(target, prop)`**: for `prop === 'incoming'` and value non-null, return
  another Proxy (incoming proxy). All other fields return the raw value.
- **`set(target, prop, value)`**: if `old !== value`, write the raw target then
  fire `onStyleChange`.
- **`deleteProperty(target, prop)`**: if the key exists, delete it then fire
  `onStyleChange(old, undefined)`.

The `property` argument stays `'style'` for ALL sub-fields. The coordinator
(`JmMindChangeCoordinator.onNodeUpdated`) checks `event.property === 'style'`
and batches repaints — it does not distinguish sub-fields, so there is nothing
to gain from passing `'style.background'` or `'style.incoming.color'`.

The incoming proxy uses the same set/deleteProperty pattern, firing the same
`onStyleChange(node, 'style', ...)`.

### 3. Caching strategy — two-level WeakMap

At the `JmNodeManager` level: `WeakMap<JmNode, NodeStyleManager>` — one manager
per node. Created lazily in `getterTrap` on first access to `style`.

Inside the style manager: `WeakMap<rawStyle → styleProxy>` and
`WeakMap<rawIncoming → incomingProxy>`. These are per-manager (i.e. per-node),
so no `(node, object)` composite key is needed.

`WeakMap` is correct (not `Map`) because the proxy should be GC'd when the raw
style object is no longer referenced — `node.style = newStyle` replaces the
raw object, the old one becomes unreachable, and the old proxy goes with it.

### 4. `null` and `undefined` normalisation

`JmNode.style` is typed `JmNodeStyle | undefined`, but `setterTrap` does not
block `node.style = null` (it is not in `readonlyFields`).

Guard in `manage(style)`: use `style == null` (not `=== undefined`) to catch
both. Return `undefined` — all consumers (`_applyTone`, `resolveNodeTone`,
`describeStyle`) already treat `undefined`-style as "no overrides", and
`undefined` is the canonical empty per the type.

### 5. Wire-up in `JmNodeManager.getterTrap`

```typescript
if (prop === 'style') {
    const mgr = this._styleManagerFor(node);
    return mgr.manage(ori as JmNodeStyle | undefined);
}
```

Placed before the final `return ori` fallthrough (the current line `mind.ts:548`).
The `_styleManagerFor` helper creates and caches the per-node manager.

### 6. Downstream: coordinator and view — ZERO changes

`_onNodeUpdated(node, 'style', old, new)` fires through the observer manager.
The coordinator collects the node into `pendingStyleNodes` and schedules one
batched repaint per frame. The view's `refreshNodeStyle` → `_applyTone` reads
`node.style` through the getter trap, which returns the proxy; property reads
pass through to the raw object transparently.

## Follow-up: making style non-null with constructor init

Once the proxy wraps `node.style`, the next friction is that `node.style` is
`JmNodeStyle | undefined` — every assignment like `node.style.tone = 'primary'`
requires a `!!node.style` guard. Lazy-init in the getter adds a write side
effect to a read path. The simpler fix: make `style` required, initialise it in
the `JmNode` constructor, and filter empty values at the serialization and CLI
boundaries.

### Type changes

`JmNode.style` from `style?: JmNodeStyle` to `style: JmNodeStyle`.
`JmNodeStyle.incoming` from `incoming?: JmLineStyle` to `incoming: JmLineStyle`.

### Constructor initialisation

```typescript
this.style = { incoming: {} };
```

Use a named constant (`EMPTY_NODE_STYLE`) shared with `applyStyle` and tests.

### Empty-style filter

An empty style (`{}` or `{ incoming: {} }`) is semantically "no overrides".
One helper, used by both serialization and CLI:

```typescript
export function isNodeStyleEmpty(style: JmNodeStyle): boolean {
    const keys = Object.keys(style);
    if (keys.length === 0) return true;
    if (keys.length === 1 && keys[0] === 'incoming') {
        const incoming = style.incoming;
        if (incoming != null && Object.keys(incoming).length === 0) return true;
    }
    return false;
}
```

### Consumers that need the filter

- `_serializeNode` (`json.ts:218`): `node.style ? {...}` → `!isNodeStyleEmpty(node.style) ? {...}`
- `_deserializeNode` (`json.ts:237`): spread default incoming: `{ incoming: {}, ...nodeData.style }`
- `describeStyle` (`cli/shared.ts:160`): `style === undefined` → `isNodeStyleEmpty(style)`
- `applyStyle` (`cli/commands/node.ts:244`): reset returns `EMPTY_NODE_STYLE`, never `undefined`
- `setterTrap` for `prop === 'style'`: reject `null`/`undefined` with `JsMindError`

### Audit checklist for nullable→non-null on a model field

Before proposing the change, grep every access pattern across `src/` and
`__tests__/` and classify each hit:

- `search_files(pattern='node\.style|\.style\s*===|\.style\s*!==|!style|style\s*==\s*null')`
- For each file: serialization, CLI, view, model, or test
- Serialization: truthiness guard needs `isEmptyStyle` instead
- CLI `describeStyle`/`context`: needs same filter to avoid noise
- View `if (!style) return` guards become dead code
- Tests that assign `null` need rewriting to use `EMPTY_NODE_STYLE` or expect rejection

## What NOT to change

- `JmNodeManager.setterTrap` — `node.style = x` already works; no logic to add.
- `JmMindEventDataOnNodeUpdated.property` — stays `'style'`, not sub-field paths.
- `JmNodeManager.readonlyFields` — `style` must remain writable.
- Coordinator's `if (event.property !== 'style') return` — stays as-is.
- `structuredClone` callers (`describeStyle`, `applyStyle`) — Node 22+
  `structuredClone` on a Proxy clones the target object without throwing.
- `JmNode.data` — no observer path exists for data changes; out of scope.

## Test shape

Test file: `__tests__/model/data/style-manager.test.ts`

Use `node:test` + `node:assert/strict`. Five cases:

1. Sub-field `set` fires event
2. `incoming` sub-field `set` fires event
3. `deleteProperty` fires event
4. `node.style = null` → getter returns `undefined`
5. `node.style === node.style` (identity from cache)

Anti-regression: comment out the `onStyleChange` call in the set trap → test 1
must go red. Run with `node --test __tests__/model/data/style-manager.test.ts`.
