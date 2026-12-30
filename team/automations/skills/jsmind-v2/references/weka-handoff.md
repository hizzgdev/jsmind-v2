# 把工作交给 weka worker：闸门、链条与 issue 写法

本仓库的无人值守流程是「GitHub issue → 卡片 → worker 开 PR → reed 审 → owner 合」。这里记的是交接这一层的规则，代码层的事实看别的 reference。

## 开工信号是 label + assign，单有 label 不建卡

ethos 的 `teams/weka/scripts/github-webhook.py` 的 `handle_issue()` 只在三个条件同时成立时建卡：`action ∈ {opened, labeled, assigned}`、label 命中 `weka`、**assignee 列表里含 `gate_login`（zzgbot）**。否则往 stderr 打一行 `[GATE]` 然后返回。

推论，三条都要记住：

- 规划类、tracker 类 issue 只打 `weka` 标签、**不指派** → 永远不会有卡。这正是「把计划放进 issue 但不让它开工」的做法。
- 反过来，误给 tracker 指派就等于立即派活。tracker 正文里写一句「不要 assign 给它」，防止下一个人手滑。
- 要开工就由 owner 两个一起给：`gh issue edit <n> --add-label weka --add-assignee zzgbot`。这不是建 issue 的一步——建 issue 时 assign `hizzgdev`、不打 label（见 `team/operations/writing-issues.md`），触发是 owner 拍板后另外做的。

验证真的有没有建卡，别靠感觉：`hermes kanban --board jsmind-v2 list`，对比建 issue 前后的卡片数是最快的证据（标签事件不建卡时，数字不变）。

## 一张卡一个 PR，上一个合了才建下一个

owner 是最终 review，也是硬闸门。为了提速去开并行分支是最坏的选择：那会变成 branch stack，一次 review 改动向下游级联，review 成本按层数涨。

多步计划不要留在会话里，落成 tracker issue：

- 清单用 `- [ ]` 勾选框，一项一张卡、一个 PR、一次 review。
- 每张卡的 issue 末尾写一行 `Next: #NNN`，合并后按它推进。
- 写一段**续跑协议**给「上下文已经丢了的自己」：第一步回 tracker 看第一个未勾选项；第二步 `hermes kanban list` 核对是否已有卡；第三步上一张 PR 没合就别动。
- 每张卡合并后回来勾一格。勾选框就是链条的实时状态，不是记忆。
- 决策记录写进 tracker，**含被否掉的方案和理由**。否则三个月后会有人（包括我）把已经否掉的设计重新提一遍。

**机制自动化放在手动跑通之后。** 先把「合并 → 建下一张」手动走一跳，证明指针写法和触发点没问题，再把自动激活单独开一张卡去改 webhook。自动化先上，它自己就成了第一个卡住人的东西，而那时链该长什么样还不知道。

## issue 正文该写什么

标题英文、正文中文（本仓库既有格式）。正文要能让人在不追问的情况下做完：

- **精确到文件和行号**，行号用 `grep -n` 数出来，不要照抄别处。
- **点名会被撞红的测试断言**：结构类断言（「某命令没有第二层 help」「只有 create 和 export 用位置参数」）会因为看似无关的改动翻转，提前写出来比让 worker 自己发现便宜。
- **明确的「不做」列表**：范围外的文件、不改的调色板、不加的 flag。这比正面清单更能挡住顺手发挥，review 时也省一句话。
- **验收必须能失败**：贴命令、贴断言、贴「渲染非空白」「零外链」「产物字节一致」这类可判定的东西。写不出能失败的条件，就说明这不是验收。
- **提交类型**按 `team/conventions/commit-types.md` 指定一个，并说明为什么是这一种；纯机械改动混进功能 PR 会让 diff 不可 review，两个 PR 比一个大 PR 便宜。
- **文档跟代码同一个 PR**。命令面或行为变了，`docs/**`、`tutorials/**`、`skills/**` 的写法要在同一次改完：分开做会留下一段时间仓库里文档是错的，而且 owner 要把同一件事 review 两遍。

## 需求不确定时的渠道

不确定就停，别猜：在 issue 或 PR 里 comment，`@hizzgdev`，一次把问题**编号列全**，然后停。三条硬约束：

- 不要另开会话去问，也不要私聊式地打断。
- 不许「我先按 A 做，除非你反对」——那是把决定权偷偷拿回去，而且他看到时可能已经做完了。
- 分五轮问等于五张卡的生命周期，一次问完。

同等约束也适用于我主动开口：只在卡住、需求自相矛盾、或要改 tracker 里的决策时出现，且出现在 issue/PR 的 comment 里。

## 改名或迁移交给 worker 之前：两遍清点

第一遍点数量，第二遍证明清干净了，两遍的 pattern 必须不同。

```bash
# 1. 清点：命令词 + 可选的包名后缀
grep -rnE "jsmind(@2)? +export" --include='*.md' --include='*.ts' . \
  | grep -v node_modules | grep -v _site | grep -v '.worktrees'

# 2. 复核：排除已经改好的新写法（带 kind 的形态）
grep -rnP "jsmind(@2)? +export +(?!image\b|html\b)\S" --include='*.md' --include='*.ts' .
```

两条都是踩出来的：

- 用带包名的完整写法 `grep "jsmind export"` 会漏掉 `npx jsmind@2 export`（中间隔着 `@2`）。教程正是用户照抄的地方，漏掉它比漏掉参考文档严重。
- 只用第一遍会永远「红」，因为新写法 `jsmind export image` 本身也命中旧 pattern 的前缀。复核必须用反向前瞻把新形态排掉。

写数字前先分组，`awk -F: '{print $1}' | sort | uniq -c`，然后说「N 处 / M 个文件」，不要只点名自己打开过的那两个。

不可改的历史：`releases/**`（已发布文本的副本）、`team/archive/**`、`tmp/**`。写进 issue 的「不做」，否则 worker 会把历史记录也改掉。

线上部署可能落后 master：说「线上看起来如何」之前先 `curl -s <url> | grep <class>` 确认那东西真的在部署的 HTML 里。同一类坑还有一个：`/jsmind-v2/docs/en/` 现在是几百字节的 "Page moved" 跳转壳，真正渲染的是 `guide/`。
