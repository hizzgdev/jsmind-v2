# 导出图片

把渲染好的脑图存成 PNG（也支持 JPEG / WebP）。

两个入口，同一套实现：

| 入口 | 形态 |
|---|---|
| 浏览器 | `await jm.commander.exportImage(options)` → `Blob` |
| 命令行 | `jsmind export image <file> <out.png>` |

另见[显示命令](/zh/reference/api/viewport) API 参考和 [CLI](/zh/guide/cli) 页面。

## 1. 尺寸语义

**图片尺寸就是内容的尺寸，不做裁剪、不补边。**

视图内部维护的尺寸是下面两者的较大值：

```
max(容器尺寸, 脑图内容尺寸 + 视图 padding)
```

所以会出现两种情况，都是想要的结果：

- **内容比容器小** → 图片按容器大小出，四周的空白**保留**。这是「这里本来就没东西」的诚实表达。
- **内容比容器大** → 视图自己会撑开，图片跟着撑开，**不会按容器边界裁掉**。

超过容器时不裁剪这一条容易做错。`.jsmind-inner` 的尺寸由 CSS 决定，`clientWidth` 读到的是**视口**而不是脑图：拿它当导出尺寸，大图就会被裁成窗口那么大，而且不报错。所以尺寸由视图单独维护并显式传给导出逻辑，不从元素上读。

## 2. 浏览器 API

```ts
const jm = await jsMind.create(container);
await jm.open(mind);

const { blob, width, height, cssWidth, cssHeight } = await jm.commander.exportImage({
    scale: 2,             // 输出倍率，默认 2
    type: 'image/png',    // image/png | image/jpeg | image/webp
    quality: 0.9,         // 仅对 jpeg / webp 有效，png 会被忽略
    transparent: true,    // 需显式打开；默认保持主题背景；用于 JPEG 时会被忽略
});

// blob 可以直接 createObjectURL、写进 FormData、或交给剪贴板
const url = URL.createObjectURL(blob);
```

示例视图运行在默认视口模式，没有绑定手势。若要展示比容器更大的导图，传 `{ view: { viewportMode: 'native' } }` 或自行接入手势。`exportImage` 本身与视口模式无关。

返回值里的四个尺寸：

| 字段 | 含义 |
|---|---|
| `width` / `height` | 输出图片的像素尺寸 |
| `cssWidth` / `cssHeight` | 布局尺寸，即 `width / scale` |

没有打开导图就调也没关系：视图什么都不画，结果是一张空图，而不是错误。

## 3. 命令行

`export` 的第一个位置参数是产出种类（`Since: 2.3.0`）。本页讲 `image`；另一种 `html` 见指南中的 [CLI](/zh/guide/cli) 页面。

```bash
jsmind export image <file> <out.png> [options]
```

| 选项 | 默认 | 说明 | 版本 |
|---|---|---|---|
| `--width <px>` | 1200 | 布局用的视口宽度 | — |
| `--height <px>` | 800 | 布局用的视口高度 | — |
| `--scale <n>` | 2 | 输出倍率 | — |
| `--type <format>` | png | 输出编码：`png`、`jpeg` 或 `webp`。`jpg` 也接受，等同于 `jpeg`。 | — |
| `--transparent` | — | 透明背景（PNG 和 WebP；需显式打开）。用于 JPEG 时会忽略该选项并给出警告。 | `Since: 2.1.0` |
| `--json` | — | 机器可读输出 | — |

`--type` 决定的是编码，不是文件名：写出的字节就是它指定的格式，输出路径则原样使用。两者不一致时（`out.png --type jpeg`）照样导出，stderr 打一行警告、退出码仍是 `0` —— 产物常常是按消费它的工具命名的，两边都不该被覆盖。比对只看扩展名（`.png`、`.jpg` / `.jpeg`、`.webp`）；认不出图片格式的扩展名不参与比对。

```bash
$ jsmind export image example/v2-features.json preview.png
preview.png: 2400x1600 (174.9 KB)

$ jsmind export image example/v2-features.json small.png --width 400 --height 300
small.png: 2095x1032 (145.0 KB)      # 视口装不下，图反而更大，没被裁
```

**需要 Chromium。** 找不到会直接报错，并提示设置 `CHROME_PATH`；不会退化成「导出了一张空白图」。CI 在导图之前单独跑一步 `google-chrome --version`，让缺浏览器的失败看起来像缺浏览器，而不是像渲染 bug。

