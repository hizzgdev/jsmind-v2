# team/

`team/` 存对内材料——只对 jsmind 的开发者开放，不随 npm 包、GitHub Pages 或产品 README 发布。面向用户的文档在 `docs/` 和 `tutorials/`。

对内材料按**谁读它**分成四类，每类一个目录：

| 目录 | 谁读 | 里面是什么 |
|---|---|---|
| [`conventions/`](conventions/) | 任何要改这个仓库的 agent / 人，开工前先读 | 规则：提交类型、改仓库之前的判断、版本标注、CI 门 |
| [`development/`](development/) | 想理解产品怎么建、往哪走的人 | 技术文档与规划：milestones、roadmap、需求、设计决定 |
| [`operations/`](operations/) | 执行某个具体任务的人，按需查 | 操作手册：发版、本地验证、预览、写 issue |
| [`automations/skills/`](automations/skills/) | 各 AI agent | 每个 agent 的工作手册（skill），带「谁读它」索引 |

## 规则只写一遍，别处只指向

提交类型的表只在 `conventions/commit-types.md`，`AGENTS.md`、review skill、SOUL 都只写「按那张表选」，不复述。想改规则就只改那一份。这份 README 是入口索引，同样不复制内容。

### 开发规范 — conventions/

- [repo-conventions.md](conventions/repo-conventions.md) — 动手改仓库之前的判断层：过约束、拆卡、命名空间、公开文本口径、合并门
- [commit-types.md](conventions/commit-types.md) — 提交类型（`<type>(<scope>): <subject>` 里的 type）的唯一约定
- [branch-and-pr.md](conventions/branch-and-pr.md) — 分支命名、PR 标题、推送远端的唯一约定
- [session-titles.md](conventions/session-titles.md) — 会话标题的类别判定与编号规则
- [doc-review.md](conventions/doc-review.md) — 审阅或重写一组文档时，如何主动发现「看起来不一样」的页
- [versioning-conventions.md](conventions/versioning-conventions.md) — `Since: 2.x.0` 版本标注规则
- [ci-classification.md](conventions/ci-classification.md) — 哪些 CI 检查拦合并、哪些只是信息

### 技术文档与规划 — development/

- [dev-environment.md](development/dev-environment.md) — 开发工具、常用命令、仓库布局
- [milestones.md](development/milestones.md) — 先做什么（按受益方 Agent → User → Enrichment）
- [roadmap.md](development/roadmap.md) — 每一层怎么做（按技术层 S1–S14）
- [v2-requirements.md](development/v2-requirements.md) — v2 目标与功能边界
- [coordinator.md](development/coordinator.md) — 模型改了之后谁负责让画面跟上
- [viewport-mode.md](development/viewport-mode.md) — 谁拥有滚动（构造时定，不懒切换）
- [node-state.md](development/node-state.md) — 节点交互态：tone / hover / selected 的关系（颜色归 tone、阴影归 node、缺省不补全）
- [ci-verification.md](development/ci-verification.md) — CI 怎么把「能看的结果」交给人
- [render-test-plan.md](development/render-test-plan.md) — 渲染回归测试清单
- [tutorials-catalog.md](development/tutorials-catalog.md) — 教程栏目目录与各篇大纲，以及栏目规则与发布流程（原 tutorials-plan.md 已并入 catalog，该文件已删除）
- [site-implementation.md](development/site-implementation.md) — 站点实现说明：首页为何手抄 VitePress 主题、构建期填什么、Playground 发布时改写什么、测试钉住哪些元素
- [homepage-design.md](development/homepage-design.md) — 首页视觉与内容设计：视觉从真实脑图提取、六区块信息架构、双语两套区块方案、被否决的方向

### 操作手册 — operations/

- [writing-issues.md](operations/writing-issues.md) — 为项目创建可执行 issue 的完整流程（8 步 + 7 块格式 + 反例）
- [npm-release.md](operations/npm-release.md) — 怎么发到 npm、为什么这样发
- [site-release.md](operations/site-release.md) — 站点怎么发：生产钉 release tag，预览跟 master（surge）
- [skill-local-verification.md](operations/skill-local-verification.md) — 推送前本地跑什么、钩子怎么缓存、哪些失败是假象
- [preview-setup.md](operations/preview-setup.md) — PR 预览怎么做、原理与弯路

### AI skill — automations/skills/

见 [automations/skills/README.md](automations/skills/README.md)。谁读、装到哪个 profile、怎么部署，都在那里。

## 其它目录

- `automations/weka/` — weka 开发流程（webhook + kanban），当前主流程。入口是 [automations/weka/README.md](automations/weka/README.md)。
- `automations/hubie/` — hubie 协作流程（grokbot 侧），仍可 work。入口是 [automations/hubie/agent-team-collaboration.md](automations/hubie/agent-team-collaboration.md)。
- `archive/` — 不再维护但仍有参考价值的材料，包括已退役的 bots 流程。入口是 [archive/README.md](archive/README.md)。
- `marketing/` — 营销草稿的约定位置（可能尚未创建）。

## 相关入口

仓库根目录的 [`AGENTS.md`](../AGENTS.md) 是给编码 agent 的对内入口，从这里指向上面各文件。它不复制规则，只当索引。面向用户的文档产品在 `docs/`。
