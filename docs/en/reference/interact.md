---
outline: deep
---
# Interact

::: warning Preview version
The jsMind V2 programming API is currently a preview. The API will change in later updates. Please check this documentation anytime for the interface that is current.
:::

The core library does not listen to browser input events. Gestures live in the optional `jsmind/interact` module, published as a separate subpath, and they drive the existing [`jm.commands`](/en/reference/api/viewport) surface.

```ts
import { attach } from 'jsmind/interact';

const jm = jsMind.create('jsmind');
jm.open(mind);
const ui = attach(jm);
// later, if the map is torn down:
ui.detach();
```

In a classic script, load the interact UMD after the core UMD and call `jsMind.interact.attach(jm)`. The same call returns the handle: `const ui = jsMind.interact.attach(jm); ui.detach();`. Hosts that attach once and never need to tear down can ignore the return value.

`attach` binds listeners to the host element returned by `jm.commands.getContainer()`. Do not pass the container as a required argument. Each call returns an independent `{ detach() }` handle, so two maps on the same page can each hold their own attachment. Detaching one does not affect the other. Calling `attach` again on the same container replaces that container's previous attachment so listeners are not stacked; it does not detach a different container.

`jm.commands.hitTarget` is the official query, on the same layer as `getContainer()`. Pass an element or `{ x, y }` in CSS viewport coordinates — the same coordinates as `MouseEvent.clientX` / `clientY`. Do not pass an `Event`. The result is `node` or `expander` (both with `nodeId`) or `background`. `attach` classifies events through this query.

When `getViewport().mode` is `'native'`, the module does not call the five viewport commands, so those throws never surface as uncaught errors on a wheel or drag. Fold is document data, not a viewport command: clicking an expander still toggles `folded`.

## Options

```ts
attach(jm, {
    groups?: Array<'viewport' | 'browse' | 'editing'>,
    bindings?: Array<{
        action: 'click' | 'dblclick' | 'drag' | 'wheel';
        target?: 'node' | 'expander' | 'background';
        command?: 'zoom' | 'pan' | 'fit' | 'toggleFold';
        run?: (context) => void;
    }>,
});
```

The default `groups` list is `['viewport', 'browse']`. Later groups overwrite an earlier binding with the same `action` and `target`. The caller's `bindings` are applied last and win the same way. At event time, a rule with a specific `target` wins over an unrestricted rule (one that omits `target`) for the same action.

## Groups

The `viewport` group, implemented in this release:

- wheel → `zoomTo`, about the pointer, with `ZOOM_PER_WHEEL_PIXEL = 0.0015` and 16 pixels per wheel line
- drag on the background or a node → `panBy`, repeatedly while the pointer moves
- double-click on the background → `fitToView('shrink')`

On a touch screen, those same bindings also cover a single-finger drag (still a pan; touch and pen pointers use a 10px slop so a small jitter does not start a pan or cancel the following click), a two-finger pinch that calls `zoomTo` about the midpoint of the two fingers, with the same clamp as the wheel and still zooming when `canPan` is false, and a touch or pen double-tap on the background that fires the existing `fit` binding. Click-to-fold is not delayed to wait for a second tap.

Pointer capture is delayed until the pointer actually moves. A `pointerdown` without movement does not call `preventDefault` or `setPointerCapture`, so a click can still reach the container. If `canPan` is false, a drag does not pan. Whenever the attachment will handle pan or zoom and the mode is not `'native'`, the host `touch-action` is `'none'`, including when the map cannot currently pan. `'native'` does not set it. `detach` restores the previous inline value. Mouse wheel and mouse drag stay unchanged; a real mouse `dblclick` follows the same background-only rule, so one on a node or an expander does not fit.

The `browse` group, in this release, has one binding: a click on an expander toggles that node's `folded` (`node.folded = !node.folded`). An already-open view relayouts through the existing coordinator; calling `open()` again is not needed. After that relayout the viewport stays where it was: the scale does not change, and the map is not auto-recentered. The default list already includes `browse`, so official hosts that call `attach(jm)` fold on an expander click.

The `editing` group is still registered but still empty in this release.

## Related pages

- [Viewport and display commands](/en/reference/api/viewport)
- [Options](/en/reference/api/options) (`viewportMode`)
