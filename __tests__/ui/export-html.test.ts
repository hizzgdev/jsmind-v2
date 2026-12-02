/**
 * @fileoverview End-to-end `jsmind export html` against a real browser.
 *
 * The page is the product: a reader double-clicks it on a machine that may have
 * no network at all. So this suite drives the built CLI, opens the file it
 * wrote over `file://` — no server, no build, nothing to fetch — and asks the
 * rendered document how many nodes it shows and how big they are. A page that
 * only *looks* right in the source would pass every other check.
 *
 * The second case is the one the design decision is about: a map larger than
 * the window opens at the size its text was written for, cropped by the window
 * like any canvas, and the page itself never grows a scrollbar to reach the
 * rest - the map's own viewport moves instead. Fitting the whole map is a
 * command, not a default: a double-click is what asks for it, and that is what
 * the same case measures next.
 *
 * It drives `dist/cli.js`, so it needs a build and a Chromium binary.
 */

import type { TestContext } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { testWithShot, withHarness, type BrowserHarness } from './helpers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '../..');
const CLI = join(REPO_ROOT, 'dist/cli.js');

/**
 * How hard one pixel of wheel scroll zooms the shell's map.
 *
 * @remarks
 * `jsmind/interact` holds the same number as `ZOOM_PER_WHEEL_PIXEL`. A test
 * that asks for a particular factor has to speak the module's units, and this
 * is the one place the two numbers are compared: if the constant changes, the
 * factor assertions below move with it.
 */
const ZOOM_PER_WHEEL_PIXEL = 0.0015;

/** One node in a fixture document. */
interface FixtureNode {
    id: string;
    content: { type: string; value: string };
    parent: string | null;
    children: string[];
    folded: boolean;
    side: number;
    data: Record<string, unknown>;
}

/**
 * Builds a fixture document.
 *
 * @param nodes - Nodes keyed by id.
 * @param root - Id of the root node.
 * @param name - Value of `meta.name`.
 * @returns The document, ready to be written as JSON.
 */
function document(nodes: Record<string, FixtureNode>, root: string, name: string): unknown {
    return {
        format: 'jsmind_v2',
        meta: { name, author: 'tests', version: '1.0' },
        root,
        nodes,
        edges: {},
    };
}

/** A five-node map. */
function smallMap(): unknown {
    const node = (id: string, value: string, parent: string | null, children: string[]): FixtureNode => ({
        id,
        content: { type: 'text', value },
        parent,
        children,
        folded: false,
        side: parent === null ? 0 : 1,
        data: {},
    });
    return document(
        {
            root: node('root', 'Offline root', null, ['a', 'b', 'c']),
            a: node('a', 'First', 'root', []),
            b: node('b', 'Second', 'root', []),
            c: node('c', 'Third', 'root', ['c1']),
            c1: node('c1', 'Fourth', 'c', []),
        },
        'root',
        'Small offline map'
    );
}

/**
 * A map bigger than any window: eight branches of eight nodes, plus a six-level
 * chain, so it overflows both axes.
 *
 * @returns The document and the number of nodes it contains.
 */
function bigMap(): { document: unknown; nodeCount: number } {
    const nodes: Record<string, FixtureNode> = {};
    const branches: string[] = [];
    const side = (index: number): number => (index % 2 === 0 ? 1 : -1);

    for (let branch = 0; branch < 8; branch += 1) {
        const id = `c${branch}`;
        const leaves: string[] = [];
        for (let leaf = 0; leaf < 8; leaf += 1) {
            const leafId = `${id}_${leaf}`;
            leaves.push(leafId);
            nodes[leafId] = {
                id: leafId,
                content: { type: 'text', value: `分支 ${branch}.${leaf} 的说明文字` },
                parent: id,
                children: [],
                folded: false,
                side: side(branch),
                data: {},
            };
        }
        branches.push(id);
        nodes[id] = {
            id,
            content: { type: 'text', value: `主题 ${branch}` },
            parent: 'root',
            children: leaves,
            folded: false,
            side: side(branch),
            data: {},
        };
    }

    for (let depth = 0; depth < 6; depth += 1) {
        const id = `chain${depth}`;
        nodes[id] = {
            id,
            content: { type: 'text', value: `链路第 ${depth} 层` },
            parent: depth === 0 ? 'root' : `chain${depth - 1}`,
            children: [],
            folded: false,
            side: 1,
            data: {},
        };
        if (depth > 0) {
            nodes[`chain${depth - 1}`]!.children.push(id);
        }
    }
    branches.push('chain0');
    nodes.root = {
        id: 'root',
        content: { type: 'text', value: '大图' },
        parent: null,
        children: branches,
        folded: false,
        side: 0,
        data: {},
    };

    return { document: document(nodes, 'root', 'Big offline map'), nodeCount: Object.keys(nodes).length };
}

/**
 * Runs the built CLI as a real child process.
 *
 * @param args - Arguments after the program name.
 * @param env - Extra environment for the child.
 * @returns Exit code and what was written to both streams.
 */
