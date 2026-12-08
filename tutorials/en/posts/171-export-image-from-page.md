---
title: Export a mind map image from a web page
id: 171
date: "2026-12-08"
tags:
  - How-to
---

# Export a mind map image from a web page

> Applies to jsMind 2.x (currently a preview; details may change between releases).

The roadmap on the docs page is already viewable; sometimes you also need a PNG for a slide or a chat. This page adds a host button on top of [Embed a read-only mind map](./169-embed-readonly-mind-map) and calls `jm.commands.exportImage` in the browser (the same capability as `jm.exportImage` on the instance). It is the same family of feature as the CLI’s `export image`, but the trigger is the web page, not the terminal — this page does not rehash CLI export.

No PDF, no server-side rendering. Relation edges are out of scope.

<script setup>
import sampleMap from '../../assets/171-roadmap.en.json?url'
</script>

![PNG exported from the page for this quarter’s roadmap](../../assets/171-exported.en.png)

## What you will make

1. Add a “Download PNG” button
2. Call `exportImage` and turn the returned `Blob` into a download
3. Understand size, sharpness, and common limits
4. Run the small example in this repository

Sample map: <a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>. The picture above is one export from this run.

## What you need

- An open jsMind instance (finish the read-only embed first)
- A modern browser (encoding happens in-page; no separate Chromium process)
- A local static server for the sample

## When page export is the right tool

A reader wants the current map in a weekly update or a deck and does not want to install the CLI. One host button is enough. Batch exports in CI still belong to the CLI; this page only covers **the map currently on screen**.

## Add the button and call exportImage

```js
const btn = document.getElementById('export-btn');

btn.addEventListener('click', async () => {
  const { blob, width, height } = await jm.commands.exportImage({
    scale: 2,           // also the default; sharper on high-dpi screens
    type: 'image/png',  // or image/jpeg / image/webp
    // transparent: true, // opt-in clear background (PNG/WebP); ignored for JPEG
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'roadmap.png';
  a.click();
  URL.revokeObjectURL(url);

  console.log(width, height); // pixel size = content CSS size × scale
});
```

`await jm.exportImage({...})` returns the same result. If a toolbar already holds `jm.commands`, calling the method on that object is the natural fit.

## Size, sharpness, and limits

| Point | Detail |
| --- | --- |
| Frame | Sized to **content**: smaller than the container keeps empty space; larger than the container is **not cropped** |
| `scale` | Pixel multiplier, default `2`; `1` is closer to what is on screen |
| Format | PNG is lossless; JPEG/WebP accept `quality` (0–1); PNG ignores quality |
| Transparency | `transparent: true` is opt-in; the default still fills the theme background |
| Environment | Must run in a browser with a map already `open`; throws if none is open |
| Viewport mode | Export does not depend on `viewport` / `native`; still prefer `attach` or `'native'` so people can view large maps |

Do not use the container’s `clientWidth` as the export width — that is the viewport, not the content. The library sizes the image from the content itself.

## Runnable sample

```bash
npx --yes serve tutorials/examples/171-export-image
```

Open the page and click “下载 PNG”. Add `?lang=en` for the English map.

## Capabilities used on this page

- `jm.commands.exportImage` (same as `jm.exportImage`)
- `JmExportImageOptions`: `scale` / `type` / `quality` / `transparent`
- Built on the 169 read-only embed

## What to read next

Next: [Edit a mind map from a host page](./172-edit-from-host-page)


- [Embed a read-only mind map in a web page](./169-embed-readonly-mind-map)
- <a href="../../../docs/en/reference/image-export.html">Image export</a>
- <a href="../../../docs/en/reference/api/export.html">Export API</a>
- <a href="../../../playground.html">Playground</a>
