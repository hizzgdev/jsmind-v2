/**
 * @fileoverview `jm.commander.hitTarget` on a really opened map, and expander
 * clicks from the default `attach(jm)` browse binding.
 */

import assert from 'node:assert/strict';
import { afterEach, before, describe, it } from 'node:test';

import JsMind from '../../src/application/jsmind.ts';
import { DEFAULT_OPTIONS } from '../../src/common/option.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import { attach } from '../../src/interact/index.ts';
import type { InteractHandle } from '../../src/interact/index.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';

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
 * Reads a painted node's CSS visibility.
 *
 * @param nodeId - Node to read.
 * @returns The visibility the renderer wrote.
 */
function nodeVisibility(nodeId: string): string {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element.style.visibility;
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
 * Finds a painted node by id.
 *
 * @param nodeId - Node to read.
 * @returns The node element.
 */
function nodeOf(nodeId: string): HTMLElement {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element;
}

/**
 * Builds a parent-and-child map plus a leaf sibling, so one expander is
 * visible and a leaf expander stays hidden at `(0, 0)`.
 *
 * @returns The map.
 */
function buildMap(): JmMind {
    const mind = new JmMind({ name: 'Hit' }, { rootNodeId: 'hit_root' });
    mind.addNode(JmNodeContent.createText('Parent'), { parentId: 'hit_root' }, { nodeId: 'hit_parent' });
    mind.addNode(JmNodeContent.createText('Child'), { parentId: 'hit_parent' }, { nodeId: 'hit_child' });
    mind.addNode(JmNodeContent.createText('Leaf'), { parentId: 'hit_root' }, { nodeId: 'hit_leaf' });
    return mind;
}

/**
 * Stubs the host's box so coordinate tests can tell inside from outside.
 *
 * @param host - The container element.
 * @param box - The rectangle to report, in CSS viewport pixels.
 */
function stubHostBox(
    host: HTMLElement,
    box: { left: number; top: number; width: number; height: number }
): void {
    host.getBoundingClientRect = (): DOMRect => ({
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

describe('commands.hitTarget on an opened map', () => {
    const attached: InteractHandle[] = [];

    before(() => {
        initDom();
        const view = window as Window & typeof globalThis;
        for (const name of ['Event', 'MouseEvent', 'Element', 'HTMLElement', 'DOMRect'] as const) {
            const value = view[name];
            if (value) {
                (globalThis as unknown as Record<string, unknown>)[name] = value;
            }
        }
    });

    afterEach(() => {
        for (const ui of attached) {
            ui.detach();
        }
        attached.length = 0;
    });

    it('classifies an expander element, a node element, and viewport coordinates', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(buildMap());

        const parentExpander = expanderOf('hit_parent');
        const parentNode = nodeOf('hit_parent');
        const leafExpander = expanderOf('hit_leaf');
        assert.notStrictEqual(parentExpander.style.visibility, 'hidden', 'a node with children should show its expander');
        assert.strictEqual(leafExpander.style.visibility, 'hidden', 'a leaf expander should stay hidden');

        assert.deepStrictEqual(
            jm.commander.hitTarget(parentExpander),
            { target: 'expander', nodeId: 'hit_parent' }
        );
        assert.deepStrictEqual(
            jm.commander.hitTarget(parentNode),
            { target: 'node', nodeId: 'hit_parent' }
        );

        const host = document.getElementById(JSMIND_CONTAINER_ID);
        assert.ok(host, 'the host should exist');
        stubHostBox(host, { left: 0, top: 0, width: 400, height: 400 });
        const root = viewRoot();
        root.elementFromPoint = (x: number, y: number): Element | null => {
            if (x === 50 && y === 60) {
                return parentExpander;
            }
            if (x === 80 && y === 90) {
                return parentNode;
            }
            if (x === 0 && y === 0) {
                return leafExpander;
            }
            return null;
        };

        assert.deepStrictEqual(
            jm.commander.hitTarget({ x: 50, y: 60 }),
            { target: 'expander', nodeId: 'hit_parent' }
        );
        assert.deepStrictEqual(
            jm.commander.hitTarget({ x: 80, y: 90 }),
            { target: 'node', nodeId: 'hit_parent' }
        );
        assert.deepStrictEqual(
            jm.commander.hitTarget({ x: 0, y: 0 }),
            { target: 'background' },
            'hidden-expander coordinates must not count as expander'
        );
        assert.deepStrictEqual(
            jm.commander.hitTarget({ x: 500, y: 10 }),
            { target: 'background' },
            'a point outside the host is background'
        );
        assert.deepStrictEqual(
            jm.commander.hitTarget({ x: 20, y: 20 }),
            { target: 'background' },
            'nothing at the point is background'
        );
    });

    it('hides and shows children after clicking a visible expander, without opening the map again', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap();
        await jm.open(mind);

        let openCalls = 0;
        const originalOpen = jm.open.bind(jm);
        jm.open = async (next: JmMind): Promise<void> => {
            openCalls += 1;
            await originalOpen(next);
        };

        const expander = expanderOf('hit_parent');
        assert.notStrictEqual(expander.style.visibility, 'hidden');
        assert.notStrictEqual(nodeVisibility('hit_child'), 'hidden', 'the child should be visible after open');

        const ui = attach(jm);
        attached.push(ui);
        expander.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            composed: true,
        }));

        await waitFor(
            () => nodeVisibility('hit_child') === 'hidden',
            'the child to be hidden after the expander is clicked'
        );
        assert.strictEqual(mind.findNodeById('hit_parent')?.folded, true);
        assert.strictEqual(openCalls, 0, 'fold must not call open again');

        expander.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            composed: true,
        }));
        await waitFor(
            () => nodeVisibility('hit_child') !== 'hidden',
            'the child to become visible again after the expander is clicked'
        );
        assert.strictEqual(mind.findNodeById('hit_parent')?.folded, false);
        assert.strictEqual(openCalls, 0, 'unfold must not call open again');
    });
});
