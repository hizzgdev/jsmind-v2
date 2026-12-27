# API 概览

::: warning 预览版本
jsMind V2 的编程 API 目前是预览版本，之后还会更新。请随时查阅本文档，以了解当前的接口。
:::

本页说明如何开始调用已发布的 2.x API，只覆盖 `jsmind@2` 包中已经提供的能力。类、接口和方法的详细说明由已发布的类型声明 `dist/jsmind.d.ts` 生成，见下方链接的页面。

请先用 `npm i jsmind@2` 安装 2.x 版本。`npm i jsmind` 仍然会安装 v1（0.9.x）。安装说明见 [快速上手](/zh/guide/getting-started)。

该包的唯一导出是默认的 `JsMind` 类。在 ES 模块或 `require('jsmind')` 中得到的就是这个类；UMD 构建还会把同一个值赋给全局变量 `jsMind`。没有具名导出。相关的构造函数通过静态属性提供：`jsMind.Mind`、`jsMind.Serializer`、`jsMind.NodeSide` 和 `jsMind.NodeContent`。

## 创建实例并打开导图

视图会附加到一个 DOM 元素上。`create` 本身不会打开导图——需要先构造一个 `jsMind.Mind`，再调用 `open`。

```js
import jsMind from 'jsmind';

const jm = await jsMind.create('jsmind_container');

const mind = new jsMind.Mind({
    name: 'Hello',
    author: 'example',
    version: '1.0',
});

mind.addChildNode('World', mind.root.id);

await jm.open(mind);
```

`create` 接受一个容器元素或元素 id，以及可选的第二个参数作为选项。省略的字段使用库的默认值。默认根节点 id `root` 来自构造 `new jsMind.Mind()` 时的 `MindOptions`，而不是来自 `create`。

这一行让实例处在默认的视口模式：盒子归库管，库本身仍然不听输入事件。比盒子大的图在接上驱动 `jm.commander` 的手势之前，既不能滚动也不能拖动。要保留原生滚动就传 `{ view: { viewportMode: 'native' } }`；也可以 `import { attach } from 'jsmind/interact'` 接上手势，见[交互](./interact)——产物页和 playground 做的就是这件事。

用传统 script 标签时，应加载 UMD 构建（`dist/jsmind.umd.js`），它会在页面上赋值 `jsMind`。ESM 包（`dist/jsmind.js`）用于 `import` 和 `<script type="module">`。`require('jsmind')` 从 CommonJS 入口（`dist/jsmind.cjs`）直接得到这个类。

也可以在 <a href="../../../playground.html">Playground</a> 里试用这一流程，无需安装。

## 构建和编辑导图

`jsMind.Mind` 是数据模型。新创建的导图已经有一个根节点。用 `addChildNode` 在父节点下添加文本。若要设置节点的方向或位置，再调用 `moveNode`，并使用 `jsMind.NodeSide`。

```js
const parentId = mind.root.id;

const left = mind.addChildNode('左侧主题', parentId);
mind.moveNode(left.id, { parentId, side: jsMind.NodeSide.Left });

const right = mind.addChildNode('右侧主题', parentId);
mind.moveNode(right.id, { parentId, side: jsMind.NodeSide.Right });

mind.addChildNode('细节', right.id);
```

`addChildNode` 接受字符串（作为文本存储）或 `JmNodeContent` 实例。这是类型检查能通过的添加文本节点的写法。`addNode` 在类型声明中接受 `JmNodeContent`，而不是 `{ type, value }` 对象字面量。

模型上的其他方法包括 `findNodeById`、`moveNode`、`removeNode`、`addEdge`、`removeEdge` 和 `getEdges`。`removeNode` 会删除节点及其全部后代，并且拒绝删除根节点。在 Playground 的示例里，改结构的示例会再次调用 `open` 以刷新视图；只改 `node.style` 的示例不必——视图会在下一帧重绘样式变过的节点。

如果把节点移到 root 下，可以用 `side` 来指定方向。`SideA`、`SideB` 和 `Center` 是与朝向无关的规范模型值（`SideB = -1`，`Center = 0`，`SideA = 1`）。`Left` 和 `Right` 是当前水平导图的别名（`Left = SideB`，`Right = SideA`），也是示例中的首选写法。数字 `-1` / `1` 继续有效。若以后为垂直布局增加 `Up` / `Down`，它们同样只是别名，不是新的规范值。

## 序列化与导出

序列化是序列化器的职责，不是实例上的方法：`jsMind.Serializer.create('json').serialize(jm.mind)` 接收已打开的导图并返回文档对象，再由 `JSON.stringify` 转成文件里的文本。`jm.commander.exportImage` 把当前显示的导图渲染为图片（默认是 2 倍的 PNG），并返回 `Blob` 以及像素尺寸。画面尺寸是已渲染内容自身的尺寸：容器内的空白会计入图片，大于容器的导图也不会被裁切。

```js
const json = JSON.stringify(jsMind.Serializer.create('json').serialize(jm.mind));

const image = await jm.commander.exportImage();
// image.blob, image.width, image.height
```

若要读写尚未在视图中打开的导图，使用 `jsMind.Serializer.create('json')` 或 `jsMind.Serializer.create('freemind')`。两个序列化器都提供 `serialize`、`deserialize`、`validate` 和 `getFormatName`，但 `'freemind'` 目前只是占位实现：`serialize` / `deserialize` 调用会抛 `JsMindError`，`validate()` 恒为 `false`。能用的只有 `'json'`，细节见[序列化](./serialization)第 3 节。

```js
const serializer = jsMind.Serializer.create('json');
const data = serializer.serialize(mind);
const copy = serializer.deserialize(data);
```

不再使用某个视图时，调用 `jm.close()`。

## 参考

下列页面列出了已发布类型声明中的类、接口和方法。标识符保持英文；类型声明中的说明文字在本页对应的英文版和中文版中成对提供。

这些页面按对象分组：每页围绕调用方实际持有的对象——`jsMind` 主对象、`jm.commander`、`jm.historyManager`、导图模型、节点、边——列出对象本身以及它的方法用到的类型。

- [JsMind](./api/jsmind) — 默认导出：`create`、`open`、`close`、`mind`、`commander`、`historyManager`，以及 `jsMind.Serializer` 等静态辅助属性与序列化类型
- [JmMind](./api/mind) — 思维导图模型
- [节点](./api/node) — 节点、内容和方向
- [边](./api/edge) — 节点之间的额外关系
- [选项](./api/options) — `create` 的配置
- [显示命令](./api/viewport) — `jm.commander` 上的命令，含 `exportImage` 的选项、结果和格式类型
- [样式与主题](./api/style) — 视觉覆盖和主题类型

这些页面覆盖 2.x API 目前提供的能力：创建并打开视图、编辑模型、序列化、导出图片、驱动视口、[可选手势](./interact)和样式。磁盘上的 JSON 文档规范见仓库中的 [`docs/requirements/v2-data-format.md`](https://github.com/hizzgdev/jsmind-v2/blob/master/docs/requirements/v2-data-format.md)。
