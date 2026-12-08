# groom：PR 对账流程

> 这套流程替换了原来的「每次 PR 关闭 = 一次需求梳理」。旧流程在 2026-11-29 到 12-05 之间把一张卡
> 锁死了六天。这份文档记录现在的机制、它为什么这么设计，以及哪些事它故意不做。

## 一句话

PR 合并时把编号塞进一张还没开跑的卡；scout 起来后逐个编号对账，有尾巴就写一条 `grooming` issue；
每条都带 `grooming` 标签，所以任何时候一次查询就能取出完整的待处理队列。

没有定时任务、没有标签游标、没有时间窗、没有看门狗。所有状态都在 GitHub 和看板上，随时可重建。

## 为什么是现在这个形状

旧流程有三样东西挤在同一列数据上：

| 角色 | 节奏 | 载体 |
|---|---|---|
| 事件流 | 每个 PR 合并一次 | 卡的评论 |
| 调度决策 | dispatcher 每 60 秒一次 | guard 读评论决定要不要 spawn |
| 工作账本 | 一批事件算一次工作 | 卡要跑完一次才算处理过 |

三者都落在卡的评论里，于是形成正反馈：每关一个 PR 就往卡上追加一条**带 PR 链接**的评论，
而 `check_respawn_guard` 把「评论里有 PR URL」读成「这张卡已经在开 PR 了」，锁 24 小时。
事件越多，卡越不动；卡越不动，后来的事件越往后堆。实测：57 条评论，最大间隔 18.54 小时，
从没滑出 24 小时窗口，卡躺了六天。

现在三样东西各走各的：

| 角色 | 现在放在哪 |
|---|---|
| 事件流 | PR 编号，写进卡的批次清单 |
| 调度决策 | 只看卡是不是还 `ready`——不看时间、不看数量 |
| 工作账本 | GitHub 上的 `grooming` issue |

## 机制

### 1. 入批（webhook，PR merged）

```
PR 合并（pull_request.closed 且 merged=true；关闭未合并只走 cleanup，不入批）
  ├─ groom 板上有一张 status=ready 的卡？
  │    ├─ 有 → 往它评论追加一行 `pr/<n>`
  │    └─ 没有 → 新建卡（正文是一句固定说明），随即把这一行写成它的第一条评论
  └─ 同一 PR 重复投递 → 先查卡上有没有这行，有就不再写
```

三个约束：

- **只并进 `ready` 的卡。** 正在跑的卡确实收得到新评论：`inject_new_comments_from_env`
  （`tools/kanban_tools.py`）每 6 秒轮询任务评论，用 `agent.steer()` 注进正在跑的回合，所以写进去那一刻不会丢。
  但它会跟 worker 的收尾抢时间——一条评论如果在 worker 即将 complete 时被 steer 进来，落进的是一个照样会结束的回合，
  编号就留在了一张已经 `done` 的卡上。新开一张卡只多跑一次几分钟，没有这个窗口，所以 worker 领走之后来的 PR 开新卡。
  同一时刻最多一张 `running` + 一张 `ready`。
- **评论里只写编号，不写链接。** 这是整套设计的钥匙：`check_respawn_guard` 的
  `_RESPAWN_GUARD_PR_URL_RE` 只匹配 `github.com/.../pull/<n>`，写 `batch: pr/386` 永远不会点火。
- **正文不含任何编号。** 它只是一句「清单在评论里」的说明，所以触发这张卡的那个 PR 也是评论里的一行。
  这样清单只存在一个地方，`list_comments_after` 读一次就够，不存在正文与评论两份、改一处忘一处。

上位约束：`hermes kanban` 的 `max_in_progress_per_profile: 1` 保证 scout 一次只跑一张，
所以并进 `ready` 的卡不会有第二个 worker 在读。

### 2. 对账（scout）

一张卡 = 一批编号。按 `SOUL.scout.md`：

```
kanban_show() → 收集所有 pr/<n> 评论 → 去重
  → 逐个 gh pr view <n>
  → 判断这个 PR 有没有留下没做完的事
     有 → 写一条 grooming issue（label=grooming, assignee=hizzgdev）
     没有 → 跳过
  → kanban_complete(summary 写清覆盖了谁、写了什么)
```

