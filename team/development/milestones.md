# jsMind v2 Milestones

> 这份文档回答「先做什么」，`roadmap.md` 回答「每一层怎么做」。
> 两份都有效：milestones 排优先级和验收标准，roadmap 存技术细节和已知的坑。
> 编号对应关系见附录 A。

## 0. 为什么重新划分

原来的 S1–S13 是按**层次**排的：数据 → 渲染 → 产物 → 交互 → Agent 接入。

工程上没问题，但它不是按**谁先受益**排的。按层次推进的结果是：
数据层、渲染层、产物层各自都完成得很好，而唯一真正验证「这东西有没有用」的
环节 —— agent 端到端画一张图 —— 排在最后。

**这个项目的目的不是做一个画图库，是让 agent 能画脑图。**

所以改成按受益者排序：

| | 受益者 | 一句话 | 判定 |
|---|---|---|---|
| **M1** | Agent | 从一句话到一张可用的图 | 没有它，项目没有存在的理由 |
| **M2** | 用户 | 拿到一个能打开、能看的成品 | 没有它，agent 画完了没人看得见 |
| **M3** | 开发者 | 编辑相关的库能力 | 没有它也能用 |
| **M4** | 往后放的能力 | 局部放大、MCP、自定义渲染、v1 迁移 | 不挡前面的编辑能力 |

**这个顺序的硬约束**：M1 没跑通之前不做 M2，M2 没跑通之前不做 M3。
理由是每一层都在验证上一层的前提 —— 如果 agent 画不出像样的图，
给用户做一个精致的查看器没有意义。

---

## M1 · Agent 能用

### 目标

**agent 从一句自然语言需求，做出一个结构合理、视觉可读、经过自检的脑图文件。**

不含 UI 编辑 —— agent 不需要。也不含用户侧交付 —— 那是 M2。

### 验收标准

> 给一个主题（例如「给我画 jsmind 的架构脑图」），agent 只用 CLI，
> **全程不手写 JSON**，产出 .json + .png，并且：
> 1. 结构上 `validate` 通过
> 2. agent 自己出图看过至少一次，并根据看到的问题做过调整
> 3. 最终产物能被人直接看懂（文字不挤压、层级清晰）

第 2 条是 M1 的核心，也是这个项目区别于「一个画图库」的地方。
UI 测试和导出能力都是为它服务的。

### 任务清单

#### M1.1 · `node set-style` —— 补齐表达能力的最后一块 ✅

CLI 能改结构、文字、折叠、换边、移动，**唯独不能改样式**。
而 `JmNodeStyle` 里有 `tone` / `fontSize` / `fontWeight`，这些是 agent
表达「这是风险节点」「这是重点」的唯一手段。

- [x] CLI 接口：`jsmind node set-style <file> --node-id <id> [options]`
- [x] 覆盖 `JmNodeStyle` 全部字段，包括嵌套的 `incoming.*`
- [x] 字段写法：点号分层级、连字符分词（`--incoming.color`），路径由 flag 名推导
- [x] 值的合法性校验：枚举从 model 的枚举读，数值为正数，颜色只要求是字符串
- [x] 清除语义：`--clear <字段列表>` 与 `--reset`
- [x] 单测：合法值、非法值、清除、嵌套字段、空块回收、dry-run
- [x] `docs/requirements/v2-cli.md` §3.3

**`set-style` 不依赖 `onNodeUpdated`。** roadmap 早期版本写过「前置是 `onNodeUpdated` 接通」，
那句是错的：`onNodeUpdated` 只影响浏览器内的实时重绘，而 CLI 改完文件后重新 export
是完整重建，不走更新路径。

#### M1.2 · `context` 看得见样式 —— 修掉 agent 的盲区 ✅

`context` 原来只输出 `id` / `level` / `text`。agent 改了 `tone` 之后看不见自己改了什么，
只能出图用视觉确认，而视觉确认有成本。

- [x] 默认输出样式覆盖，**只显示非默认值** —— 没有覆盖的节点不带 `style` 键，
      常规结构查询的长度不变
- [x] `--json` 的 `style` 字段，形状与文件里的一致
- [x] 文本输出的键用点号，与设置时的 flag 拼写一致
- [x] 单测：有覆盖 / 无覆盖 / 文本输出 / JSON 输出
- [x] `docs/requirements/v2-cli.md` §5.1
- [x] `folded` 与 `side` 的显示：只在根节点和根的直接子节点输出 `side=`，二级及以下节点不再输出；节点折叠时才会出现 `folded`

#### M1.3 · Skill —— 把能力变成流程 ✅

roadmap 第 8 节已经把机制设计清楚了（三档强度、下沉到 CLI、
「凡是结果必须确定的事情都不许写进 skill」）。这一项是把它写出来。

