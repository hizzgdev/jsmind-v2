---
outline: deep
---
# 交互

::: warning 预览版本
jsMind V2 的编程接口目前是预览版。后续更新中接口可能会变化。请随时查阅本文档以了解当前接口。
:::

核心库不监听浏览器的输入事件。手势住在可选模块 `jsmind/interact` 里，作为独立子路径发布，并且只驱动已有的 [`jm.commander`](/zh/reference/api/viewport)。

```ts
import { attach } from 'jsmind/interact';

const jm = await jsMind.create('jsmind');
await jm.open(mind);
const ui = attach(jm);
// 以后如果要卸掉这张图的监听：
ui.detach();
```

如果用经典脚本，在核心 UMD 之后加载 interact 的 UMD，然后调用 `jsMind.interact.attach(jm)`。同一个调用会返回句柄：`const ui = jsMind.interact.attach(jm); ui.detach();`。如果宿主只 attach 一次、不需要卸掉，可以不接返回值。

`attach` 把监听绑在 `jm.commander.getContainer()` 返回的宿主元素上。每次调用都返回一个独立的 `{ detach() }` 句柄，同一页上的两张图可以各自持有自己的绑定。卸掉其中一个不会影响另一个。如果在同一个容器上再次调用 `attach`，会替换该容器上一次的绑定，避免监听叠加；不会卸掉另一个容器上的绑定。

`jm.commander.hitTarget` 是官方的命中查询，和 `getContainer()` 在同一层。传入一个元素，或 CSS 视口坐标 `{ x, y }`（与 `MouseEvent.clientX` / `clientY` 相同）。不要传入 `Event`。返回值是 `node` 或 `expander`（两者都带 `nodeId`），或者 `background`。`attach` 通过这次查询来分类事件。

`jm.commander.hitPlacement` 是搭配的落点查询。传入被拖节点的 id 和同样的「元素或 `{ x, y }`」入参；返回值说明这次落点是否允许，以及允许时该交给 `mind.moveNode` 的 `parentId`、`position` 和 `side`。它用 `hitTarget` 的规则选候选父节点，所以不会吸附到附近的节点，并且会拒绝根节点、被拖节点自身、它自己的后代以及空白。它从不写入：写入由手势在松手时完成。不过，`editing` 组的拖拽手势不按指针选父节点，而是按 ghost 选（ghost 是拖拽时跟随指针的那份节点副本，代表松手后节点要落到的位置）：在能当父节点的节点里（所有显示出来的节点，除去被拖节点和它的后代；根节点可以），取 outgoing 点离 ghost 的 incoming 点最近的那个。incoming 点是 ghost 朝向根节点那条边的中点。提示线从这个 incoming 点连到那个 outgoing 点；只有画了线，松手才把节点移到同一个父节点下。

当 `getViewport().mode` 是 `'native'` 时，模块不会去调那五条视口命令，因此这些抛错不会在滚轮或拖动时变成未捕获的异常。折叠是文档数据，不是视口命令：点 expander 仍然会切换 `folded`。移动节点同样是文档数据，`'native'` 也不会短路它。选中是与「谁拥有这个盒子」无关的显示状态，所以在 `'native'` 模式下点击同样会选中。

## 选项

```ts
attach(jm, {
    groups?: Array<'viewport' | 'browse' | 'editing'>,
    bindings?: Array<{
        action: 'click' | 'dblclick' | 'drag' | 'wheel';
        target?: 'node' | 'expander' | 'background';
        modifiers?: Array<'ctrl' | 'meta' | 'shift' | 'alt'>;
        command?: 'zoom' | 'pan' | 'fit' | 'toggleFold' | 'moveNode' | 'select';
        run?: (context) => void;
    }>,
});
```

默认的 `groups` 是 `['viewport', 'browse']`。后一组会覆盖前一组里同一个 `action` 和 `target` 的绑定。调用方的 `bindings` 最后生效，覆盖规则相同。事件发生时，带具体 `target` 的规则优先于同一动作下不限目标（省略 `target`）的规则。

绑定可以声明 `modifiers`：只有这些键被按住、且只按住这些键时，这条绑定才执行。`ctrl` 是 Control 键，`meta` 是 Command 键。修饰键属于合并键，所以带 `modifiers` 的绑定不会覆盖同一 `action` 和 `target` 上不带 `modifiers` 的绑定。带修饰键的点击，如果存在修饰键完全一致的绑定，就执行那条；否则执行不带修饰键的绑定。库本身不声明任何带修饰键的绑定，所以宿主没有自己加绑定时，Ctrl 或 Cmd 加点击仍然只选中被点的这一个节点，也不存在默认的 Ctrl、Cmd、Shift 或 Alt 多选组合。想要这种组合的宿主，可以自己加一条带 `modifiers` 的绑定，并在它的 `run` 里调用 `jm.commander.selectNodes`。

