# AGENTS.md

This is the internal entry for how to change this repository — read by coding agents (Hermes, cursor, any future one) and human contributors. Product-facing documentation lives in [`docs/`](docs/README.md) and [`tutorials/`](tutorials/). Internal material lives in [`team/`](team/README.md); the full index with every file's home is in [`team/README.md`](team/README.md), so don't keep a second copy of that map.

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
├── docs/           # 对外产品文档（architecture / features / requirements）
├── tutorials/      # 对外教程栏目（随文档站一起发布）
├── site/           # 发布站点自有页面：首页与重定向模板
├── team/           # 对内材料（详见 team/README.md）
│   ├── conventions/  # 开发规范：提交类型、改仓库之前的判断、版本标注、CI 门
│   ├── development/  # 技术文档与规划：milestones、roadmap、需求、设计决定
│   ├── operations/   # 操作手册：发版、本地验证、预览、写 issue
│   ├── automations/  # 自动化流程与 skill：weka / hubie 流程 + 各 agent 的工作手册
│   └── archive/      # 已退役但仍有参考价值的材料（bots、旧设计决策）
├── skills/         # jsmind skill（对外发布的 agent skill）
├── scripts/        # 工具脚本（含 git-hooks）
├── example/        # 示例页面（demo / playground）+ CI 渲染用的数据
└── tmp/            # 临时目录 —— 已 gitignore，不进版本控制
```

**`tmp/` 是刻意保留的落脚点**：AI agent 与本机实验的产物都放这里——渲染测试截图、一次性探测脚本、临时试验页。随时可以 `rm -rf tmp/*` 清空。

## Rules and process

- **仓库规则**（怎么改仓库、提交类型、版本标注、CI 门）在 `team/conventions/`：先读 `repo-conventions.md`（过约束、拆卡、命名空间、公开文本口径、合并门），提交类型看 `commit-types.md` 那张唯一的表。
- **开发流程**（自动化协作怎么跑）在 `team/automations/`，两条并存：weka（webhook + kanban，当前主流程）入口 `team/automations/weka/README.md`；hubie（grokbot 侧协作）入口 `team/automations/hubie/README.md`。
- 其余规则去哪找，见 `team/README.md`。

## Branch & PR

**所有改动走 PR，不直接推 master。**

- 分支命名 `<type>/<short-slug>`，type 取自 `team/conventions/commit-types.md`。**一个类型说的是它对产物做了什么**——没改 `src/` 就没有 `feat` / `fix` / `refactor`。
- PR title 格式 `<type>(<scope>): <subject>`，**标题用英文，描述可用中文**。commit message 用同一条规则。中文只出现在 PR 描述里。
- scope 建议值（对应 `src/` 下的目录）：`model` / `arranger` / `view` / `serialization` / `cli`。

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
