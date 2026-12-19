---
title: Edit a mind map from a host page
id: 172
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - How-to
---

# Edit a mind map from a host page

> Applies to jsMind 2.x (currently a preview; details may change between releases).

A read-only embed is enough for browsing. To change structure inside your own product today, the right pattern is: **selection happens on the map; text edits and add/remove happen in host inputs and buttons**. In-map double-click text editing is not part of the library — the editing interface belongs to the host — so this page does not cover it. Official drag-to-move is available: the sample optionally turns on the `editing` group, without making drag the main lesson.

This page builds a minimal editable page, not a full editor product (full mini-apps belong to later application topics).

<script setup>
import sampleMap from '../../assets/172-agenda.en.json?url'
</script>

![Weekly standup notes: map on the left, host editor on the right](../../assets/172-agenda.en.png)

## What you will make

1. Learn which node was clicked with `hitTarget` (the selection set is kept by the library; read and write it with `selectNodes` / `getSelectedNodeIds`)
2. Edit text from an input (`NodeContent.createText`)
3. Add or remove child nodes with buttons
4. Optionally enable the `editing` group for drag-to-move
5. Run the small example in this repository

Sample map: <a :href="sampleMap" download="standup-agenda.json">standup-agenda.json</a>

## What you need

- The read-only embed base (`create` / `open` / `attach`)
- A modern browser and a local static server
- Clear expectations: no undo stack or in-map text editor. Multi-select is available through `jm.commander.selectNodes` / `getSelectedNodeIds`; the host declares the modifier keys, and the library provides no default Ctrl / Cmd combination

## What “done” looks like

The standup outline is on the left; a host panel on the right shows the selected id, edits text, adds a child, or deletes a node. The editor panel's contents are saved by your page; the set of selected nodes can be read with `jm.commander.getSelectedNodeIds()`.

## Learn the target with hitTarget

The view renders inside a Shadow DOM. Click events are retargeted to the host container, so **do not** pass an `Event` into `hitTarget`, and do not trust `event.target` alone. Pass CSS viewport coordinates (the same as `clientX` / `clientY`):

```js
jm.commander.getContainer().addEventListener('click', (event) => {
  const hit = jm.commander.hitTarget({ x: event.clientX, y: event.clientY });
  if (hit.target === 'node' || hit.target === 'expander') {
    setSelected(hit.nodeId); // your host function
  } else {
    setSelected(null);
  }
});
```

`hit.target` is `'node'` | `'expander'` | `'background'`; the first two include `nodeId`.

`hitPlacement` is a public query: pass the dragged node's id and the same coordinates, and it picks the candidate parent from the pointer (it never snaps to a nearby node), returning the `parentId`, `position` and `side` to hand to `mind.moveNode`. This API is for drag gestures you implement in your own page; the library's own `editing` gesture does not use it. See the interact docs when you build a custom drag gesture.

## Edit text from an input

`JmNodeContent` is an immutable value object. Replace `node.content` as a whole — do not mutate `.value` on an existing object (the view will not update):

```js
const node = mind.findNodeById(selectedId);
node.content = jsMind.NodeContent.createText(textInput.value);
```

The only published content type today is text.

## Add or remove children with buttons

```js
// add
const created = mind.addNode(
  jsMind.NodeContent.createText('New item'),
  { parentId: selectedId }
);

// remove (never the root)
if (selectedId !== mind.root.id) {
  mind.removeNode(selectedId);
}
```

`addChildNode('New item', parentId)` also works; a string is stored as text content. When you need a position among siblings or a side under the root, use `addNode` with `destOptions` (including `side: jsMind.NodeSide.Left` / `Right`, which only applies to direct children of the root).

## Optional: turn on the editing group

Default `attach(jm)` is browse-only. To drag nodes on the map:

```js
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

Then: a drag on a non-root node moves it; a drag on the background or the root still pans; a double-click on the background still fits. Drop preview during the gesture is the library's own work — it picks the parent from a copy of the dragged node that follows the pointer (the ghost), not from the pointer — so your page writes nothing and does not call `hitPlacement`.

In-map double-click text editing is out of scope: the editing UI belongs to the host. Keep using the host input for words.

## Runnable sample

```bash
npx --yes serve tutorials/examples/172-host-edit
```

Open the page: click a node → edit text in the panel → add / remove children; drag a non-root node when you want. Add `?lang=en` for the English map.

## Capabilities used on this page

- `jm.commander.hitTarget` (coordinate form)
- `jsMind.NodeContent.createText`
- `mind.addNode` / `removeNode` / `findNodeById`
- Host-owned selection and inputs
- Optional: `attach(..., { groups: ['viewport', 'browse', 'editing'] })`
- `hitPlacement` mentioned only by contrast: the library's own drag gesture does not call it, and it stays available for a host-written gesture

## What to read next

- [Embed a read-only mind map in a web page](./169-embed-readonly-mind-map) — read-only embedding
- <a href="../../../docs/en/reference/interact.html">Interact</a> — `editing` group
- <a href="../../../docs/en/reference/node-content.html">Node content</a>
- <a href="../../../docs/en/reference/api/mind.html">JmMind API</a>
- <a href="../../../playground.html">Playground</a>
