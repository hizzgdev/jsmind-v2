# 站点实现说明

`site/index.html`、`example/playground.html` 和 `scripts/assemble-site.ts` 里原本写着大量「为什么这样实现」的注释。这两个文件是**发布源**：注释随页面发到线上，读者「查看源代码」就能读到测试文件名、依赖版本、构建机制这些只对维护者有意义的东西。所以解释搬到这份文档，页面里只留一两行运行时必需的说明。

改动这三个文件之前先读这里，把新的「为什么」写进本文档，不要再写回模板。

## 三张脸，一份外观

站点发布三个入口：产品首页（`_site/index.html`）、文档站（`_site/docs/`）、教程站（`_site/tutorials/`）。后两个是 VitePress 站点，首页是手写的静态页（`site/index.html`），因为它要独立于任何主题、在构建前就可读可 diff。

首页的顶栏、语言菜单、明暗开关和页脚都是**手抄 VitePress 默认主题的形状**，而不是引用主题组件——这个页面是独立文件，不能 import 主题，也不能为了几个控件把整站变成 VitePress 工程。目标是让三张脸看起来是同一个站，读者从首页点进文档不会觉得换了产品。

手抄的基准是 `vitepress@1.6.4` 的默认主题。要复核或升级时，读 `node_modules/vitepress/dist/client/theme-default/` 下对应的组件与 `styles/icons.css`：

| 首页的部件 | 抄自 |
|---|---|
| 顶栏两层结构（`.site-header-wrapper` / `.site-header-inner`） | `VPNavBar.vue` 的 `.wrapper` + `.container` |
| 标题与图标 | `VPNavBarTitle.vue`：`--vp-c-text-1`，16px/600 |
| 菜单项 | `VPNavBarMenuLink.vue`：14px/500，hover 转 `--vp-c-brand-1` |
| 语言菜单 | `VPFlyout.vue` + `VPNavBarTranslations.vue` + `VPMenu.vue` + `VPMenuLink.vue` |
| 明暗开关 | `VPSwitch.vue` + `VPSwitchAppearance.vue` |
| GitHub 图标 | `VPSocialLink.vue` |
| 外链箭头 | `VPLink.vue` 的 `.vp-external-link-icon`，`vp-doc.css` 的 `::after` |

几条容易改错的细节：

- **顶栏的宽度是两层算出来的。** `.wrapper` 负责左右 padding（24px，768px 起 32px），`.container` 负责限宽并居中（`max-width: 1376px` = 1440 的 `--vp-layout-max-width` 减两侧 32px）。只留 padding，品牌在 1280 视口会停在 24px 而不是 32px；只留 container，1920 视口会停在 32px 而不是 272px。
- **所有颜色都标了它来自哪个 VitePress token**（`--vp-c-text-1`、`--vp-gutter` 等），写在规则里的一行注释就是出处。改颜色时先回主题确认，不要凭视觉调。
- **图标是主题的原 path data，不是重画的。** 语言菜单的两个字形 16px / 14px，开关里太阳与月亮是 18px 圆内 12px、靠 opacity 交叉淡化（不是 display 切换）。重画一个看起来像的图标会被测试当成不一致（比较的是完整 `d` 属性）。
- **语言菜单的展开条件有两半。** CSS 在 `:hover` **或** `[aria-expanded="true"]` 时显示，缺一不可：脚本点开时指针还停在上面，只有 `aria-expanded` 会在点击到达前把面板关掉；触屏第一次点同时触发 `mouseenter` 和 `click`，也会互相抵消。面板用 opacity + visibility 关闭（不是 `display`），所以有淡出过程。
- **明暗是 `dark` class，不是媒体查询。** 键是 `vitepress-theme-appearance`（值为 `dark` / `light` / `auto`），和两个 VitePress 站点共用一个键，所以读者在一处选了深色，三张脸都是深色。class 必须在 `<head>` 里定，body 画完再定就是一次白闪。`auto`（或没存值）跟系统，系统切换时 body 里的 `matchMedia` 监听会重新解析；`storage` 事件让另一个标签页的切换回流到本页。
- **语言键是 `jsmind-docs-lang`**，`/docs/`、`/tutorials/` 的语言重定向和首页共用一个键，默认英文。页面上的语言有两套承载方式，**头部与示例区**的短文案仍用 `data-en` / `data-zh` 成对属性（链接目标用 `data-href-en` / `data-href-zh`），脚本只改文本、那一对 href、`document.title` 和 `documentElement.lang`；**首页主体**（Hero 到 CTA 的长文案）用两套完整 `.lang-block` 区块（`lang-block-en` / `lang-block-zh`），`applyLanguage()` 切换区块的 `hidden`。原因与约束见 [homepage-design.md](homepage-design.md)。
- **页脚是教程站结尾的那条 AI 说明栏**（`.jsmind-docs-ai-notice` 的同一形状：24px padding、13px/500、`--vp-gutter` 分隔线、`--vp-c-text-2` 文字色），不是首页自己的一套颜色。

