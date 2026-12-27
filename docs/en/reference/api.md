# API Overview

::: warning Preview version
The jsMind V2 programming API is currently a preview. The API will change in later updates. Please check this documentation anytime for the interface that is current.
:::

This page shows how to start calling the published 2.x API. It covers only capabilities that are already in the `jsmind@2` package. Class, interface, and method details are generated from the published typings `dist/jsmind.d.ts` and live in the pages linked below.

Install the 2.x version with `npm i jsmind@2`. `npm i jsmind` still installs v1 (0.9.x). See [Getting Started](/en/guide/getting-started) for install details.

The package's only export is the default `JsMind` class. In an ES module or from `require('jsmind')` you get that class; the UMD build also assigns the same value to the global `jsMind`. There are no named exports. Related constructors are available as static properties: `jsMind.Mind`, `jsMind.Serializer`, `jsMind.NodeSide`, and `jsMind.NodeContent`.

## Create an instance and open a map

The view attaches to a DOM element. `create` does not open a map by itself — construct a `jsMind.Mind`, then call `open`.

```js
import jsMind from 'jsmind';

const jm = await jsMind.create('jsmind_container');

const mind = new jsMind.Mind({
    name: 'Hello',
    author: 'example',
    version: '1.0',
});

mind.addChildNode('World', mind.root.id);

await jm.open(mind);
```

`create` accepts a container element or the id of one, and an optional second argument of options. Omitted fields use the library defaults. The default root node id `root` comes from `MindOptions` when you construct `new jsMind.Mind()`, not from `create`.

That call leaves the instance in the default viewport mode: the library owns the box and still does not listen to input events. A map larger than the box can be neither scrolled nor dragged until something drives `jm.commander`. Pass `{ view: { viewportMode: 'native' } }` to keep native scrolling, or `import { attach } from 'jsmind/interact'` to attach gestures — see [Interact](./interact); the exported page and the playground do the latter.

A classic script tag should load the UMD build (`dist/jsmind.umd.js`), which assigns `jsMind` on the page. The ESM bundle (`dist/jsmind.js`) is for `import` and `<script type="module">`. `require('jsmind')` receives the class itself from the CommonJS entry (`dist/jsmind.cjs`).

You can also try this flow in the <a href="../../../playground.html">Playground</a> without installing anything.

## Build and edit a map

`jsMind.Mind` is the model. A new map already has a root node. Use `addChildNode` to add text under a parent. To set a node's side or position, call `moveNode` with `jsMind.NodeSide`.

```js
const parentId = mind.root.id;

const left = mind.addChildNode('Left topic', parentId);
mind.moveNode(left.id, { parentId, side: jsMind.NodeSide.Left });

const right = mind.addChildNode('Right topic', parentId);
mind.moveNode(right.id, { parentId, side: jsMind.NodeSide.Right });

mind.addChildNode('Detail', right.id);
```

`addChildNode` accepts a string (stored as text) or a `JmNodeContent` instance. That is the type-checked way to add a text node. `addNode` is typed as taking `JmNodeContent`, not a `{ type, value }` object literal.

Other model methods include `findNodeById`, `moveNode`, `removeNode`, `addEdge`, `removeEdge`, and `getEdges`. `removeNode` removes a node and all of its descendants, and it refuses to remove the root. In the Playground samples that change structure, the examples call `open` again to refresh the view; a sample that only changes `node.style` needs no such call — the view repaints the nodes whose style changed on the next frame.

If you move a node under the root, you can use side to set the direction. `SideA`, `SideB`, and `Center` are the canonical, orientation-independent model values (`SideB = -1`, `Center = 0`, `SideA = 1`). `Left` and `Right` are aliases for the current horizontal mind map (`Left = SideB = -1`, `Right = SideA = 1`) and are the preferred spelling in examples. The numbers `-1` / `1` stay valid. If `Up` / `Down` are added later for a vertical layout, they will also be aliases, not new model values.

## Serialize and export

Serializing is the serializer's job, not the instance's: `jsMind.Serializer.create('json').serialize(jm.mind)` takes the open map and returns the document object, which `JSON.stringify` turns into the file's text. `jm.commander.exportImage` renders the displayed map to an image (PNG at 2x by default) and returns a `Blob` plus pixel dimensions. The picture is the rendered content's own size: whitespace inside the container is included, and a map larger than its container is not cropped.

```js
const json = JSON.stringify(jsMind.Serializer.create('json').serialize(jm.mind));

const image = await jm.commander.exportImage();
// image.blob, image.width, image.height
```

To read or write a map that is not currently open on a view, use `jsMind.Serializer.create('json')` or `jsMind.Serializer.create('freemind')`. Both serializers provide `serialize`, `deserialize`, `validate`, and `getFormatName`, but `'freemind'` is a placeholder today: `serialize` / `deserialize` throw `JsMindError` and `validate()` always returns `false`. Only `'json'` works; see section 3 of [Serialization](./serialization).

```js
const serializer = jsMind.Serializer.create('json');
const data = serializer.serialize(mind);
const copy = serializer.deserialize(data);
```

When you are finished with a view, call `jm.close()`.

## Reference

The following pages list the classes, interfaces, and methods from the published typings. Identifiers are in English; each typings comment is included in English here and in Chinese on the Chinese pages.

The pages are grouped by object: each page centers on the object a caller actually holds — the `jsMind` object, `jm.commander`, `jm.historyManager`, the map model, nodes, edges — and lists that object together with the types its methods use.

- [JsMind](./api/jsmind) — the default export: `create`, `open`, `close`, `mind`, `commander`, `historyManager`, plus `jsMind.Serializer` and the other static helpers and serialization types
- [JmMind](./api/mind) — the mind map model
- [Nodes](./api/node) — nodes, content, and sides
- [Edges](./api/edge) — additional relationships between nodes
- [Options](./api/options) — configuration for `create`
- [Display commands](./api/viewport) — commands on `jm.commander`, including the options, result and format types for `exportImage`
- [Style and theme](./api/style) — visual overrides and theme types

These pages cover the capabilities the 2.x API ships today: creating and opening a view, editing the model, serializing, exporting images, driving the viewport, [optional gestures](./interact), and styling. The on-disk JSON document is specified in the repository as [`docs/requirements/v2-data-format.md`](https://github.com/hizzgdev/jsmind-v2/blob/master/docs/requirements/v2-data-format.md).
