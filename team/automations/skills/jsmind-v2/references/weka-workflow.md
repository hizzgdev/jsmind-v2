# weka 流程：issue → 卡 → 合并 → deploy

这只在 jsmind-v2 仓库里成立。

## 开工信号

- issue 打 `weka` 标签 **并** assign 给 zzgbot → 桥建卡。只打标签、或只 assign 给别人，都不建卡（`github-webhook.py` 的 `handle_issue` 比较 `assignees` 里有没有 `gate_login`）。
- 所以**永不要把规划类 tracker issue assign 给 zzgbot**，会凭空生成一张卡。
- 新流程：agent 写完 issue 先 assign 给 hizzgdev 供 owner 过一眼；owner 转给 zzgbot 才算开工。issue 正文第一行写明当前状态（草案 / 等 review），否则列表里分不清。

## 一次一张

- 上一张卡的 PR **合并后**才建下一张；同时开两枝会变成 branch stack，owner 的任何一次 review 改动都向下游级联。
- 同一 profile 严格串行（`max_in_progress_per_profile: 1` 的效果）：一块板上 running 的卡最多一张，后来的卡停在 ready。

## 评论怎么到 worker 手上

`hermes kanban comment <id> <text>` 不检查状态，任何 open 卡都写得进去。能不能被读到取决于状态：

| 卡状态 | 结果 |
|---|---|
| ready | worker 开工第一步 `kanban_show()` 就读到（返回含 comments） |
| running | `tools/kanban_tools.py` 的 `inject_new_comments_from_env` 每 ≥6 秒轮询本卡新评论，`agent.steer()` 塞进正在跑的会话 |
| review | 卡在等人领；review lane（`kanban_db_dispatch.py` 的 `claim_review_task`）领走后同样读得到 |
| done | 没人读，要新建卡 |

推论，别再搞混：

- **review 状态不需要 `reopen-review`**，追加 comment 就够。
- `reopen-review` 是 `review → ready/todo`，恢复的是**实现者**（把活打回 cody），不是打回评审者。只作人工工具。
- worker 会跳过作者等于自己的评论，所以桥写卡要用 `--author weka-webhook` 这类身份。
- steer 是轮询，若 worker 正卡在一次很长的工具调用里，要等那次调用返回才落地。
- 普通 issue（非 PR）的评论今天被 `handle_issue_comment` 直接丢弃（`if not issue.get("pull_request"): return`）。

## 合并 ≠ 生效

`weka-deploy` 覆盖三类有活副本的东西：

- `team/automations/weka/SOUL.{cody,reed,scout}.md` → `~/.hermes/profiles/<p>/SOUL.md`（副本，校验 hash）
- `team/automations/skills/<name>/SKILL.md` → profile 的 skills
- `team/automations/weka/github-webhook.py` + service → 重启 systemd user unit

它**不覆盖** `~/.hermes/config.yaml`（kanban 并发、调度间隔在那里），那一行在 desired-state 表里明确写着 out of scope：人改，然后重启 gateway。

新建 board 或 profile 也不在 deploy 范围：`hermes kanban boards create` / `hermes profile create` 是主机动作，且新板要有自己的 dispatcher loop。deploy 之后必须空跑一次验证，否则问题要等下一次真实事件才暴露。

## 提交类型

- `team/**`（SOUL、README、webhook、deploy skill）→ `team(weka):`，**不是 `tooling`**。
- `.github/**` → `devops(ci):`。

PR 默认不合入，owner 是最终 review；不要问"要不要合"。
