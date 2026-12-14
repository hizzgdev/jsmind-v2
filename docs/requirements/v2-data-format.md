# jsMind v2 数据格式规范

> **本文件定义 v2 的磁盘格式。** `src/model/` 与 `src/serialization/` 按本文件实现；后续每个 PR 改动格式时同步更新这里。
>
> **状态**：已实现并随 2.x 发布，格式已冻结。加字段仍是 minor 级的兼容扩展（不带它的老文件照样读得懂），删字段或改语义要单独立案。

> **版本标注约定**：未标注版本的 API 和格式字段从 2.0 起可用；只有 2.1 及之后新增的功能才标 `Since:`。
>
> 标注写成 `Since: 2.<minor>.0`，`<minor>` 是引入该功能的 minor 版本号（例：2.1 新增的格式字段标 `Since: 2.1.0`）。minor 版本新增 API / 格式字段时补标注，patch 版本不标；已有功能始终不标 —— 不标即表示 2.0 起就有。
>
> `Since:` 标注是文档里唯一该写三段版本号的地方：它记录功能出现在哪个版本，是历史事实，不会过期。`docs/` 其余位置不写补丁号（写 `2.x`），因为写死的版本号会和下一次发版对不上。`scripts/check-version-refs.mjs`（CI 的 `version-check` 步）按这条边界实现：放行 `Since:` 标注，拦下其他三段版本号。

---

## 1. 格式定位

### 1.1 三种表示形态

v2 的数据有**三种表示**，各自服务不同用途：

| 形态 | 用在哪 | 谁看 | 是否落地成文件 |
|---|---|---|---|
| **扁平表** | **磁盘标准格式** | 工具、git、CLI | ✅ **是唯一真相源** |
| **嵌套树** | LLM 交互 | Agent（生成/阅读） | ❌ 传输瞬间的形态 |
| **紧凑文本** | 给人/Agent 快速看结构 | 人、Agent | ❌ 终端输出 |

**磁盘上永远只有一份扁平表。** 嵌套形态只存在于「LLM 生成之后 → CLI 转扁平 → 落盘」和「要给 LLM 看 → CLI 从扁平转嵌套」这两个瞬间。

**为什么磁盘用扁平：**

| 好处 | 说明 |
|---|---|
| diff 干净 | git 里改一个节点只有一处 diff |
| 增量定位快 | `nodes[id]` 直接命中，不用走路径 |
| 与 edges 同构 | 边引用节点、节点引用父子，都是 id 引用 |
| 无深递归 | 解析是循环，不怕深嵌套 |
| 节点自包含 | 单个节点对象带齐 `id` / `parent` / `children` |

**为什么 LLM 用嵌套：** 训练数据里满是大纲和目录树，嵌套是它的天赋；扁平表要求它一边想内容一边维护 id 账本，出错面大得多。

### 1.2 版本标识

每个数据文件顶层必须带 `"format": "jsmind_v2"`。

**必填**，用于格式探测。v1 的加载器遇到不认识的 `format` 只 `console.warn` 并返回 `null`（不抛异常），所以带这个字段的 v2 文件不会被 v1 静默按 node_tree 解析。

---

## 2. 完整示例

