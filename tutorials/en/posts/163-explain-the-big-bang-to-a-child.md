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
import exampleMap from '../../assets/163-result.en.json?url';
</script>

This is a complete example. You want to explain the Big Bang to a child, and put the finished map into your slides. That job is usually not done in one pass: first you ask an agent to draw a draft, then you check whether the content is enough, then you make the wording easier to say to a child, then you dress up the whole map — color each part together with its child nodes, and add a few emoji — and finally you export a PNG. Along the way, you use jsMind to create the map, revise it, and export it.

If you have not installed the Skill, or have not drawn a map from scratch yet, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). This page does not repeat those steps, and it does not reuse the weekend outing map from that tutorial — this map starts from scratch.

To learn more about coloring nodes, see [Color specific nodes to mark what matters](./162-color-nodes-with-tones). In this article, coloring is how you make the slide look good, not the whole lesson.

The steps below are follow-ups in the same conversation. You do not need to start a new map each time. The same prompt may come back with a different tree or different colors; that is expected. This page is one real run, not a standard answer. Use it as an illustration when you tell the story, not as the only correct map.

![The full process, from the first draft to a map ready for slides](../../assets/163-steps.en.gif)

## Ask the agent for a first draft

Copy this prompt into a conversation where the jsMind Skill is already available:

```
I'd like to explain the Big Bang to a child. Could you use jsMind to make a mind map that helps me tell this clearly? Organize it around questions a child might ask — what it is, roughly how it happened, how we know, and some easy misunderstandings. Please keep the language simple.
```

Once you have a first draft, follow up and give the whole map a clear, pleasant base color, instead of leaving the plain default white:

```
Please give the whole map a clear, pleasant base color first.
```

![A first draft of a mind map that explains the Big Bang](../../assets/163-v1.en.png)

The picture above is the first draft from this run. The four branches follow the questions in the prompt: what it is, roughly how it happened, how we know, and easy mix-ups. The Easy mix-ups branch has three children: it is not a firework in empty space, the Sun came much later, and what came "before" is still unclear.

In this run, the whole map uses the document-level `primary` tone (blue). No node has its own tone yet, and there are no emoji yet. In the document, `default` is white; `primary` is blue. A single base color makes the draft look more complete; dressing it up for the children comes later.

A first draft is enough to start revising. For a real talk with a child, though, it may still feel a bit thin: some questions are not on the map yet, and some wording can be clearer.

## Add more when the draft feels thin

Continue in the same conversation:

```
I've had a look, and this still feels a bit thin for a real talk. Please add more of what a child might also ask, so the map is a bit more complete.
```

![The mind map after more content was added](../../assets/163-v2.en.png)

In this run, six nodes were added to the same tree. For example: it happened everywhere, not just in one place; we live in this universe too; it started longer ago than the dinosaurs; nobody was there to watch it; we look at light that has traveled a very long time; and the name sounds like a bang, but it wasn't a bomb. If you run this step again, the new points may be different. This step only adds content; the base color is still the same blue.

## Make the wording easier for a child

Once the content is in place, check whether it is easy to say out loud:

```
The wording is still a bit hard for a child. Please rewrite the node text so it is simpler, easier to say out loud, and easier for a child to understand.
```

![The mind map after the wording was simplified](../../assets/163-v3.en.png)

The structure stayed the same; only the wording changed. For example, "Later, atoms, stars, and galaxies" became "Later came tiny bits, then stars and galaxies"; "It started longer ago than the dinosaurs" became "It started long before the dinosaurs"; and the line about what came before changed from "still unclear" to "still a puzzle". The colors are not refined yet, so the map is still all blue.

## Dress up the whole map for the children

The map can already be used to tell the story. Next, turn it into a picture that can go on a slide and that a child will want to look at:

```
The content is ready to tell. Please dress this map up so it can go on a slide for children: use a different color for each of the four parts, and color the child nodes in each part too, so every branch is one clear block of color. You can add a few emoji on the titles and on the most memorable points. Do not color only the main headings and leave the nodes under them all the same color.
```

![The finished map, dressed up and ready for slides](../../assets/163-result.en.png)

The same prompt may use different colors, or mark different nodes; that is expected. In this run, each branch and all of its child nodes share one color, so the four parts are easy to tell apart at a glance: the whole "What is it?" branch uses `accent` (purple); "How did it happen?" uses `success` (green); "How do we know?" uses `info` (light blue); and "Easy mix-ups" uses `warning` (orange). The root, "The Big Bang", uses `primary` (blue) and a 🌌. The four branch titles have 🪐, ✨, 🔭, and 🤔. A few more emoji sit on the most memorable points: 🌍 We live in it too; ⭐ Later came tiny bits, then stars and galaxies; 🦕 It started long before the dinosaurs; 🎆 It wasn't a firework in empty space; and ☀️ The Sun showed up much later.

Coloring only the headings is not enough. A tone does not pass down to child nodes, so every node you want in that color has to be set itself; that is how each branch becomes one clear block.

If you later want a closer look at coloring specific nodes, see [Color specific nodes to mark what matters](./162-color-nodes-with-tones).

## Export a PNG for your slides

Finally, export the map so you can put it into your slides:

```
Please export this map as a PNG — I want to put it into my slides.
```

The agent will usually give you a PNG, and it may also leave a `.json` file. You can download the final map from this run here: <a :href="exampleMap" download="big-bang.json">big-bang.json</a>. The dressed-up picture above is the PNG exported in this run.

## Next steps

Next: [Hand a mind map to someone else](./164-hand-a-mind-map-to-someone-else)

- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — install the Skill and draw a map from scratch
- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — if you want a closer look at coloring nodes
- <a href="../../../docs/en/guide/skill.html">Skill</a> — more on installing and using the skill
- <a href="../../../docs/en/guide/cli.html">CLI</a> — every command and flag
- <a href="../../../playground.html">Playground</a> — open a map in the browser and edit it