- [x] 决定 skill 的载体和位置：仓库内 `skills/jsmind/SKILL.md`（中文副本 `SKILL.zh.md`）
- [x] 决定 skill 的格式：YAML frontmatter + Markdown
- [x] 写主流程：`context` 找 id → `mind`/`node` 改 → `validate` 查 → `export` 看
- [x] **写检查清单**：什么情况下必须出图看一眼
      （不是「记得检查」，是明确列出触发条件）
- [x] 写看完之后怎么办：文字挤 → 改什么；层级乱 → 改什么
- [x] 禁止事项：不许直接写 JSON（绕过校验）、不许绕过 `jsmind` 命令
- [x] 一个完整的示例会话（从需求到成品，带命令和输出）

**已决定的设计问题：**
「看一眼」是流程的一部分，写进硬性检查点：这一轮改完结构并通过 `validate` 后必须 `export` 并打开看图；只改样式、没有动结构，也要出图确认颜色或字号。看图任何一项不过，回到检查点 1，不要凭上一轮的记忆继续改。

#### M1.4 · agent 视角的 E2E ✅

现有的 UI 测试验证的是「渲染不崩」，不是「agent 能不能完成任务」。

- [x] 一个脚本，模拟 agent 的完整路径：
      建图 → 加 N 层节点 → 改样式 → 校验 → 出图
- [x] 断言：退出码全 0、`validate` 通过、PNG 生成且尺寸合理
- [x] 放进 CI 的 `ui` job（需要浏览器）
- [x] 记录单次全流程耗时，作为回归基线

`__tests__/ui/agent-workflow.test.ts`。22 个节点、4 层深度、21 次 `add-child`，
全程只走 CLI，root id 靠 `context` 查而不是假设。

**基线**（本地，22 节点 / 31 次命令）：

| 项 | 耗时 |
|---|---|
| 编辑命令（30 次） | 2232ms，**74ms/次** |
| 其中 `add-child`（21 次） | 同上区间 |
| `export`（1 次） | 1898ms（含浏览器启动 + 渲染） |
| 全流程 | 4130ms |
| 产物 | 2400×1994，249 KB |

**编辑命令和 export 分开记。** 两者差两个数量级，平均在一起得到的数字对谁都不描述；
回归时也应该是一个动、另一个不动，才看得出问题在哪边。

**这一项不做视觉断言** —— 「图好不好看」交给 agent 运行时判断，
CI 只保证「流程能跑通、产物能生成」。

### M1 明确不包含

- 浏览器里的实时重绘（`onNodeUpdated` / `onNodeMoved`）—— 那是 M3 编辑需求
- HTML 产物 —— M2
- 自定义渲染器 —— M3
- MCP server —— M3
- 任何 UI 编辑能力

### 分阶段落地

不是一个 PR 做完。按依赖排：

| 阶段 | 内容 | 前置 | 独立可验证 |
|---|---|---|---|
| **①** | M1.1 `node set-style` | 无 | CLI 能改样式，单测绿 |
| **②** | M1.2 `context` 显示样式 | ①（要先能改，显示才有意义） | agent 能看见自己改的样式 |
| **③** | M1.3 Skill | ① ② | 一个真人按 skill 走一遍能出图 |
| **④** | M1.4 E2E | ① ② | CI 里跑通全流程 |

②理论上可以先做，但先做 ① 更顺 —— 否则是给一个改不了的东西加显示。

③ 放最后是因为写 skill 的过程会暴露 CLI 缺什么，那时回头改比现在猜准。

---

## M2 · 用户能用

### 目标

**用户拿到一个能双击打开、能看、能交互的成品。**

### 为什么核心是自包含 HTML，不是编辑器

用户现在拿到的东西是：一张 PNG（只能看），或一个 .json（打不开）。

所以「用户能用」的最低门槛不是编辑，是**能打开一个交互式的图**。
这正好是 roadmap S8，而它在原 S 序列里排第 8 —— 位置靠后但不该靠后。

### 任务清单

- [x] S8 自包含 HTML 产物（JS + 数据内联，断网可开）
- [x] S14 查看器平移 / 缩放 / 居中
      —— 比屏幕大的图不能平移等于看不全，所以这是 M2 的一部分，不是「高级功能」
- [x] S9 的 HTML 部分（PNG 与 HTML 已完成）

### M2 明确不包含

- 节点编辑界面：拖拽已在 M3 落地，页内改文字不进本体、界面归宿主
- 协作、版本控制

---

## M3 · 编辑相关的库能力

已完成的结构编辑、单选、多选、批量折叠和撤销重做保留在这里。接下来做连线增删后的重绘。

- [x] S10 编辑（结构）：拖拽改结构、`folded` / `side` 字段写入
      拖拽已由 `editing` 组的 `moveNode` 落地（`bindings.ts`），折叠走 `toggleFold`；`folded` / `side` 经 `node set-folded` / `node set-side` 写入，`onNodeUpdated` 已经能自己重绘这几类变更。变更传播这一层只剩连线增删（`onEdgeAdded` / `onEdgeRemoved` 仍只有 `debug()`），拆法与验收见 [coordinator.md](coordinator.md)。