```json
{
  "format": "jsmind_v2",
  "meta": {
    "name": "AI 工程实践",
    "author": "张同学",
    "version": "1.0"
  },
  "style": { "theme": "default" },
  "root": "root",
  "nodes": {
    "root": {
      "id": "root",
      "content": { "type": "text", "value": "AI 工程实践" },
      "parent": null,
      "children": ["jm-mw2cjf4z", "jm-mw2cjf50"],
      "folded": false,
      "side": 0,
      "data": {}
    },
    "jm-mw2cjf4z": {
      "id": "jm-mw2cjf4z",
      "content": { "type": "text", "value": "数据" },
      "parent": "root",
      "children": ["jm-mw2cjf8a"],
      "folded": false,
      "side": 1,
      "style": { "tone": "primary" },
      "data": {}
    },
    "jm-mw2cjf8a": {
      "id": "jm-mw2cjf8a",
      "content": { "type": "text", "value": "清洗" },
      "parent": "jm-mw2cjf4z",
      "children": [],
      "folded": false,
      "side": 1,
      "style": {
        "tone": "warning",
        "borderWidth": 2,
        "fontSize": 16,
        "incoming": { "style": "dashed", "width": 2 }
      },
      "data": {}
    },
    "jm-mw2cjf50": {
      "id": "jm-mw2cjf50",
      "content": { "type": "text", "value": "模型" },
      "parent": "root",
      "children": [],
      "folded": true,
      "side": -1,
      "data": { "note": "待展开" }
    }
  },
  "edges": {
    "jm-mw2cjh01": {
      "id": "jm-mw2cjh01",
      "sourceNodeId": "jm-mw2cjf8a",
      "targetNodeId": "jm-mw2cjf50",
      "type": "link",
      "label": "影响",
      "style": { "color": "#e91e63", "width": 1.5, "style": "dotted" }
    }
  }
}
```

---

## 3. 顶层结构

**对应代码：`src/serialization/json.ts` 的 `SerializedMindMap`。**

```typescript
interface SerializedMindMap {
    meta: MindMetadata;
    root: string;
    nodes: Record<string, SerializedNode>;
    edges: Record<string, SerializedEdge>;
    format?: "jsmind_v2";
    style?: JmStyle;
}
```

| 字段 | 类型 | 必填 | 默认 | 状态 |
|---|---|---|---|---|
| `meta` | `MindMetadata` | ✅ | — | 现有 |
| `root` | `string` | ✅ | `"root"` | 现有 |
| `nodes` | `Record<string, SerializedNode>` | ✅ | — | 现有 |
| `edges` | `Record<string, SerializedEdge>` | ✅ | `{}` | 现有 |
| `format` | `"jsmind_v2"` | ❌ | 无 | **新增** |
| `style` | `JmStyle` | ❌ | 继承 `default` | **新增** |

**关于 `root` 的取值**：现有实现里根节点 id 来自 `JsMindOptions.mind.rootNodeId`，默认是固定字符串 `"root"`，**不经过 `SimpleIdGenerator`**。所以文件里常见 `"root": "root"`。这个值不参与 id 稳定性约束（它是配置项，不是动态生成的节点 id），但**同一文件内必须唯一且指向真实存在的节点**。

### 3.1 `meta`

```typescript
interface MindMetadata {
    name: string;
    author: string;
    version: string;
}
```

三个字段都必填。`version` 是**用户自己的版本号**（如 `"1.0"`），跟 `format` 无关。

---

## 4. 节点

**对应代码：`src/serialization/json.ts` 的 `SerializedNode`。**

```typescript
interface SerializedNode {
    id: string;
    content: {
        type: JmNodeContentType;
        value: unknown;
    };
    parent: string | null;
    children: string[];
    folded: boolean;
    side: JmNodeSide;
    data: Record<string, unknown>;
    style?: JmNodeStyle;
}
```

| 字段 | 类型 | 必填 | 默认 | 状态 |
|---|---|---|---|---|
| `id` | `string` | ✅ | — | 现有，**必须等于它在 `nodes` 中的 key** |
| `content` | `{ type, value }` | ✅ | — | 现有，见 4.1 |
| `parent` | `string \| null` | ✅ | — | 现有，根节点必须是 `null` |
| `children` | `string[]` | ✅ | — | 现有，**顺序即显示顺序** |
| `folded` | `boolean` | ✅ | `false` | 现有 |
| `side` | `JmNodeSide` | ✅ | 见 4.2 | 现有，**是数字**，见 4.2 |
| `data` | `Record<string, unknown>` | ✅ | `{}` | 现有，用户自定义数据，原样保留 |
| `style` | `JmNodeStyle` | ❌ | 无 | **新增**，见第 5 节 |

### 4.1 `content`

