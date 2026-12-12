---
title: Add a toolbar to a mind map
id: 170
date: "2026-12-08"
tags:
  - How-to
---

# Add a toolbar to a mind map

> Applies to jsMind 2.x (currently a preview; details may change between releases).

A read-only embed already works, but some readers prefer buttons: zoom in, zoom out, fit to view, fold sections. This page sits on top of [Embed a read-only mind map](./169-embed-readonly-mind-map) and drives the existing `jm.commands` from **host page buttons**. jsMind does **not** ship an official built-in toolbar; how the buttons look and where they live is your product’s choice.

This page does not add editing or a custom skin library. Relation edges are out of scope.

<script setup>
import sampleMap from '../../assets/170-roadmap.en.json?url'
</script>

![Product roadmap with a host toolbar](../../assets/170-roadmap.en.png)

## What you will make

1. Add a simple toolbar above the read-only map
2. Zoom in / out, fit to view, pan, and center the root
3. Fold or expand first-level sections through the API (not only expander clicks)
4. Run the small example in this repository

Sample map: <a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>

## What you need

- A working read-only embed (`create` / `open` / `attach`)
- A modern browser and a local static server
- The sample defaults to `jsmind@2.3.0` from a CDN

## Why put a toolbar on the page

Not everyone reaches for a trackpad or a wheel. Docs pages, projector demos, and first-time visitors often need an obvious “fit” and “zoom in”. The toolbar is host UI; jsMind only supplies the commands.

## Zoom in, zoom out, fit

Put a few buttons in the header and change zoom from the current factor:

```js
const ZOOM_STEP = 1.2;
const MIN_ZOOM = 0.1; // matches the library clamp
const MAX_ZOOM = 4;

const { scale } = jm.commands.getViewport();
jm.commands.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale * ZOOM_STEP))); // in
jm.commands.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale / ZOOM_STEP))); // out
jm.commands.fitToView(); // fit both ways; or fitToView('shrink') to only shrink
```

Optional:

```js
jm.commands.panBy(80, 0);          // pan in viewport pixels
jm.commands.centerOn(mind.root.id); // center one node; zoom unchanged
```

These commands throw under `viewportMode: 'native'`. Keep the default `'viewport'` from the read-only embed, and keep `attach()`.

## Expand or fold from buttons

Expander clicks are already handled by the `browse` group. A toolbar can also fold every first-level section at once:

```js
for (const child of mind.root.children) {
  child.folded = true;  // or false to expand
}
```

Assigning `folded` relayouts an already-open view; you do not call `open()` again. After that relayout the viewport stays where it was — it does not auto-recenter.

## How the buttons call jm.commands

The full sample is under `tutorials/examples/170-toolbar/`. The idea is event delegation:

```js
document.querySelector('.toolbar').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-cmd]');
  if (!btn) return;
  switch (btn.dataset.cmd) {
    case 'zoom-in': /* jm.commands.zoomTo(...) */ break;
    case 'fit': jm.commands.fitToView(); break;
    case 'fold-sections': /* set child.folded */ break;
    // ...
  }
});
```

The host holds `jm` (or a saved `jm.commands` reference). Buttons only issue commands — the same layer as keyboard shortcuts or menu items.

## Runnable sample

```bash
npx --yes serve tutorials/examples/170-toolbar
```

Open the printed URL; add `?lang=en` for the English map. Sample button labels are Chinese; change the copy in your own product.

## Capabilities used on this page

- `jm.commands.zoomTo` / `fitToView` / `panBy` / `centerOn` / `getViewport`
- Zoom clamp 0.1–4
- Toolbar-level fold via `node.folded`
- Built on the read-only embed’s `create` / `open` / `attach`

## What to read next

Next: [Export a mind map image from a web page](./171-export-image-from-page)


- [Embed a read-only mind map in a web page](./169-embed-readonly-mind-map) — the read-only base under the toolbar
- <a href="../../../docs/en/reference/api/viewport.html">Viewport and display commands</a>
- <a href="../../../docs/en/reference/interact.html">Interact</a>
- <a href="../../../playground.html">Playground</a>
