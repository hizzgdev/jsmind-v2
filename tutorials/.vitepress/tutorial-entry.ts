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
 * an `after` one — the same two stems the product front page picks in
 * `scripts/tutorial-posts.ts`. The remaining stems are the closing pictures of
 * the posts that ship neither; naming them keeps the choice stable from build
 * to build instead of following whatever a directory listing returns first.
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

/**
 * Picks the picture of one post out of the asset file names.
 *
 * A `before` picture is never picked: it shows the map a tutorial starts from,
 * which is the opposite of what the row promises. A post that ships no usable
 * picture returns `null` and renders as a text-only row.
 *
 * @param names - Asset file names, for example `161-result.en.png`.
 * @param id - Frontmatter `id` of the post.
 * @param locale - Locale of the column, `en` or `zh`.
 * @returns The chosen file name, or `null` when the post ships no picture.
 */
export function pickThumbnail(names: readonly string[], id: string, locale: string): string | null {
    if (id === '') {
        return null;
    }
    const suffix = `.${locale}.png`;
    const mine = names
        .filter((name) => name.startsWith(`${id}-`) && name.endsWith(suffix) && !name.includes('-before.'))
        .sort();
    for (const stem of THUMBNAIL_STEMS) {
        const candidate = `${id}-${stem}${suffix}`;
        if (mine.includes(candidate)) {
            return candidate;
        }
    }
    return mine[0] ?? null;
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
