/**
 * @fileoverview Regression: playground node clicks still update the info bar
 * after the view moved rendering into a shadow root, and do not warn
 * `Node not found`.
 *
 * @remarks
 * PR #19 put nodes inside a shadow root. The playground listened on
 * `#jsmind_container` and walked `event.target` via `parentElement`. Shadow
 * DOM retargets the click, so `event.target` is the container itself, the
 * walk finds no node, and the info bar is cleared to `-`.
 *
 * A later failure: `JsMind.create` reuses the host's shadow root when a map
 * is reloaded (the playground Reset button does this). Previous
 * `.jsmind-inner` trees were left in place, so a click could hit a stale
 * `.jsmind-node` whose id is no longer in `window.mind`. The handler then
 * logged `Node not found` and left Node Content as `-`.
 *
 * This test opens the real playground page, asserts a shadow root is present,
 * then dispatches genuine mouse clicks — not an internal query helper. It
 * also reads Console Output after a click, and again after Reset then a click.
 */

import { before, after } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert';

import { BrowserHarness, StaticServer, testWithShot } from './helpers.ts';

/** Large enough that the playground's two-column layout has room to paint. */
const VIEWPORT_WIDTH = 1280;

const VIEWPORT_HEIGHT = 800;

/** How long to wait for the playground to finish creating its map. */
const READY_TIMEOUT_MS = 15_000;

/** Extra wait after nodes appear, so the delayed click listener is attached. */
const LISTENER_DELAY_MS = 250;

/** Where the playground keeps the typed editor text. */
const EDITOR_STORAGE_KEY = 'jsmind.playground.editor.v1';

/**
 * The comment block the playground puts in front of every editable buffer:
 * the default code and each template alike, so a picked template still says
 * what `jm`, `mind` and `jsMind` are.
 */
const CODE_HEADER = [
    '// Write your code here',
    '// You can use the following global variables:',
    '// - jm: jsMind instance',
    '// - mind: mind map instance',
    '// - jsMind: jsMind namespace',
].join('\n');

/** Values shown in the playground info bar. */
interface InfoBar {
    nodeId: string;
    content: string;
}

/** A node the test will click, with its centre in viewport coordinates. */
interface NodeTarget {
    id: string;
    content: string;
    x: number;
    y: number;
}

/** A viewport point. */
interface Point {
    x: number;
    y: number;
}

/** One line from the playground Console Output panel. */
interface ConsoleLine {
    type: string;
    text: string;
}

/** The right-hand column as the browser lays it out. */
interface ReadOnlyPanels {
    headers: string[];
    setupText: string;
    setupFontSize: number;
    initFontSize: number;
    editorFontSize: number;
    setupOverflow: number;
    initOverflow: number;
    heights: number[];
    prismLoaded: boolean;
    prismRequested: boolean;
    setupTokens: number;
    initTokens: number;
    setupColors: string[];
    initColors: string[];
}

/** How long to wait for the CDN copy of Prism before calling it unreachable. */
const PRISM_TIMEOUT_MS = 10_000;

/** One measurement of the editor's two layers. */
interface LayerMeasure {
    /** Text currently in the highlight copy. */
    highlightText: string;
    /** Text currently in the textarea, the source of truth. */
    value: string;
    /** Number of Prism tokens painted in the copy. */
    tokens: number;
    /** Textarea scroll height, in CSS pixels. */
    textareaScrollHeight: number;
    /** Highlight layer scroll height, in CSS pixels. */
    highlightScrollHeight: number;
    /** Textarea content width, in CSS pixels. */
    textareaClientWidth: number;
    /** Highlight layer content width, in CSS pixels. */
    highlightClientWidth: number;
}

/** The editor measured as the two layers the page renders. */
interface EditorLayers {
    present: boolean;
    highlightPosition: string;
    highlightPointerEvents: string;
    highlightOverflow: string;
    highlightAriaHidden: string | null;
    textareaColor: string;
    textareaCaretColor: string;
    textareaBackground: string;
    textareaZIndex: string;
    geometry: Record<string, [string, string]>;
    prismLoaded: boolean;
    tokenColors: string[];
    initial: LayerMeasure;
    typed: LayerMeasure;
    scrolled: { textareaScrollTop: number; highlightScrollTop: number };
    trailing: LayerMeasure;
    template: LayerMeasure;
    scrollable: boolean;
    executed: boolean;
    restored: boolean;
}

/** The editor with Prism unreachable: same two layers, no colours. */
interface OfflineEditor {
    present: boolean;
    prismLoaded: boolean;
    fontSize: string;
    typed: LayerMeasure;
    executed: boolean;
    completed: boolean;
}

/** The template picker, measured closed, open, and after a pick. */
interface TemplatePicker {
    present: boolean;
    closed: {
        controlWidth: number;
        toolbarWidth: number;
        expanded: string | null;
        buttonText: string;
    };
    open: {
        hidden: boolean;
        expanded: string | null;
        height: number;
        maxHeight: string;
        clientHeight: number;
        scrollHeight: number;
        scrollTop: number;
        groups: (string | null)[];
        /** Whether each History row is in the menu. */
        historyRows: boolean[];
        reachableTop: boolean;
        reachableBottom: boolean;
    };
    /** The editor's starting text, i.e. the default code. */
    defaultValue: string;
    picked: {
        hidden: boolean;
        expanded: string | null;
        buttonText: string;
        editorValue: string;
    };
    /** A click inside the menu but not on a row must not collapse it. */
    innerClick: {
        hidden: boolean;
        unchanged: boolean;
    };
    /** aria-selected of the picked row and of a row that was not picked. */
    selection: {
        picked: string | null;
        other: string | null;
    };
    closedByEscape: boolean;
    /** Whether the row really held focus before Escape, so the check below bites. */
    rowFocused: boolean;
    /** Where focus landed after Escape closed the menu from a focused row. */
    focusAfterEscape: string;
    /**
     * Reset is an action on the editor, so it is a button beside the picker
     * rather than a row of the list, and the list holds nothing but templates.
     */
    reset: {
        /** The bar button's label, read from beside the picker. */
        barText: string;
        /** Whether that button really sits right of the picker. */
        barRightOfPicker: boolean;
        /** Buttons in the list that are not templates: must be none. */
        menuActionRows: number;
        /** Rules in the list: with the action gone there is nothing to separate. */
        menuSeparators: number;
    };
}

/** The code each View template puts in the editor after it is picked. */
interface ViewTemplates {
    pan: string;
    zoom: string;
    center: string;
    buttonText: string;
}

/** The initialization panel and the three option boxes above it. */
interface InitPanelState {
    present: boolean;
    tone: boolean;
    gestures: boolean;
    drag: boolean;
    initText: string;
    liveTone: string | null;
    mind: boolean;
}

/** Two nodes and their centres, for a node-to-node drag. */
interface NodeDragSetup {
    nodeId: string;
    siblingId: string;
    rootId: string;
    from: Point;
    to: Point;
    scale: number;
}

/** What a node drag left behind. */
interface NodeDragResult {
    parentId: string | null;
    siblingId: string;
    rootId: string;
    scaleBefore: number;
    scaleAfter: number;
}

/** The editor after the bar's Reset to default button was clicked. */
interface EditorResetState {
    value: string;
    stored: string | null;
    buttonText: string;
    /** The Reset button exists in the templates bar. */
    resetButtonFound: boolean;
    /** It must not also be a row of the template list. */
    resetRowInMenu: boolean;
    /** Reset closes the picker beside it. */
    menuClosed: boolean;
}

/**
 * Computed styles the two editor layers have to agree on.
 *
 * They lay out the same text twice, so a difference in any of these moves the
 * caret away from the glyph it belongs to.
 */
const SHARED_LAYER_STYLES = [
    'fontFamily',
    'fontSize',
    'lineHeight',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'whiteSpace',
    'overflowWrap',
];

let browser: BrowserHarness;

let server: StaticServer;

before(async () => {
    server = await StaticServer.start();
    browser = await BrowserHarness.launch();
    await browser.setViewport(VIEWPORT_WIDTH, VIEWPORT_HEIGHT);
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();
});

after(async () => {
    if (browser) {
        await browser.close();
    }
    if (server) {
        await server.close();
    }
});

/**
 * Waits until the playground has rendered a map inside a shadow root.
 *
 * @param expectedNodeCount - When set, also waits until the shadow root
 * contains exactly this many `.jsmind-node` elements. Used after Reset so a
 * leftover previous map cannot be mistaken for a finished reload.
 */
async function waitForPlayground(expectedNodeCount?: number): Promise<void> {
    const countCheck = expectedNodeCount === undefined
        ? 'nodes.length >= 3'
        : `nodes.length === ${expectedNodeCount}`;
    const ready = await browser.evaluate<boolean>(
        `(async () => {
            const deadline = Date.now() + ${READY_TIMEOUT_MS};
            while (Date.now() < deadline) {
                const container = document.getElementById('jsmind_container');
                const nodes = container?.shadowRoot?.querySelectorAll('.jsmind-node') ?? [];
                if (window.mind && container?.shadowRoot && ${countCheck}) {
                    await new Promise(resolve => setTimeout(resolve, ${LISTENER_DELAY_MS}));
                    return true;
                }
                await new Promise(resolve => setTimeout(resolve, 50));
            }
            return false;
        })()`,
        true
    );
    assert.ok(ready, 'playground should finish loading a mind map inside a shadow root');
}