## 分组

本轮实现了 `viewport` 组：

- 滚轮 → `zoomTo`，锚点是指针，公式里 `ZOOM_PER_WHEEL_PIXEL = 0.0015`，一行滚轮按 16 像素计
- 在空白或节点上拖动 → 过程中反复 `panBy`
- 双击空白 → `fitToView('shrink')`

在触摸屏上，同一组绑定也覆盖这些手势：单指拖动仍然是平移（触摸和笔有 10px 阈值，以免误触或取消随后的 click）；双指捏合围绕两指中点调用 `zoomTo`，与滚轮同一钳制，且在 `canPan` 为 false 时仍然可以放大；触摸或笔在空白上的双击会触发已有的 `fit` 绑定。`click` 折叠不会为了等待第二次轻点而推迟。

指针捕捉会等到指针真正移动之后。没有移动的 `pointerdown` 不会 `preventDefault`，也不会 `setPointerCapture`，所以 click 仍然能到达容器。如果 `canPan` 是 false，拖动不会平移。只要这次 attachment 会处理平移、缩放或节点移动，且模式不是 `'native'`，宿主的 `touch-action` 就是 `'none'`（包括当前还不能平移时）。`'native'` 不设置它。`detach` 会恢复原来的内联值。鼠标滚轮和鼠标拖动保持不变；真实的鼠标 `dblclick` 也按同一条「只认空白」的规则判定，落在节点或 expander 上不会 fit。

本轮的 `browse` 组有三条绑定：点击 expander 会切换该节点的 `folded`（`node.folded = !node.folded`）；点击节点通过 `jm.commander.selectNodes([id])` 选中它；点击空白背景用 `selectNodes([])` 清除选中。普通点击仍然只选中一个节点：`[id]` 会把选中集合替换成这一个节点。宿主用多个 ID 调用 `jm.commander.selectNodes` 时，可以同时选中多个节点。已经打开的视图会走既有的 coordinator 重排，不必再调用 `open()`。重排之后视口保持原位：缩放不变，也不会把整张图重新居中。默认列表里已经包含 `browse`，所以已经调用 `attach(jm)` 的官方宿主，点 expander 就会折叠，普通点击则会保留一个高亮节点——独立导出页也一样，它显式 attach `['viewport', 'browse', 'editing']`（列出 `editing` 好让拖动移动节点，这个列表里也带着 `browse`）。只显示静态图片、不想带高亮的宿主改用 `groups: ['viewport']`，那一组完全没有 click 绑定。点 expander 仍然只是折叠：它是更具体的 target，所以既不清除也不搬动选中。选中不写进文档；见 [`JmCommander.selectNodes`](/zh/reference/api/viewport#JmCommander.selectNodes)。

`editing` 组有一条绑定：在节点上拖动会移动该节点。指针移动时，模块用一份跟随指针的节点副本和一条连向目标父节点的提示线来预览落点。父节点像上文 `hitPlacement` 一段说的那样按 ghost 选出：它不会是被拖节点自身或它的后代，所以 ghost 靠近它们时，线会连到另一个合法的父节点。松手时才调用 `mind.moveNode`，而且只在画了提示线时调用一次，把节点挂到线所连的那个父节点下。真正的节点留在原地，松手之前树结构不变；没有线时，松手什么也不写。从根节点开始的拖动永远不移动节点：同时打开 `viewport` 时按平移处理，只有 `editing` 时是 no-op。从 expander 上开始的拖动没有绑定，所以既不平移也不移动。

当提示线连到一个本身没有 expander 的节点（叶子，松手后它就要变成父节点）时，模块会在这个节点旁边、真实控件将要出现的位置上画一个半透明的 expander，大小跟随当前缩放。已经有 expander 的节点不会再画一份，根节点也不画。这份副本是对「松手后会发生什么」的预告，不是控件：它不接收指针事件，并且随提示线一起消失，由真实的 expander 接手。

`editing` 需要显式打开，默认的 `groups` 仍然不含它：

```ts
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

同时打开 `viewport` 和 `editing` 时，在非根节点上拖动变成移动节点而不再平移，在空白或根节点上拖动仍然平移，双击空白仍然适应窗口。双击改文字不进本体：编辑界面归宿主。

## 相关页面

- [视口与显示命令](/zh/reference/api/viewport)
- [选项](/zh/reference/api/options)（`viewportMode`）