- [x] 选中节点的视觉效果：点击节点后应用 `.jsmind-node-selected`（或与之等价的选中样式）；切换到另一节点时只保留当前选中项；点击空白处取消选中。
- [x] 多选（API）：多个节点可以同时选中，并显示选中样式。默认手势仍是单击单选。手势绑定可以声明修饰键，由宿主自己决定用哪个组合。不提供默认的 Ctrl 或 Cmd 多选组合。
      已由 PR #560 落地：`jm.commander.selectNodes` / `getSelectedNodeIds` 已公开，默认单击仍是单选，绑定可声明 `modifiers`。视图保存一组 id，`selectNodes` 替换整个集合；折叠再展开后重新加 `.jsmind-node-selected`，删除节点时连带移除子孙。
- [x] 撤销与重做（PR #640）：在 `jsMind` 上提供公开的 `historyManager`，与 `commander` 并列。它像 coordinator 一样监听模型事件，通过 `jm.mind` 执行 undo 和 redo，不通过 `commander` 改文档。undo / redo 自己造成的模型变更不再记成新的一步。打开另一张图或关闭当前图时清空历史。记录可以不默认打开。选中、平移和缩放不进历史。快捷键和按钮留给宿主。
      已由 PR #640 落地：公开 `jm.historyManager`，默认不记录，`enable()` 后开始记录；快捷键与按钮由宿主调用 `undo()` / `redo()`。
- [x] 批量折叠（PR #582）：一次展开或折叠多个节点，单节点折叠仍由 `toggleFold` 与 `node set-folded` 覆盖。落地为 `jm.mind.expandAll()` / `collapseAll()` / `expandToDepth(depth)` / `expandToNode(nodeId)`，CLI 对应 `mind expand-all` / `collapse-all` / `expand-to-depth --depth` / `expand-to-node --node-id`。前三者对应 v1 的 `expand_all` / `collapse_all` / `expand_to_depth`，`expandToNode`（展开某节点及其祖先）是 v2 新增。
- [ ] 连线增删后的重绘：`onEdgeAdded` / `onEdgeRemoved` 目前仍只有 `debug()`，需要重画连线层。放在 M3，因为它是结构编辑还没补完的重绘。

### 不进本体

下面这些不再作为待做功能。节点编辑和删除为什么不放进框架，见 [需求文档 4.3](v2-requirements.md)。

- 双击改文字：节点内容的编辑界面留给宿主，不进本体，也不进现在的 `editing` 组。以后如果需要节点内编辑，再单独做可选插件，默认不加载。
- 增删节点的视图入口：删除按钮、快捷键和确认都由宿主决定。库继续提供 `removeNode`。
- 导出面板：不做。面板是界面，不适合放进内核。
- JSON 导出入口：不另做。当前图已经可以用 `jsMind.Serializer.create('json').serialize(jm.mind)` 得到 JSON。

---

## M4 · 往后放的能力

按这个顺序：

- [ ] `export` 的局部放大（M1 讨论中发现：整图缩略后字会糊，可能需要出局部）
- [ ] S12 MCP server —— agent 接入的第二种方式
- [ ] 自定义节点渲染 —— roadmap 第 9 节，定位为高级插件
- [ ] S13 v1 adapter —— v1 数据迁移

---

## 附录 A · 与 roadmap S 项的对照

| M | 覆盖的 S 项 |
|---|---|
| M1 | S7c（`node set-style`）、S7a 的 `context` 增强、新增 skill、新增 E2E |
| M2 | S8（HTML）、S14（查看器）、S9 的 HTML 部分 |
| M3 | S10（编辑）：连线增删后的重绘（多选、批量折叠、撤销重做已完成） |
| M4 | `export` 的局部放大、S12（MCP）、第 9 节（自定义渲染）、S13（v1 adapter） |
| **已完成** | S1 schema/style、S2 validation、S4 节点样式与重新测量、S5 curved edges、S6 Shadow DOM、S7a CLI、S7b export、S7c set-style、S8 HTML、S9 PNG 与 HTML、S11 skill、S14 查看器 |

未在 M1–M4 里单独列出的 S 项（S3、S4、S11）要么已并入其他项，
要么是内部重构，不构成对外的里程碑。

---

## 附录 B · 判断标准

以后往清单里加东西时，先问三个问题：

1. **它是为谁做的？** —— 加不进 M1/M2/M3/M4 任何一格的，都是自嗨
2. **它的验收能不能一句话说清？** —— 说不清的，说明还没想明白
3. **它挡不挡别人的路？** —— 不挡的，往后排

还有一条从 roadmap 第 8 节继承来的：

> 凡是结果必须确定的事情，都不许写进 skill。
> 确定性的东西全部下沉到代码；skill 只描述意图和顺序，不描述如何正确。
