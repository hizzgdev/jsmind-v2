# Playground page and view rendering

Depth for `example/playground.html` and for anything that claims "a node's style/tone can be changed at
runtime". Everything here was checked against the real page, not inferred from types.

## How the map is actually rendered

- `#jsmind_container` holds a **shadow root**: its `innerHTML` is empty even when the map is drawn.
  Inspect with `document.getElementById('jsmind_container').shadowRoot`.
- A node is `div.jsmind-node[data-jm-node-id]`, and a sibling `div.jsmind-node-expander` carries the
  SAME `data-jm-node-id`. Querying by that attribute alone can land on the expander (transparent,
  `visibility: hidden`) and make a correct change look broken — select `.jsmind-node`.
- Colours land as custom properties on the node element: `--jm-node-fill`, `--jm-node-text`,
  `--jm-node-border-color`. Read `getComputedStyle(el).getPropertyValue('--jm-node-fill')`; that is the
  honest signal, cleaner than comparing `backgroundColor`.

## Style and tone changes do not repaint (verified)

- `node.style = Object.assign({}, node.style, { tone: 'danger' })` updates the model — `context --json`
  and `mind.root.children[0].style` both show it.
- `await jm.open(mind)` leaves the element on its old palette; so does `jm.close()` followed by
  `jm.open(mind)`. Cause: `_applyTone()` is called only inside `_createNodeElement()` and the element is
  cached on `node._data.view`, so a node that is already painted is never rebuilt from the new data.
- **That verification predates the coordinator's `style` branch, so do not quote it as the current
  mechanism.** `onNodeUpdated()` now takes `style` through a batched repaint and returns early for
  everything else (`if (event.property !== 'style') { return; }`), so a `style.tone` write should repaint
  while a reopened map still does not. Re-run the probe before repeating either half — and note what the
  filter now implies: `content` / `folded` / `side` change the model and leave the picture untouched, so
  an expander that renders but does not respond is a missing branch here, not a missing API.
- Opening a **different** `JmMind` on the same view does paint the new palette, but leaves the previous
  map in the container: 3 `.jsmind-node` elements become 6, all visible (old palette under new).
- `jsMind.create(container)` + `open(newMind)` is clean: 3 elements, new palette, no leftovers. That is
  the only working path today.

### Model-level workaround if a snippet must work before the view is fixed

```js
const data = JSON.parse(jm.serialize());
for (const n of Object.values(data.nodes)) n.style = { ...n.style, tone: 'success' };
const mind2 = jsMind.Serializer.create('json').deserialize(data);
jm.close();
const jm2 = await jsMind.create('jsmind_container');
await jm2.open(mind2);
window.jm = jm2; window.mind = mind2;   // later template runs read the globals
```

Say what it costs when showing it: the instance is replaced and the map is rebuilt. Do not present it as
"the way to change a tone" in public docs; it is a workaround for a view-layer defect.

## Playground page constraints

- Source: `example/playground.html`. `scripts/assemble-site.ts` rewrites `../dist/jsmind.js` →
  `./jsmind.js` into `_site`, and rewrites nothing else.
- `__tests__/build/pages-site.test.ts` deep-equals the page's module-script list with
  `['../dist/jsmind.js']`. That assertion is over-specific — it exists to catch a missed path rewrite,
  not to cap how many scripts the page may load — so when the page needs another one, relax it to
  "includes `../dist/jsmind.js`" ("includes `jsmind.js`" after the rewrite) instead of distorting the
  page. Independent of that test: a snippet shown to a reader must be escaped text (`&lt;script …&gt;`,
  or assigned via `textContent`), because a literal `<script type="module" …>` in the source is parsed
  as a real tag and loads a second bundle; third-party libraries load as classic `<script src>` unless
  module scope is genuinely needed.
- The page keeps loading the local bundle; a CDN line in the UI is documentation, not a dependency.
- Read-only code blocks use `.code-display` (dark `#1e1e1e`, `pre-wrap`); the editor is
  `#code-editor textarea`. The shared rule `#init-code-editor pre, #code-editor textarea` pins both to
  14px — split it before shrinking one of them.
