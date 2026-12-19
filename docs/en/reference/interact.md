---
outline: deep
---
# Interact

::: warning Preview version
The jsMind V2 programming API is currently a preview. The API will change in later updates. Please check this documentation anytime for the interface that is current.
:::

The core library does not listen to browser input events. Gestures live in the optional `jsmind/interact` module, published as a separate subpath, and they drive the existing [`jm.commander`](/en/reference/api/viewport) surface.

```ts
import { attach } from 'jsmind/interact';

const jm = await jsMind.create('jsmind');
await jm.open(mind);
const ui = attach(jm);
// later, if the map is torn down:
ui.detach();
```

In a classic script, load the interact UMD after the core UMD and call `jsMind.interact.attach(jm)`. The same call returns the handle: `const ui = jsMind.interact.attach(jm); ui.detach();`. Hosts that attach once and never need to tear down can ignore the return value.

`attach` binds listeners to the host element returned by `jm.commander.getContainer()`. Each call returns an independent `{ detach() }` handle, so two maps on the same page can each hold their own attachment. Detaching one does not affect the other. Calling `attach` again on the same container replaces that container's previous attachment so listeners are not stacked; it does not detach a different container.

`jm.commander.hitTarget` is the official query, on the same layer as `getContainer()`. Pass an element or `{ x, y }` in CSS viewport coordinates — the same coordinates as `MouseEvent.clientX` / `clientY`. Do not pass an `Event`. The result is `node` or `expander` (both with `nodeId`) or `background`. `attach` classifies events through this query.

`jm.commander.hitPlacement` is the companion query for a drop. Pass the dragged node's id and the same element-or-`{ x, y }` input; the answer says whether the drop is allowed and, if so, which `parentId`, `position` and `side` to hand to `mind.moveNode`. It picks the candidate parent with the `hitTarget` rules, so nothing snaps to a nearby node, and it refuses the root, the dragged node itself, its own descendants and the background. It never writes: the gesture applies the answer. The drag gesture of the `editing` group does not choose the parent from the pointer, though. It chooses it from the ghost (the copy of the node that follows the pointer during a drag, standing for where the node would land on release): among the nodes that can be a parent (every shown node except the dragged node and its descendants; the root can be one), it takes the node whose outgoing point is nearest to the ghost's incoming point, which is the midpoint of the ghost edge facing the root. The hint line runs from that incoming point to that outgoing point, and the lift writes the move to that same parent only if the line was drawn.

When `getViewport().mode` is `'native'`, the module does not call the five viewport commands, so those throws never surface as uncaught errors on a wheel or drag. Fold is document data, not a viewport command: clicking an expander still toggles `folded`. Moving a node is document data as well, so `'native'` does not short-circuit it either. Selection is display state that does not depend on which mechanism owns the box, so clicks still select in `'native'` mode.

## Options

```ts
attach(jm, {
    groups?: Array<'viewport' | 'browse' | 'editing'>,
    bindings?: Array<{
        action: 'click' | 'dblclick' | 'drag' | 'wheel';
        target?: 'node' | 'expander' | 'background';
        modifiers?: Array<'ctrl' | 'meta' | 'shift' | 'alt'>;
        command?: 'zoom' | 'pan' | 'fit' | 'toggleFold' | 'moveNode' | 'select';
        run?: (context) => void;
    }>,
});
```

The default `groups` list is `['viewport', 'browse']`. Later groups overwrite an earlier binding with the same `action` and `target`. The caller's `bindings` are applied last and win the same way. At event time, a rule with a specific `target` wins over an unrestricted rule (one that omits `target`) for the same action.

A binding can name `modifiers`: the keys that must be held, and held alone, for it to run. `ctrl` is the Control key and `meta` is the Command key. Modifiers are part of the merge key, so a binding with `modifiers` does not replace the binding with the same `action` and `target` and no `modifiers`. A click with modifiers runs the binding that requires exactly those modifiers, if there is one; otherwise it runs the binding without modifiers. The library declares no binding with modifiers, so with no host binding added, Ctrl+click or Cmd+click still selects only the clicked node, and there is no default Ctrl, Cmd, Shift or Alt multi-select combination. A host that wants one adds its own binding with `modifiers` and calls `jm.commander.selectNodes` from its `run`.

