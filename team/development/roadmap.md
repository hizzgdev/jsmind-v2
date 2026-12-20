# jsMind v2 开发计划

> **本文件定义 v2 的实现顺序与每个 PR 的边界。** 需求与决策见 [`team/development/v2-requirements.md`](v2-requirements.md)。
>
> **状态**：规划中，PR 逐个推进。
>
> **先看 [`milestones.md`](milestones.md) 决定做什么，本文决定怎么做。**
> milestones 按受益者排优先级（Agent → 用户 → 功能丰富）并给出验收标准；
> 本文按技术层次组织，存的是每一层怎么实现、有哪些已知的坑。
> 两者的编号对照见 milestones 附录 A。
>
> **本文在 2026-11 被压缩过一轮** —— 现状盘点表的具体类名、每个 S 项的实现细节、
> 以及 §8.3 写后校验的完整代码块，都移到了
> [`archive/design-decisions/roadmap-before-reorg.md`](../archive/design-decisions/roadmap-before-reorg.md)。
> 想知道某项当初为什么那样设计，去那里对。

**编号说明**：本文用 **S1 ~ S14** 表示规划步骤，**与 GitHub PR 号无关**。认步骤，不认号码。

---

## 1. 规划原则

**一层一层来。** 每个 PR 只做一层的事，做完可独立验证、可独立回滚。

**依赖必须前置。** 后面的层要用到前面的产出，不允许跳层。

**测试跟着 PR 走。** 每个 PR 必须交代：现有用例有没有需要改的、新增了什么单元测试、是否到了该加端到端测试的节点。

**可以 break，但别砸资产。** v2 未发布、零存量用户，schema 和内部结构可以放心重构。但已经跑对的东西不碰：

| 对象 | 态度 | 理由 |
|---|---|---|
| v2 的 JSON 格式、类型定义 | 随便改 | 零存量 |
| **`arranger/mindmap.ts`** | **不动** | 几何是对的，644 行测试 |
| **`JmNode` 的 `folded` / `side` / `children`** | **谨慎** | 动了会波及 arranger 和 view |
| **v1 格式** | **绝对不动** | 方向性兼容的锚点 |

---

## 2. 现状盘点

| 层 | 现状 | 缺口 |
|---|---|---|
| 布局 `arranger/` | ✅ 完整（644 行测试） | 无 |
| 模型 `model/` | ✅ 完整，含 `style` / `shadow` / `folded` / `side` / `data`；observer 事件体系完整 | 无 |
| 序列化 `serialization/` | ✅ `format` / `theme` / `style` 全字段；37 个错误码 | 无 |
| 视图 `view/` | ✅ Shadow DOM、主题变量、贝塞尔连线、节点级样式、PNG 导出 | **无交互事件**（平移 / 缩放 / 居中 / 适配已落地） |
| 应用 `application/` | ✅ `JsMind` 门面 + `JmMindChangeCoordinator` + `JmCommander` | **只剩连线增删**：节点增删改移都已接上，`onEdgeAdded` / `onEdgeRemoved` 仍只有 `debug()`，见 [coordinator.md](coordinator.md) |
| CLI | ✅ 18 个子命令，含 `export` | 无 |
| 产物 / 编辑 / skill / MCP / v1 adapter | 产物（S8、S9 的 HTML）与 skill（S11）已落地；编辑的结构、点选、多选与批量折叠已完成，双击改文字与增删节点的视图入口不进本体（界面归宿主），撤销重做与连线增删后的重绘未做；MCP / v1 adapter 未开始 | S10 / S12 / S13 |

**测试底子**：674 个单元用例 + 71 个 UI 用例。

**应用层的两条通道**（判断标准是「这个操作改不改模型」）：

```
调用方 → JmCommander → JmViewHandle → JmView      （命令：导出、pan / zoom / centerOn / fitToView）
模型变更 → JmMindChangeCoordinator → JmView        （反应：节点增删改、将来拖拽）
```

改模型的（折叠、移动、改文字、改样式）走第二条，不改模型的（平移、缩放、导出）走第一条。

---

## 3. PR 序列