/**
 * Reads the Node ID and Node Content fields from the info bar.
 *
 * @returns The text currently shown in the bar.
 */
async function infoBar(): Promise<InfoBar> {
    return browser.evaluate<InfoBar>(`({
        nodeId: document.getElementById('node-id-value').textContent,
        content: document.getElementById('content-value').textContent,
    })`);
}

/**
 * Reads the playground Console Output panel.
 *
 * @returns Each line's level and full text.
 */
async function consoleLines(): Promise<ConsoleLine[]> {
    return browser.evaluate<ConsoleLine[]>(`[...document.querySelectorAll('#console-output .console-line')].map(el => ({
        type: [...el.classList].find(name => name !== 'console-line') || '',
        text: el.textContent,
    }))`);
}

/**
 * Asserts that Console Output has no `Node not found` warning.
 *
 * @param lines - Lines currently shown in the panel.
 * @param when - Included in the assertion message.
 */
function assertNoNodeNotFoundWarning(lines: ConsoleLine[], when: string): void {
    const warnings = lines.filter(line => line.type === 'warn' && line.text.includes('Node not found'));
    assert.strictEqual(warnings.length, 0, `${when} should not warn "Node not found"; got: ${
        warnings.map(line => line.text).join(' | ') || 'no matching warns'
    }`);
}

/**
 * Locates a painted node and a blank point inside the map container.
 *
 * @param label - Preferred node label, falling back to another rendered node.
 * @returns Geometry and ids, plus whether a shadow root is present.
 */
async function clickSetup(label = 'Node 1'): Promise<{
    hasShadowRoot: boolean;
    nodeCount: number;
    innerCount: number;
    node: NodeTarget | null;
    blank: Point | null;
}> {
    return browser.evaluate(`(() => {
        const container = document.getElementById('jsmind_container');
        const shadowRoot = container && container.shadowRoot;
        const nodes = shadowRoot ? [...shadowRoot.querySelectorAll('.jsmind-node')] : [];
        const chosen = nodes.find(el => el.textContent.trim() === ${JSON.stringify(label)})
            ?? nodes[1]
            ?? nodes[0];
        const node = chosen
            ? (() => {
                const rect = chosen.getBoundingClientRect();
                return {
                    id: chosen.getAttribute('data-jm-node-id'),
                    content: chosen.textContent.trim(),
                    x: rect.x + rect.width / 2,
                    y: rect.y + rect.height / 2,
                };
            })()
            : null;

        const blank = (() => {
            if (!container) {
                return null;
            }
            const area = container.getBoundingClientRect();
            const boxes = nodes.map(el => el.getBoundingClientRect());
            const hits = (x, y) => boxes.some(
                r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
            );
            const inset = 8;
            const candidates = [
                [area.left + inset, area.top + inset],
                [area.right - inset, area.top + inset],
                [area.left + inset, area.bottom - inset],
                [area.right - inset, area.bottom - inset],
            ];
            for (let y = area.top + inset; y < area.bottom - inset; y += 16) {
                for (let x = area.left + inset; x < area.right - inset; x += 16) {
                    candidates.push([x, y]);
                }
            }
            for (const [x, y] of candidates) {
                if (!hits(x, y)) {
                    return { x, y };
                }
            }
            return null;
        })();

        return {
            hasShadowRoot: Boolean(shadowRoot),
            nodeCount: nodes.length,
            innerCount: shadowRoot ? shadowRoot.querySelectorAll('.jsmind-inner').length : 0,
            node,
            blank,
        };
    })()`);
}

/** A header anchor as the page currently renders it. */
interface HeaderLink {
    /** How many header anchors matched the visible text that was searched for. */
    count: number;

    href: string;

    target: string;

    rel: string;

    text: string;

    /** Whether the anchor was found inside `.header` at all. */
    inHeader: boolean;

    width: number;

    height: number;

    display: string;

    visibility: string;
}

/**
 * Reads the header anchor whose visible text matches `pattern`.
 *
 * @remarks
 * The match is on text, never on `href`. A selector that spells the expected
 * address makes the assertion after it a tautology: it can only ever report
 * "no such element", never "the link points somewhere else". Matching on text
 * keeps the two failures separate, and reporting the match count catches a
 * header that grew a second link with the same wording.
 *
 * @param pattern - Visible-text pattern identifying the link.
 * @returns Attributes, match count and layout of the first match.
 */
async function readHeaderLink(pattern: RegExp): Promise<HeaderLink> {
    return browser.evaluate<HeaderLink>(`(() => {
        const header = document.querySelector('.header');
        const wanted = new RegExp(${JSON.stringify(pattern.source)}, ${JSON.stringify(pattern.flags)});
        const matches = header
            ? Array.from(header.querySelectorAll('a')).filter(a => wanted.test(a.textContent || ''))
            : [];
        const a = matches[0];
        const box = a ? a.getBoundingClientRect() : null;
        const style = a ? getComputedStyle(a) : null;
        return {
            count: matches.length,
            href: a ? a.getAttribute('href') || '' : '',
            target: a ? a.getAttribute('target') || '' : '',
            rel: a ? a.getAttribute('rel') || '' : '',
            text: a ? a.textContent.replace(/\\s+/g, ' ').trim() : '',
            inHeader: !!a,
            width: box ? box.width : 0,
            height: box ? box.height : 0,
            display: style ? style.display : '',
            visibility: style ? style.visibility : '',
        };
    })()`);
}

/**
 * Asserts the header link is not merely present but actually painted.
 *
 * @param link - Anchor read from the page.
 * @param label - What to call the link in failure messages.
 */
function assertLinkVisible(link: HeaderLink, label: string): void {
    assert.ok(link.inHeader, `${label} should be inside the header`);
    assert.ok(
        link.width > 0 && link.height > 0,
        `${label} should paint a non-zero box, got ${link.width}x${link.height}`
    );
    assert.notStrictEqual(link.display, 'none', `${label} should not be display:none`);
    assert.notStrictEqual(link.visibility, 'hidden', `${label} should not be visibility:hidden`);
}

testWithShot('ui - playground header contains a visible link to the jsmind-v2 repository', async () => {
    const link = await readHeaderLink(/jsmind-v2/i);
    assert.strictEqual(link.count, 1, 'exactly one header link should visibly name jsmind-v2');
    assert.strictEqual(link.href, 'https://github.com/hizzgdev/jsmind-v2');
    assert.strictEqual(link.target, '_blank');
    assert.ok(link.rel.split(/\s+/).includes('noopener'), 'the link should use rel=noopener');
    assert.ok(link.rel.split(/\s+/).includes('noreferrer'), 'the link should use rel=noreferrer');
    assert.strictEqual(link.text, 'jsmind-v2', 'the link should visibly read jsmind-v2');
    assertLinkVisible(link, 'the repository link');
});

testWithShot('ui - playground header contains a visible link to the project documentation', async () => {
    const link = await readHeaderLink(/docs/i);
    assert.strictEqual(link.count, 1, 'exactly one header link should visibly say docs');
    assert.strictEqual(link.href, '/docs/');
    assert.strictEqual(link.target, '_blank');
    assert.ok(link.rel.split(/\s+/).includes('noopener'), 'the link should use rel=noopener');
    assert.ok(link.rel.split(/\s+/).includes('noreferrer'), 'the link should use rel=noreferrer');
    assert.strictEqual(link.text, 'Docs', 'the link should visibly read Docs');
    assertLinkVisible(link, 'the documentation link');
});