function runCli(args: string[], env: NodeJS.ProcessEnv = {}): {
    code: number;
    stdout: string;
    stderr: string;
} {
    const result = spawnSync(process.execPath, [CLI, ...args], {
        encoding: 'utf8',
        timeout: 60_000,
        env: { ...process.env, ...env },
    });
    return { code: result.status ?? -1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

/**
 * Writes one fixture and exports it.
 *
 * @param data - Document to write.
 * @param body - What to do with the paths once the export succeeded.
 * @param env - Extra environment for the CLI.
 */
async function withExportedPage(
    data: unknown,
    body: (paths: { dir: string; output: string }) => Promise<void>,
    env: NodeJS.ProcessEnv = {}
): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'jsmind-export-html-ui-'));
    const file = join(dir, 'map.json');
    const output = join(dir, 'page.html');
    writeFileSync(file, JSON.stringify(data), 'utf8');

    try {
        const run = runCli(['export', 'html', file, output, '--json'], env);
        assert.strictEqual(run.code, 0, run.stderr);
        assert.deepStrictEqual(JSON.parse(run.stdout), { file, output });
        await body({ dir, output });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

testWithShot('ui - export html writes one page that renders over file:// with no browser of its own', async () => {
    // CHROME_PATH pointed at nothing proves the point of the kind: an image
    // export would fail on that setting, this one must not look for a browser.
    await withExportedPage(
        smallMap(),
        async ({ dir, output }) => {
            assert.deepStrictEqual(readdirSync(dir).sort(), ['map.json', 'page.html'], 'no companion files');
            assert.doesNotMatch(readFileSync(output, 'utf8'), /\s(?:src|href)\s*=\s*["']/);

            await withHarness(async harness => {
                await harness.setViewport(1200, 800);
                await harness.navigate(pathToFileURL(output).href);

                const rendered = await harness.evaluate<{
                    title: string;
                    nodes: number;
                    size: [number, number];
                    errorShown: boolean;
                }>(`(() => {
                    const host = document.getElementById('jsmind');
                    const root = host.shadowRoot;
                    const nodes = [...root.querySelectorAll('.jsmind-node')];
                    const box = nodes[0].getBoundingClientRect();
                    const error = document.getElementById('jsmind-error');
                    return {
                        title: document.title,
                        nodes: nodes.length,
                        size: [Math.round(box.width), Math.round(box.height)],
                        errorShown: error !== null && !error.hidden,
                    };
                })()`);

                assert.strictEqual(rendered.title, 'Small offline map');
                assert.strictEqual(rendered.nodes, 5, 'every node in the document is rendered');
                assert.ok(rendered.size[0] > 0 && rendered.size[1] > 0, 'nodes are laid out, not collapsed');
                assert.strictEqual(rendered.errorShown, false, 'the page reports no failure');
            });
        },
        { CHROME_PATH: '/nonexistent/chromium' }
    );
});

/**
 * Reads every rendered node's painted box, in viewport pixels.
 *
 * @remarks
 * Viewport coordinates rather than box-relative ones on purpose: a wheel event
 * is dispatched in viewport coordinates, so this is the space the anchor
 * assertion lives in.
 *
 * @param harness - Browser to read from.
 * @returns One box per rendered node.
 */
async function paintedNodes(harness: BrowserHarness): Promise<
    { left: number; top: number; right: number; bottom: number; width: number; height: number }[]
> {
    return await harness.evaluate(
        `[...document.getElementById('jsmind').shadowRoot.querySelectorAll('.jsmind-node')].map(el => {
            const rect = el.getBoundingClientRect();
            return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
        })`
    );
}

/**
 * Reads the touch behaviour attach() has put on the map's host.
 *
 * @remarks
 * What the browser will let a finger do on the map: `none` means a drag or a
 * pinch is the map's, `auto` means those gestures are the page's. Reading it
 * through `getComputedStyle` rather than the inline value keeps the assertion
 * about the behaviour a device sees, and it is the only state that decides
 * this - `preventDefault` on the press cannot stop a touch pan.
 *
 * @param harness - Browser to read from.
 * @returns The computed `touch-action` of the host element.
 */
async function touchActionOf(harness: BrowserHarness): Promise<string> {
    return await harness.evaluate<string>('getComputedStyle(document.getElementById(\'jsmind\')).touchAction');
}

testWithShot('ui - the wheel zooms about the pointer on an exported page', async () => {
    const { document: data } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            const opened = await paintedNodes(harness);
            const centres = opened.map(node => ({
                x: node.left + node.width / 2,
                y: (node.top + node.bottom) / 2,
            }));
            const onScreen = (point: { x: number; y: number }): boolean =>
                point.x > 50 && point.x < 1150 && point.y > 50 && point.y < 750;
            const distanceFromMiddle = (point: { x: number; y: number }): number =>
                Math.hypot(point.x - 600, point.y - 400);

            // Aim at the node furthest from the middle of the window. A zoom
            // anchored anywhere else - or one that ignored the pointer - moves
            // that node instead of holding it, and a node near the middle would
            // hardly move even under a wrong anchor, so the choice is the test.
            //
            // A node centre is only a point the reader can aim at when the map
            // is what sits there: the page's own chrome - the toolbar and the
            // note that tells the reader where the skill comes from - keeps the
            // wheel for itself, so a centre under one of them would measure an
            // element that is not the map. `elementFromPoint` answers with the
            // map's host for anything inside its shadow tree, which is exactly
            // the points a wheel turns into a zoom.
            const overMap = await harness.evaluate<boolean[]>(
                `${JSON.stringify(centres)}.map(point => document.elementFromPoint(point.x, point.y)?.id === 'jsmind')`
            );
            let aimIndex = -1;
            for (const [index, point] of centres.entries()) {
                if (!onScreen(point) || !overMap[index]) {
                    continue;
                }
                if (aimIndex < 0 || distanceFromMiddle(point) > distanceFromMiddle(centres[aimIndex]!)) {
                    aimIndex = index;
                }
            }
            assert.notStrictEqual(aimIndex, -1, 'some node centre should be on screen and on the map to aim at');
            const aim = centres[aimIndex]!;
            assert.ok(
                distanceFromMiddle(aim) > 150,
                `the aim point should be well off the middle of the window: ${distanceFromMiddle(aim).toFixed(0)}px`
            );

            const scrollBefore = await harness.evaluate<[number, number]>('[window.scrollX, window.scrollY]');

            // One upward notch: the map gets bigger, and the point under the
            // pointer stays under it.
            await harness.wheelAt(aim.x, aim.y, -400);
            await harness.settle();

            const zoomed = await paintedNodes(harness);
            const scale = zoomed[aimIndex]!.width / opened[aimIndex]!.width;
            assert.ok(scale > 1.5, `one long wheel notch should zoom in well past 1.5x, got ${scale.toFixed(2)}`);

            const pinned = zoomed[aimIndex]!;
            const pinnedCentre = {
                x: pinned.left + pinned.width / 2,
                y: (pinned.top + pinned.bottom) / 2,
            };
            assert.ok(
                Math.abs(pinnedCentre.x - aim.x) < 2 && Math.abs(pinnedCentre.y - aim.y) < 2,
                `the node under the pointer should stay under it: ${aim.x.toFixed(1)}/${aim.y.toFixed(1)} -> ` +
                    `${pinnedCentre.x.toFixed(1)}/${pinnedCentre.y.toFixed(1)}`
            );

            // The wheel belongs to the map: the page around it is not scrolled
            // by the same gesture.
            const scrollAfter = await harness.evaluate<[number, number]>('[window.scrollX, window.scrollY]');
            assert.deepStrictEqual(scrollAfter, scrollBefore, 'zooming should not scroll the page');
        });
    });
});

