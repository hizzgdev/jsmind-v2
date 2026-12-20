/**
 * @fileoverview Lists published tutorial posts for the product front page.
 *
 * Each article lives twice, as the same `<id>-<slug>.md` file under
 * tutorials/en/posts and tutorials/zh/posts, with `title`, `id` and `date`
 * in the frontmatter, plus `updated` once a post has been revised.
 * The column index is built by VitePress; this module exists so the root
 * page, which is plain HTML, can show the two or three newest posts and
 * sort them the same way the column does: by `date`, newest first.
 * The card date a reader sees is the per-locale `updated` when set, else
 * the publication `date` — never the build time, which would drift.
 *
 * A missing language is not a broken link: both language hrefs point at the
 * side that exists, so the switcher never sends a reader to an empty page.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { pickThumbnail } from '../tutorials/.vitepress/tutorial-entry.ts';

/** Locales the tutorials site publishes. */
export const TUTORIAL_LOCALES = ['en', 'zh'] as const;

/** A published locale of the tutorials site. */
export type TutorialLocale = (typeof TUTORIAL_LOCALES)[number];

/** How many posts the front page lists under "Recent tutorials". */
export const RECENT_TUTORIALS_LIMIT = 3;

/**
 * One tutorial as the front page needs it: a shared filename and date, plus
 * a title and href for each language that has shipped.
 */
export interface TutorialPost {
    /** Frontmatter `id`, as a string (for example `"161"`). */
    id: string;
    /** Filename without `.md`, for example `161-first-mind-map-with-skill`. */
    slug: string;
    /** Frontmatter `date` (`YYYY-MM-DD`). */
    date: string;
    /** Title in each locale that has a file. */
    titles: Partial<Record<TutorialLocale, string>>;
    /**
     * Frontmatter `updated` (`YYYY-MM-DD`) in each locale that sets one.
     * zh and en are dated independently — a revision can land on one side
     * before the other — so this is per-locale, unlike `date`.
     */
    updated: Partial<Record<TutorialLocale, string>>;
    /** Site-root-relative href in each locale that has a file. */
    hrefs: Partial<Record<TutorialLocale, string>>;
    /**
     * Repo-relative thumbnail source in each locale that ships one, for
     * example `tutorials/assets/164-result.en.png`.
     */
    images: Partial<Record<TutorialLocale, string>>;
}

/**
 * Frontmatter fields the front page and the column list both depend on.
 */
export interface TutorialFrontmatter {
    title: string;
    id: string;
    date: string;
    /** Last-revised date; absent on posts never revised after release. */
    updated?: string;
    tags: string[];
}

/**
 * Parses the YAML-like frontmatter of a tutorial post.
 *
 * Only the fields this column uses are read: `title`, `id`, `date`, the
 * optional `updated`, and a simple `tags` list. The parser is intentionally
 * small so the landing page does not take on a YAML library for five keys.
 *
 * @param text - File contents.
 * @param file - Path, used in error messages.
 * @returns The fields the front page needs.
 */
export function parseTutorialFrontmatter(text: string, file: string): TutorialFrontmatter {
    if (!text.startsWith('---\n')) {
        throw new Error(`missing frontmatter in ${file}`);
    }
    const end = text.indexOf('\n---\n', 4);
    if (end === -1) {
        throw new Error(`unterminated frontmatter in ${file}`);
    }

    const values = new Map<string, string>();
    const tags: string[] = [];
    let inTags = false;
    for (const line of text.slice(4, end).split('\n')) {
        const tag = /^\s*-\s+(.+?)\s*$/.exec(line);
        if (inTags && tag !== null) {
            tags.push(stripQuotes(tag[1]));
            continue;
        }
        inTags = false;
        const field = /^([A-Za-z][\w-]*)\s*:\s*(.*?)\s*$/.exec(line);
        if (field === null) {
            continue;
        }
        const [, name, raw] = field;
        if (name === 'tags' && raw === '') {
            inTags = true;
            continue;
        }
        values.set(name, stripQuotes(raw));
    }

    const title = values.get('title');
    const id = values.get('id');
    const date = values.get('date');
    if (title === undefined || title === '') {
        throw new Error(`tutorial post ${file} is missing title`);
    }
    if (id === undefined || id === '') {
        throw new Error(`tutorial post ${file} is missing id`);
    }
    if (date === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error(`tutorial post ${file} needs a YYYY-MM-DD date`);
    }
    const updated = values.get('updated');
    if (updated !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(updated)) {
        throw new Error(`tutorial post ${file} needs a YYYY-MM-DD updated date`);
    }

    return { title, id, date, updated, tags };
}