testWithShot('ui - the right column shows the CDN setup line above the read-only code, all at one type size, highlighted', async (t: TestContext) => {
    const view = await browser.evaluate<ReadOnlyPanels>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

            // Prism is fetched from a CDN, so give it a bounded chance to
            // arrive. Without it the page is expected to keep working, and
            // only the colour assertions are skipped.
            const deadline = Date.now() + ${PRISM_TIMEOUT_MS};
            while (Date.now() < deadline && !window.Prism) {
                await sleep(100);
            }
            if (window.Prism) {
                const paintDeadline = Date.now() + 2000;
                while (Date.now() < paintDeadline && !document.querySelector('#init-code-editor .token')) {
                    await sleep(50);
                }
            }

            const sections = [...document.querySelectorAll('.right-panel .code-section')];
            const setupCode = document.getElementById('setup-code');
            const setupPre = setupCode ? setupCode.closest('pre') : null;
            const initPre = document.querySelector('#init-code-editor pre');
            const initCode = initPre ? initPre.querySelector('code') : null;
            const textarea = document.querySelector('#code-editor textarea');
            const fontSize = el => (el ? Number.parseFloat(getComputedStyle(el).fontSize) : 0);
            // The Initialization Code header also carries the option
            // checkboxes, so read its title span rather than the whole header's
            // text, which would now include the three labels.
            const headerText = section => {
                const header = section.querySelector('.panel-header');
                if (!header) return '';
                const title = header.firstElementChild;
                return (title ? title.textContent : header.textContent).trim();
            };
            const colors = el => (el
                ? [...new Set([...el.querySelectorAll('.token')].map(token => getComputedStyle(token).color))]
                : []);

            return {
                headers: sections.map(headerText),
                setupText: setupCode ? setupCode.textContent : '',
                setupFontSize: fontSize(setupCode),
                initFontSize: fontSize(initCode),
                editorFontSize: fontSize(textarea),
                setupOverflow: setupPre ? setupPre.scrollWidth - setupPre.clientWidth : -1,
                initOverflow: initPre ? initPre.scrollWidth - initPre.clientWidth : -1,
                heights: sections.map(section => Math.round(section.getBoundingClientRect().height)),
                prismLoaded: Boolean(window.Prism),
                prismRequested: [...document.scripts].some(script => script.src.includes('prism.min.js')),
                setupTokens: setupCode ? setupCode.querySelectorAll('.token').length : 0,
                initTokens: initCode ? initCode.querySelectorAll('.token').length : 0,
                setupColors: colors(setupCode),
                initColors: colors(initCode),
            };
        })()`,
        true
    );

    assert.deepStrictEqual(
        view.headers,
        ['Setup (Read-only)', 'Initialization Code (Read-only)', 'Code Editor'],
        'the right column should read Setup, then Initialization Code, then Code Editor'
    );

    // The escaped tags are shown as text: the page itself keeps loading the
    // local bundles, and @2 (not @latest, still v1) is the range the docs
    // advertise. Both lines are in the block because the initialization code
    // below calls `jsMind.interact.attach`, which the core bundle alone does
    // not define. They are classic scripts, core first: the interact wrapper
    // extends the global the core assigns, and classic scripts run in
    // document order.
    assert.strictEqual(
        view.setupText,
        [
            '<script src="https://cdn.jsdelivr.net/npm/jsmind@2/dist/jsmind.umd.js"></script>',
            '<script src="https://cdn.jsdelivr.net/npm/jsmind@2/dist/jsmind.interact.umd.js"></script>',
        ].join('\n'),
        'the Setup block should show the classic core script and the interact one below it, as text'
    );

    assert.ok(
        view.setupFontSize > 0 && view.setupFontSize <= 13,
        `the Setup block should be set around 12px, got ${view.setupFontSize}px`
    );
    assert.ok(
        view.initFontSize > 0 && view.initFontSize <= 13,
        `the read-only initialization code should be set around 12px, got ${view.initFontSize}px`
    );
    assert.strictEqual(
        view.editorFontSize,
        view.initFontSize,
        'the editable editor should use the same type size as the read-only blocks, not a larger one'
    );
    assert.strictEqual(
        view.setupFontSize,
        view.initFontSize,
        'Setup and Initialization Code should share one type size'
    );
    assert.strictEqual(view.editorFontSize, 12, `the editor should be 12px, got ${view.editorFontSize}px`);

    // prism-tomorrow wants `white-space: pre`; the read-only blocks have to
    // wrap instead of scrolling sideways.
    assert.ok(view.setupOverflow <= 1, `the Setup block should not overflow sideways, by ${view.setupOverflow}px`);
    assert.ok(view.initOverflow <= 1, `the initialization block should not overflow sideways, by ${view.initOverflow}px`);

    // Setup takes its content height, the initialization block keeps its 35%,
    // and the editor takes what is left.
    assert.ok(
        view.heights[0] < view.heights[1] && view.heights[1] < view.heights[2],
        `expected Setup < Initialization Code < Code Editor, got ${view.heights.join(' / ')}`
    );

    if (!view.prismLoaded) {
        t.diagnostic('Prism did not load from the CDN; colour assertions skipped (plain text is the documented fallback)');
        assert.strictEqual(view.setupTokens, 0, 'without Prism the setup line should stay plain text');
        assert.strictEqual(view.initTokens, 0, 'without Prism the init code should stay plain text');
        return;
    }

    assert.ok(view.prismRequested, 'the page should request Prism from the CDN');
    assert.ok(view.setupTokens > 0, 'the Setup line should be tokenized');
    assert.ok(view.initTokens > 0, 'the initialization code should be tokenized after it is inserted');
    assert.ok(view.setupColors.length > 1, `the Setup line should use more than one token colour, got ${view.setupColors.join(', ')}`);
    assert.ok(view.initColors.length > 1, `the initialization code should use more than one token colour, got ${view.initColors.join(', ')}`);
});

testWithShot('ui - the Setup header links the ESM tutorial beside its title', async () => {
    const link = await browser.evaluate<{
        found: boolean;
        href: string | null;
        target: string | null;
        rel: string | null;
        text: string;
        title: string;
        width: number;
        height: number;
    }>(`(() => {
        const header = document.querySelector('.code-section-setup .panel-header');
        const a = header ? header.querySelector('a.setup-doc-link') : null;
        const box = a ? a.getBoundingClientRect() : null;
        const title = header ? header.querySelector('span') : null;
        return {
            found: !!a,
            href: a ? a.getAttribute('href') : null,
            target: a ? a.getAttribute('target') : null,
            rel: a ? a.getAttribute('rel') : null,
            text: a ? a.textContent.replace(/\\s+/g, ' ').trim() : '',
            title: title ? title.textContent.trim() : '',
            width: box ? box.width : 0,
            height: box ? box.height : 0,
        };
    })()`);

    assert.ok(link.found, 'the Setup header should carry a link to the ESM tutorial');
    // Root-relative, like the header's Docs link: the origin is whichever one
    // serves the page, so a preview link stays on the preview site.
    assert.strictEqual(link.href, '/tutorials/en/posts/169-embed-readonly-mind-map.html');
    assert.strictEqual(link.target, '_blank');
    assert.ok(link.rel?.split(/\s+/).includes('noopener'), 'the link should use rel=noopener');
    assert.ok(link.rel?.split(/\s+/).includes('noreferrer'), 'the link should use rel=noreferrer');
    assert.strictEqual(link.title, 'Setup (Read-only)', 'the title should stay the header text');
    assert.match(link.text, /^ESM setup/, 'the link should say it leads to the ESM form');
    assert.ok(
        link.width > 0 && link.height > 0,
        `the link should paint a non-zero box, got ${link.width}x${link.height}`
    );
});

testWithShot('ui - the code editor paints a highlighted copy under a transparent textarea and keeps the two aligned', async (t: TestContext) => {
    const view = await browser.evaluate<EditorLayers>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

            const deadline = Date.now() + ${PRISM_TIMEOUT_MS};
            while (Date.now() < deadline && !window.Prism) {
                await sleep(100);
            }

            const textarea = document.querySelector('#code-editor textarea');
            const pre = document.querySelector('#code-editor pre.editor-highlight');
            const code = document.getElementById('editor-highlight-code');
            if (!textarea || !pre || !code) {
                return { present: false };
            }

            const style = element => getComputedStyle(element);
            const geometry = {};
            ${JSON.stringify(SHARED_LAYER_STYLES)}.forEach(prop => {
                geometry[prop] = [style(textarea)[prop], style(pre)[prop]];
            });

            const measure = () => ({
                highlightText: code.textContent,
                value: textarea.value,
                tokens: code.querySelectorAll('.token').length,
                textareaScrollHeight: textarea.scrollHeight,
                highlightScrollHeight: pre.scrollHeight,
                textareaClientWidth: textarea.clientWidth,
                highlightClientWidth: pre.clientWidth,
            });

            const original = { value: textarea.value, scrollTop: textarea.scrollTop };
            const initial = measure();

            const filler = [];
            for (let i = 0; i < 40; i++) {
                filler.push('const line' + i + ' = ' + i + '; // filler, forces the editor to scroll');
            }
            textarea.value = filler.join('\\n');
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(100);
            const typed = measure();
            const scrollable = textarea.scrollHeight > textarea.clientHeight;

            textarea.scrollTop = 120;
            textarea.dispatchEvent(new Event('scroll'));
            await sleep(100);
            const scrolled = {
                textareaScrollTop: textarea.scrollTop,
                highlightScrollTop: pre.scrollTop,
            };

            // A value ending in a newline: the last, still-empty line must not
            // collapse, or the copy would be one line shorter than the textarea.
            textarea.value = filler.join('\\n') + '\\n';
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(100);
            const trailing = measure();

            // The template picker is the page's own listbox, so a template is
            // chosen the way a reader chooses it: open the menu, click the row.
            document.querySelector('#code-templates-button').click();
            await sleep(50);
            document.querySelector('#code-templates-menu [data-template="addNode"]').click();
            await sleep(150);
            const template = measure();

            // Execute Code must read the textarea, never the highlight copy.
            textarea.value = "console.log('editor layer probe', Boolean(mind && mind.root));";
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(50);
            document.querySelector('[data-action="execute-code"]').click();
            await sleep(1500);
            const executed = [...document.querySelectorAll('#console-output .console-line')]
                .some(line => line.textContent.includes('editor layer probe true'));

            textarea.value = original.value;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            textarea.scrollTop = original.scrollTop;
            await sleep(100);

            return {
                present: true,
                highlightPosition: style(pre).position,
                highlightPointerEvents: style(pre).pointerEvents,
                highlightOverflow: style(pre).overflow,
                highlightAriaHidden: pre.getAttribute('aria-hidden'),
                textareaColor: style(textarea).color,
                textareaCaretColor: style(textarea).caretColor,
                textareaBackground: style(textarea).backgroundColor,
                textareaZIndex: style(textarea).zIndex,
                geometry,
                prismLoaded: Boolean(window.Prism),
                tokenColors: [...new Set([...code.querySelectorAll('.token')].map(token => style(token).color))],
                initial, typed, scrolled, trailing, template, scrollable, executed,
                restored: textarea.value === original.value,
            };
        })()`,
        true
    );

    assert.ok(view.present, 'the editor should render a textarea above a highlight layer');
    assert.strictEqual(view.highlightAriaHidden, 'true', 'the copy is decoration: screen readers must skip it');
    assert.strictEqual(view.highlightPosition, 'absolute', 'the copy must be stacked, not laid out next to the textarea');
    assert.strictEqual(view.highlightPointerEvents, 'none', 'clicks must reach the textarea, not the copy');
    assert.strictEqual(view.highlightOverflow, 'hidden', 'the copy must not grow its own scrollbars');
    assert.strictEqual(
        view.textareaColor,
        'rgba(0, 0, 0, 0)',
        'the textarea text must be transparent, otherwise the two copies are painted on top of each other'
    );
    assert.strictEqual(view.textareaBackground, 'rgba(0, 0, 0, 0)', 'the panel colour comes from the copy underneath');
    assert.strictEqual(view.textareaCaretColor, 'rgb(212, 212, 212)', 'the caret stays visible on its own');
    assert.ok(Number(view.textareaZIndex) > 0, 'the textarea must paint above the copy to receive input');

    for (const prop of SHARED_LAYER_STYLES) {
        const [textareaValue, highlightValue] = view.geometry[prop];
        assert.strictEqual(
            textareaValue,
            highlightValue,
            `${prop} must match between the textarea and the highlight copy, got ${textareaValue} vs ${highlightValue}`
        );
    }

    // The copy is the textarea's text, laid out twice.
    assert.strictEqual(view.initial.highlightText, view.initial.value, 'the copy should start as the textarea value');
    assert.strictEqual(
        view.initial.highlightScrollHeight,
        view.initial.textareaScrollHeight,
        'the two layers should lay out the same number of lines'
    );
    assert.strictEqual(
        view.initial.highlightClientWidth,
        view.initial.textareaClientWidth,
        'the two layers should wrap at the same column'
    );

    assert.ok(view.scrollable, 'the filler code should overflow the editor, otherwise the scroll check proves nothing');
    assert.strictEqual(view.typed.highlightText, view.typed.value, 'typing should rebuild the copy');
    assert.strictEqual(
        view.typed.highlightScrollHeight,
        view.typed.textareaScrollHeight,
        'the layers should stay line-for-line equal once the text is long enough to scroll'
    );
    assert.strictEqual(
        view.typed.highlightClientWidth,
        view.typed.textareaClientWidth,
        'a visible scrollbar must not change the wrap column of one layer only'
    );
    assert.strictEqual(view.scrolled.textareaScrollTop, 120, 'the textarea should have scrolled by the requested amount');
    assert.strictEqual(
        view.scrolled.highlightScrollTop,
        view.scrolled.textareaScrollTop,
        'the copy should follow the textarea scroll offset'
    );

    assert.strictEqual(
        view.trailing.highlightText,
        `${view.trailing.value} `,
        'a value ending in a newline gets one trailing space so the last line keeps its height'
    );
    assert.strictEqual(
        view.trailing.highlightScrollHeight,
        view.trailing.textareaScrollHeight,
        'the trailing-newline padding must keep the line count identical'
    );

    assert.strictEqual(view.template.highlightText, view.template.value, 'loading a template should refresh the copy');
    assert.ok(
        view.template.value.includes('mind.addChildNode'),
        `picking Add Node should fill the editor with that template's code, got ${JSON.stringify(view.template.value.slice(0, 60))}`
    );
    assert.ok(view.executed, 'Execute Code should still run the textarea value');
    assert.ok(view.restored, 'the test should leave the editor as it found it');

    if (!view.prismLoaded) {
        t.diagnostic('Prism did not load from the CDN; the copy is plain text and colour assertions are skipped');
        assert.strictEqual(view.initial.tokens, 0, 'without Prism the copy should stay plain text');
        assert.strictEqual(view.template.tokens, 0, 'without Prism a template should stay plain text');
        return;
    }

    assert.ok(view.initial.tokens > 0, 'the editor text should be tokenized');
    assert.ok(view.typed.tokens > 0, 'the copy should be re-tokenized after typing');
    assert.ok(view.template.tokens > 0, 'the copy should be re-tokenized after a template is loaded');
    assert.ok(
        view.tokenColors.length > 1,
        `the editor tokens should use more than one colour, got ${view.tokenColors.join(', ')}`
    );
});

