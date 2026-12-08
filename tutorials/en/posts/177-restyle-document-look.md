---
title: Restyle a whole mind map at the document level
id: 177
date: "2026-12-08"
tags:
  - How-to
---

# Restyle a whole mind map at the document level

> Applies to jsMind 2.x (currently a preview; details may change between releases).

Node tones ([162](./162-color-nodes-with-tones)) and per-node font size or borders ([166](./166-style-beyond-tones)) solve “make this one stand out.” This tutorial does something else: for a slide deck or an internal handout, change the **shared document look**—canvas background, default tone, shared font size / radius / lines—in one place. You edit `mind.style`, not a single `node.style`.

jsMind 2.x currently ships one built-in preset: `default`. There is no public “register a new theme name” API. Customisation is deep-merge overrides on `mind.style` on top of `default`.

The walkthrough uses a “This week’s science” outline. A teacher already drew the pre-class plan and needs to drop it into a light handout page: the default white canvas feels harsh, and the type is a bit small. The whole map should pick up one calmer document look. Yours can be about something else.

<script setup>
import startMap from '../../assets/177-before.en.json?url'
import resultMap from '../../assets/177-after.en.json?url'
</script>

![This week’s science before the document restyle](../../assets/177-before.en.png)

## What you will make

1. Change the document default tone (`defaultTone`) with the CLI
2. Set canvas background and shared geometry (font size, radius, padding, lines, expander) in the JSON `style` block
3. Confirm that an existing node override (the Safety reminder’s `warning`) still wins
4. Export before / after PNGs

Download before / after here:

- Before: <a :href="startMap" download="science-week.json">science-week.json</a>
- After: <a :href="resultMap" download="science-week-restyled.json">science-week-restyled.json</a>

## What you need

- A finished jsMind 2.x map (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- An AI agent that can install skills (or you can run the CLI / edit JSON yourself)
- A Chromium-based browser on the same machine when you export a PNG

Install and run 2.x explicitly with `npx jsmind@2`.

## Why restyle the whole map together

In the starting map, most nodes follow the document `defaultTone=primary` (blue). “Safety reminder” already has its own `warning` (orange)—that is a node-level override, kept for the one place that must stand out.

For a handout, several needs should not be solved node by node:

| What the page needs | Why not per node | Where it belongs |
| --- | --- | --- |
| A cream canvas | Nodes have no canvas-background field | `mind.style.background` |
| Larger type and rounder boxes everywhere | Writing `fontSize` on every node is tedious and hard to keep consistent | `mind.style.node` |
| Slightly thicker connectors | Writing every `incoming` is the wrong tool | `mind.style.line` |
| A new default colour for nodes without their own tone | That is what `mind set-style --default-tone` is for | `mind.style.defaultTone` |

Give a prompt like this to a chat that already has the jsMind Skill, and attach the starting map:

```
This is this week’s science outline for a light handout. Please restyle it at the document level:
switch the default tone to info; use cream background #f5f0e6; enlarge shared font size, radius, and padding a bit; thicken the lines slightly.
Keep the existing warning tone on Safety reminder. Export a PNG when done.
```

## What the agent actually does

Use the CLI for what it can write today; put the rest into the top-level JSON `style` object. Do not fake a “whole-map restyle” by writing font size onto every node.

### 1. Change the document default tone first

`mind set-style` currently exposes **only** `--default-tone`:

```
$ npx jsmind@2 mind set-style science-week.json --default-tone info
set style of science-week.json: default-tone=info
```

Precedence is `node.style.tone` > `mind.style.defaultTone` > `"default"`. Safety reminder already has `warning`, so this default does not cover it.

### 2. Then set background and shared geometry

Canvas background, `node` / `line` / `expander`, and similar fields have no CLI switches yet. Write them into the file’s top-level `style` (sibling of `nodes` and `edges`). This is the override used in the demo (deep-merged onto built-in `default`; you do not copy the full theme):

```json
{
  "style": {
    "theme": "default",
    "defaultTone": "info",
    "background": "#f5f0e6",
    "node": {
      "radius": 10,
      "padding": 14,
      "fontSize": 18,
      "rootFontSize": 28,
      "lineHeight": 1.2,
      "borderWidth": 0,
      "maxWidth": 360
    },
    "line": {
      "width": 3,
      "pattern": "solid",
      "curve": "bezier"
    },
    "expander": {
      "size": 16,
      "radius": 8,
      "fontSize": 9,
      "lineHeight": 13,
      "borderWidth": 1
    }
  }
}
```

Assigning `mind.style` in library code has the same effect. Nested sections (`node`, `tones`, …) must be **assigned as a whole** to raise a repaint; mutating a field inside a nested object may not update the view.

`theme` must name a built-in preset. Only `"default"` exists today; an unknown name such as `"dark"` is rejected.

### 3. Validate and export

```
$ npx jsmind@2 validate science-week.json
science-week.json: valid

$ npx jsmind@2 export image science-week.json science-week.png
science-week.png: 2600x1600 (200.2 KB)
```

`context` shows a short document-style summary, for example:

```
style: theme=default defaultTone=info overrides=defaultTone,background,node,line,expander
```

## Check the result

![This week’s science after the document restyle](../../assets/177-after.en.png)

You should see:

- A cream canvas instead of default white
- Nodes without their own tone following `info`, with larger type and rounder boxes
- Safety reminder still `warning` orange—node overrides beat the document default tone
- Slightly thicker connectors than before

Downloads on this page:

- Before: <a :href="startMap" download="science-week.json">science-week.json</a>
- After: <a :href="resultMap" download="science-week-restyled.json">science-week-restyled.json</a>

## How this differs from 162 / 166

| Tutorial | What it changes |
| --- | --- |
| [162](./162-color-nodes-with-tones) | Tone on **specific nodes** |
| [166](./166-style-beyond-tones) | Font size / border / incoming line on **one node** |
| **This page** | Shared `mind.style` for the **whole map** (default tone, background, shared geometry) |

Aligning tone palettes with brand colours is the next theme topic ([Retheme tone palettes to match your brand](./178-retheme-tone-palettes), `mind.style.tones`), not hard-coding colours on every node.

## Where to go next

Next: [Retheme tone palettes to match your brand](./178-retheme-tone-palettes)


- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — node-level tones
- [Style a mind map beyond tones](./166-style-beyond-tones) — node-level font / border / lines
- <a href="../../../docs/en/design/theme-system.html">Theme system</a> — override chain and deep merge
- <a href="../../../docs/en/reference/api/style.html">Style and theme API</a> — `JmStyle` fields
- <a href="../../../docs/en/guide/cli.html">CLI</a> — `mind set-style --default-tone`
- <a href="../../../playground.html">Playground</a> — open a `.json` map in the browser
