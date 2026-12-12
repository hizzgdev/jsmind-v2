# 节点交互态：tone、hover、selected 的关系

这篇记的是一个决定：**一个节点的「悬停态」和「选中态」长什么样，由 theme 里的 tone 声明，而不是一套脱离 theme/tone 的独立样式。** 它来自 2026-12-13 对 `#417`（点击选中节点）的讨论，起因是「选中该是什么颜色」迟迟定不下来——因为现状里那个颜色被写死在了 CSS 里。

## 三个正交的层

一个节点最终长什么样，是三层东西叠加出来的，它们互相独立、各管一件事：

```
节点外观 = tone（含义色） × shadow（立体感） × state（交互态）
```

- **tone** 回答「这个节点**是**什么」：`default` 是无表态，`primary` 是强调，`danger` 是危险。它是节点自身的含义，跟指针在不在它上面无关。
- **shadow**（`node.shadow`）回答「节点的立体感」：normal / hover / selected 三态投影。它与含义色无关，theme 里配一套全局的即可。
- **state** 回答「指针/选择**怎么作用**在节点上」：悬停和选中时，颜色怎么变。

关键结论：**state 的颜色归 tone，阴影归 `node.shadow`。** 两者不能混——如果把阴影也塞进每个 tone，就会变成每个 tone 各配一套投影的重复爆炸；阴影本来就跟颜色正交，不需要 tone 感知。

「选中的样式要定义在 tone 里」这个直觉是对的，但落点要精确：不是「每个 tone 手写一整套选中样式」（那是组合爆炸），而是「state 是 tone 的一个字段，跟着 tone 走」。选中一个 `danger`（红）节点，它**还是红的**，只是多了一层「我是选中的」强调——不是变成别的颜色。

## 改造前的毛病：写死 + 覆盖

`src/view/view-styles.ts` 里 `:hover` 和 `.jsmind-node-selected` 两条规则的颜色是**写死的字面量**：

```css
.jsmind-node:hover {
    background-color: #ebebeb;   /* 死值 */
    color: #333333;              /* 死值 */
}
.jsmind-node-selected {
    background-color: #11f;      /* 死值：刺眼的纯蓝 */
    color: #ffffff;              /* 死值 */
}
```

这带来两个后果：

1. **脱离 theme**：换主题时这些死值不跟着换，暗色主题会得到一块浅灰/纯蓝的硬块。
2. **覆盖 tone**：选中一个红节点，`#11f` 把红底整个盖掉——节点**不再是红的**，变成了蓝的。这正是「选中态和 tone 完全无关」的毛病。

所以「选中/悬停该长什么样」这个决定，第一步就是把这些死值删掉，改成从 theme 读值。

## 决定

**一、state 是 `JmTonePalette` 的一个可选字段。**

```ts
export interface JmToneStateLayer {
    /** 该态的背景色。可选——省略则保持节点当前显示的 fill。 */
    fillColor?: string;
    /** 该态的文字色。可选——省略则保持节点当前显示的 text。 */
    textColor?: string;
}

export interface JmToneState {
    /** 指针悬停时的颜色。可选——省略则悬停不变。 */
    hover?: JmToneStateLayer;
    /** 选中时的颜色。可选——省略则选中不变。 */
    selected?: JmToneStateLayer;
}

export interface JmTonePalette {
    fillColor: string;
    textColor: string;
    borderColor: string;
    lineColor: string;
    /** hover / selected 两态的颜色。可选——省略则两态都不变色。 */
    state?: JmToneState;
}
```

`state` 整体可选、字段也全部可选。完全没写 `state`，就是「悬停和选中都不变色」；写了但省略某个字段，就是「那个字段不变」。

**二、颜色上禁用一切算法，缺省就是「不写」。**

两条硬规则：

- **不做数值变换**：没有「fill 加深 10%」这类计算——颜色没有通用变换算法，深浅对不同 hue 不可控，暗色下会崩。
- **不做跨字段取值**：没有「选中色 = 复用 borderColor」这类借字段——borderColor 是描边色，语义上是「描边」不是「更深的填充」。

缺省的**唯一**语义是「不写 = 继承当前元素的显示色」，由 CSS `var()` 第二参数兜底，**不在 JS 里补全**。

为什么不在 JS 里补全？`selected` 和 `tone` 最终都作用在同一个 HTML 元素上，如果 `resolveToneState` 之类的东西在运行时把 `selected.fillColor` 补成 tone 的值再写一遍，就是同一个值写了两次。CSS 自定义属性本就有继承 + 兜底机制，缺省交给它就行，不需要 JS 多此一举：

```css
.jsmind-node-selected {
    background-color: var(--jm-node-selected-fill, var(--jm-node-fill));
    color: var(--jm-node-selected-text, var(--jm-node-text));
}
```

`var(--jm-node-selected-fill, var(--jm-node-fill))` 读作：state 变量没被设置，就回退到该元素已继承的 `--jm-node-fill`。注意这个回退到的是**节点此刻实际显示的 fill**——它可能是 tone 给的，也可能是节点 `style.background` 覆盖后的值。后者才是「节点现在长这样」的真相，语义正确。

如果这个「继承当前实际色」的行为不可接受，正确的修法**不是**回去算「tone 原始 fillColor」，而是**把 `state.fillColor` 显式设上**。缺省就是缺省，要精确就显式声明，没有第三条「回溯原始值」的路。

