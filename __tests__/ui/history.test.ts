/**
 * @fileoverview undo and redo of a removed subtree, in a real browser.
 *
 * @remarks
 * The jsdom suite stubs `DomUtility.measureElement` to a fixed box, so it
 * cannot tell whether the restored nodes are laid out from the sizes the
 * browser really measures. These cases open a map whose text metrics come from
 * Chromium, remove a subtree through the model, and drive
 * `jm.historyManager`:
 *
 * - undo: the subtree must come back onto the canvas, at the map-space place
 *   it left and with the width and height the browser measured for it;
 * - redo: the restored subtree must leave the canvas again, and the remaining
 *   nodes must sit where the first removal left them.
 *
 * The two cases share one fixture: a root with a left branch of two children
 * and a right branch with one.
 */

import { after, before } from 'node:test';
import assert from 'node:assert';

import { BrowserHarness, testWithShot } from './helpers.ts';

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

/** One painted node as the page reports it. */
interface PaintedNode {
    text: string;
    /** The map-space corner the renderer wrote onto the element. */
    left: number;
    top: number;
    /** The layout size the browser measured for the node. */
    width: number;
    height: number;
}

/** What one stage of a case left on the canvas. */
interface CanvasSnapshot {
    painted: string[];
    nodes: Record<string, PaintedNode | null>;
}

/** The readings the undo case collects from the page. */
interface UndoResult {
    opened: CanvasSnapshot;
    removed: CanvasSnapshot;
    restored: CanvasSnapshot;
    undoReturned: boolean;
    canRedo: boolean;
    modelAfterUndo: string[];
}

/** The readings the redo case collects from the page. */
interface RedoResult extends UndoResult {
    redone: CanvasSnapshot;
    redoReturned: boolean;
    canUndo: boolean;
    modelAfterRedo: string[];
}

/** The window the map is shown in. */
const VIEWPORT = { width: 1200, height: 800 };

/** The host box inside that window. */
const HOST = { width: 1000, height: 700 };

/** Every fixture node, in the order the snapshots read them. */
const IDS = ['root', 'a', 'a1', 'a2', 'b', 'b1'] as const;

/** The subtree the cases remove. */
const REMOVED_IDS = ['a', 'a1', 'a2'] as const;

/** What the canvas holds once that subtree is gone. */
const REMAINING_IDS = ['b', 'b1', 'root'];

let browser: BrowserHarness;

/**
 * A root with a left branch of two children and a right branch with one.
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
        meta: { name: 'history', author: 'tests', version: '1.0' },
        root: 'root',
        nodes: {
            root: node('root', 'History root', null, ['a', 'b'], 0),
            a: node('a', 'Left branch A', 'root', ['a1', 'a2'], -1),
            a1: node('a1', 'A child one', 'a', [], -1),
            a2: node('a2', 'A child two', 'a', [], -1),
            b: node('b', 'Right branch B', 'root', ['b1'], 1),
            b1: node('b1', 'B child', 'b', [], 1),
        } as Record<string, FixtureNode>,
        edges: {},
    };
}

/**
 * Page-side helpers shared by both cases.
 *
 * @remarks
 * Everything the cases need after this point stays inside the evaluated
 * script: the instance is a local, so the readings are collected and returned
 * in the same evaluation that took the actions. The geometry is read from the
 * live DOM (`getBoundingClientRect`) and from the element's own `style.left` /
 * `style.top`, which is the map-space corner the renderer placed. The script
 * opens the fixture and enables history recording before returning to the
 * case's own steps.
 */
const PAGE_PRELUDE = `
    const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const waitFor = async (condition, what) => {
        const deadline = performance.now() + 3000;
        while (performance.now() < deadline) {
            if (condition()) {
                return;
            }
            await frames();
        }
        throw new Error('timed out waiting for ' + what);
    };
    const container = document.getElementById('container');
    const jm = await jsMind.create(container);
    const mind = jsMind.Serializer.create('json').deserialize(${JSON.stringify(fixture())});
    await jm.open(mind);
    await frames();
    jm.historyManager.enable();
    const shadow = container.shadowRoot;
    const paintedIds = () => [...shadow.querySelectorAll('.jsmind-node')]
        .map(el => el.getAttribute('data-jm-node-id'))
        .sort();
    const read = id => {
        const el = shadow.querySelector('.jsmind-node[data-jm-node-id="' + id + '"]');
        if (!el) {
            return null;
        }
        const box = el.getBoundingClientRect();
        return {
            text: (el.textContent || '').trim(),
            left: parseFloat(el.style.left),
            top: parseFloat(el.style.top),
            width: box.width,
            height: box.height,
        };
    };
    const snapshot = () => {
        const nodes = {};
        for (const id of ${JSON.stringify(IDS)}) {
            nodes[id] = read(id);
        }
        return { painted: paintedIds(), nodes };
    };
    const removeSubtree = async () => {
        mind.removeNode('a');
        await waitFor(
            () => ${JSON.stringify(REMOVED_IDS)}.every(id => !paintedIds().includes(id)),
            'the removed subtree to leave the canvas'
        );
        await frames();
    };
    const restoreSubtree = async () => {
        const undoReturned = jm.historyManager.undo();
        await waitFor(
            () => ${JSON.stringify(REMOVED_IDS)}.every(id => paintedIds().includes(id)),
            'the restored subtree to be painted'
        );
        await frames();
        return undoReturned;
    };
`;