**这一轮不读 milestones.md、不读 roadmap.md、不看 open issue 清单来挑活。** 那属于规划，
已经从 scout 的职责里移除。这是刻意的：规划需要全局视野和取舍，那是 owner 的判断，
让一个每轮几分钟的 worker 去做，产出的必然是「照着清单挑下一项」，而不是「这件事现在值得做」。

### 3. 之后：怎么合并，不在本文范围

补丁单攒多少条、什么时候合并、合并成几条、大单长什么样——这些不在这套流程的规定范围内。

本文只保证一件事：**每条补丁单都带 `grooming` 标签。** 所以任何时候

```bash
gh issue list --state open --label grooming
```

就是完整的待合并队列。拿到队列之后怎么处理，将来再定；不管定的规则多复杂，入口都是这一个查询。

每条补丁单是轻量的四节——`## 缺什么` / `## 在哪` / `## 怎么改` / `## 从哪来`——完整写法见
`SOUL.scout.md` 的「grooming issue 的格式」。

**刻意不套 `team/operations/writing-issues.md` 的七块。** 那套是给「要做什么功能」写的需求 brief，
一行两行的修补走它，`Goals / Non-Goals`、`Do Not Change` 会写成凑数的废话，反而稀释了真正有用的两节。
补丁单的核心只有两件事：落在哪个 `file:line`，以及从哪个 PR 来。

## 部件职责

| 部件 | 职责 | 触发 |
|---|---|---|
| `github-webhook.py` | 把 PR 编号并进 ready 卡的批次清单 | PR merged |
| `SOUL.scout.md` | 逐个编号对账，写 grooming issue | 卡被 dispatcher spawn |
| owner | 拿 `grooming` 队列做后续处理（合并怎么做不在本文范围） | 需要时 |
| owner | 决定下一步做什么功能 | 需要时（不再由 scout 提议） |

## 这套流程刻意不做的事

- **不做规划。** 仓库的新功能任务不再由 scout 生成。想要什么，自己开 issue。
- **不规定怎么合并。** 攒多少条、合成几条、大单长什么样，都留到将来定；这里只保证每条补丁单带 `grooming` 标签。
- **不加标签游标。** 待处理集合 = ready 卡上的批次清单，不需要额外的 PR 标签来记「算没算过」。
- **不加数量上限。** 批次只累积「卡在 ready 排队」期间的合并 PR。实测 PR 关闭（含未合并，是批次量的上界）最密 7 个/小时，
  而一张卡跑一轮中位 4.7 分钟，批次自然就是 1–2 个。
- **不改 Hermes。** 不需要新 lane、不需要 per-board 配置、不需要 worker 的额外权限。
  lane 在 Hermes 里就是卡状态，只有 `ready` 和 `review` 会被 dispatcher 读，加不了第三个。

## 出问题时在哪看

| 症状 | 先看什么 |
|---|---|
| PR 合并了但没进批次 | webhook journal：`journalctl -u github-webhook -n 50`；卡是不是还在 `ready` |
| 卡建了但不跑 | `task_events` 里的 `respawn_guarded` 原因；四个 guard 见 skill `kanban-card-stall-triage` |
| scout 跑完没写 issue | 卡 summary；它是不是判成「没有尾巴」——那也可能是判断失误 |
| grooming issue 忘了合并 | `gh issue list --state open --label grooming` 就是待合并队列本身 |

## 上线前的两件手工事

1. 在仓库建一个 label：`grooming`。
   注意不要用 `weka-` 前缀——webhook 的 `strip_labels` 会在对象关闭时摘掉一切
   `<target_label>-*` 的标签。
2. 重启 `github-webhook.service` 让新逻辑生效。

## 已知边界

- 批次清单里的编号如果指向一个被删掉的 PR，scout 会在卡上 block，等人处理。
- 一次批次里某个 PR 判断失误（漏了尾巴或报了假尾巴），没有自动复核机制。grooming issue 是普通
  issue，owner 看得到、改得动、关得掉。
- 同一张卡被 `block` 之后，后续 PR 会开新卡（因为它的状态不是 `ready`），所以不会重演「后来的
  事件全被一张停住的卡吞掉」。但那张 block 的卡里未处理的编号需要人来决定去留。
