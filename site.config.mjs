/**
 * @fileoverview Where the published site lives: one origin per profile, one
 * mount path.
 *
 * Two facts, everything else derived. Both VitePress configs and
 * `__tests__/build/pages-site.test.ts` read them from here, so the address of
 * the site has one source instead of a copy per caller.
 *
 * Naming rule, and it is the whole point of this file:
 *
 * - `*_BASE` is a **path** only (`/docs/`). It is the only shape a
 *   VitePress `base` accepts — a base that carries a host name is rejected, and
 *   the old `BASE` (a path) sitting next to `SITE_BASE` (origin plus mount
 *   path) in the two configs made that mistake easy to copy.
 * - `*_URL` is an **absolute address** (`https://…/docs/`).
 *
 * The suffix tells a caller which one it wants, so the two shapes cannot be
 * confused by name again.
 *
 * Why the absolute addresses exist at all: VitePress's `withBase`
 * (`vitepress/dist/client/app/utils.js`) prefixes only links that start with
 * `/`; a relative link is emitted verbatim. The nav is rendered on pages at
 * several depths, so a cross-site nav entry has to be written out in full —
 * and that full address needs one source.
 *
 * Plain ESM, not TypeScript: the two VitePress configs are loaded by
 * VitePress's own esbuild and the tests run under `node --test` type stripping,
 * so a `.mjs` file is importable from both without touching `tsconfig.json`.
 *
 * The values below describe the site as it is published today. Moving it is a
 * two-value edit here, but nothing in this file is a migration plan: the domain
 * and the mount path change on their own schedule.
 *
 * A build picks an origin by profile, named by `JSMIND_SITE_ENV`: `production`
 * when the variable is unset, `preview` for the master-tracking site. The
 * variable selects a row of {@link ENVS}; it never carries the address itself,
 * because a domain typed into CI is one letter away from pointing every
 * cross-site link somewhere else while the build stays green. An unknown value
 * exits non-zero instead of falling back to production — that fallback is
 * exactly the silent degradation the profiles exist to prevent.
 */

/**
 * One row per environment the site is published to.
 *
 * `production` is first because it is the default, and its address is the one
 * readers and search engines know.
 */
const ENVS = {
    production: 'https://developers.jsmind.online',
    preview: 'https://preview.developers.jsmind.online',
};

/** Profile this build publishes as. */
const PROFILE = process.env.JSMIND_SITE_ENV ?? 'production';

if (!Object.hasOwn(ENVS, PROFILE)) {
    console.error(`Unknown JSMIND_SITE_ENV ${JSON.stringify(PROFILE)}: expected one of ${Object.keys(ENVS).join(', ')}`);
    process.exit(1);
}

/** Host only: no mount path, no trailing slash. */
export const SITE_ORIGIN = ENVS[PROFILE];

/**
 * The production address, whatever profile this build publishes as.
 *
 * A preview page links a reader back to the real site, so that link cannot be
 * derived from {@link SITE_ORIGIN}: in a preview build it would point at the
 * preview site itself.
 */
export const PRODUCTION_URL = ENVS.production;

/**
 * The profile this build publishes as: `production` or `preview`.
 *
 * A build reads it to decide what to do that only makes sense for one of them —
 * `scripts/assemble-site.ts` marks every page of a preview build, and nothing
 * marks a production build.
 */
export const SITE_PROFILE = PROFILE;

/** Mount path of the site inside the origin. Leading and trailing slash. */
export const SITE_PATH = '/';

/**
 * Absolute address of the product front page.
 *
 * The three published faces (this page, the docs site, the tutorials column)
 * share one header, and its brand links here: the header is the way back to
 * the product page from either VitePress site, so the address cannot be
 * written out in each of them.
 */
export const HOME_URL = new URL(SITE_PATH, SITE_ORIGIN).href;

/** Mount path of the documentation site, a VitePress site. */
export const DOCS_BASE = `${SITE_PATH}docs/`;

/** Mount path of the tutorials column, a second VitePress site. */
export const TUTORIALS_BASE = `${SITE_PATH}tutorials/`;

/** Absolute address of the documentation site. */
export const DOCS_URL = new URL(DOCS_BASE, SITE_ORIGIN).href;

/** Absolute address of the tutorials column. */
export const TUTORIALS_URL = new URL(TUTORIALS_BASE, SITE_ORIGIN).href;

/**
 * Google Tag Manager container on the production developers site.
 *
 * One ID for every published face (product page, docs, tutorials, playground).
 * Preview builds leave the scripts out so preview traffic does not pollute
 * production stats — the gate is {@link SITE_PROFILE}, the same switch that
 * picks the origin.
 */
export const GTM_CONTAINER_ID = 'GTM-PGBMJB3W';

/**
 * VitePress `head` entries that load GTM. Empty on preview.
 *
 * Shape matches the other `head` rows in the two VitePress configs: a tag
 * name, its attributes, and (for the inline bootstrap) the script body.
 */
export const GTM_HEAD =
    SITE_PROFILE === 'production'
        ? [
              [
                  'script',
                  {
                      async: '',
                      src: `https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`,
                  },
              ],
              [
                  'script',
                  {},
                  [
                      'window.dataLayer = window.dataLayer || [];',
                      'function gtag(){dataLayer.push(arguments);}',
                      "gtag('js', new Date());",
                  ].join('\n'),
              ],
          ]
        : [];

/**
 * The same GTM head markup for plain HTML pages. Empty string on preview so
 * both sinks (the product page's `{{GTM_HEAD}}` slot and the published
 * playground head, see `injectGtmHead()`) disappear cleanly.
 */
export const GTM_HEAD_HTML =
    SITE_PROFILE === 'production'
        ? [
              `<script async src="https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}"></script>`,
              '<script>',
              '  window.dataLayer = window.dataLayer || [];',
              '  function gtag(){dataLayer.push(arguments);}',
              "  gtag('js', new Date());",
              '</script>',
              '',
          ].join('\n')
        : '';