/**
 * Parses the translate and scale a viewport transform carries.
 *
 * @remarks
 * The origin is `-translate / scale`, so reading it this way is how a test can
 * talk about where the view is looking without the page exposing its instance.
 *
 * @param transform - Value of the inner box's `transform` property.
 * @returns The translate in screen pixels and the scale it is paired with.
 */
function translateOf(transform: string): { x: number; y: number; scale: number } {
    const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(transform);
    assert.ok(match, `expected a translate+scale transform, got "${transform}"`);
    return { x: Number(match[1]), y: Number(match[2]), scale: Number(match[3]) };
}

/**
 * Reads the transform the view has written on the inner box.
 *
 * @param harness - Browser to read from.
 * @returns The value of the `transform` property.
 */
async function innerTransform(harness: BrowserHarness): Promise<string> {
    return await harness.evaluate<string>(
        `(() => {
            const inner = document.getElementById('jsmind').shadowRoot.querySelector('.jsmind-inner');
            return inner.style.transform;
        })()`
    );
}

testWithShot('ui - a drag pans the map on an exported page', async () => {
    // `jsmind/interact` owns the gesture (inlined in the artifact bundle), so
    // this is the only place the shipped pointer handling is exercised: a real
    // mouse, on the page a reader double-clicks. The library-level arithmetic
    // is pinned in `viewport.test.ts`; here the claim is that pointer travel
    // reaches it.
    const { document: data } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            // Zoomed in so there is room to pan in the first place. The page
            // opens at 1x and writes the identity transform, so the factor to
            // reach is a constant and the wheel delta follows from it.
            const targetScale = 3;
            await harness.wheelAt(600, 400, -Math.log(targetScale) / ZOOM_PER_WHEEL_PIXEL);
            await harness.settle();
            const zoomed = await innerTransform(harness);
            assert.match(zoomed, /scale\(/, 'the wheel should have zoomed the map');
            assert.ok(
                translateOf(zoomed).scale > targetScale * 0.99,
                `the map should be zoomed well past 1x: ${translateOf(zoomed).scale}`
            );

            // A drag to the content's top-left corner first, so the measured
            // gesture below has room in its direction and cannot be clamped -
            // clamping is the viewport suite's claim, not this one's.
            for (let attempt = 0; attempt < 2; attempt += 1) {
                await harness.dragBy({ x: 300, y: 250 }, 400, 300);
            }
            const corner = await innerTransform(harness);

            const before_ = await paintedNodes(harness);
            const scrollBefore = await harness.evaluate<[number, number]>('[window.scrollX, window.scrollY]');

            const travel = { x: -240, y: -160 };
            await harness.dragBy({ x: 700, y: 550 }, travel.x, travel.y);

            const after_ = await paintedNodes(harness);
            const moved = await innerTransform(harness);

            assert.strictEqual(after_.length, before_.length, 'the same nodes are still on the page');
            for (const [index, was] of before_.entries()) {
                const now = after_[index]!;
                assert.ok(
                    Math.abs(now.left - was.left - travel.x) < 0.5 &&
                        Math.abs(now.top - was.top - travel.y) < 0.5,
                    `node ${index} moved ${(now.left - was.left).toFixed(2)}/${(now.top - was.top).toFixed(2)}, not ${travel.x}/${travel.y}`
                );
            }

            // The same movement in the state the shell wrote: the translate is
            // `-origin * scale`, so a drag of `travel` changes it by `travel`
            // itself - the scale cancels.
            const at = translateOf(corner);
            const now = translateOf(moved);
            assert.ok(
                Math.abs(now.x - at.x - travel.x) < 0.5 && Math.abs(now.y - at.y - travel.y) < 0.5,
                `the transform should have moved by ${travel.x}/${travel.y}: ${corner} -> ${moved}`
            );

            // The drag belongs to the map: the page around it does not scroll,
            // and the press does not select any text on the way.
            const scrollAfter = await harness.evaluate<[number, number]>('[window.scrollX, window.scrollY]');
            assert.deepStrictEqual(scrollAfter, scrollBefore, 'dragging the map should not scroll the page');
            const selected = await harness.evaluate<string>('String(window.getSelection())');
            assert.strictEqual(selected, '', 'a drag should not select text');
        });
    });
});

