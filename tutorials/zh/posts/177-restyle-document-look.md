---
title: 给整张导图换一套文档级外观
id: 177
date: "2026-12-08"
tags:
  - 技巧
---

# 给整张导图换一套文档级外观

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

个别节点的色调（162）和字号、边框（166）解决的是「这一处要突出」。这篇做的是另一件事：为幻灯片或内部材料，把**整张图共用**的底色、默认语气、共用字号/圆角/线条一起改好。改的是 `mind.style`，不是某个节点的 `node.style`。

当前 2.x 只有一个内置预设：`default`。没有「注册一个新主题名」的公开 API。自定义做法是在 `mind.style` 里写覆盖，系统会深合并到 `default` 上。

下面用一张「本周科学课」提纲作例子。老师已经画好了课前提纲，要放进浅色讲义页：默认白底偏硬，字号偏小，需要整图一起换一套更合适的文档外观。你的图可以是别的主题。

<script setup>
import startMap from '../../assets/177-before.zh.json?url'
import resultMap from '../../assets/177-after.zh.json?url'
</script>

![换文档外观之前的本周科学课](../../assets/177-before.zh.png)

## 你将做成什么

1. 用 CLI 换文档默认语气（`defaultTone`）
2. 在 JSON 的 `style` 里改画布背景和共用几何（字号、圆角、内边距、线条、展开器）
3. 看清：节点上已有的覆盖（例如「安全提醒」的 `warning`）仍然优先生效
4. 导出改前 / 改后 PNG

改前 / 改后可以在这里下载：

- 改前：<a :href="startMap" download="science-week.json">science-week.json</a>
- 改后：<a :href="resultMap" download="science-week-restyled.json">science-week-restyled.json</a>

## 你需要准备什么

- 一份已经做好的 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 能安装 skill 的 AI agent（也可以自己跑 CLI / 改 JSON）
- 导出 PNG 时，同一台机器上还要有基于 Chromium 的浏览器

请明确使用 2.x，并用 `npx jsmind@2` 运行 CLI。

## 为什么整张图一起改更合适

起始图里，大多数节点跟着文档级 `defaultTone=primary`（蓝）。「安全提醒」单独设了 `warning`（橙）——这是节点级覆盖，留给真正需要突出的地方。

但放进讲义时，还有几件事不该逐个节点去改：

| 场合需要 | 逐个节点改会怎样 | 写在哪里 |
| --- | --- | --- |
| 整页换成米色底 | 节点上没有「画布背景」字段 | `mind.style.background` |
| 全体字号、圆角一起放大 | 每个节点写一遍 `fontSize` 很累，也难以后统一改 | `mind.style.node` |
| 连线略粗一点 | 每条 `incoming` 写一遍不划算 | `mind.style.line` |
| 没有自己 tone 的节点换一套默认色 | 这才是 `mind set-style --default-tone` | `mind.style.defaultTone` |

把这段 prompt 交给已经启用 jsMind Skill 的对话，并附上起始图：

```
这是本周科学课提纲，要放进浅色讲义。请换一套文档级外观：
默认语气改成 info；画布背景用米色 #f5f0e6；共用字号、圆角、内边距放大一点；连线略粗。
「安全提醒」上已有的 warning 不要动。改完导出 PNG。
```

## agent 实际会做什么

agent 应当通过 CLI 能直接改的部分用 CLI；CLI 目前写不了的字段，再写进 JSON 顶层的 `style`。不要把字号写到每个节点上冒充「整图换外观」。

### 1. 先换文档默认语气

CLI 的 `mind set-style` **目前只开放** `--default-tone`：

```
$ npx jsmind@2 mind set-style science-week.json --default-tone info
set style of science-week.json: default-tone=info
```

优先级是：`node.style.tone` > `mind.style.defaultTone` > `"default"`。「安全提醒」已有 `warning`，不会被这次默认语气盖掉。

### 2. 再改背景和共用几何

画布背景、`node` / `line` / `expander` 等，CLI 暂时没有对应开关。把它们写进文件顶层的 `style`（与 `nodes`、`edges` 同级）。下面是这次演示用到的覆盖（深合并到内置 `default` 上，不必抄全量主题）：

```json
{
  "style": {
    "theme": "default",
    "defaultTone": "info",
    "background": "#f5f0e6",
    "node": {
      "radius": 10,
      "padding": 14,
      "fontSize": 18,
      "rootFontSize": 28,
      "lineHeight": 1.2,
      "borderWidth": 0,
      "maxWidth": 360
    },
    "line": {
      "width": 3,
      "pattern": "solid",
      "curve": "bezier"
    },
    "expander": {
      "size": 16,
      "radius": 8,
      "fontSize": 9,
      "lineHeight": 13,
      "borderWidth": 1
    }
  }
}
```

在库里也可以给 `mind.style` 赋值，效果相同。嵌套分节（`node`、`tones` 等）要**整段赋值**才会触发重绘；只改分节内部某个字段的引用，视图可能不会更新。

`theme` 只能是已有的内置预设名。当前只有 `"default"`；写成不存在的名字（例如 `"dark"`）会被拒绝。

### 3. 校验并导出

```
$ npx jsmind@2 validate science-week.json
science-week.json: valid

$ npx jsmind@2 export image science-week.json science-week.png
science-week.png: 2400x1600 (191.1 KB)
```

`context` 里可以看到文档级样式摘要，例如：

```
style: theme=default defaultTone=info overrides=defaultTone,background,node,line,expander
```

## 看结果

![换文档外观之后的本周科学课](../../assets/177-after.zh.png)

改后可以核对到：

- 画布是米色，不再是默认白底
- 没有自己 tone 的节点跟着 `info`，字号和圆角比改前更大
- 「安全提醒」仍是 `warning` 橙——节点级覆盖优先于文档默认语气
- 连线比改前略粗

本页下载：

- 改前：<a :href="startMap" download="science-week.json">science-week.json</a>
- 改后：<a :href="resultMap" download="science-week-restyled.json">science-week-restyled.json</a>

## 和 162 / 166 怎么分工

| 篇 | 改什么 |
| --- | --- |
| [162](./162-color-nodes-with-tones) | 给**指定节点**选 tone |
| [166](./166-style-beyond-tones) | 给**单个节点**改字号 / 边框 / 进入连线 |
| **本篇** | 改**整张图共用**的 `mind.style`（默认语气、背景、共用几何） |

需要品牌色对齐语气调色板时，是[按品牌色改写语气调色板](./178-retheme-tone-palettes)（改 `mind.style.tones`），不是把颜色写死在每个节点上。

## 接下来可以看

下一篇：[按品牌色改写语气调色板](./178-retheme-tone-palettes)


- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 节点级 tone
- [在色调之外调整导图外观](./166-style-beyond-tones) — 节点级字号 / 边框 / 连线
- <a href="../../../docs/zh/design/theme-system.html">主题系统</a> — 覆盖链与深合并
- <a href="../../../docs/zh/reference/api/style.html">样式与主题 API</a> — `JmStyle` 字段
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — `mind set-style --default-tone`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开一份 `.json` 并查看
