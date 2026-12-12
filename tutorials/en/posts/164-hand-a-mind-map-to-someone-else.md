---
title: Hand a mind map to someone else
id: 164
date: "2026-12-08"
tags:
  - How-to
---

# Hand a mind map to someone else

> Applies to jsMind 2.x (currently a preview; details may change between releases).

The map is already done. The next step is often not more structure work — it is **handing it to someone else**: drop a picture into chat, send a page that opens offline with no jsMind install, or give a colleague the editable file. This tutorial walks through one complete handoff. You do not need to redraw the map; assume you already have an official `.json` file.

If you have not drawn a map from scratch yet, start with [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). This page assumes the Skill is installed and you have drawn a map once.

The walkthrough uses a finished “Spring team outing” map as the example. Yours can be about something else. What you are learning is how to pick the right deliverable for each situation, not how to copy this outing outline.

<script setup>
import exampleMap from '../../assets/164-result.en.json?url'
import exampleHtml from '../../assets/164-result.en.html?url'
</script>

![Spring team outing mind map](../../assets/164-result.en.png)

## What you will make

One handoff may need more than one file:

- **PNG** — for chat, a doc, or slides, when the other person only needs to look
- **Offline HTML** — a single webpage they can open in a browser, with no jsMind install
- **`.json`** — the official map file, so they can keep editing

Sometimes the other person uses FreeMind. That is a separate interchange case. This page does not cover realtime collaboration.

You can download the files from this run here:

- Editable map: <a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>
- Offline page: <a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>
- The picture above is the PNG from this export

## What you need

