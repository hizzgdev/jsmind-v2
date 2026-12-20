# writing-issues：为 jsmind-v2 项目编写可执行的 issue

> **HOW + WHAT。** 本文是创建 issue 的完整手册：前半是八步流程，后半是七块格式的规则与反例。
> [weka-issue-workflow.md](../automations/weka/weka-issue-workflow.md) 讲派发机制，
> [jsmind-review/SKILL.md](../automations/skills/jsmind-review/SKILL.md) 的 "Claims to verify, not read" 讲评审侧标准。

## 读者

给 jsmind-v2 项目创建 weka issue 的人（我，以及将来任何替 agent 写 brief 的人）。

## 输入

owner 说了"建个 issue"，或者一轮讨论达成共识要落地。讨论内容就是输入——不用重新解释背景，那已经在了。

## 标题语言：纯英文，不含中文字符

issue 标题（含 `followup:` 补丁单）一律纯英文：`<type>(<scope>): <subject>` 或 `followup: <subject>`。

- **不夹中文字符**，也不拿拼音充当术语。正文是中文不改变这一条——标题是索引，混进中文就变成两套措辞。
- **要指代中文术语，就用英文描述它是什么**，原词留给正文。#502 的标题曾经是
  `followup: docs still call a tone 语气 while the tutorials say 色调`，改成了
  `followup: docs still call tone by a different Chinese name than the tutorials`
  （`gh issue edit <n> --title "…"`，改标题是免费的）。
- 自检：`gh issue view <n> --json title --jq .title | LC_ALL=C grep -n '[^ -~]'` 的输出必须为空。
  `LC_ALL=C` 不能省：UTF-8 locale 下同一个表达式会把纯 ASCII 行也匹配出来，自检变成永远报错。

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

### 快速通道：跳过 Step 3–5

满足以下全部条件时，Step 3、4、5 合并为一条确认，然后直接进 Step 6：

- 改动仅涉及静态内容文件（HTML、CSS、Markdown、纯文档），不碰 `src/`
- 不涉及 CLI、API、构建、测试、发布流程
- 波及面明确（≤1 文件）

**跳过时必须在对 owner 的汇报里显式声明一句**：「本次为非代码改动，跳过 Step 3–5（波及面：单文件、无 src/ 依赖）。」没有这句声明 = 没有跳过 = 流程违规。声明本身不用写进 issue 正文——它是我对自己跳步的记录，不是给 cody 的指令。

如果条件不满足（≥2 文件、或碰了 `src/`、或涉及 CLI/API/构建），不得跳过，必须完整走 Step 3–5。

### Step 3：定位要改的代码

读源代码。这一段的交付是 `file:line` + 一句机制——不是叙事，不是猜测。

- bug：从现象出发，沿调用链找到第一个脱节的地方（根因就落在这个位置）
- 新需求：从需求出发，找到功能的落点与扩展点——加在哪个文件、接哪个接口、改哪个结构
- 每一条断言都要有实测支撑：`grep` 的结果、`curl` 的状态码、`node --test` 的输出
- 跑不了的写"未验证"，不写"应该是"

> 怎么做检索、怎么写证据，见下方「正文格式规则」§3——那条规则本身和它的反例都在这仓库里。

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

正文语言与「输入」一致：用什么语言把这事讨论出来的，就用什么语言写正文（中文讨论写中文，英文讨论写英文）。下面七个 section 标题固定用英文，不随正文语言变。

> 跨块的写作规则与反例见下方「正文格式规则」。

以下补充每块的操作方法：

**Requirement / Bug**

描述现在是什么样——需求要做什么，或 bug 的现象。把 Step 3 里找到的证据贴进来，格式 `file:line` + 代码行 + 一行解释，不止一处就分条列。跑不了的写"未验证"，不写"应该是"。

**Context / Root Cause**

需求为什么来（来源与背景）；bug 的根因。`file:line` + 一句机制。不叙事、不写"因为当初设计的时候"。

**Goals / Non-Goals**

目标性质的一句话，管行为、不管文件，形如"要达成 X；明确不做 Y"。例如：把顶部颜色改为可配置、保留当前默认值；不统一默认值。

