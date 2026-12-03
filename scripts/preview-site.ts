/**
 * @fileoverview Marks an assembled site as a preview build.
 *
 * The preview site is the same pages as the production site, built from
 * master, on its own host (`preview.developers.jsmind.online`). Three things
 * have to change on every page, and none of them belongs in the page sources:
 *
 * - a strip at the top saying this is unreleased, and where the real site is;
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
 * The language of the strip follows `html[lang]`: VitePress writes
 * `lang="zh-CN"` on Chinese pages, and the product page's own switcher sets the
 * same attribute, so one piece of markup serves both languages without a second
 * copy of the language logic.
 *
 * @module scripts/preview-site
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Class on the strip, also the marker that says a page is already marked. */
export const PREVIEW_BANNER_CLASS = 'jsmind-preview-banner';

/** `robots.txt` for a preview build: nothing here should be indexed. */
export const PREVIEW_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n';

/** `<meta>` that keeps a preview page out of search results. */
export const PREVIEW_NOINDEX_META = '<meta name="robots" content="noindex">';

const HEAD_TAG = /<head(?:\s[^>]*)?>/i;
const BODY_TAG = /<body(?:\s[^>]*)?>/i;

/**
 * The strip, with its stylesheet inline.
 *
 * Inline because this file is the only place that knows what a preview is: a
 * stylesheet in `custom.css` would have to be copied into two VitePress roots
 * and the product page, and the copies have no test that keeps them equal. The
 * cost is about 900 bytes per page on a site nobody browses over a slow link.
 */
function bannerHtml(productionUrl: string, sha: string): string {
    const cls = PREVIEW_BANNER_CLASS;
    return `<div class="${cls}" role="note">`
        + `<span class="${cls}__en">Preview build · <strong>unreleased</strong> · <code>master@${sha}</code> · <a href="${productionUrl}">the published site</a></span>`
        + `<span class="${cls}__zh">预览站 · <strong>未发布</strong> · <code>master@${sha}</code> · <a href="${productionUrl}">正式站</a></span>`
        + '</div>'
        + '<style>'
        + `.${cls}{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:.5rem;margin:0;padding:.5rem 1rem;`
        + 'background:#fff3cd;color:#5c4400;border-bottom:1px solid #e6d9a8;'
        + 'font:600 13px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center}'
        + `.${cls} a{color:inherit;text-decoration:underline}`
        + `.${cls} code{font:inherit;background:rgba(0,0,0,.07);padding:0 .25rem;border-radius:3px}`
        + `html.dark .${cls}{background:#3a2f00;color:#ffe08a;border-bottom-color:#5c4a00}`
        + `html.dark .${cls} code{background:rgba(255,255,255,.12)}`
        + `.${cls}__zh{display:none}`
        + `html[lang^="zh"] .${cls}__en{display:none}`
        + `html[lang^="zh"] .${cls}__zh{display:inline}`
        + '</style>';
}

/**
 * Marks one page as a preview.
 *
 * Idempotent: a page that already carries the strip is returned unchanged, so
 * re-running the pass cannot stack two strips or two `<meta>` tags.
 *
 * @param html - The page, already built.
 * @param options.productionUrl - Absolute address of the live site, the one the
 *   strip links to.
 * @param options.sha - Commit the preview was built from, shown in the strip.
 * @param options.where - File name used in error messages.
 * @returns The page to publish.
 * @throws If the page has no `<head>` or `<body>` to insert into — a build that
 *   silently skipped a page would ship an unmarked page instead.
 */
export function markHtmlAsPreview(
    html: string,
    options: { productionUrl: string; sha: string; where?: string },
): string {
    if (html.includes(PREVIEW_BANNER_CLASS)) {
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
    return withMeta.replace(
        BODY_TAG,
        match => `${match}${bannerHtml(options.productionUrl, options.sha)}`,
    );
}

/**
 * Marks every page under `siteDir` as a preview and writes `robots.txt`.
 *
 * @param siteDir - Assembled site output (`_site`).
 * @param options.productionUrl - Absolute address of the live site.
 * @param options.sha - Commit the preview was built from.
 * @returns Absolute paths of the files written, sorted, for the build log.
 */
export function applyPreviewMarking(
    siteDir: string,
    options: { productionUrl: string; sha: string },
): string[] {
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
            const after = markHtmlAsPreview(before, { ...options, where: path });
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