- Section proportions come from `.code-section:first-child {flex: 0 0 35%}` and `:last-child`; a third
  section silently retargets them. Use explicit `--setup` / `--init` / `--editor` classes.
- Init code is generated in `CodeEditor.init()`, so highlighting must run after insertion
  (`Prism.highlightElement(el)`); static markup can be highlighted in place.
- `.console-output` is already 12px — the same size as `.code-display`. A request to "make the console
  match the read-only code" is already satisfied; if it looks larger on screen the deployed page is
  stale, so check the computed size before touching CSS.
- `__tests__/ui/playground.test.ts` pins the editor at 14px and asserts the read-only blocks are
  *smaller* than it. Both assertions encode the old design decision, so changing the editor size means
  rewriting them as "same size as the read-only blocks" — do not shrink the request to fit the test.
- Highlighting must degrade: when the CDN is unreachable `window.Prism` is undefined, so guard the call
  and leave the text plain rather than throwing or rendering an empty block.

## Highlighting the editable textarea (verified feasible)

A `<textarea>` cannot style its own text, so the only workable shape is two layers: the textarea stays
the input surface with `color: transparent` and a visible `caret-color`, and a
`<pre class="code-display"><code class="language-javascript">` holding the same text sits underneath
with `pointer-events: none` and `aria-hidden="true"`. Measured on the real page:

- both layers 12px, Consolas, `line-height: 1.5`, `padding: 12px`;
- `scrollHeight` / `scrollWidth` equal at 1280x800 (276 / 640) and at 900x600 (204 / 435), including a
  220-character line that wraps — that equality is the only reliable regression assertion for
  "the caret sits on the glyphs";
- copying `scrollTop` / `scrollLeft` on `scroll` keeps the two in step (120 → 120);
- execution is untouched: `CodeEditor.getValue()` keeps reading the textarea, never the painted copy.

Three things belong in the code comments because they are invisible until they bite:

- IME composition text is drawn by the browser inside the textarea, so with transparent text the
  in-progress composition is invisible until it commits. Acceptable for a code editor; do not "fix" it
  by colouring the textarea back in.
- Both layers must share font-size / line-height / padding / white-space / overflow-wrap. Change one
  alone and the caret drifts away from the painted characters.
- Rebuild the copy on `input` (template links already go through `setValue`, which dispatches `input`),
  reset `textContent` before re-highlighting (Prism rewrites children), and append one space when the
  value ends in `\n` — otherwise the final empty line collapses and the caret sits a line lower.

## Probing the page instead of guessing

Settle any "does the page do X" question in the real page — reading the code stops at the point where
the view caches something (see `_data.view` above). There are two ways in, and picking the wrong one
burns the first few calls:

**Static layout question** — a header, a colour, spacing, "does this still fit at 480 px". Screenshot it
with the host's own browser: no server, no page load, no JS.

```bash
D=$(mktemp -d); mkdir -p "$D/example" "$D/dist"
git -C ~/repos/jsmind-v2 show origin/<branch>:example/playground.html > "$D/example/playground.html"
cp ~/repos/jsmind-v2/dist/jsmind.js "$D/dist/"           # npm run build first if it is missing
/usr/bin/chromium-browser --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
    --window-size=1280,240 --screenshot="$D/wide.png" "file://$D/example/playground.html"
```

Then read both PNGs with `vision_analyze` — render a wide width and a narrow one (~480 px), because a
second header link is exactly the change that looks fine at 1280 and crushes at phone width. `git show`
is what makes this usable for review: it renders a PR's page without checking the branch out.

**Runtime question** — whether a node's style repaints, how many elements exist, what custom property
landed. That needs JS on the page, so the browser has to be able to reach it:

```bash
cd ~/repos/jsmind-v2 && npm run build          # the page loads ../dist/jsmind.js
python3 -m http.server 8877 --bind 127.0.0.1    # background; then open /example/playground.html
```