testWithShot('ui - the template picker stays narrow when closed and scrolls a capped, grouped menu', async () => {
    // Every case in this file drives the same page, and the one above loads a
    // template into the editor, so the control can arrive carrying a template
    // name. This case is about the control's initial state and the menu, so
    // measure it on a page that has not been touched yet.
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();

    const picker = await browser.evaluate<TemplatePicker>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

            const button = document.querySelector('#code-templates-button');
            const menu = document.querySelector('#code-templates-menu');
            const bar = document.querySelector('.code-templates-bar');
            const textarea = document.querySelector('#code-editor textarea');
            if (!button || !menu || !bar || !textarea) {
                return { present: false };
            }

            // A fresh page starts closed; that initial state is the baseline.

            const closed = {
                controlWidth: button.getBoundingClientRect().width,
                toolbarWidth: bar.getBoundingClientRect().width,
                expanded: button.getAttribute('aria-expanded'),
                buttonText: button.textContent,
            };

            button.click();
            await sleep(100);

            const style = getComputedStyle(menu);
            const box = menu.getBoundingClientRect();
            const probeX = box.left + Math.min(box.width / 2, 60);
            // .right-panel and .code-section both hide overflow, so a point
            // near each edge is what proves the fixed menu is not clipped.
            const reachesMenu = y => {
                const hit = document.elementFromPoint(probeX, y);
                return Boolean(hit && hit.closest('#code-templates-menu'));
            };
            const clientHeight = menu.clientHeight;
            const scrollHeight = menu.scrollHeight;
            menu.scrollTop = 120;
            const scrollTop = menu.scrollTop;
            menu.scrollTop = 0;

            const open = {
                hidden: menu.hidden,
                expanded: button.getAttribute('aria-expanded'),
                height: box.height,
                maxHeight: style.maxHeight,
                clientHeight,
                scrollHeight,
                scrollTop,
                groups: [...menu.querySelectorAll('.code-templates-group')].map(el => el.textContent),
                historyRows: ['enableHistory', 'undo', 'redo'].map(id =>
                    Boolean(menu.querySelector('[data-template="' + id + '"]'))
                ),
                reachableTop: reachesMenu(box.top + 8),
                reachableBottom: reachesMenu(box.bottom - 4),
            };

            // A group label is inside the menu but is not a row: clicking it
            // must leave the menu open, not count as a click outside.
            const beforeInner = textarea.value;
            menu.querySelector('.code-templates-group').click();
            await sleep(50);
            const innerClick = {
                hidden: menu.hidden,
                unchanged: textarea.value === beforeInner,
            };

            // Keyboard users close the menu from inside it. Hiding the focused
            // row must not drop focus onto <body>, or the next Tab restarts
            // from the top of the page.
            const row = menu.querySelector('[data-template="addNode"]');
            row.focus();
            const rowFocused = document.activeElement === row;
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            const closedByEscape = menu.hidden;
            // Chromium re-homes focus on its own once the focused row is
            // display:none, so read it a tick later — that is the state the
            // next Tab starts from.
            await sleep(50);
            const focusAfterEscape = document.activeElement === button
                ? 'button'
                : document.activeElement === document.body
                    ? 'body'
                    : (document.activeElement && document.activeElement.getAttribute('id')) || 'other';

            const before = textarea.value;
            button.click();
            await sleep(50);
            menu.querySelector('[data-template="addNode"]').click();
            await sleep(150);
            const picked = {
                hidden: menu.hidden,
                expanded: button.getAttribute('aria-expanded'),
                buttonText: button.textContent,
                editorValue: textarea.value,
            };

            // Reset belongs to the bar, not to the list: a row here would
            // read as an eleventh template. Read the button beside the
            // picker, and confirm the list now holds templates only.
            const resetButton = document.querySelector('#code-templates-reset');
            const reset = {
                barText: resetButton ? resetButton.textContent : '',
                barRightOfPicker: Boolean(resetButton)
                    && resetButton.getBoundingClientRect().left >= button.getBoundingClientRect().right,
                menuActionRows: [...menu.querySelectorAll('button')]
                    .filter(row => !row.hasAttribute('data-template')).length,
                menuSeparators: menu.querySelectorAll('[role="separator"]').length,
            };

            // The menu is a listbox, so whichever row was picked has to report
            // itself selected and the rest not.
            const selection = {
                picked: menu.querySelector('[data-template="addNode"]').getAttribute('aria-selected'),
                other: menu.querySelector('[data-template="zoom"]').getAttribute('aria-selected'),
            };

            textarea.value = before;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(50);

            return {
                present: true,
                closed,
                open,
                defaultValue: before,
                picked,
                selection,
                innerClick,
                closedByEscape,
                rowFocused,
                focusAfterEscape,
                reset,
            };
        })()`,
        true
    );

    assert.ok(picker.present, 'the playground should render a template button over a template menu');
    assert.strictEqual(picker.closed.expanded, 'false', 'the picker starts closed');
    assert.strictEqual(
        picker.closed.buttonText,
        'Choose…',
        'the closed control names the action; the Templates label beside it already names the list'
    );
    assert.ok(
        picker.closed.controlWidth < picker.closed.toolbarWidth / 2,
        `the closed control should follow its content, by ${picker.closed.controlWidth}px of a ${picker.closed.toolbarWidth}px toolbar`
    );

    assert.strictEqual(picker.open.hidden, false, 'clicking the control should open the menu');
    assert.strictEqual(picker.open.expanded, 'true', 'an open menu reports itself expanded');
    assert.ok(
        picker.open.height <= 200.5,
        `the menu should be capped at about 200px, got ${picker.open.height}px`
    );
    assert.strictEqual(picker.open.maxHeight, '200px', 'the cap comes from the menu\'s own max-height');

    // The harness starts Chromium with --hide-scrollbars, where an
    // offsetWidth - clientWidth gap reads 0 either way; scrollHeight against
    // clientHeight and a scrollTop read-back are what discriminate here.
    assert.ok(
        picker.open.scrollHeight > picker.open.clientHeight,
        `the list should overflow its box, got ${picker.open.scrollHeight} of ${picker.open.clientHeight}`
    );
    assert.ok(picker.open.scrollTop > 0, 'the list should scroll inside the menu, not move the page');
    assert.deepStrictEqual(
        picker.open.groups,
        ['Node', 'Style', 'View', 'History'],
        'the template groups are Node, Style, View and History, in that order'
    );
    assert.deepStrictEqual(
        picker.open.historyRows,
        [true, true, true],
        'the menu should offer Enable History, Undo and Redo'
    );
    assert.ok(
        picker.open.reachableTop && picker.open.reachableBottom,
        'the menu must paint over the panels that hide overflow, down to its bottom edge'
    );

    assert.strictEqual(
        picker.innerClick.hidden,
        false,
        'a click on a group label is inside the menu and must not close it'
    );
    assert.ok(picker.innerClick.unchanged, 'a click on a group label must not change the editor');

    assert.ok(picker.closedByEscape, 'Escape closes the menu');
    assert.ok(picker.rowFocused, 'a menu row should be able to take focus before Escape is pressed');
    assert.strictEqual(
        picker.focusAfterEscape,
        'button',
        'closing the menu from a focused row should hand focus back to the control, not <body>'
    );
    assert.ok(picker.picked.hidden, 'picking a template closes the menu');
    assert.strictEqual(picker.picked.expanded, 'false', 'the closed control reports itself collapsed again');
    assert.strictEqual(picker.picked.buttonText, 'Add Node', 'the closed control names the template that was loaded');
    assert.ok(
        picker.picked.editorValue.includes('mind.addChildNode'),
        `picking a template fills the editor, got ${JSON.stringify(picker.picked.editorValue.slice(0, 60))}`
    );
    assert.strictEqual(picker.selection.picked, 'true', 'the picked row should report itself selected');
    assert.strictEqual(picker.selection.other, 'false', 'a row that was not picked should not report selected');

    // Every template opens with the same comment block the default code has,
    // so a picked template still says what jm / mind / jsMind are.
    assert.ok(
        picker.defaultValue.startsWith(CODE_HEADER + '\n\n'),
        `the default code should open with the header, got ${JSON.stringify(picker.defaultValue.slice(0, 60))}`
    );
    assert.ok(
        picker.picked.editorValue.startsWith(CODE_HEADER + '\n\n'),
        `a template should open with the same header and one blank line, got ${JSON.stringify(picker.picked.editorValue.slice(0, 60))}`
    );

    assert.strictEqual(
        picker.reset.barText,
        'Reset to default',
        'the bar should carry Reset to default as its own button'
    );
    assert.ok(
        picker.reset.barRightOfPicker,
        'Reset should sit beside the picker, to the right of it'
    );
    assert.strictEqual(
        picker.reset.menuActionRows,
        0,
        'the template list should hold nothing but templates: an action row reads as one of them'
    );
    assert.strictEqual(
        picker.reset.menuSeparators,
        0,
        'with the action gone from the list there is nothing left to separate'
    );
});

testWithShot('ui - each View template demonstrates only its own viewport command', async () => {
    const view = await browser.evaluate<ViewTemplates>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const button = document.querySelector('#code-templates-button');
            const menu = document.querySelector('#code-templates-menu');
            const textarea = document.querySelector('#code-editor textarea');
            const original = textarea.value;

            const load = async id => {
                button.click();
                await sleep(50);
                menu.querySelector('[data-template="' + id + '"]').click();
                await sleep(100);
                return textarea.value;
            };

            const pan = await load('pan');
            const zoom = await load('zoom');
            const center = await load('center');
            const buttonText = button.textContent;

            textarea.value = original;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(50);

            return { pan, zoom, center, buttonText };
        })()`,
        true
    );

    assert.ok(
        view.pan.includes('jm.commander.panBy(80, 40)'),
        `the Pan template should call panBy, got ${JSON.stringify(view.pan)}`
    );
    assert.doesNotMatch(
        view.pan,
        /zoomTo|panTo|fitToView|getViewport/,
        'Pan must not warm up the zoom or teach a neighbouring command'
    );

    assert.ok(
        view.zoom.includes('jm.commander.zoomTo(2)'),
        `the Zoom template should call zoomTo, got ${JSON.stringify(view.zoom)}`
    );
    assert.doesNotMatch(
        view.zoom,
        /panBy|panTo|centerOn|fitToView|getViewport/,
        'Zoom must not carry a neighbouring command'
    );

    assert.ok(
        view.center.includes('jm.commander.centerOn(mind.root.id)'),
        `the Center template should call centerOn on the root, got ${JSON.stringify(view.center)}`
    );
    assert.doesNotMatch(
        view.center,
        /zoomTo|panBy|panTo|fitToView|getViewport/,
        'Center must not warm up the zoom or teach a neighbouring command'
    );

    assert.strictEqual(view.buttonText, 'Center', 'the closed control names the last template that was loaded');
});