**三、选中 = 悬停，由默认主题声明，不写进代码。**

「选中态和悬停态长得一样」是这次讨论定下的交互一致性：悬停是「预告」，选中是「锁定」，用同一套视觉语言才不让人困惑。但这条是**默认主题自己的选择**，不是库的硬编码——一个主题以后想让「选中」比「悬停」更重（比如选中加描边、悬停只轻微提亮），只需给它俩配不同的 `state` 值。

默认主题里，7 个 tone 的 `hover` 和 `selected` 写成同一组值，且**只写真正要变的 `fillColor`，`textColor` 一律省略**（选中/悬停时字色不变）：

```ts
tones: {
    default: { fillColor: '#ffffff', textColor: '#333333', borderColor: '#cccccc', lineColor: '#b0b0b0',
               state: { hover: { fillColor: '#e6e6e6' }, selected: { fillColor: '#e6e6e6' } } },
    primary: { fillColor: '#428bca', textColor: '#ffffff', borderColor: '#357ebd', lineColor: '#689ece',
               state: { hover: { fillColor: '#357ebd' }, selected: { fillColor: '#357ebd' } } },
    // success / warning / danger / info / accent 同理，只写 fillColor
},
```

两点说明：

- 除 `default` 外，各 tone 的选中 fill 数值上等于其 borderColor——这是**刻意写死的字面量**，借了 border 色这个已有的和谐色作参考，但不是运行时跨字段取值。
- `default` 的 borderColor（`#cccccc`）太浅，选中后白底变浅灰、辨识度不够，故单独写死为更深的 `#e6e6e6`。

**四、`applyTonePalette` 只写显式给的值，缺省不写。**

```ts
export function applyTonePalette(
    target: CustomPropertyTarget,
    palette: Partial<JmTonePalette> | null | undefined
): void {
    if (!palette) {
        return;
    }
    const set = (name: string, value: string | undefined): void => {
        if (value !== undefined) {
            target.style.setProperty(name, value);
        }
    };
    set('--jm-node-fill', palette.fillColor);
    set('--jm-node-text', palette.textColor);
    set('--jm-node-border-color', palette.borderColor);

    // 只写 state 里显式给的字段；没给的不写，让 CSS var() 第二参数兜底到
    // --jm-node-fill / --jm-node-text（当前元素已继承的值）。不做补全。
    set('--jm-node-hover-fill', palette.state?.hover?.fillColor);
    set('--jm-node-hover-text', palette.state?.hover?.textColor);
    set('--jm-node-selected-fill', palette.state?.selected?.fillColor);
    set('--jm-node-selected-text', palette.state?.selected?.textColor);
}
```

这与 `node.ts` 里 `_applyTone` 的一贯做法一致：只 set 有值的字段，没值的靠继承。state 只是把同一套逻辑延伸到两个新态。

**五、阴影仍走 `node.shadow`，不跟 tone。**

`--jm-node-shadow-hover` / `--jm-node-shadow-selected` 继续由 `node.shadow.hover` / `node.shadow.selected` 写入（现状已如此），不塞进 tone。投影是「立体感」，不是「颜色含义」，跟 tone 正交。

## 为什么这个形状

- **tone 感知、而非独立常量**：选中的样子跟着节点自身的 tone 走，红节点选中是「更深的红边」，绿节点是「更深的绿边」，永远和谐。一套全局固定的选中色（比如固定蓝边）配不同 tone 会不协调。
- **写死、而非算法**：颜色是配置，不是计算。手写每个 tone 的选中色，效果可控、可审阅，不会有「加深 10%」在某个 hue 上翻车的意外。
- **缺省、而非强制**：`state` 可选、字段可选，一个 theme 作者可以只配「想让选中变色的那几个 tone」，其余全靠省略。写最少、语义最直白。
- **无补全、无重复**：不在 JS 里把缺省字段补成 tone 的值再写一遍——`selected` 和 `tone` 作用在同一个元素，CSS `var()` 的兜底已经覆盖了「缺省 = 继承」这件事，JS 层补全是冗余。

## 没选的形状

1. **选中态是 theme 里一个与 tone 平级的独立区块（`theme.state`），放一套全局的 hover/selected 颜色。** 简单，但它是「脱离 tone 的单独样式」——换 tone 时选中色不跟着走，红节点选中可能套个蓝边。这正是要避免的。
2. **选中色由算法从 tone 推导（如 fill 加深 10%、或 = borderColor）。** 看起来省事，但颜色变换没有通用解，对不同 hue 效果不可控，暗色下会崩；`= borderColor` 则是语义错位（描边色 ≠ 更深的填充色）。被「颜色禁用算法」这条否决。
3. **JS 层补全缺省字段（`resolveToneState` 把 `selected.fillColor` 回填成 tone 值再写进 CSS 变量）。** 冗余——同一个值写两遍，且把「缺省」从 CSS 的声明式兜底搬到了 JS 的命令式补全。被「缺省不补全」这条否决。
4. **每个 tone 手写一整套完整的 state（fill + text 全写）。** 能跑，但违背「不变就不写」——`textColor` 不变时还得每个 tone 重复写一遍 `'#ffffff'`，纯噪音。

## 落盘

`#417` 的 issue 正文里「设计结论」一节就是这份决定的可执行版，含完整代码和验收反证用例。开发开工前通读 issue 即可，不必回读对话。