testWithShot('ui - the map keeps touch-action none for the whole attachment', async (t: TestContext) => {
    // `touch-action: none` is what turns a finger drag into a pan, and a pinch
    // into a zoom, instead of giving those gestures to the page. The browser
    // settles it before the gesture starts, so attach() writes it once for the
    // whole attachment: whenever pan or zoom will be handled and the mode is
    // not native, the host stays `none`, even when `canPan` is false. A fitted
    // map still needs the pinch to enlarge it. The shell must not overwrite
    // that from `canPan` after open, a wheel, a toolbar zoom, or a fit.
    //
    // The page opens unfitted, at the map's natural size, and this map is
    // larger than the window - so the first answer is `none`. Zooming out until
    // the map fits, and fitting with a double-click, leave it `none` as well;
    // zooming back to a factor that overflows does not have to turn it on
    // again, because it never came off.
    const { document: data } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            assert.strictEqual(
                await innerTransform(harness),
                'none',
                'the page opens at 1x with no fit applied, and the box has been taken over'
            );
            assert.strictEqual(await touchActionOf(harness), 'none', 'overflowing at 1x, a finger drag belongs to the map');

            // Out until the whole map is inside the window: the band closes, so
            // a drag would no longer pan, but touch-action stays none so a
            // pinch can still enlarge the map.
            await harness.wheelAt(600, 400, 4000);
            await harness.settle();
            const out = translateOf(await innerTransform(harness));
            assert.ok(out.scale < 1, `zoomed far out the whole map is inside, got ${out.scale}`);
            assert.strictEqual(await touchActionOf(harness), 'none', 'fitted, a pinch should still belong to the map');

            // And back in, but only part of the way: a factor below 1x that
            // still overflows the window. The wheel is asked for the factor
            // rather than given a notch, because where the band opens depends
            // on the map's size and that depends on the fonts this machine has.
            const target = 0.6;
            await harness.wheelAt(600, 400, -Math.log(target / out.scale) / ZOOM_PER_WHEEL_PIXEL);
            await harness.settle();
            const zoomed = translateOf(await innerTransform(harness));
            assert.ok(
                Math.abs(zoomed.scale - target) < 0.02 && zoomed.scale < 1,
                `the map should be inside 1x but past the fit, got ${zoomed.scale}`
            );
            assert.strictEqual(await touchActionOf(harness), 'none', 'overflowing below 1x, a finger drag belongs to the map');

            // A zoom anchored on the pointer leaves the origin wherever the
            // arithmetic put it, and that can be outside the band a pan may
            // travel in - the first drag would then snap it back into the band
            // and move further than the hand did. Push it to the content's near
            // edge first, which is exactly where that clamp lands, so the
            // measured gesture below has room in its own direction.
            await harness.dragBy({ x: 700, y: 550 }, 0, 400);
            const settled = translateOf(await innerTransform(harness));
            assert.ok(settled.scale === zoomed.scale, 'the warm-up drag moves the map, not the zoom');

            // The claimed gesture really pans: a value the handler then ignored
            // would read the same. Only the axes whose content overflows may
            // move - this map is taller than it is wide.
            const before_ = await paintedNodes(harness);
            const extent = {
                left: Math.min(...before_.map(node => node.left)),
                right: Math.max(...before_.map(node => node.right)),
                top: Math.min(...before_.map(node => node.top)),
                bottom: Math.max(...before_.map(node => node.bottom)),
            };
            const room = {
                x: extent.right - extent.left > 1200 + 1,
                y: extent.bottom - extent.top > 800 + 1,
            };
            assert.strictEqual(room.x || room.y, true, 'the map should overflow at this zoom, or the case proves nothing');

            await harness.dragBy({ x: 700, y: 550 }, -120, -80);
            const after_ = await paintedNodes(harness);
            for (const [index, was] of before_.entries()) {
                const now = after_[index]!;
                const expectedX: number = room.x ? -120 : 0;
                const expectedY: number = room.y ? -80 : 0;
                assert.ok(
                    Math.abs(now.left - was.left - expectedX) < 1 && Math.abs(now.top - was.top - expectedY) < 1,
                    `node ${index} moved ${(now.left - was.left).toFixed(1)}/${(now.top - was.top).toFixed(1)}, not ${expectedX}/${expectedY}`
                );
            }

            // The double-click is the other path that changes the zoom, and the
            // one gesture that fits the page: from this zoomed-in state it puts
            // the whole map inside the window. touch-action stays none.
            await harness.doubleClickAt(600, 400);
            const returned = translateOf(await innerTransform(harness));
            const touchReturned = await touchActionOf(harness);

            assert.ok(returned.scale < 1, `a map larger than the window fits below 1x, got ${returned.scale}`);
            assert.strictEqual(touchReturned, 'none', 'and the fit still leaves touch-action on the map');

            t.diagnostic(
                'touch-action: open 1x -> none, ' +
                    `wheel out ${out.scale.toFixed(4)} -> none, ` +
                    `wheel ${zoomed.scale.toFixed(4)} -> none, ` +
                    `dblclick ${returned.scale.toFixed(4)} -> ${touchReturned}`
            );
        });
    });
});

/**
 * Measures the exported page the way a reader meets it.
 *
 * @remarks
 * Everything the case is about, in one round trip: how many nodes the document
 * has, where the page's own scroll limits are, how big the map's host is, what
 * transform the view has written (`none` means nothing has moved the map yet),
 * what the inner box's `overflow` says, how much of its width and height a
 * scrollbar has taken from it, and what a written scroll offset does to it, how
 * many nodes are past the window's edge, how many the window actually shows, and
 * where the painted map's centre sits.
 *
 * `getBoundingClientRect` ignores clipping, so the count of painted nodes is
 * taken through an `IntersectionObserver` against the window instead: a node
 * inside a clipped edge has a rect and is still not shown.
 *
 * @param harness - Browser to measure.
 * @returns The measurement.
 */
async function measurePage(harness: BrowserHarness): Promise<{
    nodes: number;
    page: [number, number];
    window: [number, number];
    host: [number, number];
    transform: string;
    overflow: string;
    gap: [number, number];
    scrolled: [number, number];
    outside: number;
    centre: [number, number];
    painted: number;
}> {
    return await harness.evaluate<{
        nodes: number;
        page: [number, number];
        window: [number, number];
        host: [number, number];
        transform: string;
        overflow: string;
        gap: [number, number];
        scrolled: [number, number];
        outside: number;
        centre: [number, number];
        painted: number;
    }>(`(async () => {
        const host = document.getElementById('jsmind');
        const root = host.shadowRoot;
        const nodes = [...root.querySelectorAll('.jsmind-node')];
        const rects = nodes.map(node => node.getBoundingClientRect());
        const inner = root.querySelector('.jsmind-inner');

        const seen = new Set();
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (entry.isIntersecting) {
                    seen.add(entry.target);
                }
            }
        }, { root: null });
        nodes.forEach(node => observer.observe(node));
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        observer.disconnect();

        const page = document.scrollingElement;
        // What this box does with a scroll offset, then put the offset back:
        // while native scrolling is in charge the write moves the map, and once
        // the viewport has taken the box over it moves nothing.
        inner.scrollLeft = 999;
        inner.scrollTop = 999;
        const scrolled = [inner.scrollLeft, inner.scrollTop];
        inner.scrollLeft = 0;
        inner.scrollTop = 0;
        return {
            nodes: nodes.length,
            page: [page.scrollWidth, page.scrollHeight],
            window: [window.innerWidth, window.innerHeight],
            host: [host.clientWidth, host.clientHeight],
            transform: inner.style.transform,
            overflow: getComputedStyle(inner).overflow,
            gap: [inner.offsetWidth - inner.clientWidth, inner.offsetHeight - inner.clientHeight],
            scrolled,
            outside: rects.filter(rect =>
                rect.left < -1 || rect.top < -1 || rect.right > window.innerWidth + 1 || rect.bottom > window.innerHeight + 1
            ).length,
            centre: [
                (Math.min(...rects.map(rect => rect.left)) + Math.max(...rects.map(rect => rect.right))) / 2,
                (Math.min(...rects.map(rect => rect.top)) + Math.max(...rects.map(rect => rect.bottom))) / 2,
            ],
            painted: seen.size,
        };
    })()`, true);
}

