---
title: 用脚本从已有数据生成思维导图
id: 167
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 用脚本从已有数据生成思维导图

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

手里已经有一份结构化数据——文档目录、模块清单、仓库分区——却还要在 README 或文档首页放一张总览图。一条条在终端里敲 `add-child` 不合适：数据会变，图要跟着重生。这篇把主线写成 **数据 → 脚本 → 导图 → 导出**，并给出一份完整可运行的脚本。

如果还没碰过 CLI，可以先看[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) 了解基本命令；本页假定你愿意用脚本调用 `npx jsmind@2`，而不是请 agent 手动画一棵树。

下面用「产品文档导航」作例子：一份大纲 JSON 是源数据，脚本生成官方 `.json`，再导出 PNG 和离线 HTML，放进文档站。你的数据可以是别的主题；要学的是这条流水线，不是抄这份导航。

<script setup>
import outlineData from '../../assets/167-docs-outline.zh.json?url'
import resultMap from '../../assets/167-docs-nav.zh.json?url'
import resultHtml from '../../assets/167-docs-nav.zh.html?url'
import generateScript from '../../assets/167-generate-map.mjs?url'
</script>

![由脚本生成的产品文档导航](../../assets/167-docs-nav.zh.png)

## 你将做成什么

1. 准备一份结构化大纲（本页的示例输入）
2. 用脚本调用 CLI：`create` → `add-child` → 按节设色调 → `validate` → `export`
3. 得到可下载的 `.json`、PNG，以及一份离线 HTML

本页配套文件：

- 大纲输入：<a :href="outlineData" download="docs-outline.json">docs-outline.json</a>
- 生成脚本：<a :href="generateScript" download="generate-map.mjs">generate-map.mjs</a>
- 生成的导图：<a :href="resultMap" download="docs-nav.json">docs-nav.json</a>
- 离线页：<a :href="resultHtml" download="docs-nav.html">docs-nav.html</a>
- 上面的图就是这次导出的 PNG

## 你需要准备什么

- Node.js 22.12.0 或更高版本
- jsMind 2.x（脚本默认用 `npx jsmind@2`；也可设 `JSMIND_BIN` 指向本地二进制）
- 一份结构化输入（本页用 JSON；换成 YAML/CSV 时先转成同样形状即可）
- 导出 PNG 时，同一台机器上还要有基于 Chromium 的浏览器（找不到时设 `CHROME_PATH`）

请明确使用 2.x：

```bash
npm i jsmind@2
```

除非你确定 PATH 里的 `jsmind` 就是 2.x，否则脚本和正文都优先写 `npx jsmind@2`。

## 什么时候该用脚本画图

| 场合 | 更合适的做法 |
| --- | --- |
| 源数据已经在仓库里，而且会更新 | **脚本**按数据重生图 |
| 只要画一次、结构还在改主意 | Agent / 手工编辑（见[用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill)） |
| 图已经定稿，只是要交给别人 | 导出与交出（见[把思维导图交给别人](./164-hand-a-mind-map-to-someone-else)） |
| 要在 CI 里校验、改样式、重导图片 | 自动化维护 |

CLI 适合「可重复、可进仓库」的生成；不适合把终端当成画布，一条条体验每个子命令。

## 准备一份结构化输入

示例大纲只有两层：栏目 + 页面。真实项目里可以更深，脚本按同样方式递归即可。

```json
{
  "title": "产品文档导航",
  "sections": [
    {
      "name": "快速开始",
      "side": "right",
      "tone": "success",
      "pages": ["安装与环境", "第一个示例", "常见问题"]
    },
    {
      "name": "核心概念",
      "side": "right",
      "tone": "primary",
      "pages": ["导图结构", "节点与样式", "导出与分享"]
    },
    {
      "name": "集成指南",
      "side": "left",
      "tone": "info",
      "pages": ["在网页里嵌入", "用 CLI 批量生成", "自动化校验"]
    },
    {
      "name": "发布说明",
      "side": "left",
      "tone": "warning",
      "pages": ["版本节奏", "破坏性变更", "迁移清单"]
    }
  ]
}
```

约定：

- `title` → 根节点文字（同时也是 `meta.name`）
- `side` → 仅一级栏目使用（`left` / `right`）；更深节点不要写 side
- `tone` → 栏目节点的色调；页面节点跟文档默认色调
- 这份文件是**源数据**，不是 jsMind 的 `.json`；导图由脚本生成

可下载：<a :href="outlineData" download="docs-outline.json">docs-outline.json</a>

## 用脚本创建导图并按数据加上节点

脚本不做「一条条手工命令」的演示，而是把 CLI 当成库来调。关键点：

1. `create --json` 拿到 `rootNodeId`（通常是 `root`）
2. 每个 `mind add-child --json` 返回新节点的 `id`，立刻用于下一层或 `node set-style`
3. 打开 `--json`，方便脚本解析；不要把示例里的 id 写死进自己的数据

核心调用长这样（完整文件见本页下载的 `generate-map.mjs`）：

