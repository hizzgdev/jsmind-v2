# groom：PR 对账流程

> 这套流程替换了原来的「每次 PR 关闭 = 一次需求梳理」。旧流程在 2026-11-29 到 12-05 之间把一张卡
> 锁死了六天。这份文档记录现在的机制、它为什么这么设计，以及哪些事它故意不做。

## 一句话

PR 合并时把编号塞进一张还没开跑的卡；scout 起来后逐个编号对账，有尾巴就写一条 `grooming` issue；
每条都带 `grooming` 标签，所以任何时候一次查询就能取出完整的待处理队列。

settle 与对账都不靠定时器；唯一的定时任务是队列全空时的 propose cron（第 4 节）。没有标签游标、没有时间窗、没有看门狗。所有状态都在 GitHub 和看板上，随时可重建。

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

### 3. 之后：settle 自动收尾

补丁单攒齐后，webhook 里的防抖触发一次 settle 收尾。scout 打 `grooming` 标签的那一刻就
arm 了这个防抖：每次 grooming 事件都把触发时刻往后推 `settle_window_seconds`
（默认 600 秒），队列安静这么久之后，settle 跑一次。

settle 是 `SOUL.settle.md` 定义的一次性 agent——不是看板上的 profile，也不是 cron job。它
全量拉 open 的 grooming issue，每条三选一：

- 事实清楚、方案明确 → 汇成一张聚合 issue（`weka` + assign `zzgbot`），cody 一个 PR 做掉；
  已并的补丁单摘掉 `grooming`，它们的编号由那个实现 PR 的正文第一行列出（连同聚合 issue 自己的编号），
  到 PR 合并时才关闭。
- 无须处理（过期 / 被后续 PR 覆盖 / 重复 / 不成立）→ 直接 close，comment 一句为什么。
- 要 owner 拍板 → comment 请 owner 决定，然后摘掉 `grooming` 交给他手动，settle 不再管。

settle 过完手的 open issue 一律摘掉 `grooming`，所以
`gh issue list --state open --label grooming` 这个查询恒等于「还没被 settle 碰过的新尾巴」，
防重复零成本。

触发链路完全由仓库文件驱动：`SOUL.settle.md` 是 settle 的唯一指令源，webhook 里
`_fire_settle` 用 `hermes -p default chat --query-file SOUL.settle.md --oneshot`
把它拉起来。换一台机器，只要仓库在、hermes 装好，settle 就能跑，没有任何主机侧手工状态；
`settle_window_seconds` 是 `config.json` 里唯一的 settle 专属键（可选，缺省 600）；队列用哪个
标签由 `groom_label` 决定，那个键与 scout 共用。

每条补丁单是轻量的四节——`## 缺什么` / `## 在哪` / `## 怎么改` / `## 从哪来`——完整写法见
`SOUL.scout.md` 的「grooming issue 的格式」。

**刻意不套 `team/operations/writing-issues.md` 的七块。** 那套是给「要做什么功能」写的需求 brief，
一行两行的修补走它，`Goals / Non-Goals`、`Do Not Change` 会写成凑数的废话，反而稀释了真正有用的两节。
补丁单的核心只有两件事：落在哪个 `file:line`，以及从哪个 PR 来。

### 4. 空闲时：propose 提议 backlog

队列全空（没有 open issue、没有在途 PR、kanban 上没有 running/review 的卡）时，一个每天
一次的 cron 触发提议器。它从 `team/development/`（milestones.md / roadmap.md）里挖
「现在可做、还没被做」的候选，挑最值得的一个，建成 proposal issue 找 owner 确认。

触发零成本：cron 先跑 `propose-route.py`（`--no-agent`，不起 agent），脚本判定三个信号——
`gh issue list open` 为空、`gh pr list open` 为空、kanban 无 running/review 卡。任一不满足
就静默退出，一分 token 不花；三样都空才 spawn 提议器。