## 构建期填进去的东西

`site/*.html` 是纯 HTML，只有少数由构建决定的值用 `{{...}}` 占位，由 `scripts/assemble-site.ts` 的 `renderSitePage()` 填入：

- `{{DOCS_LANG_STORAGE_KEY}}` — 语言键，和两个 VitePress 站共用。
- `{{GTM_HEAD}}` — 只在 production 填入首页槽位的 Google Tag Manager 脚本（playground 不走槽位，由构建期注入发布副本的 head，见下一节）；preview 构建填空字符串，避免预览流量进入正式统计。容器 ID 与 VitePress `head` 共用 `site.config.mjs`。
- `{{RECENT_TUTORIALS}}` / `{{RECENT_EMPTY}}` — 首页「示例」区。`listTutorialPosts()` 读 `tutorials/{en,zh}/posts/` 的 frontmatter，`recentTutorialPosts()` 取最新的几条，`renderRecentTutorialItems()` 把每条渲染成一张带**真实导出脑图缩略图**的卡片；没有文章时填 `RECENT_TUTORIALS_EMPTY_HTML` 的占位句。取哪张图由 `tutorials/.vitepress/tutorial-entry.ts` 的 `pickThumbnail()` 决定，首页和栏目索引共用这一个函数：按 `result → after → exported → onboarding → agenda → roadmap → docs-nav` 取该篇实际导出的一种，优先用约 400px 宽的 `*.thumb.png`（缺了回退原图），不用 `before` 图。首页只列最新几条，**完整列表归教程站**，两者不各写一份规则。
- 示例缩略图由 `assembleRootSite()` 从 `tutorials/assets/` 复制到发布根的 `examples/<slug>.<locale>.png`，用发布名而不是 VitePress 内容哈希名——首页是静态页，链接必须稳定可预判。卡片上的 `<img>` 和 `<a>` 一样带 `data-*-en` / `data-*-zh` 对，语言切换时整组替换；日期也带这对属性，取值是该语言 frontmatter 的 `updated`（修订日期），没有再退回 `date`（发布日期）。

## Hero 脑图是运行时真渲染

首页 Hero 右侧的脑图**不是静态图**，是发布在站点的 `jsmind.umd.js`（与 Playground 同一份 UMD bundle）在页面加载后绘制的：脚本用 `jsMind.create` 建实例、`new jsMind.Mind` + `addChildNode` 构建 jsMind V2 项目概览图（分支节点显式指定 `side` 与 `tone`）——四条分支分别讲支持多类用户（Agent 用 CLI / Skill、开发者用 API、读者用 HTML 文件）、数据模型统一、技术积累、完全开源，叶子数按各分支实际内容自然分布（3/2/3/3）；措辞以 [homepage-design.md](homepage-design.md) §3 为准。`jm.open()` 后用 `jm.commander.fitToView()` 适配画布。几个由此而来的约束：

