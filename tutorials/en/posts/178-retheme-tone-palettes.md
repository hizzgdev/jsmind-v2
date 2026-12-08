---
title: Retheme tone palettes to match your brand
id: 178
date: "2026-12-08"
tags:
  - How-to
---

# Retheme tone palettes to match your brand

> Applies to jsMind 2.x (currently a preview; details may change between releases).

When you embed jsMind in a product, a common mismatch is this: nodes already use the right `primary` / `success` / `warning` names, but the colours are still the library defaults and clash with your brand. This tutorial **keeps the tone names** and only rewrites `mind.style.tones` so the whole map follows the brand palette.

That is not [162](./162-color-nodes-with-tones) (pick a tone on specific nodes) and not [166](./166-style-beyond-tones) (font size or borders on one node). Document default tone and shared geometry belong in [Restyle a whole mind map at the document level](./177-restyle-document-look); this page stays on palettes.

The walkthrough uses a “This week’s release check” map inside a fictional internal tool called Blue Harbor. Status nodes already carry tone names; the fill colours should become Blue Harbor teal, without baking raw colours onto every node.

<script setup>
import startMap from '../../assets/178-before.en.json?url'
import resultMap from '../../assets/178-after.en.json?url'
</script>

![Release check before the brand palette](../../assets/178-before.en.png)

## What you will make

1. See when to retheme the palette instead of renaming tones
2. Use deep merge so you only override the colour fields you need
3. Keep setting `tone` on nodes; the map picks up brand colours after open
4. Run a small embeddable example (or download the branded JSON)

Download before / after here:

- Before (default palette): <a :href="startMap" download="release-check.json">release-check.json</a>
- After (Blue Harbor palette): <a :href="resultMap" download="release-check-branded.json">release-check-branded.json</a>

## What you need

- A jsMind 2.x map whose nodes already use `tone` (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x (for the example or PNG export)
- A Chromium-based browser when exporting a PNG
- A local static server to open the web example (ESM + `fetch` need http)

## The problem

In the starting map:

| Node | Tone name | Default colour (built-in `default`) |
| --- | --- | --- |
| Root / children without their own tone | `primary` (document default) | `#428bca` blue |
| Passed | `success` | `#5cb85c` green |
| Needs confirm | `warning` | `#f0ad4e` orange |
| Blockers | `danger` | `#d9534f` red |
| Note | `info` | `#5dc0de` cyan |

Blue Harbor’s primary is teal `#0f766e`. Writing that into every node’s `background` means another full pass whenever the brand or preset changes. The durable approach is: **keep tone names, change the palette**.

## Keep the names; change the palette

Put brand overrides in document-level `style.tones`. Each tone is a `fillColor` / `textColor` / `borderColor` / `lineColor` set:

```json
{
  "style": {
    "theme": "default",
    "defaultTone": "primary",
    "background": "#f4faf9",
    "tones": {
      "primary": {
        "fillColor": "#0f766e",
        "textColor": "#ffffff",
        "borderColor": "#115e59",
        "lineColor": "#2dd4bf"
      },
      "success": {
        "fillColor": "#047857",
        "textColor": "#ffffff",
        "borderColor": "#065f46",
        "lineColor": "#34d399"
      },
      "warning": {
        "fillColor": "#c2410c",
        "textColor": "#ffffff",
        "borderColor": "#9a3412",
        "lineColor": "#fb923c"
      },
      "danger": {
        "fillColor": "#b91c1c",
        "textColor": "#ffffff",
        "borderColor": "#991b1b",
        "lineColor": "#f87171"
      },
      "info": {
        "fillColor": "#0369a1",
        "textColor": "#ffffff",
        "borderColor": "#075985",
        "lineColor": "#38bdf8"
      }
    }
  }
}
```

You may override a single field. Resolution **deep-merges**: overriding only `tones.primary.fillColor` keeps that tone’s `textColor` / `borderColor` / `lineColor` from the built-in preset.

Do not invent new tone names, and do not expect a public `registerTheme`—the supported path is overriding built-in `default`.

CLI `mind set-style` currently writes **only** `--default-tone`, not `tones`. Persist by editing JSON `style`, or assign `mind.style` in library code.

## What deep merge protects you from

A shallow replace of the whole `primary` object with `{ fillColor: "…" }` alone would drop the rest of the palette if there were no deep merge, and nodes could become unreadable. `resolveJmStyle` deep-merges, so this is safe:

```js
mind.style.tones = {
  primary: { fillColor: '#0f766e' },
};
```

Only the primary fill changes; text colour and friends stay on the preset.

Nested sections must be **assigned as a whole** to raise `StyleUpdated` and repaint:

```js
// Repaints
mind.style.tones = { primary: { fillColor: '#0f766e', textColor: '#ffffff', borderColor: '#115e59', lineColor: '#2dd4bf' } };

// Mutating inside the nested object without replacing `tones` may not repaint
// mind.style.tones.primary.fillColor = '#0f766e';  // do not rely on this
```

## Keep setting tone on nodes

Nodes still use:

```
$ npx jsmind@2 node set-style release-check.json --node-id jm-… --tone success
```

You do not switch them to `--background`. Once the palette changes, every node that still uses that tone name updates together—including those that follow document `defaultTone`.

`defaultTone` stores a tone **name**, not a colour snapshot. After you change `tones`, nodes that depend on the default look up the new palette.

## Apply the brand palette in a page

This repo includes a small example: open the release-check map, then apply Blue Harbor `tones`. The core lines:

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { brandLook } from './brand-look.js';

const data = await (await fetch('./map.json')).json();
const mind = jsMind.Serializer.create('json').deserialize(data);

mind.style = {
  ...mind.style,
  ...brandLook,
  tones: brandLook.tones,
};

const jm = await jsMind.create('map');
await jm.open(mind);
attach(jm);
```

Serve it locally:

```
$ npx --yes serve tutorials/examples/178-brand-tones
```

Open the printed URL; add `?lang=en` for the English map.

## Check the result

![Release check after the brand palette](../../assets/178-after.en.png)

You should see:

- Root and default children in Blue Harbor teal, not default `#428bca`
- `success` / `warning` / `danger` / `info` still the same tone names, only recoloured
- Node JSON still says `"tone": "success"`, not hard-coded `background`

Downloads on this page:

- Before: <a :href="startMap" download="release-check.json">release-check.json</a>
- After: <a :href="resultMap" download="release-check-branded.json">release-check-branded.json</a>

## Where to go next

Next: [Reuse one custom look across maps in your app](./179-reuse-shared-look)


- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — pick tone names first
- [Style a mind map beyond tones](./166-style-beyond-tones) — per-node font / border (not palettes)
- <a href="../../../docs/en/design/theme-system.html">Theme system</a> — tones and deep merge
- <a href="../../../docs/en/reference/api/style.html">Style and theme API</a> — `JmTonePalette`
- <a href="../../../playground.html">Playground</a> — open a `.json` in the browser
