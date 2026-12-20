# Coordinator：模型改了之后，谁负责让画面跟上

这篇记的是**变更传播**这件事的设计，以及把它补完的六步计划。起因是 2026-11-28 的一个观察：自包含 HTML 产物页上那个 `⊕` 画得出来、悬停有手型、点了没反应。

## 一句话结论

`JmMind`（改模型）和 `JmCommander`（改视口）都齐了，**断的是它们之后那一步**：模型改了，通知也发出去了，没人重绘。

## 两条通道，三个成本档

所有会改变画面的操作只有两条通道，判据是**这份数据会不会写进 json**：

| 通道 | 例子 | 进 json | 入口 |
|---|---|---|---|
| **模型** | 增删节点、改父子、`folded`、`content`、`side`、`style` | 会 | `jm.mind.*` 与字段赋值 |
| **视图** | zoom、pan、center、fit、搜索高亮 | 不会 | `jm.commander.*` |

`folded` 和「搜索高亮」看上去像同一类，但它们分属两条通道——**关掉再打开，`folded` 还在，高亮不在了**。这条判据没有例外。

而重绘代价分三档，这才是决定「谁来响应」的依据：

| 成本 | 什么变更 | 要做的事 |
|---|---|---|
| **transform** | viewport 变化 | 只换一个 CSS 矩阵，**完全不过 layout** |
| **repaint** | `style`、连线增删 | 重画那一个元素 |
| **relayout** | `folded`、`content`、`side`、增删、移动 | 重测尺寸、重排子树或全图 |

viewport 能每帧做，正是因为它不过 layout——这也是它为什么和另外两类必须分开，不是因为它跟浏览器有关。

## 现状（master 上逐个核过）

`JmMind` 的改模型方法齐全：`addChildNode`、`addNode`、`moveNode`、`removeNode`、`addEdge`、`removeEdge`。
观察者能报的事件也齐全：`onNodeAdded` / `onNodeRemoved` / `onNodeUpdated` / `onNodeMoved` / `onEdgeAdded` / `onEdgeRemoved`（`src/model/event/data.ts` 中 `JmMindEvent` 的六个静态工厂方法）。

**缺口全在 `src/application/mind-change-coordinator.ts`**：

| 回调 | 现在的代码 | 状态 |
|---|---|---|
| `onMindMapClosed` | 清空 `activeMind` / `pendingStyleNodes` / `pendingFoldMind`，移除观察者，`view.clear` | 好 |
| `onNodeRemoved` | 先确认 `activeMind` 是本图（不是就 return）→ 从 `pendingStyleNodes` 删掉被删的 id（删空了连 mind 的键一起删）→ `view.releaseNode(event.node)` → `!view.isSettled(mind)` 时 return（图关掉又重开、新 open 还在测量，交给 open 收尾）→ `arranger.calculate` + `view.settle` | **完整**；只剩 `onEdgeAdded` / `onEdgeRemoved` 未做 |
| `onNodeUpdated` | `style` 进 `_scheduleStyleRepaint`；`folded` 进 `pendingFoldMind`、由 `_scheduleFoldRelayout` 排下一帧；`content` 先重测再 `calculate` + `settle`；`side` 立即 `calculate` + `settle` | **完整** |
| `onNodeMoved` | `arranger.calculate` + `view.settle`（不 `measure`，不 `open`） | **完整** |
| `onEdgeAdded` | 只有 `debug()` | 空 |
| `onEdgeRemoved` | 只有 `debug()` | 空 |
| `onNodeAdded` | 测新节点 → `arranger.calculate` + `view.settle`；测量前后都检查 `activeMind`，图已不在就释放刚建的元素 | **完整**（守卫与测试见 #356） |

于是八个界面交互现在都通了；剩下的缺口是连线增删——`onEdgeAdded` / `onEdgeRemoved` 仍只有 `debug()`。

**已有可复用的机制**：合帧重排现在有两条独立通道。`style` 走 `_scheduleStyleRepaint`：注释写着「a style can change a node's box (font size, border width), so the nodes are re-measured and the map is re-arranged」，同一帧里的多次 `style` 变更合并成一次重测、一次重排。`folded`（#582 起）走它自己的 `_scheduleFoldRelayout`：写进 `pendingFoldMind`，下一帧整批只做一次 `arranger.calculate` + `view.settle`——批量折叠是逐节点写 `folded`，逐次重排会把整图排 N 遍；单个节点的 `folded` 变更也延后一帧。两者都不互相调用。`side` 尺寸不变，仍立即 `calculate` + `settle`；`content` 走单独的测量队列，先把新文字写到已绘制元素上、未缩放重测，再 `calculate` + `settle`。合帧机制已不是 `style` 独有，但 `folded` 走的是自己的通道，不是 `_scheduleStyleRepaint`。

**关闭 / 重开的守卫**：`view.clear` 不再按模型遍历重绘，而是清空 nodes 层与 edges 层，并让 `renderingCount` 前进。判断「还是不是同一张图在屏幕上」用 `activeMind` + `renderingCount`——延后的刷新在任务入队时记下 `renderingCount`，真正执行时由 `_queueRefresh` / `_isStillRendered` 比对，闭合和重开同一张图都躲得过；删除事件在 `!view.isSettled(mind)` 时不重排，交给正在进行的 `open` 收尾。

## 六个问题，一个一个做

第一个负责**建立机制**，后面五个各自往机制里加一项，互不冲突。

