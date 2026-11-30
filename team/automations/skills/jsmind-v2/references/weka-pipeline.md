# weka 流水线：GitHub 事件 → 卡片 → cody → 返工

自动化形状：GitHub webhook → `team/automations/weka/github-webhook.py` → `hermes kanban` 调用 →
卡片 → `cody` 实现 / `reed` 审查 → PR。owner 只在 GitHub 上说话，所以「cody 不干活了」永远是这条
链的某一段断了，先查链，不要先怀疑模型、额度或 fallback。

## 1. 先看桥的日志

桥是 systemd 里的 transient 单元（`github-webhook.service`），`journalctl -u` 可能显示
`No entries`。真正的日志按 PID 取：

```
ps aux | grep github-webhook          # 拿 PID
dudo journalctl _PID=<pid> --since "2 hours ago"
```

桥对每个到达的事件都会打一行（含 `[GATE]` / `[INFO]` / `[SKIP]` / `[OK]`）。**日志里没有对应事件，
就是事件没到**，不是被门禁拦了——门禁一定会留痕（建卡、往已开卡追加 comment、或在 PR 上说明
为什么没建）。

## 2. review 提交与 inline comment 是两个事件

| 事件 | 触发时机 |
|---|---|
| `pull_request_review`（submitted） | 提交 review 这个动作本身：批准 / 打回 / 留言 |
| `pull_request_review_comment`（created） | diff 里某一行上的 inline comment |
| `issue_comment`（created） | PR 时间线里的普通评论 |

三个要分别勾选。只订阅了后两个时，inline comment 全到、review 提交一次都不来，表面症状是
「我明明打回/留言了，cody 没反应」，而日志安静得像什么都没发生。

诊断切口：找一个「只在收到该类事件时才打印」的特征串做对照——例如批准分支打印的
`human approved` 与 inline 的 `pull_request_review_comment.created`。前者 0 次、后者多次 ⇒ 没订阅。
补订阅在 GitHub Settings → Webhooks → 该 hook → 勾 Pull request reviews；需要 `admin:repo_hook`，
普通 gh token 对它 404，属于仓库设置而不是代码。补订阅**不会补发历史投递**（从未发送过的事件在
Recent Deliveries 里也没有），丢掉的反馈只能人工搬成卡。

**普通 issue 的评论今天压根不进卡。** `handle_issue_comment` 的第一道判断是
`if not issue.get("pull_request"): return`，PR 时间线之外的评论一律丢弃。所以「让卡片接住 issue 上的
讨论」必须单独改这一处；不要因为 `issue_comment` 事件已经订阅了就以为覆盖了。

## 3. 四种卡片状态，只有一种会被自动唤醒

**一个 `running` 卡是谁在动，只能看 assignee。** `running + cody` 是实现在跑；`running + reed` 是审查在跑（`claim_review_task` 会把 assignee 改成 reviewer）；`review` 是「排队等 reviewer 领」，那一刻没人在动它。所以任何从状态推出来的判断——谁在干活、该挂什么标签、要不要催——都必须带上 assignee；只看 status 会把「等审」读成「审完了」或者「没人管」。卡上的 Events 才是权威时间线：`review_requested @cody` → `completed @reed` 这种行能直接读出交接和归属，比 PR 上的 review 数更早、更全（reviewer 可能只打标签、并不提交 review 对象）。

| 卡状态 | 新反馈到达时 |
|---|---|
| `ready` / `todo` | 追加 comment；派工时 worker 读卡（含评论）+ 自己拉 GitHub 全量历史 → 一定看到 |
| `running` | 追加 comment，并由 Hermes 的评论注入在运行中 steer 给 worker（≥6 s 一次）→ 这一轮看得到 |
| `review` | 追加 comment；卡在等 reviewer 领（dispatcher 的 review lane 会把它领成 `running`），领到时 `kanban_show()` 里就有这条评论 |
| `done` / `archived` | `open_card_for` 排除它们 → 新建返工卡 → 正常派工 |
| `blocked` | 追加 comment 照样进卡，但**没有任何机制会在外部条件满足后自动解锁**：人要 `hermes kanban --board <b> unblock <task_id>`；解锁落回的是**当初阻塞那次 run 的来源车道**——实现者 run 阻塞就回 `ready`，review run 阻塞就回 `review`、assignee 仍是 reviewer（`_landing_status_after_parents` 按 `claimed.source_status` 决定），落位之后才轮到下一个 tick 派工 |

**`blocked` 是唯一需要人动手的状态，而它最容易被误读成「没触发」。** worker 自己 block 时会把解除条件写进
理由（「等 PR #N 合并后再 unblock」），但合并、标签变化、时间流逝都不会推动它——流水线里没有监听外部条件的
那一环。所以「合并了却没人开工」的第一个怀疑对象不是 webhook、不是模型，是卡还停在 `blocked`：
`hermes kanban list` 看状态，条件已满足就 `unblock`，不要等通知，也不要另建一张新卡。

