# 首页视觉与内容设计

> 本文记录 `site/index.html` 这次重版的**设计决定**：视觉从哪来、信息架构为什么长这样、双语怎么承载。实现机制（构建填什么槽、测试钉什么）在 [site-implementation.md](site-implementation.md)，本文不复述。

## 1. 设计定位：有结构的智能

首页要回答三个问题：**jsMind V2 是什么、为什么同时服务人和 Agent、我怎么开始用**。10 秒内答不完就是设计失败。

视觉基因从**产品真实导出效果**提取，不从通用官网模板套：

- 白色、开放的画布 —— 脑图活在白底上，首页主体也是白底；
- 节点用主题自带的 tone 色（`src/model/data/style.ts`）：primary `#428bca`、info `#5dc0de`、success `#5cb85c`、warning `#f0ad4e`、accent `#9b59b6`；
- 柔和曲线连接、圆角矩形节点；
- 正文深灰 `#333` 一档、次级 `#5c5f66` 一档，不用纯黑。

**被否决的方向**（owner 明确，不再回潮）：

- 灰白底 + 藏青文字 + 钴蓝按钮 + 深色展示框的「企业开发者工具」配色——不像 jsMind，显土；
- 紫色 AI 渐变、发光大脑、机器人插画等泛 AI 素材；
- 工程网格背景、大色块、厚重悬浮卡片。

原则：**靠产品本身的脑图效果出彩，不靠装饰出彩。**「专业」由排版质量（留白、对齐、字号层级）承担，不由低饱和度承担。

## 2. 信息架构（六区块）

Hero 之后按评审意见分工，每个区块只讲一件事：

| 顺序 | 区块 | 只讲一件事 |
|---|---|---|
| 01 | Hero | 定位、双 CTA、安装命令、V1/V2 边界 + 彩色脑图主视觉 |
| 02 | One kernel. Two ways to work. | 人与 Agent 共享同一内核与数据模型（架构） |
| 03 | From a prompt to a finished mind map. | Agent 用真实 CLI 创建→编辑→校验→导出（流程） |
| 04 | Structured. Reliable. Portable. | 三张能力卡：数据、可靠操作、输出形式 |
| 05 | Examples | 三张真实导出的教程脑图，兼作教程入口 |
| 06 | CTA + Footer | Get Started / GitHub；TypeScript、BSD-3-Clause、V2 Preview |

评审意见的处理（2026-12-13 外部 review，约 80% 采纳）：

- **采纳**：移除技术特性带（TypeScript/CLI+Skill 等移到页脚与场景里讲）；安装命令旁补「not yet a drop-in replacement for V1」；Agent 演示从抽象流程改为真实 CLI 操作；能力卡收为三张；主题展示与教程合并为一个 Examples。
- **修正**：`Shared kernel` 只在区块 02 讲，不再做能力卡；`Precise control` 并入 Structured data 的说明，不增第四张卡；输出只写真实支持的 **JSON、PNG/JPEG/WebP、离线 HTML**，不写 Markdown；「可复现」只说「同一份数据可再次编辑和导出」，不承诺跨环境像素一致。
- **不新增内容**：首页是开发者工具，不用十几个区块证明价值；内容只减不增。

## 3. 真实性问题

营销页上的一切可查证内容必须是**仓库里真实存在的**：

- **Hero 脑图由 jsmind-v2 本体在运行时绘制**：页面加载发布在站点的 `jsmind.umd.js`（与 Playground 同一份 bundle），`jsMind.create` + `Mind` API 构建一张**项目概览图**——四条分支分别讲支持多类用户（Agent 用 CLI / Skill、开发者用 API、读者用 HTML 文件）、数据模型统一、技术积累、完全开源；叶子数按各分支实际内容自然分布（3/2/3/3），不为对称硬凑。`jm.commander.fitToView()` 适配画布。读者看到的就是 jsMind 的真实输出，不是一张画出来的「像脑图」的图——owner 明确要求，不用静态示意图冒充产品渲染。
- **分支内容必须经得起事实核查**：只写仓库里真实存在、能查证的内容。文案以 README 的定位与协议、`team/development/milestones.md` 的 M1/M2 验收和 `v2-requirements.md` 为准——例如「十年积累」写「十年项目沉淀」而非「十年 V1 排版技术积累」（v2 是一次重写，排版未直接继承 v1），「浏览器」写「纯前端渲染，浏览器即开」而非「现代浏览器验证」（只有 Chrome 的 UI 测试，没有跨浏览器验证），「开源」写「BSD 协议、可商用、双语文档、易扩展」而非「功能完善 / 无广告」这类无法查证的口号。
- Hero 节点标签按语言即时重建（切语言 = 重新 `open` 一张对应语言的图）；bundle 加载失败时画布留空、浮层不显示，**宁可空也不展示假图**。
- 流程区的 CLI 命令、输出（`created map (root node id root)`、`launch.json: valid`、`added node ...`）来自对真实 CLI 的实际运行记录，不是 mockup；
- Examples 区的缩略图直接取教程的 `*-result.<locale>.png` 导出图，构建期复制（见 site-implementation.md）；卡片日期取该语言 frontmatter 的 `updated`（修订日期），没有再退回 `date`（发布日期），**不取构建时间**。

## 4. 双语方案：两套完整区块

首页文案变多以后，`data-en`/`data-zh` 属性承载方式不够用了（属性里塞不下链接、代码、换行）。新方案：

- **页面主体**（Hero 到 CTA）写**两套完整 `.lang-block`**（`lang-block-en` / `lang-block-zh`），`applyLanguage()` 在 `<head>` 里先定语言、切换时整组 `hidden`，不闪、不依赖请求；JS 失败时英文完整可读。
- **头部与示例区**的短文案仍用 `data-en`/`data-zh` 成对属性 + `data-href-en`/`data-href-zh`，与两个 VitePress 站的语言机制、存储键（`jsmind-docs-lang`）完全一致——一处切换，三张脸同步。
- 不加 `/en/`、`/zh/` 路由，不引入模板系统；这个页面保持「构建前就可读可 diff 的独立静态文件」（见 site-implementation.md §三张脸）。
- 两套区块手工并排维护，**结构必须一致**：`pages-site.test.ts` 的 `langBlockSkeleton` 断言比对两区块的标签序列、class、`data-en` 对、链接目标，任何一种语言悄悄少了卡片、步骤或链接都会变红。

## 5. 暗色模式

- 延续 `dark` class + `vitepress-theme-appearance` 键（与两 VitePress 站共用），判定必须在 `<head>`。
- **Hero 脑图画布和 Examples 缩略图在所有外观下保持白色**——它们是产品真实导出效果，不随站点反色；反色反而失真。
- 其余区域（文字、卡片、终端、CTA 带）正常走 CSS 变量反转。

## 6. 改动时的检查单

改首页时按序自查：

1. 命令/输出改了？先真跑一遍 CLI，抄真实输出；
2. Hero 脑图改了？它是 bundle 运行时渲染的——确认发布根的 `jsmind.umd.js` 在，且中英文标签都重建；
2. 动了 `.lang-block`？两个语言块同步改，`langBlockSkeleton` 会替你比对；
3. 动了头部四个控件或页脚？那是与 VitePress 的对齐契约，先看 site-implementation.md 的测试钉住哪些元素；
4. 新增示例？确认对应教程的 result 图两个语言都有，或接受 `publishedTutorialImage` 的回退链；
5. 桌面 1440 / 移动 390 各截一遍全页（`tmp/` 里的探针脚本可复用），暗色再过一遍。
