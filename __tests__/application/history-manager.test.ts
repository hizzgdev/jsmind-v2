import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import JsMind from '../../src/application/jsmind.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import { JmNodeSide } from '../../src/model/data/node.ts';
import { JmEdgeType } from '../../src/model/data/edge.ts';
import { JmLinePattern, JmTone, JSMIND_THEME_DEFAULT } from '../../src/model/data/style.ts';
import { copyPlain } from '../../src/common/object.ts';
import { DomUtility } from '../../src/common/dom.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';

function createMind(name: string, rootId = 'history_root'): JmMind {
    return new JmMind({ name }, { rootNodeId: rootId });
}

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

function viewRoot(): ShadowRoot {
    const root = document.getElementById(JSMIND_CONTAINER_ID)?.shadowRoot;
    assert.ok(root, 'the view must render into an open shadow root');
    return root;
}

function paintedNodeCount(): number {
    return viewRoot().querySelectorAll('.jsmind-node').length;
}

function nodeElement(nodeId: string): HTMLElement | null {
    return viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
}

function nodePosition(nodeId: string): { left: number; top: number } {
    const element = nodeElement(nodeId);
    assert.ok(element, `node ${nodeId} should be rendered`);
    return {
        left: parseFloat(element.style.left),
        top: parseFloat(element.style.top),
    };
}

function nodeCount(nodeId: string): number {
    return viewRoot().querySelectorAll(`.jsmind-node[data-jm-node-id="${nodeId}"]`).length;
}

function nodeText(nodeId: string): string | null {
    return nodeElement(nodeId)?.textContent ?? null;
}

function nodeVisibility(nodeId: string): string | null {
    return nodeElement(nodeId)?.style.visibility ?? null;
}

function nodeFill(nodeId: string): string {
    const element = nodeElement(nodeId);
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element.style.getPropertyValue('--jm-node-fill');
}

function isAtPosition(nodeId: string, expected: { left: number; top: number }): boolean {
    const element = nodeElement(nodeId);
    if (!element) {
        return false;
    }
    return parseFloat(element.style.left) === expected.left && parseFloat(element.style.top) === expected.top;
}

const DEFAULT_FILL = JSMIND_THEME_DEFAULT.tones?.default?.fillColor ?? '';
const PRIMARY_FILL = JSMIND_THEME_DEFAULT.tones?.primary?.fillColor ?? '';
const WARNING_FILL = JSMIND_THEME_DEFAULT.tones?.warning?.fillColor ?? '';
const DANGER_FILL = JSMIND_THEME_DEFAULT.tones?.danger?.fillColor ?? '';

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
 * Runs a case with node measurement stubbed to one fixed box, so painted
 * positions compare exactly instead of depending on jsdom's zero-sized rects.
 *
 * @param body - The case body.
 */
async function withStubbedRects(body: () => Promise<void>): Promise<void> {
    const original = DomUtility.measureElement;
    DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
    try {
        await body();
    } finally {
        DomUtility.measureElement = original;
    }
}

/**
 * Records unhandled promise rejections for the duration of a case.
 *
 * @returns The collected reasons, and the removal to call when the case is done.
 */
function trackUnhandledRejections(): { reasons: unknown[]; restore: () => void } {
    const reasons: unknown[] = [];
    const listener = (reason: unknown): void => {
        reasons.push(reason);
    };
    process.on('unhandledRejection', listener);
    return {
        reasons,
        restore: () => {
            process.off('unhandledRejection', listener);
        },
    };
}

