# 节点移动

`JmMind.moveNode()` 一次调用可以同时完成三件事：换父节点、换兄弟位置、换方向。

类型细节见 [JmMind](/zh/reference/api/mind) API 参考。

## 1. API

```ts
moveNode(nodeId: string, destOptions: NodeDestinationOptions): JmNode
```

```ts
interface NodeDestinationOptions {
    parentId: string;       // 目标父节点 id（必填）
    position?: number;      // 在兄弟中的位置索引（省略则放到末尾）
    side?: JmNodeSide;      // 规范值 SideB/Center/SideA（-1/0/1）；水平别名 Left/Right。运行时名是 jsMind.NodeSide，类型名是 JmNodeSide。
}
```

**所有字段都是可选的……除了 `parentId`。** 空 `{}` 会抛错，因为至少要知道往哪放。

## 2. 行为

### 换父节点

`parentId` 指向与当前父节点不同的节点时，先从原父节点的 `children` 中移除，再插入到新父节点。**自动防止循环**——如果把一个节点的父节点设成它自己的后代，抛 `JsMindError`。

父子关系保存在节点自身的 `parent` / `children` 字段上，而不是写成边。见[混合边系统](/zh/design/hybrid-edge-system)。

### 换兄弟位置

`position` 是目标索引。`0` 是第一个，`null` / `undefined` 是末尾。如果只改位置不想换父，传同一个 `parentId`：方法识别到父节点没变，跳过父节点操作只做兄弟重排。

### 换方向

`side` 影响视图布局，不影响数据树。如果把节点移到 root 下，可以用 `side` 来指定方向。`SideA`、`SideB` 和 `Center` 是与朝向无关的规范模型值（`SideB = -1`，`Center = 0`，`SideA = 1`）。`Left` 和 `Right` 是当前水平导图的别名：`jsMind.NodeSide.Left = SideB = -1`，`jsMind.NodeSide.Right = SideA = 1`。文档和示例在当前产品里用 `jsMind.NodeSide.Left` / `Right` 作为首选写法；`SideA` / `SideB` 以及数字 `-1` / `1` 继续有效。若以后为垂直布局增加 `Up` / `Down`，它们同样只是别名，不是新的规范值。`Center`（`0`）仅用于根节点。根节点不受此影响——它固定为 `Center`。运行时名是 `jsMind.NodeSide`；`JmNodeSide` 是同一个对象的类型名。

### 根节点保护

**动根节点是空操作**——直接返回根，不抛错、不改任何东西。根不能被移动，因为它是所有节点的祖先。

## 3. 事件

只有**实际发生了变化**才会发 `NodeMoved` 事件。比较的是操作前后的真实状态，不是传进来的参数：

- `parentChanged`：旧父 id ≠ 新父 id
- `positionChanged`：旧索引 ≠ 新索引
- `sideChanged`：旧方向 ≠ 新方向

事件数据里只带变了的那几项（`oldParentId` / `oldPosition` / `oldSide`），没变的不带。观察者不用猜「这次到底什么变了」。

## 4. 使用示例

```ts
// 换父 + 定位置
mind.moveNode('jm-a1', { parentId: 'jm-b2', position: 0 });

// 只改兄弟顺序（同一个 parentId）
mind.moveNode('jm-a1', { parentId: 'jm-a1-parent', position: 2 });

// If you move a node under the root, you can use side to set the direction.
mind.moveNode('jm-a1', { parentId: mind.root.id, side: jsMind.NodeSide.Left });

// Change parent, position, and side when the new parent is the root
mind.moveNode('jm-a1', { parentId: mind.root.id, position: 1, side: jsMind.NodeSide.Left });
```