```typescript
const JmNodeContentType = {
    Text: 'text'
} as const;
type JmNodeContentType = typeof JmNodeContentType[keyof typeof JmNodeContentType];
```

**现有实现只有 `Text: 'text'` 一个取值。** `type` 字段保留是为了将来扩展（富内容），但**遇到不认识的类型应当报错，不静默降级**。

**`value` 在类型上是 `unknown`**（因为将来可能承载非文本内容），当前 `type === 'text'` 时它是 `string`。

### 4.2 `side` 是数字，不是字符串

**对应代码：`src/model/data/node.ts` 的 `JmNodeSide`。**

```typescript
export const JmNodeSide = {
    SideB: -1,      // left
    Center: 0,      // center
    SideA: 1,       // right
} as const;
export type JmNodeSide = typeof JmNodeSide[keyof typeof JmNodeSide];
```

| 值 | 含义 |
|---|---|
| `-1` | `SideB`，左侧 |
| `0` | `Center`，居中（根节点） |
| `1` | `SideA`，右侧 |

**JSON 里就是数字**，序列化和反序列化都直接搬运（`node.side = nodeData.side`），不做名字转换。

**默认值：**
- 根节点：`0`（`Center`）
- 其他节点：继承父节点的值；父为 `0` 时取 `1`

> **注意**：数字在 JSON 里可读性差（`"side": 1` 不直观）。这是现有实现的取值方式，本规范暂按现状保留。若将来决定在序列化层转成 `"left"/"center"/"right"`，需要同时调整 `SerializedNode.side` 的类型和反序列化逻辑，属于一次独立的格式变更。

### 4.3 文本是自由文本

**节点文本可以是任意内容**：大段文字、含 `/`、含换行、含 HTML 特殊字符。

**所以：**
- **不能用文本或路径定位节点**（详见第 8 节）
- **渲染时必须转义**（`<`、`>`、`&`）
- **`context` 命令默认截断到 40 字符**（详见 8.3）

## 5. 样式与主题

### 5.1 tone：五个语义色 + 两个中性色

```typescript
export const JmTone = {
    Default: 'default',   // 没有表态
    Primary: 'primary',   // 重点
    Success: 'success',   // 成立 / 通过
    Warning: 'warning',   // 注意
    Danger:  'danger',    // 有问题
    Info:    'info',      // 补充信息
    Accent:  'accent',    // 只是想让它在视觉上跳出来，不含判断
} as const;

export type JmTone = typeof JmTone[keyof typeof JmTone];
```

**`primary` 到 `info` 是语义的** —— 它们表达「这个节点在这张图里扮演什么角色」，是对内容的判断。

**`accent` 不是语义的** —— 它只说「让这个显眼一点」，不附带「重要」「有问题」之类的断言。之所以单独留一个，是因为 v1 的 `theme-wisteria`（紫色）在五个语义色里没有归宿，硬塞进去会让某个语义色的含义被稀释。

**tone 只表达颜色，不表达几何。** 语义角色的本质就是颜色；几何应该正交（一个节点可以同时是「warning 色 + 粗边框 + 大字号」）；对 Agent 友好（副作用越小，生成越可控）。

**配色用实心填充 + 白字**，取自 v1。淡色调（浅底深字）在小尺寸下几乎看不出区别，一屏十几个节点时「哪个不一样」要靠找。v1 那批配色名里有四个与语义色几乎同色相（`belizehole` 与 `primary` 差 4°、`pomegranate` 与 `danger` 差 4°、`pumpkin` 与 `warning` 差 7°、`nephrite` 与 `success` 差 25°），因此并入对应 tone，不再单列；`greensea`/`orange` 同理。三档中性灰（`asbestos`/`clouds`/`asphalt`）由 `default` 承担，不另设。

### 5.2 `JmNodeStyle`