proposal issue 带 `proposal` label、assign 给 owner、不带 `weka`——是提案，不是派活。
proposal 被否，owner 在 milestone 里删掉对应项，提议器下次就挖不到；proposal 还挂着（open）
或转成了实现（weka），open issue 就不再为空，cron 不触发。三条路闭环，不靠专用记忆防重复。

提议器的指令是 `SOUL.propose.md`，由 `propose-route.py` 用
`hermes -p default chat --query-file SOUL.propose.md --oneshot` 拉起来。

## 部件职责

| 部件 | 职责 | 触发 |
|---|---|---|
| `github-webhook.py` | 把 PR 编号并进 ready 卡的批次清单；grooming 事件 arm settle 防抖 | PR merged / grooming label 加上 |
| `SOUL.scout.md` | 逐个编号对账，写 grooming issue | 卡被 dispatcher spawn |
| `SOUL.settle.md` | 全量拉 grooming 队列，三选一收尾（并聚合 / 关无须 / 留拍板） | 防抖安静满 `settle_window_seconds` |
| `propose-route.py` + `SOUL.propose.md` | 队列全空时从 backlog 挖一个候选，建 proposal issue | cron 每天一次且三信号全空 |
| owner | 处理 settle 留下的「要拍板」补丁单；给 proposal 拍板；决定下一步做什么功能 | 需要时 |

## 这套流程刻意不做的事

- **不做规划决策。** 仓库「下一步做什么」仍由 owner 定。propose 只从 backlog 提候选、不拍板；proposal 做不做，owner 在 issue 上定。
- **合并不靠 owner 手工攒批。** settle 自动把能并的补丁单汇成聚合 issue；拿不准的（要拍板 / 不适并）留给 owner 手动，见第 3 节。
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
| grooming issue 没人收尾 | `gh issue list --state open --label grooming` 就是待 settle 的队列；settle 跑没跑看 webhook journal 的 `settle sweep` 行 |
| 提议器没起 / 没建 proposal | cron 是 `hermes cron list` 里的 `propose`；脚本日志看 `hermes cron runs`；有 issue/PR/卡在途时静默是正常，真空闲才算问题 |

## 上线前的手工事

1. 在仓库建一个 label：`grooming`。
   注意不要用 `weka-` 前缀——webhook 的 `strip_labels` 会在对象关闭时摘掉一切
   `<target_label>-*` 的标签。
2. 重启 `github-webhook.service` 让新逻辑生效。

settle 不需要单独上线：触发逻辑在 `github-webhook.py` 里，指令在 `SOUL.settle.md` 里，都随仓库
deploy；唯一的 settle 专属键是 `config.json` 的 `settle_window_seconds`（缺省 600 秒，不填也正常跑）。

propose 要三件手工事（都是主机侧，照着做即可恢复）：

1. 建 label：`gh label create proposal --color 7057ff`。
2. 把预检脚本拷进 cron 的 scripts 目录（cron `--script` 只认 `~/.hermes/scripts/` 下的真实文件，不能软链）：
   `cp team/automations/weka/propose-route.py ~/.hermes/scripts/propose-route.py`。
3. 建 cron：`hermes cron create '30 1 * * *' --name propose --no-agent --script propose-route.py --deliver local`。

脚本源码在仓库（`propose-route.py`），`~/.hermes/scripts/` 那份是 deploy 副本，更新时从 master 重新拷。

## 已知边界

- 批次清单里的编号如果指向一个被删掉的 PR，scout 会在卡上 block，等人处理。
- 一次批次里某个 PR 判断失误（漏了尾巴或报了假尾巴），没有自动复核机制。grooming issue 是普通
  issue，owner 看得到、改得动、关得掉。
- 同一张卡被 `block` 之后，后续 PR 会开新卡（因为它的状态不是 `ready`），所以不会重演「后来的
  事件全被一张停住的卡吞掉」。但那张 block 的卡里未处理的编号需要人来决定去留。
