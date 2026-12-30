---
outline: deep
---
# Interact

The core library does not listen to browser input events. For wheel zoom, drag-to-pan, click-to-select and the like, attach the optional `jsmind/interact` module. It only drives the existing [`jm.commander`](/en/reference/api/viewport); it does not change map data or add methods to the core library.

Type details are in the published `dist/jsmind.interact.d.ts`.

## 1. Attach

```ts
import { attach } from 'jsmind/interact';

const jm = await jsMind.create('jsmind');
await jm.open(mind);
const ui = attach(jm);

// tear it down when the map goes away
ui.detach();
```

`attach` binds listeners to the element returned by `jm.commander.getContainer()` and returns an independent handle each time. Two maps on a page each hold their own handle, so detaching one does not affect the other; calling `attach` again on the same container replaces the earlier attachment rather than stacking listeners. A host that attaches once and never tears down can ignore the return value.

With a classic script tag, load the core UMD first, then the interact UMD, and call `jsMind.interact.attach(jm)`. The handle it returns has `detach()` as well.

## 2. Default gestures

With no options, `attach(jm)` enables the `viewport` and `browse` groups:

- Wheel zoom, anchored at the pointer; a two-finger pinch zooms the same way, anchored at the midpoint
- Dragging on the background or a node → pan; on a touch screen a single-finger drag pans too
- Double-click on the background → fit to view; a touch double-tap does the same
- Click a node → select just that node; click the background → clear the selection
- Click an expander → fold or unfold that node

A click selects one node, and there is no built-in multi-select combination. A host that needs one adds its own binding with `modifiers` and calls `jm.commander.selectNodes` from `run` (`Since: 2.5.0`).

## 3. Dragging to change the tree

The `editing` group is not on by default; open it explicitly:

```ts
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

With it on, dragging a node previews the drop and moves the node, written to the map only on release. A drag from the root never moves it — when `viewport` is on as well, the drag pans instead. In-map double-click text editing is out of scope: the editing UI belongs to the host.

## 4. Choosing groups and adding bindings

For zoom and pan only, with no click highlight, enable just the `viewport` group — it binds no clicks:

```ts
attach(jm, { groups: ['viewport'] });
```

You can also add your own bindings, which override a built-in action of the same shape:

```ts
attach(jm, {
    bindings: [
        {
            action: 'click',
            target: 'node',
            modifiers: ['ctrl'],
            run: ({ jm, hit }) => {
                jm.commander.selectNodes([hit.nodeId]);
            },
        },
    ],
});
```

A binding is an action + target + modifiers + a command or a `run` function. Actions are `click` / `dblclick` / `drag` / `wheel`; targets are `node` / `expander` / `background`. A rule with a specific target wins over one with no target, and the caller's `bindings` are applied last, replacing a default binding with the same action, target and modifiers.

## 5. The viewport-mode trade-off

If `create` uses `{ view: { viewportMode: 'native' } }` to keep native scrolling, the viewport commands for zoom, pan and fit are unavailable and the gestures skip them automatically; folding, selection and dragging to move a node still work.

## Related pages

- [Display commands](/en/reference/api/viewport)
- [Options](/en/reference/api/options) (`viewportMode`)
- [Moving nodes](/en/reference/node-move)