```typescript
export const JmLinePattern = {
    Solid:  'solid',
    Dashed: 'dashed',
    Dotted: 'dotted',
} as const;

export type JmLinePattern = typeof JmLinePattern[keyof typeof JmLinePattern];

/** 线的曲线形态。与 pattern 是两个正交的维度。 */
const JmLineCurve = {
    Straight: 'straight',
    Bezier:   'bezier',
} as const;

export type JmLineCurve = typeof JmLineCurve[keyof typeof JmLineCurve];

interface JmLineStyle {
    color?: string;
    width?: number;
    pattern?: JmLinePattern;              // 实线 / 虚线 / 点线
    curve?: JmLineCurve;                  // 曲线形态
}

interface JmNodeStyle {
    tone?: JmTone;
    background?: string;
    color?: string;
    borderColor?: string;
    borderWidth?: number;
    borderStyle?: JmLinePattern;
    fontSize?: number;                    // px
    fontWeight?: "normal" | "bold";
    incoming: JmLineStyle;                // always present on a node; {} means "the theme decides"
}
```

**模型侧 `incoming` 必填，文件里可省。** 节点永远有一条连到父节点的线，所以模型里的 `node.style.incoming` 始终是对象——空的表示继承主题——调用方写 `node.style.incoming.color` 不需要先判断存在。落盘时用的是 `JmNodeStyleOutput`（`incoming?`）：空的 `incoming` 会被省略，只设了 tone 的节点读回来仍是 `{"tone": "primary"}`，反序列化时补回空对象。

**`incoming` 挂在子节点上** —— 一条线唯一对应一个子节点，这是最自然的归属。字段名与布局层对齐（`calculateNodeIncomingPoint` / `calculateNodeOutgoingPoint`）。

**跨节点的 `edge` 用同一个 `JmLineStyle`**，避免两套字段名不一的体系。

### 5.3 `JmTheme`

```typescript
interface JmToneStateLayer {
    fillColor?: string;             // 省略 = 沿用节点此刻的 fill
    textColor?: string;             // 省略 = 沿用节点此刻的 text
}

interface JmToneState {
    hover?: JmToneStateLayer;       // 指针悬停
    selected?: JmToneStateLayer;    // 选中
}

interface JmTonePalette {
    fillColor: string;
    textColor: string;
    borderColor: string;
    lineColor: string;
    state?: JmToneState;            // 省略 = 悬停/选中时保持 tone 不变
}

interface JmThemeShadowLayer {
    offsetX: number;      // px
    offsetY: number;      // px
    blur: number;         // px
    color: string;
}

interface JmThemeShadow {
    normal: JmThemeShadowLayer;      // 静止
    hover: JmThemeShadowLayer;       // 指针悬停
    selected: JmThemeShadowLayer;    // 选中
}

interface JmStyle {
    theme?: string;
    defaultTone?: string;            // 无显式 tone 的节点回落到它；省略 = "default"
    background?: string;
    tones?: Partial<Record<JmTone, Partial<JmTonePalette>>>;
    node?: Partial<{
        radius: number;
        padding: number;
        fontSize: number;
        rootFontSize: number;        // 根节点字号，与正文分开
        fontFamily: string;
        lineHeight: number;          // 倍率，不是像素
        borderWidth: number;
        maxWidth: number;            // 超过则换行
        shadow: Partial<{
            normal: Partial<JmThemeShadowLayer>;
            hover: Partial<JmThemeShadowLayer>;
            selected: Partial<JmThemeShadowLayer>;
        }>;
    }>;
    line?: Partial<{
        width: number;
        pattern: JmLinePattern;
        curve: JmLineCurve;
    }>;
    expander?: Partial<{
        size: number;
        radius: number;
        fontSize: number;
        lineHeight: number;          // px
        borderWidth: number;
    }>;
}
```

**`state` 是 tone 的延伸，不是第四组独立颜色。（`Since: 2.4.0`）** 节点外观是 `tone（含义色）× node.shadow（立体感）× state（交互态）` 三层正交叠加：交互态的颜色归 tone，阴影仍归 `node.shadow`。`state.hover` / `state.selected` 各自声明该状态下要换的 `fillColor` / `textColor`，二者都可省；省掉的字段不是「回到 tone 的原值」——渲染层不补全、也不做加深变浅一类的数值变换，而是由 CSS `var()` 的第二参数兜底到节点此刻实际显示的 fill/text（那可能已经是节点级 `style.background` 覆盖后的颜色）。要精确控制就显式写出来，没有第三条路。

