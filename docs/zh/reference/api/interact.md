---
outline: deep
---
# 交互

::: warning 预览版本
jsMind V2 的编程接口目前是预览版。后续更新中接口可能会变化。请随时查阅本文档以了解当前接口。
:::

核心库不监听浏览器的输入事件。手势住在可选模块 `jsmind/interact` 里，作为独立子路径发布，并且只驱动已有的 [`jm.commands`](/zh/reference/api/viewport)。

```ts
import { attach } from 'jsmind/interact';

const jm = jsMind.create('jsmind');
jm.open(mind);
const ui = attach(jm);
// 以后如果要卸掉这张图的监听：
ui.detach();
```

如果用经典脚本，在核心 UMD 之后加载 interact 的 UMD，然后调用 `jsMind.interact.attach(jm)`。同一个调用会返回句柄：`const ui = jsMind.interact.attach(jm); ui.detach();`。如果宿主只 attach 一次、不需要卸掉，可以不接返回值。

`attach` 把监听绑在 `jm.commands.getContainer()` 返回的宿主元素上。不要把 `container` 变成必传参数。每次调用都返回一个独立的 `{ detach() }` 句柄，同一页上的两张图可以各自持有自己的绑定。卸掉其中一个不会影响另一个。如果在同一个容器上再次调用 `attach`，会替换该容器上一次的绑定，避免监听叠加；不会卸掉另一个容器上的绑定。

当 `getViewport().mode` 是 `'native'` 时，模块不会去调那五条视口命令，因此这些抛错不会在滚轮或拖动时变成未捕获的异常。

## 选项

```ts
attach(jm, {
    groups?: Array<'viewport' | 'browse' | 'editing'>,
    bindings?: Array<{
        action: 'click' | 'dblclick' | 'drag' | 'wheel';
        target?: 'node' | 'expander' | 'background';
        command?: 'zoom' | 'pan' | 'fit';
        run?: (context) => void;
    }>,
});
```

默认的 `groups` 是 `['viewport', 'browse']`。后一组会覆盖前一组里同一个 `action` 和 `target` 的绑定。调用方的 `bindings` 最后生效，覆盖规则相同。事件发生时，带具体 `target` 的规则优先于同一动作下不限目标（省略 `target`）的规则。

## 分组

本轮实现了 `viewport` 组：

- 滚轮 → `zoomTo`，锚点是指针，公式里 `ZOOM_PER_WHEEL_PIXEL = 0.0015`，一行滚轮按 16 像素计
- 在空白或节点上拖动 → 过程中反复 `panBy`
- 双击 → `fitToView('shrink')`

指针捕捉会等到指针真正移动之后。没有移动的 `pointerdown` 不会 `preventDefault`，也不会 `setPointerCapture`，所以 click 仍然能到达容器。`canPan` 为 false 时，拖动不会平移。缩放或适应之后，如果图还可以平移，就把 `touch-action` 设为 `'none'`，否则清掉。

`browse` 和 `editing` 这两个组已经注册，但本轮是空的。默认列表里已经包含 `browse`，所以点 expander 仍然不会折叠节点，要等后面的子任务填上绑定。

## 相关页面

- [视口与显示命令](/zh/reference/api/viewport)
- [选项](/zh/reference/api/options)（`viewportMode`）
