# team/automations/

这个目录放各 agent 的工作手册（skill），以及 Hubie 事件过滤需要的文件。本仓库的开发由 ethos 里的团队负责：**weka** 和 **hubie**，两条流程的规则都在 ethos 的 `teams/` 下。更早的 bots（label 驱动流程）已经移到 [`../archive/`](../archive/)，只作历史参考。

## 子目录

| 目录 | 定位 |
| --- | --- |
| `hubie/` | 本项目由 ethos 里的 Hubie 团队负责开发，开发流程在 ethos 中定义。入口是 `hubie/README.md`。 |
| `weka/` | 本项目由 ethos 里的 Weka 团队负责开发，开发流程在 ethos 中定义。入口是 `weka/README.md`。 |
| `skills/` | 各 agent 的工作手册（skill）。谁读、装到哪个 profile、怎么部署，见 `skills/README.md`。 |

## 目录自包含

只有 `skills/` 是自包含的：每个 skill 的说明和支撑文件都在自己目录里，入口就是该目录的 README。

`weka/` 与 `hubie/` 不是自包含的。两条流程的定义——规则、角色、SOUL、脚本、标签和初始化步骤——都在 ethos 的 `teams/` 下（[weka](https://github.com/hizzgdev/ethos/blob/main/teams/weka/workflow.md)、[hubie](https://github.com/hizzgdev/ethos/blob/main/teams/hubie/workflow.md)），本仓库这两个目录只留入口指针。唯一的例外是 `hubie/forward-github-event.sh`：它按 ethos 的 [初始化说明](https://github.com/hizzgdev/ethos/blob/main/teams/hubie/setup/README.md) 复制到本仓库，由 `.github/workflows/hubie-event-filter.yml` 调用，真源在 ethos，改动以 ethos 那份为准。

## 目录约定

- 每个流程目录的文档只描述自己。不引用另一个流程目录，不比较两套流程，也不提对方的标签或成员。
- 判断某个 Issue / PR 走哪条流程，看它当前带的标签，然后进入对应目录的 README。
- 不设目录级负责人。每条流程由当前执行它的人维护，改动统一走 PR。
- 新增流程时，先在 ethos 的 `teams/` 里定义流程规则，再回到本文件补一行入口，并按同样方式开一个子目录放指针。