**`state` 可以落盘。** 它是 `tones` 覆盖的一部分，所以 `"tones": { "primary": { "state": { "selected": { "fillColor": "#357ebd" } } } }` 是合法的文件内容；省略整个 `state` 表示该 tone 在悬停与选中时维持原样。

**`shadow` 为什么拆成四段而不是一个 CSS 字符串** —— `"1px 1px 1px #666"` 没法按字段合并，改一个模糊半径也得重写整串；拆开之后 `hover.blur` 单独设置是合法的，其余沿用预设。

**`rootFontSize` 与 `fontSize` 分开** —— 根节点是这张图的标题，v1 用 24px 配 16px 正文。合成一个字段就必须二选一，层级感随之消失。

**`lineHeight` 是倍率** —— 跟随 `fontSize` 缩放，不需要为每个字号另配一个像素值。**`expander.lineHeight` 例外，是像素**，因为展开器的文字大小和尺寸各自独立，倍率没有意义。

**读法只有一种：** `style` 是「这个 mindmap 的样式声明」—— 它**继承 `style.theme` 指向的预设**（不写就继承 `default`），然后**应用声明的其余字段**。

```json
"style": { "theme": "default", "background": "#fafafa" }
```
= 继承 `default`，把背景改成 `#fafafa`。

```json
"style": { "background": "#101010", "node": { "radius": 8 } }
```
= 同样继承 `default`（`theme` 隐含），只改这两处。

**必须深度合并，不能用浅合并** —— `tones: { primary: { fillColor: "#f00" } }` 做浅合并会把整个 `primary` 替换掉，`textColor`/`borderColor`/`lineColor` 全丢，节点变黑底黑字。

**`state` 比 palette 再深一层，必须逐层合并。** 覆盖 `state.selected.fillColor` 只改这一个字段：`state.selected` 里没写的 `textColor` 要留下，`state.hover` 整个也要留下——只覆盖 `selected` 不能把 `hover` 一起替换掉。形状与 `node.shadow` 的 state → layer 合并相同。

**第一版只内置 `default` 一个预设。** 暗色是另一个预设，不是「同一主题的 dark 变体」。

### 5.4 覆盖链

```
tone：  node.style.tone            ??  theme.defaultTone       ??  "default"
颜色：  node.style.<显式>          ??  theme.tones[有效 tone].<对应色>
状态色：theme.tones[有效 tone].state.<态>.<字段>      （缺省 = 该节点此刻的显示色，由 CSS var() 兜底）
几何：  node.style.<显式>          ??  theme.node.<默认>
线色：  node.style.incoming.color  ??  theme.tones[子节点 tone].lineColor
线宽：  node.style.incoming.width  ??  theme.line.width
线型：  node.style.incoming.pattern ??  theme.line.pattern
形态：  node.style.incoming.curve   ??  theme.line.curve
```

**`tone` 是第一行，因为它是后面「有效 tone」的来源。** 没有显式 tone 的节点用文档级 `style.defaultTone`（`Since: 2.1.0`），省略即 `default`。它存的是 tone 名字而不是调色板，所以 `tones` 覆盖仍然叠在它上面；连线颜色同样按子节点的有效 tone 取色。

**线的颜色取子节点的 tone，不是父节点。** 一条线唯一对应一个子节点，所以子节点拥有它，这一点和「`incoming` 挂在子节点上」是同一个理由。v1 的 `show_lines` 也是从子节点的 `data["leading-line-color"]` 取色。

想让一整条分支同色，做法是给分支上的节点都设同一个 tone，而不是让线去继承父节点 —— 后者会导致父节点一改色，整棵子树的线全部被动变化。

