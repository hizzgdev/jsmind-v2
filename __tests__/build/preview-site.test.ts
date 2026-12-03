import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
    applyPreviewMarking,
    markHtmlAsPreview,
    PREVIEW_HEADER_CLASS,
    PREVIEW_NOINDEX_META,
    PREVIEW_ROBOTS_TXT,
} from '../../scripts/preview-site.ts';

/** One page shaped like the three faces' output: minified, `<head>` bare. */
const PAGE = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>x</title></head><body class="vp-doc"><p>hi</p></body></html>';

test('tints all three header shapes and adds the noindex meta', () => {
    const marked = markHtmlAsPreview(PAGE);

    // Right after `<head>`, so a crawler reads it before the body.
    assert.ok(marked.includes(`<head>${PREVIEW_NOINDEX_META}`), 'noindex meta follows <head>');
    // Right after `<body …>`, attributes and all: the three faces do not agree
    // on whether the body carries a class.
    assert.ok(marked.includes(`<body class="vp-doc"><style class="${PREVIEW_HEADER_CLASS}">`), 'stylesheet follows <body>');

    // The product page's hand-written header, the two VitePress navs and the
    // playground's dark bar share no class. A rule that names only one of them
    // leaves the other two looking published.
    const css = marked.slice(marked.indexOf(`<style class="${PREVIEW_HEADER_CLASS}">`));
    assert.match(css, /header\.site-header/, 'tints the product page header');
    assert.match(css, /header\.VPNav \.VPNavBar/, 'tints the VitePress navs');
    assert.match(css, /header\.VPNav \.VPNavBar \.content-body/, 'tints the sidebar nav layer');
    assert.match(css, /body>\.header/, 'tints the playground bar');
    assert.match(css, /!important/, 'overrides VitePress\'s transparent nav rule');
    assert.match(css, /#ede9fe/, 'light tint');
    assert.match(css, /#2e1065/, 'dark tint');
    assert.match(css, /html\.dark/, 'dark appearance has its own tint');
});

test('adds no visible content, commit id or link back to production', () => {
    const marked = markHtmlAsPreview(PAGE);

    // The old strip was a `<div role="note">` with a sha and a link. Neither
    // belongs in a preview that only its owner browses.
    assert.ok(!marked.includes('role="note"'), 'no banner element');
    assert.ok(!marked.includes('master@'), 'no commit id');
    assert.ok(!marked.includes('unreleased'), 'no status text');
    assert.ok(!marked.includes('developers.jsmind.online'), 'no link to the published site');
    assert.ok(!marked.includes('data-en') && !marked.includes('data-zh'), 'no language-specific text');
});

test('is idempotent', () => {
    const once = markHtmlAsPreview(PAGE);
    const twice = markHtmlAsPreview(once);

    assert.equal(twice, once, 'a second pass would stack a second stylesheet');
    assert.equal(once.split(PREVIEW_NOINDEX_META).length - 1, 1, 'exactly one noindex meta');
});

test('refuses a page it cannot mark', () => {
    // A build that skipped a page silently would ship an unmarked page; failing
    // the build is the only outcome that cannot be missed.
    assert.throws(() => markHtmlAsPreview('<html><body></body></html>'), /no <head>/);
    assert.throws(() => markHtmlAsPreview('<html><head></head></html>'), /no <body>/);
});

test('marks every page under the output directory and writes robots.txt', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jsmind-preview-site-'));
    try {
        mkdirSync(join(dir, 'docs', 'en', 'guide'), { recursive: true });
        writeFileSync(join(dir, 'index.html'), PAGE);
        writeFileSync(join(dir, 'docs', 'en', 'guide', 'index.html'), PAGE);
        writeFileSync(join(dir, 'jsmind.js'), 'console.log(1)');

        const written = applyPreviewMarking(dir);

        assert.ok(written.some(path => path.endsWith(join('docs', 'en', 'guide', 'index.html'))), 'nested page marked');
        assert.ok(written.some(path => path.endsWith('robots.txt')), 'robots.txt reported');
        assert.equal(readFileSync(join(dir, 'robots.txt'), 'utf8'), PREVIEW_ROBOTS_TXT);
        assert.ok(readFileSync(join(dir, 'docs', 'en', 'guide', 'index.html'), 'utf8').includes(PREVIEW_HEADER_CLASS));
        // Assets are left alone: a stylesheet in a .js file would be a syntax error.
        assert.equal(readFileSync(join(dir, 'jsmind.js'), 'utf8'), 'console.log(1)');
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
