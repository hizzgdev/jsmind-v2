---
title: 在色调之外调整导图外观
id: 166
date: "2026-12-08"
tags:
  - 技巧
---

# 在色调之外调整导图外观

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

色调只负责颜色配对（填充 + 其上的文字色）。投影、打印、或和已有材料放在一起时，往往还要改字号、边框、进入连线，有时还要用自定义颜色。这篇在一张**已有图**上做几处有理由的节点级外观调整，并演示如何收回不需要的覆盖。

如果还没做过色调，请先看[给指定节点上色，把重点标出来](./162-color-nodes-with-tones)。本页只简短提醒：色调表示颜色、且**不继承**；不会把 162 再讲一遍。

整张图的文档级外观（`mind.style`、品牌调色板）是另一条线，不在本篇范围。

下面用一张「客户方案评审」提纲作例子。会前要把图投到会议室大屏上：标题要更大，待确认项要一眼能认出来，主路径的连线要更醒目。你的图可以是别的主题。

<script setup>
import startMap from '../../assets/166-before.zh.json?url'
import resultMap from '../../assets/166-after.zh.json?url'
</script>

![改外观之前的客户方案评审](../../assets/166-before.zh.png)

## 你将做成什么

在已有色调的基础上，再做这些节点级调整：

1. 把根标题加粗、放大，方便投影
2. 给「待确认」条目加上橙色虚线边框
3. 加粗、加深「方案目标」路径的进入连线
4. 用 `--clear` / `--reset` 收回试错时多写的覆盖

改前 / 改后可以在这里下载：

- 改前：<a :href="startMap" download="proposal-review.json">proposal-review.json</a>
- 改后：<a :href="resultMap" download="proposal-review-styled.json">proposal-review-styled.json</a>

## 你需要准备什么

- 一份已经做好的 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 能安装 skill 的 AI agent（也可以自己跑 CLI）
- 导出 PNG 时，同一台机器上还要有基于 Chromium 的浏览器

请明确使用 2.x，并用 `npx jsmind@2` 运行 CLI。

## 为什么只换色调还不够

起始图里，「方案目标」已经是 `success`（绿），「风险与待确认」已经是 `warning`（橙）。子节点没有单独设色调，所以仍跟文档默认的 `primary`——色调**不会**顺着分支传下去。这一点和 162 里一样。

但投到大屏上时，还有三件色调解决不了的事：

| 场合需要 | 色调做不到的 | 用什么 |
| --- | --- | --- |
| 远处也能看清标题 | 不能单独放大某一个节点的字 | `--font-size` / `--font-weight` |
| 待确认项要和「已定」区分开 | 色调只能整块换色，不能只改边框样式 | `--border-*` |
| 主讨论路径要更醒目 | 色调不改进入连线的粗细和颜色 | `--incoming.*` |

把这段 prompt 交给已经启用 jsMind Skill 的对话，并附上起始图：

```
这是客户方案评审提纲，一会儿要投到会议室大屏。
请在现有色调基础上再调整外观：根标题加大加粗；三个待确认条目加橙色虚线边框；
「方案目标」及其子节点的进入连线加粗并改成绿色。
改完导出 PNG。如果试错了，用 clear 或 reset 收回多余覆盖。
```

## agent 实际会做什么

agent 应当通过 `node set-style` 改节点外观，不要亲手改 JSON。下面的 id 只对本次演示文件有效；你自己的文件请先 `context` 或 `mind find`。

起始图里已经有的色调（供对照，本页不再重做）：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6q9vm --tone success
set style of jm-mxe6q9vm: {"tone":"success"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qb3d --tone warning
set style of jm-mxe6qb3d: {"tone":"warning"}
```

## 调整标题的字体

根节点要在大屏上先被看见：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id root --font-size 22 --font-weight bold
set style of root: {"fontSize":22,"fontWeight":"bold"}
```

一次 `set-style` 可以写多个字段。节点上的 `style` 只记录相对主题的差异；没写的字段仍跟主题走。

## 给待确认项加边框

三个待确认条目需要「还没定」的视觉提示。虚线边框比再换一个色调更合适——父节点「风险与待确认」已经是 warning 橙，子节点继续用边框区分即可：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qf3t --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6qf3t: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qfjg --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6qfjg: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qfxd --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6qfxd: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}
```

`--border-style` 可以是 `solid` / `dashed` / `dotted`。颜色接受常见 CSS 写法（如 `#ea580c`）。