- 页面依赖发布根的 `jsmind.umd.js` 与 `jsmind.interact.umd.js`——`assembleRootSite()` 本来就会把它们复制过去（Playground 需要），首页只是第二个使用者；bundle 缺席时画布留空，prompt 浮层不显示（`.hero-visual` 加 `rendered` class 才出现），**宁空不假**。
- 交互挂 `['viewport', 'browse']` 两组（`jsMind.interact.attach`）：expander 点击收合子分支、背景拖拽平移、滚轮缩放、点击选中。**不挂 `editing`**——Hero 上拖节点会改数据，营销页不需要。
- 切换语言时脚本对可见语言块的容器重新 `open` 一张对应语言的图，每个语言各持有一个实例；交互在每个实例创建时挂一次。
- `pages-site.test.ts` 钉住了这三件事：页面必须 `<script src="jsmind.umd.js">`、必须查询语言块内的 `.hero-map` 容器、**不得**回退成 `<svg class="hero-map">` 的手画图。
- 重定向页面用 `{{TITLE}}` / `{{ENTRY}}` / `{{TO}}`。

槽位没填就构建失败，不会把 `{{...}}` 发到线上。想加一个构建期值：在 `landingPageHtml()` 里给 `renderSitePage()` 的 values 加一项，在页面里写同名槽位。

## Playground 的发布改写

`example/playground.html` 同时是开发者本地跑的页面（`npm run server`）和线上 playground 的源文件。它在仓库里用仓库相对路径：

- `<script src="../dist/jsmind.umd.js">` —— 库本体，经典 UMD，wrapper 自己装好全局 `jsMind`；
- `<script src="../dist/jsmind.interact.umd.js">` —— 交互扩展，经典 UMD，排在核心之后按文档顺序执行，才能 `extend` 出 `jsMind.interact`；
- 图标 `../docs/public/favicon.svg|png`。

`assembleRootSite()` 发布前调 `rewritePlayground()`，只把这些路径改写成站点根的同级名字（`jsmind.umd.js`、`jsmind.interact.umd.js`、`favicon.*`），然后**逐项复核**：核心 UMD 必须还在、交互 UMD 必须还在、两个图标都必须被链接，改写后不能残留 `../dist/` 或 `../docs/public/`。少一项就抛错停构建，而不是发一个 404 出去。

改写之后还有一步 `injectGtmHead()`：在发布副本的 `</head>` 前插入 `GTM_HEAD_HTML`。容器不能写进 `example/playground.html` 的槽位——这个文件同时是 `npm run server` 的本地页面，槽位在本地会留成字面量；preview 下 `GTM_HEAD_HTML` 是空字符串，所以预览产物里没有 `gtm.js`，和首页、两个 VitePress 站是同一个开关。production 页面没有 `</head>` 时抛错停构建，而不是发一个不进统计的页面。

图标只有 `docs/public/` 一份签入副本，bundle 取自 `dist/`，两者都由 `assembleRootSite()` 复制到站点根。`skills/` 整目录复制，因为 agent 要从站点取 `skills/jsmind/SKILL.md` 及其 references。`llms.txt` 原样复制自 `site/`，落站点根 `/llms.txt`——站点根由 `site/` 组装，而 `docs/public/` 会被复制到 `_site/docs`，放在那儿会变成 `/docs/llms.txt`。

## 测试钉住哪些元素

`__tests__/build/pages-site.test.ts` 让三张脸互相对齐，改这两个模板时先知道它在看什么：

