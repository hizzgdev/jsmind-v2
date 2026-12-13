---
title: 在网页里只读展示一张思维导图
id: 169
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 在网页里只读展示一张思维导图

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

要把一张已经画好的导图嵌进自己的文档站、Wiki 或产品页：读者能看、能平移缩放、能折叠，但不能改内容。这一页只做这一件事。

如果你还在用 Agent 或 CLI 画图，可以先看[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)或[用脚本从已有数据生成思维导图](./167-generate-mind-map-from-data)。本篇从**已有的官方 `.json`** 出发，讲怎么嵌进网页。

下面用「产品文档站嵌本季度路线图」作例子。图可以换成你们自己的；学的是嵌入步骤，不是抄这张路线图。

本篇不加工具条、导出按钮或编辑框。

<script setup>
import sampleMap from '../../assets/169-roadmap.zh.json?url'
</script>

![嵌在页面里的本季度产品路线图](../../assets/169-roadmap.zh.png)

## 你将做成什么

1. 用 ESM 引入 jsMind 和 `jsmind/interact`
2. 创建实例，打开一份官方 JSON
3. `attach()` 之后可以平移、缩放、折叠（含触摸）
4. 保持只读：不要打开 `editing` 组
5. 跑通本仓库里的小例子

示例导图可下载：<a :href="sampleMap" download="quarter-roadmap.json">quarter-roadmap.json</a>

## 你需要准备什么

- 一份 jsMind 2.x 官方格式的 `.json`（`format: "jsmind_v2"`）
- 现代浏览器
- 本地静态服务器（ESM + `fetch` 需要 http；不要直接用 `file://` 打开）
- 例子默认从 jsDelivr 拉 `jsmind@2.3.0`；也可改成自己的 `node_modules` 路径

## 要做成什么

产品文档页中间有一张路线图：读者滚轮缩放、拖动画布、点展开器（expander）折叠分区。页面上**没有**改文字或拖节点的入口——那是只读展示。

## 引入 jsMind（以 ESM 为主）

推荐 ESM。小例子用 import map 指向 CDN：

```html
<script type="importmap">
{
  "imports": {
    "jsmind": "https://cdn.jsdelivr.net/npm/jsmind@2.3.0/dist/jsmind.js",
    "jsmind/interact": "https://cdn.jsdelivr.net/npm/jsmind@2.3.0/dist/jsmind.interact.js"
  }
}
</script>
<script type="module" src="./main.js"></script>
```

在打包器项目里则是：

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
```

经典脚本也可以：先加载 `jsmind.umd.js`，再加载 `jsmind.interact.umd.js`，然后用全局 `jsMind` 和 `jsMind.interact.attach(jm)`。本篇例子只演示 ESM。

安装包时请显式装 2.x：

```bash
npm i jsmind@2
```

## 创建实例并打开 JSON

页面上放一个容器，例如 `<div id="map"></div>`，并给它明确高度。然后：

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const data = await (await fetch('./map.json')).json();
const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

const jm = await jsMind.create('map');
await jm.open(mind);
```

要点：

- `jsMind.create` 接受元素 id 或 `HTMLElement`，返回 `Promise`
- `Serializer.create('json')` 读的是官方 `format: "jsmind_v2"`；校验失败会抛错，不会留下半开的图
- `open` 会换掉当前展示；没有打开的图时 `jm.mind` 为 `null`

默认 `viewportMode` 是 `'viewport'`：库用 transform 管平移缩放，浏览器自己的滚动条不再负责移动这张图。若改成 `{ view: { viewportMode: 'native' } }`，则走原生滚动，且五条视口命令会抛错。只读嵌入请用默认 `'viewport'`，再配上 `attach()`。

## attach 之后可以平移、缩放、折叠

```js
const ui = attach(jm);
await jm.commander.fitToView();
```

`attach(jm)` 的默认 `groups` 是 `['viewport', 'browse']`：

| 组 | 做什么 |
| --- | --- |
| `viewport` | 滚轮缩放、拖背景/节点平移、双击背景适应窗口；触摸上一指拖、双指捏合同样可用 |
| `browse` | 点 expander 切换该节点的 `folded` |

不要在这篇打开 `editing`：默认列表里本来就没有它。需要拖拽改结构时，再在后续文章里显式加上。

页面拆掉实例时，调用返回句柄上的 `ui.detach()`，避免监听器留在已销毁的容器上。同一容器再次 `attach` 会替换旧会话，不会叠两套监听。

## 这是只读的

只读靠两件事：

1. 不要调用改模型的 API（`addNode`、`removeNode`、改 `content` 等）
2. `attach` 时不要加入 `editing` 组

读者仍可用浏览手势看大图；折叠改的是文档里的 `folded` 字段，属于浏览，不是「编辑产品」。若你自己的页面完全不想让折叠落进稍后的序列化结果，需要自己在保存策略里处理——本篇不做保存。

## 可运行的例子怎么打开

本仓库小例子在 `tutorials/examples/169-readonly-embed/`：

```bash
npx --yes serve tutorials/examples/169-readonly-embed
```

浏览器打开提示的地址；加 `?lang=en` 切换英文图。完整 `main.js` 与上面的片段一致。

## 本篇用到的能力

- `jsMind.create` / `open`
- `jsMind.Serializer.create('json')` 的 `deserialize`
- `attach()`（默认 `viewport` + `browse`，含触摸）
- `detach`（销毁页面实例时）
- `jm.commander.fitToView`
- 默认 `viewportMode: 'viewport'`（对比提一句 `'native'`）

## 接下来可以看

下一篇：[给导图加上工具条](./170-add-toolbar)


- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — 若还没有可嵌入的 `.json`
- <a href="../../../docs/zh/reference/interact.html">交互</a> — `attach` 与分组
- <a href="../../../docs/zh/reference/api/jsmind.html">JsMind API</a> — `create` / `open`
- <a href="../../../docs/zh/reference/serialization.html">序列化</a> — 官方 JSON
- <a href="../../../playground.html">Playground</a> — 在浏览器里试 `.json`
