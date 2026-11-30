# hubie — grokbot 侧的协作流程

hubie 是 jsMind-V2 在 grokbot 平台上的一套团队协作流程：Holt（协调）收听 GitHub 事件，把活分给 Cody（开发）、Reed（审查）、Mira（产品）、Moka（推广），仓库所有者用 `hizzgdev` 终审。

与 weka（`../weka/`，本仓库主流程）并存：带 `hubie` 标签的 Issue / PR 走这一条，带 `weka` 标签的走 weka，两条不互相引用、不互相印证。

- 分工、开工路径、典型流程、沟通约定与重建清单：`agent-team-collaboration.md`
- 运行时判据与排障顺序：`operating-notes.md`
- 事件过滤脚本：`forward-github-event.sh`（由 GitHub Action `.github/workflows/hubie-event-filter.yml` 调用，测试在 `forward-github-event.test.sh`）
