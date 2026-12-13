---
title: 在自动化里维护已有的思维导图
id: 168
date: "2026-12-08"
updated: "2026-12-13"
tags:
  - 技巧
---

# 在自动化里维护已有的思维导图

> 适用版本：2.x（当前为 preview，内容可能随版本变化）

仓库里已经有导图文件。每次改完再手工校验、换默认色调、重新导出 PNG，很容易漏。把这些步骤放进 CI 或定时任务：失败就红灯，成功就留下备份和新的配图。这篇给一个**读得懂、改得动**的自动化例子，不是 CI 平台教程。

若还要从数据生成新图，请先看[用脚本从已有数据生成思维导图](./167-generate-mind-map-from-data)。本页假定 `.json` 已经在仓库里。

下面用「文档站总览」作例子：PR 上只校验；合入主分支后再统一默认色调、标出维护要点、重新导出 PNG。你的路径和文件名可以不同。

<script setup>
import beforeMap from '../../assets/168-before.zh.json?url'
import afterMap from '../../assets/168-after.zh.json?url'
import maintainScript from '../../assets/168-maintain-maps.mjs?url'
import workflowFragment from '../../assets/168-github-actions.fragment.yml?url'
</script>

![自动化改之前的文档站总览](../../assets/168-before.zh.png)

## 你将做成什么

1. 用 `validate` 检查仓库里的导图，并看懂退出码
2. 用 `--dry-run` 预看文档级改动，再用 `--backup` 安全写入
3. 按规则更新默认色调（以及一处节点强调），再次校验
4. 导出最新 PNG
5. 把以上步骤串进一份 GitHub Actions 片段

配套文件：

- 改前：<a :href="beforeMap" download="site-overview.json">site-overview.json</a>
- 改后：<a :href="afterMap" download="site-overview-maintained.json">site-overview-maintained.json</a>
- 维护脚本：<a :href="maintainScript" download="maintain-maps.mjs">maintain-maps.mjs</a>
- 工作流片段：<a :href="workflowFragment" download="maintain-mind-maps.yml">maintain-mind-maps.yml</a>

## 你需要准备什么

- 仓库里已有一份或多份 jsMind 2.x 导图（官方后缀 `.json`）
- Node.js 22.12.0 或更高版本，以及 jsMind 2.x
- 导出 PNG 时，运行环境里要有基于 Chromium 的浏览器（CI 里常装 `chromium`，并设 `CHROME_PATH`）

```bash
npm i jsmind@2
```

脚本默认调用 `npx jsmind@2`；也可设 `JSMIND_BIN`。

## 为什么要把维护放进自动化

| 手工容易漏的 | 自动化里固定做 |
| --- | --- |
| 改完 JSON 忘了校验 | 每个 PR 跑 `validate` |
| 配图和导图不同步 | 合入后重导 PNG |
| 直接覆盖，出问题难回退 | `--dry-run` 预看，`--backup` 留 `.bak` |
| 只看日志里的文字 | 用退出码决定作业成败 |

本页不讲怎么设计整条发布流水线；只把 jsMind CLI 嵌进一次作业。

## 先校验仓库里的导图

```bash
npx jsmind@2 validate site-overview.json
# site-overview.json: valid
echo $?
# 0
```

退出码（对脚本和 CI 最重要）：

| 退出码 | 含义 | 典型来源 |
| --- | --- | --- |
| `0` | 成功 | `validate` 通过；写入成功 |
| `1` | 数据无效 | `validate` 失败；写入被校验拒绝并回滚 |
| `2` | 用法错误 | 缺参数、未知选项且加了 `--strict` |
| `3` | IO / 运行时错误 | 文件读不到、导出时浏览器起不来等 |

`validate` 本身：`0` 有效，`1` 数据无效，`3` 读不到文件。

脚本和 agent 流程里建议加 `--strict`：未知选项直接变用法错误（退出码 `2`），而不是只打 stderr 警告却继续跑——只看 stdout 的调用方看不见那种警告。

```bash
npx jsmind@2 mind find site-overview.json --node-id root --sdie --strict
# Unknown option for "mind find": --sdie
# exit 2
```

## 用 `--dry-run` 预看，再用 `--backup` 或 `--output` 写入

写入选项只对会改导图文件的命令有效：`create`，以及会写文件的 `mind` / `node` 子命令。`validate`、`context`、`export` 不接受它们。

本例要把文档默认色调从 `default` 换成 `primary`，先预看：

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --dry-run
```

`--dry-run` 打印**将要写入**的完整文档，不碰磁盘。确认无误后再写入，并保留备份：

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --backup
# set style of site-overview.json: default-tone=primary
# 同时留下 site-overview.json.bak
```