```
第 1 层 ─ 数据
  S1  schema：style / theme / format              ✅
  S2  校验 + 错误码                                ✅
      ↓
第 2 层 ─ 渲染
  S3  theme 系统（已并入 S1）                       ✅
  S4  节点样式 + 重新测量                          ✅
  S5  贝塞尔连线 + 线样式                           ✅
  S6  Shadow DOM 隔离 + 样式内嵌                    ✅
      ↓
第 3 层 ─ 产物
  S7a CLI：context, validate, mind/node, create     ✅
  S7b CLI：export                                   ✅
  S7c CLI：node set-style                          ✅
  S8  自包含 HTML 生成                             ✅
  S9  导出 PNG / JSON / HTML                       ✅ PNG 与 HTML 完成，JSON 由序列化 API 提供
      ↓
第 4 层 ─ 交互
  S10 编辑                                        ⚠️ 结构、点选、多选与批量折叠完成，文字编辑与增删入口不进本体（界面归宿主），撤销重做与连线增删后的重绘未做
  S14 查看器：平移 / 缩放 / 居中                    ✅
      ↓
第 5 层 ─ Agent 接入
  S11 skill                                       ✅
  S12 MCP                                         ❌
      ↓
补 ─ 兼容
  S13 v1 adapter                                  ❌
```

---

## 4. 每个 PR 的范围

### 第 1 层：数据

#### S1 `feat(model): add style, theme and format to v2 data` ✅

类型定义、`JmNode.style` / `JmEdge.style`、`JmMind.style`、`format` 字段、`SerializedNode` / `SerializedEdge` 加 `style`。**只存不画**。`JSMIND_THEME_DEFAULT` 内置唯一预设。

#### S2 `feat(serialization): validate v2 data with error codes` ✅

校验器 37 个错误码、`validateMindData`、E2E 框架建立。

### 第 2 层：渲染

#### ~~S3 `feat(view): theme system`~~ → 已并入 S1 ✅

#### S4 `feat(view): apply node styles with re-measurement` ✅

**最复杂的一个**——连锁反应：`node.style.fontSize = 18` → 尺寸变化 → 测量变化 → 布局变化 → 连线全变。

- 应用 `theme.tones[tone]` 和 `node.style` 覆盖 ✅
- 三档覆盖链：`node.style` → `theme.tones[tone]` → 兜底 ✅

> **已落地**：改样式会重绘并重新测量。只有 `style` 变更走 `_scheduleStyleRepaint`，在下一帧合并成一次重绘和一次重排——同一帧内改多个节点也只换一次。
>
> **也接通了**：改内容 / `folded` / `side` 同样自己重绘（`onNodeUpdated` 的对应分支：`content` 先重测再重排，`side` 立即 `calculate` + `settle`，`folded` 进 `pendingFoldMind`、由 `_scheduleFoldRelayout` 排到下一帧整批只重排一次），各走各的通道，不需要重新 `open`。变更传播这一层只剩连线增删（`onEdgeAdded` / `onEdgeRemoved`），见 [coordinator.md](coordinator.md)。

#### S5 `feat(view): curved edges` ✅

直线 → 贝塞尔曲线。线宽 / 虚线 / 颜色全部落到 theme。`JmLineCurve`（`Straight` / `Bezier`）与 `JmLinePattern`（`Solid` / `Dashed` / `Dotted`）正交。线颜色取**子节点**的 tone。控制点两端都落在水平中点，弯曲对称。

#### S6 `feat(view): shadow DOM isolation and embedded styles` ✅

框架启动时往容器插 shadow root。结构性样式（`JSMIND_VIEW_STYLES`）与外观样式分开。主题值通过 CSS 自定义属性写入 `:host`，每节点 tone 写入元素本身，继承链自动处理。

### 第 3 层：产物

#### S7a `feat(cli): context, validate and mind/node data commands` ✅

CLI 骨架、`context`（唯一允许模糊匹配）、`validate`、`mind` 命令组（`find` / `add-child` / `move` / `remove-node` / `add-edge` / `remove-edge` / `edges`；其中 `add-node` 已并入 `add-child`）、`node` 命令组（`set-text` / `set-folded` / `set-side`）、`create`。

#### S7b `feat(cli): export command` ✅

`jsmind export image <file> <out.png>`。通过无头 Chromium + CDP 协议驱动渲染，走公开的 `jm.commander.exportImage()` API。支持 `--width` / `--height` / `--scale` / `--type`（png/jpeg/webp），CI 的 PR 预览图就是同一条路径产出。

#### S7c `feat(cli): node set-style` ✅

