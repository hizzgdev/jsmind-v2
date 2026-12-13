---
title: 调整导图的结构和位置
id: 165
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 调整导图的结构和位置

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

图已经有了，但结构不对：节点挂错了父节点、一级分支左右摆放不合理、细节太多不适合一眼看完、还有过时的条目要删。这篇走完一次**改结构**的完整过程——每一步都是因为图里出现了具体问题，不是在巡视命令清单。

如果还没有从零画过图，请先看[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)。本页假定手里已经有一份官方的 `.json` 导图。

下面用一张「新产品上线清单」作例子。会上刚过完一轮，图里有几处明显别扭。你的图可以是别的主题；要学的是怎么按问题改结构，而不是抄这份清单。

<script setup>
import startMap from '../../assets/165-before.zh.json?url'
import resultMap from '../../assets/165-after.zh.json?url'
</script>

![改之前的新产品上线清单](../../assets/165-before.zh.png)

## 你将做成什么

同一份上线清单，改出这四件事：

1. 把挂错位置的「客服 FAQ」挪到「支持准备」下
2. 把「支持准备」换到右侧，和产品、营销放在一起
3. 把暂时不需要展开的「技术发布」折起来，方便总览
4. 删掉已经取消的「旧版兼容说明」

改前 / 改后可以在这里下载：

- 改前：<a :href="startMap" download="launch-checklist.json">launch-checklist.json</a>
- 改后：<a :href="resultMap" download="launch-checklist-fixed.json">launch-checklist-fixed.json</a>

## 你需要准备什么

- 一份已经做好的 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 能安装 skill 的 AI agent（也可以自己跑 CLI）
- 导出 PNG 时，同一台机器上还要有基于 Chromium 的浏览器

请明确使用 2.x，并用 `npx jsmind@2` 运行 CLI。Skill 里写的是 `jsmind ...`；如果 `jsmind` 已在 PATH 里，那种写法也可以。除非你确定当前解析到的就是 2.x，否则请优先用 `npx jsmind@2`。

## 这张图哪里不顺

改之前，这张上线清单看起来「都有」，但拿去开站前对齐会别扭：

| 问题 | 打算怎么改 |
| --- | --- |
| 「客服 FAQ」挂在「营销推广」下 | 挪到「支持准备」 |
| 「支持准备」和「技术发布」挤在左侧 | 把「支持准备」换到右侧 |
| 「技术发布」下面细节很多，总览时太吵 | 先折起来 |
| 「旧版兼容说明」会上已取消 | 删掉整支 |

把这段 prompt 交给已经启用 jsMind Skill 的对话，并附上或指向你的起始图：

```
这是新产品上线清单。会上定了几处改动：
1. 「客服 FAQ」不该在营销下面，请挪到「支持准备」；
2. 「支持准备」和产品、营销一样放右侧；
3. 总览时先把「技术发布」折起来；
4. 「旧版兼容说明」已经取消，删掉。
改完导出一张 PNG。
```

也可以一步一步说。下面按问题拆开，说明 agent 实际会做什么。

## 先看清结构，再动手

agent 应当通过 CLI 改图，不要亲手改 JSON。每次写入之后，请用命令返回的 id，或者再跑一次 `context`，不要把本页的 id 抄进自己的文件里。

如果你用的是本页下载的起始图，节点 id 可以对上这次演示；如果你用的是自己生成的图，id 会不一样。

```
$ npx jsmind@2 context launch-checklist.json --depth 4
style: theme=default defaultTone=primary overrides=defaultTone
root          新产品上线清单 {side=center}
jm-mxe6o6nz     产品准备 {side=right}
jm-mxe6odz9       功能验收
jm-mxe6oecg       文案定稿
jm-mxe6oeph       旧版兼容说明
jm-mxe6o711     营销推广 {side=right}
jm-mxe6of37       发布公告
jm-mxe6ofga       社媒素材
jm-mxe6oft6       客服FAQ
jm-mxe6o7f5     技术发布 {side=left}
jm-mxe6og6m       灰度发布
jm-mxe6ome7         流量比例
jm-mxe6omrs         回滚预案
jm-mxe6on5m       监控告警
jm-mxe6onjf       数据库迁移
jm-mxe6o7sg     支持准备 {side=left}
jm-mxe6onye       值班表
jm-mxe6ood4       反馈通道
```