**`curve` 不参与 tone 回退。** tone 是颜色，让它携带几何信息会导致「同 tone 不同形态」无法表达。

---

## 6. 边

```typescript
interface SerializedEdge {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    type: JmEdgeType;
    label: string | null;
    style?: JmLineStyle;
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✅ | 必须等于它在 `edges` 中的 key |
| `sourceNodeId` | ✅ | 起点节点 id，必须存在 |
| `targetNodeId` | ✅ | 终点节点 id，必须存在 |
| `type` | ✅ | 关系类型，当前代码只有 `JmEdgeType.Link = 'link'` |
| `label` | ✅ | 标签文字，无标签写 `null` |
| `style` | ❌ | 线样式，同 `JmLineStyle` |

**`edges` 只表达树之外的额外关系。** 父子关系**永远**由 `node.parent` / `node.children` 表达，**不写进 `edges`**。

**第一版渲染器不画边**（只校验不渲染），但数据要能存、能往返。这是为将来留扩展性。

---

## 7. id 稳定性（硬约束）

### 7.1 规则

> **id 一旦分配，永久不变。删除节点不重排，新增节点取新号。**

**因此 `jm-a1, jm-a2, jm-a7` 中间的空号是正常且正确的。**

**为什么这条是硬约束：** `id` 是**唯一的节点定位方式**（见 8.1）。一旦重排，Agent 记下的 id 就会指向错误的节点——**改了不该改的地方，且无人察觉。**

### 7.2 生成规则（现状）

```typescript
// src/generation/index.ts
class SimpleIdGenerator {
    seed = new Date().getTime();      // millisecond timestamp at instance creation
    seq  = 0;

    newId() {
        this.seq++;                                           // monotonically increasing
        return this.prefix + (this.seed + this.seq).toString(36);
    }
}
// JmMind creates new SimpleIdGenerator('jm-')
```

**稳定性的来源：**
- `seq` 只递增，删除不回收
- id 不参与排序或位置计算
- 代码库中**没有**任何重新编号的逻辑

### 7.3 去重

**`addNode` 时检查生成的 id 是否已存在于 `nodes` 中，冲突则重新生成。** 不需要在 seed 层面做文章——id 的具体值无人关心，唯一性才是要求。

**加载文件后 seed 会变**（新实例的当前时间戳），导致新增 id 与既有 id 前缀不同。**这不影响正确性**，只是看起来不连续。

---

## 8. 节点定位

### 8.1 只用 id，不用路径或文本

**这是本规范里最重要的一条设计决定。**

**节点文本是自由文本**（见 4.3），所以：

| 定位方式 | 为什么不可行 |
|---|---|
| **路径**（`根/数据/清洗`） | 文本含 `/` 就无法无歧义表示层级；大段文字让路径长得离谱；同层重名直接撞车；节点改名即失效 |
| **文本匹配**（`--parent "清洗"`） | 只能严格匹配；不匹配时调用方还得回退去查，**失败路径比直接查更贵** |

**所以：修改类命令只接受 `--node-id` / `--parent-id` 这类精确参数。**

### 8.2 查可以宽松，改必须精确

**两件事的精确度要求分开：**

```
查（context）：按文本定位 —— 标签对不上只影响看到什么，不影响改什么
改（mind *）：必须精确 —— 只用 id
```

**标准工作流：**

```
① 定位：    jsmind context mind.json --highlight "清洗规则"
   ← highlighted:
       "清洗规则" -> "root"/"n4"/"n5"      ← 最后那个 id 才是目标

② 精确改：  jsmind mind add-child mind.json --parent-id n5 --text "去重"
   ← ✓ added "去重" under 清洗规则 (id: n47)
