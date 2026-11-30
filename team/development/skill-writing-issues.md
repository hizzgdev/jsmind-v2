# skill-writing-issues：为 jsmind-v2 项目编写可执行的 issue

> **HOW。** 本文是创建 issue 的步骤流程——先做什么、后做什么、每一步怎么判断。
> [skill-task-briefs.md](skill-task-briefs.md) 是配套文档（WHAT——issue 里必须有什么），
> [weka-issue-workflow.md](../automations/weka/weka-issue-workflow.md) 讲派发机制。
> 本文不复制它们的内容，只指路。

## 读者

给 jsmind-v2 项目创建 weka issue 的人（我，以及将来任何替 agent 写 brief 的人）。

## 输入

owner 说了"建个 issue"，或者一轮讨论达成共识要落地。讨论内容就是输入——不用重新解释背景，那已经在了。

## 流程

每一步结束之后才进下一步。跳过一步的结果通常是整张卡重写。

### Step 1：刷新 repo 到最新

```bash
cd ~/repos/jsmind-v2
git fetch -q origin master
git rev-list --count HEAD..origin/master
```

落后 > 0 就先 `git reset --hard -q origin/master`。树干净不等于树最新——落后一笔提交就能让整张 issue 的 `file:line` 全差一行。

### Step 2：读取输入

- **全新任务**：owner 和我在本轮对话里讨论过的内容就是输入。提取：目标、边界、已经否掉的方向、owner 定下的硬约束。
- **父 issue 已有**：读父 issue 正文。提取：本轮子任务的范围、上一张子任务的合并状态、父 issue 里「不要做」的清单。

### Step 3：定位根因与要改的代码

读源代码，trace 调用链。这一段的交付是 `file:line` + 一句机制——不是叙事，不是猜测。

- 从现象出发，沿调用链找到第一个脱节的地方
- 每一条断言都要有实测支撑：`grep` 的结果、`curl` 的状态码、`node --test` 的输出
- 跑不了的写"未验证"，不写"应该是"

> 怎么做检索、怎么写证据，见 [skill-task-briefs.md §3](skill-task-briefs.md)——那条规则本身和它的反例都在这仓库里。

### Step 4：摸底——波及面与改动规模

**全仓 grep 受影响的所有访问点**，不靠记忆。

做三件事：

1. 搜所有受影响文件的**访问点**（`grep -rn '<pattern>' --include='*.ts' src/`）
2. 搜所有受影响文件的**测试**（`grep -rn '<pattern>' --include='*.ts' __tests__/`）
3. 搜 CLI 和序列化层有没有隐性依赖（`context` 输出、`describeStyle`、`validate*`）

产出：一份受影响文件清单 + 每个文件的预估改动行数。

### Step 5：规模判断——一张还是拆

用 Step 4 的行数估算：

| 条件 | 行动 |
|------|------|
| 总改动 ≤ 500 行，或仅涉及单文件改动时放宽到 ≤ 1000 行 | 一张 issue，直接进 Step 6 |
| 超过 | 拆任务 |

**拆任务的做法：**

a. 先建**父 issue**：标题概述目标，正文写清楚需要几个子任务（不展开细节，只列标题和边界）。assign `hizzgdev`，**不打 weka label，不 assign bot**。正文末尾写 `Next: 待子 issue #1 建完后补`。

b. 再为本轮讨论建**第一个子 issue**：详细描述（按 Step 6），assign `hizzgdev`，不打 weka label。

c. 建完子 issue 后，回过头更新父 issue：在正文末尾把子任务的 issue 号填上（`- [ ] #N 子任务 1 的标题`），`Next: #N`。父 issue 只 assign 给你，永远不 assign bot——它不是可执行任务，是计划记录。

其他子任务等前面合并后再建（见 [weka-issue-workflow.md](../automations/weka/weka-issue-workflow.md) 的链条规则）。

### Step 6：写正文——七块，按顺序填

格式用 [`skill-task-briefs.md`](skill-task-briefs.md) 的七块骨架。这里只补充每块的操作方法：

**块 1 — 现象 + 实测证据**

把 Step 3 里找到的证据贴进来。格式：`file:line` + 代码行 + 一行解释。不止一处就分条列。

**块 2 — 根因**

`file:line` + 一句机制。不叙事、不写"因为当初设计的时候"。

**块 3 — 改哪里**

逐文件 + 逐行 + 目标代码。如果代码块超过 15 行，拆成引用（`行号-行号: 改什么`）。每个文件标的改动量就是 Step 4 估算的行数。

**块 4 — 两个「不要」**

从 Step 3 的 trace 和 Step 4 的受影响文件中，找出最容易「顺手也改了」的东西。每条一句理由。这条最值钱——省一轮返工。

**块 5 — 护栏**

先找现有的相关的测试文件（Step 4 已经找到）。如果测试已经存在，引用它并说明哪条断言能拦。如果没有，给一条能变红的伪代码测试。**每条护栏都要给反证**："把 X 改回去，这条必须重新红"。

**块 6 — 不动的范围**

从 Step 4 的受影响文件清单里，把不在本轮 scope 的文件逐一点名。格式：`file: 为什么不碰`。

**块 7 — 验收**

可执行命令 + 期望输出。不给自然语言。

- `grep` 类：给期望计数或期望为空
- `node --test` 类：给测试文件路径
- CLI 类：给完整命令 + stdout 期望
- 每一个验收项，下一行写反证："如果 X 没改对，这条验收会是 ___"

提交类型写在末尾：一行 `提交类型：feat|fix|refactor|...`，按 [`commit-types.md`](commit-types.md) 的表选。选的理由不写——类型本身就是理由。

### Step 7：自检

逐条过：

- [ ] 每条验收有对应的反证（不是"检查是否正确"）？
- [ ] 块 4「不要」里点名的文件，和块 6「不动」里点名的一致、无遗漏？
- [ ] 提交类型按 `commit-types.md` 选了，且因为这个改动碰了 `src/`（或没碰）所以是对的？
- [ ] 所有 `file:line` 引用是当前 master HEAD 上的行号（不是几个 commit 之前的）？

### Step 8：创建

```bash
gh issue create \
  --title "feat(scope): English subject" \
  --body-file /tmp/issue-body.md \
  --assignee hizzgdev
```

- **不传 `--label`**：不打 weka label，issue 静默等 owner 审阅。owner 决定开工时自己加 label + 改 assignee。
- **必须用 `--body-file`**：正文含 backtick 时 `--body` 会被 shell 误解释。
- **标题用英文**：`<type>(<scope>): <subject>`，和 PR title 同规则。正文用中文。

子 issue 建完后回去更新父 issue：

```bash
gh issue edit <父 issue 号> --body-file /tmp/parent-updated.md
```

把子任务清单里对应的行勾掉，Next 指针指向刚建的子 issue 号。

---

## 与相关文档的关系

| 文档 | 是什么 | 本文怎么用 |
|------|--------|-----------|
| [`skill-task-briefs.md`](skill-task-briefs.md) | WHAT：七块的规则与真实反例 | Step 6 指路，不复制 |
| [`commit-types.md`](commit-types.md) | 提交类型表 | Step 6 末尾选类型 |
| [`weka-issue-workflow.md`](../automations/weka/weka-issue-workflow.md) | weka 派发机制与链条规则 | Step 5 拆任务、链条 |

三份文档各自管各自那层，本文只管「从零到 issue 创建完成」这个流程。