describe('JmHistoryManager', () => {
    before(() => {
        initDom();
    });

    it('does not record changes by default', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        assert.strictEqual(jm.historyManager.isEnabled(), false);
        assert.strictEqual(jm.historyManager.undo(), false);
        assert.strictEqual(jm.historyManager.redo(), false);

        const mind = createMind('Default off');
        mind.addNode(JmNodeContent.createText('Node'), { parentId: 'history_root' }, { nodeId: 'default_node' });
        await jm.open(mind);

        const node = mind.findNodeById('default_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('Changed');
        assert.strictEqual(jm.historyManager.undo(), false);
        assert.strictEqual(mind.findNodeById('default_node')!.content.value, 'Changed');
        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), false);
        jm.close();
    });

    it('undoes and redoes a content change', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Content');
        mind.addNode(JmNodeContent.createText('Before'), { parentId: 'history_root' }, { nodeId: 'content_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('content_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('After');
        assert.strictEqual(jm.historyManager.canUndo(), true);
        await waitFor(() => nodeText('content_node') === 'After', 'the changed content to reach the canvas');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('content_node')!.content.value, 'Before');
        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), true);
        await waitFor(() => nodeText('content_node') === 'Before', 'the undone content to reach the canvas');

        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('content_node')!.content.value, 'After');
        assert.strictEqual(jm.historyManager.canUndo(), true);
        assert.strictEqual(jm.historyManager.canRedo(), false);
        await waitFor(() => nodeText('content_node') === 'After', 'the redone content to reach the canvas');
        jm.close();
    });

    it('enable does nothing when already enabled, and clear keeps the toggle', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Enable twice');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'enable_node' });
        await jm.open(mind);
        jm.historyManager.enable();
        assert.strictEqual(jm.historyManager.isEnabled(), true);

        const node = mind.findNodeById('enable_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('B');
        jm.historyManager.enable();
        assert.strictEqual(jm.historyManager.canUndo(), true, 'a second enable must not clear the history');

        jm.historyManager.clear();
        assert.strictEqual(jm.historyManager.isEnabled(), true);
        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(mind.findNodeById('enable_node')!.content.value, 'B', 'clear must not change the map');
        jm.close();
    });

    it('undoes and redoes a node addition with its options and sibling position', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = createMind('Add node');
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'add_a' });
            mind.addNode(JmNodeContent.createText('C'), { parentId: 'history_root' }, { nodeId: 'add_c' });
            await jm.open(mind);
            jm.historyManager.enable();

            mind.addNode(
                JmNodeContent.createText('B'),
                { parentId: 'history_root', position: 1 },
                {
                    nodeId: 'add_b',
                    folded: true,
                    side: JmNodeSide.SideB,
                    data: { key: 'value' },
                    style: { tone: JmTone.Danger, incoming: {} },
                }
            );
            assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['add_a', 'add_b', 'add_c']);
            await waitFor(
                () => nodeCount('add_b') === 1 && paintedNodeCount() === 4,
                'the added node to be painted'
            );
            const addedPosition = nodePosition('add_b');
            assert.strictEqual(nodeText('add_b'), 'B');

            assert.strictEqual(jm.historyManager.undo(), true);
            assert.strictEqual(mind.findNodeById('add_b'), null);
            assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['add_a', 'add_c']);
            await waitFor(
                () => nodeCount('add_b') === 0 && paintedNodeCount() === 3,
                'the undone addition to leave the canvas'
            );

            assert.strictEqual(jm.historyManager.redo(), true);
            const restored = mind.findNodeById('add_b');
            assert.ok(restored);
            assert.strictEqual(restored.id, 'add_b');
            assert.strictEqual(restored.parent!.id, 'history_root');
            assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['add_a', 'add_b', 'add_c']);
            assert.strictEqual(restored.content.value, 'B');
            assert.strictEqual(restored.folded, true);
            assert.strictEqual(restored.side, JmNodeSide.SideB);
            assert.deepStrictEqual(restored.data, { key: 'value' });
            assert.deepStrictEqual(copyPlain(restored.style), { tone: JmTone.Danger, incoming: {} });
            await waitFor(
                () => nodeCount('add_b') === 1 && paintedNodeCount() === 4,
                'the redone addition to be painted'
            );
            assert.strictEqual(nodeText('add_b'), 'B');
            assert.deepStrictEqual(
                nodePosition('add_b'),
                addedPosition,
                'the redone node should be painted at its old place'
            );
            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('restores a removed subtree, its sibling position and its attached edges on undo', async () => withStubbedRects(async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Remove subtree');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'rm_a' });
        mind.addNode(
            JmNodeContent.createText('B'),
            { parentId: 'history_root' },
            {
                nodeId: 'rm_b',
                folded: false,
                side: JmNodeSide.SideA,
                data: { role: 'parent' },
                style: { tone: JmTone.Primary, incoming: {} },
            }
        );
        mind.addNode(JmNodeContent.createText('C'), { parentId: 'history_root' }, { nodeId: 'rm_c' });
        mind.addNode(
            JmNodeContent.createText('B1'),
            { parentId: 'rm_b' },
            {
                nodeId: 'rm_b1',
                folded: true,
                side: JmNodeSide.SideB,
                data: { depth: 1 },
                style: { background: '#123456', incoming: { color: '#abcdef' } },
            }
        );
        mind.addNode(JmNodeContent.createText('B2'), { parentId: 'rm_b1' }, { nodeId: 'rm_b2' });
        mind.addNode(JmNodeContent.createText('B3'), { parentId: 'rm_b' }, { nodeId: 'rm_b3' });
        mind.addEdge('rm_b', 'rm_a', JmEdgeType.Link, {
            edgeId: 'rm_edge_1',
            label: 'linked',
            style: { color: '#ff0000', width: 2 },
        });
        mind.addEdge('rm_b1', 'rm_c', JmEdgeType.Link, {
            edgeId: 'rm_edge_2',
            label: 'deep',
            style: { pattern: JmLinePattern.Dashed },
        });
        mind.addEdge('rm_a', 'rm_c', JmEdgeType.Link, { edgeId: 'keep_edge', label: 'unrelated' });
        await jm.open(mind);
        jm.historyManager.enable();
        const beforeB = nodePosition('rm_b');
        const beforeB3 = nodePosition('rm_b3');
        assert.strictEqual(paintedNodeCount(), 7);

        mind.removeNode('rm_b');
        assert.strictEqual(mind.findNodeById('rm_b'), null);
        assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['rm_a', 'rm_c']);
        assert.strictEqual(Object.keys(mind._edges).length, 1);
        await waitFor(
            () => ['rm_b', 'rm_b1', 'rm_b2', 'rm_b3'].every((id) => nodeCount(id) === 0),
            'the removed subtree to leave the canvas'
        );
        assert.strictEqual(paintedNodeCount(), 3);

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['rm_a', 'rm_b', 'rm_c']);

        const b = mind.findNodeById('rm_b');
        const b1 = mind.findNodeById('rm_b1');
        const b2 = mind.findNodeById('rm_b2');
        const b3 = mind.findNodeById('rm_b3');
        assert.ok(b);
        assert.ok(b1);
        assert.ok(b2);
        assert.ok(b3);
        assert.strictEqual(b.parent!.id, 'history_root');
        assert.deepStrictEqual(b.children.map((child) => child.id), ['rm_b1', 'rm_b3']);
        assert.deepStrictEqual(b1.children.map((child) => child.id), ['rm_b2']);
        assert.strictEqual(b2.parent!.id, 'rm_b1');
        assert.strictEqual(b3.parent!.id, 'rm_b');

        assert.strictEqual(b.content.value, 'B');
        assert.strictEqual(b.folded, false);
        assert.strictEqual(b.side, JmNodeSide.SideA);
        assert.deepStrictEqual(b.data, { role: 'parent' });
        assert.deepStrictEqual(copyPlain(b.style), { tone: JmTone.Primary, incoming: {} });
        assert.strictEqual(b1.content.value, 'B1');
        assert.strictEqual(b1.folded, true);
        assert.strictEqual(b1.side, JmNodeSide.SideB);
        assert.deepStrictEqual(b1.data, { depth: 1 });
        assert.deepStrictEqual(copyPlain(b1.style), {
            background: '#123456',
            incoming: { color: '#abcdef' },
        });
        assert.strictEqual(b2.content.value, 'B2');
        assert.strictEqual(b3.content.value, 'B3');

        const edges = Object.values(mind._edges);
        assert.strictEqual(edges.length, 3);
        const edge1 = mind._edges['rm_edge_1'];
        const edge2 = mind._edges['rm_edge_2'];
        assert.ok(edge1);
        assert.strictEqual(edge1.sourceNodeId, 'rm_b');
        assert.strictEqual(edge1.targetNodeId, 'rm_a');
        assert.strictEqual(edge1.type, JmEdgeType.Link);
        assert.strictEqual(edge1.label, 'linked');
        assert.deepStrictEqual(edge1.style, { color: '#ff0000', width: 2 });
        assert.ok(edge2);
        assert.strictEqual(edge2.sourceNodeId, 'rm_b1');
        assert.strictEqual(edge2.targetNodeId, 'rm_c');
        assert.strictEqual(edge2.label, 'deep');
        assert.deepStrictEqual(edge2.style, { pattern: JmLinePattern.Dashed });
        assert.ok(mind._edges['keep_edge']);
        await waitFor(
            () => ['rm_b', 'rm_b1', 'rm_b2', 'rm_b3'].every((id) => nodeCount(id) === 1)
                && paintedNodeCount() === 7,
            'the restored subtree to be painted'
        );
        assert.strictEqual(nodeText('rm_b'), 'B');
        assert.strictEqual(nodeText('rm_b3'), 'B3');
        assert.deepStrictEqual(nodePosition('rm_b'), beforeB, 'the restored node should return to its old place');
        assert.deepStrictEqual(nodePosition('rm_b3'), beforeB3, 'the restored child should return to its old place');

        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('rm_b'), null);
        assert.strictEqual(mind.findNodeById('rm_b1'), null);
        assert.deepStrictEqual(mind.root.children.map((child) => child.id), ['rm_a', 'rm_c']);
        assert.strictEqual(Object.keys(mind._edges).length, 1);
        await waitFor(
            () => ['rm_b', 'rm_b1', 'rm_b2', 'rm_b3'].every((id) => nodeCount(id) === 0)
                && paintedNodeCount() === 3,
            'the redone removal to take the subtree off the canvas'
        );

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.ok(mind.findNodeById('rm_b'));
        assert.ok(mind._edges['rm_edge_1']);
        assert.ok(mind._edges['rm_edge_2']);
        await waitFor(
            () => ['rm_b', 'rm_b1', 'rm_b2', 'rm_b3'].every((id) => nodeCount(id) === 1)
                && paintedNodeCount() === 7,
            'the subtree to be painted again after the second undo'
        );
        assert.deepStrictEqual(nodePosition('rm_b'), beforeB, 'the node should return to its old place again');
        jm.close();
    }));

    it('restores parent, sibling position and side after moving a node', async () => withStubbedRects(async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Move node');
        mind.addNode(JmNodeContent.createText('P1'), { parentId: 'history_root' }, { nodeId: 'mv_p1' });
        mind.addNode(JmNodeContent.createText('P2'), { parentId: 'history_root' }, { nodeId: 'mv_p2' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'mv_p1' }, { nodeId: 'mv_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'mv_p1' }, { nodeId: 'mv_b' });
        mind.addNode(JmNodeContent.createText('C'), { parentId: 'mv_p1' }, { nodeId: 'mv_c' });
        await jm.open(mind);
        jm.historyManager.enable();

        const beforeC = nodePosition('mv_c');
        mind.moveNode('mv_c', { parentId: 'mv_p2', position: 0, side: JmNodeSide.SideB });
        assert.strictEqual(mind.findNodeById('mv_c')!.parent!.id, 'mv_p2');
        assert.strictEqual(mind.findNodeById('mv_c')!.side, JmNodeSide.SideB);
        await waitFor(() => !isAtPosition('mv_c', beforeC), 'the moved node to be placed at its new position');
        const movedC = nodePosition('mv_c');
        assert.ok(!isAtPosition('mv_c', beforeC), 'the moved node should leave its old place');

        assert.strictEqual(jm.historyManager.undo(), true);
        const moved = mind.findNodeById('mv_c');
        assert.ok(moved);
        assert.strictEqual(moved.parent!.id, 'mv_p1');
        assert.strictEqual(moved.side, JmNodeSide.SideA);
        assert.deepStrictEqual(mind.findNodeById('mv_p1')!.children.map((child) => child.id), ['mv_a', 'mv_b', 'mv_c']);
        assert.deepStrictEqual(mind.findNodeById('mv_p2')!.children.map((child) => child.id), []);
        await waitFor(() => isAtPosition('mv_c', beforeC), 'the undone move to return the node to its old place');

        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('mv_c')!.parent!.id, 'mv_p2');
        assert.strictEqual(mind.findNodeById('mv_c')!.side, JmNodeSide.SideB);
        assert.deepStrictEqual(mind.findNodeById('mv_p2')!.children.map((child) => child.id), ['mv_c']);
        assert.deepStrictEqual(mind.findNodeById('mv_p1')!.children.map((child) => child.id), ['mv_a', 'mv_b']);
        await waitFor(() => isAtPosition('mv_c', movedC), 'the redone move to place the node at its new position');

        const beforeA = nodePosition('mv_a');
        mind.moveNode('mv_a', { parentId: 'mv_p1', position: 1 });
        assert.deepStrictEqual(mind.findNodeById('mv_p1')!.children.map((child) => child.id), ['mv_b', 'mv_a']);
        await waitFor(() => !isAtPosition('mv_a', beforeA), 'the reordered sibling to be laid out again');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.deepStrictEqual(mind.findNodeById('mv_p1')!.children.map((child) => child.id), ['mv_a', 'mv_b']);
        await waitFor(() => isAtPosition('mv_a', beforeA), 'the undone reorder to restore the sibling position');
        jm.close();
    }));

    it('restores node style and map style to their whole previous declarations', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Style');
        mind.addNode(JmNodeContent.createText('N'), { parentId: 'history_root' }, { nodeId: 'style_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('style_node');
        assert.ok(node);
        node.style = { tone: JmTone.Danger, incoming: { color: '#112233' } };
        await waitFor(() => nodeFill('style_node') === DANGER_FILL, 'the styled node to take the danger fill');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.deepStrictEqual(copyPlain(node.style), { incoming: {} });
        await waitFor(() => nodeFill('style_node') === DEFAULT_FILL, 'the undone style to restore the default fill');
        assert.strictEqual(jm.historyManager.redo(), true);
        await waitFor(() => nodeFill('style_node') === DANGER_FILL, 'the redone style to restore the danger fill');
        assert.strictEqual(jm.historyManager.undo(), true);

        node.style.tone = JmTone.Warning;
        await waitFor(() => nodeFill('style_node') === WARNING_FILL, 'the warning tone to reach the node element');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(node.style.tone, undefined);
        await waitFor(() => nodeFill('style_node') === DEFAULT_FILL, 'the undone tone to restore the default fill');

        mind.style = { defaultTone: JmTone.Primary };
        await waitFor(() => nodeFill('style_node') === PRIMARY_FILL, 'the map tone to reach the node element');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.deepStrictEqual(copyPlain(mind.style), { theme: 'default' });
        await waitFor(() => nodeFill('style_node') === DEFAULT_FILL, 'the undone map style to restore the default fill');

        mind.style.defaultTone = JmTone.Danger;
        await waitFor(() => nodeFill('style_node') === DANGER_FILL, 'the danger map tone to reach the node element');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.deepStrictEqual(copyPlain(mind.style), { theme: 'default' });
        await waitFor(() => nodeFill('style_node') === DEFAULT_FILL, 'the undone map tone to restore the default fill');
        assert.strictEqual(jm.historyManager.redo(), true);
        assert.deepStrictEqual(copyPlain(mind.style), { theme: 'default', defaultTone: JmTone.Danger });
        await waitFor(() => nodeFill('style_node') === DANGER_FILL, 'the redone map tone to reach the node element');
        jm.close();
    });

    it('treats collapseAll and expandAll as one step each', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Batch fold');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'fold_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'fold_a' }, { nodeId: 'fold_b' });
        mind.addNode(JmNodeContent.createText('C'), { parentId: 'fold_b' }, { nodeId: 'fold_c' });
        mind.addNode(JmNodeContent.createText('D'), { parentId: 'history_root' }, { nodeId: 'fold_d' });
        await jm.open(mind);
        jm.historyManager.enable();

        mind.collapseAll();
        assert.strictEqual(mind.findNodeById('fold_b')!.folded, true);
        assert.strictEqual(mind.findNodeById('fold_c')!.folded, true);
        assert.strictEqual(mind.findNodeById('fold_d')!.folded, true);
        await waitFor(
            () => nodeVisibility('fold_b') === 'hidden' && nodeVisibility('fold_c') === 'hidden',
            'the collapsed subtree to be hidden'
        );
        assert.strictEqual(nodeVisibility('fold_a'), 'visible', 'the folded node itself stays on screen');
        assert.strictEqual(nodeVisibility('fold_d'), 'visible', 'a folded leaf stays on screen');

        assert.strictEqual(jm.historyManager.undo(), true);
        for (const id of ['fold_a', 'fold_b', 'fold_c', 'fold_d']) {
            assert.strictEqual(mind.findNodeById(id)!.folded, false, `${id} should be back to unfolded`);
        }
        assert.strictEqual(jm.historyManager.canUndo(), false, 'one batch call must be one step');
        await waitFor(
            () => nodeVisibility('fold_b') === 'visible' && nodeVisibility('fold_c') === 'visible',
            'the undone collapse to show the subtree again'
        );

        assert.strictEqual(jm.historyManager.redo(), true);
        await waitFor(
            () => nodeVisibility('fold_b') === 'hidden' && nodeVisibility('fold_c') === 'hidden',
            'the redone collapse to hide the subtree again'
        );
        mind.collapseAll();
        mind.expandAll();
        assert.strictEqual(mind.findNodeById('fold_b')!.folded, false);
        assert.strictEqual(mind.findNodeById('fold_c')!.folded, false);
        await waitFor(
            () => nodeVisibility('fold_b') === 'visible' && nodeVisibility('fold_c') === 'visible',
            'the expanded subtree to be shown'
        );

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('fold_b')!.folded, true, 'undo eliminates the whole expandAll batch');
        assert.strictEqual(mind.findNodeById('fold_c')!.folded, true);
        assert.strictEqual(mind.findNodeById('fold_d')!.folded, true);
        await waitFor(
            () => nodeVisibility('fold_b') === 'hidden' && nodeVisibility('fold_c') === 'hidden',
            'the undone expandAll to hide the subtree again'
        );
        jm.close();
    });

    it('treats expandToDepth and expandToNode as one step each and skips no-op batches', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const depthMind = createMind('Depth');
        depthMind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'depth_a' });
        depthMind.addNode(JmNodeContent.createText('B'), { parentId: 'depth_a' }, { nodeId: 'depth_b' });
        depthMind.addNode(JmNodeContent.createText('C'), { parentId: 'depth_b' }, { nodeId: 'depth_c' });
        await jm.open(depthMind);
        jm.historyManager.enable();

        depthMind.expandAll();
        assert.strictEqual(jm.historyManager.canUndo(), false, 'a call that changes nothing makes no step');

        depthMind.expandToDepth(1);
        assert.strictEqual(depthMind.findNodeById('depth_a')!.folded, true);
        await waitFor(
            () => nodeVisibility('depth_b') === 'hidden' && nodeVisibility('depth_c') === 'hidden',
            'the nodes below the depth to be hidden'
        );
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(depthMind.findNodeById('depth_a')!.folded, false);
        assert.strictEqual(jm.historyManager.canUndo(), false);
        await waitFor(
            () => nodeVisibility('depth_b') === 'visible' && nodeVisibility('depth_c') === 'visible',
            'the undone depth fold to show the nodes again'
        );
        assert.strictEqual(jm.historyManager.redo(), true);
        await waitFor(
            () => nodeVisibility('depth_b') === 'hidden' && nodeVisibility('depth_c') === 'hidden',
            'the redone depth fold to hide the nodes again'
        );

        const nodeMind = createMind('Node');
        nodeMind.addNode(
            JmNodeContent.createText('A'),
            { parentId: 'history_root' },
            { nodeId: 'node_a', folded: true }
        );
        nodeMind.addNode(
            JmNodeContent.createText('B'),
            { parentId: 'node_a' },
            { nodeId: 'node_b', folded: true }
        );
        nodeMind.addNode(
            JmNodeContent.createText('C'),
            { parentId: 'node_b' },
            { nodeId: 'node_c', folded: true }
        );
        await jm.open(nodeMind);
        jm.historyManager.enable();

        nodeMind.expandToNode('node_c');
        assert.strictEqual(nodeMind.findNodeById('node_a')!.folded, false);
        assert.strictEqual(nodeMind.findNodeById('node_b')!.folded, false);
        assert.strictEqual(nodeMind.findNodeById('node_c')!.folded, false);
        await waitFor(
            () => nodeVisibility('node_a') === 'visible'
                && nodeVisibility('node_b') === 'visible'
                && nodeVisibility('node_c') === 'visible',
            'the expanded path to be shown'
        );

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(nodeMind.findNodeById('node_a')!.folded, true);
        assert.strictEqual(nodeMind.findNodeById('node_b')!.folded, true);
        assert.strictEqual(nodeMind.findNodeById('node_c')!.folded, true);
        assert.strictEqual(jm.historyManager.canUndo(), false);
        await waitFor(
            () => nodeVisibility('node_a') === 'visible'
                && nodeVisibility('node_b') === 'hidden'
                && nodeVisibility('node_c') === 'hidden',
            'the undone expansion to fold the path again'
        );
        assert.strictEqual(jm.historyManager.redo(), true);
        await waitFor(
            () => nodeVisibility('node_a') === 'visible'
                && nodeVisibility('node_b') === 'visible'
                && nodeVisibility('node_c') === 'visible',
            'the redone expansion to show the path again'
        );
        jm.close();
    });

    it('undoes and redoes edge additions and removals', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Edges');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'edge_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'history_root' }, { nodeId: 'edge_b' });
        await jm.open(mind);
        jm.historyManager.enable();

        mind.addEdge('edge_a', 'edge_b', JmEdgeType.Link, {
            edgeId: 'edge_1',
            label: 'related',
            style: { color: '#654321', width: 3 },
        });
        assert.ok(mind._edges['edge_1']);

        assert.strictEqual(jm.historyManager.undo(), true);
        const removedAfterUndo = mind._edges['edge_1'];
        assert.strictEqual(removedAfterUndo, undefined);

        assert.strictEqual(jm.historyManager.redo(), true);
        const restored = mind._edges['edge_1'];
        assert.ok(restored);
        assert.strictEqual(restored.sourceNodeId, 'edge_a');
        assert.strictEqual(restored.targetNodeId, 'edge_b');
        assert.strictEqual(restored.type, JmEdgeType.Link);
        assert.strictEqual(restored.label, 'related');
        assert.deepStrictEqual(restored.style, { color: '#654321', width: 3 });

        assert.strictEqual(mind.removeEdge('edge_1'), true);
        assert.strictEqual(mind._edges['edge_1'], undefined);
        assert.strictEqual(jm.historyManager.undo(), true);
        const restoredAgain = mind._edges['edge_1'];
        assert.ok(restoredAgain);
        assert.strictEqual(restoredAgain.label, 'related');
        assert.deepStrictEqual(restoredAgain.style, { color: '#654321', width: 3 });
        assert.strictEqual(jm.historyManager.redo(), true);
        const removedAfterRedo = mind._edges['edge_1'];
        assert.strictEqual(removedAfterRedo, undefined);
        jm.close();
    });

    it('clears the redo stack when a new change follows an undo', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Redo clear');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'redo_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('redo_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('B');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(jm.historyManager.canRedo(), true);

        node.content = JmNodeContent.createText('C');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('redo_node')!.content.value, 'A');
        jm.close();
    });

    it('never records undo or redo itself as a new step', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Undo redo steps');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'steps_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('steps_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('B');
        node.content = JmNodeContent.createText('C');

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('steps_node')!.content.value, 'B');
        assert.strictEqual(jm.historyManager.canUndo(), true);
        assert.strictEqual(jm.historyManager.canRedo(), true);

        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('steps_node')!.content.value, 'C');
        assert.strictEqual(jm.historyManager.canUndo(), true);
        assert.strictEqual(jm.historyManager.canRedo(), false);

        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('steps_node')!.content.value, 'A');
        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), true);

        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('steps_node')!.content.value, 'B');
        assert.strictEqual(jm.historyManager.canUndo(), true);
        assert.strictEqual(jm.historyManager.canRedo(), true);
        assert.strictEqual(jm.historyManager.redo(), true);
        assert.strictEqual(mind.findNodeById('steps_node')!.content.value, 'C');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        jm.close();
    });

    it('does not record selection, panning or zooming', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('View state');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'view_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        jm.commander.selectNodes(['view_node']);
        jm.commander.zoomTo(1.5);
        jm.commander.panTo(12, -8);
        await new Promise((resolve) => setTimeout(resolve, 20));

        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), ['view_node']);
        jm.close();
    });

    it('clears history on open of another map, reopening the same map, and close', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        jm.historyManager.enable();

        const first = createMind('First', 'first_root');
        first.addNode(JmNodeContent.createText('A'), { parentId: 'first_root' }, { nodeId: 'first_a' });
        await jm.open(first);

        const firstNode = first.findNodeById('first_a');
        assert.ok(firstNode);
        firstNode.content = JmNodeContent.createText('A edited');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        await jm.open(first);
        assert.strictEqual(jm.historyManager.canUndo(), false, 'reopening the same map clears history');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.isEnabled(), true, 'reopening keeps the recording toggle');

        firstNode.content = JmNodeContent.createText('A edited again');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        const second = createMind('Second', 'second_root');
        second.addNode(JmNodeContent.createText('B'), { parentId: 'second_root' }, { nodeId: 'second_b' });
        await jm.open(second);
        assert.strictEqual(jm.historyManager.canUndo(), false, 'opening another map clears history');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.isEnabled(), true);

        const secondNode = second.findNodeById('second_b');
        assert.ok(secondNode);
        secondNode.content = JmNodeContent.createText('B edited');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        jm.close();
        assert.strictEqual(jm.historyManager.canUndo(), false, 'closing clears history');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.isEnabled(), true, 'closing keeps the recording toggle');
        assert.strictEqual(jm.historyManager.undo(), false);
    });

    it('disable stops recording, clears history and starts empty after enable', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Disable');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'disable_node' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('disable_node');
        assert.ok(node);
        node.content = JmNodeContent.createText('B');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        jm.historyManager.disable();
        assert.strictEqual(jm.historyManager.isEnabled(), false);
        assert.strictEqual(jm.historyManager.canUndo(), false);
        assert.strictEqual(jm.historyManager.canRedo(), false);

        node.content = JmNodeContent.createText('C');
        assert.strictEqual(jm.historyManager.canUndo(), false, 'changes while disabled are not recorded');

        jm.historyManager.enable();
        assert.strictEqual(jm.historyManager.canUndo(), false);
        node.content = JmNodeContent.createText('D');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('disable_node')!.content.value, 'C');
        assert.strictEqual(jm.historyManager.canUndo(), false);
        jm.close();
    });

    it('undoes a model call immediately after it returns', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Immediate');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'immediate_a' });
        await jm.open(mind);
        jm.historyManager.enable();

        const added = mind.addChildNode('Added', 'history_root');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById(added.id), null, 'undo must not wait for async event delivery');

        const node = mind.findNodeById('immediate_a');
        assert.ok(node);
        node.content = JmNodeContent.createText('Changed');
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('immediate_a')!.content.value, 'A');
        jm.close();
    });

    it('keeps selection, viewport and zoom while undoing, and does not select restored nodes', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('View restore');
        mind.addNode(JmNodeContent.createText('Keep'), { parentId: 'history_root' }, { nodeId: 'keep_node' });
        mind.addNode(JmNodeContent.createText('Remove'), { parentId: 'history_root' }, { nodeId: 'remove_node' });
        mind.addNode(JmNodeContent.createText('Child'), { parentId: 'remove_node' }, { nodeId: 'remove_child' });
        await jm.open(mind);
        jm.historyManager.enable();

        jm.commander.selectNodes(['keep_node']);
        jm.commander.zoomTo(1.5);
        jm.commander.panTo(12, -8);
        const viewportBefore = jm.commander.getViewport();
        const selectedBefore = jm.commander.getSelectedNodeIds();

        mind.removeNode('remove_node');
        assert.strictEqual(jm.historyManager.undo(), true);
        await waitFor(
            () => viewRoot().querySelectorAll('[data-jm-node-id="remove_node"]').length > 0,
            'the restored node to be painted'
        );

        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), selectedBefore);
        assert.deepStrictEqual(
            [...viewRoot().querySelectorAll('.jsmind-node-selected')].map((element) => element.getAttribute('data-jm-node-id')),
            ['keep_node'],
            'a node restored by undo must not be selected'
        );
        const viewportAfter = jm.commander.getViewport();
        assert.strictEqual(viewportAfter.scale, viewportBefore.scale);
        assert.strictEqual(viewportAfter.x, viewportBefore.x);
        assert.strictEqual(viewportAfter.y, viewportBefore.y);
        jm.close();
    });

    it('paints a removed subtree again at its original place after undo', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = createMind('Paint restore');
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'paint_a' });
            mind.addNode(JmNodeContent.createText('A1'), { parentId: 'paint_a' }, { nodeId: 'paint_a1' });
            mind.addNode(JmNodeContent.createText('B'), { parentId: 'history_root' }, { nodeId: 'paint_b' });
            await jm.open(mind);
            jm.historyManager.enable();

            const beforeA = nodePosition('paint_a');
            const beforeA1 = nodePosition('paint_a1');
            assert.strictEqual(paintedNodeCount(), 4);

            mind.removeNode('paint_a');
            await waitFor(() => paintedNodeCount() === 2, 'the removed subtree to leave the canvas');

            assert.strictEqual(jm.historyManager.undo(), true);
            await waitFor(
                () => paintedNodeCount() === 4
                    && viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="paint_a"]').length === 1
                    && viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="paint_a1"]').length === 1,
                'the restored subtree to be painted'
            );
            assert.deepStrictEqual(nodePosition('paint_a'), beforeA, 'restored node should return to its old place');
            assert.deepStrictEqual(nodePosition('paint_a1'), beforeA1, 'restored child should return to its old place');
            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('leaves no ghost node when an addition is undone before it is painted', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Ghost add');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'ghost_a' });
        await jm.open(mind);
        jm.historyManager.enable();
        assert.strictEqual(paintedNodeCount(), 2);

        const added = mind.addChildNode('Ghost', 'history_root');
        assert.strictEqual(jm.historyManager.undo(), true, 'undo must apply before the queued add event lands');
        assert.strictEqual(mind.findNodeById(added.id), null);

        // Let the queued NodeAdded and NodeRemoved events and their relayout run.
        await new Promise((resolve) => setTimeout(resolve, 300));
        assert.strictEqual(
            viewRoot().querySelectorAll(`.jsmind-node[data-jm-node-id="${added.id}"]`).length,
            0,
            'an undone addition must not stay on the canvas'
        );
        assert.strictEqual(paintedNodeCount(), 2, 'the canvas must match the model');
        jm.close();
    });

    it('handles a removal undone before the removal event is delivered', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        const rejections = trackUnhandledRejections();
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = createMind('Immediate remove');
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'immediate_remove_a' });
            mind.addNode(JmNodeContent.createText('A1'), { parentId: 'immediate_remove_a' }, { nodeId: 'immediate_remove_a1' });
            mind.addNode(JmNodeContent.createText('B'), { parentId: 'history_root' }, { nodeId: 'immediate_remove_b' });
            await jm.open(mind);
            jm.historyManager.enable();

            const beforeA = nodePosition('immediate_remove_a');
            const beforeA1 = nodePosition('immediate_remove_a1');
            assert.strictEqual(paintedNodeCount(), 4);

            mind.removeNode('immediate_remove_a');
            assert.strictEqual(jm.historyManager.undo(), true, 'undo must apply before the queued removal event lands');
            assert.ok(mind.findNodeById('immediate_remove_a'));
            assert.ok(mind.findNodeById('immediate_remove_a1'));

            await waitFor(
                () => paintedNodeCount() === 4
                    && viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="immediate_remove_a"]').length === 1
                    && viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="immediate_remove_a1"]').length === 1,
                'the restored subtree to be painted while the removal event is in flight'
            );
            await new Promise((resolve) => setTimeout(resolve, 50));
            assert.deepStrictEqual(nodePosition('immediate_remove_a'), beforeA, 'restored node should be in its old place');
            assert.deepStrictEqual(nodePosition('immediate_remove_a1'), beforeA1, 'restored child should be in its old place');
            assert.strictEqual(paintedNodeCount(), 4);
            assert.deepStrictEqual(rejections.reasons, [], 'an undone removal must not raise unhandled rejections');
            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            rejections.restore();
        }
    });

    it('keeps a side value of a node restored through undo', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = createMind('Side restore');
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'side_restore_a' });
        await jm.open(mind);
        jm.historyManager.enable();

        const node = mind.findNodeById('side_restore_a');
        assert.ok(node);
        const sideBefore = node.side;
        node.side = JmNodeSide.SideB;
        assert.strictEqual(jm.historyManager.undo(), true);
        assert.strictEqual(mind.findNodeById('side_restore_a')!.side, sideBefore);
        jm.close();
    });

    it('leaves no ghost node when a style change lands after its node was removed and undone', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = createMind('Style then remove');
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'style_ghost_a' });
            mind.addNode(JmNodeContent.createText('B'), { parentId: 'history_root' }, { nodeId: 'style_ghost_b' });
            await jm.open(mind);
            jm.historyManager.enable();
            assert.strictEqual(paintedNodeCount(), 3);

            const node = mind.findNodeById('style_ghost_a');
            assert.ok(node);
            node.style = { tone: JmTone.Danger, incoming: {} };
            mind.removeNode('style_ghost_a');
            assert.strictEqual(jm.historyManager.undo(), true, 'undo must apply before the queued events land');

            // Let the queued style, removal and restoration events and their repaints run.
            await new Promise((resolve) => setTimeout(resolve, 400));
            assert.strictEqual(
                viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="style_ghost_a"]').length,
                1,
                'a stale style repaint must not paint a second element for the id'
            );
            assert.strictEqual(paintedNodeCount(), 3, 'the canvas must match the model');
            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('does not settle a content change onto a node restored by immediate undo', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        const rejections = trackUnhandledRejections();
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = createMind('Content then remove');
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'history_root' }, { nodeId: 'content_ghost_a' });
            mind.addNode(JmNodeContent.createText('B'), { parentId: 'history_root' }, { nodeId: 'content_ghost_b' });
            await jm.open(mind);
            jm.historyManager.enable();

            const node = mind.findNodeById('content_ghost_a');
            assert.ok(node);
            node.content = JmNodeContent.createText('Changed');
            mind.removeNode('content_ghost_a');
            assert.strictEqual(jm.historyManager.undo(), true, 'undo must apply before the queued events land');

            // Let the queued content, removal and restoration events and their
            // relayouts run.
            await waitFor(
                () => paintedNodeCount() === 3
                    && viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="content_ghost_a"]').length === 1,
                'the restored node to be painted while the content update is in flight'
            );
            await new Promise((resolve) => setTimeout(resolve, 100));
            assert.strictEqual(paintedNodeCount(), 3, 'the canvas must match the model');
            assert.strictEqual(
                viewRoot().querySelector('.jsmind-node[data-jm-node-id="content_ghost_a"]')!.textContent,
                'Changed',
                'the restored node keeps the content the map has'
            );
            assert.deepStrictEqual(rejections.reasons, [], 'a stale content update must not raise unhandled rejections');
            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            rejections.restore();
        }
    });
});
