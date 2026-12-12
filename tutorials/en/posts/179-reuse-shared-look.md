---
title: Reuse one custom look across maps in your app
id: 179
date: "2026-12-08"
tags:
  - How-to
---

# Reuse one custom look across maps in your app

> Applies to jsMind 2.x (currently a preview; details may change between releases).

A knowledge site or docs portal often embeds many maps. If each file restyles its own background and brand colours, the next visual refresh means touching every page. This tutorial folds the document-level look into **one** reusable `style` and applies it whenever a map opens; change that one place, and newly opened maps follow.

Embedding and read-only browsing (`create` / `open` / `attach`) are the integration base. This page builds on that track and only covers look reuse. For a tone or a font size on a single node, see [Color specific nodes to mark what matters](./162-color-nodes-with-tones) and [Style a mind map beyond tones](./166-style-beyond-tones).

The walkthrough uses two different maps on a fictional “Blue Harbor knowledge site”: a new-hire path and a product roadmap. Different content, one shared look.

<script setup>
import onboardingMap from '../../assets/179-onboarding.en.json?url'
import roadmapMap from '../../assets/179-roadmap.en.json?url'
import sharedLook from '../../assets/179-shared-look.json?url'
</script>

![New-hire path with the shared look](../../assets/179-onboarding.en.png)

![Product roadmap with the same shared look](../../assets/179-roadmap.en.png)

## What you will make

1. Collect document-level overrides into one `sharedLook` (or JSON fragment)
2. Apply that declaration when opening two different maps on a page
3. See that document `style` can persist in JSON when you need it, while node overrides still win
4. Run the small example in this repo

Downloads:

- Shared look: <a :href="sharedLook" download="shared-look.json">shared-look.json</a>
- New-hire path: <a :href="onboardingMap" download="onboarding.json">onboarding.json</a>
- Roadmap: <a :href="roadmapMap" download="roadmap.json">roadmap.json</a>

## What you need

- At least two jsMind 2.x maps (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- A local static server (for the web example)
- A Chromium-based browser when exporting a PNG

## Why one shared configuration

The two maps serve different jobs, but the site still wants:

- The same canvas background and brand primary
- The same shared type size / corner radius
- Nodes that keep using `primary` / `success` / `warning` names

Baking the look into every JSON and syncing by hand will drift. Prefer content files that carry structure and a few node tones, then **apply** a site-level `sharedLook` at open time.

Only the built-in preset `default` exists. There is no `registerTheme`. A “site theme” is simply a `JmStyle` override you maintain yourself.

## Fold the overrides into one reusable style

For example:

```js
// shared-look.js
export const sharedLook = {
  theme: 'default',
  defaultTone: 'primary',
  background: '#f4faf9',
  node: {
    radius: 8,
    padding: 12,
    fontSize: 16,
    rootFontSize: 22,
    lineHeight: 1.2,
    maxWidth: 320,
  },
  line: {
    width: 2,
    pattern: 'solid',
    curve: 'bezier',
  },
  tones: {
    primary: {
      fillColor: '#0f766e',
      textColor: '#ffffff',
      borderColor: '#115e59',
      lineColor: '#2dd4bf',
    },
    success: {
      fillColor: '#047857',
      textColor: '#ffffff',
      borderColor: '#065f46',
      lineColor: '#34d399',
    },
    warning: {
      fillColor: '#c2410c',
      textColor: '#ffffff',
      borderColor: '#9a3412',
      lineColor: '#fb923c',
    },
    info: {
      fillColor: '#0369a1',
      textColor: '#ffffff',
      borderColor: '#075985',
      lineColor: '#38bdf8',
    },
  },
};
```

This combines document-level geometry (the whole-map restyle topic) and a brand palette (the tone-retheme topic). The site maintains one file.

## Apply it when a map opens

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { sharedLook } from './shared-look.js';

async function openStyled(containerId, mapUrl) {
  const data = await (await fetch(mapUrl)).json();
  const mind = jsMind.Serializer.create('json').deserialize(data);

  // One declaration shared by every map on the page
  mind.style = { ...sharedLook };

  const jm = await jsMind.create(containerId);
  await jm.open(mind);
  attach(jm); // read-only browse: pan, zoom, fold
  jm.commands.fitToView();
  return jm;
}

await openStyled('map-onboarding', './onboarding.en.json');
await openStyled('map-roadmap', './roadmap.en.json');
```

`attach` defaults to viewport + browse gestures, which fits read-only display. This page does not add the editing group or a toolbar.

Assigning the whole `mind.style` raises `StyleUpdated` and repaints. If you update nested sections (`tones`, `node`) later, assign the section as a whole; do not rely on mutating fields inside the nested object.

## When you need the look on disk

Serialisation writes the current document `style` into the JSON. If the file should carry the look (for example for CLI image export), keep `mind.style` before save. If content files should stay thin and the site always injects the look, strip `style` before committing—or never assign the site look onto maps you persist in the content repo.

Either strategy is fine; pick one and keep it consistent.

## How this coexists with node overrides

The fallback order does not change:

- Colour: `node.style.tone` (or explicit colours) > palette for that tone in the theme
- Geometry: explicit `node.style` fields > `mind.style.node` document defaults

So the roadmap can still mark “This quarter” as `success` and “Risks” as `warning`; they pick brand colours from the shared palette, not the library defaults. A node with its own `fontSize` is not overwritten by document `node.fontSize`.

## Runnable example

The small example opens both maps on one page and shares `shared-look.js`:

```
$ npx --yes serve tutorials/examples/179-shared-look
```

Open the printed URL; add `?lang=en` for English maps.

## Where to go next

- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — nodes still use tone names
- [Style a mind map beyond tones](./166-style-beyond-tones) — extra overrides on individual nodes
- <a href="../../../docs/en/reference/api.html">API</a> — `create` / `open` / serialisation
- <a href="../../../docs/en/reference/interact.html">Interact</a> — `attach` for read-only browse
- <a href="../../../docs/en/reference/api/style.html">Style and theme API</a> — `JmStyle`
- <a href="../../../playground.html">Playground</a> — open a `.json` in the browser
