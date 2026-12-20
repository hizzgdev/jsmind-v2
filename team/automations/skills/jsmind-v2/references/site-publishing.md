# 发布站点：三个面与各自的坑

发布面有三个，技术栈不同：产品首页是手写 HTML（源 `site/index.html`，由 `renderSitePage` 用
`{{SLOT}}` 渲染进 `_site/index.html`，全相对路径、天生不绑域名），docs 和 tutorials 是两个独立的
VitePress 站（root 分别是 `docs/`、`tutorials/`），三者由 `scripts/assemble-site.ts` 组装进 `_site`。

## VitePress base 的三条硬事实（1.6.4 源码核过）

1. `withBase(path)` 只给以 `/` 开头的链接拼 base，相对链接原样输出
   （`node_modules/vitepress/dist/client/app/utils.js:14`）。nav 出现在不同深度的页面上，所以**跨站链接
   只能写绝对 URL**，这不是能绕开的选择 —— origin 必须有一个真源。
2. `createContentLoader` 返回的 `post.url` **不带 base**。页面里 `:href="post.url"` 是原生属性，
   VitePress 的 base 处理不会介入，链接会落到域名根并 404。修法是在渲染处 `:href="withBase(post.url)"`；
   **不要**改在数据层（`*.data.ts` / loader 的 transform）里拼 base —— 那是构建期，`siteData` 不保证
   就绪；也**不要**硬编码挂载路径。
3. 标题栏三件套：`themeConfig.logo` 会过 `withBase`（`VPImage.vue`）；`themeConfig.logoLink`（字符串或
   `{link, rel, target}`）覆盖标题那个 `<a>` 的 href，做「点标题回首页」靠配置就够；section 切换链接放
   `nav-bar-content-before` 插槽（`VPNavBar.vue`），它在标题右侧且可放真 `<a>`。**不要放
   `nav-bar-title-after`**：那个插槽在标题的 `<a>` 内部，塞链接会得到嵌套 `<a>`，非法 HTML，中键和右键
   行为都会坏。

跨两个 VitePress root 共享组件不要造跨根 import：仓库既有做法是各存一份 + 用测试保证两份都在
（`tutorials/.vitepress/theme/index.ts` 的注释写明了这条，AI notice 和语言键就是这么处理的）。
`custom.css` 不在此列——教程栏目有自己独立的视觉设计，和文档站的样式表各自演进，测试只比较 AI notice。

## 类型检查与 lint 的边界（省一轮试错）

- `tsconfig.json` 只 `include: ["src/**/*"]` 且 `exclude: ["**/*.test.ts"]` → `.vitepress/` 下的 config
  和 `__tests__` 都不在 `tsc --noEmit` 的 program 里。
- eslint 没有 import 解析规则（plugins 只有 css / stylistic）。
- 结论：从 `.vitepress/config.ts` 和测试里 import 仓库根的普通 `.mjs` **不需要**补 `.d.mts`，也别为此改
tsconfig。

## 部署与换域名

- `static.yml` 是 upload-pages-artifact + deploy-pages，**没有 configure-pages**；自定义域名是仓库
  Settings 里的一项设置，不是代码里的东西。
- **一个仓库只有一个 Pages 站点**：设了自定义域名就是换掉 hostname，旧地址只能 301 过去或者消失。
  「两个地址都活着」需要第二个部署仓库 —— 别向用户承诺「旧地址原样保留」这种做不到的方案。
- 换域名的内容成本是几十行写死的绝对 URL（两份 README、`docs/` 中英文、tutorials 两个 index、
  `skills/jsmind/INSTALL.md`、`example/playground.html` 页头）。当旧布局是 `origin + /<repo>/`、新布局是
  `origin + /` 时，一次字面替换 `https://<user>.github.io/<repo>/` → `https://<new>/` 同时吃掉域名和路径
  前缀，不需要两条规则。
- `example/playground.html` 页头那个 Docs 链接**不在** `rewritePlayground` 的改写范围里（它只改 bundle
  src 和图标 href），换域名时会第一个变成死链。同样 `playground.html:486-487` 的 Home 和 Docs 链接都是
  硬编码绝对 URL，只能全局替换覆盖。
- `scripts/release/notes.mjs:140` 硬编码了 `docsUrl = 'https://hizzgdev.github.io/jsmind-v2/docs/'`，
  换域名后每个 release note 的 Docs 链接都会错。这个文件不 import `site.config.mjs`，得单独改。
- **自定义域名需要 CNAME 文件。** GitHub Pages 在站点根（`_site/CNAME`）找这个文件，内容是域名一行。
  `assemble-site.ts` 的 `assembleRootSite` 目前不写 CNAME 文件：在 `site/` 放一个 `CNAME` 文件并让
  `assembleRootSite` 把它当静态文件拷进 `_site`，或者直接 `writeFileSync`。
- **自定义域名下路径前缀消失。** 当前 `SITE_PATH = '/jsmind-v2/'`，设自定义域名后 GitHub Pages 把
  `_site/` 挂到根，`SITE_PATH` 应改为 `'/'`。`site/index.html` 用相对链接不受影响。
- **`localStorage` 按 origin 隔离。** 换域名（包括主域 → 子域）后语言偏好和暗色模式不会继承，各站独立
  记住是合理行为而非 bug。但如果未来兄弟组件（如跨站链接的「上次阅读位置」）靠 localStorage 做跨 origin
  通信，会静默断裂——不要造这种依赖。
- 换域名涉及的文件清单（搜 `hizzgdev.github.io/jsmind-v2/` 可得）：
  - README.md、README.zh.md
  - `docs/README.md`、`docs/zh/guide/*.md`、`docs/en/guide/*.md`、`docs/zh/reference/*.md`、
    `docs/en/reference/*.md`、`docs/zh/community/*.md`、`docs/en/community/*.md`
  - `tutorials/zh/index.md`、`tutorials/en/index.md`、`tutorials/zh/posts/*.md`、
    `tutorials/en/posts/*.md`
  - `skills/jsmind/INSTALL.md`
  - `example/playground.html`
  - `docs/requirements/v2-cli.md`
  - `scripts/release/notes.mjs`
  - `releases/*.md`（历史 release notes，可改可不改）
- 旧地址到底会不会 301，切换当天用 `curl -I` 实测，不要凭文档断言。

## 排查与验收手法

- 线上 HTML 直接抓：`curl -sS <url> | grep -o 'href="[^"]*"'`，一眼看出 href 缺没缺 base。
- 测试里已有 `resolvePublishedHref` / `publishedHrefAsset`（`__tests__/build/pages-site.test.ts`），
  断言「产物里的 href 解析后落在 `_site/<dir>/` 下」用它，比手拼路径可靠。
- 纯重构（抽常量、挪文件）的验收用**两次构建产物对比**：master 和分支各跑
  `npm run build && npm run assemble-site`，再 `diff -r` 两个 `_site`，必须为空。这比读 diff 更有说服力，
  也不要退化成「看截图没问题」。
