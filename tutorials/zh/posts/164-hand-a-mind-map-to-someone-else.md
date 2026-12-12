---
title: 把思维导图交给别人
id: 164
date: "2026-12-08"
tags:
  - 技巧
---

# 把思维导图交给别人

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

图已经做好了。下一步往往不是再改结构，而是**交给别人**：发到群里让大家看一眼、给没法装环境的人一份能离线打开的页面、或者把可继续编辑的文件交给同事。这篇走完一次完整的交出过程。你不需要重新画图；假定手里已经有一份官方的 `.json` 导图。

如果还没有从零画过图，请先看[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)。本页假定 Skill 已经装好、你已经画过一张图。

下面用一张已经整理好的「春季团建安排」作例子。你的图可以是别的主题；要学的是怎么按场合选出不同的交出物，而不是抄这份团建提纲。

<script setup>
import exampleMap from '../../assets/164-result.zh.json?url'
import exampleHtml from '../../assets/164-result.zh.html?url'
</script>

![春季团建安排思维导图](../../assets/164-result.zh.png)

## 你将做成什么

同一次交出，可能要准备不止一种东西：

- **PNG**：塞进聊天、文档或幻灯片，对方只看图
- **离线 HTML**：一个单独的网页文件，对方用浏览器打开即可，不必安装 jsMind
- **`.json`**：官方导图文件，对方还可以接着改

偶尔还会碰到对方在用 FreeMind。那时再谈格式交换。本页不写实时共编。

这次演示的最终文件可以在这里下载：

- 可继续编辑的导图：<a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>
- 离线页面：<a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>
- 上面那张图，就是这次导出的 PNG

## 你需要准备什么

- 一份已经做好的 jsMind 2.x 导图（官方后缀是 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 能安装 skill 的 AI agent（也可以自己跑 CLI）
- 导出 PNG 时，同一台机器上还要有基于 Chromium 的浏览器

请明确使用 2.x，并用 `npx jsmind@2` 运行 CLI。Skill 里写的是 `jsmind ...`；如果 `jsmind` 已在 PATH 里，那种写法也可以。除非你确定当前解析到的就是 2.x，否则请优先用 `npx jsmind@2`。

## 什么时候需要把图交给别人

三种交出物解决的是三种场合，不是同一件事的三种写法：

| 对方需要什么 | 交给什么 | 对方能不能改 |
| --- | --- | --- |
| 在聊天或文档里看一眼 | PNG | 不能（只是图片） |
| 离线打开、缩放查看，但不想装 jsMind | 离线 HTML | 页面本身不是给对方继续编辑用的 |
| 在 jsMind 里接着改 | `.json` | 能 |

先想清楚对方接下来要做什么，再选文件。把 PNG 发给还要改结构的人，或把 `.json` 丢给只想看一眼的人，都会让后面的沟通变麻烦。

本页假定导图文件叫 `spring-outing.json`。你那边的文件名可以不同；把下面命令里的名字换成自己的即可。

## 导出一张 PNG，适合放进文档或聊天

群里同步进度、写周报、贴进幻灯片，通常只要一张图。跟 agent 说清楚用途即可：

```
这张春季团建安排的图要发到团队群里，请导出成 PNG。
```

`export` 是一组命令，导出图片要用 `export image`（不是单独的 `export`）：

```
$ npx jsmind@2 export image spring-outing.json spring-outing.png
spring-outing.png: 2400x1600 (232.3 KB)
```

`export image` 会在导图旁边写出 PNG。默认视口是 1200×800、缩放为 2，所以常见尺寸是 2400×1600 像素；图更宽时，图片会跟着变大。这次演示导出是 2400×1600。如果 Chromium 不在常见位置，需要设置 `CHROME_PATH`。

PNG 的细节（尺寸、透明背景、JPEG / WebP）在[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)里已经走过一遍。这里只要记住：发给只看不改的人，PNG 通常就够了。

![发给群里的春季团建安排图](../../assets/164-result.zh.png)

## 导出离线 HTML，对方不用安装 jsMind 也能打开看

有时对方需要自己打开、放大缩小，但没有 Node.js，也不打算装 jsMind。这时导出**一个**自包含的 HTML 文件：

```
有同事没法装 jsMind，请把这张图导出成离线 HTML，他用浏览器打开就能看。
```

```
$ npx jsmind@2 export html spring-outing.json spring-outing.html --title "春季团建安排"
spring-outing.html: standalone page (87.3 KB)
```

