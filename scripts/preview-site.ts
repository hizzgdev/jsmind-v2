/**
 * @fileoverview Marks an assembled site as a preview build.
 *
 * The preview site is the same pages as the production site, built from
 * master, on its own host (`preview.developers.jsmind.online`). Two things
 * have to change on every page, and neither belongs in the page sources:
 *
 * - a violet tint on the header, so a reader can tell at a glance that this is
 *   not the published site;
 * - `<meta name="robots" content="noindex">`, because a page that answers is
 *   crawled whether or not the build is a preview, and a guessable subdomain is
 *   still linkable;
 * - `robots.txt` at the site root, which is what the crawler reads first.
 *
 * They run here, as one pass over the built output, rather than as a component
 * in each of the three faces. The docs and tutorials sites are separate
 * VitePress roots with no cross-root imports (see
 * `docs/.vitepress/theme/index.ts`), so a component would be three copies that
 * can drift, and the product page is hand-written HTML with no component model
 * at all. A pass over `_site` covers all three by construction.
 *
 * The tint is a stylesheet injected after `<body>`, not a strip in the document
 * flow: the VitePress nav is `position: fixed` at desktop widths, so anything
 * placed above it in the body gets covered. Colouring the three header shapes
 * themselves has nothing to cover them. The selectors name those shapes
 * directly because they share no class, and the page sources should not know
 * which profile built them.
 *
 * @module scripts/preview-site
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Class on the injected stylesheet, also the marker that says a page is
 * already marked. It lives on `<style>` rather than on an element so the
 * preview adds no visible content — only a different header colour.
 */
export const PREVIEW_HEADER_CLASS = 'jsmind-preview-header';

/** `robots.txt` for a preview build: nothing here should be indexed. */
export const PREVIEW_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n';

/** `<meta>` that keeps a preview page out of search results. */
export const PREVIEW_NOINDEX_META = '<meta name="robots" content="noindex">';

const HEAD_TAG = /<head(?:\s[^>]*)?>/i;
const BODY_TAG = /<body(?:\s[^>]*)?>/i;

/**
 * The tint, inline for the same reason the strip was: this file is the only
 * place that knows what a preview is. A stylesheet in `custom.css` would have
 * to be copied into two VitePress roots and the product page, with no test
 * keeping the copies equal.
 *
 * Violet says "not the published site" without reading like an error: it is
 * close enough to the brand blue to stay in the family, and far enough from a
 * neutral nav to be noticed. Light pages get violet-100, dark pages violet-950
 * — both keep the nav's existing `--vp-c-text-1` at a readable contrast. The
 * playground's header is dark in every appearance, so it gets violet-900 in
 * both, keeping its white header text.
 *
 * `!important` is needed on the VitePress rule: the default theme sets
 * `background-color: transparent` on `.VPNavBar` above 960px on pages without
 * a sidebar, and sets it back to `--vp-nav-bg-color` on others. A page with a
 * sidebar also gives `.content-body` its own `--vp-nav-bg-color` layer above
 * the nav; leaving that child unpainted would wash out the right half of the
 * header. A normal declaration here would lose to these rules.
 */
function headerStyle(): string {
    const cls = PREVIEW_HEADER_CLASS;
    return `<style class="${cls}">`
        + 'header.site-header,header.VPNav .VPNavBar,header.VPNav .VPNavBar .content-body{background-color:#ede9fe!important;border-bottom-color:#c4b5fd!important}'
        + 'html.dark header.site-header,html.dark header.VPNav .VPNavBar,html.dark header.VPNav .VPNavBar .content-body{background-color:#2e1065!important;border-bottom-color:#5b21b6!important}'
        + 'body>.header{background-color:#4c1d95!important;border-bottom-color:#7c3aed!important}'
        + '</style>';
}

/**
 * Marks one page as a preview.
 *
 * Idempotent: a page that already carries the tint is returned unchanged, so
 * re-running the pass cannot stack two stylesheets or two `<meta>` tags.
 *
 * @param html - The page, already built.
 * @param options.where - File name used in error messages.
 * @returns The page to publish.
 * @throws If the page has no `<head>` or `<body>` to insert into — a build that
 *   silently skipped a page would ship an unmarked page instead.
 */
export function markHtmlAsPreview(html: string, options: { where?: string } = {}): string {
    if (html.includes(PREVIEW_HEADER_CLASS)) {
        return html;
    }
    const where = options.where ?? 'page';
    if (!HEAD_TAG.test(html)) {
        throw new Error(`${where} has no <head> to mark as a preview`);
    }
    if (!BODY_TAG.test(html)) {
        throw new Error(`${where} has no <body> to mark as a preview`);
    }

    const withMeta = html.replace(HEAD_TAG, match => `${match}${PREVIEW_NOINDEX_META}`);
    return withMeta.replace(BODY_TAG, match => `${match}${headerStyle()}`);
}

/**
 * Marks every page under `siteDir` as a preview and writes `robots.txt`.
 *
 * @param siteDir - Assembled site output (`_site`).
 * @returns Absolute paths of the files written, sorted, for the build log.
 */
export function applyPreviewMarking(siteDir: string): string[] {
    const written: string[] = [];

    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(path);
                continue;
            }
            if (!entry.name.endsWith('.html')) {
                continue;
            }
            const before = readFileSync(path, 'utf8');
            const after = markHtmlAsPreview(before, { where: path });
            if (after !== before) {
                writeFileSync(path, after);
                written.push(path);
            }
        }
    };

    walk(siteDir);
    const robots = join(siteDir, 'robots.txt');
    writeFileSync(robots, PREVIEW_ROBOTS_TXT);
    written.push(robots);
    return written.sort();
}
