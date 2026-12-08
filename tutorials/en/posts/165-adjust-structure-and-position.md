---
title: Adjust the structure and position of a mind map
id: 165
date: "2026-12-08"
tags:
  - How-to
---

# Adjust the structure and position of a mind map

> Applies to jsMind 2.x (currently a preview; details may change between releases).

The map already exists, but the structure is wrong: a node hangs under the wrong parent, a first-level branch sits on the wrong side, too much detail crowds the overview, and a cancelled item still needs removing. This tutorial walks through one complete **structure-fix** — each step exists because the map has a concrete problem, not because we are touring a command list.

If you have not drawn a map from scratch yet, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). This page assumes you already have an official `.json` file.

The walkthrough uses a “New product launch checklist” as the example. A planning meeting just finished, and a few places look wrong. Yours can be about something else. What you are learning is how to fix structure for real reasons, not how to copy this checklist.

This page does **not** cover relationship edges.

<script setup>
import startMap from '../../assets/165-before.en.json?url'
import resultMap from '../../assets/165-after.en.json?url'
</script>

![Launch checklist before the structure fix](../../assets/165-before.en.png)

## What you will make

On the same launch checklist, you will:

1. Move the misplaced “Support FAQ” under “Support prep”
2. Move “Support prep” to the right side, with product and marketing
3. Fold “Tech release” so the overview stays quiet
4. Remove the cancelled “Legacy compatibility notes” node

Download before / after here:

- Before: <a :href="startMap" download="launch-checklist.json">launch-checklist.json</a>
- After: <a :href="resultMap" download="launch-checklist-fixed.json">launch-checklist-fixed.json</a>

## What you need

