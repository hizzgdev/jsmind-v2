# team/automations/

这个目录放自动化流程与各 agent 的工作手册（skill）。两条流程并存：**weka**（主流程，webhook + kanban）和 **hubie**（grokbot 侧，仍可 work）。更早的 bots（label 驱动流程）已经移到 [`../archive/`](../archive/)，只作历史参考。

## 子目录

| 目录 | 定位 |
| --- | --- |
| `hubie/` | grokbot 侧的协作流程（Holt / Mira / Cody / Reed / Moka + GitHub Action 事件转发）。仍能 work，但不是当前主流程；入口是 `hubie/agent-team-collaboration.md`。 |
| `weka/` | 现役开发流程（GitHub webhook + Kanban）。webhook 脚本、SOUL、部署步骤、重建清单都在里面，入口是 `weka/README.md`。 |
| `skills/` | 各 agent 的工作手册（skill）。谁读、装到哪个 profile、怎么部署，见 `skills/README.md`。 |

## 目录自包含

每个流程目录都是自包含的：自己的 README、脚本、SOUL、重建清单都在自己目录里，入口就是该目录的 README。要了解、部署或重建某条流程，只读那一个目录就够，不需要先读别处的说明。

## 目录约定

- 每个流程目录的文档只描述自己。不引用另一个流程目录，不比较两套流程，也不提对方的标签或成员。
- 判断某个 Issue / PR 走哪条流程，看它当前带的标签，然后进入对应目录的 README。
- 不设目录级负责人。每条流程由当前执行它的人维护，改动统一走 PR。
- 新增流程时按同样方式开一个子目录，把该流程的全部材料放进去，再回到本文件补一行定位。
