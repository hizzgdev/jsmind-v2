/**
 * @fileoverview `pickThumbnail()` and `tagTone()` are the two rules a tutorials
 * index applies to every post, so they are pinned here.
 *
 * A row shows the picture its tutorial ends on and never the one it starts
 * from; it uses the small copy when one ships and falls back to the full-size
 * export; a post that ships nothing renders as a text-only row instead of a
 * broken image; and the two languages keep their own pictures, because the node
 * labels on them are in that language.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pickThumbnail, tagTone } from '../../tutorials/.vitepress/tutorial-entry.ts';

describe('pickThumbnail', () => {
    it('prefers the picture the tutorial ends on', () => {
        const names = ['165-before.en.png', '165-after.en.png', '165-result.en.png'];
        assert.strictEqual(
            pickThumbnail(names, '165', 'en'),
            '165-result.en.png',
            'a walkthrough ends on its `result`, a before/after tutorial on its `after`'
        );
        assert.strictEqual(
            pickThumbnail(['165-before.en.png', '165-after.en.png'], '165', 'en'),
            '165-after.en.png',
            'the `after` picture should win when there is no `result` one'
        );
    });

    it('prefers the small thumbnail of a stem, falling back to the full export', () => {
        const names = ['161-result.en.thumb.png', '161-result.en.png', '161-result.zh.png'];
        assert.strictEqual(
            pickThumbnail(names, '161', 'en'),
            '161-result.en.thumb.png',
            'the row uses the ~400px copy, not the full-size export'
        );
        assert.strictEqual(
            pickThumbnail(['161-result.en.png', '161-result.zh.png'], '161', 'en'),
            '161-result.en.png',
            'a post without a thumbnail still shows its full-size export'
        );
    });

    it('never picks a before picture, and returns null when nothing else shipped', () => {
        assert.strictEqual(
            pickThumbnail(['166-before.en.png'], '166', 'en'),
            null,
            'a row must not show the map a tutorial starts from'
        );
        assert.strictEqual(pickThumbnail([], '166', 'en'), null, 'a post with no picture is a text-only row');
        assert.strictEqual(pickThumbnail(['161-result.en.png'], '', 'en'), null, 'a post without an id has no picture');
    });

    it('keeps the languages apart', () => {
        const names = ['161-result.en.png', '161-result.zh.png'];
        assert.strictEqual(pickThumbnail(names, '161', 'zh'), '161-result.zh.png');
        assert.strictEqual(
            pickThumbnail(names, '161', 'de'),
            null,
            'a locale that ships no picture must not borrow another language\'s'
        );
    });

    it('does not let one post borrow another post\'s picture', () => {
        assert.strictEqual(
            pickThumbnail(['161-result.en.png'], '16', 'en'),
            null,
            'the id prefix is followed by a dash, so `16` cannot match `161-`'
        );
    });
});

describe('tagTone', () => {
    it('reads a case study in both languages', () => {
        assert.strictEqual(tagTone('Case'), 'is-case');
        assert.strictEqual(tagTone('案例'), 'is-case');
        assert.strictEqual(tagTone('How-to'), 'is-howto');
        assert.strictEqual(tagTone('技巧'), 'is-howto');
    });
});