**Changes**

逐文件 + 逐行 + 目标代码。如果代码块超过 15 行，拆成引用（`行号-行号: 改什么`）。每个文件标的改动量就是 Step 4 估算的行数。

**Do Not Change**

别碰的清单，全部落到文件粒度。从 Step 4 的受影响文件清单里，把不在本轮 scope 的文件逐一点名（`file: 为什么不碰`）；再列 trace 里最容易「顺手也改了」但实际不该改的点。每条一句理由。这条最值钱——省一轮返工。

**Tests**

先找现有的相关测试文件（Step 4 已经找到）。测试已存在就引用它、说明哪条断言能拦；没有就给一条能变红的伪代码测试。每条测试都要配反证："把 X 改回去，这条必须重新红"。

**Acceptance Criteria**

可执行命令 + 期望输出。不给自然语言。

- `grep` 类：给期望计数或期望为空
- `node --test` 类：给测试文件路径
- CLI 类：给完整命令 + stdout 期望
- 每一个验收项，下一行写反证："如果 X 没改对，这条验收会是 ___"

提交类型写在末尾：一行 `提交类型：feat|fix|refactor|...`，按 [`commit-types.md`](../conventions/commit-types.md) 的表选。选的理由不写——类型本身就是理由。

### Step 7：自检

逐条过：

- [ ] 七个 section 标题是英文，正文语言和「输入」一致？
- [ ] 标题纯英文、不含中文字符（`LC_ALL=C grep -n '[^ -~]'` 无输出），也没用拼音代替术语？
- [ ] 每条反证都在位：Tests 每条"改回去就红"，验收每项"没改对会是 ___"？
- [ ] 现状断言有实测支撑，跑不了的写了"未验证"，没写"应该是"？
- [ ] Goals / Non-Goals 是目标性质的一句话、管行为，没写成文件清单？
- [ ] Do Not Change 点名无遗漏（Step 4 清单里的 out-of-scope 文件 + trace 里容易带出的点）？
- [ ] 提交类型按 `commit-types.md` 选了，且因为这个改动碰了 `src/`（或没碰）所以是对的？
- [ ] 所有 `file:line` 引用是当前 master HEAD 上的行号（不是几个 commit 之前的）？

### Step 8：创建

```bash
gh issue create \
  --title "feat(scope): English subject" \
  --body-file /tmp/issue-body.md \
  --assignee hizzgdev
```

- **不传 `--label`（特指 `weka`）**：`weka` 是开工触发键，不传它，issue 就静默等 owner 审阅；owner 决定开工时自己加 `weka` + 改 assignee。这条只约束 `weka`——别的用途的标签不在此列。例如对账流程用 `grooming` 做队列抓手（`gh issue list --label grooming` 取出待处理队列）：它不建实现卡，但会 arm settle 的防抖——贴标签把触发时刻往后推 `settle_window_seconds`（缺省 600 秒），队列安静满这么久之后 settle 统一收尾，照打不误。
- **必须用 `--body-file`**：正文含 backtick 时 `--body` 会被 shell 误解释。
- **标题用英文，且不含中文字符**：`<type>(<scope>): <subject>`，和 PR title 同规则，细则见上节「标题语言」。正文用「输入」所用语言（中文讨论写中文、英文讨论写英文）；七个 section 标题固定英文，见 Step 6。

子 issue 建完后回去更新父 issue：

```bash
gh issue edit <父 issue 号> --body-file /tmp/parent-updated.md
```

把子任务清单里对应的行勾掉，Next 指针指向刚建的子 issue 号。

---

## 正文格式规则

> 下面每条规则都挂一个这个仓库真实发生过的反例，出处可核（`gh issue view <n>`、`gh pr view <n> --comments`、`git show <sha>`）。讲不出失败长什么样的规则没有收进来；出处对不上的反例也不写。

### 1. 每条验收标准都要写出让它变红的方式

**要求**：一条标准如果只能靠「补上」「改成」「保持」说完，它不是验收标准。要么给命令与期望输出，要么给反证：「把 X 改回去，这条必须重新红」。反证通常更值钱——一条不会红的标准，和没写差不多。

