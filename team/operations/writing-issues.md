# writing-issues：jsmind-v2 的 issue 写作补充

共享的 issue 写作规范在 ethos 仓库的 [`teams/issue-writing.md`](https://github.com/hizzgdev/ethos/blob/main/teams/issue-writing.md)：8 步流程、标题语言、七块固定英文标题、正文格式规则 1–5、自检和创建方式，以那里为准。写 jsmind-v2 的 issue 时先读它，再看本文的 jsmind-v2 特有部分：标题补充、提交类型、创建时的指派和标签、版本判断规则 6，以及规则的反例出处。

## jsmind-v2 的标题补充

- 除 `<type>(<scope>): <subject>` 外，补丁单还可以用 `followup: <subject>`。
- #502 的标题 `followup: docs still call a tone 语气 while the tutorials say 色调` 曾夹了中文，改成了 `followup: docs still call tone by a different Chinese name than the tutorials`（`gh issue edit <n> --title "…"` 改标题是免费的）。标题纯英文 ASCII 的规则和自检命令见共享规范。

## jsmind-v2 的提交类型

提交类型按 [`commit-types.md`](../conventions/commit-types.md) 那张表选。要点：**类型说的是它对「发布出去的东西」做了什么**，发布出去的东西是 `package.json` 的 `files` 列出来的那些（由 rollup 从 `src/` 编译）；只有改了 `src/` 的文件，才能用 `feat` / `fix` / `refactor`。`docs` 只指用户读的 API / CLI 文档（`docs/{zh,en}/guide`、`docs/{zh,en}/reference`），需求、设计笔记、约定、团队流程不是 `docs`；混合、无法归类的落到 `team`。2.1.0 那个窗口是这条规则的度量：35 个提交里只有 6 个改了产物，而 12 个 `feat`/`fix` 里有 7 个一个 `src/` 文件都没改。

## jsmind-v2 的创建方式

```bash
gh issue create \
  --title "feat(scope): English subject" \
  --body-file /tmp/issue-body.md \
  --assignee hizzgdev
```

- **不传 `--label`（特指 `weka`）**：`weka` 是开工触发键，不传它，issue 就静默等 owner 审阅；owner 决定开工时自己加 `weka` + 改 assignee。这条只约束 `weka`——别的用途的标签不在此列。例如对账流程用 `grooming` 做队列抓手（`gh issue list --label grooming` 取出待处理队列）：它不建实现卡，但会 arm settle 的防抖——贴标签把触发时刻往后推 `settle_window_seconds`（缺省 600 秒），队列安静满这么久之后 settle 统一收尾，照打不误。
- 其余创建规则（`--body-file`、标题英文、七块标题固定英文）见共享规范。

## 规则 6：版本判断按「是否发布过」，不按「是不是 breaking」

**要求**：2.x 还在 preview 线，没有兼容承诺，所以「算不算 breaking」不决定版本号——删掉一个已经发布过的选项走 minor，不升 major。真正要回答的是「用户见过没有」，依据是能证明发过没发过的命令（`git show v<last>:src/cli/options.ts`、`git tag --list`），不是印象。只在 unreleased window 里生灭、用户从没见过的改动，才可以不算 breaking。标注格式与发版步骤分别在 [versioning-conventions.md](../conventions/versioning-conventions.md)、[npm-release.md](npm-release.md)，这里不重复。

**反例**：issue #189 由「2.x 在 preview 线、没有兼容承诺」推出「既不升 major，也不写 `### Breaking` 一节」，于是 `--focus` 被删掉这件事差点只留在 feature 列表里。owner 在 `releases/2.2.0.md:14` 的行内评论要求加回来：「这里也可以加上 breaking，在这里提一下 --focus 被删掉了」（PR #190）。换成「发过没发过」来判断就一致了：issue #189 自己已经用 `git show v2.1.0:src/cli/options.ts` 证明 `--focus` 在 v2.1.0 就发布过，用户会撞上，所以它必须写进 Breaking；版本号仍是 2.2.0 minor。

---

## 反例（对应共享规范的规则 1–5 和本文规则 6）

> 每条规则都挂一个这个仓库真实发生过的反例，出处可核（`gh issue view <n>`、`gh pr view <n> --comments`、`git show <sha>`）。规则的要求写在共享规范和上文规则 6 里，这里保留反例。

### 共享规范规则 1 的反例：每条验收标准都要写出让它变红的方式

**反例**：2.1.0 发版（PR #161）第 1 轮。交付的正文是一句「`Since: 2.1.0` now sits on everything this release adds」。评审只能拿 `grep` 加逐页实查把调查重做一遍，结果找到三处没标：`mind` 子命令表里的 `set-style` 行、`JSMIND_BROWSER_START_MS` 的四个位置、`context` 的文档级 `style` 摘要（`docs/{en,zh}/guide/cli.md`、`docs/requirements/v2-cli.md` §5.1）。「该标而没标」在这个仓库没有任何自动检查：`scripts/check-version-refs.mjs` 只拦 `Since:` 之外的三段版本号，缺标它不管。同一件事在 2.2.0 的 brief（issue #189）里改成了可核对的形式——先给基线 `v2-cli.md` 3、`zh/guide/cli.md` 2、`en/guide/cli.md` 2，要求补完读到 4 / 3 / 3，再加一句「把三处标记里的任意一处删掉，上面那条 `grep -c` 的数字必须对不上」。PR #190 的正文里直接贴了基线与补完后的计数，评审不必重查。

### 共享规范规则 2 的反例：检查类任务的交付是逐项状态，不是一句总结

**反例**：还是 PR #161 的同一份交付。「sits on everything」与实况差三项，评审的原话是「body 里『`Since: 2.1.0` now sits on everything this release adds』与上面 1–3 冲突。标完以后同步这句，或者把它改成逐项清单」。第 2 轮改成 6 行 `Item | Where` 表之后，6 行与 diff 一行不缺，逐条复核才有可能。补进正文的注释把这个形状说清楚了：「The table is the list, one row per item, so "everything" is checkable instead of asserted」。

### 共享规范规则 3 的反例：涉及「现在是什么行为」的断言，写的人先跑一遍

**反例**：issue #189 的正文断言「照旧敲 `--focus` 会静默退回全量树」，是照代码推的，没跑。PR #190 在 head 的 `dist/` 上实测 `jsmind context m.json --focus "Earth"`：stderr 是 `unknown option for "context": --focus (--strict makes this an error)` 加 `Unexpected arguments: Earth`，exit 2，不是「静默退回」；只有裸 `--focus`（不带值）才走那行警告加全量树、exit 0。同一个形状还出现过一次自述：issue #215 开头记着自己上一轮的检索错误——结论「`tutorials/` 整个目录没有引用」错在模式上（用的是 `grep "jsmind export"`，而教程写的是 `npx jsmind@2 export …`，中间隔着 `@2`），换成 `grep -rnE "jsmind(@2)? +export( |$)"` 之后全仓 39 处。

### 共享规范规则 4 的反例：交付物是文字时，给逐字替换文本

**反例**：PR #173 的正文在两个连续回合里改的是同一批句子。第 2 轮的要求是「第三点按 guide 的措辞改写并带上两个反例」，没有旧句新句；改写后的「由同一个函数生成（不是"长得像"）」在第 3 轮被发现与同一份 PR 的 guide 已经改成的「同一形状，不一定是同一条记录」互相矛盾——一份 PR 里两套说法，还得再改一次，而那一轮要改的文件一行没动。同一形状在非文字的交付上也出现过：PR #207 的目标写成「换成 docs 和 tutorials 的样式」，交付后 owner 的评论是「现在看你把 docs 和 tutorails 改得也不太好了」，随后逐项重列三个面的标题与右侧功能区。

### 共享规范规则 5 的反例：边界要写「不许做什么」

**反例**：一次 `git add -A` 把 vim 的 `.config.json.swp` 一起提交了——那是 weka webhook 配置的 swap 文件，带着 HMAC secret。brief 写了要做什么，没写不许碰什么。仓库里留下的防线是 `.gitignore` 的 `*.swp` / `*.swo` / `*.swn` 与那行注释「never commit these — they can carry file contents」（`git log -S'never commit these' -- .gitignore` → `e186963`）。写对了的形状见 issue #215 的「不要动的」：`releases/2.1.0.md`、`team/archive/**`、`tmp/**`、教程里的行为描述数字、配图与 assets，逐项点名。

### 规则 6 的反例

见上文「规则 6」一节的 **反例**。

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
| [`ethos: teams/issue-writing.md`](https://github.com/hizzgdev/ethos/blob/main/teams/issue-writing.md) | issue 写作共享规范（规则唯一来源） | 先读它，再读本文 |
| [`commit-types.md`](../conventions/commit-types.md) | 提交类型表 | 末尾选类型 |
| [`ethos: teams/weka/workflow.md`](https://github.com/hizzgdev/ethos/blob/main/teams/weka/workflow.md) | weka 派发机制、开工、链条规则 | 拆任务、开工 |
| [`jsmind-review/SKILL.md`](../automations/skills/jsmind-review/SKILL.md) | 评审侧标准：Claims to verify, not read | 写作侧与评审侧配对，不互相复制 |
