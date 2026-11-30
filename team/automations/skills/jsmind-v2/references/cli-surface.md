# CLI 命令面：现状约束，以及为什么格式要当子命令

改 `jsmind` 的命令、选项或 help 之前先读这页。这里的每一条都在树里核对过；凭记忆改会撞红
`__tests__/cli/**`，而那些断言守的是约定，不是字面量。

## 现状

- 顶层六个：`create` / `validate` / `export` / `context` / `mind` / `node`。help 分三组（跨边界、
  结构、节点属性），新增命令要决定进哪一组。
- `export <file> <out.png>` 用**位置参数**带输出路径。全局 `--output` 的 help 明写只给 mind/node
  的写入子命令用，`create` 和 `export` 走位置参数。
- `--type` 是**图片 MIME**（`image/png` / `image/jpeg` / `image/webp`，`src/view/export.ts` 的
  `JmImageType`），不是「产出种类」。
- 每个命令有自己的选项 allow-list（如 `EXPORT_OPTIONS`）；`--strict` 下未知选项是用法错误。
- 只有 `mind set-style` 有独立的 help 页，其余子命令的 `--help` 返回整组 help ⇒ **逐项文档无法
  从 help 抄**，只能读 `src/cli/commands/*.ts` 的 parser 和现有测试，不许发明 flag。

## 会撞红的测试

`__tests__/cli/help.test.ts` 同时钉着：help 各段的归属；`create and export take their path` 这句
（位置参数约定）；两个 guide 页里 `add-child` / `set-side` / `mind set-style` 三行的选项串逐字；
以及 `add-node` 永不出现。

⇒ 改 dispatch 或 help 之后跑 `node --test "__tests__/cli/**/*.test.ts"`；真要改约定就连那条断言
一起改（它守的是约定），不要为了绕开测试而扭曲命令面。

## 已定的方向：`export <format> <file> [out]`

格式当**位置参数子命令**，和 `mind <sub> <file>` 同形：

```
jsmind export png  <file> <out.png> [--width --height --scale --type --transparent]
jsmind export html <file> [out.html] [--title]
```

**为什么格式不当 `--type` 的取值。** 一来 `--type` 已经有 MIME 含义，再让它表示「产出种类」就是
一个 flag 两个层级；二来各格式的选项面互不重叠（png 要尺寸与像素比，html 要标题，将来的 pdf
会要页面尺寸），用 flag 就必须逐条解释「哪个取值下哪些 flag 有效」，而校验逻辑要「先看取值再决定
哪些选项合法」——这是最招人骂的一种 CLI 设计。位置参数让每个格式天然有自己的 allow-list 和 help 段。

**为什么否掉顶层 `png` / `html` 两个命令。** 格式数量会长（freemind / xmind / pdf 都在对话里），
每加一个就是一条顶层命令加一轮 dispatch、help、文档结构调整；加格式应该只是加一个取值。

**实现要点：**

- 加格式 = 注册表加一项 + 一个分支。html 分支必须在**启动浏览器之前**分叉——`export` 现在近两秒
  里大半是浏览器启动，产物拼装是纯 Node 字符串操作，不需要它。
- 裸 `export` 的兼容期：第一个位置参数是已知格式词就按新形式解析，否则按旧形式并打一行 stderr
  提示。兼容期结束就删，不要两套语法长期并存。
- `team/development/versioning-conventions.md` 里**没有**弃用政策。要做一次单向移除，先把政策写
  进那份文件，否则第一个弃用会成为唯一先例。
