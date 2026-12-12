---
title: 在自己的应用里复用同一套自定义外观
id: 179
date: "2026-12-08"
tags:
  - 技巧
---

# 在自己的应用里复用同一套自定义外观

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

知识站或文档站里往往嵌很多张导图。如果每张图各自改一遍背景和品牌色，以后换一套外观就要扫全站。这篇把文档级外观收成**一份**可复用的 `style`，打开任意一张图时套上它；改这一处，新打开的图都跟着变。

嵌入与只读浏览（`create` / `open` / `attach`）是集成的底。本篇建立在那一类能力之上，只讲外观复用。要在单个节点上改 tone 或字号，见[给指定节点上色，把重点标出来](./162-color-nodes-with-tones)与[在色调之外调整导图外观](./166-style-beyond-tones)。

下面用「蓝湾知识站」里两张不同内容的图作例子：新人入职路径、产品路线图。内容不同，外观同一份。

<script setup>
import onboardingMap from '../../assets/179-onboarding.zh.json?url'
import roadmapMap from '../../assets/179-roadmap.zh.json?url'
import sharedLook from '../../assets/179-shared-look.json?url'
</script>

![套上共享外观的新人入职路径](../../assets/179-onboarding.zh.png)

![套上同一份外观的产品路线图](../../assets/179-roadmap.zh.png)

## 你将做成什么

1. 把文档级覆盖收成一份 `sharedLook`（或 JSON 片段）
2. 在页面里打开两张不同的图时，都套上这份配置
3. 看清：需要落盘时，文档级 `style` 会跟着 JSON 保存；节点级覆盖仍然优先
4. 跑通本仓库的小例子

可下载：

- 共享外观：<a :href="sharedLook" download="shared-look.json">shared-look.json</a>
- 入职路径：<a :href="onboardingMap" download="onboarding.json">onboarding.json</a>
- 路线图：<a :href="roadmapMap" download="roadmap.json">roadmap.json</a>

## 你需要准备什么

- 至少两份 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 本地静态服务器（跑网页例子）
- 导出 PNG 时需要基于 Chromium 的浏览器

## 为什么要「一份配置，多张图共用」

两张图的内容职责不同，但站点要求：

- 同一画布底色和品牌主色
- 同一套字号 / 圆角
- 节点仍用 `primary` / `success` / `warning` 等语气名

如果把外观写进每一份 JSON 再手工同步，迟早会漂。更好的做法是：内容文件可以只带节点数据和少量节点 tone；**打开时**再套站点级 `sharedLook`。

当前只有内置预设 `default`。没有 `registerTheme`。所谓「站点主题」就是你们自己维护的一份 `JmStyle` 覆盖。

## 把覆盖收成一份可复用的 style

例如：

```js
// shared-look.js
export const sharedLook = {
  theme: 'default',
  defaultTone: 'primary',
  background: '#f4faf9',
  node: {
    radius: 8,
    padding: 12,
    fontSize: 16,
    rootFontSize: 22,
    lineHeight: 1.2,
    maxWidth: 320,
  },
  line: {
    width: 2,
    pattern: 'solid',
    curve: 'bezier',
  },
  tones: {
    primary: {
      fillColor: '#0f766e',
      textColor: '#ffffff',
      borderColor: '#115e59',
      lineColor: '#2dd4bf',
    },
    success: {
      fillColor: '#047857',
      textColor: '#ffffff',
      borderColor: '#065f46',
      lineColor: '#34d399',
    },
    warning: {
      fillColor: '#c2410c',
      textColor: '#ffffff',
      borderColor: '#9a3412',
      lineColor: '#fb923c',
    },
    info: {
      fillColor: '#0369a1',
      textColor: '#ffffff',
      borderColor: '#075985',
      lineColor: '#38bdf8',
    },
  },
};
```

这里同时包含了文档级几何（接近「整图换外观」）和品牌调色板（接近「按品牌色改语气」）。站点只需维护这一份。

## 打开导图时套上这份配置

```js
import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { sharedLook } from './shared-look.js';

async function openStyled(containerId, mapUrl) {
  const data = await (await fetch(mapUrl)).json();
  const mind = jsMind.Serializer.create('json').deserialize(data);

  // 一份声明，多张图共用
  mind.style = { ...sharedLook };

  const jm = await jsMind.create(containerId);
  await jm.open(mind);
  attach(jm); // 只读浏览：平移、缩放、折叠
  jm.commands.fitToView();
  return jm;
}

await openStyled('map-onboarding', './onboarding.zh.json');
await openStyled('map-roadmap', './roadmap.zh.json');
```

`attach` 默认带视口与浏览手势，适合只读展示。本篇不加编辑组，也不做工具条。

给整份 `mind.style` 赋值会触发 `StyleUpdated` 并重绘。嵌套分节（`tones`、`node`）若要单独更新，也请整段赋值，不要只改分节内部的字段引用。

## 需要落盘时

序列化会把当前的文档级 `style` 写进 JSON。若希望文件自己带走这套外观（例如交给 CLI 导出），在保存前保留 `mind.style` 即可。若希望内容文件保持「瘦」、外观永远由站点注入，保存前不要把站点 `sharedLook` 写进仓库里的内容 JSON——或保存后再剥掉 `style`。

两种策略都合法，选一种并在团队里固定下来即可。

## 和节点级覆盖怎么共存

回落顺序没有变：

- 颜色：`node.style.tone`（或显式颜色）> 主题里该语气的调色板
- 几何：`node.style` 显式字段 > `mind.style.node` 文档默认

所以路线图里「本季度」仍可设 `success`，「风险」仍可设 `warning`；它们吃的是共享调色板里的品牌色，而不是默认蓝绿橙。某个节点若写了自己的 `fontSize`，也不会被文档级 `node.fontSize` 盖掉。

## 可运行的例子

本仓库小例子在同一页打开两张图，共用 `shared-look.js`：

```
$ npx --yes serve tutorials/examples/179-shared-look
```

浏览器打开提示的地址；`?lang=en` 切换英文图。

## 接下来可以看

- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 节点仍用 tone 名
- [在色调之外调整导图外观](./166-style-beyond-tones) — 个别节点的额外覆盖
- <a href="../../../docs/zh/reference/api.html">API</a> — `create` / `open` / 序列化
- <a href="../../../docs/zh/reference/interact.html">交互</a> — `attach` 只读浏览
- <a href="../../../docs/zh/reference/api/style.html">样式与主题 API</a> — `JmStyle`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开 `.json`