- 顶栏按 `html.indexOf('<header')` 到 `</header>` 切片，`assertSharedHeader()` 比较：标题文字（`jsMind V2` / `jsMind V2 Docs` / `jsMind V2 Tutorials`）、标题链接指向本站入口、`<img>` 的 `src` 能解析到构建产出的文件、菜单项文字与地址与顺序、跨站条目的 `target="_blank"` 与 `rel` 里的 `noopener` / `noreferrer`、以及右侧四个部件按 `site-nav` → `header-lang` → `appearance-switch` → `header-social` 出现。
- 首页状态另有断言：`<title>`、`{{` 不能残留、`id="recent-tutorials"`、示例卡片的 `<a>` / `<img>` 与 `recentTutorialPosts()`、`publishedTutorialImage()` 逐项一致（地址与 `data-href-en` / `data-href-zh`、图与 `data-src-en` / `data-src-zh`）、Agent 演示区的命令与输出是 CLI 真实行为（`launch.json: valid` 等）、两套 `.lang-block` 区块结构性一致（`assertLangBlocksMirror`）、`LANG_KEY` 与 `APPEARANCE_KEY`、明暗判定出现在 `<body>` 之前、语言按钮是 `aria-haspopup` 的 `<button>` 而开关是 `role="switch"`。
- GTM 两向都钉住：源码里必须留 `{{GTM_HEAD}}` 槽位（断言只看槽位在不在，不禁止模板里另写脚本），production 的首页产物与 playground 产物（构建期注入）都必须带 `googletagmanager.com/gtm.js?id=GTM-PGBMJB3W` 并 bootstrap `window.dataLayer`，而 `example/playground.html` 源文件本身不带容器。预览一侧 `site.config.mjs` 在 import 时就钉死 profile，所以这条靠一个 `JSMIND_SITE_ENV=preview` 的子进程比对：`GTM_HEAD` 是空数组（`length === 0`，它喂给两个 VitePress 站的 `head`）、`GTM_HEAD_HTML` 是空字符串（它才填进槽位、也才注入 playground），首页与 playground 产物里都没有 `gtm.js`——预览流量才进不了正式统计。
- 图标字形与主题 `icons.css` 的 path data 逐字比较（`theme-default/styles/icons.css` 按字面路径读，所以工作树里没有 `node_modules` 时这组会 ENOENT；先 `ln -s ../../node_modules node_modules` 再跑，`git add` 前删掉链接）。
- 首页与 playground 的产物不许出现写给维护者看的串（测试文件名、`node_modules/`、`rewritePlayground`、assembly 的说明）。这条就是本文档存在的原因：注释要搬到这里，不能写回模板。

因此：**不要改 DOM 结构、类名、id、`data-en` / `data-zh` 文本**。注释不是契约，可以删；上面这些是。

VitePress 产物里的 `<!--[-->` / `<!--]-->` 是框架的 hydration 标记，不是模板里的注释，不属于「清理开发注释」的范围。

## 预览站的紫色 header

预览站的身份标识只在构建里面出现：`scripts/assemble-site.ts` 在预览 profile 下调 `applyPreviewMarking()`，给每个页面的 `<body>` 后插一段 `<style class="jsmind-preview-header">`，生产构建不调。详见 [`site-release.md`](../operations/site-release.md) §3.4。

- **放在构建后一遍，不进三个站点的源码。** 顶栏在首页是手写 HTML、在 docs 和 tutorials 是 VitePress 主题渲染，三者没有共享组件也没有共享 class。任何写进 `custom.css` 或页面模板的规则都要抄三份，而且生产构建也会带上；一遍标记让「什么是预览」只有一个定义处。
- **只染颜色，不插 DOM。** `pages-site.test.ts` 按 `indexOf('<header')` 切片比对标题、菜单和右侧四个部件。改结构就得跟着改那批断言，而横幅正是这么失败的：它在 `<body>` 开头单独占一行，桌面宽度下被 VitePress 的 `position: fixed` 顶栏整个盖住。
- **三个选择器对应三种 header。** `header.site-header` 是首页，`header.VPNav .VPNavBar` 覆盖两座 VitePress 站（带侧边栏的页面还要连 `.VPNavBar .content-body` 一起染色，否则 VitePress 给子层设的 `--vp-nav-bg-color` 会盖掉父层），`body>.header` 是 playground——它不在 `<header>` 元素里。
- **`!important` 不是偷懒。** 默认主题在 ≥960px 给 `.VPNavBar` 上 `background-color: transparent`，其余宽度上 `background-color: var(--vp-nav-bg-color)`；普通声明会被其中一条赢走。浅色用 violet-100 / 深色用 violet-950，都保留顶栏原有的 `--vp-c-text-1` 文字对比度；playground 的 header 在所有外观下都是深底白字，用 violet-900。
- **没有 sha、没有回正式站的链接、没有双语文案。** 预览站只给 owner 自己用，这些是早先横幅的义务，不是身份标识的必要部分。要看当前跟到哪个提交，去预览 workflow 的 run 页。
