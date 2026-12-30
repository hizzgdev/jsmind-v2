# weka cards, comments and deploy

The mechanics behind the issue→card→PR loop for this repo. Read this before proposing a change to
ethos's `teams/weka/` or explaining why a card did or did not move.

## The gate: what actually creates a card

- An issue card is created only when the issue carries the `weka` label **and** `zzgbot` is among its
  assignees. The label alone is inert — the bridge prints `[GATE] ... not assigned to zzgbot` and returns.
- Consequence, and the convention to follow: a tracker/planner issue stays **unassigned** (or assigned to
  the owner) precisely so it cannot spawn a worker. "Draft an issue for review" = assign the owner;
  "start" = reassign to `zzgbot`. Assignee is the state machine; the label is only the marker.
- If the issue is already with the implementer, a comment from the owner routes to that worker's card; if it
  is still an owner-side thread, the comment should route to the worker attached to it instead. Decide
  the routing by assignee before adding any per-status logic.

## Where a GitHub comment actually lands

| card state | what happens to a comment appended now |
|---|---|
| `ready` | not claimed yet; the worker's first `kanban_show()` returns comments, so it is in context |
| `running` | `inject_new_comments_from_env` (`tools/kanban_tools.py`) polls the worker's own task every ~6s and `agent.steer()`s new comments in out-of-band, mid-run |
| `review` | parked for the reviewer; the dispatcher's review lane claims it (`claim_review_task`, review→running) and the reviewer's first `kanban_show()` reads the comments |
| `done` | no open card — a new card is the only way to reach anyone |

- So appending a comment to any **open** card is enough. No extra "wake" command is required. The six-second
  bound is a polling interval hooked on agent activity, not a delivery guarantee: a worker inside one long
  tool call receives the note when that call returns.
- The injector skips comments authored by the same profile (echo guard), so a bridge writing markers must
  use its own author name.
- Residual hole to name when designing: a comment that arrives between the worker's last poll and
  `kanban_complete` lands on a dead card. Mitigation is a "re-read the card before you hand off" line in the
  SOUL, not a different command.

## Commands people confuse

- `reopen-review` = `review → ready/todo` and **restores the implementer**. It means "send it back to whoever
  built it", never "wake the reviewer". It is a human tool, not part of an automatic path.
- `request-changes` requires the card to be `running` (hard-checked in `kanban_db.py`); it is the reviewer's
  command mid-review, not something a webhook can call on a parked card.
- `kanban comment` works in any state, including `review` and `done`. Writing is never the problem; having a
  live reader is.

## 阻塞的卡：原因两类，修法相反

读原因：`hermes kanban --board X show <id>` 的 `blocked @<assignee>` 事件行只是摘要，正文在**下一行**
（`grep -A3 "blocked *@"`）。

**一、权限不够（典型：force push）。** worker 跑在 `-q` 会话里，`approvals.single_query_mode` 默认
`deny`，而 `tools/approval_detection.py` 把 `git push … --forc*` / `-f` 标成危险命令 —— 命令当场被拒，
卡片 `block`。这不是 bug，也没有“按 pattern 放行”的开关：`approvals.deny` 只能加黑，唯一的总闸是
`single_query_mode: "approve"`，它会把 `rm -rf` / `git reset --hard` / `sudo` 一起放行。不要为了一个
force push 去开它。

先问「这条需求值不值得重写历史」。若确实要推（例如分支被压成一条干净提交），人来做，并且先证明只
动了历史、没动树：

```bash
cd .worktrees/<task>
BR=$(git rev-parse --abbrev-ref HEAD)
git rev-parse origin/$BR^{tree} HEAD^{tree}      # 两个 tree 必须相等
git diff --stat origin/$BR HEAD                  # 空
git push --force-with-lease origin HEAD:refs/heads/$BR
hermes kanban --board jsmind-v2 comment <task> "人已代推，<sha> 已 force-push，树未变"
hermes kanban --board jsmind-v2 unblock <task>
```

**二、等 owner 敲定（最危险的一类，因为静默）。** 卡是对的，缺的是记录：决定只活在一条 inline
comment 里，下一轮 worker 读 issue 正文读到的是旧契约，于是又按旧契约做一遍。修法是把决定写回
`gh issue edit <n> --body-file`，并把它改到的每一处都改到（默认值、`DEFAULT_OPTIONS`、验收、反证表、
代码示例），然后 `unblock`。

worker 一侧的规则（写进 SOUL 才算数）：**结论取决于 owner 的决定时，先发 PR 评论、再 block，顺序不能
反**。评论首行固定 `## 需要 owner 决定：<一句话>`，正文写「要定什么 / 每个选项的后果 / 请在本 PR 回复」，
带 `@<owner>`；`kanban_block` 的 reason 首行放这条评论的 URL。埋在一份长 review 正文里的请求等于没发
—— owner 只能从一次状态查询里才知道卡停了。

## 过程标签：labels.py 推导，不要手打

`queue` / `working` / `reviewing` / `blocked` 由 ethos 的 `teams/weka/scripts/labels.py` 从看板推导（和其它
流程共用的名字，不带团队前缀）；没有第五个过程标签，审查完成是卡片状态，不是标签。所以：

- **任何过程标签都不要手工 `gh api … /labels` 加。** 它活到下一次对账就被擦掉；两次对账之间，手打的和脚本
  算的会同时存在——一个 PR 同时挂 `queue` + `working` + `reviewing` 就是这么来的，不是 bug。