和 `export image` 一样，`export html` 也是 `export` 这一组里的一种。它写出**一个**文件，渲染器、页面壳和导图都内联在里面，所以可以在没有网络的机器上用 `file://` 打开。写 HTML 时不需要启动浏览器。

几点实用限制：

- 对方得到的是可查看的页面，不是给你继续用 CLI 改节点的工作流
- 图比窗口大时可以滚动，不会被裁切
- 页面里仍保留着这份导图的 JSON（在 `<script type="application/json">` 里），所以能读这个文件的人也能把数据再取出来；但日常交接时，请把「给对方看」和「给对方接着改」分开想——接着改，请直接交 `.json`

本页的离线页可以在这里下载：<a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>。

## 交出 `.json`，对方可以接着改

如果对方也用 jsMind（或也请 agent 改图），把官方的 `.json` 交给他就行。后缀请保持 `.json`：这是 2.x 的官方导图文件，不是「顺便导出的附件」。

```
请把 spring-outing.json 准备好交给同事，他要在这个基础上继续改行程。
```

交接时可以说清楚三件事：

1. 文件名和路径（让 agent 打印绝对路径更稳妥）
2. 这是 jsMind 2.x 的导图，请用 2.x 打开或继续用 CLI / Skill 修改
3. 改完之后，他可以再按这篇的方式导出 PNG 或 HTML 分发出去

对方拿到 `.json` 之后，可以用 Playground 打开看，也可以继续让 agent 改。不要把 PNG 「当源文件」传下去——图片回不到可编辑的树上。

本页这次运行的导图：<a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>。

## 需要和 FreeMind 互通时怎么换

有时对方的工具是 FreeMind，而不是 jsMind。CLI **没有** FreeMind 导入 / 导出命令；`export` 目前只有 `image` 和 `html` 两种。

库一侧预留了 FreeMind 格式的入口：

```js
import jsMind from 'jsmind';

const freemind = jsMind.Serializer.create('freemind');
// freemind.serialize(mind)    // 导图 → FreeMind 数据
// freemind.deserialize(data)  // FreeMind 数据 → 导图
```

请注意：在当前 2.x preview 里，这条 FreeMind 读写路径**还没有完成实现**（调用会失败）。所以今天若真的要和 FreeMind 用户协作，请先协商一个对方能接受的过渡方式——例如先交 PNG / 离线 HTML 供查看，或等 FreeMind 序列化就绪后再做无损往返。不要假定 CLI 或当前库版本已经能直接导出 `.mm`。

等 FreeMind 序列化真正可用之后，再在应用或脚本里走 `jsMind.Serializer.create('freemind')` 即可；本教程不会提前写一套不可运行的转换步骤。

## 交出前用 `validate` 检查

文件要出门之前，先确认它是一份合法的 2.x 导图。坏掉的 `.json` 发给同事，对方一打开就会卡住。

```
交出之前请先 validate 一下 spring-outing.json。
```

```
$ npx jsmind@2 validate spring-outing.json
spring-outing.json: valid
```

建议的顺序很简单：

1. `validate` 通过
2. 再按对方的需要 `export image`、`export html`，或直接发送 `.json`

`validate` 只检查，不会改文件。若失败，先修好再交出，不要把报错的文件发出去。

## 结果与可下载的示例文件

这次演示里，团建安排图最终留下了三样东西（文件名以你本地为准）：

| 文件 | 用途 |
| --- | --- |
| `spring-outing.json` | 可继续编辑的官方导图 |
| `spring-outing.png` | 发聊天 / 贴文档 |
| `spring-outing.html` | 离线打开查看 |

本页提供的下载：

- <a :href="exampleMap" download="spring-outing.json">spring-outing.json</a>
- <a :href="exampleHtml" download="spring-outing.html">spring-outing.html</a>
- PNG 见文中图片

三种交出物可以并存。一次交接里同时准备 PNG 和 `.json` 很常见：群里看图，负责改行程的人拿源文件。

## 接下来可以看

下一篇：[调整导图的结构和位置](./165-adjust-structure-and-position)

- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — 从零画一张图并导出 PNG
- [用思维导图给小朋友讲宇宙大爆炸](./163-explain-the-big-bang-to-a-child) — 一个完整的画图与打扮过程
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — `export image` / `export html`、`validate` 等命令
- <a href="../../../docs/zh/reference/serialization.html">序列化</a> — JSON / FreeMind 接口说明
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开一份 `.json` 并查看
