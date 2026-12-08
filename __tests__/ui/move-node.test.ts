/**
 * @fileoverview The `editing` group's moveNode drag, end to end in a real
 * browser.
 *
 * @remarks
 * Every other moveNode test stops at the session's state machine or at the
 * placement query. This one drives the shipped pointer path instead: a real
 * mouse presses a node, Chrome turns the travel into pointermove events, the
 * session classifies the hit, builds the ghost and the hint line, asks
 * `hitPlacement` on every move, and only the lift hands the destination to
 * `mind.moveNode`. Four contracts are asserted:
 *
 * 1. A drop lands where the query said - parent, sibling position and side.
 * 2. The model is written on release, never while the pointer is down; the
 *    ghost and the line are visible in between.
 * 3. A drag that starts on the root never moves it.
 * 4. A drop on the dragged node or on one of its descendants is refused, and
 *    the line is drawn in the refused colour.
 *
 * The colour and class names are the shipped ones from
 * `src/interact/preview.ts`; if they change, this file has to change with them.
 * The `editing` group is not part of `DEFAULT_GROUPS`, so the page attaches it
 * by name - which is also what makes the reverse check in the card bite: with
 * the default `viewport` group the same drag pans instead.
 */

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before } from 'node:test';

import { BrowserHarness, testWithShot } from './helpers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, '../..');

/** The optional interact bundle, loaded beside the core one. */
const INTERACT_BUNDLE = join(REPO_ROOT, 'dist/jsmind.interact.js');

/** Window the map is shown in. Large enough to hold the whole fixture. */
const VIEWPORT = { width: 1200, height: 800 };

/** The host box inside that window. */
const HOST = { width: 1100, height: 700 };

/** Class on the ghost node, from `src/interact/preview.ts`. */
const GHOST = '.jsmind-interact-ghost';

/** Class on the hint line's SVG, from `src/interact/preview.ts`. */
const LINE = '.jsmind-interact-line';

/** Stroke of a placement that would be accepted. */
const STROKE_ALLOWED = 'rgba(0, 0, 0, 0.3)';

/** Stroke of a placement that would be refused. */
const STROKE_REFUSED = 'rgba(255, 51, 51, 0.6)';

/** The ids the fixture is asserted against. */
const IDS = ['root', 'r1', 'r1c', 'r2', 'l1', 'l2'] as const;

/** One node in the fixture document. */
interface FixtureNode {
    id: string;
    content: { type: string; value: string };
    parent: string | null;
    children: string[];
    folded: boolean;
    side: number;
    data: Record<string, unknown>;
}

/** One point in CSS viewport pixels, as `getBoundingClientRect()` reports it. */
interface Point {
    x: number;
    y: number;
}

/** One node as the model reports it after a gesture. */
interface NodeState {
    id: string;
    parent: string | null;
    side: number;
    children: string[];
}

/** The model, reduced to what a move could change. */
interface TreeState {
    byId: Record<string, NodeState>;
}

/** What the drag overlay currently shows. */
interface PreviewState {
    overlays: number;
    ghosts: number;
    lines: number;
    lineVisible: string | null;
    stroke: string | null;
    ghostText: string | null;
}

let browser: BrowserHarness;

/**
 * A root with two children on each side and one grandchild.
 *
 * @remarks
 * `r1`/`r2` sit on the right of the root and `l1`/`l2` on the left, so a drag
 * between the two sides is a real reparent, and `r1c` exists so the refusal
 * case can aim at a descendant rather than at the node itself. The layout is
 * deterministic: siblings on one side stack top-down, centred on the root, so
 * the root's own vertical middle falls above `l2`'s centre and `l1` is above
 * it.
 *
 * @returns The document, ready to be deserialised in the page.
 */
function fixture(): unknown {
    const node = (
        id: string,
        value: string,
        parent: string | null,
        children: string[],
        side: number
    ): FixtureNode => ({
        id,
        content: { type: 'text', value },
        parent,
        children,
        folded: false,
        side,
        data: {},
    });

    return {
        format: 'jsmind_v2',
        meta: { name: 'move-node', author: 'tests', version: '1.0' },
        root: 'root',
        nodes: {
            root: node('root', 'Root', null, ['r1', 'r2', 'l1', 'l2'], 0),
            r1: node('r1', 'Right 1', 'root', ['r1c'], 1),
            r1c: node('r1c', 'Right 1 child', 'r1', [], 1),
            r2: node('r2', 'Right 2', 'root', [], 1),
            l1: node('l1', 'Left 1', 'root', [], -1),
            l2: node('l2', 'Left 2', 'root', [], -1),
        },
        edges: {},
    };
}

/**
 * Installs the interact bundle on the page.
 *
 * @remarks
 * `jsMind.interact` is its own ESM entry, so `loadBundle()` alone leaves the
 * page without `attach`. Importing it from a blob URL is the same trick the
 * core bundle uses, and the namespace is kept on `window` for the expressions
 * that follow.
 */
