---
title: 按品牌色改写语气调色板
id: 178
date: "2026-12-08"
tags:
  - 技巧
---

# 按品牌色改写语气调色板

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

产品里要嵌 jsMind 时，常见麻烦是：节点已经正确用了 `primary` / `success` / `warning`，可颜色仍是库的默认蓝绿橙，和品牌色对不上。这篇**不换语气名字**，只改 `mind.style.tones` 里的调色板，让整张图跟着品牌色走。

这和 [162](./162-color-nodes-with-tones) 不同：162 是给指定节点选 tone。也和 [166](./166-style-beyond-tones) 不同：166 是给单个节点写字号或边框。整图默认语气和共用几何见[给整张导图换一套文档级外观](./177-restyle-document-look)；本篇只盯调色板。

下面用「蓝湾」内部工具里的「本周发布检查」作例子。图上的状态节点已经设好了语气名；要把填充色换成蓝湾青绿系，而不是把每个节点改成裸颜色。

<script setup>
import startMap from '../../assets/178-before.zh.json?url'
import resultMap from '../../assets/178-after.zh.json?url'
</script>

![改品牌调色板之前的本周发布检查](../../assets/178-before.zh.png)

## 你将做成什么

1. 看清：品牌色和默认语气色对不上时，该改调色板，而不是改语气名
2. 用深合并只覆盖需要的颜色字段
3. 节点继续设 `tone`，打开后整张图跟着品牌色
4. 跑一个可嵌入的小例子（或下载改后 JSON）

改前 / 改后可以在这里下载：

- 改前（默认调色板）：<a :href="startMap" download="release-check.json">release-check.json</a>
- 改后（蓝湾调色板）：<a :href="resultMap" download="release-check-branded.json">release-check-branded.json</a>

## 你需要准备什么

- 一份节点上已有 `tone` 的 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x（跑例子或导出图片时）
- 导出 PNG 时需要基于 Chromium 的浏览器
- 跑网页例子时，用本地静态服务器打开（ESM + `fetch` 需要 http）

## 要解决什么

起始图里：

| 节点 | 语气名 | 默认颜色（内置 `default`） |
| --- | --- | --- |
| 根 / 未单独设 tone 的子节点 | `primary`（文档默认） | `#428bca` 蓝 |
| 已通过 | `success` | `#5cb85c` 绿 |
| 待确认 | `warning` | `#f0ad4e` 橙 |
| 阻塞项 | `danger` | `#d9534f` 红 |
| 说明 | `info` | `#5dc0de` 青 |

蓝湾主色是青绿 `#0f766e`。如果把每个节点的 `background` 写成品牌色，以后改品牌、或换预设，都要再扫一遍节点。正确做法是：**语气名留着，只改调色板**。

## 保留语气名字，只改调色板

把品牌覆盖写进文档级 `style.tones`。每种语气是一组 `fillColor` / `textColor` / `borderColor` / `lineColor`：

```json
{
  "style": {
    "theme": "default",
    "defaultTone": "primary",
    "background": "#f4faf9",
    "tones": {
      "primary": {
        "fillColor": "#0f766e",
        "textColor": "#ffffff",
        "borderColor": "#115e59",
        "lineColor": "#2dd4bf"
      },
      "success": {
        "fillColor": "#047857",
        "textColor": "#ffffff",
        "borderColor": "#065f46",
        "lineColor": "#34d399"
      },
      "warning": {
        "fillColor": "#c2410c",
        "textColor": "#ffffff",
        "borderColor": "#9a3412",
        "lineColor": "#fb923c"
      },
      "danger": {
        "fillColor": "#b91c1c",
        "textColor": "#ffffff",
        "borderColor": "#991b1b",
        "lineColor": "#f87171"
      },
      "info": {
        "fillColor": "#0369a1",
        "textColor": "#ffffff",
        "borderColor": "#075985",
        "lineColor": "#38bdf8"
      }
    }
  }
}
```

也可以只改某一个字段。解析时是**深合并**：`tones.primary.fillColor` 单独覆盖时，同语气的 `textColor` / `borderColor` / `lineColor` 仍来自内置预设，不会整段丢掉。

不要发明新的语气名，也不要指望有 `registerTheme`——当前公开路径就是覆盖内置 `default`。

CLI 的 `mind set-style` 目前只能写 `--default-tone`，**写不了** `tones`。持久化请改 JSON 的 `style`，或在库里给 `mind.style` 赋值。

## 深合并要注意什么

错误示范是「浅替换整个 `primary`」：如果实现或手改时把整个 palette 对象换成只含 `fillColor` 的对象，又没有深合并，节点可能变成「有底无字色」之类的难读组合。jsMind 的 `resolveJmStyle` 会深合并，所以下面这样是合法且安全的：

```js
mind.style.tones = {
  primary: { fillColor: '#0f766e' },
};
```

只改了 primary 的填充；文字色等仍用预设。

嵌套分节要**整段赋值**才会上报 `StyleUpdated` 并重绘：

```js
// 会重绘
mind.style.tones = { primary: { fillColor: '#0f766e', textColor: '#ffffff', borderColor: '#115e59', lineColor: '#2dd4bf' } };

// 只改对象内部字段、不换掉 tones 引用，可能不重绘
// mind.style.tones.primary.fillColor = '#0f766e';  // 不要依赖这种写法
```

## 节点继续设 tone

节点上仍然写：

```
$ npx jsmind@2 node set-style release-check.json --node-id jm-… --tone success
```

不必改成 `--background`。调色板一换，所有仍使用该语气名的节点一起变色——包括文档 `defaultTone` 指向的那些。

`defaultTone` 存的是语气**名字**，不是颜色快照。所以先改 `tones`，再改或不改 `defaultTone`，依赖默认语气的节点都会查到新调色板。

## 在页面里套上品牌调色板

本仓库有一个小例子：打开发布检查图，再套上蓝湾 `tones`。核心几行：

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { brandLook } from './brand-look.js';

const data = await (await fetch('./map.json')).json();
const mind = jsMind.Serializer.create('json').deserialize(data);

mind.style = {
  ...mind.style,
  ...brandLook,
  tones: brandLook.tones,
};

const jm = await jsMind.create('map');
await jm.open(mind);
attach(jm);
```

本地打开（需要静态服务器）：

```
$ npx --yes serve tutorials/examples/178-brand-tones
```

浏览器访问提示的地址；加 `?lang=en` 可切换英文图。

## 看结果

![改品牌调色板之后的本周发布检查](../../assets/178-after.zh.png)

改后可以核对到：

- 根节点和默认子节点是蓝湾青绿，不再是默认 `#428bca`
- `success` / `warning` / `danger` / `info` 仍是原来的语气名，只是颜色换成品牌系
- 节点 JSON 里没有写死 `background`，仍是 `"tone": "success"` 这种写法

本页下载：

- 改前：<a :href="startMap" download="release-check.json">release-check.json</a>
- 改后：<a :href="resultMap" download="release-check-branded.json">release-check-branded.json</a>

## 接下来可以看

下一篇：[在自己的应用里复用同一套自定义外观](./179-reuse-shared-look)


- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 先选对语气名
- [在色调之外调整导图外观](./166-style-beyond-tones) — 单个节点的字号 / 边框（不是调色板）
- <a href="../../../docs/zh/design/theme-system.html">主题系统</a> — tone 与深合并
- <a href="../../../docs/zh/reference/api/style.html">样式与主题 API</a> — `JmTonePalette`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开 `.json`
