---
title: 用思维导图给小朋友讲宇宙大爆炸
id: 163
date: "2026-11-30"
tags:
  - 案例
---

# 用思维导图给小朋友讲宇宙大爆炸

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

<script setup>
import exampleMap from '../../assets/163-example.json?url';
</script>

这是一篇完整的案例：你把想法告诉 agent，让它画一张思维导图，并导出图片。如果还没有安装 Skill，或还没有从零画过图，请先看[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)。本页不重复那些步骤，也不沿用那一篇里的周末出游图——这张图是从零开始的。

上色不是这篇的主线。如果以后想给节点上色、把重点标出来，可以看[给指定节点上色，把重点标出来](./162-color-nodes-with-tones)。

## 让 agent 画出这张图

把这段 prompt 复制到已经启用 jsMind Skill 的对话里：

```
我想给小朋友讲一讲宇宙大爆炸，你用 jsmind 画一个思维导图，帮我把这件事讲清楚。顺着孩子可能好奇的问题来整理就行，比如这是什么、大概怎么发生的、我们怎么知道的，以及一些容易误会的地方。请尽量用简单的话，并导出一张 PNG。
```

同样的 prompt 可能画出不一样的树，这是正常的。本页是一次真实运行的演示，不是标准答案。讲故事时可以把它当作参考，不必当成唯一正确的图。

## 看看演示结果

![用孩子可能好奇的问题来讲宇宙大爆炸的思维导图](../../assets/163-result.png)

上面这张图来自上面这段 prompt 的一次真实运行。四条主分支顺着问题展开：这是什么、大概怎么发生的、我们怎么知道的，以及一些容易误会的地方。

节点上的话都很简单，适合讲给小朋友听。宇宙大爆炸是我们宇宙的开始，发生在很久很久以前，是空间自己开始变大。一开始又热又挤，然后空间变大，也渐渐变凉；后来才有原子、星星和星系，宇宙现在还在变大。我们之所以知道，一个原因是星系正在慢慢离得更远，天空里还留着一点点余晖。还有两处容易误会：这不是在空空的地方放了个烟花，太阳是很久以后才有的。「之前」发生了什么，现在还不清楚。

## agent 实际会做什么

你不必自己去跑命令，也不要抄用本页的节点 id。agent 应当通过 jsMind CLI 来画图，不要亲手去改这份 JSON。本页的图片和下载来自上面这段 prompt 的一次真实运行，用来说明流程，并不是标准答案。

下面是这次演示里 agent 用到的命令，只用来说明它做了什么，不是要你照着输入。`--side` 只在给根节点添加子节点时使用，用来把一级分支放在左边或右边。

```
$ npx jsmind@2 create big-bang.json --title "宇宙大爆炸"
created big-bang.json (root node id root)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "这是什么？" --side right
added node (id jm-mx2zmo8q) under root (side=right)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "大概怎么发生的？" --side right
added node (id jm-mx2zmo9v) under root (side=right)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "我们怎么知道的？" --side left
added node (id jm-mx2zmobe) under root (side=left)

$ npx jsmind@2 mind add-child big-bang.json --parent-id root --text "容易误会的地方" --side left
added node (id jm-mx2zmocm) under root (side=left)

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "这是我们宇宙的开始"
added node (id jm-mx2zmodu) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "发生在很久很久以前"
added node (id jm-mx2zmof1) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo8q --text "是空间自己开始变大"
added node (id jm-mx2zmoga) under jm-mx2zmo8q

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "一开始又热又挤"
added node (id jm-mx2zmohj) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "然后空间变大，也渐渐变凉"
added node (id jm-mx2zmoio) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "后来才有原子、星星和星系"
added node (id jm-mx2zmojw) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmo9v --text "宇宙现在还在变大"
added node (id jm-mx2zmol5) under jm-mx2zmo9v

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmobe --text "星系正在慢慢离得更远"
added node (id jm-mx2zmoml) under jm-mx2zmobe

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmobe --text "天空里还留着一点点余晖"
added node (id jm-mx2zmonv) under jm-mx2zmobe

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text "不是在空空的地方放了个烟花"
added node (id jm-mx2zmooy) under jm-mx2zmocm

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text "太阳是很久以后才有的"
added node (id jm-mx2zmoq4) under jm-mx2zmocm

$ npx jsmind@2 mind add-child big-bang.json --parent-id jm-mx2zmocm --text "「之前」发生了什么，现在还不清楚"
added node (id jm-mx2zmor5) under jm-mx2zmocm

$ npx jsmind@2 export image big-bang.json big-bang.png
big-bang.png: 2560x1600 (236.6 KB)
```

agent 可能会把结果写到工作目录里的 `big-bang.json`，并再导出一张 PNG；它也可能使用别的文件名，并告诉你文件的位置。本页也可以下载这次做成的示例：<a :href="exampleMap" download="big-bang.json">big-bang.json</a>。

## 接下来可以看

- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — 安装 Skill，并从零画一张图
- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 如果想给节点上色、把重点标出来
- [Skill](https://hizzgdev.github.io/jsmind-v2/docs/zh/guide/skill) — skill 的安装与用法
- [CLI](https://hizzgdev.github.io/jsmind-v2/docs/zh/guide/cli) — 全部命令和参数
- [Playground](https://hizzgdev.github.io/jsmind-v2/playground.html) — 在浏览器里打开一张导图并直接编辑