testWithShot('ui - an exported page opens unfitted, and a double-click fits the whole map', async (t: TestContext) => {
    // The requirement this case exists for: `fitToView` is a method, not a
    // default action. A page that renders a map shows it at the size its text
    // was written for, cropped by the window like any canvas - so a large map
    // opening cropped is the point here, not a regression. It is what proves
    // nothing fitted the map behind the reader's back, which a reading of
    // "every node is inside" alone could never tell apart from a page that
    // quietly shrank the map to a wall of unreadable text.
    //
    // What must hold either way is that the *page* does not grow a scrollbar:
    // the map's own viewport is what moves, and the double-click - the one
    // gesture that asks for the whole map - puts all of it back inside the
    // window without the page scrolling to reach it.
    const { document: data, nodeCount } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            const opened = await measurePage(harness);

            assert.strictEqual(opened.nodes, nodeCount, 'the whole document is rendered');
            assert.deepStrictEqual(opened.page, opened.window, 'the page itself has nothing to scroll');
            assert.deepStrictEqual(opened.host, opened.window, 'the host stayed the size of the window');
            assert.strictEqual(opened.transform, 'none', 'nothing has moved the map: the page opens it at 1x, unfitted');
            assert.strictEqual(
                opened.overflow,
                'visible',
                'the box is taken over at open: nothing the reader does later can make it start scrolling'
            );
            assert.deepStrictEqual(
                opened.gap,
                [0, 0],
                'no scrollbar has taken width or height from the box, so taking it over reveals the whole canvas instead of growing it'
            );
            // The gap above is the measurement a browser with visible
            // scrollbars gives; this harness runs Chromium with
            // `--hide-scrollbars`, so it reports `[0, 0]` for a box that still
            // scrolls and cannot tell the two states apart (measured: `auto`
            // and a gap of `[0, 0]` with the takeover removed). The offset that
            // box accepts is what can be observed here, and taking the box over
            // takes it away.
            assert.deepStrictEqual(
                opened.scrolled,
                [0, 0],
                'the box does not scroll: a scroll offset written at open leaves it where it was'
            );
            assert.ok(
                opened.outside > 0,
                `a map larger than the window is cropped at 1x, so some node is past the edge, but all ${nodeCount} are inside`
            );
            assert.ok(
                opened.painted < nodeCount,
                `only the part of the map that fits is shown: ${opened.painted}/${nodeCount}`
            );

            // The reader asks for the whole map. `'shrink'` is the mode the page
            // uses, so the map is scaled down until it fits and centred; a page
            // that opened already fitted would land on these same numbers, which
            // is why the transform before this line had to be the identity.
            // The gesture only counts on the background, and a fitted map is
            // centred under the middle of the window, so the point is found.
            const first = await harness.backgroundPoint('jsmind');
            await harness.doubleClickAt(first.x, first.y);
            const fitted = await measurePage(harness);

            const scale = translateOf(fitted.transform).scale;
            assert.ok(scale > 0 && scale < 1, `a map larger than the window fits below 1x, got ${scale}`);
            assert.strictEqual(fitted.outside, 0, 'no node is left outside the window');
            assert.strictEqual(fitted.painted, nodeCount, 'every node is actually shown, not merely inside a clipped edge');
            assert.deepStrictEqual(fitted.page, fitted.window, 'and the page still has nothing to scroll');
            assert.ok(
                Math.abs(fitted.centre[0] - fitted.window[0] / 2) <= 2 && Math.abs(fitted.centre[1] - fitted.window[1] / 2) <= 2,
                `the map should be centred: ${fitted.centre[0].toFixed(1)}/${fitted.centre[1].toFixed(1)} in ${fitted.window.join('x')}`
            );

            // Zoom in and drag away, then double-click again: the same answer
            // field for field, which is what makes the gesture usable twice.
            await harness.wheelAt(600, 400, -400);
            await harness.settle();
            await harness.dragBy({ x: 700, y: 550 }, -260, -180);
            assert.notStrictEqual(await innerTransform(harness), fitted.transform, 'the page really is showing something else');

            const again = await harness.backgroundPoint('jsmind');
            await harness.doubleClickAt(again.x, again.y);
            assert.strictEqual(await innerTransform(harness), fitted.transform, 'fitting twice gives the same view');

            t.diagnostic(
                `opened at 1x with ${opened.outside} nodes past the edge (${opened.painted}/${nodeCount} shown), ` +
                    `page ${opened.page.join('x')} in ${opened.window.join('x')}; ` +
                    `fitted at ${scale.toFixed(4)}x, centre ${fitted.centre[0].toFixed(1)}/${fitted.centre[1].toFixed(1)}`
            );
        });
    });
});

/*
 * The toolbar: four controls in the corner of the exported page.
 *
 * The ids are the ones `artifact/page.html` writes. A test that found a button
 * by its position or its label would pass on a page whose control had no name,
 * so the lookups are by id and the readable name is asserted separately.
 */
const FIT_ID = 'jsmind-fit';
const ZOOM_IN_ID = 'jsmind-zoom-in';
const ZOOM_OUT_ID = 'jsmind-zoom-out';
const EXPORT_ID = 'jsmind-export';

/**
 * Reads the viewport a transform describes.
 *
 * @remarks
 * The view writes `none` at the identity - scale 1 with the origin at 0/0 - so
 * a reader of the transform has to spell that case out. Everything else is the
 * translate+scale pair {@link translateOf} parses.
 *
 * @param transform - Value of the inner box's `transform` property.
 * @returns The origin in screen pixels and the scale.
 */
function viewportState(transform: string): { x: number; y: number; scale: number } {
    if (transform === '' || transform === 'none') {
        return { x: 0, y: 0, scale: 1 };
    }
    return translateOf(transform);
}

/**
 * Measures the map's content size, in map pixels.
 *
 * @remarks
 * The union of the node boxes, read while the page is still at the identity:
 * `transform` is what moves them, so at `none` a box's viewport rectangle is
 * its map rectangle. The size is the test's, not the page's - a host that
 * needed it would have to measure the layout the view is drawing, which would
 * fork the layout from the one being drawn.
 *
 * @param harness - Browser to read from.
 * @returns The content's extent, in map pixels.
 */
async function contentSize(harness: BrowserHarness): Promise<{ width: number; height: number }> {
    const boxes = await paintedNodes(harness);
    assert.ok(boxes.length > 0, 'the page should have nodes to measure');
    const left = Math.min(...boxes.map(box => box.left));
    const top = Math.min(...boxes.map(box => box.top));
    const right = Math.max(...boxes.map(box => box.right));
    const bottom = Math.max(...boxes.map(box => box.bottom));
    return { width: right - left, height: bottom - top };
}