**反例**：2.1.0 发版（PR #161）第 1 轮。交付的正文是一句「`Since: 2.1.0` now sits on everything this release adds」。评审只能拿 `grep` 加逐页实查把调查重做一遍，结果找到三处没标：`mind` 子命令表里的 `set-style` 行、`JSMIND_BROWSER_START_MS` 的四个位置、`context` 的文档级 `style` 摘要（`docs/{en,zh}/guide/cli.md`、`docs/requirements/v2-cli.md` §5.1）。「该标而没标」在这个仓库没有任何自动检查：`scripts/check-version-refs.mjs` 只拦 `Since:` 之外的三段版本号，缺标它不管。同一件事在 2.2.0 的 brief（issue #189）里改成了可核对的形式——先给基线 `v2-cli.md` 3、`zh/guide/cli.md` 2、`en/guide/cli.md` 2，要求补完读到 4 / 3 / 3，再加一句「把三处标记里的任意一处删掉，上面那条 `grep -c` 的数字必须对不上」。PR #190 的正文里直接贴了基线与补完后的计数，评审不必重查。

### 2. 检查类任务的交付是逐项状态，不是一句总结

**要求**：brief 里说「N 项」，交付就得是 N 行，每行一项加该一项的证据（命令输出、`文件:行`、页面锚点）。「都改了」和「漏了三项」在文本上长得一模一样，验收方只能选择相信或者选择重来，而重来的成本通常等于从头做。

**反例**：还是 PR #161 的同一份交付。「sits on everything」与实况差三项，评审的原话是「body 里『`Since: 2.1.0` now sits on everything this release adds』与上面 1–3 冲突。标完以后同步这句，或者把它改成逐项清单」。第 2 轮改成 6 行 `Item | Where` 表之后，6 行与 diff 一行不缺，逐条复核才有可能。补进正文的注释把这个形状说清楚了：「The table is the list, one row per item, so "everything" is checkable instead of asserted」。

### 3. 涉及「现在是什么行为」的断言，写的人先跑一遍

**要求**：命令和输出一起贴进 brief。跑不了的（要凭据、要生产环境、要等很久）就明写「未验证」，让执行的人自己确认——「未验证」是一句可以说出口的话，从代码推出来的结论不是。

**反例**：issue #189 的正文断言「照旧敲 `--focus` 会静默退回全量树」，是照代码推的，没跑。PR #190 在 head 的 `dist/` 上实测 `jsmind context m.json --focus "Earth"`：stderr 是 `unknown option for "context": --focus (--strict makes this an error)` 加 `Unexpected arguments: Earth`，exit 2，不是「静默退回」；只有裸 `--focus`（不带值）才走那行警告加全量树、exit 0。同一个形状还出现过一次自述：issue #215 开头记着自己上一轮的检索错误——结论「`tutorials/` 整个目录没有引用」错在模式上（用的是 `grep "jsmind export"`，而教程写的是 `npx jsmind@2 export …`，中间隔着 `@2`），换成 `grep -rnE "jsmind(@2)? +export( |$)"` 之后全仓 39 处。

### 4. 交付物是文字时，给逐字替换文本

**要求**：旧句、新句、一句理由，三样都要。只说「把这段改得更清楚」，评审能判断的就只剩口味，而口味没有终局：每一轮都要重新猜口径，改出来的措辞还可能和同一份改动里别处的文字对不上。

**反例**：PR #173 的正文在两个连续回合里改的是同一批句子。第 2 轮的要求是「第三点按 guide 的措辞改写并带上两个反例」，没有旧句新句；改写后的「由同一个函数生成（不是"长得像"）」在第 3 轮被发现与同一份 PR 的 guide 已经改成的「同一形状，不一定是同一条记录」互相矛盾——一份 PR 里两套说法，还得再改一次，而那一轮要改的文件一行没动。同一形状在非文字的交付上也出现过：PR #207 的目标写成「换成 docs 和 tutorials 的样式」，交付后 owner 的评论是「现在看你把 docs 和 tutorails 改得也不太好了」，随后逐项重列三个面的标题与右侧功能区。

