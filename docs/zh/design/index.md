# 设计概述

这些页面解释 jsMind V2 为什么是现在这样、各层如何配合，**不是上手手册**。想查某个功能怎么用，请看[指南](/zh/guide/)。

相关设计文章：

- [布局系统](./layout-system) — 坐标系统、盒模型、布局流程、间距规则
- [主题系统](./theme-system) — 主题数据驱动、tone、覆盖链、阴影合并
- [混合边系统](./hybrid-edge-system) — 树用直接字段，额外关系用边

jsMind v2 分六层，自底向上：model → serialization → arranger → view → application → CLI。

## 1. 分层

```
CLI         jsMind 命令入口，参数解析、退出码、无头浏览器封装
application JsMind 门面、JmMindChangeCoordinator（被动观察）、JmCommander（主动指令）
view        渲染：Shadow DOM 隔离、节点/连线/展开器、主题变量、导出图片
arranger    纯计算布局：喂入节点尺寸 → 算出坐标。零 DOM 依赖
serialization JSON/FreeMind 读写、校验器（22 个错误码）
model       JmMind / JmNode / JmEdge / JmNodeContent / style / theme 类型体系
```

其中 data / layout / view 是三层核心，jsmind / commander / coordinator 是包裹在外的一层：

<div style="text-align:center">
<svg viewBox="0 0 680 420" width="100%" style="max-width:680px" role="img" aria-label="application 与 core 分层关系图">
<title>jsMind 六角色分层总览</title>
<desc>Application 层包含 JsMind 门面、Commander 与 Coordinator；Core 层为 Data、Layout、View 三层，两层之间双向流动。</desc>
<defs>
<marker id="ah-zh-1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
<path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
</defs>
<rect x="40" y="40" width="600" height="200" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="60" y="63" font-size="14" font-weight="500" fill="var(--vp-c-brand-1)">Application</text>
<rect x="190" y="72" width="300" height="50" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="340" y="91" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">JsMind · facade</text>
<text x="340" y="107" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">create() 装配并持有全部对象</text>
<rect x="70" y="148" width="250" height="64" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="195" y="171" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Commander · 命令入口</text>
<text x="195" y="191" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">外部请求 → 视图，不改 data</text>
<rect x="360" y="148" width="250" height="64" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="485" y="171" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Coordinator · 协调者</text>
<text x="485" y="191" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">data 变更 → 更新视图</text>
<line x1="285" y1="122" x2="230" y2="148" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<line x1="395" y1="122" x2="450" y2="148" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<rect x="40" y="290" width="600" height="110" rx="20" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="60" y="313" font-size="14" font-weight="500" fill="var(--vp-c-text-1)">Core</text>
<rect x="70" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="145" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Data</text>
<text x="145" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmMind · 状态源</text>
<rect x="265" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="340" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Layout</text>
<text x="340" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">Arranger · 算坐标</text>
<rect x="460" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="535" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">View</text>
<text x="535" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmView · 渲染</text>
<line x1="220" y1="348" x2="265" y2="348" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<line x1="415" y1="348" x2="460" y2="348" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<line x1="195" y1="240" x2="195" y2="290" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<text x="205" y="268" font-size="12" fill="var(--vp-c-text-2)">commands → view</text>
<line x1="485" y1="290" x2="485" y2="240" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-1)"/>
<text x="495" y="268" font-size="12" fill="var(--vp-c-text-2)">events → coordinator</text>
</svg>
</div>

`JsMind` 只是门面，`create()` 装配出全部对象；真正干活的是 coordinator 和 commander，加上 data / layout / view 三层。

## 2. 数据流

### Agent 路径（文件 → 命令行）

```
JSON 文件 → serialization.deserialize → JmMind
    → CLI 命令 (add-child / set-text / ...) 直接操作 JmMind API
    → serialization.serialize → JSON 文件
    → validate → 校验失败则回滚
```

### 人交互路径（浏览器）

```
用户操作 → JmMind API (moveNode / addChildNode / ...)
    → JmMindChangeCoordinator.onNodeMoved / onNodeAdded / ...
    → view.settle（重排 + 重绘）
```

### 导出路径

```
JmCommander.exportImage() → JmViewHandle.capture()
    → captureShadowContent: 克隆 DOM → SVG foreignObject → canvas → Blob
```

## 3. 双通道

应用层有两条通往视图的通道，判断标准是「这个操作改不改模型」：

```
调用方 → JmCommander → JmViewHandle → JmView      （命令：导出、pan/zoom）
模型变更 → JmMindChangeCoordinator → JmView        （反应：节点增删改）
```

把第二次的流动拆开看，就是一次模型变更如何走到屏幕：