退出码沿用 CLI 契约：`0` 成功、`1` 数据非法（不启动浏览器，先校验）、`2` 用法错误、`3` IO 或运行时失败。

### 浏览器启动慢的时候

启动 Chromium 是整个导出里唯一取决于机器、而不取决于导图的环节。命令最多等 **60 秒**，等浏览器打开 DevTools 端口；`JSMIND_BROWSER_START_MS`（毫秒，`Since: 2.1.0`）可以改这个预算。不是正数的值会被忽略、回落到默认值，免得 CI 里一个笔误让每次导出都报用法错误。

等待不是一次盲等，失败也不只是一句话：

- 端口是**先绑定探测再用**的。端口已被占用只花一次探测，而不是把整个超时都耗在轮询一个这个浏览器根本没监听的端口上。
- 报错会区分两件完全不同的事。要么**进程启动后已经退出**，信息里带退出码和 Chromium stderr 的最后几行（沙箱被拒、profile 写不进去）；要么**进程还在跑但始终没监听**，信息里带端口、等待时长、最后一次连接的错误，以及 Chromium 的 stderr。

两种情况都是退出码 `3`，仓库里的 `Render preview` 就凭这一点重试一次——也只在这时重试；数据文件有问题或页面抛错不会重试，因为重试一遍还是同样的结果。

## 4. 实现方式

### 为什么是 foreignObject

浏览器**没有**把 DOM 子树转成像素的 API。最接近的 Element Capture / Region Capture 是 Screen Capture API 的一部分，需要用户授权弹窗，脚本调不了。

业界通行做法（snapDOM 等库）是把标记交还给浏览器的渲染引擎：

```
克隆渲染结果 → 包进 SVG <foreignObject> → Image 解码 → drawImage → toBlob
```

**canvas 在这里只做转码，不重绘。** 这是和「用 canvas API 把节点和连线一个个画出来」的关键区别 —— 后者等于再写一套渲染器，文字换行、阴影、贝塞尔曲线都得重新实现，而且必然和 DOM 的结果有出入。

因为标签直接复用浏览器已经算好的结果，导出图与屏幕所见完全一致，包括文字换行位置。

### 五个静默失败的坑

都是实际踩到的，而且**全都不报错**，只表现为图不对：

1. **`blob:` URL 会污染 canvas。** SVG 带了 `foreignObject` 之后，Chrome 把它当跨源，`toBlob` 抛 `SecurityError`。必须用 `data:` URL。

2. **`<svg>` 元素的 `outerHTML` 没有 `xmlns`。** 元素本身已经在 SVG 命名空间里，序列化器就省掉了。但这段标记要被当作 XHTML 重新解析，没有命名空间它就只是个未知元素，**整层连线不画**。

3. **主题的 CSS 变量设在 host 上，克隆带不走。** 节点上的内联变量会跟着克隆，host 上的不会。漏掉的话每个节点都失去填充、边框、圆角和阴影，导出图只剩裸文字。

4. **`for...of` 遍历 `CSSStyleDeclaration` 拿到的是索引。** 得到 `"0"`、`"1"` 而不是属性名，于是筛 `--jm-` 前缀筛出零个，静默。要读元素的内联 `style` 属性。

5. **computed 的 `font-family` 带引号。** `"Times New Roman"` 里的引号会提前结束 XML 属性，SVG 解析失败，而 `Image.onerror` 只会说 "failed to load"。

另外两条不是坑但要知道：容器自己的 `overflow: auto` 会把滚动条画进图里（导出时置为 `visible`）；折叠分支的隐藏子节点仍占着 (0,0) 的盒子，凡是按节点并集算范围的地方都会被它们拉偏。

## 5. 相关文件

| 文件 | 职责 |
|---|---|
| `src/view/export.ts` | 克隆、拼 SVG、解码、编码 |
| `src/application/commander.ts` | `exportImage()` 公共入口 |
| `src/cli/browser.ts` | 无头浏览器 + DevTools 协议 |
| `src/cli/commands/export.ts` | `jsmind export image` |

CI 的 PR 预览图走的就是 `jsmind export image`，不再有独立的截图脚本 —— 预览图和用户拿到的图必须是同一条路径产出的。
