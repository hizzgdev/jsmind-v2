/**
 * @fileoverview `jm.commands.hitPlacement` on a really opened map: the
 * candidate parent, the refusal reasons, the root's side, and the sibling
 * order a lift actually produces.
 */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import JsMind from '../../src/application/jsmind.ts';
import { DEFAULT_OPTIONS } from '../../src/common/option.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeSide } from '../../src/model/data/node.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import type { JmHitPlacementDest, JmHitPlacementResult } from '../../src/view/handle.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';

/** A box in CSS viewport pixels. */
interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

/**
 * The shadow root the view renders into.
 *
 * @returns The open shadow root of the test container.
 */
function viewRoot(): ShadowRoot {
    const root = document.getElementById(JSMIND_CONTAINER_ID)?.shadowRoot;
    assert.ok(root, 'the view must render into an open shadow root');
    return root;
}

/**
 * Finds a painted node by id.
 *
 * @param nodeId - Node to read.
 * @returns The node element.
 */
function nodeOf(nodeId: string): HTMLElement {
    const element = viewRoot().querySelector(
        `.jsmind-node[data-jm-node-id="${nodeId}"]`
    ) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element;
}

/**
 * Finds a painted expander by node id.
 *
 * @param nodeId - Node whose expander to read.
 * @returns The expander element.
 */
function expanderOf(nodeId: string): HTMLElement {
    const element = viewRoot().querySelector(
        `.jsmind-node-expander[data-jm-node-id="${nodeId}"]`
    ) as HTMLElement | null;
    assert.ok(element, `expander for ${nodeId} should be rendered`);
    return element;
}

/**
 * Stubs an element's box, so the query sees a map laid out the way the test
 * describes instead of the zero rectangles jsdom returns.
 *
 * @param element - The element to stub.
 * @param box - The rectangle to report.
 */
function stubBox(element: Element, box: Box): void {
    element.getBoundingClientRect = (): DOMRect => ({
        x: box.left,
        y: box.top,
        left: box.left,
        top: box.top,
        right: box.left + box.width,
        bottom: box.top + box.height,
        width: box.width,
        height: box.height,
        toJSON: () => ({}),
    }) as DOMRect;
}

/**
 * Builds the map the cases below drop onto. `a`, `b` and `c` share the root's
 * right side, `l` its left side, and `d` is a's only child.
 *
 * @returns The map.
 */
function buildMap(): JmMind {
    const mind = new JmMind({ name: 'Placement' }, { rootNodeId: 'r' });
    mind.addNode(JmNodeContent.createText('A'), { parentId: 'r' }, { nodeId: 'a' });
    mind.addNode(JmNodeContent.createText('B'), { parentId: 'r' }, { nodeId: 'b' });
    mind.addNode(JmNodeContent.createText('C'), { parentId: 'r' }, { nodeId: 'c' });
    mind.addNode(
        JmNodeContent.createText('L'),
        { parentId: 'r', side: JmNodeSide.SideB },
        { nodeId: 'l' }
    );
    mind.addNode(JmNodeContent.createText('D'), { parentId: 'a' }, { nodeId: 'd' });
    return mind;
}

/**
 * Lays the map out in the stub: the root sits in the middle, the right-side
 * children stack downwards, the left one is beside them, and `d` is to the
 * right of `a`.
 *
 * @param host - The container element.
 */
