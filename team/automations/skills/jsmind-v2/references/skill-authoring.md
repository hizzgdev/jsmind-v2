# 写 skills/ 里的 skill：位置、闸、验收

改 `skills/jsmind/SKILL.md`、或给仓库加一个供内部测试用的 skill 时，先读这一页。它是
`agent-facing-cli` 第 8 节（skill 层怎么兜底）在这个仓库里的落地。

## 位置

- 规范是「**目录名 = frontmatter 里的 `name`，`SKILL.md` 在 skills root 下一层**」。
  `skills/jsmind/SKILL.md` 对；`skills/jsmind/tests/loop/SKILL.md` 不对——目录叫 `loop`，名字对不上，
  安装时还得手工改名，那就不算 skill 了。
- **`skills/` 会被 `scripts/assemble-site.ts` 整个 `cpSync` 到 `_site/` 并发布出去**（`SKILL_DIR = 'skills'`）。
  所以内部测试用的 harness 不能放在 `skills/` 下，不管藏多深。放 `__tests__/sim/<name>/SKILL.md`，
  安装时整目录拷成 `<skills root>/<name>/` 即可——落地即合规，中间不改名、不挪层。
- `npm test` 的 glob 是 `__tests__/!(ui)/**/*.test.ts`，`.md` 不会被当成测试收集；eslint 只管 ts/js。
  所以放 `__tests__/sim/` 不给 CI 添东西——它本来就不该进 CI，需要人加一个被隔离的 agent 才能跑。

## 闸（改完这一组全跑）

```bash
node scripts/check-skill-meta.mjs          # 结构化闸，见下
node scripts/check-eof-newline.mjs
node scripts/check-version-refs.mjs        # 只监视 docs/、skills/、src/、顶层 README
node --test __tests__/build/skill-meta.test.ts
node --test __tests__/build/pages-site.test.ts   # site 会整目录拷贝 skills/
```

`check-skill-meta.mjs` 的要求：

- frontmatter 必须有 `name`、`display_name`、`version`、`metadata.jsmind.cli`，且这个 range
  必须覆盖 `package.json` 的 version
- 必须有标题恰为 `## Commands you are most likely to forget` 的代码块，**块内每一行都被解析成命令**：
  前两个词必须在 `COMMAND_OPTIONS` 里，每个 `--flag` 必须在允许列表里。槽位用 `<file>` / `<id>`，
  可选参数用 `[...]`；**块里不能写注释、不能写续行**——续行会被当成一条命令，第一个词对不上就红
- 所以「给命令清单加一行」等于给 CLI 的可发现性加一条断言：写进去的命令必须真的存在。加完立刻跑

`check-version-refs.mjs` 只看 `docs/`、`skills/`、`src/` 和顶层 README。文件移出 `skills/` 后
不再被版本引用检查覆盖——里面一旦写了 `2.1.0` 这种字面量，就得手动留意。

## 正文里的硬规则

- **transcript 必须来自本轮实跑。** 改完参数要重跑重贴：清掉一个字段后回显的是剩下的字段（不是 `{}`）、
  `export` 的字节数随图而变。手写的「应该长这样」会被 agent 拿去比对真实输出，对不上就开始怀疑工具。
- **不写尚未实现的功能**，也不写「表在别处、去看那条命令」的指路句。表一旦也出现在本页，这句话要么
  重复下一段已有的句子，要么把两边的安排说反。
- 页面上写了 complete / every command 之类的承诺，它就是对内容的约束：漏一个命令块等于文案失实，
  而**没有任何东西会自己变红**——除非有一条断言整页包含每个命令块的测试。
- 教「flag 去 `--help` 查」之前先确认那个 `--help` 真的打印该命令的块。根帮助里承诺
  `mind --help`，而三个子命令都只打印根帮助，是曾经发生过的坑。

## 验收

单轮 fixture（`skills/jsmind/tests/`，`assert.mjs`）证明「单题会做」；
`__tests__/sim/jsmind-skill-sim/SKILL.md` 的多轮模拟证明「能干活」——八轮真实修改，产出卡点表和提案。
两者都跑：fixture 断言结构，模拟会话暴露的是「skill 在哪一步没回答，于是 agent 去猜」。

模拟的关键纪律，别省：被测 agent 不看仓库、不看 issue、不看上一轮的报告；它只出提案，落笔和复测都是别人；
**复测必须新 profile、新上下文**；**每条自述缺陷先重放再信**——「渲染器忽略折叠」这类结论，实测两次都是
假警报，真相是快照复制早了、导出的还是折叠前的副本。
