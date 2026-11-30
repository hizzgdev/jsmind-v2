# 本地验证闸门与本仓库的测试调用

## 推送前的闸门只有两步

`scripts/git-hooks/pre-push` 在推之前跑 `npm run format-check`（check-eof-newline + eslint）和 `npm run type-check`（tsc --noEmit），合计约 19 秒。**全量测试和 build 不在本地跑**，它们在 CI 的同一个 job 里，针对同一个 SHA 跑一遍就够了。

要估算时用这组量级（4 GB 阿里云 ECS）：format-check 13 秒、type-check 7 秒、build 38 秒、全量测试 170 秒 / 583 用例 / 49 suites（2026-11-26 实测，`systemd-run --user --scope -p MemoryMax=2G` 下跑完没触发 OOM）。

**新文件没有尾换行是必踩的坑。** `write_file` 写出的 `.md` 末尾没有 `\n`；而 `check-eof-newline.mjs` 只检查 **tracked** 文件——所以刚写完时跑 format-check 是绿的，`git add` 之后 pre-push 才红。写完新文件先 `printf '\n' >> <file>`（或 `npm run format`），别等 pre-push 替你发现。

**不要把闸门接进管道再判退出码。** `npm run format-check | tail -4 && git commit` 里的 `&&` 看的是 `tail` 的退出码，闸门失败也照样提交（check-eof-newline 报了一个文件缺结尾换行，提交还是过去了，事后 amend）。先裸跑闸门、看 `$?`，再提交；要留完整输出就重定向到文件而不是 `| head`/`| tail`。pre-push 钩子会再跑一遍，但它跑在推送时——本地这一步是为了别把红的状态带进 commit。

## AGENTS.md 是受保护文件，写它需要逐次批准

改 `AGENTS.md`（以及同类的 agent 指令文件）会弹一个批准提示，**超时不算同意，工具会拒绝并且明说不要绕路重试**。所以约定类的东西这样落：正文写进 `team/development/<topic>.md`（沿用 `commit-types.md` 的「唯一真源、别处只指向」），`AGENTS.md` 只加一行链接，那一行留给 owner 批准。把规则正文和它的应用放在同一个 PR 的 diff 里，评审质量比塞进 AGENTS.md 更高。

**批准提示需要有人在场，没人应答就等于拒绝。** 超时不是权限模型在问「要不要做」，是那个提示根本没
人看。流程：先写；被拒就如实说清卡在哪，并交付一块**已核验的粘贴块**（见下）；用户明确说「你再试
一次，我会同意」之后再试**一次**就落地了。被拒后不要自行反复重试，也不要换路径绕（`sed`、脚本、
`execute_code` 都算绕）。核验粘贴块三件事：

- 插入位置的行号，用 `grep -n` 数出目标段前后两行的实际行号，不要照抄别处的行号。
- 注释列对齐：算 `line.index('#')+1`，与同一代码块里既有行比较。目录树是一列对齐的，差一格粘进去就是歪的。
- 描述的事实成立：目录树里提到的子目录是否真在仓库里（空目录要有 `.gitkeep`，否则 `git ls-files` 里不存在，新克隆出来没有这个目录）。

## build 不是类型闸门

`@rollup/plugin-typescript` 把 TS 诊断降级成警告：类型错误只会打出一行
`(!) [plugin typescript] TS2322: ...`，**`npm run build` 照样 exit 0**。
所以任何「把测试换成 build 会更快」的提案，都要先确认它还拦不拦类型——本仓库的答案是它不拦，`npm run type-check` 才是那 7 秒的闸门。

通用做法：**不信一个闸门，就先让它失败一次**——往源码里塞一个必然报错的赋值，跑一遍，看退出码。看到 0 就说明它只是看着像闸门。

## 测试的调用形式

```bash
npm test                                  # node --test "__tests__/!(ui)/**/*.test.ts"
node --test "__tests__/cli/**/*.test.ts"  # 按目录取子集，177 个用例约 23 秒
node --test __tests__/cli/                # 错：目录被当成单个文件，1 test / 1 fail
```

按目录跑必须带 glob。只改了一个模块时用第二种，不要从全量开始。

## pre-push 状态文件

钩子按 SHA 缓存结果到 `logs/pre-push/check-status-<sha>`：文件存在且含 `PRE_PUSH_SUCCESS` 就跳过，存在但没有这行就直接 `exit 1`。**一次被超时打断的运行会留下半截文件，此后每次 push 秒失败且日志不再更新。** 解除办法：删掉那个文件再推一次。判定逻辑本身不区分「检查失败」和「被打断」，遇到假红先看这个文件。

## 规则文件只写动作

`team/automations/weka/SOUL.*.md` 只写「做什么、按什么顺序」；状态机的理由和边界在 `team/automations/weka/README.md` 的「标签与人工审核门」一节。改规则时理由写 README，SOUL 里留一行动作。

卡与评论的机制（什么算建卡信号、评论在 ready/running/review 三种状态下怎么送达、`reopen-review` 实际打回给谁、合并后的 deploy 面与演练）见 `references/weka-cards-and-comments.md`。

## 模拟测试技能的落点

`team/automations/skills/jsmind-skill-sim/`，与 `jsmind-review`、`weka-deploy` 同构。不能放 `skills/`（`scripts/assemble-site.ts` 会整目录拷进发布站点），也不能放 `__tests__/`（`npm test` 的 glob 只收 `*.test.ts`，永远不会执行它）。