/** The code each History template puts in the editor after it is picked. */
interface HistoryTemplates {
    enableHistory: string;
    undo: string;
    redo: string;
    consoleAfterPicks: string[];
    nodesBefore: number;
    nodesAfter: number;
}

testWithShot('ui - each History template fills the editor with only its own historyManager call', async () => {
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();

    const history = await browser.evaluate<HistoryTemplates>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const button = document.querySelector('#code-templates-button');
            const menu = document.querySelector('#code-templates-menu');
            const textarea = document.querySelector('#code-editor textarea');
            const original = textarea.value;
            const nodesBefore = mind.root.children.length;

            const load = async id => {
                button.click();
                await sleep(50);
                menu.querySelector('[data-template="' + id + '"]').click();
                await sleep(100);
                return textarea.value;
            };

            const enableHistory = await load('enableHistory');
            const undo = await load('undo');
            const redo = await load('redo');
            const consoleAfterPicks = [...document.querySelectorAll('#console-output .console-line')]
                .map(line => line.textContent);
            const nodesAfter = mind.root.children.length;

            textarea.value = original;
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(50);

            return { enableHistory, undo, redo, consoleAfterPicks, nodesBefore, nodesAfter };
        })()`,
        true
    );

    const calls = ['jm.historyManager.enable()', 'jm.historyManager.undo()', 'jm.historyManager.redo()'];
    const picked: [string, string, number][] = [
        ['Enable History', history.enableHistory, 0],
        ['Undo', history.undo, 1],
        ['Redo', history.redo, 2],
    ];
    for (const [label, code, own] of picked) {
        assert.ok(
            code.includes(calls[own]),
            `the ${label} template should call ${calls[own]}, got ${JSON.stringify(code)}`
        );
        calls.forEach((call, index) => {
            if (index !== own) {
                assert.ok(!code.includes(call), `the ${label} template must not also call ${call}`);
            }
        });
        const method = ['enable', 'undo', 'redo'][own];
        assert.strictEqual(
            code.split('jm.historyManager.' + method + '(').length - 1,
            1,
            `the ${label} template should make its own call exactly once`
        );
    }

    // Picking a template only fills the editor: nothing runs and the map is untouched.
    assert.ok(
        !history.consoleAfterPicks.some(line => /History recording:|Undo:|Redo:/.test(line)),
        'picking a History template must not execute it'
    );
    assert.strictEqual(history.nodesAfter, history.nodesBefore, 'picking a History template must not change the map');
});

/** Runs one template the way a person does: pick it in the menu, then click Execute Code. */
async function runTemplate(id: string): Promise<void> {
    await browser.evaluate(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const button = document.querySelector('#code-templates-button');
            const menu = document.querySelector('#code-templates-menu');
            button.click();
            await sleep(50);
            menu.querySelector('[data-template="${id}"]').click();
            await sleep(100);
            document.querySelector('[data-action="execute-code"]').click();
            await sleep(600);
        })()`,
        true
    );
}

/** Ids of the root's children, in order, from the model. */
async function rootChildIds(): Promise<string[]> {
    return browser.evaluate<string[]>('mind.root.children.map(child => child.id)');
}

/** Ids of the nodes the shadow root currently draws. */
async function drawnNodeIds(): Promise<string[]> {
    return browser.evaluate<string[]>(
        '[...document.getElementById(\'jsmind_container\').shadowRoot.querySelectorAll(\'.jsmind-node\')].map(el => el.getAttribute(\'data-jm-node-id\'))'
    );
}