已经知道标签时，也可以用 `--highlight` 定位，不必通读整棵树：

```
$ npx jsmind@2 context launch-checklist.json --highlight "客服FAQ" --highlight "支持准备"
```

## 把节点移到更合适的父节点下

「客服 FAQ」要挂到「支持准备」下面。这是换父节点，用 `mind move`：

```
$ npx jsmind@2 mind move launch-checklist.json --node-id jm-mxe6oft6 --parent-id jm-mxe6o7sg
moved jm-mxe6oft6 under jm-mxe6o7sg
```

`mind move` 会把该节点整棵子树一起带走。可选 `--position` 指定它在新父节点子节点列表里的位置；省略则接到末尾。

注意：`move` 改的是父子关系，不负责左右侧。一级分支要换边，下一步用 `node set-side`。

## 把某个一级分支换到另一侧

「支持准备」现在仍在左侧。产品、营销已经在右侧；站前对齐时，希望对外相关的准备都在右边看，「技术发布」单独留在左边。

```
$ npx jsmind@2 node set-side launch-checklist.json --node-id jm-mxe6o7sg --side right
set side of jm-mxe6o7sg to right
```

**限制写清楚**：`--side left|right` **只对根的直接子节点有效**。根本身永远在中间；更深层的节点跟着所属一级分支的侧向走，再给它们传 `--side` 会报错。新建根子节点时，`mind add-child` 也可以带 `--side`；已经存在的一级分支，用 `node set-side`。

## 把暂时不需要展开的分支折起来

总览会上不需要把灰度比例、回滚预案逐条展开。把「技术发布」折起来即可，细节仍留在文件里，以后还能展开：

```
$ npx jsmind@2 node set-folded launch-checklist.json --node-id jm-mxe6o7f5 --folded true
set folded of jm-mxe6o7f5 to true
```

导出 PNG 时，折起的分支不会把子节点铺开。需要再展开时，把 `--folded false` 设回去。

`context` 仍可能把折起分支下的节点列出来（并标上 `folded`），方便 agent 继续定位 id；这和画面上「先收起来」并不矛盾。

## 删掉多余的节点

「旧版兼容说明」会上已取消。删节点用 `mind remove-node`——会删掉该节点及其整棵子树：

```
$ npx jsmind@2 mind remove-node launch-checklist.json --node-id jm-mxe6oeph
removed jm-mxe6oeph
```

删之前请确认 id：标签相似时，先 `context --highlight` 或 `mind find`，不要误删还要留的节点。

## 看改后的图，并导出或保存

```
$ npx jsmind@2 context launch-checklist.json --depth 3
style: theme=default defaultTone=primary overrides=defaultTone
root          新产品上线清单 {side=center}
jm-mxe6o6nz     产品准备 {side=right}
jm-mxe6odz9       功能验收
jm-mxe6oecg       文案定稿
jm-mxe6o711     营销推广 {side=right}
jm-mxe6of37       发布公告
jm-mxe6ofga       社媒素材
jm-mxe6o7f5     技术发布 {side=left folded}
jm-mxe6o7sg     支持准备 {side=right}
jm-mxe6onye       值班表
jm-mxe6ood4       反馈通道
jm-mxe6oft6       客服FAQ
```

四件事都到位了：「客服 FAQ」在支持准备下，「支持准备」在右侧，「技术发布」已折叠，「旧版兼容说明」已删除。

```
$ npx jsmind@2 validate launch-checklist.json
launch-checklist.json: valid

$ npx jsmind@2 export image launch-checklist.json launch-checklist.png
launch-checklist.png: 2400x1600 (169.6 KB)
```

![改之后的新产品上线清单](../../assets/165-after.zh.png)

本页下载：

- 改前：<a :href="startMap" download="launch-checklist.json">launch-checklist.json</a>
- 改后：<a :href="resultMap" download="launch-checklist-fixed.json">launch-checklist-fixed.json</a>

## 接下来可以看

下一篇：[在色调之外调整导图外观](./166-style-beyond-tones)

- [把思维导图交给别人](./164-hand-a-mind-map-to-someone-else) — 结构改对之后，按场合交出 PNG / HTML / `.json`
- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 用色调标重点（不改结构）
- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — 从零创建并认识 `--side`
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — `mind move`、`node set-side`、`node set-folded`、`mind remove-node`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开一份 `.json` 并查看
