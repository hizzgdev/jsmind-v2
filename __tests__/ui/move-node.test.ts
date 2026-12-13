/**
 * @fileoverview The `editing` group's moveNode drag, end to end in a real
 * browser.
 *
 * @remarks
 * Every other moveNode test stops at the session's state machine or at the
 * placement query. This one drives the shipped pointer path instead: a real
 * mouse presses a node, Chrome turns the travel into pointermove events, the
 * session classifies the hit, builds the ghost and the hint line, asks
 * `dragPlacement` with the ghost box on every move, and only the lift hands the destination to
 * `mind.moveNode`. Four contracts are asserted:
 *
 * 1. The parent a lift attaches to is chosen from the ghost, not from the
 *    pointer: among the nodes that may be a parent (not the dragged node, not
 *    its descendants, not hidden ones; the root may), it is the one whose
 *    outgoing point - `arranger.calculateNodeOutgoingPoint`, the root's centre -
 *    is nearest to the ghost's incoming point, the midpoint of the ghost edge
 *    facing the root.
 * 2. The hint line runs from that incoming point to that outgoing point, and
 *    the model is written on release, never while the pointer is down, with
 *    exactly the parent the line ends on.
 * 3. A drag that starts on the root never moves it.
 * 4. When the line ends on a node that shows no expander of its own — a leaf,
 *    which the lift is about to make a parent — the preview draws a translucent
 *    copy of the control where the real one will appear, scaled with the map,
 *    and takes it away as soon as the line leaves that node. Both drawings are
 *    covered: the default `char` glyph, and the `number` count a map created
 *    with `view.expander.style: 'number'` wears, which has to match what
 *    `src/view/view-styles.ts` draws for a real control.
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

/** Class on the stand-in expander drawn beside a target without one. */
const EXPANDER = '.jsmind-interact-expander';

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
    expanders: number;
    expander: ExpanderState | null;
}

