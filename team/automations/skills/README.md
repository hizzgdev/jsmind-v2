# team/automations/skills/ — 各 agent 的工作手册

这个目录是所有 agent skill 的**仓库真源**。改动只在这里发生、走 PR，再由 `weka-deploy` 部署到对应 profile（见下）。不要直接编辑 `~/.hermes/skills/...` 或 `~/.hermes/profiles/<p>/skills/...` 下的副本——那些是可丢弃的部署产物。

## 谁读哪个 skill

| skill | 谁读（哪个 profile） | 什么时候读 | 部署方式 |
| --- | --- | --- | --- |
| [`jsmind-v2/`](jsmind-v2/SKILL.md) | **default profile**（跟我交互的那个 Hermes） | 开发这个仓库时：改 CLI、提 PR、走里程碑。它是我的工作手册。 | `weka-deploy` 覆盖拷贝到 `~/.hermes/skills/software-development/jsmind-v2/` |
| [`weka-deploy/`](weka-deploy/SKILL.md) | **default profile**（我） | 运行部署流程（`重置 weka 流程到 master`）时 | `weka-deploy` 覆盖拷贝到 `~/.hermes/skills/devops/weka-deploy/` |
| [`jsmind-review/`](jsmind-review/SKILL.md) | **reed profile**（weka 的审查者） | 审查 PR 时 | `weka-deploy` 覆盖拷贝到 `~/.hermes/profiles/reed/skills/jsmind-review/` |
| [`jsmind-skill-sim/`](jsmind-skill-sim/SKILL.md) | 一次性测试 profile（不属于 weka、不属于 default） | 验证对外发布的 `skills/jsmind/` 时 | 手动整目录拷贝到测试 profile 的 skills root（详见该 skill 的「Runner 准备」） |

三条规律：

1. **default profile 和 weka 的边界在「谁读它」上切得干干净净。** `jsmind-v2`、`weka-deploy` 是给我（交互 agent）的；`jsmind-review` 是给 weka 的 reed 的。会写代码 review 的只有 reed，会跑部署的只有我，互不重叠。
2. **SOUL 管「我是谁、我该怎么做」，skill 管「某件具体事的方法」。** cody/reed/scout 的 SOUL（在 `../weka/SOUL.*.md`）定义角色与边界；需要一套可复用的方法时（比如 review），才抽成 skill。所以不是每个 profile 都要配好几个 skill——只有跨场景、可复用的方法才值得抽。
3. **cross-cutting 的「方法」放共享文档，不放 skill。** 例如「怎么写一个可核对的 issue」是 default（我）、scout、cody 都可能要做的，它的真源是 ethos 的 `teams/issue-writing.md`（jsmind-v2 的项目补充与反例在 `team/operations/writing-issues.md`），谁写 issue 就引用它，而不是再造一个 `issue-writing` skill。

## 部署

全部走 `weka-deploy`。desired-state 表在 `weka-deploy/SKILL.md`：三条 skill（jsmind-v2、weka-deploy、jsmind-review）是**覆盖拷贝 + 校验 hash**，与 SOUL 的部署方式一致。仓库是唯一真源，live 副本可丢弃；curator 对 live 副本的就地 patch 是草稿，不会在下次 deploy 后存活——想改 skill 就改这里、走 PR、再 deploy。