/**
 * Where a control's middle is, in viewport pixels.
 *
 * @param harness - Browser to read from.
 * @param id - Element id of the control.
 * @returns The press point.
 */
async function controlCentre(harness: BrowserHarness, id: string): Promise<{ x: number; y: number }> {
    const box = await harness.evaluate<{ x: number; y: number } | null>(
        `(() => {
            const element = document.getElementById(${JSON.stringify(id)});
            if (element === null) {
                return null;
            }
            const rect = element.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        })()`
    );
    assert.ok(box, `#${id} should be on the page`);
    return box;
}

/**
 * Presses a control with a real mouse.
 *
 * @param harness - Browser to drive.
 * @param id - Element id of the control.
 */
async function clickControl(harness: BrowserHarness, id: string): Promise<void> {
    const centre = await controlCentre(harness, id);
    await harness.clickAt(centre.x, centre.y);
    await harness.settle();
}

/**
 * Whether a control is switched off.
 *
 * @param harness - Browser to read from.
 * @param id - Element id of the control.
 * @returns The element's `disabled` property.
 */
async function controlDisabled(harness: BrowserHarness, id: string): Promise<boolean> {
    return await harness.evaluate<boolean>(
        `document.getElementById(${JSON.stringify(id)}).disabled`
    );
}

testWithShot('ui - the toolbar fits the map the way a double-click does', async () => {
    // A map smaller than the window is the case that tells the two apart: the
    // fit a page uses may only shrink, so it leaves this one at 1x and centres
    // it, while a fit that corrected both directions would blow it up. The
    // button has to answer what the gesture answers, or the page has two
    // different meanings for "show me all of it".
    await withExportedPage(smallMap(), async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            // Four controls, each a real button with a name of its own: that is
            // what lets the keyboard reach them and a screen reader read them.
            const controls = await harness.evaluate<{ tag: string; type: string; name: string }[]>(
                `[...document.querySelectorAll('#jsmind-toolbar button')].map(button => ({
                    tag: button.tagName,
                    type: button.getAttribute('type'),
                    name: (button.getAttribute('aria-label') || button.textContent || '').trim(),
                }))`
            );
            assert.strictEqual(controls.length, 4, 'the toolbar carries four controls');
            for (const control of controls) {
                assert.strictEqual(control.tag, 'BUTTON', 'a control the keyboard can reach is a button');
                assert.strictEqual(control.type, 'button', 'a control that does not submit anything says so');
                assert.ok(control.name.length > 0, `every control has a readable name, got "${control.name}"`);
            }

            // Being in the DOM is not the same as being reachable: the map's
            // own node layer paints at `z-index: 2`, so a toolbar that sat
            // under it would take the press and do nothing.
            const hit = await harness.evaluate<string>(
                `(() => {
                    const button = document.getElementById(${JSON.stringify(FIT_ID)});
                    const rect = button.getBoundingClientRect();
                    const target = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
                    if (target === null) {
                        return 'nothing';
                    }
                    return target.closest('#jsmind-toolbar') === null ? target.tagName : 'toolbar';
                })()`
            );
            assert.strictEqual(hit, 'toolbar', 'a press on a control lands on the control, not on the map under it');

            await clickControl(harness, FIT_ID);
            const fittedByButton = await innerTransform(harness);
            assert.ok(
                viewportState(fittedByButton).scale <= 1,
                `fitting a small map may only shrink it, got ${viewportState(fittedByButton).scale}`
            );

            // The same state, the same size, the gesture instead of the button:
            // the fit is independent of what is on screen, so the second answer
            // is the first one again.
            await harness.doubleClickAt(600, 400);
            assert.strictEqual(await innerTransform(harness), fittedByButton, 'the button and the double-click agree');

            // And the keyboard: the fit button does exactly what pressing it
            // with a mouse did. Zoomed in first, so a press that never happened
            // cannot pass by leaving the fitted transform in place.
            await clickControl(harness, ZOOM_IN_ID);
            assert.notStrictEqual(await innerTransform(harness), fittedByButton, 'the zoom moved the map away from the fit');

            await harness.evaluate<string>(`document.getElementById(${JSON.stringify(FIT_ID)}).focus()`);
            assert.strictEqual(
                await harness.evaluate<string>('document.activeElement && document.activeElement.id'),
                FIT_ID,
                'the control takes focus'
            );
            for (const type of ['keyDown', 'keyUp']) {
                await harness.send('Input.dispatchKeyEvent', {
                    type,
                    key: 'Enter',
                    code: 'Enter',
                    windowsVirtualKeyCode: 13,
                    nativeVirtualKeyCode: 13,
                    ...(type === 'keyDown' ? { text: '\r', unmodifiedText: '\r' } : {}),
                });
            }
            await harness.settle();
            assert.strictEqual(await innerTransform(harness), fittedByButton, 'Enter on the focused button fits the map');
        });
    });
});

