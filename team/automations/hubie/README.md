# Hubie 开发流程

本项目由 ethos 里的 Hubie 团队负责开发。开发流程在 ethos 的 [teams/hubie/workflow.md](https://github.com/hizzgdev/ethos/blob/main/teams/hubie/workflow.md) 中定义。

同目录的 `forward-github-event.sh` 仍在运行：它由 `.github/workflows/hubie-event-filter.yml` 调用，过滤事件后转发给 Hubie 的例程。它按 ethos 的 [初始化说明](https://github.com/hizzgdev/ethos/blob/main/teams/hubie/setup/README.md) 从 ethos 复制过来，真源是 ethos 的 `teams/hubie/setup/github/hubie/forward-github-event.sh`，改动以 ethos 那份为准。它的测试也只在 ethos 运行。