The browser behind the browser tool runs off this host: `127.0.0.1` and `file://` resolve inside that
sandbox, so loading the local page there lands on `chrome-error://chromewebdata` with a `neterror` DOM.
Serve the page from a URL it can reach, or drive the host's chromium over CDP the way
`src/cli/browser.ts` already does.

- Wait ~2 s after load: `window.mind` is assigned by the init code, not by the HTML.
- Probe in small expressions that print JSON — `shadowRoot.querySelectorAll('.jsmind-node').length`,
  the `--jm-node-fill` custom property per element. A long `async` body that awaits load events can
  blow the browser helper's evaluate timeout; mutate in one call, `sleep`, then read in the next.
- After any `open()`, count elements: the same id appearing on two visible nodes is the stale-tree
  symptom, not a styling oddity.
- Kill the server by pattern you will not match yourself, or the terminating command takes your own
  shell with it.

## Writing a UI test (`__tests__/ui/`)

The automated version of the probing above. Three facts decide the shape of a case:

- **jsdom cannot answer geometry.** `getBoundingClientRect()` is all zeros there, which is why `npm test`
  excludes `__tests__/ui` and why these cases run against the built bundle in a real headless Chromium
  (`BrowserHarness`: `/usr/bin/chromium-browser`, CDP over Node's built-in WebSocket). Never try to assert
  a size, a position or "is it visible" in a unit test — it cannot fail for the right reason.
- **Read geometry back through the suite's own helpers.** In `viewport.test.ts` (they are file-local
  there, *not* exported from `helpers.ts`) `snapshot()` returns `{ viewport, nodes[], inner }` with each
  node carrying `width` / `height` / `left` / `top` straight from the browser's layout, and
  `command(body)` runs JS then calls `browser.settle()`, which waits two animation frames. A repaint
  scheduled in `requestAnimationFrame` is invisible without that wait, so mutate through `command()` and
  never through a bare `browser.evaluate()`.
- **Assert what a reader sees, not which mechanism produced it.** "Invisible" has two acceptable shapes —
  the element is gone from `snapshot().nodes`, or it is present with a zero-sized box — so a helper like
  `onCanvas(state, text)` (found, and `width > 0 && height > 0`) accepts both and leaves the
  implementation free. Asserting `style.display === 'none'` instead pins the fix to one mechanism and
  quietly forbids the other.

Failure diagnostics:

- `BrowserHarness.send(method, params)` is public and `Page.enable` is already on at launch, so
  `Page.captureScreenshot` needs no protocol work — write the base64 to a file, print the path on stderr.
  `node:test` has no on-failure hook, so wrap the case (`try { await body(); } catch (error) { screenshot;
  throw error; }`) rather than hunting for one.
- **A local screenshot path is dead in CI.** The runner is destroyed when the job ends, so the path in the
  log points at nothing unless an `actions/upload-artifact` step with `if: failure()` publishes the
  directory. Ship both halves or ship neither.
- Put the live numbers in the assertion message (`the child should leave the canvas, got a 96x28 box at
  (612,340)`). With UI tests pushed off the dev host, the CI log is the only diagnostic a reviewer gets,
  and "it should be invisible" cannot tell "no repaint" from "repainted, hidden wrong".

## CDN facts (re-check with `curl -sI` before quoting them in an issue or doc)

- `https://cdn.jsdelivr.net/npm/jsmind@2/dist/jsmind.js` → 200, `application/javascript`. `jsmind@2`
  resolves to 2.0.0 while `latest` is still v1 (0.9.1), so never write `@latest` in a browser snippet.
  The package's `module` field, its `files` list and the ESM bundle are that same file, and it ends with
  `globalThis.jsMind = JsMind`, so one `type="module"` tag is enough for the playground's
  `window.jsMind` usage.