```

### 8.3 `context` 的输出约束

- **id 放行首并左对齐**，成列排列，便于复制
- **默认截断到 40 字符**（`--max-text` 可调，`--full-text` 关闭）
- **多行文本压成一行**（换行替换为空格），否则树形结构被打断
- 截断以 `…` 结尾

---

## 9. 完整性校验

`validate` 必须逐项检查下列规则，每项有独立错误码。

### 9.1 结构完整性

| 检查 | 错误码 |
|---|---|
| `format` 存在且等于 `"jsmind_v2"` | `E_FORMAT` |
| `meta` 三个字段齐全且为字符串 | `E_META` |
| `nodes` 是对象 | `E_NODES_MISSING` |
| `edges` 是对象 | `E_EDGES_MISSING` |
| `root` 指向的节点存在于 `nodes` | `E_ROOT_MISSING` |
| `nodes` 每个 key 等于其值的 `id` | `E_NODE_KEY_MISMATCH` |
| `edges` 每个 key 等于其值的 `id` | `E_EDGE_KEY_MISMATCH` |

### 9.2 引用完整性

| 检查 | 错误码 |
|---|---|
| 每个 `node.parent` 要么是 `null`，要么存在于 `nodes` | `E_NODE_PARENT_MISSING` |
| 每个 `node.children` 的元素都存在于 `nodes` | `E_NODE_CHILD_MISSING` |
| 每个 `edge.sourceNodeId` / `targetNodeId` 都存在 | `E_EDGE_NODE_MISSING` |
| **恰好一个节点的 `parent === null`**，且它等于 `root` | `E_MULTIPLE_ROOTS` / `E_ROOT_PARENT_SET` |
| 非根节点的 `side` 不得为 `0`（中心只属于根） | `E_NON_ROOT_SIDE_CENTER` |

### 9.3 一致性（双向引用）

| 检查 | 错误码 |
|---|---|
| `nodes[p].children` 含 `c` ⟺ `nodes[c].parent === p` | `E_PARENT_CHILD_MISMATCH` |

**这条是最容易静默出错的** —— 图上画得出来，但某个节点实际挂不上树。

### 9.4 无环

| 检查 | 错误码 |
|---|---|
| 从每个节点向上追溯 `parent`，不得回到自身 | `E_CYCLE` |

**环要报在环自己的成员上，不是报在指向环的节点上。** 若 `d.parent = a` 而 `a → b → c → a` 成环，从 `d` 向上追溯确实会重复经过节点，但重复的是 `a` 不是 `d` —— 报在 `d` 上等于说"从 d 出发会回到 d"，是错的。同一个环从不同起点追溯会得到同一批成员，按成员集合去重，**每个不交叠的环各报一次**，报在成员 id 最小的那个上以保证输出稳定。

### 9.5 取值合法性

| 检查 | 错误码 |
|---|---|
| `content.type` 为 `"text"` | `E_CONTENT_TYPE` |
| `edge.type` ∈ `JmEdgeType` 已知值（当前只有 `"link"`） | `E_EDGE_TYPE` |
| `side` ∈ `{-1, 0, 1}`（JSON 里是数字，见 4.2） | `E_SIDE` |
| `side === 0` 的节点必须是根（见下） | `E_NON_ROOT_SIDE_CENTER` |
| `style.tone` / `style.defaultTone` ∈ 已知 tone 值（见附录） | `E_TONE` |
| `style.borderStyle` / `incoming.pattern` ∈ `{solid,dashed,dotted}` | `E_LINE_STYLE` |
| `style.fontSize` / `borderWidth` 为正数 | `E_STYLE_RANGE` |
| `style.theme` 若是字符串，必须在内置预设表中 | `E_THEME_UNKNOWN` |

**`side: 0` 不是「中间」，是「没有方向」。** 它只有根节点能表达，因为布局要靠它确定「从哪一点向两边铺开」。子节点带 `0` 时布局找不到落点，结果是**不画** —— 数据本身没问题、校验也通过，只有图里少了一个节点，事后很难查。

`E_SIDE` 管的是「值不合法」（比如 `5`），`E_NON_ROOT_SIDE_CENTER` 管的是「值合法但这个节点不该用」。两者分开，是因为修法不同：前者改数字，后者要么补方向、要么把节点挂对父节点。

### 9.6 错误输出格式

```json
{
  "valid": false,
  "errors": [
    { "code": "E_PARENT_CHILD_MISMATCH", "path": "nodes/jm-c1", "message": "..." }
  ]
}
```

**错误必须带 `code`** —— 调用方（CLI、宿主、Agent）能据此分支处理，而不是去解析人类可读的文案。

---

## 10. autofix

### 10.1 默认不修

**`validate` 默认只报告，不改文件。** 加 `--autofix` 才写入。

### 10.2 修复规则

| 问题 | 修复动作 | 依据 |
|---|---|---|
| `parent` 指向不存在的节点 | **挂到 `root`** | 保住数据，不丢 |
| `children` 含不存在的 id | **删除该引用** | 引用本就无效 |
| `parent` 与 `children` 矛盾 | **以 `children` 为准重算 `parent`** | 见 10.3 |
| 出现环 | **断开成环处，挂到 `root`** | 破除环 |
| 根节点带 `parent` | **清为 `null`** | 根无父 |
| 多个 `parent === null` | 保留 `root` 指向的，其余挂到 `root` | 单根约束 |
| 节点 `id` 与 key 不符 | **以 key 为准，改写 `id`** | key 是容器索引 |

### 10.3 为什么以 `children` 为准

- **`children` 是有序列表**，兄弟顺序有语义，不能随便重建
- **`parent` 是单一引用**，可以从 `children` 完全推导
- **让可推导的服从权威源**，方向唯一

**例外：孤儿节点。** 某节点 `parent` 指向 A，但 A 的 `children` 不含它。按 `children` 为准它不会成为 A 的孩子，**此时挂到 `root` 并报告** —— 宁可位置不对，也不丢数据。

### 10.4 必须输出改动清单

```
$ jsmind validate mind.json --autofix
Fixed 3 integrity problems:
  1. jm-a1: parent "jm-nonexistent" does not exist → attached to root
  2. jm-b2: children contained "jm-gone" → reference removed
  3. jm-c3: parent said "jm-d4" but jm-d4.children did not include it → attached to root
