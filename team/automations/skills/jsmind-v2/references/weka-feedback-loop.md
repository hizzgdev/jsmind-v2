# weka 反馈闭环：哪些反馈能到 cody，哪些会卡住

## webhook 订阅必须包含五个事件

`issues`、`issue_comment`、`pull_request`、`pull_request_review`、`pull_request_review_comment`。

缺 `pull_request_review` 的表现是静默的：review 提交（批准 / 打回 / 留言正文）**永远到不了 bridge**，而 diff 里的 inline comment 照常到达（那是另一个事件）。

诊断一条命令：`sudo journalctl _PID=<bridge pid> | grep -c "human approved"`。bridge 在 `handle_pr_review` 里对 approved 会打这行；一周内 0 次就说明订阅缺了。bridge 进程：`ps aux | grep github-webhook`，日志在 journald（`StandardOutput=inherit`），不在文件里。

## 卡状态决定反馈的去向（`_create_rework_card`）

| 卡状态 | 新的人评论 / review 到达时 | 结果 |
| --- | --- | --- |
| `ready` | 追加 comment | 派工时读到 ✓ |
| `running` | 追加 comment | 运行中的会话不轮询，本轮看不到 |
| `review` | 追加 comment | 没人唤醒，**卡死** |
| `done` | 新建返工卡 | 正常派工 ✓ |

`open_card_for` 排除 `done`/`archived`，所以 review 状态算「已有 open 卡」→ 不建新卡，只评论。

**PR 上的评论到不了按 issue 号建的卡。** `open_card_for(n)` 的键是卡标题前缀 `#<n>:`，而议题卡标题是
`#<issue>`、不是 `<PR>`，所以一条 PR 评论拿 PR 号去查必然落空；接着走标签门，PR 上没有
`weka-reviewed` 时只在 journal 打 `[GATE] PR #<n> has no weka-reviewed label … human event ignored`，
并在 PR 上回一条 `<!-- weka-webhook -->` 的「这条评论没有触发返工」。于是：

- **「留记录」和「通知到人」是两件事。** PR 评论给人看，卡评论给 worker 看（`ready` / `running` /
  `review` 都读得到）。交给 worker 一批改动时两头都写，别指望一条 PR 评论同时完成两件事。
- **诊断一条评论有没有到过 bridge：** journal 里既没有 `[GATE]` 也没有 `[OK] commented on #<n>`，说明
  这次 delivery 根本没到（投递记录要 `admin:repo_hook`，`gh api repos/…/hooks` 直接 404）。别把它
  当成「webhook 逻辑跳过了这条」，两者的证据不同。

`review` 卡死的补救：`hermes kanban reopen-review <id> --reason "<原因>"`（`kanban_db.py:3604`：review → ready/todo，从 `review_requested` 事件恢复 implementer）。只接受 review 状态；`request-changes` 只对「reviewer 正在跑」的卡有效，不是这个场景。

bridge 不自动 reopen 是目前唯一的缺口；`_create_rework_card` 拿到了 status 但没用。

## 内容不用推给 cody

cody 每轮开工按 `SOUL.cody.md` 第 5 步拉 GitHub 全量历史：`pulls/<n>/reviews`、`pulls/<n>/comments`、`gh pr view --comments`。卡片上的 comment 只是索引，不是内容通道。所以「让它重读」= 让它再起一轮，不需要搬正文。

事件不会重投：从来没发送过的 delivery 在 GitHub 的 Recent Deliveries 里不存在，redeliver 不了。丢了就手动 `hermes kanban create` 一张返工卡，把 review 原文贴进去。

## 工具事实

- `hermes kanban context <id>` 只输出标题 / assignee / status / workspace / body，**不含 comments**；评论要 `hermes kanban show <id>` 才看得到。
- 本机 bridge 绑 `127.0.0.1`，前面是 nginx（ethos 的 `teams/weka/configs/nginx.conf`），没有隧道进程。
