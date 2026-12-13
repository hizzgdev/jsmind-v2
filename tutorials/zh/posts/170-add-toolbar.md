---
title: 给导图加上工具条
id: 170
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 给导图加上工具条

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

只读图已经能嵌进页面了，但有的读者更习惯点按钮：放大、缩小、适应窗口、折叠分区。这一页用**你自己页面上的按钮**去调用已有的 `jm.commander`。jsMind **没有**自带的一套官方工具条；按钮长什么样、放哪里，由你的产品决定。

本篇不做编辑，也不做自定义皮肤。

<script setup>
import sampleMap from '../../assets/170-roadmap.zh.json?url'
</script>

![带工具条的本季度产品路线图](../../assets/170-roadmap.zh.png)

## 你将做成什么

1. 在只读页上方加一条简单工具条
2. 放大 / 缩小 / 适应窗口 / 平移 / 居中根节点
3. 用 API 折叠或展开一级分区，不只依赖点展开器（expander）
4. 跑通本仓库小例子

示例导图：<a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>

## 你需要准备什么

- 先完成只读嵌入（`create` / `open` / `attach`）
- 现代浏览器与本地静态服务器
- 例子默认用 CDN 上的 `jsmind@2.3.0`

## 为什么要在页面上放工具条

触摸板和滚轮不是人人都会用。文档站、大屏投屏、第一次打开的访客，往往需要一眼能找到的「适应窗口」和「放大」。工具条是你页面自己的 UI；jsMind 只提供命令。

## 放大、缩小、适应窗口

在头部放几个按钮，点击时读当前缩放再改：

```js
const ZOOM_STEP = 1.2;
const MIN_ZOOM = 0.1; // 与库的缩放夹紧范围一致
const MAX_ZOOM = 4;

const { scale } = jm.commander.getViewport();
jm.commander.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale * ZOOM_STEP))); // 放大
jm.commander.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale / ZOOM_STEP))); // 缩小
jm.commander.fitToView(); // 整图放进容器；也可 fitToView('shrink') 只缩小
```

可选：

```js
jm.commander.panBy(80, 0);          // 视口像素平移
jm.commander.centerOn(mind.root.id); // 某个节点居中，不改缩放
```

这些命令在 `viewportMode: 'native'` 下会抛错。只读嵌入请继续用默认 `'viewport'`，并保持 `attach()`。

## 用按钮展开或折叠

点 expander 已经由 `browse` 组处理。工具条还可以一次性折叠所有一级分区：

```js
for (const child of mind.root.children) {
  child.folded = true;  // 或 false 展开
}
```

赋值 `folded` 会驱动已打开视图重排；不必再 `open()` 一遍。重排后视口保持当前位置，不会自动回到画布中心。

## 这些按钮如何调用 jm.commander

完整例子在 `tutorials/examples/170-toolbar/`。核心是事件委托：

```js
document.querySelector('.toolbar').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-cmd]');
  if (!btn) return;
  switch (btn.dataset.cmd) {
    case 'zoom-in': /* jm.commander.zoomTo(...) */ break;
    case 'fit': jm.commander.fitToView(); break;
    case 'fold-sections': /* 设置 child.folded */ break;
    // ...
  }
});
```

你的页面持有 `jm`（或单独保存 `jm.commander` 引用），按钮只负责发命令——和键盘快捷键、菜单项是同一层。

## 可运行的例子

```bash
npx --yes serve tutorials/examples/170-toolbar
```

打开提示的地址；`?lang=en` 切换英文图。示例按钮文案是中文，接到自己的产品里再改文案即可。

## 本篇用到的能力

- `jm.commander.zoomTo` / `fitToView` / `panBy` / `centerOn` / `getViewport`
- 缩放范围 0.1–4
- 通过设置 `node.folded` 做工具条级折叠
- 只读嵌入用的 `create` / `open` / `attach`

## 接下来可以看

下一篇：[从网页里导出导图图片](./171-export-image-from-page)


- [在网页里只读展示一张思维导图](./169-embed-readonly-mind-map) — 只读嵌入
- <a href="../../../docs/zh/reference/api/viewport.html">视口与显示命令</a>
- <a href="../../../docs/zh/reference/interact.html">交互</a>
- <a href="../../../playground.html">Playground</a>