function stubLayout(host: HTMLElement): void {
    stubBox(host, { left: 0, top: 0, width: 400, height: 400 });
    stubBox(nodeOf('r'), { left: 150, top: 150, width: 100, height: 40 });
    stubBox(nodeOf('a'), { left: 260, top: 200, width: 80, height: 40 });
    stubBox(nodeOf('b'), { left: 260, top: 260, width: 80, height: 40 });
    stubBox(nodeOf('c'), { left: 260, top: 320, width: 80, height: 40 });
    stubBox(nodeOf('l'), { left: 40, top: 260, width: 80, height: 40 });
    stubBox(nodeOf('d'), { left: 360, top: 200, width: 60, height: 40 });
    stubBox(expanderOf('a'), { left: 250, top: 190, width: 20, height: 20 });
    const root = viewRoot();
    root.elementFromPoint = (x: number, y: number): Element | null => {
        if (x === 160 && y === 230) {
            // Inside the root's box, left of its centre (200).
            return nodeOf('r');
        }
        if (x === 220 && y === 230) {
            // Inside the root's box, right of its centre.
            return nodeOf('r');
        }
        if (x === 220 && y === 399) {
            return nodeOf('r');
        }
        if (x === 300 && y === 230) {
            return nodeOf('a');
        }
        if (x === 300 && y === 290) {
            return nodeOf('b');
        }
        if (x === 300 && y === 350) {
            return nodeOf('c');
        }
        if (x === 60 && y === 290) {
            return nodeOf('l');
        }
        if (x === 380 && y === 230) {
            return nodeOf('d');
        }
        return null;
    };
}