自定义 `--background` / `--color` 也可以，但要成对考虑：只改背景不改文字色，可能变成「蓝底蓝字」这类难读组合。色调会同时照顾填充和文字色；自定义颜色不会自动配对。

## 调整进入连线，让主路径更清楚

会上要先盯「方案目标」这条线。进入连线的外观写在子节点自己的 `style.incoming` 上（连向父节点的那一段）：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6q9vm --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6q9vm: {"tone":"success","incoming":{"color":"#16a34a","width":3}}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qbi7 --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6qbi7: {"incoming":{"color":"#16a34a","width":3}}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qbwf --incoming.width 3 --incoming.color "#16a34a"
set style of jm-mxe6qbwf: {"incoming":{"color":"#16a34a","width":3}}
```

还可以用 `--incoming.pattern`（`solid` / `dashed` / `dotted`）和 `--incoming.curve`（`straight` / `bezier`）。本页只改了颜色和宽度，已经够投影场合用。

注意：给「方案目标」加 `incoming` 时，原有的 `tone` 会保留在同一次写入结果里——`set-style` 是合并覆盖，不是整段替换。

## 用 `--clear` 或 `--reset` 收回不需要的覆盖

试错很常见。比如给「报价与排期」随手加了自定义底色，投屏上一看太抢戏，只想去掉这两项，其它字段若有则保留：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qaop --background "#fef3c7" --color "#111827"
set style of jm-mxe6qaop: {"background":"#fef3c7","color":"#111827"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qaop --clear background,color
cleared style of jm-mxe6qaop
```

`--clear` 后面是逗号分隔的字段名，拼写与写入时相同（`incoming.color` 这种带点的也可以）。清掉的键会回到主题默认；节点上不再保留这些覆盖。

如果某个节点被改花了，想一次性丢掉它上面**全部**节点级覆盖，用 `--reset`：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qfxd --font-size 18 --font-weight bold --background "#fee2e2"
set style of jm-mxe6qfxd: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed","background":"#fee2e2","fontSize":18,"fontWeight":"bold"}

$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qfxd --reset
cleared style of jm-mxe6qfxd
```

`--reset` 不能和字段或 `--clear` 写在同一条命令里。重置之后，需要的边框要再设一次：

```
$ npx jsmind@2 node set-style proposal-review.json --node-id jm-mxe6qfxd --border-style dashed --border-width 2 --border-color "#ea580c"
set style of jm-mxe6qfxd: {"borderColor":"#ea580c","borderWidth":2,"borderStyle":"dashed"}
```

## 看结果

```
$ npx jsmind@2 validate proposal-review.json
proposal-review.json: valid

$ npx jsmind@2 export image proposal-review.json proposal-review.png
proposal-review.png: 2400x1600 (214.1 KB)
```

![改外观之后的客户方案评审](../../assets/166-after.zh.png)

改后可以核对到：

- 根标题更大、加粗
- 三个待确认项是橙色虚线边框
- 「方案目标」路径的进入连线更粗、更绿
- 「报价与排期」上没有残留的自定义底色；「试点门店名单」在 reset 之后只留下需要的边框

本页下载：

- 改前：<a :href="startMap" download="proposal-review.json">proposal-review.json</a>
- 改后：<a :href="resultMap" download="proposal-review-styled.json">proposal-review-styled.json</a>

## 接下来可以看

下一篇：[用脚本从已有数据生成思维导图](./167-generate-mind-map-from-data)


- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 只用色调标重点
- [调整导图的结构和位置](./165-adjust-structure-and-position) — 先改结构，再谈外观
- [把思维导图交给别人](./164-hand-a-mind-map-to-someone-else) — 外观定稿后交出 PNG / HTML / `.json`
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — `node set-style` 字段、`--clear`、`--reset`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开一份 `.json` 并查看
