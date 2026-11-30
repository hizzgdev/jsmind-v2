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
import exampleMap from '../../assets/163-result.json?url';
</script>

You want to explain the Big Bang to a child, and put the mind map into your slides. This page is a complete example of that process: you tell an agent the idea, then keep revising the same map in one conversation until it is ready to export.

If you have not installed the Skill, or have not drawn a map from scratch yet, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). This page does not repeat those steps, and it does not reuse the weekend outing map from that tutorial — this map starts from scratch.

Colouring is one step in this process, not a lesson of its own. If you want more on marking what matters with colour, see [Color specific nodes to mark what matters](./162-color-nodes-with-tones).

The same prompts may come back with a different tree or different colours; that is expected. This page is one real run, not a standard answer. Steps 2 to 5 below keep editing the same map — they do not start over each time.

![Four versions of the same map, from the first draft to the finished slide](../../assets/163-steps.gif)

## 1. Start with a first draft

Copy this prompt into a conversation where the jsMind Skill is already available:

```
I'd like to explain the Big Bang to a child. Could you use jsMind to make a mind map that helps me tell this clearly? Organize it around questions a child might ask — what it is, roughly how it happened, how we know, and some easy misunderstandings. Please keep the language simple.
```

![The first draft, organized around questions a child might ask](../../assets/163-v1.png)

Once you have a draft, you can start revising. In this run, the first version already follows those questions: what it is, roughly how it happened, how we know, and some easy mix-ups. For a real talk, though, the content often still feels a bit thin.

## 2. Add more of what a child might ask

Stay in the same conversation, and point the agent at the map it just made:

```
I've had a look, and this still feels a bit thin for a real talk. Please add more of what a child might also ask, so the map is a bit more complete.
```

![The same map after adding more questions a child might ask](../../assets/163-v2.png)

Do not prescribe the tree. In this run, the four branches stayed, and a few more child-sized points appeared under them — for example, that it happened everywhere, that we live in this universe too, that it started long before the dinosaurs, and that nobody was there to see it. The map is fuller now, but some of the wording is still a bit hard to say out loud to a child.

## 3. Make the wording easier to say

```
The wording is still a bit hard for a child. Please rewrite the node text so it is simpler, easier to say out loud, and easier for a child to understand.
```

![The same map after the node text was rewritten in simpler words](../../assets/163-v3.png)

The ideas are the same, but the sentences are shorter and easier to speak. In this run, "Space itself started stretching" became "Space started getting bigger by itself", and several other labels were smoothed out the same way. Next, make the map friendlier for children, and easier to remember on a slide.

## 4. Mark what matters with color, and add a few emoji

```
Please adjust it a bit more for children: use color to mark what matters, and you can add a few emoji in the text, so the map feels friendlier and easier to remember.
```

![The finished map, with color on a few key nodes and a small number of emoji](../../assets/163-result.png)

The same prompt may come back with different colours; that is expected. This run marked three places, and left the rest alone:

- The topic, "The Big Bang", is `primary` (blue), so the title stands out on a slide.
- "How do we know?" is `info` (light blue), as a reminder that this is not just a story.
- "Easy mix-ups" is `warning` (orange), so you slow down on the parts that are easy to get wrong.

In the docs, `default` is white; `primary` is blue. A tone applies only to the node that was changed — it does not flow down the branch, so the children under those three nodes stay white. A few emoji were added on those same nodes only, so the map stays easy to read.

The wording is ready, and the picture is easier to use in a talk. To put it into your slides, export a PNG.

## 5. Export a PNG for your slides

```
Please export this map as a PNG — I want to put it into my slides.
```

The picture above is that export. You can also keep the `.json` file, so you can open the map again later or keep revising it. The agent may write these files in the working directory, or it may choose different names and tell you where they are. You can download this run's finished example here: <a :href="exampleMap" download="big-bang.json">big-bang.json</a>.

## Next steps

- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — install the Skill and draw a map from scratch
- [Color specific nodes to mark what matters](./162-color-nodes-with-tones) — more on colouring individual nodes
- [Skill](https://hizzgdev.github.io/jsmind-v2/docs/en/guide/skill) — more on installing and using the skill
- [CLI](https://hizzgdev.github.io/jsmind-v2/docs/en/guide/cli) — every command and flag
- [Playground](https://hizzgdev.github.io/jsmind-v2/playground.html) — open a map in the browser and edit it