少了它，agent 想改节点颜色只有一条路：整个 JSON 读出来、改内存、整个写回去——绕过 `write → validate → rollback` 的粒度。有了 `set-style`，改样式和改文字走同一条安全路径。

#### S8 `feat(build): self-contained HTML output` ✅

#### S9 `feat(view): export to PNG, JSON and HTML` ✅

- **PNG 与 HTML 已完成**：`jm.commander.exportImage()` + `jsmind export image`。SVG 序列化 → data URL → canvas → PNG；HTML 由 S8 的自包含产物提供
- **JSON 已提供**：`jsMind.Serializer.create('json').serialize(jm.mind)` 直接得到 JSON，不另做导出入口
- 导出面板 UI 不进本体：面板是界面，不适合放进内核

### 第 4 层：交互

#### S10 `feat(view): editing interactions` ⚠️

点选 / 多选、拖拽移动、折叠展开、撤销重做。**必须走同一套数据 API**。改文字与增删节点的界面不进本体，由宿主用库的内容 API 和 `removeNode` 实现。

- **结构与点选已完成**：拖拽移动由 `editing` 组的 `moveNode` 提供（该组不在 `DEFAULT_GROUPS` 里，宿主需显式启用）；折叠展开走 `browse` 组的 `toggleFold`，`folded` / `side` 也可经 `node set-folded` / `node set-side` 写入；点选由 `click → select` 落地，画出 `.jsmind-node-selected`，多选由 `jm.commander.selectNodes` / `getSelectedNodeIds` 公开
- 批量折叠已完成（PR #582）：`jm.mind.expandAll()` / `collapseAll()` / `expandToDepth(depth)` / `expandToNode(nodeId)`，CLI `mind expand-all` / `collapse-all` / `expand-to-depth --depth` / `expand-to-node --node-id`；前三者对应 v1 的 `expand_all` / `collapse_all` / `expand_to_depth`，`expandToNode` 是 v2 新增。单节点折叠仍由 `toggleFold` / `node set-folded` 覆盖
- 尚未开始：撤销重做、连线增删后的重绘；双击改文字与增删节点的视图入口不进本体，界面归宿主

**前置**：变更传播这一层已经接通——`onNodeUpdated` 接 `style` / `content` / `folded` / `side`，`onNodeMoved` 已实现，编辑结果改完模型画面自己跟上；只剩连线增删（见 [coordinator.md](coordinator.md)）。S10 自己缺的是撤销重做，以及连线增删后的重绘。

#### S14 `feat(view): pan, zoom and centring` ✅

走 Commander 通道。`JmViewHandle` 的 `pan` / `zoom` / `centerOn(nodeId)` / `fitToView()` / `getViewport()` 都已实现，`JmCommander` 已转发。

---

## 5. 测试策略

### 端到端测试

| 节点 | 建成什么 | 验证什么 |
|---|---|---|
| **S2** | E2E 框架 + 数据层用例 | 给定 JSON，序列化往返等价；坏数据被拒 |
| **S6** | 扩充到渲染层 | 给定 JSON，测量/布局/渲染产出正确 |
| **S9** | 扩充到产物层 | CLI 写出文件 → API 读回 → 结构一致 |

`__tests__/e2e/cli-workflow.test.ts` 走真实子进程，从零建 21 节点图再用 API 读回。验两件事：CLI 写出的文件 API 能读；退出码跨进程边界成立。

### 测试硬要求

- **几何判断用像素扫描，不问视觉模型**
- **样式是否生效，要断言尺寸/坐标，不能只断言 CSS 属性**
- **`arranger` 的 644 行测试不许删**

---

## 6. 每层完成后的可验证状态

| 层 | 做完之后能干什么 |
|---|---|
| 第 1 层 | 带样式和主题的 JSON 能存能读能校验 |
| 第 2 层 | 看到一张带主题配色、曲线连线、节点级样式的图 |
| 第 3 层 | 能生成自包含 HTML，能导出 PNG / JSON |
| 第 4 层 | 能在浏览器里手工改图 |
| 第 5 层 | AI 能读写这类文件，闭环成立 |

---

## 7. 已知的尾巴

### 7.1 schema 可能还要再收一轮

adapter 之后可能还有调整。S13 做完后可能需要收尾 PR 处理 schema 收敛。

### 7.2 Canvas 面积上限

