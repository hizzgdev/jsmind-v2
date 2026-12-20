# 分支与 PR

> **本文是分支命名、PR 标题和推送流程的唯一真源。** `AGENTS.md` 只写「要开分支或提 PR 就读本文」，不复述。提交类型的那张表在 [`commit-types.md`](commit-types.md)，本文只指向它。

**所有改动走 PR，不直接推 master。**

## 分支命名

`<type>/<short-slug>`，type 取自 [`commit-types.md`](commit-types.md)。**一个类型说的是它对产物做了什么**——没改 `src/` 就没有 `feat` / `fix` / `refactor`。

## 标题格式

PR title 格式 `<type>(<scope>): <subject>`，**标题用英文，描述可用中文**。commit message 用同一条规则。中文只出现在 PR 描述里。

scope 建议值（对应 `src/` 下的目录）：`model` / `arranger` / `view` / `serialization` / `cli`。scope 的可选性与管辖范围以 `commit-types.md` 为准。

## 推送

- 功能分支只推 GitHub，不推 Gitee。Gitee 是备份仓库，只同步 `master`。
- `origin` 同时挂了 GitHub 和 Gitee 两个 push URL，显式用 `github` 远端推分支，绕开 `origin` 的第二个 URL。
- 发版脚本的 push 坑与解法见 [`operations/npm-release.md`](../operations/npm-release.md)。
