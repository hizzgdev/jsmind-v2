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
 * 2. The model is written on release, never while the pointer is down, and
 *    only when the hint line was drawn: the ghost must sit wholly on the
 *    candidate parent's outgoing side.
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
    ghost: Box | null;
    line: LineEnds | null;
}

/** The hint line's two ends, in CSS viewport pixels. */
interface LineEnds {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}

/** A painted node's box, in CSS viewport pixels. */
interface Box {
    left: number;
    right: number;
    top: number;
    bottom: number;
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
function fixture(leftGrandchild = false): unknown {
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

    const document_ = {
        format: 'jsmind_v2',
        meta: { name: 'move-node', author: 'tests', version: '1.0' },
        root: 'root',
        nodes: {
            root: node('root', 'Root', null, ['r1', 'r2', 'l1', 'l2'], 0),
            r1: node('r1', 'Right 1', 'root', ['r1c'], 1),
            r1c: node('r1c', 'Right 1 child', 'r1', [], 1),
            r2: node('r2', 'Right 2', 'root', [], 1),
            l1: node('l1', 'Left 1', 'root', leftGrandchild ? ['l1c'] : [], -1),
            l2: node('l2', 'Left 2', 'root', [], -1),
        } as Record<string, FixtureNode>,
        edges: {},
    };
    if (leftGrandchild) {
        // Gives `l1` an expander, which sits just outside its left (outgoing)
        // edge: the one place a pointer can name `l1` as the parent while the
        // ghost, grabbed by its right edge, stays clear of `l1`.
        document_.nodes.l1c = node('l1c', 'Left 1 child', 'l1', [], -1);
    }
    return document_;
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
async function openMap(leftGrandchild = false): Promise<void> {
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
            const mind = jsMind.Serializer.create('json').deserialize(${JSON.stringify(fixture(leftGrandchild))});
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
            ghost: ghost
                ? (() => {
                    const box = ghost.getBoundingClientRect();
                    return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
                })()
                : null,
            line: line
                ? {
                    x1: Number(line.getAttribute('x1')),
                    y1: Number(line.getAttribute('y1')),
                    x2: Number(line.getAttribute('x2')),
                    y2: Number(line.getAttribute('y2')),
                }
                : null,
        };
    })()`);
}

/**
 * The painted box of one node.
 *
 * @param nodeId - Which node to measure.
 * @returns The box, in CSS viewport pixels.
 */
async function boxOfNode(nodeId: string): Promise<Box> {
    const box = await browser.evaluate<Box | null>(`(() => {
        const root = document.getElementById('container').shadowRoot;
        const element = root && root.querySelector('.jsmind-node[data-jm-node-id="${nodeId}"]');
        if (!element) {
            return null;
        }
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    })()`);
    assert.ok(box, `no painted element for node ${nodeId}`);
    return box;
}

/**
 * Presses on one node, drags onto a point of another, and reads the preview
 * while the button is still down, then lifts the button.
 *
 * @param movingId - The node to drag.
 * @param target - A point on the candidate parent.
 * @returns The preview as it stands mid-drag.
 */
async function dragAndHold(movingId: string, target: Point): Promise<PreviewState> {
    const from = await pointInNode(movingId, 0.5, 0.5);
    await press(from);
    await moveTo(from, target);
    await browser.settle();
    const during = await previewState();
    await releaseAt(target);
    return during;
}

/**
 * The painted box of one node's expander.
 *
 * @param nodeId - The node whose expander to measure.
 * @returns The box, in CSS viewport pixels.
 */
async function boxOfExpander(nodeId: string): Promise<Box> {
    const box = await browser.evaluate<Box | null>(`(() => {
        const root = document.getElementById('container').shadowRoot;
        const element = root && root.querySelector('.jsmind-node-expander[data-jm-node-id="${nodeId}"]');
        if (!element || getComputedStyle(element).visibility === 'hidden') {
            return null;
        }
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    })()`);
    assert.ok(box, `no visible expander for node ${nodeId}`);
    return box;
}

/**
 * The centre of a box.
 *
 * @param box - The box to take the centre of.
 * @returns The centre point.
 */
function centreOf(box: Box): Point {
    return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
}

/**
 * Presses at one point, drags to another, and reads the preview while the
 * button is still down, then lifts the button.
 *
 * Unlike {@link dragAndHold}, the press can be off the dragged node's centre,
 * which decides where the ghost sits relative to the pointer.
 *
 * @param grab - Where to press, inside the dragged node.
 * @param target - Where to drag to.
 * @returns The preview as it stands mid-drag.
 */
async function holdFrom(grab: Point, target: Point): Promise<PreviewState> {
    await press(grab);
    await moveTo(grab, target);
    await browser.settle();
    const during = await previewState();
    await releaseAt(target);
    return during;
}


/**
 * What `hitPlacement` answers for a dragged node at a point: the destination a
 * lift there would hand to `moveNode`.
 *
 * @param movingId - The node being dragged.
 * @param point - The pointer position.
 * @returns The placement result.
 */
async function placementAt(
    movingId: string,
    point: Point
): Promise<{ allowed: boolean; dest?: { parentId: string } }> {
    return await browser.evaluate(`window.__jm.commands.hitPlacement(${JSON.stringify(movingId)}, { x: ${point.x}, y: ${point.y} })`);
}

/** Sub-pixel slack for comparing a line end with a box edge. */
const EDGE_TOLERANCE = 0.5;

/**
 * Asserts that a line end sits on one vertical edge of a box.
 *
 * @param actual - The line end's x.
 * @param expected - The box edge's x.
 * @param message - What the comparison means.
 */
function assertOnEdge(actual: number, expected: number, message: string): void {
    assert.ok(
        Math.abs(actual - expected) <= EDGE_TOLERANCE,
        `${message}: x=${actual}, edge=${expected}`
    );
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

testWithShot('ui - moveNode: a drop on another node reparents the dragged node only when the ghost is wholly on its outgoing side', async () => {
    await openMap();

    // Grabbed by its centre and dropped on the middle of `l1`: the ghost lies
    // over `l1`, so there is no hint line and the lift must not attach `r2`.
    const before_ = await treeState();
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('l1', 0.5, 0.5);
    await browser.dragBy(from, to.x - from.x, to.y - from.y);
    assert.deepStrictEqual(await treeState(), before_, 'a lift with the ghost over l1 must not attach r2 to l1');

    // `l1` gets a child so it has an expander, just outside its left
    // (outgoing) edge. Grab `r2` by its right edge so the ghost lies left of
    // the pointer, and drop on that expander: the ghost is wholly left of
    // `l1`, the hint line is drawn, and the lift attaches `r2` to `l1`.
    await openMap(true);
    const parent = await boxOfNode('l1');
    const expander = await boxOfExpander('l1');
    const source = await boxOfNode('r2');
    const grab = { x: source.right - 1, y: (source.top + source.bottom) / 2 };
    const target = centreOf(expander);
    await press(grab);
    await moveTo(grab, target);
    await browser.settle();
    const during = await previewState();
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(during.ghost.right < parent.left, 'the ghost is wholly to the left of l1');
    assert.strictEqual(during.lineVisible, 'visible', 'wholly on the outgoing side, the hint line is drawn');
    await releaseAt(target);

    const state = await treeState();
    assert.strictEqual(state.byId.r2?.parent, 'l1', 'the lift attaches the dragged node to l1');
    assert.deepStrictEqual(
        state.byId.root?.children,
        ['r1', 'l1', 'l2'],
        'the root should no longer list the moved node'
    );
});

testWithShot('ui - moveNode: a drop on the root attaches nothing, because the ghost cannot clear the root', async () => {
    await openMap();

    // Just inside the root's left edge, at its vertical middle: the hit is the
    // root and the x puts the drop side on the left. The pointer is inside the
    // root and inside the ghost, so the ghost overlaps the root and is not
    // wholly on its left (outgoing) side: no hint line, and no move. The root
    // has no expander outside its box, so a pointer drag cannot reach a root
    // child position under this rule.
    const before_ = await treeState();
    const root = await boxOfNode('root');
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('root', 0.04, 0.5);
    await press(from);
    await moveTo(from, to);
    await browser.settle();
    const during = await previewState();
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(
        during.ghost.right > root.left && during.ghost.left < root.right,
        'the ghost overlaps the root horizontally'
    );
    assert.strictEqual(during.lineVisible, 'hidden', 'no hint line to the root');
    await releaseAt(to);

    assert.deepStrictEqual(await treeState(), before_, 'a lift on the root must not move the node or change its side');
});

testWithShot('ui - moveNode: the model is never written while the pointer is down, nor on a lift with no hint line', async () => {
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
    // The ghost is centred on the pointer, which is on `l1`, so the ghost lies
    // over `l1`: an overlapping ghost and parent get no hint line.
    assert.strictEqual(during.lineVisible, 'hidden', 'the ghost overlaps l1, so no hint line is drawn');

    await releaseAt(to);

    // The ghost lies over `l1`, so the hint line was hidden and the lift does
    // not attach `r2` to `l1` either.
    const after_ = await treeState();
    assert.deepStrictEqual(after_, before_, 'with no hint line, the lift does not write a move');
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
    assert.strictEqual(during.lines, 1, 'the preview still holds its hint line element');
    assert.strictEqual(during.lineVisible, 'hidden', 'but the ghost overlaps the node it refuses, so no line is drawn');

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
    assert.strictEqual(during.lineVisible, 'hidden', 'the ghost overlaps the descendant it refuses, so no line is drawn');

    await releaseAt(to);

    assert.deepStrictEqual(
        await treeState(),
        before_,
        'a drop on a descendant must not write the model'
    );
    assert.strictEqual((await previewState()).ghosts, 0, 'and the preview is torn down');
});

testWithShot('ui - moveNode: no hint line and no move while the ghost overlaps a left-branch parent', async () => {
    await openMap();
    const before_ = await treeState();

    // `l1` is on the root's left. Aiming at its incoming (right) half, with the
    // ghost grabbed by its centre, lays the ghost over `l1`. The ghost and the
    // parent overlap, so no line is drawn - even though the drop is allowed.
    const parent = await boxOfNode('l1');
    const target = await pointInNode('l1', 0.9, 0.5);
    const during = await dragAndHold('r2', target);

    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(
        during.ghost.right > parent.left && during.ghost.left < parent.right,
        'the ghost overlaps l1 horizontally'
    );
    assert.strictEqual(during.lineVisible, 'hidden', 'an overlapping ghost and parent get no hint line');
    assert.deepStrictEqual(await treeState(), before_, 'with no hint line, the lift does not attach r2 to l1');
});

testWithShot('ui - moveNode: no hint line and no move while the ghost overlaps a right-branch parent', async () => {
    await openMap();
    const before_ = await treeState();

    // Symmetric: `r1` is on the root's right, and aiming at its incoming (left)
    // half lays the ghost over it.
    const parent = await boxOfNode('r1');
    const target = await pointInNode('r1', 0.1, 0.5);
    const during = await dragAndHold('l1', target);

    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(
        during.ghost.right > parent.left && during.ghost.left < parent.right,
        'the ghost overlaps r1 horizontally'
    );
    assert.strictEqual(during.lineVisible, 'hidden', 'an overlapping ghost and parent get no hint line');
    assert.deepStrictEqual(await treeState(), before_, 'with no hint line, the lift does not attach l1 to r1');
});

testWithShot('ui - moveNode: no hint line while the ghost overlaps the root', async () => {
    await openMap();

    const root = await boxOfNode('root');

    const leftHalf = await pointInNode('root', 0.1, 0.5);
    const left = await dragAndHold('r2', leftHalf);
    assert.ok(left.ghost, 'the ghost is on the page mid-drag');
    assert.ok(
        left.ghost.right > root.left && left.ghost.left < root.right,
        'the ghost overlaps the root horizontally'
    );
    assert.strictEqual(left.lineVisible, 'hidden', 'on the left half of the root, the overlapping ghost gets no line');

    await openMap();
    const rightHalf = await pointInNode('root', 0.9, 0.5);
    const right = await dragAndHold('l1', rightHalf);
    assert.ok(right.ghost, 'the ghost is on the page mid-drag');
    assert.ok(
        right.ghost.right > root.left && right.ghost.left < root.right,
        'the ghost overlaps the root horizontally'
    );
    assert.strictEqual(right.lineVisible, 'hidden', 'on the right half of the root, the overlapping ghost gets no line');
});

testWithShot('ui - moveNode: a left-branch parent clear of the ghost gets a line from its left (outgoing) edge, and the lift attaches', async () => {
    // `l1` gets a child so it has an expander, just outside its left edge.
    await openMap(true);

    // Grab `r2` by its right edge, so the ghost lies to the left of the
    // pointer, and put the pointer on `l1`'s expander. The drop names `l1`,
    // while the ghost stays wholly to the left of `l1`.
    const parent = await boxOfNode('l1');
    const expander = await boxOfExpander('l1');
    const source = await boxOfNode('r2');
    const grab = { x: source.right - 1, y: (source.top + source.bottom) / 2 };
    const target = centreOf(expander);
    const placement = await placementAt('r2', target);
    const during = await holdFrom(grab, target);

    assert.strictEqual(placement.allowed, true, 'the expander of l1 is a valid drop');
    assert.strictEqual(placement.dest?.parentId, 'l1', 'and names l1 as the parent');
    assert.strictEqual(during.ghostText, 'Right 2', 'the ghost is the dragged node');
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(during.ghost.right < parent.left, 'the ghost is wholly to the left of l1');
    assert.strictEqual(during.lineVisible, 'visible', 'clear of l1, the hint line is drawn');
    assert.ok(during.line, 'the hint line has ends');
    assertOnEdge(during.line.x2, parent.left, 'x2 should sit on the left (outgoing) edge of l1');
    assertOnEdge(during.line.x1, during.ghost.right, 'x1 should sit on the ghost edge facing l1');
    assert.ok(
        during.line.x1 < during.line.x2,
        `left branch: A.incoming.x < B.outgoing.x (x1=${during.line.x1}, x2=${during.line.x2})`
    );
    // holdFrom lifted the button at the expander.
    assert.strictEqual((await treeState()).byId.r2?.parent, 'l1', 'with the hint line drawn, the lift attaches r2 to l1');
});

testWithShot('ui - moveNode: a right-branch parent clear of the ghost gets a line from its right (outgoing) edge, and the lift attaches', async () => {
    await openMap();

    // Symmetric: grab `l1` by its left edge and put the pointer on `r1`'s
    // expander, just outside `r1`'s right edge.
    const parent = await boxOfNode('r1');
    const expander = await boxOfExpander('r1');
    const source = await boxOfNode('l1');
    const grab = { x: source.left + 1, y: (source.top + source.bottom) / 2 };
    const target = centreOf(expander);
    const placement = await placementAt('l1', target);
    const during = await holdFrom(grab, target);

    assert.strictEqual(placement.allowed, true, 'the expander of r1 is a valid drop');
    assert.strictEqual(placement.dest?.parentId, 'r1', 'and names r1 as the parent');
    assert.strictEqual(during.ghostText, 'Left 1', 'the ghost is the dragged node');
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.ok(during.ghost.left > parent.right, 'the ghost is wholly to the right of r1');
    assert.strictEqual(during.lineVisible, 'visible', 'clear of r1, the hint line is drawn');
    assert.ok(during.line, 'the hint line has ends');
    assertOnEdge(during.line.x2, parent.right, 'x2 should sit on the right (outgoing) edge of r1');
    assertOnEdge(during.line.x1, during.ghost.left, 'x1 should sit on the ghost edge facing r1');
    assert.ok(
        during.line.x1 > during.line.x2,
        `right branch: A.incoming.x > B.outgoing.x (x1=${during.line.x1}, x2=${during.line.x2})`
    );
    // holdFrom lifted the button at the expander.
    assert.strictEqual((await treeState()).byId.l1?.parent, 'r1', 'with the hint line drawn, the lift attaches l1 to r1');
});