async function consoleTexts(): Promise<string[]> {
    return (await consoleLines()).map(line => line.text);
}

testWithShot('ui - Enable History, Add Node, Undo and Redo add, remove and restore a root child', async () => {
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground(3);

    await runTemplate('enableHistory');
    assert.ok(
        (await consoleTexts()).some(line => line.includes('History recording: true')),
        'Enable History should report that recording is on'
    );

    const before = await rootChildIds();
    await runTemplate('addNode');
    const added = await rootChildIds();
    assert.strictEqual(added.length, before.length + 1, 'Add Node should add one child under the root');
    const newId = added.find(id => !before.includes(id));
    assert.ok(newId, 'the new child should have an id that was not there before');
    const newIndex = added.indexOf(newId);
    assert.ok((await drawnNodeIds()).includes(newId), 'the new child should be drawn on the map');

    await runTemplate('undo');
    assert.deepStrictEqual(await rootChildIds(), before, 'Undo should remove the child that Add Node added');
    assert.ok(!(await drawnNodeIds()).includes(newId), 'Undo should take the new child off the map');
    assert.ok((await consoleTexts()).some(line => line.includes('Undo: true')), 'Undo should report true');

    await runTemplate('redo');
    const redone = await rootChildIds();
    assert.deepStrictEqual(redone, added, 'Redo should put the root children back as they were after Add Node');
    assert.strictEqual(redone.indexOf(newId), newIndex, 'Redo should put the child back at its original position');
    assert.ok((await drawnNodeIds()).includes(newId), 'Redo should draw the child again');
    assert.ok((await consoleTexts()).some(line => line.includes('Redo: true')), 'Redo should report true');

    // Reset Mind Map creates a new instance, whose recording starts off again.
    await browser.evaluate(
        '(async () => { document.querySelector(\'[data-action="reset-mindmap"]\').click(); await new Promise(resolve => setTimeout(resolve, 300)); })()',
        true
    );
    await waitForPlayground(3);
    const beforeResetAdd = await rootChildIds();
    await runTemplate('addNode');
    const afterResetAdd = await rootChildIds();
    assert.strictEqual(afterResetAdd.length, beforeResetAdd.length + 1, 'Add Node should add a child after the reset');
    const resetNewId = afterResetAdd.find(id => !beforeResetAdd.includes(id));
    assert.ok(resetNewId, 'the child added after the reset should be identifiable');

    const consoleBeforeResetUndo = (await consoleTexts()).length;
    await runTemplate('undo');
    const resetUndoLines = (await consoleTexts()).slice(consoleBeforeResetUndo);
    assert.ok(
        resetUndoLines.some(line => line.includes('Undo: false')),
        `after Reset Mind Map, Undo should report false, got ${JSON.stringify(resetUndoLines)}`
    );
    assert.ok(
        !resetUndoLines.some(line => line.includes('Undo: true')),
        'after Reset Mind Map, Undo must not report true'
    );
    assert.deepStrictEqual(await rootChildIds(), afterResetAdd, 'after Reset Mind Map, Undo should leave the new child');
    assert.ok((await drawnNodeIds()).includes(resetNewId), 'after Reset Mind Map, the new child should stay drawn');
});

testWithShot('ui - without Enable History, Undo reports false and keeps the added child', async () => {
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground(3);

    const before = await rootChildIds();
    await runTemplate('addNode');
    const added = await rootChildIds();
    assert.strictEqual(added.length, before.length + 1, 'Add Node should add one child under the root');
    const newId = added.find(id => !before.includes(id));
    assert.ok(newId, 'the new child should have an id that was not there before');

    await runTemplate('undo');
    assert.ok(
        (await consoleTexts()).some(line => line.includes('Undo: false')),
        'Undo should report false while recording is off'
    );
    assert.deepStrictEqual(await rootChildIds(), added, 'Undo should leave the added child while recording is off');
    assert.ok((await drawnNodeIds()).includes(newId), 'the added child should stay drawn while recording is off');

    // Leave a fresh page for the tests that follow.
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground(3);
});

testWithShot('ui - playground node clicks update the info bar under a shadow root, and a blank click clears it', async () => {
    const setup = await clickSetup();

    assert.ok(setup.hasShadowRoot, 'the playground must render nodes inside a shadow root');
    assert.ok(setup.node, 'the playground should have a clickable node');
    assert.ok(setup.node.id, 'the clicked node should have a data-jm-node-id');
    assert.ok(setup.blank, 'the playground should have a blank point inside the container');
    assert.strictEqual(setup.nodeCount, 3, 'the initial map should have exactly three nodes');
    assert.strictEqual(setup.innerCount, 1, 'the initial map should have a single inner container');

    const initial = await infoBar();
    assert.strictEqual(initial.nodeId, '-', 'info bar Node ID should start empty');
    assert.strictEqual(initial.content, '-', 'info bar Node Content should start empty');

    const beforeClick = await consoleLines();
    await browser.clickAt(setup.node.x, setup.node.y);
    await browser.settle();

    const selected = await infoBar();
    assert.notStrictEqual(selected.nodeId, '-', 'Node ID should no longer be a dash');
    assert.strictEqual(selected.nodeId, setup.node.id, 'Node ID should match the clicked node');
    assert.notStrictEqual(selected.content, '-', 'Node Content should no longer be a dash');
    assert.strictEqual(selected.content, setup.node.content, 'Node Content should match the clicked node');

    const afterClick = await consoleLines();
    const newLines = afterClick.slice(beforeClick.length);
    assertNoNodeNotFoundWarning(afterClick, 'clicking an existing node on the initial map');
    assert.ok(
        newLines.some(line => line.type === 'log' && line.text.includes('Clicked node:') && line.text.includes(setup.node.id)),
        'clicking a node should log the clicked id'
    );
    assert.ok(
        newLines.some(line => line.type === 'log' && line.text.includes('Node info:')),
        'clicking a node should log the node content from the current mind'
    );

    await browser.clickAt(setup.blank.x, setup.blank.y);
    await browser.settle();

    const cleared = await infoBar();
    assert.strictEqual(cleared.nodeId, '-', 'clicking blank space should clear Node ID');
    assert.strictEqual(cleared.content, '-', 'clicking blank space should clear Node Content');
});

testWithShot('ui - playground reset then a node click does not warn Node not found', async () => {
    const beforeReset = await clickSetup();
    assert.ok(beforeReset.node, 'the playground should have a clickable node before reset');

    await browser.evaluate('(async () => { await window.Playground.resetMindMap(); })()', true);
    await waitForPlayground(3);

    const setup = await clickSetup();
    assert.ok(setup.hasShadowRoot, 'reset must still render nodes inside a shadow root');
    assert.ok(setup.node, 'the playground should have a clickable node after reset');
    assert.ok(setup.node.id, 'the clicked node should have a data-jm-node-id after reset');
    assert.strictEqual(setup.nodeCount, 3, 'reset must not leave nodes from the previous map in the shadow root');
    assert.strictEqual(setup.innerCount, 1, 'reset must not stack inner containers');
    assert.notStrictEqual(
        setup.node.id,
        beforeReset.node.id,
        'reset should create a new map with new node ids'
    );

    const beforeClick = await consoleLines();
    await browser.clickAt(setup.node.x, setup.node.y);
    await browser.settle();

    const selected = await infoBar();
    assert.strictEqual(selected.nodeId, setup.node.id, 'after reset, Node ID should match the clicked node');
    assert.strictEqual(selected.content, setup.node.content, 'after reset, Node Content should match the clicked node');

    const afterClick = await consoleLines();
    const newLines = afterClick.slice(beforeClick.length);
    assertNoNodeNotFoundWarning(afterClick, 'clicking an existing node after reset');
    const clickedLogs = newLines.filter(line => line.type === 'log' && line.text.includes('Clicked node:'));
    assert.strictEqual(
        clickedLogs.length,
        1,
        `reset should not stack click listeners; got ${clickedLogs.length} "Clicked node" logs: ${
            clickedLogs.map(line => line.text).join(' | ')
        }`
    );
});

testWithShot('ui - playground opens in viewport mode and the init code does not ask for native', async () => {
    const state = await browser.evaluate<{ mode: string; initText: string }>(`({
        mode: window.jm.commander.getViewport().mode,
        initText: document.querySelector('#init-code-editor code').textContent,
    })`);
    assert.strictEqual(state.mode, 'viewport', 'the playground should use the library default viewport mode');
    assert.ok(
        !state.initText.includes('viewportMode: \'native\''),
        'the initialization code must not pass viewportMode: native'
    );
});

testWithShot('ui - playground wheel zoom changes the viewport scale', async () => {
    const before = await browser.evaluate<{ scale: number; x: number; y: number }>(`(() => {
        const box = document.getElementById('jsmind_container').getBoundingClientRect();
        return {
            scale: window.jm.commander.getViewport().scale,
            x: box.left + box.width / 2,
            y: box.top + box.height / 2,
        };
    })()`);
    await browser.wheelAt(before.x, before.y, -160);
    await browser.settle();
    const after = await browser.evaluate<{ scale: number }>('window.jm.commander.getViewport()');
    assert.notStrictEqual(
        after.scale,
        before.scale,
        `wheel zoom should change the scale, still ${before.scale}`
    );
});