testWithShot('ui - the toolbar zooms in steps, back again, and stops at the ends', async () => {
    // The wheel's factor is continuous and the page's own; the buttons are
    // discrete, and a reader who steps in three times and out three times has
    // to be where they started. That is what makes a step multiplicative
    // rather than additive: addition drifts by the rounding of every step.
    //
    // The end of the range is the other half: the library clamps, and a clamp
    // the reader cannot see is indistinguishable from a broken button.
    const { document: data } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            // Where a step returns to is the origin the page opened on, and
            // that only holds while both axes overflow the box: on an axis that
            // fits at 1x the library recentres the origin instead of keeping
            // the anchor (`settleZoomAxis`), so the last step out would land on
            // the middle rather than where it started. How wide the map is
            // depends on the fonts the machine has - a narrower font makes the
            // nodes narrower and the map smaller - so the window keeps its
            // nominal size only while the content is measured to overflow both
            // axes; otherwise it is sized from that measurement.
            const content = await contentSize(harness);
            const nominal = { width: 1200, height: 800 };
            const frame =
                content.width > nominal.width && content.height > nominal.height
                    ? nominal
                    : { width: Math.floor(content.width * 0.8), height: Math.floor(content.height * 0.8) };
            await harness.setViewport(frame.width, frame.height);
            await harness.settle();
            const measured = await contentSize(harness);
            assert.ok(
                measured.width > frame.width && measured.height > frame.height,
                'both axes have to overflow to have an origin to return to: content ' +
                    `${measured.width.toFixed(1)}x${measured.height.toFixed(1)} in a ${frame.width}x${frame.height} window`
            );

            const opened = viewportState(await innerTransform(harness));
            assert.strictEqual(opened.scale, 1, 'the page opens at the map\'s natural size');
            assert.strictEqual(await touchActionOf(harness), 'none', 'attach leaves touch-action none on open');

            // A drag that starts on a control belongs to the control. The
            // buttons sit outside the box the pan handler listens on, and a
            // press that reached it would move the map under the reader's hand
            // while they were aiming at a button.
            const beforeDrag = await innerTransform(harness);
            const fit = await controlCentre(harness, FIT_ID);
            await harness.dragBy(fit, 100, 0);
            assert.strictEqual(await innerTransform(harness), beforeDrag, 'a drag on a control does not pan the map');

            // Three steps in, three steps out. 1.25 cubed is well inside the
            // range, so neither button may be at its end here - otherwise the
            // return trip below would be measuring the clamp instead.
            for (let step = 0; step < 3; step += 1) {
                await clickControl(harness, ZOOM_IN_ID);
            }
            const steppedIn = viewportState(await innerTransform(harness));
            assert.ok(steppedIn.scale > 1.9 && steppedIn.scale < 2.1, `three steps in should be about 1.95x, got ${steppedIn.scale}`);
            assert.strictEqual(await controlDisabled(harness, ZOOM_IN_ID), false, 'three steps in is nowhere near the top');
            assert.strictEqual(await controlDisabled(harness, ZOOM_OUT_ID), false, 'nor near the bottom');

            for (let step = 0; step < 3; step += 1) {
                await clickControl(harness, ZOOM_OUT_ID);
            }
            const back = viewportState(await innerTransform(harness));
            assert.ok(
                Math.abs(back.scale - opened.scale) <= 1e-9 * Math.max(1, opened.scale),
                `the steps are reversible in the factor: ${opened.scale} -> ${steppedIn.scale} -> ${back.scale}`
            );
            assert.ok(
                Math.abs(back.x - opened.x) <= 0.01 && Math.abs(back.y - opened.y) <= 0.01,
                `and in the origin: ${opened.x}/${opened.y} -> ${back.x}/${back.y}`
            );

            // In until the range ends: the last press changes the factor and
            // the next one changes nothing, because the button says so.
            for (let step = 0; step < 40; step += 1) {
                if (await controlDisabled(harness, ZOOM_IN_ID)) {
                    break;
                }
                await clickControl(harness, ZOOM_IN_ID);
            }
            const atTop = await innerTransform(harness);
            assert.strictEqual(viewportState(atTop).scale, 4, `the top of the range is 4x, got ${viewportState(atTop).scale}`);
            assert.strictEqual(await controlDisabled(harness, ZOOM_IN_ID), true, 'the zoom-in button says the range has ended');
            assert.strictEqual(await controlDisabled(harness, ZOOM_OUT_ID), false, 'the other direction is still open');

            await clickControl(harness, ZOOM_IN_ID);
            const pastTop = await innerTransform(harness);
            assert.strictEqual(pastTop, atTop, 'one press past the end changes nothing at all');
            assert.ok(!pastTop.includes('NaN'), 'and the view is still a number');

            // And out until the other end, where the same has to be true.
            for (let step = 0; step < 40; step += 1) {
                if (await controlDisabled(harness, ZOOM_OUT_ID)) {
                    break;
                }
                await clickControl(harness, ZOOM_OUT_ID);
            }
            const atBottom = await innerTransform(harness);
            assert.strictEqual(
                viewportState(atBottom).scale,
                0.1,
                `the bottom of the range is 0.1x, got ${viewportState(atBottom).scale}`
            );
            assert.strictEqual(await controlDisabled(harness, ZOOM_OUT_ID), true, 'the zoom-out button says the range has ended');
            assert.strictEqual(await controlDisabled(harness, ZOOM_IN_ID), false, 'the way back up is still open');
            assert.strictEqual(
                await touchActionOf(harness),
                'none',
                'toolbar zoom must not clear touch-action when the map fits'
            );

            await clickControl(harness, ZOOM_OUT_ID);
            const pastBottom = await innerTransform(harness);
            assert.strictEqual(pastBottom, atBottom, 'one press past the other end changes nothing either');
            assert.ok(!pastBottom.includes('NaN'), 'and the view is still a number');
        });
    });
});

testWithShot('ui - the toolbar exports the whole map as a PNG', async () => {
    // The picture is the map's content, not the window: a reader who saves the
    // page wants the whole thing, not the crop they happen to be looking at.
    // So the file's width and height have to be the content's, and a zoom - a
    // fit included - may not change them.
    const { document: data } = bigMap();

    await withExportedPage(data, async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            // The object URL is captured rather than followed, and the download
            // the page starts is cancelled: what is measured is the bytes the
            // button produced. Replacing these here is also what shows the page
            // looks `URL.createObjectURL` up when it saves - a reference cached
            // at load time would never reach this function and nothing would be
            // captured.
            await harness.evaluate(`(() => {
                window.__blob = null;
                window.__downloads = [];
                URL.createObjectURL = blob => {
                    window.__blob = blob;
                    return 'blob:captured';
                };
                HTMLAnchorElement.prototype.click = function () {
                    window.__downloads.push(this.download);
                };
                return true;
            })()`);

            const first = await exportPng(harness);
            assert.ok(first.width > 2400, `the whole map is wider than the window at 2x: ${first.width}px inside 1200`);
            assert.ok(first.height > 1600, `and taller: ${first.height}px inside 800`);
            assert.deepStrictEqual(
                await harness.evaluate<string[]>('window.__downloads'),
                ['Big offline map.png'],
                'the file is named after the document'
            );

            // The fit takes the map to about 0.4x. The saved file is the same
            // size, because the zoom is the screen's business and the export's
            // size is the content's.
            await clickControl(harness, FIT_ID);
            assert.ok(viewportState(await innerTransform(harness)).scale < 1, 'the fit really did zoom out');
            const second = await exportPng(harness);
            assert.strictEqual(second.width, first.width, 'a zoom does not change the file\'s width');
            assert.strictEqual(second.height, first.height, 'nor its height');
        });
    });
});

