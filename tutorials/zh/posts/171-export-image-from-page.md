---
title: 从网页里导出导图图片
id: 171
date: "2026-12-08"
tags:
  - 技巧
---

# 从网页里导出导图图片

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

文档页上的路线图已经能看了；有时还要把当前画面存成 PNG，丢进幻灯片或聊天。这篇在[只读嵌入](./169-embed-readonly-mind-map)之上加一个宿主按钮，调用浏览器里的 `jm.commands.exportImage`（与实例上的 `jm.exportImage` 是同一能力）。这和 CLI 的 `export image` 同类，但触发方是网页，不是终端——本篇不把 CLI 导出再讲一遍。

不做 PDF，也不做服务端出图。关系边不写。

<script setup>
import sampleMap from '../../assets/171-roadmap.zh.json?url'
</script>

![从页面导出的本季度产品路线图 PNG](../../assets/171-exported.zh.png)

## 你将做成什么

1. 在页面上放「下载 PNG」按钮
2. 调用 `exportImage`，用返回的 `Blob` 触发下载
3. 弄清尺寸、清晰度与常见限制
4. 跑通本仓库小例子

示例导图：<a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>。上面的图就是一次导出结果。

## 你需要准备什么

- 已打开的 jsMind 实例（先完成只读嵌入）
- 现代浏览器（出图在浏览器里完成，不另起 Chromium 进程）
- 本地静态服务器跑例子

## 什么时候需要从页面导出

读者要把当前图贴进周报或幻灯片，又不想装 CLI。宿主给一个按钮即可。若图是在 CI 里批量出的，仍更适合 CLI；本篇只覆盖**当前页上正在展示的那一张**。

## 加上导出按钮并调用 exportImage

```js
const btn = document.getElementById('export-btn');

btn.addEventListener('click', async () => {
  const { blob, width, height } = await jm.commands.exportImage({
    scale: 2,           // 默认也是 2；高分屏更清晰
    type: 'image/png',  // 也可 image/jpeg / image/webp
    // transparent: true, // 可选：透明底（PNG/WebP）；JPEG 会忽略
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'roadmap.png';
  a.click();
  URL.revokeObjectURL(url);

  console.log(width, height); // 像素尺寸 = 内容 CSS 尺寸 × scale
});
```

也可以写 `await jm.exportImage({...})`，结果相同。工具条、快捷键若已经握着 `jm.commands`，用命令对象上的方法更顺手。

## 尺寸、清晰度与限制

| 点 | 说明 |
| --- | --- |
| 画幅 | 按**内容自身尺寸**出图：比容器小则留下空白；比容器大则**不裁切** |
| `scale` | 像素倍率，默认 `2`；`1` 接近屏幕所见 |
| 格式 | PNG 无损；JPEG/WebP 可设 `quality`（0–1），PNG 忽略 quality |
| 透明底 | `transparent: true` 为可选项；默认仍填主题背景色 |
| 环境 | 必须在浏览器里、且已 `open` 一张图；未打开时抛错 |
| 与视口模式 | 导出不依赖 `viewport` / `native`；大图仍建议 `attach` 或 `'native'` 以便查看 |

不要用容器的 `clientWidth` 当作导出宽度——那是视口，不是内容。库会自己按内容尺寸出图。

## 可运行的例子

```bash
npx --yes serve tutorials/examples/171-export-image
```

打开后点「下载 PNG」。`?lang=en` 切换英文图。

## 本篇用到的能力

- `jm.commands.exportImage`（等同 `jm.exportImage`）
- `JmExportImageOptions`：`scale` / `type` / `quality` / `transparent`
- 建立在 169 的只读嵌入之上

## 接下来可以看

下一篇：[用页面上的编辑框改导图](./172-edit-from-host-page)


- [在网页里只读展示一张思维导图](./169-embed-readonly-mind-map)
- <a href="../../../docs/zh/reference/image-export.html">图片导出</a>
- <a href="../../../docs/zh/reference/api/export.html">导出 API</a>
- <a href="../../../playground.html">Playground</a>
