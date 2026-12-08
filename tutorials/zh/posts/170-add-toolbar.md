---
title: 给导图加上工具条
id: 170
date: "2026-12-08"
tags:
  - 技巧
---

# 给导图加上工具条

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

只读图已经能嵌进页面了，但有的读者更习惯点按钮：放大、缩小、适应窗口、折叠分区。这篇在[只读展示](./169-embed-readonly-mind-map)之上，用**宿主页面自己的按钮**去调用已有的 `jm.commands`。jsMind **没有**自带的一套官方工具条；按钮长什么样、放哪里，由你的产品决定。

本篇不做编辑，也不做自定义皮肤。关系边不写。

<script setup>
import sampleMap from '../../assets/170-roadmap.zh.json?url'
</script>

![带宿主工具条的本季度产品路线图](../../assets/170-roadmap.zh.png)

## 你将做成什么

1. 在只读页上方加一条简单工具条
2. 放大 / 缩小 / 适应窗口 / 平移 / 居中根节点
3. 用 API 折叠或展开一级分区（不只依赖点 expander）
4. 跑通本仓库小例子

示例导图：<a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>

## 你需要准备什么

- 先完成只读嵌入（`create` / `open` / `attach`）
- 现代浏览器与本地静态服务器
- 例子默认用 CDN 上的 `jsmind@2.3.0`

## 为什么要在页面上放工具条

触摸板和滚轮不是人人都会用。文档站、大屏投屏、第一次打开的访客，往往需要一眼能找到的「适应窗口」和「放大」。工具条是宿主 UI；jsMind 只提供命令。

## 放大、缩小、适应窗口

在头部放几个按钮，点击时读当前缩放再改：

```js
const ZOOM_STEP = 1.2;
const MIN_ZOOM = 0.1; // 与库的缩放夹紧范围一致
const MAX_ZOOM = 4;

const { scale } = jm.commands.getViewport();
jm.commands.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale * ZOOM_STEP))); // 放大
jm.commands.zoomTo(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale / ZOOM_STEP))); // 缩小
jm.commands.fitToView(); // 整图放进容器；也可 fitToView('shrink') 只缩小
```

可选：

```js
jm.commands.panBy(80, 0);          // 视口像素平移
jm.commands.centerOn(mind.root.id); // 某个节点居中，不改缩放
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

## 这些按钮如何调用 jm.commands

完整例子在 `tutorials/examples/170-toolbar/`。核心是事件委托：

```js
document.querySelector('.toolbar').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-cmd]');
  if (!btn) return;
  switch (btn.dataset.cmd) {
    case 'zoom-in': /* jm.commands.zoomTo(...) */ break;
    case 'fit': jm.commands.fitToView(); break;
    case 'fold-sections': /* 设置 child.folded */ break;
    // ...
  }
});
```

宿主持有 `jm`（或单独保存 `jm.commands` 引用），按钮只负责发命令——和键盘快捷键、菜单项是同一层。

## 可运行的例子

```bash
npx --yes serve tutorials/examples/170-toolbar
```

打开提示的地址；`?lang=en` 切换英文图。示例按钮文案是中文，接到自己的产品里再改文案即可。

## 本篇用到的能力

- `jm.commands.zoomTo` / `fitToView` / `panBy` / `centerOn` / `getViewport`
- 缩放范围 0.1–4
- 通过设置 `node.folded` 做工具条级折叠
- 建立在 169 的 `create` / `open` / `attach` 之上

## 接下来可以看

下一篇：[从网页里导出导图图片](./171-export-image-from-page)


- [在网页里只读展示一张思维导图](./169-embed-readonly-mind-map) — 工具条之下的只读底
- <a href="../../../docs/zh/reference/api/viewport.html">视口与显示命令</a>
- <a href="../../../docs/zh/reference/interact.html">交互</a>
- <a href="../../../playground.html">Playground</a>
