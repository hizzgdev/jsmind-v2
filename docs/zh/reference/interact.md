---
outline: deep
---
# 交互

核心库不监听浏览器输入事件。想要滚轮缩放、拖拽平移、点击选中这些手势，就接入可选模块 `jsmind/interact`。它只驱动已有的 [`jm.commander`](/zh/reference/api/viewport)，不改变导图数据，也不往核心库里加方法。

类型细节见随包发布的 `dist/jsmind.interact.d.ts`。

## 1. 接入

```ts
import { attach } from 'jsmind/interact';

const jm = await jsMind.create('jsmind');
await jm.open(mind);
const ui = attach(jm);

// 不再需要时卸掉
ui.detach();
```

`attach` 把监听绑在 `jm.commander.getContainer()` 返回的容器上，每次调用返回一个独立的句柄。同一页上的两张图各持一个句柄，卸掉其中一个不影响另一个；在同一个容器上再次 `attach` 会替换上一次的绑定，不会叠加监听。只 attach 一次、永不卸掉的宿主可以不接返回值。

传统 script 标签：先加载核心 UMD，再加载 interact 的 UMD，调用 `jsMind.interact.attach(jm)`，拿到的句柄同样带 `detach()`。

## 2. 默认手势

不传选项时，`attach(jm)` 启用 `viewport` 和 `browse` 两组：

- 滚轮缩放，以指针为中心；双指捏合同样缩放，以两指中点为中心
- 在空白或节点上拖动 → 平移；触屏上单指拖动也是平移
- 双击空白 → 适应窗口；触屏上双击空白同样触发
- 点击节点 → 选中这一个节点；点击空白 → 清除选中
- 点击 expander → 折叠或展开该节点

点击只选中一个节点，库本身没有多选组合。宿主需要多选时，自己加一条带修饰键的绑定，在 `run` 里调用 `jm.commander.selectNodes`（`Since: 2.5.0`）。

## 3. 让拖动改结构

`editing` 组不在默认列表里，要显式打开：

```ts
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
```

打开后，在节点上拖动会预览落点并移动该节点，松手才写入导图。从根节点开始的拖动不会移动节点——同时开着 `viewport` 时按平移处理。双击改文字不在这里：编辑界面归宿主。

## 4. 选组与自定义绑定

只想缩放平移、不要点击高亮时，只开 `viewport` 组——它没有任何点击绑定：

```ts
attach(jm, { groups: ['viewport'] });
```

也可以加自己的绑定，覆盖同名动作：

```ts
attach(jm, {
    bindings: [
        {
            action: 'click',
            target: 'node',
            modifiers: ['ctrl'],
            run: ({ jm, hit }) => {
                jm.commander.selectNodes([hit.nodeId]);
            },
        },
    ],
});
```

一个绑定由「动作 + 目标 + 修饰键 + 命令或 `run`」组成。动作有 `click` / `dblclick` / `drag` / `wheel`，目标有 `node` / `expander` / `background`。带具体目标的规则优先于不限目标的规则；调用方的 `bindings` 最后生效，覆盖同动作、同目标、同修饰键的默认绑定。

## 5. 视口模式的取舍

`create` 时若用 `{ view: { viewportMode: 'native' } }` 保留浏览器原生滚动，缩放、平移、适应窗口这些视口命令不可用，手势会自动跳过它们；折叠、选中、拖动改节点仍照常工作。

## 相关页面

- [显示命令](/zh/reference/api/viewport)
- [选项](/zh/reference/api/options)（`viewportMode`）
- [节点移动](/zh/reference/node-move)