/** The stand-in expander the overlay may be showing. */
interface ExpanderState {
    visible: boolean;
    opacity: string;
    text: string | null;
    box: Box;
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

/** How an expander is drawn: its text and the stylesheet's sizing of it. */
interface ExpanderFace {
    text: string | null;
    fontSize: string;
    lineHeight: string;
    borderTopWidth: string;
    borderTopColor: string;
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
 * @param style - The document's own `style` declaration, when a case needs a
 * theme other than the built-in one. Absent leaves the field out, which is what
 * a map carrying no style declaration looks like.
 * @returns The document, ready to be deserialised in the page.
 */
function fixture(style?: Record<string, unknown>): unknown {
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
        // Only a case that wants a non-default theme passes one, so every other
        // case keeps deserialising a document with no style declaration.
        ...(style ? { style } : {}),
        meta: { name: 'move-node', author: 'tests', version: '1.0' },
        root: 'root',
        nodes: {
            root: node('root', 'Root', null, ['r1', 'r2', 'l1', 'l2'], 0),
            r1: node('r1', 'Right 1', 'root', ['r1c'], 1),
            r1c: node('r1c', 'Right 1 child', 'r1', [], 1),
            r2: node('r2', 'Right 2', 'root', [], 1),
            l1: node('l1', 'Left 1', 'root', [], -1),
            l2: node('l2', 'Left 2', 'root', [], -1),
        } as Record<string, FixtureNode>,
        edges: {},
    };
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

/**
 * Opens the fixture on a fresh page and attaches the `editing` group.
 *
 * @param options - Extra `create` options, serialised into the page. Empty is
 * what a bare `create(container)` resolves to, so only a case that wants a
 * non-default map has to pass anything.
 * @param style - The document's own `style` declaration, for a case that needs
 * a theme other than the built-in one.
 */
async function openMap(
    options: Record<string, unknown> = {},
    style?: Record<string, unknown>
): Promise<void> {
    await browser.setViewport(VIEWPORT.width, VIEWPORT.height);
    await browser.setContent(
        `<div id="container" style="width:${HOST.width}px;height:${HOST.height}px"></div>`
    );
    await browser.loadBundle();
    await loadInteractBundle();
    await browser.evaluate(
        `(async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container, ${JSON.stringify(options)});
            const mind = jsMind.Serializer.create('json').deserialize(${JSON.stringify(fixture(style))});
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
 * @returns Counts plus the line's visibility and stroke, and the stand-in
 * expander when the page holds one.
 */
async function previewState(): Promise<PreviewState> {
    return await browser.evaluate<PreviewState>(`(() => {
        const line = document.querySelector('${LINE} line');
        const ghost = document.querySelector('${GHOST}');
        const expander = document.querySelector('${EXPANDER}');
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
            expanders: document.querySelectorAll('${EXPANDER}').length,
            expander: expander
                ? (() => {
                    const box = expander.getBoundingClientRect();
                    return {
                        visible: getComputedStyle(expander).visibility !== 'hidden',
                        opacity: getComputedStyle(expander).opacity,
                        text: expander.textContent,
                        box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom },
                    };
                })()
                : null,
        };
    })()`);
}

/**
 * The painted box of one node's real expander element.
 *
 * @remarks
 * A leaf keeps its control in the document with `visibility: hidden` and parked
 * at `(0, 0)`, so only the size this returns is meaningful for one - that size
 * is the control's own, though, scaled with everything else the map paints.
 *
 * @param nodeId - Which node's expander to measure.
 * @returns The box, in CSS viewport pixels.
 */
async function boxOfExpander(nodeId: string): Promise<Box> {
    const box = await browser.evaluate<Box | null>(`(() => {
        const root = document.getElementById('container').shadowRoot;
        const element = root && root.querySelector('.jsmind-node-expander[data-jm-node-id="${nodeId}"]');
        if (!element) {
            return null;
        }
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
    })()`);
    assert.ok(box, `no expander element for node ${nodeId}`);
    return box;
}

/**
 * How one expander element is drawn.
 *
 * @remarks
 * The sizes are read from computed style rather than from the declarations
 * either side writes, which is the point: the stand-in in the host page and the
 * real control inside the shadow root are written by two different files, and
 * only the element the browser laid out says whether the two agree.
 *
 * @param element - A JS expression in the page that yields the element, so one
 * helper serves the stand-in in the document and the control in the shadow
 * root.
 * @returns The text and the computed sizing.
 */
async function faceOf(element: string): Promise<ExpanderFace> {
    const face = await browser.evaluate<ExpanderFace | null>(`(() => {
        const found = ${element};
        if (!found) {
            return null;
        }
        const style = getComputedStyle(found);
        return {
            text: found.textContent,
            fontSize: style.fontSize,
            lineHeight: style.lineHeight,
            borderTopWidth: style.borderTopWidth,
            borderTopColor: style.borderTopColor,
        };
    })()`);
    assert.ok(face, `no expander element for ${element}`);
    return face;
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
 * The centre of a box.
 *
 * @param box - The box to take the centre of.
 * @returns The centre point.
 */
function centreOf(box: Box): Point {
    return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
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


/** Default expander size, from `DEFAULT_OPTIONS.layout.expanderSize`. */
const EXPANDER_SIZE = 13;

/** Sub-pixel slack for comparing a line end with an arranger point. */
const POINT_TOLERANCE = 0.5;

/** Slack for comparing the stand-in expander's box with the real one's. */
const BOX_TOLERANCE = 1;

/** The ids the outgoing-point reader looks at. */
const ALL_IDS = ['root', 'r1', 'r1c', 'r2', 'l1', 'l2'] as const;

/**
 * The outgoing point of every node, read from the painted DOM the way the
 * arranger places it: the root's centre; for another node, the outer edge of
 * its expander when it has one, else one expander size beyond its outgoing
 * edge. y is the node's vertical centre.
 *
 * @remarks
 * The expander's width is measured rather than assumed, because a zoomed map
 * paints the control wider or narrower than the layout's 13 pixels.
 *
 * @returns Node id to outgoing point, in CSS viewport pixels.
 */
async function outgoingPoints(): Promise<Record<string, Point>> {
    return await browser.evaluate<Record<string, Point>>(`(() => {
        const root = document.getElementById('container').shadowRoot;
        const box = (selector) => {
            const element = root.querySelector(selector);
            if (!element || getComputedStyle(element).visibility === 'hidden') {
                return null;
            }
            const r = element.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        };
        const painted = root.querySelector('.jsmind-node-expander');
        const expanderSize = painted
            ? painted.getBoundingClientRect().width
            : ${EXPANDER_SIZE};
        const rootBox = box('.jsmind-node[data-jm-node-id="root"]');
        const rootCentre = (rootBox.left + rootBox.right) / 2;
        const result = {};
        for (const id of ${JSON.stringify(ALL_IDS)}) {
            const node = box('.jsmind-node[data-jm-node-id="' + id + '"]');
            if (!node) {
                continue;
            }
            const y = (node.top + node.bottom) / 2;
            if (id === 'root') {
                result[id] = { x: rootCentre, y };
                continue;
            }
            const onRight = (node.left + node.right) / 2 > rootCentre;
            const expander = box('.jsmind-node-expander[data-jm-node-id="' + id + '"]');
            let x;
            if (expander) {
                x = onRight ? expander.right : expander.left;
            } else {
                x = onRight ? node.right + expanderSize : node.left - expanderSize;
            }
            result[id] = { x, y };
        }
        return result;
    })()`);
}

/**
 * The box a node's real expander would fill, from its outgoing point.
 *
 * @remarks
 * `calculateNodeExpanderPoint` puts the control in the gap between the node and
 * its outgoing point: the outgoing point is the outer edge of that gap, the
 * node's own edge the inner one, and the control is one expander wide, centred
 * on the node's vertical middle.
 *
 * @param node - The node's painted box.
 * @param outgoing - Its outgoing point.
 * @param size - The expander's painted side length.
 * @returns The box the control would fill, in CSS viewport pixels.
 */
function expanderBoxFor(node: Box, outgoing: Point, size: number): Box {
    const centreX = (node.left + node.right) / 2;
    const left = outgoing.x > centreX ? outgoing.x - size : outgoing.x;
    return { left, right: left + size, top: outgoing.y - size / 2, bottom: outgoing.y + size / 2 };
}

/**
 * Asserts that two boxes cover the same area.
 *
 * @param actual - The box that was measured.
 * @param expected - The box it should match.
 * @param message - What the comparison means.
 */
function assertSameBox(actual: Box, expected: Box, message: string): void {
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= BOX_TOLERANCE;
    assert.ok(
        near(actual.left, expected.left)
            && near(actual.top, expected.top)
            && near(actual.right, expected.right)
            && near(actual.bottom, expected.bottom),
        `${message}: (${actual.left}, ${actual.top})-(${actual.right}, ${actual.bottom}) against`
            + ` (${expected.left}, ${expected.top})-(${expected.right}, ${expected.bottom})`
    );
}

/**
 * The midpoint of the ghost edge facing the root.
 *
 * @param ghost - The ghost box.
 * @param rootCentreX - The root's horizontal centre.
 * @returns The incoming point.
 */
function ghostIncoming(ghost: Box, rootCentreX: number): Point {
    const centreX = (ghost.left + ghost.right) / 2;
    return {
        x: centreX >= rootCentreX ? ghost.left : ghost.right,
        y: (ghost.top + ghost.bottom) / 2,
    };
}

/**
 * Presses on the centre of one node, drags so that the ghost's top-left corner
 * lands on `ghostAt`, and reads the preview while the button is still down.
 * The button stays down: call {@link releaseAt} after checking the preview.
 *
 * @param movingId - The node to drag.
 * @param ghostAt - Where the ghost's top-left corner should be.
 * @returns The preview mid-drag, and the pointer position.
 */
async function dragGhostTo(
    movingId: string,
    ghostAt: Point
): Promise<{ during: PreviewState; pointer: Point }> {
    const source = await boxOfNode(movingId);
    const grab = centreOf(source);
    const pointer = {
        x: ghostAt.x + (grab.x - source.left),
        y: ghostAt.y + (grab.y - source.top),
    };
    await press(grab);
    await moveTo(grab, pointer);
    await browser.settle();
    const during = await previewState();
    return { during, pointer };
}

/**
 * What is under a viewport point, by the `hitTarget` rules.
 *
 * @param point - The point.
 * @returns The hit.
 */
async function hitAt(point: Point): Promise<{ target: string; nodeId?: string }> {
    return await browser.evaluate(`window.__jm.commander.hitTarget({ x: ${point.x}, y: ${point.y} })`);
}

/**
 * Asserts that a line end is at a point.
 *
 * @param actual - The line end.
 * @param expected - The point it should meet.
 * @param message - What the comparison means.
 */
function assertAtPoint(actual: Point, expected: Point, message: string): void {
    assert.ok(
        Math.abs(actual.x - expected.x) <= POINT_TOLERANCE
            && Math.abs(actual.y - expected.y) <= POINT_TOLERANCE,
        `${message}: line end (${actual.x}, ${actual.y}), point (${expected.x}, ${expected.y})`
    );
}

/**
 * Euclidean distance between two points.
 *
 * @param a - First point.
 * @param b - Second point.
 * @returns The distance.
 */
function distanceBetween(a: Point, b: Point): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

testWithShot('ui - moveNode: the hint line joins the ghost incoming point to the outgoing point of a leaf, and the lift attaches to that leaf', async () => {
    await openMap();

    // Drag `r2` (right side) out to the left, past the left-side leaves, so
    // the ghost's incoming point - its right edge, since the ghost is left of
    // the root - sits just left of `l1`'s outgoing point. The pointer is at the
    // ghost's centre, well left of `l1`, over the background.
    const outs = await outgoingPoints();
    const source = await boxOfNode('r2');
    const width = source.right - source.left;
    const height = source.bottom - source.top;
    const ghostAt = { x: outs.l1!.x - 10 - width, y: outs.l1!.y - height / 2 };
    const { during, pointer } = await dragGhostTo('r2', ghostAt);

    assert.strictEqual((await hitAt(pointer)).target, 'background', 'the pointer is not on l1');
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.strictEqual(during.lineVisible, 'visible', 'the hint line is drawn');
    assert.ok(during.line, 'the hint line has ends');
    const rootBox = await boxOfNode('root');
    const incoming = ghostIncoming(during.ghost, (rootBox.left + rootBox.right) / 2);
    assertAtPoint({ x: during.line.x1, y: during.line.y1 }, incoming, 'x1/y1 is the ghost edge facing the root');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.l1!, 'x2/y2 is the outgoing point of the leaf l1');
    assert.deepStrictEqual((await treeState()).byId.r2?.parent, 'root', 'nothing is written while the pointer is down');

    await releaseAt(pointer);

    assert.strictEqual((await treeState()).byId.r2?.parent, 'l1', 'the lift attaches r2 to the leaf l1');
});

testWithShot('ui - moveNode: a right-side leaf is reached the same way, from the ghost edge facing the root', async () => {
    await openMap();

    // Symmetric: drag `l2` to the right of `r2`, a leaf on the right.
    const outs = await outgoingPoints();
    const source = await boxOfNode('l2');
    const height = source.bottom - source.top;
    const ghostAt = { x: outs.r2!.x + 10, y: outs.r2!.y - height / 2 };
    const { during, pointer } = await dragGhostTo('l2', ghostAt);

    assert.strictEqual((await hitAt(pointer)).target, 'background', 'the pointer is not on r2');
    assert.ok(during.ghost, 'the ghost is on the page mid-drag');
    assert.strictEqual(during.lineVisible, 'visible', 'the hint line is drawn');
    assert.ok(during.line, 'the hint line has ends');
    const rootBox = await boxOfNode('root');
    const incoming = ghostIncoming(during.ghost, (rootBox.left + rootBox.right) / 2);
    assertAtPoint({ x: during.line.x1, y: during.line.y1 }, incoming, 'x1/y1 is the ghost left edge, facing the root');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.r2!, 'x2/y2 is the outgoing point of the leaf r2');

    await releaseAt(pointer);

    assert.strictEqual((await treeState()).byId.l2?.parent, 'r2', 'the lift attaches l2 to the leaf r2');
});

testWithShot('ui - moveNode: near the root centre the line ends on the root centre, and the lift joins the half the ghost is on', async () => {
    await openMap();

    // Ghost just right of the root, its incoming (left) edge close to the root
    // centre.
    const outs = await outgoingPoints();
    const rootCentre = outs.root!;
    const source = await boxOfNode('l1');
    const height = source.bottom - source.top;
    const right = await dragGhostTo('l1', { x: rootCentre.x + 12, y: rootCentre.y - height / 2 });
    assert.strictEqual(right.during.lineVisible, 'visible', 'a hint line to the root is drawn');
    assert.ok(right.during.line);
    assertAtPoint(
        { x: right.during.line.x2, y: right.during.line.y2 },
        rootCentre,
        'x2/y2 is the root centre'
    );
    await releaseAt(right.pointer);
    let state = await treeState();
    assert.strictEqual(state.byId.l1?.parent, 'root', 'the lift attaches l1 to the root');
    assert.strictEqual(state.byId.l1?.side, 1, 'the ghost centre is right of the root centre: right side');

    await openMap();
    const width = source.right - source.left;
    const left = await dragGhostTo('r2', { x: rootCentre.x - 12 - width, y: rootCentre.y - height / 2 });
    assert.strictEqual(left.during.lineVisible, 'visible', 'a hint line to the root is drawn');
    assert.ok(left.during.line);
    assertAtPoint(
        { x: left.during.line.x2, y: left.during.line.y2 },
        rootCentre,
        'x2/y2 is the root centre'
    );
    await releaseAt(left.pointer);
    state = await treeState();
    assert.strictEqual(state.byId.r2?.parent, 'root', 'the lift attaches r2 to the root');
    assert.strictEqual(state.byId.r2?.side, -1, 'the ghost centre is left of the root centre: left side');
});

testWithShot('ui - moveNode: among several possible parents the nearest outgoing point wins', async () => {
    await openMap();

    // Put the ghost's incoming point between the root centre and r1's outgoing
    // point, a little closer to r1. Candidates for `l2`: root, r1, r1c, r2.
    const outs = await outgoingPoints();
    const source = await boxOfNode('l2');
    const height = source.bottom - source.top;
    const midX = (outs.root!.x + outs.r1!.x) / 2 + 8;
    const { during, pointer } = await dragGhostTo('l2', { x: midX, y: outs.r1!.y - height / 2 });
    assert.ok(during.ghost && during.line, 'ghost and line are on the page');
    const rootBox = await boxOfNode('root');
    const incoming = ghostIncoming(during.ghost, (rootBox.left + rootBox.right) / 2);
    const distances = ['root', 'r1', 'r1c', 'r2']
        .map((id) => ({ id, d: distanceBetween(incoming, outs[id]!) }))
        .sort((a, b) => a.d - b.d);
    assert.strictEqual(distances[0]!.id, 'r1', `r1 should be nearest: ${JSON.stringify(distances)}`);
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.r1!, 'the line ends on r1, the nearest outgoing point');
    await releaseAt(pointer);
    assert.strictEqual((await treeState()).byId.l2?.parent, 'r1', 'the lift attaches l2 to r1');

    // Move the incoming point a little the other way: the root becomes nearest.
    await openMap();
    const nearerRootX = (outs.root!.x + outs.r1!.x) / 2 - 8;
    // Ghost is right of root, incoming = left edge.
    const second = await dragGhostTo('l2', { x: nearerRootX, y: outs.r1!.y - height / 2 });
    assert.ok(second.during.ghost && second.during.line, 'ghost and line are on the page');
    const incoming2 = ghostIncoming(second.during.ghost, (rootBox.left + rootBox.right) / 2);
    const distances2 = ['root', 'r1', 'r1c', 'r2']
        .map((id) => ({ id, d: distanceBetween(incoming2, outs[id]!) }))
        .sort((a, b) => a.d - b.d);
    assert.strictEqual(distances2[0]!.id, 'root', `root should be nearest: ${JSON.stringify(distances2)}`);
    assertAtPoint({ x: second.during.line.x2, y: second.during.line.y2 }, outs.root!, 'the line ends on the root centre');
    await releaseAt(second.pointer);
    assert.strictEqual((await treeState()).byId.l2?.parent, 'root', 'the lift attaches l2 to the root');
});

testWithShot('ui - moveNode: the dragged node and its descendants are never the parent', async () => {
    await openMap();

    // Drag `r1` so the ghost's incoming point is right at `r1c`'s outgoing
    // point. `r1c` is a descendant of `r1`, so the line goes to the next
    // nearest candidate instead.
    const outs = await outgoingPoints();
    const source = await boxOfNode('r1');
    const height = source.bottom - source.top;
    const { during, pointer } = await dragGhostTo('r1', { x: outs.r1c!.x + 5, y: outs.r1c!.y - height / 2 });
    assert.ok(during.ghost && during.line, 'ghost and line are on the page');
    assert.strictEqual(during.lineVisible, 'visible');
    const end = { x: during.line.x2, y: during.line.y2 };
    assert.ok(distanceBetween(end, outs.r1c!) > POINT_TOLERANCE, 'the line does not end on the descendant r1c');
    assert.ok(distanceBetween(end, outs.r1!) > POINT_TOLERANCE, 'the line does not end on the dragged node r1');
    await releaseAt(pointer);
    const parent = (await treeState()).byId.r1?.parent;
    assert.ok(parent !== 'r1c' && parent !== 'r1', `r1 is not attached to itself or its descendant (parent=${parent})`);
});

testWithShot('ui - moveNode: the model is never written while the pointer is down', async () => {
    await openMap();

    const before_ = await treeState();
    const from = await pointInNode('r2', 0.5, 0.5);
    const to = await pointInNode('l1', 0.5, 0.5);

    await press(from);
    assert.deepStrictEqual(await treeState(), before_, 'a press must not write the model');
    assert.strictEqual((await previewState()).ghosts, 0, 'a press alone must not build a ghost');

    await moveTo(from, to);
    await browser.settle();

    assert.deepStrictEqual(await treeState(), before_, 'the model must be untouched while the pointer is down');
    const during = await previewState();
    assert.strictEqual(during.overlays, 1, 'the pointer travel should open one preview');
    assert.strictEqual(during.ghosts, 1, 'and draw one ghost');
    assert.strictEqual(during.ghostText, 'Right 2', 'the ghost copies the dragged text');
    assert.strictEqual(during.lines, 1, 'and one hint line');

    await releaseAt(to);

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

testWithShot('ui - moveNode: a leaf drop target gets a translucent expander where the real one will appear', async () => {
    await openMap();

    // The same drag as the first case: the line joins the leaf `l1`, which
    // shows no expander of its own until the lift gives it a child.
    const outs = await outgoingPoints();
    const source = await boxOfNode('r2');
    const width = source.right - source.left;
    const height = source.bottom - source.top;
    const { during, pointer } = await dragGhostTo('r2', {
        x: outs.l1!.x - 10 - width,
        y: outs.l1!.y - height / 2,
    });

    assert.strictEqual(during.lineVisible, 'visible', 'the line is drawn to the leaf');
    assert.ok(during.line, 'the hint line has ends');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.l1!, 'the line ends on the leaf l1');
    assert.ok(during.expander, 'a stand-in expander appears beside the leaf');
    assert.strictEqual(during.expander.visible, true, 'the stand-in is on screen');
    assert.ok(
        Number(during.expander.opacity) < 1,
        `the stand-in is translucent, not solid: ${during.expander.opacity}`
    );
    assert.strictEqual(during.expander.text, '\u229D', 'it wears the glyph the real control will wear');

    // Where the real one belongs: the arranger's expander point for `l1`,
    // which the outgoing point and the control's own painted size both pin.
    const leaf = await boxOfNode('l1');
    const realBox = await boxOfExpander('l1');
    const size = realBox.right - realBox.left;
    assertSameBox(
        during.expander.box,
        expanderBoxFor(leaf, outs.l1!, size),
        'the stand-in covers the box the real expander will'
    );

    await releaseAt(pointer);

    const after = await previewState();
    assert.strictEqual(after.expanders, 0, 'the stand-in leaves the page with the preview');
    assert.strictEqual((await treeState()).byId.r2?.parent, 'l1', 'the lift still attaches r2 to the leaf');
});

testWithShot('ui - moveNode: a target that already wears an expander gets no stand-in', async () => {
    await openMap();

    // `r1` has a child, so it shows a real expander: put the line on it with
    // the geometry the nearest-outgoing-point case uses.
    const outs = await outgoingPoints();
    const source = await boxOfNode('l2');
    const height = source.bottom - source.top;
    const midX = (outs.root!.x + outs.r1!.x) / 2 + 8;
    const { during, pointer } = await dragGhostTo('l2', { x: midX, y: outs.r1!.y - height / 2 });

    assert.strictEqual(during.lineVisible, 'visible', 'the hint line is drawn');
    assert.ok(during.line, 'the hint line has ends');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.r1!, 'the line ends on r1');
    assert.ok(
        !during.expander?.visible,
        `no stand-in beside a node that already wears one: ${JSON.stringify(during.expander)}`
    );

    await releaseAt(pointer);

    assert.strictEqual((await treeState()).byId.l2?.parent, 'r1', 'the lift attaches l2 to r1');
});

testWithShot('ui - moveNode: the stand-in follows the line and leaves with the preview', async () => {
    await openMap();

    const outs = await outgoingPoints();
    const source = await boxOfNode('l2');
    const height = source.bottom - source.top;
    const grab = centreOf(source);

    // Over the leaf `r2` first, so the stand-in is up.
    const { during, pointer } = await dragGhostTo('l2', {
        x: outs.r2!.x + 10,
        y: outs.r2!.y - height / 2,
    });
    assert.ok(during.line, 'the hint line has ends');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, outs.r2!, 'the line ends on the leaf r2');
    assert.ok(during.expander?.visible, 'the stand-in is up beside r2');

    // Then move the ghost onto `r1`, which has a child: same line machinery,
    // and the stand-in has to go.
    const midX = (outs.root!.x + outs.r1!.x) / 2 + 8;
    const movedTo = { x: midX, y: outs.r1!.y - height / 2 };
    await moveTo(pointer, {
        x: movedTo.x + (grab.x - source.left),
        y: movedTo.y + (grab.y - source.top),
    });
    await browser.settle();

    const moved = await previewState();
    assert.ok(moved.line, 'the hint line has ends after the move');
    assertAtPoint({ x: moved.line.x2, y: moved.line.y2 }, outs.r1!, 'the line ends on r1 now');
    assert.ok(
        !moved.expander?.visible,
        `the stand-in is gone once the line leaves the leaf: ${JSON.stringify(moved.expander)}`
    );

    await releaseAt(pointer);

    const after = await previewState();
    assert.strictEqual(after.overlays, 0, 'the preview is torn down on release');
    assert.strictEqual(after.expanders, 0, 'and nothing of the stand-in is left on the page');
});

testWithShot('ui - moveNode: at a zoom that is not 1 the stand-in keeps the real expander size', async () => {
    await openMap();

    // Zoom out, so a stand-in that ignored the scale would stand out: the
    // control is painted smaller than its 13 layout pixels here.
    await browser.evaluate(
        `(async () => {
            window.__jm.commander.zoomTo(0.8);
            return true;
        })()`,
        true
    );
    await browser.settle();

    const outs = await outgoingPoints();
    const source = await boxOfNode('r2');
    const width = source.right - source.left;
    const height = source.bottom - source.top;
    const { during, pointer } = await dragGhostTo('r2', {
        x: outs.l1!.x - 10 - width,
        y: outs.l1!.y - height / 2,
    });

    assert.ok(during.expander?.visible, 'the stand-in appears beside the leaf at this zoom too');

    const leaf = await boxOfNode('l1');
    const realBox = await boxOfExpander('l1');
    const size = realBox.right - realBox.left;
    assert.ok(
        Math.abs(size - EXPANDER_SIZE) > BOX_TOLERANCE,
        `the map really is painted at a zoom, or this case proves nothing: ${size}px`
    );
    assertSameBox(
        during.expander.box,
        expanderBoxFor(leaf, outs.l1!, size),
        'the stand-in is the size of the real expander at this zoom'
    );

    await releaseAt(pointer);
});

testWithShot('ui - moveNode: a line that ends on the root shows no stand-in expander', async () => {
    await openMap();

    // The root has no expander element at all, and it is the one parent that
    // must never be previewed as gaining one.
    const outs = await outgoingPoints();
    const rootCentre = outs.root!;
    const source = await boxOfNode('l1');
    const height = source.bottom - source.top;
    const { during, pointer } = await dragGhostTo('l1', {
        x: rootCentre.x + 12,
        y: rootCentre.y - height / 2,
    });

    assert.strictEqual(during.lineVisible, 'visible', 'a hint line to the root is drawn');
    assert.ok(during.line, 'the hint line has ends');
    assertAtPoint({ x: during.line.x2, y: during.line.y2 }, rootCentre, 'the line ends on the root centre');
    assert.ok(
        !during.expander?.visible,
        `the root never gets a stand-in: ${JSON.stringify(during.expander)}`
    );

    await releaseAt(pointer);

    assert.strictEqual((await treeState()).byId.l1?.parent, 'root', 'the lift attaches l1 to the root');
});

testWithShot('ui - moveNode: a number-style target gets the stand-in the stylesheet draws', async () => {
    // The same drag as the char case, on a map created with the other drawing:
    // the only thing that differs is what the copy wears.
    //
    // The map also carries a non-default expander theme. On the built-in one
    // `--jm-expander-font-size` / `-line-height` / `-border-width` are exactly
    // the fallbacks `src/interact/preview.ts` writes (8px / 11px / 1px), so a
    // copy that stopped reading the host would still match. These three values
    // differ from those fallbacks on purpose: the host read is what this case
    // has to fail without.
    await openMap(
        { view: { expander: { style: 'number' } } },
        { expander: { fontSize: 10, lineHeight: 13, borderWidth: 2 } }
    );

    // `r1` has a child, so the map paints it a real number expander: the
    // stylesheet's own drawing, which the stand-in has to reproduce. It reads
    // "1" - the same count the lift is about to give the leaf - so the two
    // faces are comparable whole.
    const real = await faceOf(
        `document.getElementById('container').shadowRoot
            .querySelector('.jsmind-node-expander-number[data-jm-node-id="r1"]')`
    );

    const outs = await outgoingPoints();
    const source = await boxOfNode('r2');
    const width = source.right - source.left;
    const height = source.bottom - source.top;
    const { during, pointer } = await dragGhostTo('r2', {
        x: outs.l1!.x - 10 - width,
        y: outs.l1!.y - height / 2,
    });

    assert.strictEqual(during.lineVisible, 'visible', 'the line is drawn to the leaf');
    assert.ok(during.expander?.visible, 'a stand-in appears beside the leaf');

    const standIn = await faceOf(`document.querySelector('${EXPANDER}')`);
    assert.strictEqual(standIn.text, '1', 'the lift gives the leaf its first child, so the count says 1');
    // Font size, line height, border width and the border's colour are written
    // twice - read out of the host by `src/interact/preview.ts`, declared for
    // the control by `src/view/view-styles.ts` - and reading both elements back is
    // what makes a change to either copy fail here instead of shipping.
    assert.deepStrictEqual(
        standIn,
        real,
        'the stand-in is drawn the way the stylesheet draws a real number expander'
    );

    await releaseAt(pointer);

    assert.strictEqual((await treeState()).byId.r2?.parent, 'l1', 'the lift still attaches r2 to the leaf');
});