testWithShot('ui - playground drag pans the map once it can pan', async () => {
    const box = await browser.evaluate<{ x: number; y: number; canPan: boolean }>(`(() => {
        const commands = window.jm.commander;
        if (!commands.getViewport().canPan) {
            commands.zoomTo(2);
        }
        const area = document.getElementById('jsmind_container').getBoundingClientRect();
        return {
            x: area.left + area.width / 2,
            y: area.top + area.height / 2,
            canPan: commands.getViewport().canPan,
        };
    })()`);
    assert.ok(box.canPan, 'zoom-to-2 should leave a map that can pan');

    const travel = { dx: 80, dy: 40 };
    const before = await browser.evaluate<{ x: number; y: number; scale: number }>(
        'window.jm.commander.getViewport()'
    );
    await browser.dragBy({ x: box.x, y: box.y }, travel.dx, travel.dy);
    let after = await browser.evaluate<{ x: number; y: number; scale: number }>(
        'window.jm.commander.getViewport()'
    );
    let sign = 1;
    if (after.x === before.x && after.y === before.y) {
        // Already against an edge: drag the other way so the origin can move.
        sign = -1;
        await browser.dragBy({ x: box.x, y: box.y }, -travel.dx, -travel.dy);
        after = await browser.evaluate<{ x: number; y: number; scale: number }>(
            'window.jm.commander.getViewport()'
        );
    }
    const movedX = after.x !== before.x;
    const movedY = after.y !== before.y;
    assert.ok(
        movedX || movedY,
        'dragging after canPan should move the viewport origin'
    );
    // The map follows the pointer, so the origin moves opposite the travel.
    // A small map may only have room on one axis; the clamped axis may stay put.
    if (movedX) {
        assert.ok(
            sign * (before.x - after.x) > 0,
            `origin x should move opposite the pointer; went from ${before.x} to ${after.x}`
        );
    }
    if (movedY) {
        assert.ok(
            sign * (before.y - after.y) > 0,
            `origin y should move opposite the pointer; went from ${before.y} to ${after.y}`
        );
    }
});

testWithShot('ui - playground double-click fits the map the way fitToView shrink does', async () => {
    await browser.evaluate('window.jm.commander.zoomTo(2)');
    await browser.settle();
    const zoomed = await browser.evaluate<{ scale: number; canPan: boolean }>(
        'window.jm.commander.getViewport()'
    );
    assert.ok(zoomed.scale > 1 || zoomed.canPan, 'the map should be zoomed in before the double-click');

    const point = await browser.backgroundPoint('jsmind_container');
    await browser.doubleClickAt(point.x, point.y);
    const afterClick = await browser.evaluate<{ x: number; y: number; scale: number }>(
        '({ x: window.jm.commander.getViewport().x, y: window.jm.commander.getViewport().y, scale: window.jm.commander.getViewport().scale })'
    );
    await browser.evaluate('window.jm.commander.fitToView(\'shrink\')');
    await browser.settle();
    const fitted = await browser.evaluate<{ x: number; y: number; scale: number }>(
        '({ x: window.jm.commander.getViewport().x, y: window.jm.commander.getViewport().y, scale: window.jm.commander.getViewport().scale })'
    );
    assert.strictEqual(
        afterClick.scale,
        fitted.scale,
        'double-click should leave the same scale as fitToView shrink'
    );
    assert.strictEqual(
        afterClick.x,
        fitted.x,
        'double-click should leave the same origin x as fitToView shrink'
    );
    assert.strictEqual(
        afterClick.y,
        fitted.y,
        'double-click should leave the same origin y as fitToView shrink'
    );
});

testWithShot('ui - the init checkboxes follow the URL and the panel names the tone', async () => {
    const read = (): Promise<InitPanelState> =>
        browser.evaluate<InitPanelState>(`(() => {
            const code = document.querySelector('#init-code-editor code');
            const toneBox = document.getElementById('option-tone');
            const gesturesBox = document.getElementById('option-gestures');
            const dragBox = document.getElementById('option-drag');
            return {
                present: Boolean(code && toneBox && gesturesBox && dragBox),
                tone: Boolean(toneBox && toneBox.checked),
                gestures: Boolean(gesturesBox && gesturesBox.checked),
                drag: Boolean(dragBox && dragBox.checked),
                initText: code ? code.textContent : '',
                liveTone: window.mind ? window.mind.style.defaultTone : null,
                mind: Boolean(window.mind && window.mind.root),
            };
        })()`);

    // Three zeros: every box off, and the panel must not name a tone it is not
    // applying.
    await browser.navigate(`${server.origin}/example/playground.html?tone=0&gestures=0&drag=0`);
    await waitForPlayground();
    const off = await read();
    assert.ok(off.present, 'the initialization panel should render its three option boxes');
    assert.deepStrictEqual(
        [off.tone, off.gestures, off.drag],
        [false, false, false],
        'three zeros in the address should leave all three boxes unticked'
    );
    assert.ok(off.mind, 'the page should still build its map with every option off');
    assert.doesNotMatch(off.initText, /defaultTone/, 'with Random tone off the panel must not name a tone');
    assert.match(
        off.initText,
        /groups: \['browse'\]/,
        `the panel should show the groups it actually bound, got ${JSON.stringify(off.initText)}`
    );

    // No parameters: the two defaults that are on stay on, drag stays off.
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();
    const defaults = await read();
    assert.deepStrictEqual(
        [defaults.tone, defaults.gestures, defaults.drag],
        [true, true, false],
        'the default state is tone on, gestures on, drag off'
    );
    const named = defaults.initText.match(/mind\.style\.defaultTone = '([a-z]+)';/);
    assert.ok(
        named,
        `the panel should name the default tone it applied, got ${JSON.stringify(defaults.initText)}`
    );
    const toneInPanel = named ? named[1] : null;
    assert.strictEqual(
        toneInPanel,
        defaults.liveTone,
        'the tone printed in the panel must be the tone the live map uses'
    );
    assert.match(
        defaults.initText,
        /groups: \['viewport','browse'\]/,
        `the panel should show viewport and browse, got ${JSON.stringify(defaults.initText)}`
    );

    // An unreadable value keeps the default instead of throwing.
    await browser.navigate(`${server.origin}/example/playground.html?tone=abc`);
    await waitForPlayground();
    const invalid = await read();
    assert.deepStrictEqual(
        [invalid.tone, invalid.gestures, invalid.drag],
        [true, true, false],
        'an unreadable ?tone= value should fall back to the default state'
    );
    assert.ok(invalid.mind, 'an unreadable parameter must not stop the page from initializing');
    assert.match(invalid.initText, /defaultTone/, 'the default tone is still on, so the panel still names it');
});

testWithShot('ui - unchecking gestures stops zoom and pan without reloading', async () => {
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();

    const centre = await browser.evaluate<Point>(`(() => {
        const box = document.getElementById('jsmind_container').getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`);

    // Zoom in first. At scale 1 a pan is clamped away, so "the origin did not
    // move" would be true whether or not the gesture was unbound.
    await browser.evaluate('window.jm.commander.zoomTo(2.5)');
    await browser.settle();
    const zoomed = await browser.evaluate<{ scale: number }>('window.jm.commander.getViewport()');
    assert.ok(zoomed.scale > 2, `the map should be zoomed in before the check, got ${zoomed.scale}`);

    await browser.evaluate('document.getElementById(\'option-gestures\').click()');
    await browser.settle();
    const beforeOff = await browser.evaluate<{ x: number; y: number; scale: number }>(
        'window.jm.commander.getViewport()'
    );

    await browser.wheelAt(centre.x, centre.y, -160);
    await browser.settle();
    const afterWheelOff = await browser.evaluate<{ scale: number }>('window.jm.commander.getViewport()');
    assert.strictEqual(
        afterWheelOff.scale,
        beforeOff.scale,
        'wheel zoom must stop once Mouse gestures is unchecked'
    );

    const blankOff = await browser.backgroundPoint('jsmind_container');
    await browser.dragBy(blankOff, 90, 50);
    const afterDragOff = await browser.evaluate<{ x: number; y: number }>('window.jm.commander.getViewport()');
    assert.deepStrictEqual(
        [afterDragOff.x, afterDragOff.y],
        [beforeOff.x, beforeOff.y],
        'a drag on the background must not pan while Mouse gestures is unchecked'
    );

    // Re-ticking the box brings the same gestures back, without a reload.
    await browser.evaluate('document.getElementById(\'option-gestures\').click()');
    await browser.settle();
    const beforeOn = await browser.evaluate<{ x: number; y: number; scale: number }>(
        'window.jm.commander.getViewport()'
    );

    await browser.wheelAt(centre.x, centre.y, 160);
    await browser.settle();
    const afterWheelOn = await browser.evaluate<{ scale: number }>('window.jm.commander.getViewport()');
    assert.notStrictEqual(
        afterWheelOn.scale,
        beforeOn.scale,
        `re-checking Mouse gestures should bring wheel zoom back, still ${beforeOn.scale}`
    );

    // Pan from a known pannable scale, so the check cannot pass by being
    // against an edge.
    await browser.evaluate('window.jm.commander.zoomTo(2.5)');
    await browser.settle();
    const beforePan = await browser.evaluate<{ x: number; y: number }>('window.jm.commander.getViewport()');
    const blankOn = await browser.backgroundPoint('jsmind_container');
    await browser.dragBy(blankOn, 90, 50);
    const afterPan = await browser.evaluate<{ x: number; y: number }>('window.jm.commander.getViewport()');
    assert.ok(
        afterPan.x !== beforePan.x || afterPan.y !== beforePan.y,
        `dragging the background should pan again once gestures are back; it stayed at ${beforePan.x}/${beforePan.y}`
    );
});

