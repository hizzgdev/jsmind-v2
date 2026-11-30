# Which profile runs a kanban card, and which model it uses (verified 2026-11-22)

A card is executed by the profile named in its **assignee** field. On the `jsmind-v2` board
there are two, each with its own complete `config.yaml` under `~/.hermes/profiles/<name>/`
(not inherited from `default`, so changing the default profile's model does not reach them):

| profile | role | SOUL |
|---|---|---|
| `cody` | developer | `team/automations/weka/SOUL.cody.md` |
| `reed` | reviewer | `team/automations/weka/SOUL.reed.md` |

Both currently run `deepseek-v4.1-flash` on provider `alibaba`, base_url
`https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`, auxiliary tasks
`qwen3.8-flash` — the same trio as the `default` profile.

Measured `hermes kanban --board jsmind-v2 assignees`: `reed` done=44, `cody` done=1, while
`team/automations/weka/config.json` has `"assignee": "cody"`. So dev cards get reassigned in
practice, and `reed` is the profile whose model matters most.

## Changing the model

### All profiles at once

`~/.local/bin/hmodel` does the loop, on `default` plus every profile directory that has a
`config.yaml`, through `hermes config set` (formatting preserved, `.good.<ts>` copies in
`backups/config/`):

- `hmodel --targets` prints the route table (name | model id | provider | base_url);
  `hmodel --show` prints it per profile with a TARGET column, so "which route am I on" is one
  command.
- `hmodel alibaba` / `hmodel deepseek` switch every profile to one of two routes that both serve
  DeepSeek V4.1 Flash: `deepseek-v4.1-flash` on `alibaba` via the Token Plan endpoint, and
  `deepseek-flash` on `deepseek` via `api.deepseek.com`. Both ids were read from the endpoints'
  own `/models` (2026-11-26), and both routes answered a one-shot turn after the switch.
- `hmodel <model-id> [--provider p] [--base-url u]` is the ad-hoc form; `--only a,b` narrows the
  set; `--dry-run` prints the plan. Explicit flags win over the table, so
  `hmodel alibaba --base-url <x>` is a one-off rather than a table edit.
- No fallback-chain handling, on purpose: the owner wants quota exhaustion to fail loudly and
  decides the switch himself.
- Three profiles take ~15 s because each `hermes` invocation costs ~2 s.
- **Switching routes drops `model.api_mode`.** `hermes config set model.provider` /
  `model.base_url` runs the endpoint-change cleanup in `clear_model_endpoint_credentials`, which
  pops a stale `api_mode` so the new provider is not driven with the old transport. It is
  auto-detected on the way back and both routes ran fine without it, but if the pin matters re-add
  it after switching: `hermes config set model.api_mode chat_completions`.
- It reports kanban cards carrying a per-task `model_override`, which keep their pinned model
  regardless of the profile default.

Per profile (the default for every future dispatch):

```
hermes -p cody config set model.default <model>
hermes -p cody config set model.provider <provider>    # and model.base_url when the provider changes
hermes -p cody config get model.default                # or: hermes profile show cody
```

**`-p` is the flag; `HERMES_PROFILE=cody hermes config path` does NOT redirect** — verified, it
still prints `~/.hermes/config.yaml`, and `config get model.default` returns the default
profile's value. A wrapper alias exists per profile (`~/.local/bin/cody` → `hermes -p cody`).

Per card, without touching the profile:

```
hermes kanban set-model <task_id> <model> --provider <provider>
hermes kanban set-model <task_id> none    # clear, back to the profile default
```

Its own `--help` says "takes effect on the next dispatch". A worker is a separate process that
reads its config at start, so a running card keeps the model it began with.

**No gateway restart is needed after editing a profile's config.** The dispatcher runs inside the
gateway, but `_worker_profile_scope` + `load_config` in `kanban_db_dispatch.py` read the assignee's
`config.yaml` at spawn time, and each worker is a fresh interpreter running
`hermes_cli.main` with `HERMES_HOME` pointed at that profile — so the change lands on the next
dispatch tick (`dispatch_interval_seconds`, 60 s here), not on a gateway restart.

## 写 brief：让 cody 第一次就做对

owner 要求「创建个 issue 让 cody 来做」时，不是把口头需求转述一遍，而是交一份能直接执行的施工单。
按仓库 `commit-types.md` 取标题，`weka` 标签加 assignee 缺一不可（见上）。正文里这五件都要有：

1. **file:line 锚点，并写明对齐的 commit。** cody 在另一个工作树里按行号动手，行号漂了就是白改。
   「行号是 `<sha>` 上的」这句自己写，不要让对方去猜。
2. **「改什么」与「不做的事」分开。** 排除项不是客套：不写清的话，一个抽配置的卡很容易顺手把
   60 多处内容链接一起改了。把「这次不改 X」单独成节，附一句为什么（值没变、改了是无意义的 diff）。
3. **点名会撞红的测试，并写「改断言，不要删」。** 这个仓库有若干「断言源码里存在某段字面量」和
   「固定了旧设计决策」的测试，重构必然撞上；不说这句，worker 会去迁就测试而不是迁就需求。
4. **验收要能从产物量出来。** 「构建产物与 master 逐文件相同（build 两次 `diff -r`）」「新地址
   `curl -I` 200」「解析后的 href 落在 `_site/...` 下」都算；截图不算。
5. **设计决定要标成提案。** 替 owner 拍板的地方（比如三面标题是否统一）写明「这是提案，另一种是这样」，
   否则 review 打回时要重写整张卡。owner 在 review 里推翻提案是常见事，逐字引他的话比复述准确。
6. **纯文案改动要把最终字符串逐字给出，并单列「不能变的」与「没法测的」。** 文案没有写错的空间，转述就是
   改写：把要贴出去的 markdown 原样放进 issue，然后分两节——「必须保持不变」（marker 行必须在第一行、
   删旧贴新、每段一行否则 GitHub 的 `breaks:true` 会把它打成一堆 `<br>`、以及本次不该动的逻辑），
   和「降级分支的措辞」。降级分支在 CI 里往往复现不了（要摘 secret 才会走到），所以要求 PR 里写明
   「这两支只做了静态检查」——不许声称跑过。
7. **brief 被推翻时，在 issue 正文末尾追加一节，不要重写。** 正文已经发出去、worker 可能已经读过，
   整段重写会把「当初为什么这么定」一起删掉。追加的固定结构：日期抬头 → 新结论 → 它替换掉上面哪几条
   → 哪几条仍然有效。cody 重做时看的是整篇，不是只有最后一段，所以「哪些还有效」必须自己写出来。

两个执行面的坑：

- **依赖要写成上下文，不要写成闸门。** 「X 没合之前别开这个 PR」读起来像「等在原地」，而卡可能就此
  以 done 结束、一行代码没动。需要排队的话，写明顺序同时也写明「现在就能做的部分」，建卡后
  `hermes kanban show <task>` 确认它真的从 `ready` 走了。
- **别在 brief 里替 worker 定义来源真相。** origin / base 这类常量指向哪个文件，就说哪个文件；
  没合就写「等它合了再开」，不要让它另写一份（多一份 origin 正是这类改造要消灭的东西）。
- **统计「哪些地方用了这条命令」时，grep 必须允许 `npx pkg@ver` 形态。** `grep "jsmind export"` 漏掉
  `npx jsmind@2 export`，于是「tutorials 目录没有引用」被当成事实写进 brief，实际教程里中英各两处——
  命令一改名，读者照抄教程就撞 usage error。先 `grep -rnE "jsmind(@2)? +export"` 扫全景，再用
  「后面跟的那个词是不是合法子命令」判断新旧（`jsmind export image` 同样会被这条 grep 命中，别把
  它当旧写法）。清单里的文件数要能对上，对不上就是漏了形态。

## 新开一个 role profile（例如 scout）

1. `hermes profile create <name> --clone-from <已有 profile> --description "..."`。用 `--clone-from` 而不是
   `--clone`：`--no-skills` 与 `--clone` / `--clone-from` / `--clone-all` 互斥（实测报错），想少带东西只能从
   一个已经瘦过的 profile 克隆。`--clone-from cody` 得到的形状与 cody 一致（同样的 `.env` 字节数、同样的
   skills 集合），而 `--clone` 会把 default 的消息通道段一并带过去。
2. `hermes -p <name> config set model.default <model>`。新 profile 不继承 default。
3. `cp team/automations/weka/SOUL.<role>.md ~/.hermes/profiles/<name>/SOUL.md`，再 `md5sum` 两边相等才算落地。
4. 需要独立看板时 `hermes kanban boards create <board> --name "<显示名>"`；`--name` 不写就只有 slug 的 Title Case。
5. 新 profile / 新板**不需要重启 gateway**：profile 在 spawn 时解析、dispatcher 每个 tick 枚举板子，建卡后
   一个 tick 内就被领取。别为了「让它发现新板」重启 gateway —— 那会掐死正在跑的 worker。

**deploy 不负责开 profile。** `weka-deploy` 的 desired-state 表列了 SOUL 的拷贝目标，但主机上没有那个 profile
时不拷贝、不创建、只在报告里说明：开 profile 是「这个流程要做什么」的决定，不是「把 master 搬过来」。同理
`github-webhook.py` 读的 `config.json`（`groom_board` / `groom_assignee` 这类分支开关）不在仓库里，加键是手工
改文件 + `systemctl --user restart github-webhook`，`secret` 字段原样保留（改前先备份，只核键名不打印值）。

## Label `weka` alone starts nothing

`team/automations/weka/github-webhook.py` gates card creation on the assignee: with the label
present but the issue unassigned it prints `[GATE] Issue #N not assigned to <login>` and returns.
That is a deliberate budget guard (anyone can label a public issue). So "file it with `weka`,
do not assign yet" is a genuine hold, and `gh issue edit --add-assignee zzgbot` is the switch
that starts work.

## 事件到卡片的那一跳

webhook 订阅了哪些事件、卡片四种状态里哪种会被自动唤醒、`review` 卡怎么踢回 `ready`、webhook
丢事件时怎么手工补卡：见 [`weka-pipeline.md`](weka-pipeline.md)。