/** The undo case: remove the subtree, undo, and read the canvas. */
const UNDO_SCRIPT = `
(async () => {
    ${PAGE_PRELUDE}
    const opened = snapshot();
    await removeSubtree();
    const removed = snapshot();
    const undoReturned = await restoreSubtree();
    const restored = snapshot();
    return {
        opened,
        removed,
        restored,
        undoReturned,
        canRedo: jm.historyManager.canRedo(),
        modelAfterUndo: mind.root.children.map(child => child.id),
    };
})()
`;

/** The redo case: remove, undo, redo, and read the canvas. */
const REDO_SCRIPT = `
(async () => {
    ${PAGE_PRELUDE}
    const opened = snapshot();
    await removeSubtree();
    const removed = snapshot();
    const undoReturned = await restoreSubtree();
    const restored = snapshot();
    const redoReturned = jm.historyManager.redo();
    await waitFor(
        () => ${JSON.stringify(REMOVED_IDS)}.every(id => !paintedIds().includes(id)),
        'the redone removal to take the subtree off the canvas'
    );
    await frames();
    const redone = snapshot();
    return {
        opened,
        removed,
        restored,
        redone,
        undoReturned,
        redoReturned,
        canRedo: jm.historyManager.canRedo(),
        canUndo: jm.historyManager.canUndo(),
        modelAfterUndo: mind.root.children.map(child => child.id),
        modelAfterRedo: mind.root.children.map(child => child.id),
    };
})()
`;

/**
 * Opens a fresh page with the host box and the bundle loaded.
 */
async function openMap(): Promise<void> {
    await browser.setViewport(VIEWPORT.width, VIEWPORT.height);
    await browser.setContent(
        `<div id="container" style="width:${HOST.width}px;height:${HOST.height}px"></div>`
    );
    await browser.loadBundle();
}

/**
 * Asserts that a painted node is the one the page painted before, at the same
 * map-space place and the same measured size.
 *
 * @param actual - The node as it reads now.
 * @param expected - The node as it read before the removal.
 * @param label - Which node, for the failure message.
 */
function assertSameNode(actual: PaintedNode | null, expected: PaintedNode, label: string): void {
    assert.ok(actual, `${label} should be painted again`);
    assert.strictEqual(actual.text, expected.text, `${label} should keep its text`);
    assert.strictEqual(actual.left, expected.left, `${label} should return to its old map-space x`);
    assert.strictEqual(actual.top, expected.top, `${label} should return to its old map-space y`);
    assert.strictEqual(actual.width, expected.width, `${label} should be measured at its old width`);
    assert.strictEqual(actual.height, expected.height, `${label} should be measured at its old height`);
}

before(async () => {
    browser = await BrowserHarness.launch();
});

after(async () => {
    await browser.close();
});

testWithShot('ui - history: undo puts a removed subtree back where it was, at the size the browser measured', async () => {
    await openMap();
    const result = await browser.evaluate<UndoResult>(UNDO_SCRIPT, true);

    const openedA = result.opened.nodes.a;
    assert.ok(openedA, 'node a is painted before the removal');
    assert.ok(
        openedA.width > 0 && openedA.height > 0,
        `the browser measured the node; a zero size would mean nothing was laid out: ${openedA.width}x${openedA.height}`
    );

    assert.strictEqual(result.undoReturned, true, 'undo reports a reverted step');
    assert.deepStrictEqual(
        result.removed.painted,
        REMAINING_IDS,
        'the removed subtree leaves the canvas and the rest stays'
    );
    for (const id of REMOVED_IDS) {
        assert.strictEqual(result.removed.nodes[id], null, `node ${id} is off the canvas after the removal`);
    }
    assert.strictEqual(result.canRedo, true, 'the removal can be redone');
    assert.deepStrictEqual(result.modelAfterUndo, ['a', 'b'], 'the model has the subtree back at its position');

    assert.deepStrictEqual(result.restored.painted, result.opened.painted, 'every node is painted again');
    for (const id of IDS) {
        const before = result.opened.nodes[id];
        assert.ok(before, `node ${id} was painted before the removal`);
        assertSameNode(result.restored.nodes[id], before, `node ${id}`);
    }
});

testWithShot('ui - history: redo takes the restored subtree off the canvas again', async () => {
    await openMap();
    const result = await browser.evaluate<RedoResult>(REDO_SCRIPT, true);

    assert.strictEqual(result.undoReturned, true, 'undo reports a reverted step');
    assert.strictEqual(result.redoReturned, true, 'redo reports a replayed step');
    assert.deepStrictEqual(result.restored.painted, result.opened.painted, 'the undo restored every node');
    assert.deepStrictEqual(
        result.redone.painted,
        REMAINING_IDS,
        'the redone removal leaves the same nodes on the canvas'
    );
    for (const id of REMOVED_IDS) {
        assert.strictEqual(result.redone.nodes[id], null, `node ${id} is off the canvas after the redo`);
    }
    for (const id of REMAINING_IDS) {
        const first = result.removed.nodes[id];
        assert.ok(first, `node ${id} stayed painted through the first removal`);
        assertSameNode(result.redone.nodes[id], first, `node ${id} after the redo`);
    }
    assert.deepStrictEqual(result.modelAfterRedo, ['b'], 'the model drops the subtree again');
    assert.strictEqual(result.canRedo, false, 'nothing is left to redo');
    assert.strictEqual(result.canUndo, true, 'the step can be undone again');
});