**先修掉阻塞的依据，再解锁。** 卡经常因为「issue/PR 上有一条说这件事不要做」而 block——哪怕那条评论是旧的，或者它只暂缓了范围里的一小块。只 `unblock` 的话，下一轮读同一句话，再 block 一次，看起来像解锁没生效。正确顺序：① 在 issue（或 PR）上 comment 写明那条旧评论不再是依据、它当时到底暂缓了什么、现在范围是什么；② 在卡上 comment 同口径（worker 先读卡）；③ 再 `unblock`。引用旧评论要带它的日期原文，否则过两天没人分得清哪句还有效。

**无人值守的 worker 推不动 force-push。** `git force push` 被审批策略拦下，`-q` 模式没有人可以批准，所以「压成一个 commit 重推」这类返工一定停在 `blocked`。那不是卡写错了：worker 会把压好的本地 commit、`git rev-list --count origin/master..HEAD`、`git diff <旧 sha> HEAD` 为空、两边 tree hash 相同一起写进阻塞理由。人照它给的那条命令执行一次，再 `unblock` 即可。别用「删远端分支再推」绕过——删分支会让 GitHub 关掉 PR，`handle_pr` 会把卡 complete 并清掉 worktree，评审线程跟着一起丢。

还有一层同症状的假象来自并发：`max_in_progress_per_profile = 1` 时，同一 profile 已经有一张 `running`，
第二张就算 `ready` 也只能排队——`per_profile` 先于整机的 `max_in_progress` 生效，把整机上限调高不会让两张
cody 卡并行，只会空出给别的 profile 的位置。判定顺序：先看卡状态（blocked？），再看同 profile 有没有在跑。

`open_card_for` 的查询是 `status NOT IN ('done','archived') && title LIKE '#<n>:%'`，所以 `review` 也算 open：不会新建第二张。

**`review` 不需要为了「让评论被看到」而 reopen。** 卡停在那里就是在等 reviewer 领，领走之后第一步
`kanban_show()` 的返回里本来就含 comments，所以停在 review 时追加的评论不会丢。`reopen-review` 的用途
是把卡打回**实现者**（cody 重跑），语义是 `review → ready/todo` 并从 `review_requested` 事件恢复
implementer —— 不是「叫 reviewer 再看一遍」。`request-changes` 则要求 `status='running'`，停在 review
的卡调它无效。

**`running` 的卡看得到新评论**，靠的不是 SOUL 里再读一次，而是 Hermes 自带的注入：
`tools/kanban_tools.py` 的 `inject_new_comments_from_env()` 在 worker 运行期间（每个活动周期，最短
6 s）查自己那张卡的新 comment，用 `agent.steer()` 以 out-of-band 消息塞进当前这一轮；原注释写的是
“so a user can talk to a running task without block → comment → unblock”。水位线按任务记，读过就推进，
作者等于 worker 自己身份的评论会被跳过。

由此三条操作约束：

- 桥往 running 卡上写 comment 必须用**独立身份**：`hermes kanban comment <id> <text> --author weka-webhook`。
  用 cody 自己的名字写会被当作它自己的话过滤掉，标记形同虚设。
- 送达是「mid-run」不是「即时」：worker 正卡在一次长调用里（跑一遍全量测试）时，steer 要等那次调用返回。
- `kanban_show` 的返回本来就含 comments（“row, parents, children, comments, runs, last 50 events”），
  所以 SOUL 里加一句「交付前再 `kanban_show` 一眼」是有效的双保险，但它不是主通道。

`hermes kanban context <id>` 只输出标题/状态/body、不含评论，**不能**当作「运行中收不到新评论」的
证据——那正是这里被写错过的结论。真正会丢的只有一种：comment 追上「已经跑完、但状态还是 `running`」的卡，在 steer 落地之前那一轮结束了
——事件已经用掉，卡进 `done` 之后不会再有人读它。要堵这个竞态是另一回事，别把它和状态语义混在一起。

## 4. 救火命令

把 `review` 的卡打回流水线：

```
hermes kanban --board <b> reopen-review <task_id> --reason "<原因>"
```

语义：`review` → `ready`/`todo`，从 `review_requested` 事件恢复 implementer，并把 reason 记成
一条 comment，让 cody 重跑那一轮。它只接受 `review` 状态——`running` 的卡踢不动，`ready` 的不需要踢。

`request-changes` 不是这条路径：它要求 `status='running'` 且该 run 是 `claimed from review`，是
reviewer 给人写回的机制，不是 owner 的评论通道。

webhook 丢事件时手工补卡，把 GitHub 上的话**逐字**搬进去（不要转述、不要改写）：

```
hermes kanban --board <b> create "Rework — #<n>: <一句话>" \
    --body-file <scratch>/card.md --assignee cody --created-by hermes
```

正文第一行放 PR/issue URL（SOUL 靠它判断这是返工卡还是新建卡），接着逐字引用 owner 的 review
body 和链接，最后加一节「怎么读这份清单」把原话翻成对当前 PR 的 delta。建完 `list` 确认它从
`ready` 走进 `running`（dispatcher 有 60 s 间隔），不要建完就算。