### 5. 边界要写「不许做什么」

**要求**：落到发布现场、外部系统、生产数据、git 提交范围时，「要做什么」永远不完整。写清不许碰什么，并给一条能核对的命令（`git status --short` 的文件清单、`git diff --stat` 的范围），别指望执行的人自己推断哪些文件是禁区。

**反例**：一次 `git add -A` 把 vim 的 `.config.json.swp` 一起提交了——那是 weka webhook 配置的 swap 文件，带着 HMAC secret。brief 写了要做什么，没写不许碰什么。仓库里留下的防线是 `.gitignore` 的 `*.swp` / `*.swo` / `*.swn` 与那行注释「never commit these — they can carry file contents」（`git log -S'never commit these' -- .gitignore` → `e186963`）。写对了的形状见 issue #215 的「不要动的」：`releases/2.1.0.md`、`team/archive/**`、`tmp/**`、教程里的行为描述数字、配图与 assets，逐项点名。

### 6. 版本判断按「是否发布过」，不按「是不是 breaking」

**要求**：2.x 还在 preview 线，没有兼容承诺，所以「算不算 breaking」不决定版本号——删掉一个已经发布过的选项走 minor，不升 major。真正要回答的是「用户见过没有」，依据是能证明发过没发过的命令（`git show v<last>:src/cli/options.ts`、`git tag --list`），不是印象。只在 unreleased window 里生灭、用户从没见过的改动，才可以不算 breaking。标注格式与发版步骤分别在 [versioning-conventions.md](../conventions/versioning-conventions.md)、[npm-release.md](npm-release.md)，这里不重复。

**反例**：issue #189 由「2.x 在 preview 线、没有兼容承诺」推出「既不升 major，也不写 `### Breaking` 一节」，于是 `--focus` 被删掉这件事差点只留在 feature 列表里。owner 在 `releases/2.2.0.md:14` 的行内评论要求加回来：「这里也可以加上 breaking，在这里提一下 --focus 被删掉了」（PR #190）。换成「发过没发过」来判断就一致了：issue #189 自己已经用 `git show v2.1.0:src/cli/options.ts` 证明 `--focus` 在 v2.1.0 就发布过，用户会撞上，所以它必须写进 Breaking；版本号仍是 2.2.0 minor。

### 反例出处

| 规则 | 反例 | 出处 |
| --- | --- | --- |
| 1 | 「已标好」无法核对，实查漏三处；缺标没有自动检查 | PR #161 评论第 1 轮「必须改」1–4、`scripts/check-version-refs.mjs`；对照 issue #189 验收与 PR #190 正文 |
| 2 | 一句总结代替逐项清单，第 2 轮才改成表 | PR #161 评论第 1 轮第 4 条、第 2 轮复核 |
| 3 | `--focus` 静默回落的断言，实测 exit 2；另一次是错误 grep 模式 | issue #189 正文、PR #190 正文与评论；issue #215 开头 |
| 4 | 同一批句子改了两个回合；界面目标只给了参照物 | PR #173 评论第 2、3 轮；PR #207 的 changes-requested 评论 |
| 5 | `.swp` 带 secret 随 `git add -A` 进提交 | `.gitignore` 的 `*.swp` 行（`e186963`）；写对了的形状见 issue #215「不要动的」 |
| 6 | preview 线推出「不写 Breaking」，owner 加回 | issue #189 正文、PR #190 在 `releases/2.2.0.md:14` 的行内评论 |

---

## 与相关文档的关系

| 文档 | 是什么 | 本文怎么用 |
|------|--------|-----------|
| [`commit-types.md`](../conventions/commit-types.md) | 提交类型表 | Step 6 末尾选类型 |
| [`weka-issue-workflow.md`](../automations/weka/weka-issue-workflow.md) | weka 派发机制与链条规则 | Step 5 拆任务、链条 |
| [`jsmind-review/SKILL.md`](../automations/skills/jsmind-review/SKILL.md) | 评审侧标准：Claims to verify, not read | 写作侧与评审侧配对，不互相复制 |
