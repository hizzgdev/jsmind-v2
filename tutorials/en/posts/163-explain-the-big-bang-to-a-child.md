---
title: Explain the Big Bang to a child with a mind map
id: 163
date: "2026-11-30"
tags:
  - Case
---

# Explain the Big Bang to a child with a mind map

> Applies to jsMind 2.x (currently a preview; details may change between releases).

<script setup>
import exampleMap from '../../assets/163-example.json?url';
</script>

This is a complete example: you tell an agent an idea, and it draws a mind map and exports a picture. If you have not installed the Skill, or have not drawn a map from scratch yet, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). This page does not repeat those steps, and it does not reuse the weekend outing map from that tutorial — this map starts from scratch.

Colouring nodes is not the main line here. If you later want to mark what matters with colour, see [Color specific nodes to mark what matters](./162-color-nodes-with-tones).

## Ask the agent to draw the map

Copy this prompt into a conversation where the jsMind Skill is already available:

```
I'd like to explain the Big Bang to a child. Could you use jsMind to make a mind map that helps me tell this clearly? Organize it around questions a child might ask — what it is, roughly how it happened, how we know, and some easy misunderstandings. Please keep the language simple, and export a PNG.
```

The same prompt may come back with a different tree; that is expected. This page is one real run, not a standard answer. Use it as an illustration when you tell the story, not as the only correct map.

## Look at the result

![A mind map that explains the Big Bang through questions a child might ask](../../assets/163-result.png)

The picture above comes from one real run of the prompt. The four branches follow the questions in that prompt: what it is, roughly how it happened, how we know, and some easy mix-ups.

The wording is simple enough to say out loud to a child. The Big Bang is the start of our universe, a very long time ago, when space itself started stretching. At first everything was very hot and tightly packed; then space stretched and cooled. Later came atoms, stars, and galaxies, and the universe is still getting bigger. We know this in part because galaxies are drifting farther apart, and a faint leftover glow is still here. Two easy mix-ups are worth flagging: it is not a firework in empty space, and the Sun came much later. What came "before" is still unclear.

## What the agent does

You do not need to run the commands yourself, and you should not copy the node ids from this page. The agent should build the map through the jsMind CLI, and should not edit the JSON by hand. The picture and download on this page come from one real run of the prompt above. They illustrate the flow; they are not the required answer.

These are the commands the agent used in this run, only to show what it did — not for you to type them yourself. `--side` is used only when adding a child of the root, to place a first-level branch on the left or the right.

```
$ npx jsmind@2 create big-bang.json --title "The Big Bang"
created big-bang.json (root node id root)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "What is it?" --side right
added node (id jm-mx2zmo8q) under root (side=right)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "How did it happen?" --side right
added node (id jm-mx2zmo9v) under root (side=right)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "How do we know?" --side left
added node (id jm-mx2zmobe) under root (side=left)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "Easy mix-ups" --side left
added node (id jm-mx2zmocm) under root (side=left)

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "The start of our universe"
added node (id jm-mx2zmodu) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "A very long time ago"
added node (id jm-mx2zmof1) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "Space itself started stretching"
added node (id jm-mx2zmoga) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "Very hot and tightly packed at first"
added node (id jm-mx2zmohj) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "Then space stretched and cooled"
added node (id jm-mx2zmoio) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "Later, atoms, stars, and galaxies"
added node (id jm-mx2zmojw) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "It is still getting bigger"
added node (id jm-mx2zmol5) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmobe --text "Galaxies are drifting farther apart"
added node (id jm-mx2zmoml) under jm-mx2zmobe

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmobe --text "A faint leftover glow is still here"
added node (id jm-mx2zmonv) under jm-mx2zmobe

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text "Not a firework in empty space"
added node (id jm-mx2zmooy) under jm-mx2zmocm

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text "The Sun came much later"
added node (id jm-mx2zmoq4) under jm-mx2zmocm

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text 'What came "before" is still unclear'
added node (id jm-mx2zmor5) under jm-mx2zmocm

$ npx jsmind@2 export image big-bang.json big-bang.png
big-bang.png: 2717x1600 (237.5 KB)
```

The agent may write `big-bang.json` in the working directory and export a PNG, or it may choose different names and tell you where the files are. You can also download this run's example here: <a :href="exampleMap" download="big-bang.json">big-bang.json</a>.

## Next steps

- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — install the Skill and draw a map from scratch
- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — if you want to colour nodes to mark what matters
- [Skill](https://hizzgdev.github.io/jsmind-v2/docs/en/guide/skill) — more on installing and using the skill
- [CLI](https://hizzgdev.github.io/jsmind-v2/docs/en/guide/cli) — every command and flag
- [Playground](https://hizzgdev.github.io/jsmind-v2/playground.html) — open a map in the browser and edit it