- Prism: `prismjs@1.29.0/prism.min.js` (default build — markup/css/clike/javascript included) plus
  `themes/prism-tomorrow.min.css`. The theme ships `code[class*=language-]{white-space:pre;
  font-size:1em}`, which must be overridden for a wrapping, smaller block on a dark panel.

## Site icon / favicon (added 2026-11-26)

The repo ships no icon at all, and **jsmind v1 has none either**: `master` and `gh-pages` of
`hizzgdev/jsmind` carry no favicon or logo, neither README has a mark, and the deployed
`/jsmind/favicon.ico` 404s. So when the owner says "reuse the old project's icon", the only
artwork in the family is `hizzgdev/jsmind-online`: `favicon.svg` (viewBox 20×20, transparent
background, a `#666666` bolt) and `favicon.png` (180×180, black background, fits
`apple-touch-icon`). That repo is GPL-3.0 while this one is BSD — the owner is the copyright
holder on both and cleared reuse, but do not quietly pull other files from it.

Two mechanics decide how a favicon has to be wired, both verified in the tree:

- **VitePress does not rebase `head` link hrefs.** In vitepress 1.6.4 `renderHead` prefixes
  `siteData.base` only onto the preload/prefetch links it generates itself; every `[tag, attrs]`
  from `head` is emitted verbatim. With `base: '/jsmind-v2/docs/'` a bare `href="/favicon.svg"`
  therefore resolves to `https://hizzgdev.github.io/favicon.svg` and 404s. The href has to carry
  the base.
- **Two publish roots, one asset.** Docs pages are served from `/jsmind-v2/docs/…` and the
  playground from `/jsmind-v2/playground.html`, while the playground's *source* is
  `example/playground.html`. `assembleRootSite` rewrites only the bundle src
  (`../dist/jsmind.js` → `jsmind.js`) through `rewritePlayground`, so an icon href either rides
  that same rewrite or has to resolve in both places. Hand-copying the asset into both roots is
  the thing to avoid: it drifts, and the second copy is the one nobody updates.
- The two redirect shells (`LANDING_REDIRECT_HTML`, `DOCS_LANGUAGE_REDIRECT_HTML`) and
  `docsPageRedirectHtml` need no icon — they navigate away immediately.
- A test that only asserts `rel="icon"` exists passes with a 404 href. Resolve the href against
  the page URL in the assembled `_site` tree and assert the file is there, then rename the copied
  asset and watch it go red.

## Site chrome across three surfaces

Three published surfaces, three stacks: `site/index.html` (plain HTML, rendered by `renderSitePage`),
the docs VitePress root, the tutorials VitePress root. Nothing is shared mechanically — the repo's own
precedent for the two VitePress themes is *copy the file and assert both copies exist*
(`tutorials/.vitepress/theme/index.ts` says so), not a cross-root import. Follow that; a component shared
across the two roots is a coupling that breaks on the next VitePress upgrade.

Verified in vitepress 1.6.4, and each one decides whether a header change is config or a rewrite:

- **`themeConfig.logoLink`** (a string, or `{link, rel, target}`) overrides the nav title's `href`
  (`theme-default/components/VPNavBarTitle.vue`). "The big title links home" is therefore
  configuration, not a custom component.
  - The string is emitted **verbatim** — `:href="link ?? normalizeLink(currentLang.link)"`, no
    `withBase` — so it needs the full mount path (`/jsmind-v2/docs/en/guide/`).
  - "Home" is ambiguous and the owner means two different things: the **title goes to its own column**
    (product page → `./`, docs → that locale's `guide/`, tutorials → that locale's index) while the
    **nav `Home` item goes to the product page**. Do not collapse these into "everything returns to the
    product home" — that was a written-down mistake once and had to be corrected mid-run.
  - Per-locale targets go in `locales.<lang>.themeConfig.logoLink` (one string cannot serve `en` and `zh`).
    When the docs home already redirects to `guide/`, omitting `logoLink` also lands correctly via
    `currentLang.link` — one extra hop, no code.