若不想覆盖原文件，用 `--output` 写到新路径（原文件不动）：

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --output site-overview.next.json
```

注意：`--output` 不能用在 `create` / `export` 上——它们的输出路径是位置参数。

## 按规则更新样式或内容，并再次校验

文档默认色调换好后，还可以用 `context --highlight` 找到「维护要点」节点，给它一个 `warning` 色调，让总览里那一项更醒目：

```bash
npx jsmind@2 context site-overview.json --highlight "统一默认色调" --json
# 从 highlighted 里取出 id，再：

npx jsmind@2 node set-style site-overview.json --node-id <id> --tone warning
npx jsmind@2 validate site-overview.json
```

配套脚本把「校验 → dry-run →（可选）写入+备份 → 高亮节点 → 再校验 → 导出」收成一次调用：

```bash
# PR 检查：只校验 + dry-run，不写文件
node maintain-maps.mjs site-overview.json

# 合入后：真正写入并导出 PNG
export HIGHLIGHT_TEXT="统一默认色调"
export CHROME_PATH=/usr/bin/google-chrome   # CI 里改成实际路径
node maintain-maps.mjs --apply --export-dir exports site-overview.json
```

环境变量：

| 变量 | 作用 |
| --- | --- |
| `JSMIND_BIN` | CLI 命令（默认 `npx jsmind@2`） |
| `DEFAULT_TONE` | 要写入的文档默认色调（默认 `primary`） |
| `HIGHLIGHT_TEXT` | 可选；按标签高亮并设为 `warning` |
| `CHROME_PATH` | 导出 PNG 时的浏览器路径 |

脚本会把 CLI 的退出码原样传给调用方，CI 可以直接依赖。

![自动化改之后的文档站总览](../../assets/168-after.zh.png)

改前 / 改后：

- <a :href="beforeMap" download="site-overview.json">site-overview.json</a>
- <a :href="afterMap" download="site-overview-maintained.json">site-overview-maintained.json</a>

## 导出最新图片

```bash
npx jsmind@2 export image site-overview.json site-overview.png
```

需要离线页时再用 `export html`（不启动浏览器）。导出失败常见原因是找不到 Chromium——在 CI 镜像里安装浏览器并设置 `CHROME_PATH`。

把 PNG 当作制品上传，或在另一步提交回文档目录，由你们的仓库规范决定；本页只负责「导出成功」。

## 在 CI 里把以上步骤串起来

下面是一份**片段**，不是完整的组织级 CI 教程。PR 上只跑校验；`main` 上才 `--apply` 并上传 PNG 制品。

可下载：<a :href="workflowFragment" download="maintain-mind-maps.yml">maintain-mind-maps.yml</a>

要点：

```yaml
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm i jsmind@2
      - name: Validate maps (no writes)
        env:
          JSMIND_BIN: npx jsmind@2
        run: node tutorials/assets/168-maintain-maps.mjs docs/maps/*.json

  restyle-and-export:
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    needs: validate
    runs-on: ubuntu-latest
    steps:
      # …安装 Node、jsmind、Chromium…
      - name: Apply default tone, backup, re-export PNG
        env:
          JSMIND_BIN: npx jsmind@2
          CHROME_PATH: /usr/bin/chromium-browser
          DEFAULT_TONE: primary
          HIGHLIGHT_TEXT: Unify default tone
        run: |
          node tutorials/assets/168-maintain-maps.mjs \
            --apply \
            --export-dir docs/maps/exports \
            docs/maps/*.json
```

把 `docs/maps/`、高亮文案、浏览器路径换成你仓库里的实际值即可。不必为了这两条命令再搭一套文档站生成器。

## 接下来可以看

下一篇：[在网页里只读展示一张思维导图](./169-embed-readonly-mind-map)


- [用脚本从已有数据生成思维导图](./167-generate-mind-map-from-data) — 从结构化数据生成新图（本页维护的是已有文件）
- [把思维导图交给别人](./164-hand-a-mind-map-to-someone-else) — 导出 PNG / HTML / `.json` 的场合差别
- [用 jsMind Skill 做你的第一张思维导图](./161-first-mind-map-with-skill) — CLI 与 skill 的起点
- <a href="../../../docs/zh/guide/cli.html">CLI</a> — 退出码、写入选项、`validate`、`mind set-style`、`export`
- <a href="../../../playground.html">Playground</a> — 打开改前/改后的 `.json`