- A finished jsMind 2.x map (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- An AI agent that can install skills (or you can run the CLI yourself)
- A Chromium-based browser on the same machine when you export a PNG

Install and run 2.x explicitly with `npx jsmind@2`. The skill writes `jsmind ...`; if `jsmind` is already on your PATH, that form works too. Prefer `npx jsmind@2` unless you know 2.x is the one being resolved.

## What is wrong on this map

Before the fix, the checklist “has everything”, but it is awkward in a go-live alignment meeting:

| Problem | What to do |
| --- | --- |
| “Support FAQ” sits under “Marketing” | Move it under “Support prep” |
| “Support prep” shares the left with “Tech release” | Move “Support prep” to the right |
| “Tech release” has too much detail for an overview | Fold it for now |
| “Legacy compatibility notes” was cancelled in the meeting | Remove it |

Copy this prompt into a conversation where the jsMind Skill is already available, and attach or point to your starting map:

```
This is our new-product launch checklist. The meeting decided:
1. “Support FAQ” should not sit under Marketing — move it under “Support prep”;
2. Put “Support prep” on the right with product and marketing;
3. Fold “Tech release” for the overview;
4. “Legacy compatibility notes” was cancelled — delete it.
When you are done, export a PNG.
```

You can also ask one step at a time. Below, each problem is shown with what the agent actually runs.

## Inspect the tree before you edit

The agent should change the map through the CLI, and should not edit the JSON by hand. After every write, use the id returned by that command, or run `context` again. Do not copy the ids from this page into your own file.

If you start from the file downloaded on this page, the ids will match this walkthrough. If you start from a map your agent generated elsewhere, the ids will differ.

```
$ npx jsmind@2 context launch-checklist.json --depth 4
style: theme=default defaultTone=primary overrides=defaultTone
root          New product launch checklist {side=center}
jm-mxe6pi67     Product prep {side=right}
jm-mxe6pju9       Feature acceptance
jm-mxe6pk8c       Copy freeze
jm-mxe6pkm9       Legacy compatibility notes
jm-mxe6pim6     Marketing {side=right}
jm-mxe6pl23       Launch announcement
jm-mxe6plha       Social assets
jm-mxe6plx1       Support FAQ
jm-mxe6pj0k     Tech release {side=left}
jm-mxe6pmb6       Canary rollout
jm-mxe6pmr5         Traffic split
jm-mxe6pn58         Rollback plan
jm-mxe6pnkl       Monitoring alerts
jm-mxe6pnz0       DB migration
jm-mxe6pjfd     Support prep {side=left}
jm-mxe6pocc       On-call roster
jm-mxe6popz       Feedback channel
```

When you already know a label, `--highlight` can locate it without reading the whole tree:

```
$ npx jsmind@2 context launch-checklist.json --highlight "Support FAQ" --highlight "Support prep"
```

## Move a node under a better parent

“Support FAQ” belongs under “Support prep”. That is a reparent — use `mind move`:

```
$ npx jsmind@2 mind move launch-checklist.json --node-id jm-mxe6plx1 --parent-id jm-mxe6pjfd
moved jm-mxe6plx1 under jm-mxe6pjfd
```

`mind move` takes the whole subtree with the node. Optional `--position` sets its index among the new parent's children; omit it to append.

Note: `move` changes parent/child relationships. It does not flip left/right. For a first-level branch that needs the other side, use `node set-side` next.

## Move a first-level branch to the other side

“Support prep” is still on the left. Product and marketing are already on the right; for go-live alignment, customer-facing prep should sit together on the right, with “Tech release” alone on the left.

```
$ npx jsmind@2 node set-side launch-checklist.json --node-id jm-mxe6pjfd --side right
set side of jm-mxe6pjfd to right
```

**The limit matters**: `--side left|right` applies **only to direct children of the root**. The root itself is always center. Deeper nodes inherit the side of their first-level branch; passing `--side` on them is a usage error. When you create a new root child, `mind add-child` can take `--side`; for an existing first-level branch, use `node set-side`.

## Fold a branch you do not need expanded yet

The overview meeting does not need traffic-split and rollback detail open. Fold “Tech release”; the detail stays in the file and can be expanded later:

```
$ npx jsmind@2 node set-folded launch-checklist.json --node-id jm-mxe6pj0k --folded true
set folded of jm-mxe6pj0k to true
```

A PNG export will not spread the folded children. To expand again, set `--folded false`.

`context` may still list nodes under a folded branch (and mark `folded`) so the agent can keep finding ids. That is separate from collapsing them on the picture.

## Remove a node you no longer need

“Legacy compatibility notes” was cancelled. Use `mind remove-node` — it removes that node and its whole subtree:

```
$ npx jsmind@2 mind remove-node launch-checklist.json --node-id jm-mxe6pkm9
removed jm-mxe6pkm9
```

Confirm the id first. Similar labels are easy to mix up; use `context --highlight` or `mind find` before you delete.

## Check the result, then export or save

```
$ npx jsmind@2 context launch-checklist.json --depth 3
style: theme=default defaultTone=primary overrides=defaultTone
root          New product launch checklist {side=center}
jm-mxe6pi67     Product prep {side=right}
jm-mxe6pju9       Feature acceptance
jm-mxe6pk8c       Copy freeze
jm-mxe6pim6     Marketing {side=right}
jm-mxe6pl23       Launch announcement
jm-mxe6plha       Social assets
jm-mxe6pj0k     Tech release {side=left folded}
jm-mxe6pjfd     Support prep {side=right}
jm-mxe6pocc       On-call roster
jm-mxe6popz       Feedback channel
jm-mxe6plx1       Support FAQ
```

All four fixes landed: FAQ under support, support on the right, tech release folded, legacy notes gone.

```
$ npx jsmind@2 validate launch-checklist.json
launch-checklist.json: valid

$ npx jsmind@2 export image launch-checklist.json launch-checklist.png
launch-checklist.png: 2400x1600 (186.3 KB)
```

![Launch checklist after the structure fix](../../assets/165-after.en.png)

Downloads on this page:

- Before: <a :href="startMap" download="launch-checklist.json">launch-checklist.json</a>
- After: <a :href="resultMap" download="launch-checklist-fixed.json">launch-checklist-fixed.json</a>

## What to read next

Next: [Style a mind map beyond tones](./166-style-beyond-tones)

- [Hand a mind map to someone else](./164-hand-a-mind-map-to-someone-else) — after the structure is right, hand over PNG / HTML / `.json`
- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — mark priorities with tones (without changing structure)
- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — create from scratch and meet `--side`
- <a href="../../../docs/en/guide/cli.html">CLI</a> — `mind move`, `node set-side`, `node set-folded`, `mind remove-node`
- <a href="../../../playground.html">Playground</a> — open a `.json` in the browser