async function loadInteractBundle(): Promise<void> {
    const source = readFileSync(INTERACT_BUNDLE, 'utf8');
    await browser.evaluate(
        `(async () => {
            const url = URL.createObjectURL(new Blob([${JSON.stringify(source)}], { type: 'text/javascript' }));
            try {
                window.jsMindInteract = await import(url);
            } finally {
                URL.revokeObjectURL(url);
            }
        })()`,
        true
    );
}

/** Opens the fixture on a fresh page and attaches the `editing` group. */
async function openMap(): Promise<void> {
    await browser.setViewport(VIEWPORT.width, VIEWPORT.height);
    await browser.setContent(
        `<div id="container" style="width:${HOST.width}px;height:${HOST.height}px"></div>`
    );
    await browser.loadBundle();
    await loadInteractBundle();
    await browser.evaluate(
        `(async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = jsMind.Serializer.create('json').deserialize(${JSON.stringify(fixture())});
            await jm.open(mind);
            // The preview measures the node boxes, so the layout must be done.
            await new Promise(resolve =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)));
            // Editing is not a default group: naming it is what puts the
            // moveNode binding on the page at all.
            jsMindInteract.attach(jm, { groups: ['editing'] });
            window.__jm = jm;
            return true;
        })()`,
        true
    );
}

/**
 * Reads the model into a shape a deep comparison can hold.
 *
 * @returns Every fixture node's parent, side and children.
 */
async function treeState(): Promise<TreeState> {
    return await browser.evaluate<TreeState>(
        `(() => {
            const mind = window.__jm.mind;
            const byId = {};
            for (const id of ${JSON.stringify(IDS)}) {
                const node = mind.findNodeById(id);
                byId[id] = {
                    id: node.id,
                    parent: node.parent ? node.parent.id : null,
                    side: node.side,
                    children: node.children.map(child => child.id),
                };
            }
            return { byId };
        })()`
    );
}

/**
 * Locates a point inside a node's painted box.
 *
 * @param nodeId - Which node to measure.
 * @param xFraction - Where across the box the point sits, 0 to 1.
 * @param yFraction - Where down the box the point sits, 0 to 1.
 * @returns The point, in CSS viewport pixels.
 */
async function pointInNode(
    nodeId: string,
    xFraction: number,
    yFraction: number
): Promise<Point> {
    const point = await browser.evaluate<Point | null>(`(() => {
        const root = document.getElementById('container').shadowRoot;
        const element = root && root.querySelector('.jsmind-node[data-jm-node-id="${nodeId}"]');
        if (!element) {
            return null;
        }
        const box = element.getBoundingClientRect();
        return {
            x: box.left + box.width * ${xFraction},
            y: box.top + box.height * ${yFraction},
        };
    })()`);
    assert.ok(point, `no painted element for node ${nodeId}`);
    return point;
}

/**
 * What the drag overlay currently renders.
 *
 * @returns Counts plus the line's visibility and stroke.
 */
async function previewState(): Promise<PreviewState> {
    return await browser.evaluate<PreviewState>(`(() => {
        const line = document.querySelector('${LINE} line');
        const ghost = document.querySelector('${GHOST}');
        return {
            overlays: document.querySelectorAll('.jsmind-interact-preview').length,
            ghosts: document.querySelectorAll('${GHOST}').length,
            lines: document.querySelectorAll('${LINE}').length,
            lineVisible: line ? line.getAttribute('visibility') : null,
            stroke: line ? line.getAttribute('stroke') : null,
            ghostText: ghost ? ghost.textContent : null,
        };
    })()`);
}

/** Presses the left button at a point and leaves it down. */
async function press(at: Point): Promise<void> {
    await browser.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: at.x,
        y: at.y,
        button: 'left',
        clickCount: 1,
    });
}

/**
 * Moves the held button along a straight line.
 *
 * @param from - Where the pointer is now.
 * @param to - Where it should end.
 * @param steps - How many pointermove events to split the travel into.
 */
async function moveTo(from: Point, to: Point, steps = 6): Promise<void> {
    for (let step = 1; step <= steps; step += 1) {
        await browser.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
            button: 'left',
            buttons: 1,
        });
    }
}

/** Releases the left button at a point and lets the page settle. */
async function releaseAt(at: Point): Promise<void> {
    await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: at.x,
        y: at.y,
        button: 'left',
        clickCount: 1,
    });
    await browser.settle();
}

before(async () => {
    browser = await BrowserHarness.launch();
});

after(async () => {
    await browser.close();
});

testWithShot('ui - moveNode: a drop on another node reparents the dragged node', async () => {
    await openMap();

    // `r2` is a right-side child of the root; `l1` is a left-side child with no
    // children, so the expected destination is the first position under it.
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('l1', 0.5, 0.5);
    await browser.dragBy(from, to.x - from.x, to.y - from.y);

    const state = await treeState();
    assert.strictEqual(state.byId.r2?.parent, 'l1', 'the dragged node should reparent to l1');
    assert.deepStrictEqual(state.byId.l1?.children, ['r2'], 'and be l1s first child');
    assert.deepStrictEqual(
        state.byId.root?.children,
        ['r1', 'l1', 'l2'],
        'the root should no longer list the moved node'
    );
});

