/**
 * @fileoverview `jm.commander.dragPlacement`: the parent a dragged node would
 * join is the candidate whose outgoing point is nearest to the ghost's
 * incoming point, chosen from the ghost and not from the pointer.
 */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import JsMind from '../../src/application/jsmind.ts';
import { DEFAULT_OPTIONS } from '../../src/common/option.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeSide } from '../../src/model/data/node.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import type { JmDragGhostBox, JmDragPlacementResult, JmViewportPoint } from '../../src/view/handle.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';

/**
 * A root `r` with `a` (child `d`) and `b` on the right and `l` on the left.
 *
 * @returns The map.
 */
function buildMap(): JmMind {
    const mind = new JmMind({ name: 'Drag placement' }, { rootNodeId: 'r' });
    mind.addNode(JmNodeContent.createText('A'), { parentId: 'r' }, { nodeId: 'a' });
    mind.addNode(JmNodeContent.createText('B'), { parentId: 'r' }, { nodeId: 'b' });
    mind.addNode(JmNodeContent.createText('L'), { parentId: 'r', side: JmNodeSide.SideB }, { nodeId: 'l' });
    mind.addNode(JmNodeContent.createText('D'), { parentId: 'a' }, { nodeId: 'd' });
    return mind;
}

function viewRoot(): ShadowRoot {
    const root = document.getElementById(JSMIND_CONTAINER_ID)?.shadowRoot;
    assert.ok(root, 'the view must render into an open shadow root');
    return root;
}

/**
 * jsdom lays nothing out, so every painted node reports a zero box. Give each
 * node the box its `left`/`top` describe, which makes the layout-to-viewport
 * mapping the identity.
 */
function alignBoxes(): void {
    for (const element of viewRoot().querySelectorAll<HTMLElement>('.jsmind-node')) {
        const left = Number.parseFloat(element.style.left);
        const top = Number.parseFloat(element.style.top);
        element.getBoundingClientRect = (): DOMRect => ({
            x: left,
            y: top,
            left,
            top,
            right: left,
            bottom: top,
            width: 0,
            height: 0,
            toJSON: () => ({}),
        }) as DOMRect;
    }
}

async function openMap(): Promise<{ jm: JsMind; mind: JmMind }> {
    const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
    const mind = buildMap();
    await jm.open(mind);
    alignBoxes();
    return { jm, mind };
}

function drag(jm: JsMind, movingNodeId: string, ghost: JmDragGhostBox): JmDragPlacementResult {
    return (jm.commander as unknown as {
        dragPlacement(id: string, ghost: JmDragGhostBox): JmDragPlacementResult;
    }).dragPlacement(movingNodeId, ghost);
}

/**
 * Outgoing points in jsdom: node sizes are zero, so a non-root node's outgoing
 * point is one expander size (13) beyond its incoming point, and the root's is
 * its position.
 */
function outgoingOf(id: string): JmViewportPoint {
    const element = viewRoot().querySelector<HTMLElement>(`.jsmind-node[data-jm-node-id="${id}"]`);
    assert.ok(element);
    return { x: Number.parseFloat(element.style.left), y: Number.parseFloat(element.style.top) };
}

describe('commands.dragPlacement', () => {
    beforeEach(() => {
        initDom();
        const view = window as Window & typeof globalThis;
        for (const name of ['Event', 'MouseEvent', 'Element', 'HTMLElement', 'DOMRect'] as const) {
            const value = view[name];
            if (value) {
                (globalThis as unknown as Record<string, unknown>)[name] = value;
            }
        }
    });

    afterEach(() => {});

    it('picks the candidate whose outgoing point is nearest to the ghost incoming point', async () => {
        const { jm } = await openMap();
        // Ghost far to the right of the root: incoming is its left edge.
        const right = drag(jm, 'l', { left: 300, top: 50, width: 20, height: 10 });
        assert.ok(right.allowed);
        assert.strictEqual(right.dest.parentId, 'd', 'the leaf d is the rightmost outgoing point');
        assert.deepStrictEqual(right.line.from, { x: 300, y: 55 });
        const d = outgoingOf('d');
        assert.deepStrictEqual(right.line.to, { x: d.x + 13, y: d.y }, 'one expander size beyond d');

        // Ghost far to the left: incoming is its right edge, nearest to l.
        const left = drag(jm, 'b', { left: 0, top: 50, width: 20, height: 10 });
        assert.ok(left.allowed);
        assert.strictEqual(left.dest.parentId, 'l');
        assert.deepStrictEqual(left.line.from, { x: 20, y: 55 });
    });

    it('lets the root be the parent and takes the side from the ghost centre', async () => {
        const { jm } = await openMap();
        const root = outgoingOf('r');
        // Ghost centre just right of the root.
        const right = drag(jm, 'l', { left: root.x + 2, top: 50, width: 10, height: 10 });
        assert.ok(right.allowed);
        assert.strictEqual(right.dest.parentId, 'r');
        assert.strictEqual(right.dest.side, JmNodeSide.SideA);
        assert.deepStrictEqual(right.line.to, root, 'the line ends on the root centre');

        // Ghost centre just left of the root.
        const left = drag(jm, 'b', { left: root.x - 12, top: 50, width: 10, height: 10 });
        assert.ok(left.allowed);
        assert.strictEqual(left.dest.parentId, 'r');
        assert.strictEqual(left.dest.side, JmNodeSide.SideB);
    });

    it('never picks the dragged node or one of its descendants', async () => {
        const { jm } = await openMap();
        const d = outgoingOf('d');
        const answer = drag(jm, 'a', { left: d.x, top: d.y - 5, width: 0, height: 10 });
        assert.ok(answer.allowed);
        assert.notStrictEqual(answer.dest.parentId, 'a');
        assert.notStrictEqual(answer.dest.parentId, 'd');
    });

    it('refuses a drag of the root and an unknown node', async () => {
        const { jm } = await openMap();
        assert.deepStrictEqual(
            drag(jm, 'r', { left: 0, top: 0, width: 10, height: 10 }),
            { allowed: false, reason: 'root' }
        );
        assert.deepStrictEqual(
            drag(jm, 'nope', { left: 0, top: 0, width: 10, height: 10 }),
            { allowed: false, reason: 'missing-node' }
        );
    });

    it('refuses everything while no map is open', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        assert.deepStrictEqual(
            drag(jm, 'a', { left: 0, top: 0, width: 10, height: 10 }),
            { allowed: false, reason: 'missing-node' }
        );
    });
});