PNG 导出必须经过 canvas 转码，canvas 有面积上限。Chromium 实测 16000×12000 通过，20000×15000 失败（`toBlob` 返回 null）。阈值约 268M px²（16384²）。当前行为是失败不报残缺图。真要巨型脑图需分块渲染或输出 SVG。

### 7.3 未实现的功能（从 v1 遗留）

以下功能在 v1 中存在但 v2 尚未实现。其中一部分属于规划中的后续 PR，一部分已明确不做：

| 功能 | 状态 | 说明 |
|---|---|---|
| 展开/折叠（`expand_node` / `collapse_node` / `toggle_node`） | ❌ | 由 `folded` 字段 + `node set-folded` 覆盖 |
| 批量折叠（`expand_all` / `collapse_all` / `expand_to_depth`） | ✅ | `jm.mind.expandAll()` / `collapseAll()` / `expandToDepth(depth)`；另有 v2 新增的 `expandToNode(nodeId)`，CLI 见 `mind expand-all` / `collapse-all` / `expand-to-depth` / `expand-to-node` |
| 同级节点导航（`find_node_before` / `find_node_after`） | ❌ | 低优先级 |
| `select_node` / `get_selected_node` / `select_clear` | ❌ | 由 `jm.commander.selectNodes` / `getSelectedNodeIds` 覆盖；`select_clear` 对应 `selectNodes([])`（或 `selectNodes(null)`） |
| `begin_edit` / `end_edit` | ❌ | 不做——改文字由宿主输入框加内容 API（`NodeContent.createText`）完成 |
| 快捷键系统 | ❌ | 低优先级，S10 之后 |
| 插件系统 | ❌ | 低优先级 |
| `node_array` 和 `text` 数据格式 | ❌ | 不做——需求文档已明确树用嵌套、盘用扁平表 |
| Canvas 渲染引擎 | ❌ | 不做——需求文档明确选 SVG |
| v1 的 `set_node_color` / `set_node_font_style` | ❌ | 由 `node.style` + `set-style` 覆盖 |
| `jsMind.show(options, mind)` 静态方法 | ❌ | 不做——v2 用 `create(container)` + `open(mind)` |

### 7.4 自定义节点渲染（低优先级）

留了一个口子让使用者接管「往框里画什么」（特殊标记解析、图表、框架渲染）。接口设计已想清楚：`JmNodeRenderer` 返回 Promise + cleanup 函数。前置（`onNodeUpdated` 接通）已经完成，实际起点在 S10 之后。

**动手之前先读 [`archive/design-decisions/custom-node-renderer.md`](../archive/design-decisions/custom-node-renderer.md)。**
完整分析在那里，包括完整的 `JmNodeRenderContext` 接口定义和四个会踩的坑：

1. 渲染器调用点必须挪到「临时挂载之后、测量之前」—— `getBoundingClientRect()` 对脱离文档的元素返回全 0
2. React 的 `render()` 不返回 Promise，必须用 `flushSync` 包住
3. `createAndMeasure` 开头的尺寸缓存会吞掉重画，文本一改内容全是旧的
4. 节点删除时不 unmount 会导致每个节点泄漏一个 React root

还有一条待定：默认渲染器用 `innerHTML` 有 XSS 面，该换 `textContent`，但 v1 是 `innerHTML`，属于不兼容变更。

---

## 8. Agent skill 与产出校验

**「AI 不会输出异常文件」不能靠 AI 记得检查。** 要机制，不要提醒。

CLI 已准备好：写后校验 + 逐字节回滚是命令内置的（`write → validate → rollback`）。skill 要做的是别绕过它：禁止教 AI 直接写 JSON 文件，所有改动走 `jsmind mind` / `jsmind node`，批量改动先 `validate` 探底、改完复查。

skill 要覆盖的闭环：`context` 找 id → `mind`/`node` 改 → `validate` 查 → `export` 出图。

---

## 9. 待定项

| 项 | 当前倾向 |
|---|---|
| `format` 的确切值 | `"jsmind_v2"` |
| `edge.type` 的取值名单 | 先开放为任意字符串 |
| 是否支持 `content.type` 的其他值 | 第一版只 `text` |
| skill 分几个 | 一个主 skill |
| 出图能力放 skill 还是 MCP | MCP 干重活、skill 干轻活 |
| `node_tree` 与 freemind 格式的序列化 | 未排期 |
