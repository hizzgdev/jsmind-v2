/**
 * @fileoverview What a relayout does to the viewport, measured through the view.
 *
 * @remarks
 * A relayout rewrites the centring offset the renderer adds to every node, so
 * without a compensation the whole map moves on screen even though the viewport
 * state did not change - the jump a reader reports as "it went back to the
 * centre". These cases pin the compensation from both ends: a node whose layout
 * point did not move keeps its screen position, and the viewport does not fall
 * back to the identity.
 *
 * jsdom has no layout engine, so the inner box is given a fixed size and node
 * measurement is stubbed. Without both every coordinate would be zero and the
 * assertions would hold whatever a relayout does. The screen position is
 * computed from the two numbers the library publishes - the node's canvas
 * coordinate (`style.left`/`top`) and `getViewport()` - with the transform's
 * own definition, `screen = scale * (canvas - origin)`.
 */

import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import JsMind from '../../src/application/jsmind.ts';
import { DomUtility } from '../../src/common/dom.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import { JmNodeSide } from '../../src/model/data/node.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';

/**
 * The shadow root the view renders into.
 *
 * @returns The open shadow root of the playground container.
 */
function viewRoot(): ShadowRoot {
    const root = document.getElementById(JSMIND_CONTAINER_ID)?.shadowRoot;
    assert.ok(root, 'the view must render into an open shadow root');
    return root;
}

/**
 * The inner box the viewport transform moves.
 *
 * @returns The `.jsmind-inner` element.
 */
function innerBox(): HTMLElement {
    const element = viewRoot().querySelector('.jsmind-inner') as HTMLElement | null;
    assert.ok(element, 'the inner box should be painted');
    return element;
}

/**
 * Gives the inner box a fixed client size.
 *
 * @remarks
 * jsdom reports `clientWidth`/`clientHeight` as 0 for every element, and the
 * viewport is read from those two numbers. A zero-sized box makes every content
 * overflow, which would let a pan pass for reasons the reader would never see.
 * The own properties shadow jsdom's getters for this element only.
 *
 * @param width - Client width to report.
 * @param height - Client height to report.
 */
function fixInnerBox(width: number, height: number): void {
    const inner = innerBox();
    Object.defineProperty(inner, 'clientWidth', { configurable: true, value: width });
    Object.defineProperty(inner, 'clientHeight', { configurable: true, value: height });
}

/**
 * Builds a fixed rect, so a stubbed measurement returns a size without layout.
 *
 * @param width - Rect width in pixels.
 * @param height - Rect height in pixels.
 * @returns A rect with the origin at (0, 0).
 */
function stubRect(width: number, height: number): DOMRect {
    return {
        width,
        height,
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        bottom: height,
        right: width,
        toJSON: () => ({}),
    } as DOMRect;
}

/**
 * Reads a painted node's canvas position from its `style.left` / `style.top`.
 *
 * @param nodeId - Node to read.
 * @returns The left and top the renderer wrote, in pixels.
 */
function nodePosition(nodeId: string): { left: number; top: number } {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return {
        left: parseFloat(element.style.left),
        top: parseFloat(element.style.top),
    };
}

/**
 * Reads a painted node's CSS visibility.
 *
 * @param nodeId - Node to read.
 * @returns The visibility the renderer wrote, such as `hidden` or `visible`.
 */
function nodeVisibility(nodeId: string): string {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element.style.visibility;
}

/**
 * Reads a painted node's text.
 *
 * @param nodeId - Node to read.
 * @returns The element's current HTML.
 */
function nodeText(nodeId: string): string {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element.innerHTML;
}

/**
 * Where a node is drawn, in viewport pixels.
 *
 * @param jm - The open instance.
 * @param nodeId - Node to locate.
 * @returns The screen position of the node's top-left corner.
 */
function screenPosition(jm: JsMind, nodeId: string): { x: number; y: number } {
    const canvas = nodePosition(nodeId);
    const viewport = jm.commander.getViewport();
    return {
        x: (canvas.left - viewport.x) * viewport.scale,
        y: (canvas.top - viewport.y) * viewport.scale,
    };
}

/**
 * Waits until a condition holds, then returns.
 *
 * @param condition - Predicate to wait for.
 * @param what - Description used in the failure message.
 */
async function waitFor(condition: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
        if (condition()) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`timed out waiting for ${what}`);
}

/**
 * Asserts that a node did not move on screen when the layout changed.
 *
 * @param before - Screen position before the change.
 * @param after - Screen position after it.
 * @param what - Description used in the failure message.
 */
function assertStillOnScreen(before: { x: number; y: number }, after: { x: number; y: number }, what: string): void {
    assert.ok(
        Math.abs(after.x - before.x) < 0.5,
        `${what}: the node should not move horizontally, ${before.x} -> ${after.x}`
    );
    assert.ok(
        Math.abs(after.y - before.y) < 0.5,
        `${what}: the node should not move vertically, ${before.y} -> ${after.y}`
    );
}

/**
 * Asserts that the viewport is not the identity after a change.
 *
 * @remarks
 * The bug being fixed leaves a panned map where it was, so this on its own
 * proves nothing; it is here to catch a fix that recentres by writing the
 * identity instead, which no `getViewport()` scale assertion would notice.
 *
 * @param jm - The open instance.
 */
function assertNotIdentity(jm: JsMind): void {
    const viewport = jm.commander.getViewport();
    assert.ok(
        viewport.x !== 0 || viewport.y !== 0,
        `a panned map should not be reset to the identity, got ${viewport.x}/${viewport.y}`
    );
}