- `queue` = 「没有人在做它」，既覆盖 `ready`（等实现者领取）也覆盖 `review`（等审查者领取）。
- 阶段由 `(status, assignee)` 决定：`running` + cody = working，`running` + reed = reviewing，其它 assignee
  跳过（不猜成 reed）。`done` / `archived` 只擦不加；已 closed 的对象不碰。
- 合并 ≠ 生效：`labels.py` 要在三个 profile 的 `config.yaml` 里注册 `post_tool_call` 钩子并进 allowlist 才会
  跑。缺这一步，标签仍然只由人（和 SOUL 里的步骤）手写，对账代码在 master 上也等于没有。
- 钩子是主机侧配置，仓库里没有副本：ethos 的 `teams/weka/skills/weka-deploy/SKILL.md` 的 desired state 表目前只有 SOUL / profile 技能 /
  webhook 三行，**不含 `hooks:` 块**。部署后逐个 profile 验：`hermes -p <p> hooks doctor` 全绿才算装上。
  命令字符串要与 `~/.hermes/shell-hooks-allowlist.json` 逐字相同（allowlist 的 key 是 `(event, command)` 对）。

## 后续工作：开 issue，不要建卡

`kanban_create` 对 worker 是**允许**的（Hermes 只拒 `delegate_task` 的子会话，框架甚至明说 worker 可以派生
后续工作）。但本流程只有一个合法的建卡者：webhook。worker 建的卡不满足 `^#<n>:` 的标题形状，`refs_for()`
会跳过它，它后来开的那个 PR 也没人管标签。

- 需要单独 PR 的后续工作 → `gh issue create`（写法见 `team/operations/writing-issues.md`，不 assign 给 zzgbot），卡由 webhook 建；issue 顺带让
  那个 PR 有 `Closes #N`。
- 只是给人留个提醒 → 写进 PR body 的「需要人来做」，或 `kanban_comment`，不建卡。
- 要硬拦这个工具只能靠 `pre_tool_call` 钩子：Hermes 里**只有 `pre_tool_call` 能阻断**（`exit 2`，或 stdout
  `{"decision":"block","message":…}`），`post_tool_call` 只能观测；`fail_closed: true` 才保证脚本自己出错时
  也拦。`approvals.deny` 管的是命令文本，不是工具，够不着它。

## 把 master 合进 worker 分支

master 天天在动，分支落后两个提交就可能和刚合并的 PR 撞同一批文件——
`gh pr view <n> --json mergeable,mergeStateStatus` 返回 `CONFLICTING DIRTY` 就是撞了。

- worker 没有 force push 权限，所以它用 `git merge origin/master` 整合；落库时仓库走 squash merge，master
  的历史仍然是线性的。不要为了「一条提交」要求它 rebase。
- 合完必须对一次 base：`git diff origin/master -- <本 PR 改过的文件>` 只能出现自己的新增。上一次「把别人刚
  合的修复整块覆盖回去」就是这么发生的（`git diff` 里出现 `-` 行没人注意），而 review 要等到下一轮才发现。

## SOULs: source of truth vs live copy

- Source of truth is in ethos: `teams/weka/SOUL/SOUL.<profile>.md`. A new profile means a new file
  there, so its rules are reviewable like code.
- The live file (`~/.hermes/profiles/<p>/SOUL.md`) is a **copy**; it does not follow the repo. The webhook is
  a running systemd user unit; a merge does not restart it.
- After merging anything under ethos's `teams/weka/`: run the `weka-deploy` skill in ethos
  (`teams/weka/skills/weka-deploy/SKILL.md`; overwrites the copies,
  hash-compares, restarts the unit), **then exercise the change once** — create one card by hand and watch it
  dispatch. Without the rehearsal, "profile not registered" / "board dispatcher never started" surfaces only
  on the next real event, as "I merged it and nothing happened".
- The `weka-deploy` skill in ethos explicitly does not manage `~/.hermes/config.yaml`; a new board's dispatcher and the gateway
  restart are human steps outside any PR.

## Bridge entry points worth knowing before proposing a fix

- `handle_issue` — issue card creation; gated on label + assignee.
- `handle_issue_comment` — opens with `if not issue.get("pull_request"): return`. Comments on plain issues are
  dropped, so any workflow built on issue conversations needs a branch added there.
- `handle_pr` — on `closed` it closes the card, cleans the branch and strips labels; `merged` is in hand at
  that point, which is the natural hook for "advance the chain".
- `_create_rework_card` — annotates an open card or creates one. It does **not** branch on status, so any
  status-specific behaviour has to be written explicitly rather than assumed.

## Chain bookkeeping that survives sessions

- A multi-step plan lives in a tracker issue, not in session memory: ordered checklist (one box per card/PR),
  each child issue ending in `Next: #N`, plus a resume protocol written for a session that has lost its
  context ("first unchecked box, check the board, do not advance past an unmerged PR").
- Advance one step per merge, with the owner's review as the gate. Opening the next issue, or a parallel
  branch, before the previous PR merges turns the chain into a branch stack where every review change
  cascades downstream.

## Auditing a renamed CLI command

- A literal `grep "jsmind export"` misses `npx jsmind@2 export` — the version tag sits between the words — and
  the tolerant `jsmind(@2)? +export` also matches the *new* spelling. Use both, and for a completeness check
  exclude the new form: `grep -rnP "jsmind(@2)? +export +(?!image\b|html\b)"`.
- Sweep the places a reader actually copies from, not just the reference pages: tutorials, the skill's
  session references, README(s), CI scripts, and the team/roadmap docs. Missing the tutorial means the docs
  look clean while the walkthrough every reader follows still teaches the old command.
