# AGENTS.md

This is the internal entry for how to change this repository. Product-facing documentation lives in [`docs/`](docs/README.md). Collaboration and PR conventions live in [`team/automations/hubie/agent-team-collaboration.md`](team/automations/hubie/agent-team-collaboration.md). Do not keep a second copy of those conventions here.

## Development Environment

- IDE: VS Code
- Plugins:
    - [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint)
    - [Nodejs Test Runner](https://marketplace.visualstudio.com/items?itemName=connor4312.nodejs-testing)
- Scripts:
    - Setup pre push: `ln -s ../../scripts/git-hooks/pre-push .git/hooks`
- Node.js (for dev): v24.12.0

## Repo Layout

```
jsmind-v2/
├── src/            # 源码
├── __tests__/      # 测试（node --test）
├── docs/           # 对外产品文档：architecture / features / requirements（数据格式、CLI）
├── tutorials/      # 对外教程栏目：assets/ + en|zh/{index.md,posts/}（随文档站一起发布）
├── site/           # 发布站点自有页面：首页与重定向模板，构建时渲染进 _site/
├── team/           # 对内材料
│   ├── development/  # milestones、roadmap、内部需求、渲染测试计划
│   └── archive/      # 不再维护但仍有参考价值的内容
├── skills/         # jsmind skill（中英）
├── scripts/        # 工具脚本（含 git-hooks）
├── example/        # 示例页面（demo / playground）+ CI 渲染用的数据
└── tmp/            # 临时目录 —— 已 gitignore，不进版本控制
```

**`tmp/` 是刻意保留的落脚点**：AI agent 与本机实验的产物都放这里 —— 渲染测试截图、一次性探测脚本、临时试验页。随时可以 `rm -rf tmp/*` 清空，不会有残留污染仓库。

Internal development docs in [`team/development/`](team/development/):

- [`milestones.md`](team/development/milestones.md) — 先做什么
- [`roadmap.md`](team/development/roadmap.md) — 每一层怎么做
- [`v2-requirements.md`](team/development/v2-requirements.md) — v2 目标与功能边界
- [`render-test-plan.md`](team/development/render-test-plan.md) — 渲染回归测试清单
- [`commit-types.md`](team/development/commit-types.md) — 提交类型的唯一约定
- [`repo-conventions.md`](team/development/repo-conventions.md) — 动手改之前的判断：过约束、拆卡、命名空间、公开文本口径
- [`skill-local-verification.md`](team/development/skill-local-verification.md) — 本地跑什么、钩子怎么缓存、哪些推送失败是假象
- [`skill-writing-issues.md`](team/development/skill-writing-issues.md) — 为这个项目创建 issue 的完整流程

Archived material is in [`team/archive/`](team/archive/).

## Branch & PR

**所有改动走 PR，不直接推 master。** Collaboration and PR conventions are in [`team/automations/hubie/agent-team-collaboration.md`](team/automations/hubie/agent-team-collaboration.md). The rules below are the repository workflow already documented here; that file is the place for team process, not a second copy of it.

分支命名 `<type>/<short-slug>`，type 取自 [`team/development/commit-types.md`](team/development/commit-types.md)。**一个类型说的是它对产物做了什么** —— 没改 `src/` 就没有 `feat` / `fix` / `refactor`。

PR title 格式 `<type>(<scope>): <subject>`，**标题用英文，描述可用中文**。

**为什么标题用英文**：与仓库文档约定保持一致；便于将来的英文贡献者扫 PR 列表；`<type>(<scope>)` 前缀可被工具自动解析，用于过滤 PR、生成 release notes。

**commit message 同样用英文**，规则与 PR title 一致。

**PR 标题和 commit message 用同一条规则** —— 这样 PR 列表和 `git log` 读起来是同一个体系，不用在两套措辞之间来回切换。中文只出现在 PR 描述里（那是给人读的说明，不是索引）。

**scope 建议值**（对应 `src/` 下的目录）：`model` / `arranger` / `view` / `serialization` / `cli`。

## Running

```bash
npm test                                 # 全部测试
npm run test-lite                        # 精简输出
npm run type-check                       # tsc --noEmit
npm run build                            # rollup 打包到 dist/

# 直接跑单个 TS 文件做验证（Node 22+ 类型剥离，无需编译）
node --experimental-strip-types path/to/probe.ts
```

## TODO

- Serialization in node_tree and freemind format