- **`themeConfig.logo`** goes through `withBase` (`VPImage.vue`), so `logo: '/favicon.svg'` picks up the
  site base by itself; `docs/public/` is already copied beside both builds by `assemble-site`.
- **`nav-bar-content-before`** renders at the left edge of the nav area — immediately right of the title —
  and accepts real `<a>` elements. That is the slot for a Docs/Tutorials section switcher.
- **`nav-bar-title-after` sits inside the title's `<a>`.** A link there is a nested anchor: invalid HTML,
  and middle-click / context menu break. It looks like the better slot by position; it is the wrong one.
- **The external-link icon is a URL test, not a target test.** `VPLink` computes
  `isExternal = EXTERNAL_URL_RE.test(href) || target === '_blank'`, adds `vp-external-link-icon` and
  defaults `target` to `_blank`. So a nav item written as an absolute URL but pinned with
  `target: '_self'` renders the icon and still stays in the tab — "the icon says new window, the behaviour
  does not". Flipping it to `_blank` needs no marker work (the icon is already there); what does need work
  is the comment above it that explains why `_self` was forced, which now contradicts the code.
- **The icon is a CSS `::after` with a mask, not an image**: 11×11, `margin-left: 4px`,
  `color: var(--vp-c-text-3)`, arrow path `M9 5v2h6.59L4 18.59 5.41 20 17 8.41V15h2V5H9z`
  (`styles/components/vp-doc.css`). A hand-written page that has to show the same mark
  (`site/index.html`) copies these values; drawing a fresh arrow is how the two surfaces drift again.

### 产品页那两个手写控件如何对齐 VitePress

`site/index.html` 自己手写了语言菜单（`.header-lang*`）和明暗开关（`.appearance-switch`），docs/tutorials
用的是 VitePress 的 `VPNavBarTranslations` 与 `VPSwitchAppearance`。被说成「效果不一样」时，先量再改：

- **几何尺寸往往已经一致**：都是 40×22、圆角 11、knob 18×18 位于 1px、图标 12×12 位于 3,3。看着
  不同，差在颜色语义与投影——VitePress 的 knob 是 `--vp-c-neutral-inverse`（亮色白、暗色黑）加
  `--vp-shadow-1`；产品页用 `var(--fg)`（亮色下近黑）、没有投影、图标反色。同一尺寸下一个是白点、
  一个是黑点。轨道 `--vp-input-switch-bg-color`（rgba(142,150,170,.14)）、边框 `--vp-input-border-color`
  （→ `--vp-c-border`）、hover `--vp-input-hover-border-color`。
- **菜单面板**：VitePress `.VPMenu` 是 padding 12、min-width 128、圆角 12、`--vp-c-bg-elv`、
  `--vp-shadow-3`；`.VPMenuLink` 是 `padding: 0 12px; line-height: 32px; border-radius: 6px;
  font-size: 14px; font-weight: 500`。手写版常是 padding 8、条目 `8px 12px` / 圆角 8 / 13px。
- **数值从组件里抄，不要凭印象**：`node_modules/vitepress/dist/client/theme-default/components/`
  下的 `VPSwitch.vue`、`VPSwitchAppearance.vue`、`VPMenu.vue`、`VPMenuLink.vue`，token 定义在
  `styles/vars.css`。抄完在页面自己的样式表里注明对应的 token 名与 vitepress 版本——产品页是独立静态页，
  **不能引 VitePress 的样式表**（那是 docs 的构建产物，引进来等于把整站主题搬进来）；反方向也不行，
  不要改 VitePress 配置去迁就产品页。

**只带 `data-href-*` 的导航项不会跟着语言切换。** `applyLanguage()` 只做两件事：重写
`[data-en],[data-zh]` 的 textContent、重写 `[data-href-en],[data-href-zh]` 的 href。一个 `<a>` 只有
`data-href-en/zh`（链接会切）而没有 `data-en/zh`（文字不切），切到中文后它周围整页都变了，只有它还
是英文。加导航项时两组属性都要给；这类遗漏 build 测试看不出来，得断言两个菜单项各有 `data-en` 与
`data-zh` 且两者不同。