```js
const created = run(
  ['create', mapPath, '--title', outline.title, '--force', '--author', 'docs-outline-script'],
  { expectJson: true },
);
const rootId = created.rootNodeId || 'root';

run(['mind', 'set-style', mapPath, '--default-tone', 'primary']);

for (const section of outline.sections) {
  const addArgs = [
    'mind', 'add-child', mapPath,
    '--parent-id', rootId,
    '--text', section.name,
  ];
  if (section.side === 'left' || section.side === 'right') {
    addArgs.push('--side', section.side);
  }
  const added = run(addArgs, { expectJson: true });
  if (section.tone) {
    run(['node', 'set-style', mapPath, '--node-id', added.id, '--tone', section.tone]);
  }
  for (const page of section.pages || []) {
    run(['mind', 'add-child', mapPath, '--parent-id', added.id, '--text', page]);
  }
}
```

`--side` 只在父节点是根时合法；脚本里因此只给一级栏目传 side。`mind set-style --default-tone primary` 设的是文档默认色调：没有自己 `tone` 的页面节点会跟它走。

本地跑一遍：

```bash
node generate-map.mjs docs-outline.json docs-nav.json docs-nav.png docs-nav.html
```

若 Chromium 不在常见路径：

```bash
export CHROME_PATH=/usr/bin/google-chrome   # 按本机路径改
node generate-map.mjs docs-outline.json docs-nav.json docs-nav.png docs-nav.html
```

想固定用某次安装的 CLI，而不是每次 `npx`：

```bash
export JSMIND_BIN="$(pwd)/node_modules/.bin/jsmind"
```

## 需要时按规则设置样式

本例的规则很简单，但已经覆盖「按类型区分外观」：

| 规则 | CLI |
| --- | --- |
| 整张图默认色调 | `mind set-style --default-tone primary` |
| 栏目按大纲里的 `tone` | `node set-style --tone …` |
| 页面节点不单独设 tone | 继承文档默认色调 |

色调**不继承**：子节点不会自动拿到父节点的 `tone`。若某一页也要强调，在大纲里为该页加字段，并在脚本里同样调用 `node set-style`。更细的字号、边框、连线是节点级外观课题，不在本篇展开。

## 校验，再导出 PNG 或 HTML

脚本末尾会做这三步（你也可以单独跑）：

```bash
npx jsmind@2 validate docs-nav.json
# docs-nav.json: valid

npx jsmind@2 export image docs-nav.json docs-nav.png
# docs-nav.png: 2400x1600 (…)

npx jsmind@2 export html docs-nav.json docs-nav.html
# docs-nav.html: standalone page (…)
```

- `validate` 只读；失败时退出码为 `1`（数据无效）或 `3`（读不到文件）
- `export image` 需要 Chromium；可用 `CHROME_PATH`
- `export html` **不**启动浏览器，写出单文件离线页
- 导出命令的输出路径是位置参数，不要对它们使用 `--output`

看一眼生成结果：

```bash
npx jsmind@2 context docs-nav.json --depth 3
```

应能看到四个一级栏目分列左右，且带各自的 tone。

## 把结果放到 README 或文档里

常见落地方式：

1. **README 配图**：把 `docs-nav.png` 放进仓库（例如 `docs/images/`），在 Markdown 里引用
2. **可继续改的源文件**：提交 `docs-nav.json`，需要时再改结构或重跑脚本
3. **给不装 jsMind 的人**：附上 `docs-nav.html`，对方用浏览器打开即可

大纲 JSON 才是「手改的源」；导图文件视为生成物。大纲变了就重跑脚本，避免手工改生成结果又改回大纲时对不上。

若只是要把已有图交给同事，流程见[把思维导图交给别人](./164-hand-a-mind-map-to-someone-else)。

## 完整脚本和可下载的结果

- 脚本：<a :href="generateScript" download="generate-map.mjs">generate-map.mjs</a>
- 输入：<a :href="outlineData" download="docs-outline.json">docs-outline.json</a>
- 输出导图：<a :href="resultMap" download="docs-nav.json">docs-nav.json</a>
- 离线页：<a :href="resultHtml" download="docs-nav.html">docs-nav.html</a>

```bash
npm i jsmind@2
node generate-map.mjs docs-outline.json docs-nav.json docs-nav.png docs-nav.html
```

跑通后，你得到的 id 会和本页演示不同——这是正常的；脚本每次 `create --force` 都会生成新 id，只要自己用 `--json` 往下传即可。

## 接下来可以看

下一篇：[在自动化里维护已有的思维导图](./168-maintain-mind-maps-in-automation)


- [把思维导图交给别人](./164-hand-a-mind-map-to-someone-else) — 生成之后按场合交出 PNG / HTML / `.json`
- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — 从零创建并认识 CLI
- [给指定节点上色，把重点标出来](./162-color-nodes-with-tones) — 色调怎么表示重点（本页只按栏目用了 tone）
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — `create`、`mind add-child`、`mind set-style`、`node set-style`、`validate`、`export`
- <a href="../../../playground.html">Playground</a> — 在浏览器里打开生成的 `.json`
