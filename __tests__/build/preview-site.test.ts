import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
    applyPreviewMarking,
    markHtmlAsPreview,
    PREVIEW_BANNER_CLASS,
    PREVIEW_NOINDEX_META,
    PREVIEW_ROBOTS_TXT,
} from '../../scripts/preview-site.ts';

const PRODUCTION_URL = 'https://developers.jsmind.online';
const SHA = 'abc1234';

/** One page shaped like the three faces' output: minified, `<head>` bare. */
const PAGE = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>x</title></head><body class="vp-doc"><p>hi</p></body></html>';

test('marks a page with the strip and the noindex meta', () => {
    const marked = markHtmlAsPreview(PAGE, { productionUrl: PRODUCTION_URL, sha: SHA });

    // Right after `<head>`, so a crawler reads it before the body.
    assert.ok(marked.includes(`<head>${PREVIEW_NOINDEX_META}`), 'noindex meta follows <head>');
    // Right after `<body …>`, attributes and all: the three faces do not agree
    // on whether the body carries a class.
    assert.ok(marked.includes(`<body class="vp-doc"><div class="${PREVIEW_BANNER_CLASS}"`), 'strip follows <body>');
    assert.ok(marked.includes(`master@${SHA}`), 'strip names the commit');
    assert.ok(marked.includes(`href="${PRODUCTION_URL}"`), 'strip links the live site, not this build');
});

test('writes both languages, chosen by html[lang]', () => {
    const marked = markHtmlAsPreview(PAGE, { productionUrl: PRODUCTION_URL, sha: SHA });

    // The docs site writes lang="zh-CN"; the product page's switcher sets the
    // same attribute. One markup therefore serves both without a second copy of
    // the language logic — but only if both spans and both rules are present.
    assert.ok(marked.includes(`${PREVIEW_BANNER_CLASS}__en`), 'english span');
    assert.ok(marked.includes(`${PREVIEW_BANNER_CLASS}__zh`), 'chinese span');
    assert.ok(marked.includes('html[lang^="zh"]'), 'lang rule');
});

test('is idempotent', () => {
    const once = markHtmlAsPreview(PAGE, { productionUrl: PRODUCTION_URL, sha: SHA });
    const twice = markHtmlAsPreview(once, { productionUrl: PRODUCTION_URL, sha: SHA });

    assert.equal(twice, once, 'a second pass would stack a second strip');
    assert.equal(once.split(PREVIEW_NOINDEX_META).length - 1, 1, 'exactly one noindex meta');
});

test('refuses a page it cannot mark', () => {
    // A build that skipped a page silently would ship an unmarked page; failing
    // the build is the only outcome that cannot be missed.
    assert.throws(() => markHtmlAsPreview('<html><body></body></html>', { productionUrl: PRODUCTION_URL, sha: SHA }), /no <head>/);
    assert.throws(() => markHtmlAsPreview('<html><head></head></html>', { productionUrl: PRODUCTION_URL, sha: SHA }), /no <body>/);
});

test('marks every page under the output directory and writes robots.txt', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jsmind-preview-site-'));
    try {
        mkdirSync(join(dir, 'docs', 'en', 'guide'), { recursive: true });
        writeFileSync(join(dir, 'index.html'), PAGE);
        writeFileSync(join(dir, 'docs', 'en', 'guide', 'index.html'), PAGE);
        writeFileSync(join(dir, 'jsmind.js'), 'console.log(1)');

        const written = applyPreviewMarking(dir, { productionUrl: PRODUCTION_URL, sha: SHA });

        assert.ok(written.some(path => path.endsWith(join('docs', 'en', 'guide', 'index.html'))), 'nested page marked');
        assert.ok(written.some(path => path.endsWith('robots.txt')), 'robots.txt reported');
        assert.equal(readFileSync(join(dir, 'robots.txt'), 'utf8'), PREVIEW_ROBOTS_TXT);
        assert.ok(readFileSync(join(dir, 'docs', 'en', 'guide', 'index.html'), 'utf8').includes(PREVIEW_BANNER_CLASS));
        // Assets are left alone: a strip in a .js file would be a syntax error.
        assert.equal(readFileSync(join(dir, 'jsmind.js'), 'utf8'), 'console.log(1)');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