**探测线上页面时，先确认那条 URL 真的渲染东西。** 文档首页已经改成跳 `guide/`，所以
`/jsmind-v2/docs/en/` 现在是一个几百字节的 "Page moved" 跳转壳，在上面查 `.VPNavBarTranslations` /
`.VPSwitchAppearance` 会全是空，很容易被读成「docs 没有这个控件」；要查的是
`/jsmind-v2/docs/en/guide/`。同理，线上产物可能落后于 master：先用 `curl -s <url> | grep <class>`
确认控件在部署的 HTML 里，再去查选择器为什么没命中。
"对齐形状"这类问题用计算样式探针（`getBoundingClientRect` + `getComputedStyle`）比截图快也更准——
截图只告诉你「看着不一样」，数字告诉你是哪一项不一样。

**A list built from a content loader has no base.** `createContentLoader(...).url` is a clean path
(`/zh/posts/x.html`), and a page that binds it with `:href="post.url"` bypasses VitePress completely — it
is a native attribute, so neither `withBase` nor the router rewrites it, and the link resolves at the
*domain root*. On a project site that is a 404 one directory up from the truth. Fix it at render time
with `withBase(post.url)`; do not prefix inside the loader (build-time data, `siteData` is not guaranteed
there) and do not hardcode the mount path in it.

Test the resolved target, not the attribute: this shipped because nothing asserted where a list link
lands. `pages-site.test.ts` already has `resolvePublishedHref` / `publishedHrefAsset` — use them against
the assembled `_site` so a missing base fails a test instead of a reader's click.

### A string that has to follow the language

Both themes render an always-on line in the `layout-bottom` slot (the AI-assistance notice). It is a
constant per theme, the two files are copies, and `pages-site.test.ts` pins the exact text — so a
wording or locality change is a two-file edit plus an assertion change, never one.

- **Read the locale inside the render function:**
  `'layout-bottom': () => h('p', { class }, NOTICE[localeIndex.value] ?? NOTICE.en)`. Computing the string
  once outside the slot freezes it at the server-rendered value, so switching language updates the rest of
  the page and leaves that line behind — and no build-time test can see it, because the initial render is
  correct in both locales.
- **`localeIndex` can be `'root'`** (the site root rather than a locale). Fall back to English instead of
  indexing a missing key and rendering an empty paragraph.
- The size lives in each theme's `custom.css` under one class; the copies are identical today, so "one font
  size smaller" is a two-file edit, and the pinned class name in the test is what keeps them paired.

## Site mount path vs origin: the two facts behind every URL

Every published URL comes from two values, and the repo currently writes them in several places:

- **SITE_ORIGIN** — the host (`https://hizzgdev.github.io`). Only absolute URLs need it.
- **SITE_PATH** — the mount path (`/jsmind-v2/`). This is the only thing VitePress `base` accepts.

Hold the naming convention: `*_BASE` is a **path** (leading and trailing `/`), `*_URL` is **absolute**.
The tutorials config's `SITE_BASE` is origin+mount while the docs config's `BASE` is mount only —
same-looking names, different facts; copying one into the other's slot yields a base with a scheme in it,
which VitePress rejects.

**Why cross-site nav links must be absolute.** `withBase()` (`vitepress/dist/client/app/utils.js`)
returns a path untouched when it matches `EXTERNAL_URL_RE` (`//` or a scheme) or does not start with `/`;
anything starting with `/` gets the site's base joined in front. So a root-relative
`/jsmind-v2/tutorials/en/` inside the docs site renders as `/jsmind-v2/docs//jsmind-v2/tutorials/en/`,
and a relative `../tutorials/en/` passes through and resolves against the *current page's* depth (wrong
as soon as a page nests). Absolute is the only shape that survives both sites.

**Where the origin is hardcoded** — re-grep before any domain move, this list ages:

