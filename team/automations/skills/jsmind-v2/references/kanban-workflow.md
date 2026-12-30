# Kanban 与 issue 工作流（jsmind-v2 / weka）

## 开工信号

- issue 打 `weka` label **且** assign 给 `zzgbot` → webhook 建卡（ethos 的 `teams/weka/scripts/github-webhook.py` 的 `handle_issue`：label 只是第一道门，`assignees` 含 `gate_login` 才建卡）。
- 只打 label 不 assign → 不建卡，只往 stderr 打一行 `[GATE] ... skipping`。规划 / 跟踪型 issue 一律只打 label。
- PR closed（merged 或 not）→ `handle_pr` 关卡、清分支、剥 label。
- 评论进卡后能不能到人，取决于卡的状态，不是取决于你写没写（`hermes kanban comment` 不检查状态）：
  - `ready` → worker 开工第一步 `kanban_show()` 读得到（返回含 comments）
  - `running` → `inject_new_comments_from_env` 每 6 s 把新评论 steer 进活着的会话（机制见 `weka-pipeline.md` §3）
  - `review` → 卡在等人领；review lane 领走后 reviewer 第一步 `kanban_show()` 读得到。领不走时 comment 只是躺在卡上，所以补完要查卡有没有真的动
  结论：给任何 open 卡补要求，写 comment 就够，`reopen-review` 不是「唤醒」命令。
- `reopen-review` 的语义是 `review → ready/todo`，从 `review_requested` 事件恢复**实现者**，即「打回 cody 重做」，不是「叫醒 reviewer」。`request-changes` 只接受 `running`，是 reviewer 写回的机制，不是 owner 的评论通道。

## tracker issue 模式（多卡链）

- 父 issue 只打 label、不 assign，正文放：目标 / 边界 / 钉死的约束 / 决策记录（**含被否掉的方案和理由**）/ 带勾选框的子任务清单 + `Next` 指针 / 续跑协议 / 暂不做。
- 每张子 issue 末尾写一行 `Next: #NNN`；上一张 PR 合并后才建下一张并 assign。
- 不并行开分支：branch stack 会让任何一次 review 改动向下游级联。
- 合并后回父 issue 勾一项；勾选清单是链条唯一真源，不是会话记忆。
- 续跑协议写进父 issue：第一个未勾选项 = 当前任务；先查 kanban 是否已有卡；上游 PR 未合不推进；要改父 issue 的决策必须先在那里 comment。

## 命令写法变更的检索坑

改 CLI 命令名时，`grep "jsmind export"` 会漏掉教程里的 `npx jsmind@2 export`（中间隔着 `@2`）。正确做法：

```bash
grep -rnE "jsmind(@2)? +export( |$)" --include='*.md' --include='*.ts' .        # 全部命中
grep -rnP "jsmind(@2)? +export +(?!image\b|html\b)\S"                            # 只留旧写法
```

排除项：`releases/*.md`（已发布版本的历史记录）、`team/archive/**`、`tmp/**` 不动。

## 文档同步

命令面变更必须与文档同一次 PR 改完（docs、tutorials、skills、README）：分两段会留下文档说谎的窗口，而且 owner 要 review 两遍。教程是用户真正照抄的东西，过时的教程比过时的参考页更糟。

## 诊断：卡为什么慢、为什么排队

`~/.hermes/kanban/boards/<board>/kanban.db` 里有答案，只读打开（`file:...?mode=ro`），不要凭感觉答。

**`tasks.started_at → completed_at` 是卡的生命周期，不是 worker 的运行时间。** 它含完成后等状态标记、以及没人关的尾巴，用它算并发会高估，能凭空造出「同一 profile 两张同时在跑」的告警。worker 的真实区间在 `task_runs.started_at → ended_at`：

```python
ev = []
for profile, s, e in runs:                      # runs 来自 task_runs
    ev += [(s, 1, profile), (e, -1, profile)]
ev.sort(key=lambda x: (x[0], -x[1]))            # 同一时刻先加后减，否则重叠被漏算
```

排队时长要拆成两段报，混在一起就没意义：

- **0–60 秒**：`dispatch_interval_seconds` 的轮询周期，结构性下限，改小它就能削掉这段。
- **更长**：在等 `max_in_progress_per_profile` 的名额。同一个 profile 的两张卡几乎同时创建时，一张立刻开跑、另一张等十几分钟，差额就是前一张的剩余运行时间。

`max_in_progress` 是**跨所有 board** 的 host-wide 上限（先 `hermes kanban boards list` 看有几个 board），不是单 board 的；`per_profile: 1` 配 N 个有 SOUL 的 profile，理论峰值就是 N，两个数字必须配套看。

**卡慢通常不是单轮慢。** 先量单次 run 的时长，再和卡的墙钟时间比：单轮几分钟而卡几十分钟，差额就在 run 的次数里（一张卡可能跑到两位数）。次数多的根因多数是返工，所以该统计的是 `task_runs.outcome` 里 `changes_requested` 对 `completed` 的比例——降返工比抬并发更能缩短墙钟时间，而且不花内存。

## 返工归因：把每一轮归到三类

被问「为什么返工这么多次，是 reviewer 不全面还是 implementer 不仔细」时，不要凭印象二选一——轮数先数清，再逐轮归因。

**数轮数**（返工轮 = `changes_requested` 次数；`crashed` / `blocked` 是单独的口子，不算一轮）：

```bash
hermes kanban --board jsmind-v2 show <card> | grep -E '^\s+#[0-9]+'   # 事件序列
```

**取每轮的 must-fix**，只看标题行，不要通读正文：

```bash
gh pr view <n> --json comments \
  -q '.comments[]|select(.author.login=="<bot>")|.body' | grep -E '^#{2,3} .*(must|必改|要改|request)'
```

**三类归属**，判据都是可查的，不是判断：

| 类别 | 判据 | 谁的问题 |
|---|---|---|
| 规格在飞行中改了 | issue 的 `updatedAt` 或 owner 的 inline comment 时间**晚于**该轮 head 的提交时间；review 正文常自己写着「issue 在 X 修订过，你的 head 是 Y 的」 | 都不是。但说明基线没有被冻结 |
| 实现缺陷 | 同一 head 上做出来的东西不符合**当时**已定的 brief | implementer。高发形态是「重写历史时丢掉 master 已有的修复」 |
| 流程自造 | review 的要求本身逼出返工（典型：要求把分支压成单 commit → 需要 force push → 无人值守会话推不了，或覆盖了别人刚合的修复） | 流程，不是人 |

**报的时候先拆轮数，再各举一条证据**：「8 轮 = 4 轮规格变更 + 4 轮实现缺陷 + 1 轮流程自造」比「review 不够全面」或「实现不够仔细」多一百倍信息，而且它指向不同的修法：规格类改的是流程（先定基线、改了就重起一轮），缺陷类改的是自查（rebase 后对 base），流程类改的是规则本身。

reviewer 侧另有可量化的几个征兆，值得单独报：每轮只报**新发现**而没有一张「未完成项」清单（于是同一死角要两轮才收口）、同一轮编号重复（每轮从头复算而不是续算）、每轮重跑全量测试（墙钟时间大头在测试，不在思考）。
