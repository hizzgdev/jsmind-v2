---
title: Style a mind map beyond tones
id: 166
date: "2026-12-08"
tags:
  - How-to
---

# Style a mind map beyond tones

> Applies to jsMind 2.x (currently a preview; details may change between releases).

Tones only pick a colour pair (fill + readable text on that fill). For a projector, a printout, or a map that has to sit next to existing materials, you often still need font size, borders, incoming lines, and sometimes custom colours. This tutorial makes a few motivated **node-level** appearance changes on an existing map, and shows how to take overrides back when they are wrong.

If you have not used tones yet, start with [Color specific nodes to mark what matters](./162-color-nodes-with-tones). This page only reminds you briefly: a tone is about colour, and it does **not** inherit. It does not retell 162.

Document-level look-and-feel (`mind.style`, brand palettes) is a different track and is out of scope here.

The walkthrough uses a “Client proposal review” outline. Before the meeting, the map will be projected in a conference room: the title needs to read from farther away, open items need a clear mark, and the main path should stand out. Yours can be about something else.

<script setup>
import startMap from '../../assets/166-before.en.json?url'
import resultMap from '../../assets/166-after.en.json?url'
</script>

![Client proposal review before the style pass](../../assets/166-before.en.png)

## What you will make

On top of the tones already on the map, you will:

1. Enlarge and bold the root title for projection
2. Add orange dashed borders to the open items
3. Thicken and recolour the incoming lines on the goals path
4. Use `--clear` / `--reset` to undo overrides from a false start

Download before / after here:

- Before: <a :href="startMap" download="proposal-review.json">proposal-review.json</a>
- After: <a :href="resultMap" download="proposal-review-styled.json">proposal-review-styled.json</a>

## What you need

- A finished jsMind 2.x map (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- An AI agent that can install skills (or you can run the CLI yourself)
- A Chromium-based browser on the same machine when you export a PNG

Install and run 2.x explicitly with `npx jsmind@2`.

## Why tones alone are not enough

On the starting map, “Proposal goals” is already `success` (green) and “Risks and open items” is already `warning` (orange). Children without their own tone still follow the document `primary` — a tone does **not** flow down the branch. That matches 162.

For a projected meeting, three needs remain that tones do not cover:

| Meeting need | What a tone cannot do | What to use |
| --- | --- | --- |
| Read the title from across the room | Enlarge one node’s type | `--font-size` / `--font-weight` |
| Tell open items apart from settled ones | Change only the border treatment | `--border-*` |
| Make the main discussion path obvious | Change incoming line width or colour | `--incoming.*` |

Copy this prompt into a conversation where the jsMind Skill is already available, and attach the starting map:

```
This is our client proposal review outline. We will project it in the meeting room.
On top of the existing tones, please restyle it: enlarge and bold the root title;
add orange dashed borders to the three open items; thicken the incoming lines on
“Proposal goals” and its children and make those lines green.
Export a PNG when done. If a trial override looks wrong, clear or reset it.
```

## What the agent does

The agent should change appearance with `node set-style`, and should not edit the JSON by hand. The ids below match this walkthrough’s files only; on your own map, run `context` or `mind find` first.

Tones already present on the starting map (for reference — this page does not redo them):

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r3ha --tone success
set style of jm-mxe6r3ha: {"tone":"success"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r4ob --tone warning
set style of jm-mxe6r4ob: {"tone":"warning"}
```

## Adjust the title font

The root has to read first on the big screen:

```
$ npx jsmind@2 node set-style proposal-review.json --node-id root --font-size 22 --font-weight bold
set style of root: {"fontSize":22,"fontWeight":"bold"}
```

One `set-style` can set several fields. A node’s `style` block stores only what differs from the theme; unset fields still follow the theme.

## Add borders to open items

The three open items need a “not settled yet” cue. A dashed border fits better than another tone swap — the parent is already warning orange; children can stay distinct with borders:

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r8ub --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6r8ub: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r98x --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6r98x: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r9nl --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6r9nl: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}
```

`--border-style` may be `solid`, `dashed`, or `dotted`. Colours accept ordinary CSS forms (for example `#ea580c`).

Custom `--background` / `--color` are available too, but treat them as a pair: changing only the fill can leave unreadable text (blue on blue). A tone picks fill and text together; custom colours do not auto-pair.

## Restyle incoming lines on the main path

The meeting should follow the goals path first. Incoming-line look lives on each child’s `style.incoming` (the segment toward its parent):

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r3ha --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6r3ha: {"tone":"success","incoming":{"color":"#16a34a","width":3}}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r522 --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6r522: {"incoming":{"color":"#16a34a","width":3}}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r5fq --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6r5fq: {"incoming":{"color":"#16a34a","width":3}}
```

You can also set `--incoming.pattern` (`solid` / `dashed` / `dotted`) and `--incoming.curve` (`straight` / `bezier`). This page only changes colour and width — enough for the projector case.

Note: when “Proposal goals” gains `incoming`, its existing `tone` stays in the same write result. `set-style` merges overrides; it does not replace the whole style block.

## Take overrides back with `--clear` or `--reset`

False starts are normal. Suppose “Quote and timeline” got a custom fill that steals attention on the projector, and you only want those two fields gone:

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r49s --background "#fef3c7" --color "#111827"
set style of jm-mxe6r49s: {"background":"#fef3c7","color":"#111827"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r49s --clear background,color
cleared style of jm-mxe6r49s
```

`--clear` takes a comma-separated field list, spelled the same way as on write (dotted names like `incoming.color` work). Cleared keys fall back to the theme; those overrides leave the node.

If a node is a mess and you want every node-level override gone at once, use `--reset`:

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r9nl --font-size 18 --font-weight bold --background "#fee2e2"
set style of jm-mxe6r9nl: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed","background":"#fee2e2","fontSize":18,"fontWeight":"bold"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r9nl --reset
cleared style of jm-mxe6r9nl
```

`--reset` cannot share a command with fields or `--clear`. After a reset, put back only what you still need:

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6r9nl --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6r9nl: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}
```

## Look at the result

```
$ npx jsmind@2 validate proposal-review.json
proposal-review.json: valid

$ npx jsmind@2 export image proposal-review.json proposal-review.png
proposal-review.png: 2806x1600 (253.2 KB)
```

![Client proposal review after the style pass](../../assets/166-after.en.png)

You should see:

- A larger, bold root title
- Three open items with orange dashed borders
- Thicker green incoming lines on the goals path
- No leftover custom fill on “Quote and timeline”; “Pilot store list” keeps only the border after the reset

Downloads on this page:

- Before: <a :href="startMap" download="proposal-review.json">proposal-review.json</a>
- After: <a :href="resultMap" download="proposal-review-styled.json">proposal-review-styled.json</a>

## What to read next

Next: [Generate a mind map from existing data with a script](./167-generate-mind-map-from-data)


- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — mark priorities with tones only
- [Adjust the structure and position of a mind map](./165-adjust-structure-and-position) — fix structure before polishing look
- [Hand a mind map to someone else](./164-hand-a-mind-map-to-someone-else) — hand over PNG / HTML / `.json` after the look is settled
- <a href="../../../docs/en/guide/cli.html">CLI</a> — `node set-style` fields, `--clear`, `--reset`
- <a href="../../../playground.html">Playground</a> — open a `.json` in the browser