## Groups

The `viewport` group, implemented in this release:

- wheel → `zoomTo`, about the pointer, with `ZOOM_PER_WHEEL_PIXEL = 0.0015` and 16 pixels per wheel line
- drag on the background or a node → `panBy`, repeatedly while the pointer moves
- double-click on the background → `fitToView('shrink')`

On a touch screen, those same bindings also cover a single-finger drag (still a pan; touch and pen pointers use a 10px slop so a small jitter does not start a pan or cancel the following click), a two-finger pinch that calls `zoomTo` about the midpoint of the two fingers, with the same clamp as the wheel and still zooming when `canPan` is false, and a touch or pen double-tap on the background that fires the existing `fit` binding. Click-to-fold is not delayed to wait for a second tap.

Pointer capture is delayed until the pointer actually moves. A `pointerdown` without movement does not call `preventDefault` or `setPointerCapture`, so a click can still reach the container. If `canPan` is false, a drag does not pan. Whenever the attachment will handle pan, zoom or a node move and the mode is not `'native'`, the host `touch-action` is `'none'`, including when the map cannot currently pan. `'native'` does not set it. `detach` restores the previous inline value. Mouse wheel and mouse drag stay unchanged; a real mouse `dblclick` follows the same background-only rule, so one on a node or an expander does not fit.

The `browse` group, in this release, has three bindings: a click on an expander toggles that node's `folded` (`node.folded = !node.folded`), a click on a node selects it through `jm.commander.selectNodes([id])`, and a click on the empty background clears the selection with `selectNodes([])`. A plain click still selects one node: `[id]` replaces the selection with that one node. `jm.commander.selectNodes` can select several nodes at once when a host calls it with several ids. An already-open view relayouts through the existing coordinator; calling `open()` again is not needed. After that relayout the viewport stays where it was: the scale does not change, and the map is not auto-recentered. The default list already includes `browse`, so official hosts that call `attach(jm)` fold on an expander click and keep one node highlighted from ordinary clicks — the standalone export page included, since it attaches `['viewport', 'browse', 'editing']` explicitly (it names `editing` so a drag moves a node, and that list carries `browse` too). A host that shows a static picture and wants no highlight attaches `groups: ['viewport']` instead, which binds no click at all. The expander click is still only a fold: it is a more specific target, so it does not clear or move the selection. Selection is not written to the document; see [`JmCommander.selectNodes`](/en/reference/api/viewport#JmCommander.selectNodes).

The `editing` group has one binding: a drag on a node moves that node. While the pointer moves, the module previews the drop with a floating copy of the node and a hint line to the parent it would join. The parent comes from the ghost, as described under `hitPlacement` above: it is never the dragged node or one of its descendants, so when the ghost is near them the line goes to another eligible parent instead. The lift calls `mind.moveNode` once, and only if the hint line was drawn; it then attaches the node to the parent the line ends on. The real node stays put and the tree is unchanged until then; with no line, the lift writes nothing. From the root, a drag never moves: when `viewport` is enabled as well it pans, and with `editing` alone it does nothing. A drag that starts on an expander is not bound, so it neither pans nor moves.

When the line ends on a node that shows no expander of its own — a leaf, which the lift is about to make a parent — the module draws a translucent expander beside it, in the spot the real control will appear, at the map's current zoom. A node that already shows an expander gets no copy, and neither does the root. The copy is a promise about the lift, not a control: it takes no pointer events, and it disappears with the line, leaving the real expander to take over.

Turning `editing` on is explicit, because the default `groups` still does not include it:

```ts
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

With both `viewport` and `editing` enabled, a drag on a non-root node moves it instead of panning, a drag on the background or the root still pans, and a double-click on the background still fits. In-map double-click text editing is out of scope: the editing UI belongs to the host.

## Related pages

- [Viewport and display commands](/en/reference/api/viewport)
- [Options](/en/reference/api/options) (`viewportMode`)