testWithShot('ui - moveNode: a drop on the root joins the side of the root it landed on', async () => {
    await openMap();

    // Just inside the root's left edge, at its vertical middle: the hit is the
    // root, the x puts it on the left side, and the y sits above `l2` - so the
    // destination is the left side, after `l1` and before `l2`.
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('root', 0.04, 0.5);
    await browser.dragBy(from, to.x - from.x, to.y - from.y);

    const state = await treeState();
    assert.strictEqual(state.byId.r2?.parent, 'root', 'the node should stay a child of the root');
    assert.strictEqual(state.byId.r2?.side, -1, 'and join the left side');
    assert.deepStrictEqual(
        state.byId.root?.children,
        ['r1', 'l1', 'r2', 'l2'],
        'and sit between the two left children'
    );
});

testWithShot('ui - moveNode: the model changes on release, not while the pointer is down', async () => {
    await openMap();

    const before_ = await treeState();
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('l1', 0.5, 0.5);

    await press(from);
    assert.deepStrictEqual(await treeState(), before_, 'a press must not write the model');
    assert.strictEqual((await previewState()).ghosts, 0, 'a press alone must not build a ghost');

    await moveTo(from, to);
    await browser.settle();

    assert.deepStrictEqual(
        await treeState(),
        before_,
        'the model must be untouched while the pointer is down'
    );
    const during = await previewState();
    assert.strictEqual(during.overlays, 1, 'the pointer travel should open one preview');
    assert.strictEqual(during.ghosts, 1, 'and draw one ghost');
    assert.strictEqual(during.ghostText, 'Right 2', 'the ghost copies the dragged text');
    assert.strictEqual(during.lines, 1, 'and one hint line');
    assert.strictEqual(during.lineVisible, 'visible', 'the line should point at the drop target');
    assert.strictEqual(during.stroke, STROKE_ALLOWED, 'the drop is allowed, so the line is neutral');

    await releaseAt(to);

    const after_ = await treeState();
    assert.strictEqual(after_.byId.r2?.parent, 'l1', 'the lift is what writes the move');
    const cleared = await previewState();
    assert.strictEqual(cleared.overlays, 0, 'the preview is torn down on release');
    assert.strictEqual(cleared.ghosts, 0, 'the ghost is gone after release');
    assert.strictEqual(cleared.lines, 0, 'the line is gone after release');
});

testWithShot('ui - moveNode: a drag that starts on the root never moves it', async () => {
    await openMap();

    // The root is `dragPlanFor`'s explicit exception: with no pan binding a
    // drag from it resolves to nothing, so neither the tree nor a preview may
    // appear.
    const before_ = await treeState();
    const from = await pointInNode('root', 0.5, 0.5);
    await browser.dragBy(from, 180, 120);

    assert.deepStrictEqual(await treeState(), before_, 'dragging the root must not change the tree');
    const preview = await previewState();
    assert.strictEqual(preview.overlays, 0, 'a root drag never opens a preview');
    assert.strictEqual(preview.ghosts, 0, 'a root drag never builds a ghost');
});

testWithShot('ui - moveNode: a drop on the dragged node itself is refused', async () => {
    await openMap();

    const before_ = await treeState();
    const from = await pointInNode('r2', 0.5, 0.5);
    // A few pixels of travel starts the move; the pointer stays inside the node
    // it is dragging, so the only candidate parent is the node itself.
    const hover = { x: from.x + 6, y: from.y };

    await press(from);
    await moveTo(from, hover, 1);
    await browser.settle();

    const during = await previewState();
    assert.strictEqual(during.lines, 1, 'the refused drop still draws a hint line');
    assert.strictEqual(during.lineVisible, 'visible', 'pointing at the node it refuses');
    assert.strictEqual(during.stroke, STROKE_REFUSED, 'and the line is drawn in the refused colour');

    await releaseAt(hover);

    assert.deepStrictEqual(await treeState(), before_, 'a refused drop must not write the model');
    assert.strictEqual((await previewState()).ghosts, 0, 'and the preview is torn down');
});

testWithShot('ui - moveNode: a drop on a descendant of the dragged node is refused', async () => {
    await openMap();

    const before_ = await treeState();
    const from = await pointInNode('r1', 0.5, 0.5);
    const to = await pointInNode('r1c', 0.5, 0.5);

    await press(from);
    await moveTo(from, to);
    await browser.settle();

    const during = await previewState();
    assert.strictEqual(during.lineVisible, 'visible', 'the refused drop still points at its target');
    assert.strictEqual(during.stroke, STROKE_REFUSED, 'and the line is drawn in the refused colour');

    await releaseAt(to);

    assert.deepStrictEqual(
        await treeState(),
        before_,
        'a drop on a descendant must not write the model'
    );
    assert.strictEqual((await previewState()).ghosts, 0, 'and the preview is torn down');
});