Wrote mind.json
```

**绝不静默修复。** 用户必须能知道「我的数据被怎么改了」。

### 10.5 autofix 不做的事

- **不删除节点**（即使看起来是孤儿也挂到根）
- **不重建 `children` 顺序**（顺序信息无法从其他数据推导）
- **不修改 `content`**（内容永远是用户的）

---

## 11. 与 v1 的映射（供将来的 adapter 参考）

**adapter 排在 S13，此处只记录映射关系，供 S1 设计时避开「映射不回去」的坑。**

| v1 | v2 | 转换方式 |
|---|---|---|
| `node_tree` 嵌套结构 | `nodes` 扁平表 | 递归展开，分配 id |
| `topic` | `content.value` | 直接 |
| `expanded` | `folded` | **取反** |
| `direction` | `side` | `left`/`right` 直接映射 |
| `data` | `data` | 直接 |
| （无） | `style` / `style` | **导出 v1 时丢弃 + 报告** |
| （无） | `edges` | **导出 v1 时丢弃 + 报告** |

**方向性：v1 格式冻结，能力上 v2 覆盖 v1。** 但**数据结构不同，必须经 adapter 转换，不能直接互通**。

**导出 v1 时的丢弃必须报告，但不写进文件** —— 返回损失清单，文件本身保持纯 v1。

---

## 12. 待定项

| 项 | 当前倾向 |
|---|---|
| ~~`format` 的确切值~~ | **已定并实现**：`"jsmind_v2"`，校验层拒绝其他值（`E_FORMAT`） |
| ~~内置主题表的具体配色~~ | **已定并实现**：默认主题与预设主题在 `src/model/data/style.ts`，配色沿用 v1 的实心填充 + 白字 |
| ~~`edge.type` 的取值名单~~ | **已定并实现**：当前只有 `link` 一种，名单以外报 `E_EDGE_TYPE` |
| 是否支持 `content.type` 的其他值 | 第一版只 `text` |
