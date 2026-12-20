import DefaultTheme from 'vitepress/theme';
import { inBrowser, useData } from 'vitepress';
import type { Theme } from 'vitepress';
import { h, watchEffect } from 'vue';
import { tagTone } from '../tutorial-entry';
import './custom.css';

/** Persists the last chosen locale so `/tutorials/` can restore it. */
export const TUTORIALS_LANG_STORAGE_KEY = 'jsmind-docs-lang';

/**
 * Shown on every tutorial page, including those with a sidebar.
 * VitePress hides `themeConfig.footer` when a sidebar is present.
 *
 * One sentence per locale: the page renders the one matching its language, so
 * an English page never carries the Chinese sentence and the other way round.
 */
export const AI_ASSISTANCE_NOTICE = {
    en: 'This documentation was prepared with AI assistance',
    zh: '本文档由 AI 协助生成',
};

export const AI_ASSISTANCE_NOTICE_CLASS = 'jsmind-docs-ai-notice';

/** Class of the "last updated" line shown at the foot of a tutorial page. */
export const LAST_UPDATED_CLASS = 'jsmind-docs-last-updated';

/** Class of the tag row shown above a tutorial's title. */
export const TUTORIAL_TAGS_CLASS = 'tutorial-tags';

/** Class of one tag inside that row. */
export const TUTORIAL_TAG_CLASS = 'tutorial-tag';

/** Locale text for the "last updated" line. */
export const LAST_UPDATED_LABEL = {
    en: 'Last updated',
    zh: '最后更新',
};

/**
 * The notice for a page's locale. `localeIndex` is `'root'` on the site root,
 * which has no language of its own, so every locale other than `zh` reads as
 * English.
 */
function noticeForLocale(localeIndex: string): string {
    return AI_ASSISTANCE_NOTICE[localeIndex as keyof typeof AI_ASSISTANCE_NOTICE] ?? AI_ASSISTANCE_NOTICE.en;
}

/** The "last updated" label for a page's locale. */
function updatedLabelForLocale(localeIndex: string): string {
    return LAST_UPDATED_LABEL[localeIndex as keyof typeof LAST_UPDATED_LABEL] ?? LAST_UPDATED_LABEL.en;
}

/**
 * The date a tutorial was last changed: frontmatter `updated` when present,
 * otherwise `date`. Both are `YYYY-MM-DD` strings; anything malformed falls
 * back to nothing, so a page with neither shows no line.
 */
function updatedDate(frontmatter: Record<string, unknown>): string | null {
    const value = frontmatter.updated ?? frontmatter.date;
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return value;
    }
    return null;
}

/** The tags a tutorial declares, as strings; none when it declares no list. */
function postTags(frontmatter: Record<string, unknown>): string[] {
    return Array.isArray(frontmatter.tags) ? frontmatter.tags.map((tag) => String(tag)) : [];
}

/**
 * The tutorials keep a copy of the docs theme's AI notice and language key, so
 * a reader who switched language in one site is greeted in the same language by
 * the other, and the notice cannot drift between the two sites —
 * `__tests__/build/pages-site.test.ts` compares those sentences and the CSS
 * rule that styles them. The stylesheet is not a copy: the tutorials column has
 * its own visual design and evolves independently of the docs theme.
 */

/** The header of the tutorials site: the nav names this face and the columns. */
const theme: Theme = {
    extends: DefaultTheme,
    Layout: () => {
        const { localeIndex, frontmatter } = useData();
        return h(DefaultTheme.Layout, null, {
            // `localeIndex` has to be read inside the render function: a
            // sentence computed out here would be frozen at the first render
            // and would not follow a language switch.
            'layout-bottom': () => h('p', { class: AI_ASSISTANCE_NOTICE_CLASS }, noticeForLocale(localeIndex.value)),
            // The tag chips above the title, the same stamped chips the index
            // rows carry. It reads frontmatter `tags`, so a post that declares
            // none renders nothing rather than an empty row.
            'doc-before': () => {
                const tags = postTags(frontmatter.value as Record<string, unknown>);
                if (tags.length === 0) {
                    return null;
                }
                return h('p', { class: TUTORIAL_TAGS_CLASS }, tags.map((tag) => h(
                    'span',
                    { class: `${TUTORIAL_TAG_CLASS} ${tagTone(tag)}` },
                    tag
                )));
            },
            // The "last updated" line sits at the foot of the article, just
            // above the prev/next navigation, the same place VitePress puts
            // its own `lastUpdated`. It reads `frontmatter.updated`, falling
            // back to `date`. The index pages have neither field, so nothing
            // is rendered there.
            'doc-footer-before': () => {
                const date = updatedDate(frontmatter.value as Record<string, unknown>);
                if (date === null) {
                    return null;
                }
                return h('p', { class: LAST_UPDATED_CLASS }, [
                    h('span', { class: `${LAST_UPDATED_CLASS}-label` }, updatedLabelForLocale(localeIndex.value)),
                    h('time', { datetime: date }, date),
                ]);
            },
        });
    },
    setup() {
        if (!inBrowser) {
            return;
        }

        const { localeIndex } = useData();
        watchEffect(() => {
            const locale = localeIndex.value;
            if (locale === 'en' || locale === 'zh') {
                localStorage.setItem(TUTORIALS_LANG_STORAGE_KEY, locale);
            }
        });
    },
};

export default theme;