describe('commands.hitPlacement on an opened map', () => {
    let openCalls = 0;

    beforeEach(() => {
        // A fresh DOM per case: two instances cannot share one container, and
        // a stale shadow root would hand back the previous map's elements.
        initDom();
        const view = window as Window & typeof globalThis;
        for (const name of ['Event', 'MouseEvent', 'Element', 'HTMLElement', 'DOMRect'] as const) {
            const value = view[name];
            if (value) {
                (globalThis as unknown as Record<string, unknown>)[name] = value;
            }
        }
        openCalls = 0;
    });

    afterEach(() => {
        openCalls = 0;
    });

    /**
     * Opens the map, stubs its geometry, and counts any later `open`.
     *
     * @returns The instance and the map it shows.
     */
    async function openMap(): Promise<{ jm: JsMind; mind: JmMind }> {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap();
        await jm.open(mind);
        stubLayout(document.getElementById(JSMIND_CONTAINER_ID) as HTMLElement);
        const originalOpen = jm.open.bind(jm);
        jm.open = async (next: JmMind): Promise<void> => {
            openCalls += 1;
            await originalOpen(next);
        };
        return { jm, mind };
    }

    it('names the hit node as the parent, for an element or a point', async () => {
        const { jm } = await openMap();

        const onA = jm.commands.hitPlacement('c', nodeOf('a'));
        assert.deepStrictEqual(onA, {
            allowed: true,
            dest: { parentId: 'a', position: 1, outgoingSide: JmNodeSide.SideA },
        });

        const onB = jm.commands.hitPlacement('c', nodeOf('b'));
        assert.deepStrictEqual(onB, {
            allowed: true,
            dest: { parentId: 'b', position: 0, outgoingSide: JmNodeSide.SideA },
        });

        // A drop on the expander is a drop on its node: "become a child of
        // this one".
        const onExpander = jm.commands.hitPlacement('c', expanderOf('a'));
        assert.deepStrictEqual(onExpander, {
            allowed: true,
            dest: { parentId: 'a', position: 0, outgoingSide: JmNodeSide.SideA },
        });
    });

    it('reports the branch a non-root parent is on as its outgoing side', async () => {
        const { jm } = await openMap();

        // `l` is on the root's left, so its children grow out of its left edge.
        const onLeft = jm.commands.hitPlacement('c', nodeOf('l'));
        assert.deepStrictEqual(onLeft, {
            allowed: true,
            dest: { parentId: 'l', position: 0, outgoingSide: JmNodeSide.SideB },
        });

        // `d` is a grandchild on the right branch and carries no side of its
        // own worth trusting: the branch comes from the layout.
        const onGrandchild = jm.commands.hitPlacement('c', nodeOf('d'));
        assert.strictEqual(onGrandchild.dest?.outgoingSide, JmNodeSide.SideA);
    });

    it('gives the root branch a side and the position among that side', async () => {
        const { jm } = await openMap();

        // Right of the root's centre (200), above `c`'s centre (340): the node
        // goes in where `c` is, on the right.
        const right = jm.commands.hitPlacement('b', { x: 220, y: 230 });
        assert.deepStrictEqual(right, {
            allowed: true,
            dest: { parentId: 'r', position: 1, side: JmNodeSide.SideA, outgoingSide: JmNodeSide.SideA },
        });

        // Left of the centre: `l` is the only left child, so the position is
        // its index in the interleaved list.
        const left = jm.commands.hitPlacement('b', { x: 160, y: 230 });
        assert.deepStrictEqual(left, {
            allowed: true,
            dest: { parentId: 'r', position: 2, side: JmNodeSide.SideB, outgoingSide: JmNodeSide.SideB },
        });

        // Below every right-side sibling: after the last of them, not at the
        // end of the whole list.
        const below = jm.commands.hitPlacement('c', { x: 220, y: 399 });
        assert.deepStrictEqual(below, {
            allowed: true,
            dest: { parentId: 'r', position: 2, side: JmNodeSide.SideA, outgoingSide: JmNodeSide.SideA },
        });
    });

    it('refuses the root, itself, its descendants, and the background', async () => {
        const { jm } = await openMap();

        const onRoot = jm.commands.hitPlacement('r', nodeOf('a'));
        assert.deepStrictEqual(onRoot, { allowed: false, reason: 'root' });

        const onSelf = jm.commands.hitPlacement('a', nodeOf('a'));
        assert.strictEqual(onSelf.allowed, false);
        assert.strictEqual(onSelf.allowed === false && onSelf.reason, 'self');
        assert.strictEqual(onSelf.dest?.parentId, 'a', 'a refusal still names the parent to draw');

        const onChild = jm.commands.hitPlacement('a', nodeOf('d'));
        assert.strictEqual(onChild.allowed === false && onChild.reason, 'descendant');
        assert.strictEqual(onChild.dest?.parentId, 'd');

        assert.deepStrictEqual(
            jm.commands.hitPlacement('a', { x: 390, y: 390 }),
            { allowed: false, reason: 'empty' }
        );
        assert.deepStrictEqual(
            jm.commands.hitPlacement('a', { x: 900, y: 900 }),
            { allowed: false, reason: 'empty' },
            'a point outside the host is empty'
        );
        assert.deepStrictEqual(
            jm.commands.hitPlacement('missing', nodeOf('a')),
            { allowed: false, reason: 'missing-node' }
        );
        assert.strictEqual(openCalls, 0);
    });

    it('produces the promised sibling order when the destination is applied', async () => {
        const { jm, mind } = await openMap();
        const placement = jm.commands.hitPlacement('c', { x: 220, y: 230 });
        assert.ok(placement.allowed);
        const dest: JmHitPlacementDest = placement.dest;

        jm.mind?.moveNode('c', dest);

        assert.deepStrictEqual(
            mind.root.children.map((child) => child.id),
            ['a', 'c', 'b', 'l'],
            'c goes in before b on the right side'
        );
        assert.strictEqual(mind.findNodeById('c')?.side, JmNodeSide.SideA);
        assert.strictEqual(openCalls, 0, 'a move relayouts without opening the map again');
    });

    it('appends a node dropped below every sibling of a non-root parent', async () => {
        const { jm, mind } = await openMap();
        const placement: JmHitPlacementResult = jm.commands.hitPlacement('c', nodeOf('a'));
        assert.ok(placement.allowed);

        jm.mind?.moveNode('c', placement.dest);

        assert.deepStrictEqual(
            mind.findNodeById('a')?.children.map((child) => child.id),
            ['d', 'c'],
            'dropping on a node makes it the parent, below its visible children'
        );
        assert.strictEqual(mind.findNodeById('c')?.parent?.id, 'a');
        assert.strictEqual(openCalls, 0);
    });

    it('refuses everything while no map is open', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);

        assert.deepStrictEqual(
            jm.commands.hitPlacement('a', { x: 10, y: 10 }),
            { allowed: false, reason: 'missing-node' }
        );
    });
});
