---
title: 用页面上的编辑框改导图
id: 172
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 用页面上的编辑框改导图

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

只读嵌入够浏览；要在自己的产品里改结构，目前正确做法是：**选中发生在图上，改文字和增删发生在你页面上的输入框与按钮上**。页内双击改文字不进本体，编辑界面归宿主，本篇不写它。官方拖拽移动已经可用，文末可选打开 `editing` 组，但不把拖拽当主线。

这篇做的是最小可编辑页，不是完整编辑器产品（完整小应用见后续应用类文章）。

<script setup>
import sampleMap from '../../assets/172-agenda.zh.json?url'
</script>

![周会提纲：图在左，页面上的编辑框在右](../../assets/172-agenda.zh.png)

## 你将做成什么

1. 用 `hitTarget` 知道点到了哪个节点（选中集合由库保存，用 `selectNodes` / `getSelectedNodeIds` 读写）
2. 用输入框改文字（`NodeContent.createText`）
3. 用按钮添加 / 删除子节点
4. （可选）打开 `editing` 组，在图上拖拽调整结构
5. 跑通本仓库小例子

示例导图：<a :href="sampleMap" download="standup-agenda.json">standup-agenda.json</a>

## 你需要准备什么

- 只读嵌入的基础（`create` / `open` / `attach`）
- 现代浏览器与本地静态服务器
- 清楚：没有撤销栈或页内文本编辑器。多选可以用库的 `jm.commander.selectNodes` / `getSelectedNodeIds` 读写，修饰键由你的页面自己声明，库没有默认的 Ctrl / Cmd 组合

## 要做成什么

左侧是周会提纲图，右侧是你自己的面板：显示当前选中 id、改文字、加子节点、删节点。编辑器面板的内容由你的页面保存；选中集合则可以用 `jm.commander.getSelectedNodeIds()` 读出。

## 用 hitTarget 知道点到了哪个节点

视图画在 Shadow DOM 里，点击事件会被重定向到容器，所以**不要**把 `Event` 传给 `hitTarget`，也不要只信 `event.target`。传 CSS 视口坐标（与 `clientX` / `clientY` 相同）：

```js
jm.commander.getContainer().addEventListener('click', (event) => {
  const hit = jm.commander.hitTarget({ x: event.clientX, y: event.clientY });
  if (hit.target === 'node' || hit.target === 'expander') {
    setSelected(hit.nodeId); // 你自己的函数
  } else {
    setSelected(null);
  }
});
```

`hit.target` 为 `'node'` | `'expander'` | `'background'`；前两种带 `nodeId`。

`hitPlacement` 是一个公开的查询接口：传入被拖节点的 id 和同样的坐标，它按指针命中选候选父节点（不吸附到附近的节点），返回的 `parentId`、`position`、`side` 交给 `mind.moveNode`。这个接口留给页面自己实现的拖拽手势；库自带的 `editing` 手势不用它。要自定义拖拽手势时再查交互文档。

## 用输入框改文字

`JmNodeContent` 是不可变值对象。改文字时**整段替换** `node.content`，不要改已有对象的 `.value`（那样不会触发视图更新）：

```js
const node = mind.findNodeById(selectedId);
node.content = jsMind.NodeContent.createText(textInput.value);
```

目前公开的内容类型只有文本。

## 用按钮添加或删除子节点

```js
// 添加
const created = mind.addNode(
  jsMind.NodeContent.createText('新条目'),
  { parentId: selectedId }
);

// 删除（不能删根）
if (selectedId !== mind.root.id) {
  mind.removeNode(selectedId);
}
```

`addChildNode('新条目', parentId)` 也可以，字符串会存成文本内容。需要指定相对兄弟的位置或根下的左右侧时，用 `addNode` 的 `destOptions`（含 `side: jsMind.NodeSide.Left` / `Right`，仅对根的直接子节点有意义）。

## （可选）打开 editing 组

默认 `attach(jm)` 只有浏览。要在图上拖节点改结构：

```js
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

此时：非根节点上的拖拽会移动节点；背景或根上的拖拽仍平移；双击背景仍适应窗口。拖拽时的预览由库内部完成：它按跟随指针的那份节点副本（ghost）选父节点，不按指针选；你的页面不用自己实现，也不用调 `hitPlacement`。

双击改文字不进本体，编辑界面归宿主。改文字继续走页面上的输入框。

## 可运行的例子

```bash
npx --yes serve tutorials/examples/172-host-edit
```

打开后：在图上点选 → 右侧改文字并应用 → 添加 / 删除子节点；需要时拖拽非根节点。`?lang=en` 切换英文图。

## 本篇用到的能力

- `jm.commander.hitTarget`（坐标形式）
- `jsMind.NodeContent.createText`
- `mind.addNode` / `removeNode` / `findNodeById`
- 你自己的选中状态与输入框
- 可选：`attach(..., { groups: ['viewport', 'browse', 'editing'] })`
- `hitPlacement` 只作对比提及：库自己的拖拽手势不调它，它留给页面自己实现的手势

## 接下来可以看

- [在网页里只读展示一张思维导图](./169-embed-readonly-mind-map) — 只读嵌入
- <a href="../../../docs/zh/reference/interact.html">交互</a> — `editing` 组
- <a href="../../../docs/zh/reference/node-content.html">节点内容</a>
- <a href="../../../docs/zh/reference/api/mind.html">JmMind API</a>
- <a href="../../../playground.html">Playground</a>
