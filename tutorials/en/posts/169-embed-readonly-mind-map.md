---
title: Embed a read-only mind map in a web page
id: 169
date: "2026-12-08"
tags:
  - How-to
---

# Embed a read-only mind map in a web page

> Applies to jsMind 2.x (currently a preview; details may change between releases).

You already have a finished map and want it on a docs site, a wiki page, or a product screen: readers can view, pan, zoom, and fold, but they must not change the content. This page builds that foundation. Toolbars, image export, and host-side editing all sit on top of it.

If you are still drawing maps with an agent or the CLI, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) or [Generate a mind map from existing data with a script](./167-generate-mind-map-from-data). This page starts from an **existing official `.json`** and shows how to embed it.

The walkthrough embeds “this quarter’s product roadmap” on a product docs page. Your map can be about something else. You are learning the embed steps, not copying this roadmap.

This page does **not** cover relation edges, toolbars, export buttons, or edit forms.

<script setup>
import sampleMap from '../../assets/169-roadmap.en.json?url'
</script>

![This quarter’s product roadmap embedded in a page](../../assets/169-roadmap.en.png)

## What you will make

1. Import jsMind and `jsmind/interact` with ESM
2. Create an instance and open an official JSON document
3. After `attach()`, pan, zoom, and fold work (including touch)
4. Keep the page read-only: do not enable the `editing` group
5. Run the small example in this repository

Sample map: <a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>

## What you need

- A jsMind 2.x official `.json` (`format: "jsmind_v2"`)
- A modern browser
- A local static server (ESM + `fetch` need http; do not open via `file://`)
- The sample pulls `jsmind@2.3.0` from jsDelivr; you can point the import map at your own `node_modules` instead

## What “done” looks like

A docs page shows a roadmap: readers wheel-zoom, drag the canvas, and click expanders to fold sections. There is **no** text editing or node dragging — that is read-only display.

## Import jsMind (ESM first)

Prefer ESM. The sample uses an import map to a CDN:

```html
<script type="importmap">
{
  "imports": {
    "jsmind": "https://cdn.jsdelivr.net/npm/jsmind@2.3.0/dist/jsmind.js",
    "jsmind/interact": "https://cdn.jsdelivr.net/npm/jsmind@2.3.0/dist/jsmind.interact.js"
  }
}
</script>
<script type="module" src="./main.js"></script>
```

In a bundler project:

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
```

Classic scripts also work: load `jsmind.umd.js`, then `jsmind.interact.umd.js`, then use the global `jsMind` and `jsMind.interact.attach(jm)`. This page’s sample only shows ESM.

Install 2.x explicitly:

```bash
npm i jsmind@2
```

## Create an instance and open JSON

Put a sized container on the page, for example `<div id="map"></div>`, then:

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const data = await (await fetch('./map.json')).json();
const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

const jm = await jsMind.create('map');
await jm.open(mind);
```

Notes:

- `jsMind.create` accepts an element id or an `HTMLElement` and returns a `Promise`
- `Serializer.create('json')` reads official `format: "jsmind_v2"`; validation failure throws and does not leave a half-open map
- `open` replaces whatever is on screen; `jm.mind` is `null` until something is open

The default `viewportMode` is `'viewport'`: the library owns pan/zoom with a transform, and the browser’s own scrollbars no longer move the map. If you pass `{ view: { viewportMode: 'native' } }`, native scrolling stays, and the five viewport commands throw. For a read-only embed, keep the default `'viewport'` and pair it with `attach()`.

## After attach: pan, zoom, fold

```js
const ui = attach(jm);
await jm.commands.fitToView();
```

`attach(jm)` defaults `groups` to `['viewport', 'browse']`:

| Group | What it does |
| --- | --- |
| `viewport` | Wheel zoom, drag background/node to pan, double-click background to fit; on touch, one-finger drag and two-finger pinch work the same way |
| `browse` | Click an expander to toggle that node’s `folded` |

Do not turn on `editing` here — it is not in the default list. Add it only when a later page needs drag-to-move.

When the host tears the page down, call `ui.detach()` on the returned handle so listeners do not linger. Calling `attach` again on the same container replaces the previous session instead of stacking listeners.

## This page is read-only

Read-only means two things:

1. Do not call model-changing APIs (`addNode`, `removeNode`, assigning `content`, and so on)
2. Do not include the `editing` group in `attach`

Readers can still use browse gestures on a large map. Folding writes the document’s `folded` field; that is browsing, not a product “edit mode”. If the host later serializes the map and must not persist accidental folds, that belongs in the save policy — this page does not save.

## How to open the runnable sample

The sample lives at `tutorials/examples/169-readonly-embed/`:

```bash
npx --yes serve tutorials/examples/169-readonly-embed
```

Open the URL the server prints; add `?lang=en` for the English map. The full `main.js` matches the snippets above.

## Capabilities used on this page

- `jsMind.create` / `open`
- `jsMind.Serializer.create('json')` → `deserialize`
- `attach()` (default `viewport` + `browse`, including touch)
- `detach` (when tearing down)
- `jm.commands.fitToView`
- Default `viewportMode: 'viewport'` (with a brief contrast to `'native'`)

## What to read next

Next: [Add a toolbar to a mind map](./170-add-toolbar)


- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — if you do not have an embeddable `.json` yet
- <a href="../../../docs/en/reference/interact.html">Interact</a> — `attach` and groups
- <a href="../../../docs/en/reference/api/jsmind.html">JsMind API</a> — `create` / `open`
- <a href="../../../docs/en/reference/serialization.html">Serialization</a> — official JSON
- <a href="../../../playground.html">Playground</a> — try a `.json` in the browser
