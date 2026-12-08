import { defineConfig, type DefaultTheme } from 'vitepress';

import { DOCS_URL, GTM_HEAD, HOME_URL, TUTORIALS_BASE } from '../../site.config.mjs';

/**
 * The tutorials are a second VitePress site, published beside the docs site.
 *
 * The docs site keeps its own base — those URLs are already published, so the
 * tutorials cannot be a route inside it. This site is built into
 * `_site/tutorials` instead, with its own base, and cross-links between the
 * two sites are absolute because a `link` starting with `/` is prefixed with
 * this site's base by VitePress.
 *
 * The header is the one on all three faces: the title names this face
 * (`jsMind V2 Tutorials`) and leads into the column's own index, and the nav
 * carries the two things reachable from here — the docs site and the product
 * page. The tutorials are one column, so there is no in-site section list to go
 * before them the way there is on the docs site. VitePress appends the language
 * menu, the appearance switch and the GitHub link to the same row by itself.
 *
 * Both addresses come from `site.config.mjs`, which holds the origin, the
 * mount path and the derived `*_BASE` / `*_URL` pairs. `*_BASE` is a path and
 * `*_URL` is an absolute address: only the former can be handed to VitePress,
 * only the latter survives a link on a page of unknown depth.
 *
 * Both entries open in a new tab: the docs site is a different face, and Home
 * is the product page, so a reader who follows either keeps the article they
 * were reading — the way the cross-site entries on the product page and in the
 * docs nav behave.
 *
 * The repository has no copy of the site icons: `scripts/assemble-site.ts`
 * copies `docs/public/` beside both built sites, so the one checked-in copy
 * stays the only one.
 */

const enNav: DefaultTheme.NavItem[] = [
    {
        text: 'Docs',
        link: `${DOCS_URL}en/`,
        target: '_blank',
        rel: 'noopener noreferrer',
    },
    // Home is absolute, so VPLink opens it in a new tab and marks it with the
    // external-link icon on its own; `rel` is written out to match the docs
    // entry above.
    { text: 'Home', link: HOME_URL, rel: 'noopener noreferrer' },
];

const zhNav: DefaultTheme.NavItem[] = [
    {
        text: '文档',
        link: `${DOCS_URL}zh/`,
        target: '_blank',
        rel: 'noopener noreferrer',
    },
    { text: '首页', link: HOME_URL, rel: 'noopener noreferrer' },
];

export default defineConfig({
    base: TUTORIALS_BASE,
    head: [
        ['link', { rel: 'icon', type: 'image/svg+xml', href: `${TUTORIALS_BASE}favicon.svg` }],
        ['link', { rel: 'apple-touch-icon', href: `${TUTORIALS_BASE}favicon.png` }],
        // Production-only: empty on preview so preview traffic stays out of GTM.
        ...GTM_HEAD,
    ],
    // The template is a source for the next phase, not a page in the column.
    // Small runnable examples under tutorials/examples/ are downloaded or
    // served as files, not published as pages.
    srcExclude: [
        '_template.md',
        'examples/**',
    ],
    vite: {
        // `.json` example maps, offline `.html` pages, `.mjs` scripts and
        // `.yml` workflow fragments are downloaded from the article, so they
        // have to be emitted as assets instead of inlined. An explicit `?url`
        // import asks Vite for the URL. `.html` also needs `assetsInclude`, or
        // Vite treats it as an HTML entry and inlines it as a `data:text/html`
        // URL. Do not add `**/*.mjs` to `assetsInclude`: that makes Vite treat
        // VueUse's `index.mjs` as an asset and the tutorials build fails; the
        // `.mjs` / `.yml` entries are therefore limited to `tutorials/assets/`.
        // Small `.json` / `.html` / `.mjs` / `.yml` files would otherwise
        // become data: URLs, which are poor download targets, so these are
        // always emitted.
        assetsInclude: ['**/*.html', '**/tutorials/assets/*.mjs', '**/tutorials/assets/*.yml'],
        build: {
            assetsInlineLimit(filePath) {
                if (
                    filePath.endsWith('.json') ||
                    filePath.endsWith('.html') ||
                    filePath.endsWith('.mjs') ||
                    filePath.endsWith('.yml')
                ) {
                    return false;
                }
                return undefined;
            },
        },
    },
    title: 'jsMind V2 Tutorials',
    lastUpdated: false,
    locales: {
        en: {
            label: 'English',
            lang: 'en',
            description: 'Tutorials for jsMind V2: a technique, or a complete scenario with example files.',
            themeConfig: {
                nav: enNav,
                outline: { label: 'On this page' },
                // `logoLink` is used verbatim — VitePress does not run it
                // through `withBase` — so the mount path is written out in full,
                // and each locale links its own column index.
                logoLink: { link: `${TUTORIALS_BASE}en/` },
            },
        },
        zh: {
            label: '简体中文',
            lang: 'zh-CN',
            description: 'jsMind V2 教程：一个具体技巧，或者一个带示例文件的完整场景。',
            themeConfig: {
                nav: zhNav,
                outline: { label: '本页目录' },
                logoLink: { link: `${TUTORIALS_BASE}zh/` },
                docFooter: {
                    prev: '上一页',
                    next: '下一页',
                },
                darkModeSwitchLabel: '外观',
                lightModeSwitchTitle: '切换到浅色模式',
                darkModeSwitchTitle: '切换到深色模式',
                sidebarMenuLabel: '菜单',
                returnToTopLabel: '回到顶部',
                langMenuLabel: '切换语言',
            },
        },
    },
    themeConfig: {
        // The title names this face, the same way the product page and the docs
        // site name theirs: three tabs and three headers, one product. Each
        // locale's own `themeConfig` sets `logoLink`, so the title leads into
        // that locale's column index and not to a second copy of the product
        // page.
        siteTitle: 'jsMind V2 Tutorials',
        logo: '/favicon.svg',
        socialLinks: [
            { icon: 'github', link: 'https://github.com/hizzgdev/jsmind-v2' },
        ],
    },
});