- A finished jsMind 2.x map (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- An AI agent that can install skills (or you can run the CLI yourself)
- A Chromium-based browser on the same machine when you export a PNG

Install and run 2.x explicitly with `npx jsmind@2`. The skill writes `jsmind ...`; if `jsmind` is already on your PATH, that form works too. Prefer `npx jsmind@2` unless you know 2.x is the one being resolved.

## When you need to hand a map to someone else

The three deliverables solve three different situations — they are not three spellings of the same export:

| What they need | What you hand over | Can they edit? |
| --- | --- | --- |
| A quick look in chat or a document | PNG | No (it is only a picture) |
| Open offline, pan and zoom, without installing jsMind | Offline HTML | The page is for viewing, not for their edit workflow |
| Keep editing in jsMind | `.json` | Yes |

Decide what they will do next, then pick the file. Sending a PNG to someone who still needs to change the tree — or a `.json` to someone who only wanted a glance — makes the follow-up harder.

This page assumes the map file is called `spring-outing.json`. Your name may differ; swap it into the commands below.

## Export a PNG for chat or documents

Status updates in chat, a weekly note, or a slide usually need a picture. Tell the agent what it is for:

```
I need to post this spring outing map in the team chat. Please export it as a PNG.
```

`export` is a command group. For a picture you want `export image` (not a bare `export`):

```
$ npx jsmind@2 export image spring-outing.json spring-outing.png
spring-outing.png: 2795x1600 (262.6 KB)
```

`export image` writes a PNG next to the map. The default viewport is 1200×800 at scale 2, so a typical export is 2400×1600 pixels; if the map is wider, the image grows with it. This run came out at 2795×1600. If Chromium is not in a standard location, set `CHROME_PATH`.

PNG details (size, transparency, JPEG / WebP) are already covered in [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill). Here the point is simpler: when they only need to look, a PNG is usually enough.

![The spring outing map ready to post in chat](../../assets/164-result.en.png)

## Export offline HTML so they can open it without installing jsMind

Sometimes they need to open the map themselves and zoom around, but they have no Node.js and are not going to install jsMind. Export **one** self-contained HTML file:

```
A colleague cannot install jsMind. Please export this map as offline HTML so they can open it in a browser.
```

```
$ npx jsmind@2 export html spring-outing.json spring-outing.html --title "Spring team outing"
spring-outing.html: standalone page (87.3 KB)
```

Like `export image`, `export html` is one kind under the `export` group. It writes a **single** file: the renderer, the shell, and the map are inlined, so the page opens from a `file://` URL on a machine with no network. Writing the HTML does not start a browser.

A few practical limits:

- They get a page they can view, not a workflow for editing nodes with the CLI
- A map larger than the window scrolls; it is not cropped
- The page still carries the map JSON inside a `<script type="application/json">` block, so anything that can read the file can read the data back. For day-to-day handoff, keep “viewing” and “editing” separate — if they need to keep editing, hand over the `.json`

You can download this run’s offline page here: <a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>.

## Hand over the `.json` so they can keep editing

If they also use jsMind (or an agent that edits with the CLI), give them the official `.json`. Keep the `.json` suffix: that is the 2.x map file, not a casual side export.

```
Please prepare spring-outing.json for a colleague — they will keep editing the itinerary from it.
```

When you hand it over, say three things clearly:

1. The filename and path (having the agent print absolute paths is safer)
2. It is a jsMind 2.x map — open it with 2.x, or keep editing with the CLI / Skill
3. After they change it, they can export PNG or HTML again the same way this page shows

Once they have the `.json`, they can open it in the Playground or keep asking an agent to edit. Do not treat the PNG as the source file — a picture does not turn back into an editable tree.

This run’s map: <a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>.

## When you need to interchange with FreeMind

Sometimes the other person’s tool is FreeMind, not jsMind. The CLI has **no** FreeMind import or export command; `export` currently only offers `image` and `html`.

The library exposes a FreeMind entry point:

```js
import jsMind from 'jsmind';

const freemind = jsMind.Serializer.create('freemind');
// freemind.serialize(mind)    // map → FreeMind data
// freemind.deserialize(data)  // FreeMind data → map
```

Important: in the current 2.x preview, FreeMind read/write is **not finished yet** (calling it fails). If you truly need to work with a FreeMind user today, agree on a temporary path — for example PNG or offline HTML for viewing — and wait for FreeMind serialization before relying on a lossless round-trip. Do not assume the CLI or the current library build can already emit a `.mm` file.

When FreeMind serialization is ready, use `jsMind.Serializer.create('freemind')` from an app or script. This tutorial will not invent conversion steps that cannot run yet.

## Validate before you hand it over

Before the file leaves your machine, confirm it is a valid 2.x map. A broken `.json` only becomes someone else’s blocker.

```
Please validate spring-outing.json before we hand it over.
```

```
$ npx jsmind@2 validate spring-outing.json
spring-outing.json: valid
```

A simple order:

1. `validate` passes
2. Then, as needed, `export image`, `export html`, or send the `.json` itself

`validate` only checks; it does not change the file. If it fails, fix the map first — do not send the failing file.

## Results and downloadable examples

In this run the outing map left three artefacts (names on your machine may differ):

| File | Use |
| --- | --- |
| `spring-outing.json` | Official map you can keep editing |
| `spring-outing.png` | Chat / documents |
| `spring-outing.html` | Open offline to view |

Downloads on this page:

- <a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>
- <a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>
- PNG as shown in the article

You can keep more than one deliverable. Handing over both a PNG and a `.json` is common: the chat sees the picture; the person who will change the itinerary gets the source file.

## Next steps

Next: [Adjust the structure and position of a mind map](./165-adjust-structure-and-position)

- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — draw a map from scratch and export a PNG
- [Explain the Big Bang to a child with a mind map](./163-explain-the-big-bang-to-a-child) — a full draw-and-dress case
- <a href="../../../docs/en/guide/cli.html">CLI</a> — `export image` / `export html`, `validate`, and the rest
- <a href="../../../docs/en/reference/serialization.html">Serialization</a> — JSON / FreeMind interfaces
- <a href="../../../playground.html">Playground</a> — open a `.json` in the browser and inspect it