/**
 * Presses the export control and reads the PNG it produced.
 *
 * @remarks
 * The export is asynchronous and ends in a download the page has already been
 * told to intercept, so the wait is for the captured blob rather than for a
 * fixed delay. The dimensions come out of the PNG's own `IHDR` chunk, which is
 * the one place a file records what it is: a canvas that was never drawn reads
 * as 0x0 there, and a screenshot of the window would read as the window.
 *
 * @param harness - Browser to drive.
 * @returns The signature, the first chunk's name and the pixel size.
 */
async function exportPng(harness: BrowserHarness): Promise<{
    signature: number[];
    chunk: string;
    width: number;
    height: number;
}> {
    await harness.evaluate<boolean>('window.__blob = null');
    await clickControl(harness, EXPORT_ID);

    let captured = false;
    for (let attempt = 0; attempt < 200 && !captured; attempt += 1) {
        captured = await harness.evaluate<boolean>('window.__blob !== null');
        if (!captured) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
    assert.ok(captured, 'the export button should hand the page a blob');

    return await harness.evaluate<{ signature: number[]; chunk: string; width: number; height: number }>(
        `(async () => {
            const bytes = new Uint8Array(await window.__blob.arrayBuffer());
            const view = new DataView(bytes.buffer);
            return {
                signature: [...bytes.slice(0, 8)],
                chunk: String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]),
                width: view.getUint32(16),
                height: view.getUint32(20),
            };
        })()`,
        true
    ).then(png => {
        assert.deepStrictEqual(png.signature, [137, 80, 78, 71, 13, 10, 26, 10], 'the bytes are a PNG');
        assert.strictEqual(png.chunk, 'IHDR', 'the first chunk is the header the size comes from');
        return png;
    });
}

/*
 * The note for whoever receives the file.
 *
 * An exported map is made to travel, and the reader who opens it is often not
 * the one who drew it - so the page says what it is and where the skill that
 * lets another agent edit it comes from. That note is the only prose on the
 * page, which makes it the only place the address can be read from, and it has
 * to cost the map nothing: `#jsmind` stays the whole window (the case above
 * pins that), and in a narrow window the note and the toolbar may not cover
 * each other.
 */
const INSTALL_NOTE_ID = 'jsmind-install';
const INSTALL_SKILL_URL = 'https://developers.jsmind.online/skills/jsmind/INSTALL.md';

/** One box, in viewport pixels. */
interface Box {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** What the note measures, read out of the rendered page. */
interface InstallNoteReading {
    found: boolean;
    text: string;
    bodyText: string;
    height: number;
    visibility: string;
    links: number;
    box: Box | null;
}

/**
 * Reads the install note from the page.
 *
 * @remarks
 * `innerText` rather than `textContent` on purpose: a note hidden with
 * `display: none` or `visibility: hidden` contributes nothing to it, so the
 * address being readable there is the same claim the reader makes.
 *
 * @param harness - Browser to read from.
 * @returns The note's text, the page's text, and what its box measures.
 */
async function readInstallNote(harness: BrowserHarness): Promise<InstallNoteReading> {
    return await harness.evaluate<InstallNoteReading>(
        `(() => {
            const note = document.getElementById(${JSON.stringify(INSTALL_NOTE_ID)});
            const links = document.querySelectorAll('a[href], [src], [srcset]').length;
            if (note === null) {
                return { found: false, text: '', bodyText: document.body.innerText, height: -1, visibility: 'missing', links, box: null };
            }
            const rect = note.getBoundingClientRect();
            return {
                found: true,
                text: note.innerText,
                bodyText: document.body.innerText,
                height: note.clientHeight,
                visibility: getComputedStyle(note).visibility,
                links,
                box: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
            };
        })()`
    );
}

/**
 * Whether two viewport boxes share any area.
 *
 * @param a - One box.
 * @param b - The other box.
 * @returns True when they overlap, edges touching excluded.
 */
function boxesOverlap(a: Box, b: Box): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

testWithShot('ui - the exported page tells the reader how to install the skill', async () => {
    // What the requirement is about: a shared page is an exposure, so the
    // reader is told where the skill comes from. The address has to be whole -
    // a reader selects it and pastes it into their own agent - and it has to
    // stay text, because the page's whole promise is that it points nowhere.
    await withExportedPage(smallMap(), async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(1200, 800);
            await harness.navigate(pathToFileURL(output).href);

            const note = await readInstallNote(harness);
            assert.ok(note.found, `#${INSTALL_NOTE_ID} should be on the page`);
            assert.ok(note.bodyText.includes(INSTALL_SKILL_URL), `the page shows the whole address: ${INSTALL_SKILL_URL}`);
            assert.ok(note.text.includes(INSTALL_SKILL_URL), 'the address is one run of text, not split across elements');
            assert.ok(note.height > 0, 'the note has a box: it is laid out, not collapsed');
            assert.strictEqual(note.visibility, 'visible', 'the note is not hidden');
            assert.strictEqual(note.links, 0, 'the address is text the reader copies, not a reference the page cannot make');
        });
    });
});

testWithShot('ui - the install note and the toolbar leave each other room in a narrow window', async () => {
    // The two overlays share a page and a corner each. A phone-sized window is
    // where "each in a corner" stops being obvious: both pinned to the same one
    // would stack the note over the buttons, and the reader would lose the map
    // controls to a sentence.
    await withExportedPage(smallMap(), async ({ output }) => {
        await withHarness(async harness => {
            await harness.setViewport(480, 360);
            await harness.navigate(pathToFileURL(output).href);

            const note = await readInstallNote(harness);
            assert.ok(note.found && note.box, `#${INSTALL_NOTE_ID} should be on the page`);
            assert.ok(note.height > 0, 'the note is still readable at 480x360');

            const toolbar = await harness.evaluate<Box | null>(`(() => {
                const element = document.getElementById('jsmind-toolbar');
                if (element === null) {
                    return null;
                }
                const rect = element.getBoundingClientRect();
                return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
            })()`);
            assert.ok(toolbar, '#jsmind-toolbar should be on the page');

            assert.ok(
                !boxesOverlap(note.box, toolbar),
                `the note ${JSON.stringify(note.box)} must not cover the toolbar ${JSON.stringify(toolbar)}`
            );
            assert.ok(
                note.box.right <= 480 && note.box.bottom <= 360,
                `the note stays inside the window, got ${JSON.stringify(note.box)}`
            );
        });
    });
});
