/**
 * @fileoverview Turns VitePress content records into a date-sorted list.
 *
 * The English and Chinese column indexes each have a `posts.data.ts` that
 * loads the posts markdown for that language. This helper keeps the sort and the shape in one
 * place so the two pages cannot drift.
 */

import type { ContentData } from 'vitepress';

/** One row on a tutorials index page. */
export interface TutorialListItem {
    /** Frontmatter `id`, the prefix of the post's asset names. */
    id: string;
    title: string;
    /** Publish date (`YYYY-MM-DD`), the sort key. */
    date: string;
    /** The date shown to readers: `updated` when present, else `date`. */
    updated: string;
    tags: string[];
    url: string;
}

/**
 * Drops posts that are missing a title or a date, then sorts by date,
 * newest first, and by path when two dates match — the same tie-break
 * `scripts/tutorial-posts.ts` uses, so the column and the front page agree.
 *
 * The displayed date is `updated` when the post has one, falling back to
 * `date`. Sorting stays on `date` so the column reads as a publish-order
 * list; `updated` only changes what a reader sees next to a title.
 *
 * @param raw - Records from `createContentLoader`.
 * @returns The list the index page renders.
 */
export function toTutorialList(raw: ContentData[]): TutorialListItem[] {
    const items: TutorialListItem[] = [];
    for (const post of raw) {
        const title = asString(post.frontmatter.title);
        const date = asDate(post.frontmatter.date);
        if (title === null || date === null) {
            continue;
        }
        const updated = asDate(post.frontmatter.updated) ?? date;
        const tags = Array.isArray(post.frontmatter.tags)
            ? post.frontmatter.tags.map((tag) => String(tag))
            : [];
        items.push({ id: asId(post.frontmatter.id, post.url), title, date, updated, tags, url: post.url });
    }
    return items.sort((a, b) => {
        const dates = b.date.localeCompare(a.date);
        return dates !== 0 ? dates : a.url.localeCompare(b.url);
    });
}

function asString(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The prefix a post's assets are named after: frontmatter `id`, or the digits
 * its file name starts with when a post was written without one.
 */
function asId(value: unknown, url: string): string {
    const declared = asString(value);
    if (declared !== null) {
        return declared;
    }
    const name = url.slice(url.lastIndexOf('/') + 1);
    const digits = /^(\d+)-/.exec(name);
    return digits === null ? '' : digits[1];
}

function asDate(value: unknown): string | null {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return value;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        const year = value.getFullYear();
        const month = String(value.getMonth() + 1).padStart(2, '0');
        const day = String(value.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    return null;
}