### 1 · `folded` 变更后重绘（已完成）

- **做了什么**：`onNodeUpdated` 在确认图仍打开后，把 mind 记进 `pendingFoldMind`，由 `_scheduleFoldRelayout` 排到下一帧，整批 `folded` 变更只做一次 `arranger.calculate` + `await view.settle`（#582 起；原来是一次变更立即重排一次）。不走 `_scheduleStyleRepaint`，而是它自己的合帧通道。arranger 在标记折叠子树前先把可见性复位，展开后子节点能回到画面。
- **验收**：`node.folded = true` → 该节点的子节点**不在画面里**；改回 `false` → 回来。
- **变红**：注掉新分支，第一条必红。

### 2 · `content` 变更后重绘（已完成）

- **做了什么**：先把新文字写到已绘制的元素上，在未缩放窗口里重测并 `recordNodeSize`，再 `calculate` + `settle`。不走 `createAndMeasure` 的缓存短路，也不走 `_scheduleStyleRepaint`。
- **验收**：改一个节点的文字后，画面文字更新，且在新宽度需要时相邻节点让开。
- **变红**：注掉 `content` 分支，文字和位置都不会变。

### 3 · `side` 变更后重绘（已完成）

- **做了什么**：与 `onNodeMoved` 相同，确认图仍打开后 `calculate` + `settle`。节点尺寸不变，不必重测。
- **验收**：把节点从右换到左，它的 `x` 跨过根节点。
- **变红**：不重排时 `x` 不变。

### 4 · `onNodeAdded`（已完成）

- **做了什么**：测量新节点、`arranger.calculate`、`await view.settle`，不走 `open` / `takeOverViewport`——已打开的图加上节点后画面跟上，缩放不动。
- **守卫**：测量前后都检查 `this.activeMind !== mind`。测量要等一帧，这一帧里图可能被 `close` 或换掉；`onMindMapClosed` 的 `view.clear` 会清空 nodes 层，而测量在这之后又建好了新节点的元素，元素于是落在不再显示这张图的画布上。所以守卫里对事件里的节点调一次 `view.releaseNode` 再 return：不排版，也不在 `placeNode` 里对已释放的元素抛错。
- **验收**：`open` 之后 `addNode`（中间不 `open`）新节点出现、后面的兄弟让开、画布变高；`zoomTo(2)` 之后 `addChildNode`，`getViewport().scale` 仍是 2；测量途中 `close`，画布上不留节点、也不抛未处理拒绝。三条都在 `__tests__/application/jsmind.test.ts`。
- **变红**：回调只留 `debug()`，前两条必红；拿掉 `activeMind` 守卫，第三条必红。

### 5 · `onNodeMoved`（已完成）

- **做了什么**：回调在确认 `mind` 仍是当前打开的图之后，按当前树做一次全图 `arranger.calculate(mind)` + `await view.settle(mind)`。节点尺寸没变，所以不 `measureNodeSize`，也不走 `open` / `takeOverViewport`。
- **验收**：`mind.moveNode(...)` 之后已打开的画面跟上模型（换父子、同父换序），且当前缩放和平移还在。
- **说明**：模型在 `moveNode` 里已经改完树再发事件；coordinator 不必再区分「换位置」和「换父子」，一次全图重排即可同时覆盖这两种情况，以及 `moveNode` 传入新 `side` 的情况。

### 6 · 连线增删

- **做什么**：`onEdgeAdded` / `onEdgeRemoved` 重画连线层。
- **验收**：`addEdge` 后画面上多一条 `<path>`，`removeEdge` 后少一条。
- **为什么是 repaint 不是 relayout**：连线的端点是节点位置算出来的，节点没动就不用重排。

## 不在本文件范围内

宿主从 DOM 反查节点现在用 `jm.commander.hitTarget`：传入元素或视口坐标 `{ x, y }`，不接受 `Event`。这是视图查询，经 commander 转发。手势层（`jsmind/interact` 的 `attach`）把浏览器事件翻译成上面两条通道的调用；视口组只走已有的 `jm.commander`，browse 组点击 expander 会切换 `node.folded`，已打开的视图走既有重排，不必再 `open()`。

还没定、不要拿它当依据的是：

- **手势层的 `editing` 组**只接 `drag → moveNode`（该组不在 `DEFAULT_GROUPS` 里，宿主需显式启用）；页内改文字不进本体，编辑界面归宿主，不在这个组的计划里。

也没有视图通道的变更通知：`viewport.changed` 现在不存在，命令也不返回新状态（`zoomTo` 返回 `void`）。要不要补是另一件事。

## 判断一个新交互该放哪

往后加交互时问三个问题，位置就是确定的：

1. **这份数据会写进 json 吗？** 会 → 模型通道，改 `jm.mind`；不会 → 视图通道，用 `jm.commander`。
2. **它改变内容尺寸吗？** 改 → relayout；只改描绘 → repaint；只改观察窗口 → transform。
3. **它需要前置模式吗？** 只有视图通道里用 transform 的那几个需要 `viewportMode: 'viewport'`，native 模式下五个命令抛错（见 [viewport-mode.md](viewport-mode.md)）。

**交互是无限的，状态转移是有限的。** 用户能想到的界面交互有几十种，但落地只有两种动作：改模型、执行视图命令。所以库的 API 数量由状态空间决定，不由交互数量决定；核心不需要认识任何浏览器事件，缺的从来不是入口，是**变更之后的响应**。