- both `.vitepress/config.ts` (the nav entries are the only absolute URLs in either config)
- **both locales** of published markdown: `docs/{en,zh}/**` (playground links, the docs-site address) and
  `tutorials/{en,zh}/index.md`. Counting one locale undercounts by more than half — the two are the same
  shape, differing only in wording.
- root `README.md` and `README.zh.md` (the badge line plus the "where the docs are" paragraphs)
- `skills/jsmind/INSTALL.md` — the URL an agent fetches over HTTPS
- `example/playground.html`'s header "Docs" link — `rewritePlayground` does **not** touch it, so it keeps
  pointing at the GitHub Pages origin no matter where the site is mounted
- `__tests__/build/pages-site.test.ts`, which rebuilds `SITE_ORIGIN` / `SITE_BASE` / `DOCS_SITE_BASE` itself

**Model to copy:** `site/index.html` is entirely relative (`docs/`, `tutorials/`, `playground.html`,
`favicon.svg`) — that is why the product page works from any mount — and `scripts/assemble-site.ts` is
all-relative too (redirect targets, `{{TO}}`). New site code should read that way; the two VitePress
configs are the only places that have to know the origin.

**Pitfall when consolidating:** `pages-site.test.ts` asserts the *source text*
`const BASE = '/jsmind-v2/docs/';` is present in the config. Swap the literal for an import and the test
fails for the wrong reason — change it to compare against the imported value in the same commit.

**Do not wire an env var into `base`.** It makes a local build silently mount somewhere else than
production while the tests keep asserting the production value; VitePress already has `--base` for a
one-off build at another path.

**Verify, don't assert:** whether GitHub Pages 301s `user.github.io/repo/*` to a custom domain after it
is configured is external behaviour. `curl -sI` it before promising that old links keep working.

### Moving the site to another origin

Count first, with the whole published surface in the glob — a grep limited to one locale is how you end up
quoting a number that is off by an order of magnitude:

```bash
grep -rn "https://<origin><path>/" --include='*.md' --include='*.html' --include='*.ts' . \
  | grep -v node_modules | grep -v '^./_site' | grep -v '^./team/' | grep -v '^./releases/' | grep -v '^./tmp/'
```

Then group the hits by top-level directory (`awk -F/ '{print $1}' | sort | uniq -c`) so the reply can say
"N lines in M files, spread over these dirs" instead of naming the two files you happened to open.

Four facts that decide the plan:

- **One repository = one Pages site.** A custom domain replaces that site's hostnames, so
  `user.github.io/repo/` either 301s to the new domain or stops existing. "Keep both addresses reachable"
  is not a setting: it needs the new site deployed from a *second* repository. Say that before the owner
  plans around a redirect that cannot happen.
- **A project site on a custom domain serves at the domain root**, so the mount path collapses
  (`/jsmind-v2/` → `/`) and `base` must change in the same change as the domain. Because of that the
  whole content migration is *one* literal replacement — `https://<old-origin>/jsmind-v2/` → new origin
  plus `/` — one string carries both the origin and the prefix.
- **Do not rewrite `releases/**` or `team/archive/**`.** The first is a copy of what was already
  published (the npm page keeps the old text, so rewriting the repo copy only creates a mismatch); the
  second is history.
- **Check the target hostname before proposing it.** A subdomain under an apex can belong to its own
  repository, but the apex itself belongs to exactly one Pages site: `getent hosts <host>` plus
  `curl -sI https://<host>/` tells you whether it is free, and what is already answering on the apex.

Sequencing: a pure refactor that moves the constants into one module lands first and is accepted by
"assembled site byte-identical to the previous build"; the switch (values + the literal replacement) and
the Pages/DNS setting go back to back, because `base` and the hostname cannot change atomically — there is
always a short window where one of the two is wrong. A guard test that asserts "every absolute site URL in
published content uses `SITE_ORIGIN`" is green both before and after the move, and turns the switch into a
list of exact lines to fix.