/**
 * The repo-relative thumbnail of one post in one locale, or `undefined`.
 *
 * The choice lives in the tutorials column's `pickThumbnail()` so the front
 * page and the index cannot disagree about which picture stands for a post.
 * Here the asset directory is listed on disk; the index gets the same names
 * from a VitePress glob. A post with no picture renders as a text-only card
 * rather than failing the build.
 */
function tutorialThumbnail(names: readonly string[], id: string, locale: TutorialLocale): string | undefined {
    const chosen = pickThumbnail(names, id, locale);
    return chosen === null ? undefined : `tutorials/assets/${chosen}`;
}

/**
 * Lists every tutorial post under `tutorials/<locale>/posts/`, paired by
 * filename, sorted by date (newest first) and then by slug.
 *
 * @param root - Repository root.
 * @returns Posts ready for the front page list.
 */
export function listTutorialPosts(root: string): TutorialPost[] {
    const bySlug = new Map<string, TutorialPost>();
    const assetsDir = join(root, 'tutorials', 'assets');
    const assetNames = existsSync(assetsDir) ? readdirSync(assetsDir) : [];

    for (const locale of TUTORIAL_LOCALES) {
        const dir = join(root, 'tutorials', locale, 'posts');
        if (!existsSync(dir)) {
            continue;
        }
        for (const name of readdirSync(dir)) {
            if (!name.endsWith('.md')) {
                continue;
            }
            const slug = name.slice(0, -'.md'.length);
            const file = join(dir, name);
            const matter = parseTutorialFrontmatter(readFileSync(file, 'utf8'), file);
            const current = bySlug.get(slug) ?? {
                id: matter.id,
                slug,
                date: matter.date,
                titles: {},
                updated: {},
                hrefs: {},
                images: {},
            };
            if (current.id !== matter.id) {
                throw new Error(
                    `tutorial slug ${slug} has id ${current.id} in one locale and ${matter.id} in ${locale}`
                );
            }
            if (current.date !== matter.date) {
                throw new Error(
                    `tutorial slug ${slug} has date ${current.date} in one locale and ${matter.date} in ${locale}`
                );
            }
            current.titles[locale] = matter.title;
            if (matter.updated !== undefined) {
                current.updated[locale] = matter.updated;
            }
            current.hrefs[locale] = `tutorials/${locale}/posts/${slug}.html`;
            const image = tutorialThumbnail(assetNames, current.id, locale);
            if (image !== undefined) {
                current.images[locale] = image;
            }
            bySlug.set(slug, current);
        }
    }

    return [...bySlug.values()].sort((a, b) => {
        const dates = b.date.localeCompare(a.date);
        return dates !== 0 ? dates : a.slug.localeCompare(b.slug);
    });
}

/**
 * The two or three newest posts, in the same order as {@link listTutorialPosts}.
 *
 * @param posts - The full, already-sorted list.
 * @returns At most {@link RECENT_TUTORIALS_LIMIT} entries.
 */
export function recentTutorialPosts(posts: TutorialPost[]): TutorialPost[] {
    return posts.slice(0, RECENT_TUTORIALS_LIMIT);
}

/**
 * The site-root-relative address a post's thumbnail is published at.
 *
 * The tutorials build gives the same PNG a content-hashed name, so the front
 * page cannot link the tutorials output; the assembly copies the source image
 * to this stable name beside the page instead.
 *
 * @param post - The post whose image is published.
 * @param locale - Which locale's image.
 * @returns The published path, or `undefined` when the locale ships no image.
 */