<div style="text-align:center">
<svg viewBox="0 0 680 360" width="100%" style="max-width:680px" role="img" aria-label="data 变更流动与 commander 旁路命令">
<title>变更流动核心循环</title>
<desc>Coordinator 监听 mind 事件，依次驱动 View 测量尺寸、Arranger 计算坐标、View 落位渲染；Arranger 读取 data。Commander 的旁路命令直接作用于 view，不写 data。</desc>
<defs>
<marker id="ah-zh-2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
<path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
</defs>
<rect x="250" y="40" width="180" height="48" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="340" y="58" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Coordinator</text>
<text x="340" y="74" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">监听 mind 变更事件</text>
<path d="M340 88 L340 120 M270 120 L570 120" fill="none" stroke="var(--vp-c-divider)" stroke-width="0.5" stroke-dasharray="4 3"/>
<line x1="270" y1="120" x2="270" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<line x1="420" y1="120" x2="420" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<line x1="570" y1="120" x2="570" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<text x="60" y="124" font-size="12" fill="var(--vp-c-text-2)">驱动每一步</text>
<rect x="40" y="150" width="140" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="110" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Data</text>
<text x="110" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmMind · 状态源</text>
<rect x="205" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="270" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">① View</text>
<text x="270" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">measure 测量尺寸</text>
<rect x="355" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="420" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">② Arranger</text>
<text x="420" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">calculate 算坐标</text>
<rect x="505" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="570" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">③ View</text>
<text x="570" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">settle 落位渲染</text>
<line x1="180" y1="178" x2="205" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<line x1="335" y1="178" x2="355" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<line x1="485" y1="178" x2="505" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<path d="M110 206 L110 250 L420 250 L420 206" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#ah-zh-2)"/>
<text x="180" y="244" font-size="12" fill="var(--vp-c-text-2)">calculate(mind) 读取 data</text>
<rect x="40" y="280" width="220" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="150" y="300" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Commander</text>
<text x="150" y="318" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">zoom · export · select · hit-test</text>
<path d="M260 308 L570 308 L570 206" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.5" marker-end="url(#ah-zh-2)"/>
<text x="330" y="300" font-size="12" fill="var(--vp-c-text-2)">命令直达 view，不改 data</text>
</svg>
</div>

**改模型的必须走第二条。** 折叠、移动、改文字、改样式——数据是真相，视图是投影。把模型变更塞进 Commander 会产生第二条修改入口，和 AI 走 CLI 的路径分叉。

**不改模型的走第一条。** 平移、缩放、导出——只改变观察方式，不改变任何节点。`JmViewHandle` 是视图向应用层暴露的窄接口，调用方实际拿到的是包住它的 `JmCommander`；可用的命令见[视口参考](/zh/reference/api/viewport)。

## 4. 关键决策

| 决策 | 理由 |
|------|------|
| 磁盘格式用扁平表 | diff 干净，增量定位 O(1)，与 edges 同构，无深递归 |
| LLM 交互用嵌套树 | 大纲和目录树是 LLM 训练数据的天然形式 |
| 渲染用 SVG + foreignObject | 矢量无损缩放、贝塞尔天然支持、文字排版交给浏览器 |
| Shadow DOM 无条件启用 | 样式隔离是硬需求：自包含 HTML 可能被嵌进任何网页 |
| 样式用 CSS 自定义属性 | 几何继承给宿主一次搞定，颜色继承给单节点单独覆盖 |
| arranger 零 DOM 依赖 | 布局测试在 Node 里跑，不需要浏览器 |
| 校验器独立于序列化器 | CLI 不需要加载完整 mind 就能 validate |
| v1 adapter 排最后 | 等 schema 冻结，前期写等于拿会变的模型写转换器 |

## 5. 文件索引

| 层 | 核心文件 |
|---|---|
| model | `src/model/mind.ts`, `src/model/data/node.ts`, `src/model/data/edge.ts`, `src/model/data/node-content.ts`, `src/model/data/style.ts`, `src/model/manager/node-manager.ts`, `src/model/manager/style-manager.ts` |
| serialization | `src/serialization/json.ts`, `src/serialization/freemind.ts`, `src/serialization/serializer.ts`, `src/serialization/validation.ts`, `src/serialization/serializer-factory.ts` |
| arranger | `src/arranger/mindmap.ts` |
| view | `src/view/index.ts`, `src/view/node.ts`, `src/view/edge.ts`, `src/view/view-styles.ts`, `src/view/export.ts`, `src/view/handle.ts` |
| application | `src/application/jsmind.ts`, `src/application/mind-change-coordinator.ts`, `src/application/commander.ts` |
| CLI | `src/cli/index.ts`, `src/cli/io.ts`, `src/cli/browser.ts`, `src/cli/commands/*.ts` |