## 5. 触发是主问题，但运行中的内容会自己送进去

cody 每轮**开工时**都会自己拉 PR 全量历史（`gh api .../pulls/<n>/reviews`、`.../comments`、
`gh pr view --comments`），所以正常情况下新反馈的内容不必塞给它。而卡在 `running` 时的反馈也不只
靠它下次开工去拉——上一节的评论注入会把它送进正在跑的那一轮。真正要解决的始终是「要不要再起一轮」。

派生的一条：卡片标题是**建卡那一刻的快照**。事后改 issue 标题或缩范围，要在卡上补一条 comment
写明「以 issue 正文为准」，否则 worker 按旧标题理解范围（比如按「换域名」的标题去动 DNS）。

## 6. 链式推进：下一张卡由 merge 触发，不是由卡做完触发

一个大目标拆成多张卡串行推进时，下面四条决定这条链是平滑还是打结。

- **触发点必须是 `pull_request.closed && merged`。** 卡做完（状态进 `review`）就起下一张，下一张
  会建在未合并的分支上，变成 branch stack：owner 任何一次 review 要求改动都向下游级联，而 owner
  正是唯一的合并闸门。要用的是「你合了，我接着做」，不是「我做完了，我接着做」。
- **「下一个」指针写在 issue 正文里**（末行 `Next: #N`），不要留在 agent 的记忆或会话里。压缩、
  换 profile、换会话都会丢掉它；写进仓库的不会，而且 owner 在 GitHub 上就能看出链走到哪一步。
  父 issue 放顺序清单，子 issue 各带一条指针。
- **父 issue 带上「续跑协议」，写给上下文已经丢了的自己。** 四条：① 第一个未勾选项就是当前该做的；
  ② `hermes kanban list` 核对它有没有卡，有卡在跑就等；③ 上一张的 PR 没合并不推进；④ 若某张卡需要
  改动父 issue 里的决策，先在那里 comment，不要就地改。会话中途被压缩过的项目里，父 issue 的勾选框
  是唯一可信的进度状态——不要用记忆里的顺序，也不要只写「下一步再做 X」这种没有编号的计划。
- **抢同一个文件的两张卡必须串行。** 某页文档正被在跑的卡重写时，另一张要动同一页的卡无论功能
  多独立都排在它后面——否则必然冲突，而冲突会以「谁先合谁赢」的方式丢内容。排卡前先看文件集合
  是否相交，而不是看功能是否相关。
- **先手动跑通一跳，再上自动化。** 自动激活本身有 bug 时会成为第一个卡住链的东西，而那时你还
  不知道链该长什么样。第一跳手工建卡，同时验证 issue 上指针的写法是否顺手。

实现落点与四个边界：`handle_pr()` 已经在 PR closed 时清卡、清分支、剥标签，`merged` 就在手边，
加一步「读指针 → 建下一张卡」是同一个函数里的事。四个边界缺一个就会静默出错：重投幂等（先查该
issue 是否已有卡）、只认 `merged=true`、指针缺失就不激活并留一条 comment 说明、成环拒绝并留痕。

**卡在等人拍板时怎么问：** worker 在 issue 上一条 comment 把所有问题**编号问完**，@owner，然后停。
一次问完是因为每轮 clarification 都是一张卡的生命周期；「我先按 A 做，除非你反对」禁止使用——那是
把决定权偷偷拿回去，而且等到 owner 看到时活已经干完了。GH comment + @mention 是有效渠道（owner
看 GitHub 通知），Hermes 这边不会主动弹给他。

## 7. 合并 ≠ 生效：动过桥或 SOUL 就要 deploy

`github-webhook.py` 由 systemd 单元跑着，`team/automations/weka/SOUL.<profile>.md` 只是仓库里的源文件，
`~/.hermes/profiles/<p>/SOUL.md` 是**副本**。合并既不会重启进程也不会覆盖副本，症状是「代码明明合了、
行为还是旧的」，而日志里什么都不缺。合并后跑 `weka-deploy`：

- SOUL 与 `team/automations/skills/**` → 覆盖进 profile 并校验 hash
- `github-webhook.py` + unit → 重启，并确认 unit 的启动时间是刚才
- `~/.hermes/config.yaml` 的 kanban 段**不在这个仓库里**，deploy 不管；涉及新板 / 新 profile 的
  调度配置要人改 + 重启 gateway
- `hermes profile create` / `hermes kanban boards create` 同样是主机侧动作，不在仓库里。这类改动
  deploy 之后要手动空跑一张卡（`kanban create --board <b> --assignee <p>`）验证能被调度，否则
  「profile 没注册好」要等下一次真实事件才暴露，owner 看到的只是「合并了但什么都没发生」

## 8. PR 预览是这条链的最后一段

流水线把一个 PR 送到 reviewer 面前之后，reviewer 实际看到的是 `Render preview` 发在 PR 上的那条
comment。图的形状、上传端点的限制、artifact 链接为什么不等于「能点开」、以及 surge 的发布/清理
语义，见 [`pr-preview.md`](pr-preview.md)。