export function publishedTutorialImage(post: TutorialPost, locale: TutorialLocale): string | undefined {
    if (post.images[locale] === undefined) {
        return undefined;
    }
    return `examples/${post.slug}.${locale}.png`;
}

/**
 * The date an example card shows for one locale: the frontmatter `updated`
 * when that locale has been revised, else the publication `date`.
 *
 * @param post - The post being displayed.
 * @param locale - Which locale's date.
 * @returns `YYYY-MM-DD`.
 */
export function displayDate(post: TutorialPost, locale: TutorialLocale): string {
    return post.updated[locale] ?? post.date;
}

/**
 * Markup for the front page's example cards, one per recent post.
 *
 * Each card carries `data-en` / `data-zh` on the title and the date,
 * `data-href-en` / `data-href-zh` on the link and `data-src-en` /
 * `data-src-zh` on the thumbnail, so the existing language switcher
 * rewrites all four. If only one language has shipped, both hrefs, both
 * dates (and both image sources) fall back to the side that exists, so the
 * switcher never sends a reader to an empty page. A post with no image in
 * either language renders as a text-only card.
 *
 * @param posts - Newest-first posts, already limited.
 * @returns Inner HTML of the `#recent-tutorials` list, or an empty string.
 */
export function renderRecentTutorialItems(posts: TutorialPost[]): string {
    return posts.map((post) => {
        const enTitle = post.titles.en ?? post.titles.zh ?? post.slug;
        const zhTitle = post.titles.zh ?? post.titles.en ?? post.slug;
        const enHref = post.hrefs.en ?? post.hrefs.zh ?? '#';
        const zhHref = post.hrefs.zh ?? post.hrefs.en ?? '#';
        const enDate = displayDate(post, 'en');
        const zhDate = displayDate(post, 'zh');
        const enImage = publishedTutorialImage(post, 'en') ?? publishedTutorialImage(post, 'zh');
        const zhImage = publishedTutorialImage(post, 'zh') ?? publishedTutorialImage(post, 'en');
        const image = enImage === undefined || zhImage === undefined ? '' : [
            `                <img class="example-image" src="${escapeHtml(enImage)}" data-src-en="${escapeHtml(enImage)}" data-src-zh="${escapeHtml(zhImage)}" alt="" loading="lazy">`,
            '',
        ].join('\n');
        return [
            '            <li class="example-card">',
            `                <a href="${escapeHtml(enHref)}" data-href-en="${escapeHtml(enHref)}" data-href-zh="${escapeHtml(zhHref)}">`,
            image,
            '                <span class="example-body">',
            `                    <span class="example-title" data-en="${escapeHtml(enTitle)}" data-zh="${escapeHtml(zhTitle)}">${escapeHtml(enTitle)}</span>`,
            `                    <span class="example-date" data-en="${escapeHtml(enDate)}" data-zh="${escapeHtml(zhDate)}">${escapeHtml(enDate)}</span>`,
            '                </span>',
            '                </a>',
            '            </li>',
        ].filter((line) => line !== '').join('\n');
    }).join('\n');
}

/**
 * The empty-state paragraph shown when no post has shipped yet.
 *
 * Kept here so the source page can leave a slot, and the assembled page
 * either lists posts or explains that the first ones are still being written
 * — not both, and not a leftover sentence under a real list.
 */
export const RECENT_TUTORIALS_EMPTY_HTML = [
    '            <p class="recent-empty" data-en="The first tutorials are being written. They will be listed on the tutorials page once published." data-zh="第一批教程正在撰写，发布后会出现在教程栏目里。">The first tutorials are being written. They will be listed on the tutorials page once published.</p>',
    '',
].join('\n');

function stripQuotes(value: string): string {
    if (
        (value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith('\'') && value.endsWith('\''))
    ) {
        return value.slice(1, -1);
    }
    return value;
}

function escapeHtml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}
