# 本地开发环境

> **本文是开发工具、常用命令和仓库布局的唯一真源。** `AGENTS.md` 只写「要配环境 / 跑命令 / 找文件就去哪」，不复述。

## 工具

- IDE: VS Code
- 插件：[ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint)、[Nodejs Test Runner](https://marketplace.visualstudio.com/items?itemName=connor4312.nodejs-testing)
- Node.js（开发用）: v24.12.0
- pre-push 钩子: `ln -s ../../scripts/git-hooks/pre-push .git/hooks`

## 常用命令

```bash
npm test                                 # 全部测试
npm run test-lite                        # 精简输出
npm run type-check                       # tsc --noEmit
npm run build                            # rollup 打包到 dist/

# 直接跑单个 TS 文件做验证（Node 22+ 类型剥离，无需编译）
node --experimental-strip-types path/to/probe.ts
```

推送前本地要跑什么、钩子怎么缓存、哪些失败是假象，见 [`operations/skill-local-verification.md`](../operations/skill-local-verification.md)。

## 仓库布局

```
jsmind-v2/
├── src/            # 源码
├── __tests__/      # 测试（node --test）
├── docs/           # 对外产品文档（architecture / features / requirements）
├── tutorials/      # 对外教程栏目（随文档站一起发布）
├── site/           # 站点自有源文件：首页、重定向模板、llms.txt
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

对内材料的完整索引在 [`team/README.md`](../README.md)；产品文档在 [`docs/README.md`](../../docs/README.md)。