describe('settle keeps the viewport still', async () => {
    before(() => {
        initDom();
    });

    it('folds and unfolds a branch without recentring the map', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            // The box is wider and taller than the content at 1x, so the view
            // keeps its size across the fold and the only thing that can move
            // the picture is the centring offset.
            fixInnerBox(800, 400);
            const mind = new JmMind({ name: 'Fold stills' }, { rootNodeId: 'still_root' });
            mind.addNode(JmNodeContent.createText('R'), { parentId: 'still_root' }, { nodeId: 'still_r' });
            mind.addNode(JmNodeContent.createText('R2'), { parentId: 'still_r' }, { nodeId: 'still_r2' });
            mind.addNode(JmNodeContent.createText('R3'), { parentId: 'still_r2' }, { nodeId: 'still_r3' });
            mind.addNode(JmNodeContent.createText('L'), { parentId: 'still_root', side: JmNodeSide.SideB }, { nodeId: 'still_l' });
            await jm.open(mind);

            // Zoom in so the content overflows the box, then pan off the origin:
            // a map that fits cannot be panned, and the bug is only visible once
            // the viewport has somewhere to hold still.
            jm.commander.zoomTo(4);
            jm.commander.panBy(400, 0);
            const scale = jm.commander.getViewport().scale;
            const rootBefore = screenPosition(jm, 'still_root');

            const node = mind.findNodeById('still_r');
            assert.ok(node, 'the branch should be findable by id');
            node.folded = true;

            await waitFor(
                () => nodeVisibility('still_r2') === 'hidden',
                'the folded branch to be hidden'
            );

            assertStillOnScreen(rootBefore, screenPosition(jm, 'still_root'), 'after folding');
            assert.strictEqual(jm.commander.getViewport().scale, scale, 'folding must not change the zoom');
            assertNotIdentity(jm);

            node.folded = false;
            await waitFor(
                () => nodeVisibility('still_r2') !== 'hidden',
                'the branch to be visible again'
            );

            assertStillOnScreen(rootBefore, screenPosition(jm, 'still_root'), 'after unfolding');
            assert.strictEqual(jm.commander.getViewport().scale, scale, 'unfolding must not change the zoom');
            assertNotIdentity(jm);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('moves a node without recentring the map', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            fixInnerBox(800, 400);
            const mind = new JmMind({ name: 'Move stills' }, { rootNodeId: 'move_root' });
            mind.addNode(JmNodeContent.createText('R'), { parentId: 'move_root' }, { nodeId: 'move_r' });
            mind.addNode(JmNodeContent.createText('R2'), { parentId: 'move_r' }, { nodeId: 'move_r2' });
            mind.addNode(JmNodeContent.createText('L'), { parentId: 'move_root', side: JmNodeSide.SideB }, { nodeId: 'move_l' });
            await jm.open(mind);

            jm.commander.zoomTo(4);
            jm.commander.panBy(-200, 0);
            const scale = jm.commander.getViewport().scale;
            const rootBefore = screenPosition(jm, 'move_root');
            const rBefore = screenPosition(jm, 'move_r');
            const lBefore = nodePosition('move_l');

            // L crosses the root and becomes a child of R. Its own layout point
            // changes - that node is allowed to move - while the root and R keep
            // theirs, so their screen positions are the claim.
            mind.moveNode('move_l', { parentId: 'move_r' });
            await waitFor(
                () => nodePosition('move_l').left === nodePosition('move_r2').left,
                'the moved node to be painted beside its new sibling'
            );

            const lAfter = nodePosition('move_l');
            assert.notStrictEqual(lAfter.left, lBefore.left, 'the moved node should appear at its new place');
            assertStillOnScreen(rootBefore, screenPosition(jm, 'move_root'), 'after moving a node');
            assertStillOnScreen(rBefore, screenPosition(jm, 'move_r'), 'for the new parent, which did not move');
            assert.strictEqual(jm.commander.getViewport().scale, scale, 'moving a node must not change the zoom');
            assertNotIdentity(jm);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('widens a node without recentring the map', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        let width = 60;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(width, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            fixInnerBox(800, 400);
            const mind = new JmMind({ name: 'Content stills' }, { rootNodeId: 'width_root' });
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'width_root' }, { nodeId: 'width_a' });
            mind.addNode(JmNodeContent.createText('A2'), { parentId: 'width_a' }, { nodeId: 'width_a2' });
            mind.addNode(JmNodeContent.createText('L'), { parentId: 'width_root', side: JmNodeSide.SideB }, { nodeId: 'width_l' });
            await jm.open(mind);

            jm.commander.zoomTo(4);
            jm.commander.panBy(-200, 0);
            const scale = jm.commander.getViewport().scale;
            const rootBefore = screenPosition(jm, 'width_root');
            const a2Before = nodePosition('width_a2');

            // Only the updated node is measured again, so the stub's new width
            // lands on A alone and the layout has to make room for it.
            width = 180;
            const longer = 'a much longer label than before';
            const node = mind.findNodeById('width_a');
            assert.ok(node, 'the node should be findable by id');
            node.content = JmNodeContent.createText(longer);

            await waitFor(
                () => nodeText('width_a') === longer && nodePosition('width_a2').left !== a2Before.left,
                'the wider node to be painted and its child to move out of the way'
            );

            assertStillOnScreen(rootBefore, screenPosition(jm, 'width_root'), 'after a node grew');
            assert.strictEqual(jm.commander.getViewport().scale, scale, 'a content update must not change the zoom');
            assertNotIdentity(jm);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });
});
