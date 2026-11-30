# 自包含 HTML 产物（M2 / S8+S14+S9-HTML）

产品定义在 `team/development/v2-requirements.md` 4.2 与 `team/development/milestones.md` M2。

## 已定的架构决定（有出处，别重新发明）

- **渲染器必须内联，不许走 CDN。** requirements 原话：引用 unpkg/jsdelivr「等于把本地能渲染这个核心价值交出去，那和已否决的在线打开页是同一件事的另一种写法」。体积代价可忽略（UMD 44.8 KB，gzip 约 14 KB，比 3 倍图 PNG 还小）。
- **数据用 `<script type="application/json">` 纯文本**，不是 `window.__DATA__ = {...}`——agent 要能静态读回。容器是 `<div id="jsmind-container">`，画在 shadow root 里。
- **内联是构建期的事。** 源目录 `artifact/`（与 `site/` 平级）：`page.html` + `shell.css` + `shell.js`，由 `scripts/assemble-artifact.ts` 装配成 `dist/artifact.html`。构建期槽 `{{SHELL_CSS}} {{SHELL_JS}} {{BUNDLE}}`，运行时槽只有 `{{DATA}} {{TITLE}}`。
- **产物永远是单个 .html 文件。** 源可以是 N 个文件，输出不许变成 N 个，`dist/` 旁边不许产生伴生文件。验收要能失败：正则扫产物里指向外部的 `src=` / `href=`。
- **壳与数据源分离。** 产物 = 壳 + 内联数据源；未来在线编辑器 = 同一个壳 + 文件/URL 数据源 + 编辑层（M3）。壳不许自己实现渲染或布局，只许调库 API。
- UMD 全局名是 `jsMind`（`.config/rollup.config.js` 的 `output.name`），`artifact/shell.js` 就用它，不需要打包器。
- 打包面：`package.json` 的 `files` 只发 `dist/*`，加产物要同时改 `files` 和 `__tests__/build/package-contents.test.ts`，再跑 `npm run pack:check`。
- `dist/cli.js` 是 rollup 打的 bundle（入口 `src/cli/index.ts`），不是 tsc 输出。

## 顺序（2026-11 敲定）

    S1  产物装配 + CLI 入口 + 测试（一张卡一个 PR，刻意不拆——只做装配会得到「能生成没入口」的中间态）
    S2  平移/缩放/居中（S14），把「页面原生滚动兜底」换掉
    S3  产物工具栏（fit / 缩放 / 导出 PNG）；装 skill 的提示语未定
    S4  docs + skill

S1 会裁剪大图，第一版兜底是容器按图尺寸撑开 + 页面滚动；做不到就固定视口 + 裁剪，但必须在 PR 里写明是已知限制。

## CLI 入口

新命令优于扩展 `export`：`export` 的 flag 全是图片专属（width/height/scale/type/transparent），共用入口要逐条解释「哪个子路径忽略哪个 flag」。候选名 `html`（推荐，命令名即产出物）/ `pack`（次选，和 `npm pack`、仓库里的 `pack:check` 撞词）。给默认输出路径（省略即同名 `.html`）是「HTML 是默认产出」的落地方式，不必改 `export` 的行为。

## 文档与测试的钉子

- `__tests__/cli/help.test.ts` 逐字比对 `docs/{en,zh}/guide/cli.md` 两张子命令表的选项列（`add-child`、`set-side`、`mind set-style`）。改文档要保留表，讲解加在表下面。
- `add-node` 这个词在任何地方都不许出现（已并入 `add-child`，同测试在管）。
- 只有 `mind set-style` 有自己的 `--help` 页，其余子命令的 `--help` 返回整组 help，所以逐项讲解没法抄 help，只能从 `src/cli/commands/{mind,node}.ts` 的 parser 推。
- ESLint 只处理 `**/*.ts` 与 `.config/*.js`，`artifact/shell.js` 默认不被 lint/format 检查，装配时要把它加进 eslint 的 files。

## 推进规则（用户是 review/merge 闸门）

- **自动激活下一张 issue 的触发点必须是 `pull_request.closed && merged`，不能是「卡做完」。** 按卡完成触发会让下游建在未合并分支上，变成 branch stack。
- 「下一个」的指针写在 issue 正文（`Next: #NNN`），不放 agent 记忆——要能穿过会话、profile、上下文压缩。
- worker 遇到需求不明确时：一次把问题编号问完 + @hizzgdev，然后停；不许「我先按 A 做，除非你反对」。
- 先手动跑通一轮（agent 自己建下一张卡），再上 webhook 自动激活；机制本身要单独一个小 PR 过 review。落点是 `team/automations/weka/github-webhook.py` 的 `handle_pr()`，那里已经有 `merged` 和幂等检查的基础。

## 页面底部 AI 声明（已定的边界）

- 不进产品首页（`site/index.html` 不动）。
- 不加 copyright / © 行：许可以 `LICENSE` 的 BSD-3-Clause 为准，构建产物 banner 已有版权声明，逐页 © 是纯人肉维护且对 AI 生成内容的可版权性做了不确定断言。
- 声明按语言单语显示，字号 13px，位置/边框/内边距不动。
