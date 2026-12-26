# site/

发布站点自有页面的源文件。`npm run assemble-site` 把它们写进 `_site/`，GitHub Pages 发布的是 `_site/`。

`_site/` 是构建产物：每次构建先删再写，已被 `.gitignore` 排除，不要手改。要改首页就改这里的 `index.html`。

```
site/
├── index.html              # 产品首页，发布为 _site/index.html；生产构建填 {{GTM_HEAD}}
├── llms.txt                # 给 agent 的站点索引，原样发布为 _site/llms.txt
├── language-redirect.html  # /docs/、/tutorials/ 的语言重定向，填 {{TITLE}}、{{ENTRY}} 与 {{DOCS_LANG_STORAGE_KEY}}
├── page-redirect.html      # 旧文档路径的重定向，填 {{TO}}
└── README.md               # 本文件
```

页面就是纯 HTML，需要由构建决定的值用 `{{...}}` 占位，由 `scripts/assemble-site.ts` 渲染时填入。槽位没填会直接构建失败，不会把 `{{...}}` 发到线上站。

`{{GTM_HEAD}}` 只在 production 填入 Google Tag Manager 脚本：首页用它，playground 的发布副本由构建期注入同一段标记（源文件不带）；preview 构建这段是空字符串，避免预览流量进入正式统计。容器 ID 与 VitePress `head` 共用 `site.config.mjs`。

这里只放站点自有页面。`docs/` 和 `tutorials/` 各自是独立的 VitePress 站点，源文件留在各自目录，构建进 `_site/docs` 与 `_site/tutorials`。Playground 的源文件仍是 `example/playground.html`（`npm run server` 要用仓库内路径），发布时由 `assemble-site` 改写脚本地址和图标路径再复制到站点根，并在发布副本的 head 里注入 `GTM_HEAD_HTML`；源文件本身不带统计脚本。图标以 `docs/public/` 为唯一一份签入副本，bundle 取自 `dist/`。

页面会随构建原样发布，注释也一起发出去。写「为什么这样实现」的维护说明请写进 [`team/development/site-implementation.md`](../team/development/site-implementation.md)，页面里只留一两行运行时必需的说明；测试会拦下漏出去的维护者字符串。
