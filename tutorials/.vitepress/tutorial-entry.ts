/**
 * @fileoverview The two decisions a tutorials index makes about a post besides
 * linking it: which picture stands for the post in its row, and which tone
 * its tag chip takes.
 *
 * Both index pages import this module, so the English and the Chinese column
 * cannot drift, and neither decision needs a frontmatter field of its own.
 */

/**
 * Asset stems a row prefers, most preferred first.
 *
 * A walkthrough ends on a `result` picture and a before/after tutorial ends on
 * an `after` one. The remaining stems are the closing pictures of the posts
 * that ship neither; naming them keeps the choice stable from build to build
 * instead of following whatever a directory listing returns first.
 *
 * This is the one list both faces use: the tutorials index calls
 * `pickThumbnail()` here, and the product front page imports the same function
 * from `scripts/tutorial-posts.ts`, so a post can no longer show one picture in
 * the column and another (or none) on the front page.
 */
export const THUMBNAIL_STEMS = [
    'result',
    'after',
    'exported',
    'onboarding',
    'agenda',
    'roadmap',
    'docs-nav',
] as const;

/** Suffix of the small copy of an exported map, inserted before `.png`. */
export const THUMB_SUFFIX = '.thumb';

/**
 * Picks the picture of one post out of the asset file names.
 *
 * A `before` picture is never picked: it shows the map a tutorial starts from,
 * which is the opposite of what the row promises. For each preferred stem the
 * small copy (`<id>-<stem>.<locale>.thumb.png`) wins over the full-size export;
 * a post that ships no thumbnail falls back to the full-size one. A post that
 * ships no usable picture at all returns `null` and renders as a text-only row.
 *
 * @param names - Asset file names, for example `161-result.en.thumb.png`.
 * @param id - Frontmatter `id` of the post.
 * @param locale - Locale of the column, `en` or `zh`.
 * @returns The chosen file name, or `null` when the post ships no picture.
 */
export function pickThumbnail(names: readonly string[], id: string, locale: string): string | null {
    if (id === '') {
        return null;
    }
    const suffix = `.${locale}.png`;
    const thumbSuffix = `.${locale}${THUMB_SUFFIX}.png`;
    const mine = names
        .filter((name) => name.startsWith(`${id}-`)
            && (name.endsWith(suffix) || name.endsWith(thumbSuffix))
            && !name.includes('-before.'))
        .sort();
    for (const stem of THUMBNAIL_STEMS) {
        const thumb = `${id}-${stem}${thumbSuffix}`;
        if (mine.includes(thumb)) {
            return thumb;
        }
        const full = `${id}-${stem}${suffix}`;
        if (mine.includes(full)) {
            return full;
        }
    }
    // Nothing on the preferred list: a thumbnail of whatever is left wins,
    // then the first full-size file. Either way a `before` map is excluded.
    return mine.find((name) => name.endsWith(thumbSuffix)) ?? mine[0] ?? null;
}

/** The tags that mark a case study rather than a technique. */
const CASE_TAGS = new Set(['Case', '案例']);

/**
 * The tone class of a tag, which picks how its chip is drawn.
 *
 * @param tag - A tag as the frontmatter spells it.
 * @returns `is-case` for a case study, `is-howto` for everything else.
 */
export function tagTone(tag: string): string {
    return CASE_TAGS.has(tag) ? 'is-case' : 'is-howto';
}