testWithShot('ui - checking drag moves a node instead of panning', async () => {
    await browser.navigate(`${server.origin}/example/playground.html?drag=1`);
    await waitForPlayground();

    const dragNode = async (fromLabel: string, toLabel: string): Promise<NodeDragResult> => {
        const setup = await browser.evaluate<NodeDragSetup>(`(() => {
            const root = document.getElementById('jsmind_container').shadowRoot;
            const nodes = root ? [...root.querySelectorAll('.jsmind-node')] : [];
            const find = label => nodes.find(el => el.textContent.trim() === label);
            const from = find(${JSON.stringify(fromLabel)});
            const to = find(${JSON.stringify(toLabel)});
            const centre = el => {
                const box = el.getBoundingClientRect();
                return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            };
            return {
                nodeId: from ? from.getAttribute('data-jm-node-id') : null,
                siblingId: to ? to.getAttribute('data-jm-node-id') : null,
                rootId: window.mind.root.id,
                from: from ? centre(from) : null,
                to: to ? centre(to) : null,
                scale: window.jm.commander.getViewport().scale,
            };
        })()`);
        assert.ok(setup && setup.nodeId && setup.siblingId, `both nodes should be rendered: ${fromLabel} and ${toLabel}`);
        await browser.dragBy(setup.from, setup.to.x - setup.from.x, setup.to.y - setup.from.y);
        const after = await browser.evaluate<{ parentId: string | null; scale: number }>(`(() => {
            const node = window.mind.findNodeById(${JSON.stringify(setup.nodeId)});
            return {
                parentId: node && node.parent ? node.parent.id : null,
                scale: window.jm.commander.getViewport().scale,
            };
        })()`);
        return {
            parentId: after.parentId,
            siblingId: setup.siblingId,
            rootId: setup.rootId,
            scaleBefore: setup.scale,
            scaleAfter: after.scale,
        };
    };

    const reparented = await dragNode('Node 1', 'Node 2');
    assert.strictEqual(
        reparented.parentId,
        reparented.siblingId,
        'dropping Node 1 on Node 2 should reparent it under Node 2'
    );
    assert.strictEqual(
        reparented.scaleAfter,
        reparented.scaleBefore,
        'moving a node must not zoom the map'
    );

    await browser.evaluate('document.getElementById(\'option-drag\').click()');
    await browser.settle();
    const dragChecked = await browser.evaluate<boolean>('document.getElementById(\'option-drag\').checked');
    assert.strictEqual(dragChecked, false, 'the Drag nodes box should be unticked');

    // Node 2 is still under the root, so the same kind of gesture with drag off
    // either pans the map or leaves the tree alone — it never reparents. Origin
    // is not asserted here: a reparent re-lays-out the map, so it moves either
    // way.
    const panned = await dragNode('Node 2', 'Node 1');
    assert.strictEqual(
        panned.parentId,
        panned.rootId,
        'with Drag nodes off the drag must not reparent the node'
    );
});

testWithShot('ui - the editor restores typed code after a reload, and Reset to default clears it', async () => {
    const url = `${server.origin}/example/playground.html`;

    // Start from a clean slot: an earlier case may have left something in the
    // editor, and this case is about the restore, not about the leftovers.
    await browser.navigate(url);
    await waitForPlayground();
    await browser.evaluate(`localStorage.removeItem('${EDITOR_STORAGE_KEY}')`);
    await browser.navigate(url);
    await waitForPlayground();

    const defaultCode = await browser.evaluate<string>(
        'document.querySelector(\'#code-editor textarea\').value'
    );
    assert.ok(defaultCode.length > 0, 'a fresh editor should start from the default code');

    const typed = 'console.log(\'restore probe\', Boolean(mind && mind.root));\n// typed into the editor, restored after a reload';
    await browser.evaluate(`(() => {
        const textarea = document.querySelector('#code-editor textarea');
        textarea.value = ${JSON.stringify(typed)};
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        return textarea.value;
    })()`);
    // The save is debounced, so wait past the delay rather than racing it.
    await browser.evaluate('new Promise(resolve => setTimeout(resolve, 700))', true);

    await browser.navigate(url);
    await waitForPlayground();

    const restored = await browser.evaluate<string>(
        'document.querySelector(\'#code-editor textarea\').value'
    );
    assert.strictEqual(restored, typed, 'a reload should restore what was typed');

    const lines = await consoleLines();
    assert.strictEqual(
        lines.filter(line => line.text.includes('restore probe')).length,
        0,
        'the restored code is filled into the editor, never executed'
    );

    const reset = await browser.evaluate<EditorResetState>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const picker = document.querySelector('#code-templates-button');
            const menu = document.querySelector('#code-templates-menu');
            picker.click();
            await sleep(80);
            // Reset is not in the list any more: it is the bar button beside it.
            const rowInMenu = document.querySelector('#code-templates-menu [data-reset]');
            const resetButton = document.querySelector('#code-templates-reset');
            if (!resetButton) {
                return {
                    value: '',
                    stored: 'no button',
                    buttonText: picker.textContent,
                    resetButtonFound: false,
                    resetRowInMenu: Boolean(rowInMenu),
                    menuClosed: menu.hidden,
                };
            }
            resetButton.click();
            await sleep(120);
            return {
                value: document.querySelector('#code-editor textarea').value,
                stored: localStorage.getItem('${EDITOR_STORAGE_KEY}'),
                buttonText: picker.textContent,
                resetButtonFound: true,
                resetRowInMenu: Boolean(rowInMenu),
                menuClosed: menu.hidden,
            };
        })()`,
        true
    );

    assert.ok(reset.resetButtonFound, 'the templates bar should carry a Reset to default button');
    assert.strictEqual(reset.resetRowInMenu, false, 'Reset must not be a row of the template list as well');
    assert.ok(reset.menuClosed, 'Reset should close the picker it sits beside');
    assert.strictEqual(reset.value, defaultCode, 'Reset to default should refill the editor with the default code');
    assert.strictEqual(reset.stored, null, 'Reset to default should forget the stored copy');
    assert.strictEqual(reset.buttonText, 'Choose…', 'Reset to default should put the control back to its placeholder');

    await browser.navigate(url);
    await waitForPlayground();
    const afterReload = await browser.evaluate<string>(
        'document.querySelector(\'#code-editor textarea\').value'
    );
    assert.strictEqual(afterReload, defaultCode, 'after Reset a reload still shows the default code');
});

testWithShot('ui - with the CDN blocked the editor still reads and still executes', async () => {
    // Prism is fetched from a CDN, so this is the fallback the page promises:
    // losing the CDN costs the colours and nothing else. It reloads the page
    // with that host blocked, which is why it is the last test in the file —
    // the map it builds and the history it leaves behind are not reused.
    await browser.send('Network.enable');
    await browser.send('Network.setBlockedURLs', { urls: ['*jsdelivr.net*'] });
    await browser.navigate(`${server.origin}/example/playground.html`);
    await waitForPlayground();

    const view = await browser.evaluate<OfflineEditor>(
        `(async () => {
            const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
            const textarea = document.querySelector('#code-editor textarea');
            const pre = document.querySelector('#code-editor pre.editor-highlight');
            const code = document.getElementById('editor-highlight-code');
            if (!textarea || !pre || !code) {
                return { present: false };
            }

            textarea.value = "console.log('offline probe', Boolean(mind && mind.root));";
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(100);
            const typed = {
                highlightText: code.textContent,
                value: textarea.value,
                tokens: code.querySelectorAll('.token').length,
                textareaScrollHeight: textarea.scrollHeight,
                highlightScrollHeight: pre.scrollHeight,
                textareaClientWidth: textarea.clientWidth,
                highlightClientWidth: pre.clientWidth,
            };

            document.querySelector('[data-action="execute-code"]').click();
            await sleep(1500);
            const logs = [...document.querySelectorAll('#console-output .console-line')]
                .map(line => line.textContent);

            return {
                present: true,
                prismLoaded: Boolean(window.Prism),
                fontSize: getComputedStyle(pre).fontSize,
                typed,
                executed: logs.some(line => line.includes('offline probe true')),
                completed: logs.some(line => line.includes('Code execution completed')),
            };
        })()`,
        true
    );

    assert.ok(view.present, 'the editor should exist without the CDN');
    assert.strictEqual(view.prismLoaded, false, 'the test should have blocked Prism, otherwise it proves nothing');
    assert.strictEqual(view.fontSize, '12px', 'the fallback copy keeps the editor type size');
    assert.strictEqual(view.typed.tokens, 0, 'without Prism the copy is plain text');
    assert.strictEqual(
        view.typed.highlightText,
        view.typed.value,
        'the plain-text copy still shows exactly what the textarea holds'
    );
    assert.strictEqual(
        view.typed.highlightScrollHeight,
        view.typed.textareaScrollHeight,
        'the fallback layers still lay out the same number of lines'
    );
    assert.ok(view.executed, 'Execute Code must still run while the CDN is unreachable');
    assert.ok(view.completed, 'the run should finish, not fail on the missing highlighter');
});
