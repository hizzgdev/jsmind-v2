import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import JsMind from '../../src/application/jsmind.ts';
import { DEFAULT_OPTIONS, type JsMindOptions } from '../../src/common/option.ts';
import { DomUtility } from '../../src/common/dom.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import { JmNodeSide } from '../../src/model/data/node.ts';
import { JSMIND_THEME_DEFAULT, JmTone, type JmNodeStyle } from '../../src/model/data/style.ts';
import { JmView } from '../../src/view/index.ts';
import { MindmapArranger } from '../../src/arranger/mindmap.ts';
import { initDom, JSMIND_CONTAINER_ID } from '../setup/jsdom.ts';
import { TEST_EDGE_11TO2, TEST_MIND, TEST_NODE_1, TEST_NODE_11, TEST_NODE_2 } from '../setup/data.ts';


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

/** Count of painted node elements, including the ones a folded branch hides. */
function paintedNodeCount(): number {
    return viewRoot().querySelectorAll('.jsmind-node').length;
}

/** Count of painted lines. */
function paintedLineCount(): number {
    return viewRoot().querySelectorAll('.jsmind-edges path').length;
}

/**
 * Reads a node element's fill, the custom property the tone lands on.
 *
 * @remarks
 * Class-qualified on purpose: the expander drawn beside a node carries the same
 * node id and has no tone of its own to read. Returns `null` while the element
 * is not in the document, which is a real state - a measurement detaches the
 * element for a frame - so a poll must read through it instead of failing.
 *
 * @param nodeId - Node to read.
 * @returns The fill as written on that element, or null if it is not there.
 */
function readFill(nodeId: string): string | null {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`);
    return element ? (element as HTMLElement).style.getPropertyValue('--jm-node-fill') : null;
}

/**
 * Reads a node element's fill, failing when the node is not rendered.
 *
 * @param nodeId - Node to read.
 * @returns The fill as written on that element.
 */
function nodeFill(nodeId: string): string {
    const fill = readFill(nodeId);
    assert.notStrictEqual(fill, null, `node ${nodeId} should be rendered`);
    return fill as string;
}

/**
 * Waits until a condition holds, then returns.
 *
 * @remarks
 * Model events reach the view through `setTimeout`, and the repaint itself
 * waits a frame to measure, so a style change is not observable on the next
 * tick. Polling says so explicitly instead of scattering sleeps; a short
 * deadline keeps a regression a failure rather than a hang.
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
 * Reads a painted node's layout position from its `style.left` / `style.top`.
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
 * Reads a painted node's text as written into the element.
 *
 * @param nodeId - Node to read.
 * @returns The element's current HTML, which is the node's text content.
 */
function nodeText(nodeId: string): string {
    const element = viewRoot().querySelector(`.jsmind-node[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
    assert.ok(element, `node ${nodeId} should be rendered`);
    return element.innerHTML;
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
 * Distance between two painted positions, in pixels.
 *
 * @param a - First position.
 * @param b - Second position.
 * @returns Euclidean distance.
 */
function distance(
    a: { left: number; top: number },
    b: { left: number; top: number }
): number {
    return Math.hypot(a.left - b.left, a.top - b.top);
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
 * Builds a two-node map whose ids are fixed.
 *
 * @remarks
 * Fixed ids are what lets a second map share them with the first, which is the
 * shape of the reported "old nodes stayed" case: the renderer keys everything on
 * the id, so a map built with generated ids could never hit it.
 *
 * @param name - Map name, so a failure names the map it came from.
 * @param childStyle - Style to create the child with.
 * @returns The map, with one child under the root.
 */
function buildMap(name: string, childStyle?: JmNodeStyle): JmMind {
    const mind = new JmMind({ name }, { rootNodeId: 'shared_root' });
    mind.addNode(
        JmNodeContent.createText('Shared'),
        { parentId: 'shared_root' },
        { nodeId: 'shared_child', style: childStyle }
    );
    return mind;
}


/**
 * Tells a test when the deferred style repaint starts measuring.
 *
 * @remarks
 * The repaint waits a frame to run and another one inside the measurement, so a
 * case that wants to act while it is in flight has to be told when that started
 * instead of guessing a delay. The first measurement after a style change is the
 * repaint's: an `open` only measures once it has closed and cleared, which is
 * what the caller does after awaiting this.
 *
 * @returns The signal to await, and the restore to call when the case is done.
 */
function repaintMeasurementStarted(): { started: Promise<void>; restore: () => void } {
    const originalMeasureElement = DomUtility.measureElement;
    let markStarted: () => void = () => {};
    const started = new Promise<void>((resolve) => {
        markStarted = resolve;
    });
    DomUtility.measureElement = async (element: HTMLElement, container: HTMLElement): Promise<DOMRect> => {
        const measuring = originalMeasureElement.call(DomUtility, element, container);
        markStarted();
        return await measuring;
    };
    return {
        started,
        restore: () => {
            DomUtility.measureElement = originalMeasureElement;
        },
    };
}


/**
 * Records unhandled promise rejections for the duration of a case.
 *
 * @remarks
 * A repaint is fired and forgotten, so a repaint that outlives its map has
 * nowhere to report a failure: it surfaces as an unhandled rejection instead,
 * which only a test that races the view can see.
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


describe('JsMind', async () => {
    before(() => {
        initDom();
    });

    it('static properties', () => {
        assert.ok(JsMind.Version);
        assert.ok(JsMind.Author);
        assert.strictEqual(JsMind.NodeContent, JmNodeContent);
        assert.strictEqual(JsMind.NodeContent.createText('hello').getText(), 'hello');
        assert.strictEqual(JsMind.NodeSide, JmNodeSide);
        assert.strictEqual(JsMind.NodeSide.Left, -1);
        assert.strictEqual(JsMind.NodeSide.Left, JmNodeSide.SideB);
        assert.strictEqual(JsMind.NodeSide.Right, 1);
        assert.strictEqual(JsMind.NodeSide.Right, JmNodeSide.SideA);
        assert.strictEqual(JsMind.NodeSide.Center, 0);
    });

    it('open mind map', async () => {
        const opts: JsMindOptions = DEFAULT_OPTIONS;
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, opts);
        await jm.open(TEST_MIND);
        assert.ok(jm);
        assert.strictEqual(JsMind.Version, '2.0');

        assert.ok(jm.mind);
        assert.deepStrictEqual(jm.mind.meta, TEST_MIND.meta);
        assert.strictEqual(jm.mind.root.id, TEST_MIND.options.rootNodeId);
        assert.strictEqual(jm.mind.root.content.value, TEST_MIND.meta.name);

        // Rendered content lives in a shadow root, so the host element's own
        // querySelector cannot see it. That is the isolation working, not a
        // missing node — the root is open, so it stays reachable.
        const containerElement = document.getElementById(JSMIND_CONTAINER_ID);
        const shadowRoot = containerElement?.shadowRoot;
        assert.ok(shadowRoot, 'the view must render into an open shadow root');

        const node1Element = shadowRoot.querySelector(`[data-jm-node-id="${TEST_NODE_1.id}"]`);
        assert.ok(node1Element);
        const node2Element = shadowRoot.querySelector(`[data-jm-node-id="${TEST_NODE_2.id}"]`);
        assert.ok(node2Element);
        const node11Element = shadowRoot.querySelector(`[data-jm-node-id="${TEST_NODE_11.id}"]`);
        assert.ok(node11Element);
        const edge11to2Element = shadowRoot.querySelector(`[data-jm-edge-id="${TEST_EDGE_11TO2.id}"]`);
        assert.ok(!edge11to2Element);
    });

    it('replaces previous rendered content when created again on the same host', async () => {
        const opts: JsMindOptions = DEFAULT_OPTIONS;
        const first = await JsMind.create(JSMIND_CONTAINER_ID, opts);
        await first.open(TEST_MIND);
        first.close();

        const secondMind = new JmMind({ name: 'Second Map' }, { rootNodeId: 'second_root' });
        secondMind.addChildNode('Only in second', secondMind.root.id);

        const second = await JsMind.create(JSMIND_CONTAINER_ID, opts);
        await second.open(secondMind);

        const shadowRoot = document.getElementById(JSMIND_CONTAINER_ID)?.shadowRoot;
        assert.ok(shadowRoot, 'the reused host must still have an open shadow root');
        assert.strictEqual(shadowRoot.querySelectorAll('.jsmind-inner').length, 1,
            'recreating the view must not stack inner containers');
        assert.ok(shadowRoot.querySelector('[data-jm-node-id="second_root"]'),
            'the new map\'s root should be in the shadow root');
        assert.strictEqual(shadowRoot.querySelector(`[data-jm-node-id="${TEST_NODE_1.id}"]`), null,
            'nodes from the previous map must not remain clickable');
    });

    it('keeps native scrolling from the documented options literal', async () => {
        // The literal the API reference and the refusal message print, written
        // the way a caller would write it: a group whose fields are optional,
        // no spread of the defaults. It has to compile as well as run - and the
        // omitted padding and expander have to keep their defaults.
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, { view: { viewportMode: 'native' } });
        await jm.open(TEST_MIND);
        const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
        assert.strictEqual(jm.commander.getViewport().mode, 'native');
        assert.strictEqual(inner.style.overflow, '', 'a native instance writes no overflow of its own');
        assert.strictEqual(inner.style.transform, '');
    });

    it('repaints the node whose style changed while the map is open', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Styled');
        await jm.open(mind);

        const element = viewRoot().querySelector('.jsmind-node[data-jm-node-id="shared_child"]');
        assert.ok(element, 'the child should be rendered');
        assert.strictEqual(
            nodeFill('shared_child'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Default]!.fillColor,
            'the node should start in the default tone'
        );

        // The reported call: reassign the style on the model and nothing else.
        const node = mind.findNodeById('shared_child');
        assert.ok(node, 'the child should be findable by id');
        node.style = { tone: JmTone.Danger };

        await waitFor(
            () => readFill('shared_child') === JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.fillColor,
            'the node to be repainted with its new tone'
        );
        // The repaint measures the node, and a measurement detaches the element
        // for a frame - so "the same element is still on screen" is polled rather
        // than read once.
        await waitFor(
            () => viewRoot().querySelector('.jsmind-node[data-jm-node-id="shared_child"]') === element,
            'the repainted node to remain the element that was already on screen'
        );

        assert.strictEqual(paintedNodeCount(), 2, 'a repaint must not add a second element for the same node');
    });

    it('repaints the whole map when the map style changes', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Themed');
        await jm.open(mind);
        assert.strictEqual(
            readFill('shared_child'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Default]!.fillColor,
            'the child should start in the default tone'
        );

        // One write on the document, none on the nodes: the shape "Tone: All
        // Nodes" had to use before the declaration was observable.
        mind.style.defaultTone = JmTone.Danger;

        const dangerFill = JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.fillColor;
        // Polled through `readFill`, not `nodeFill`: a repaint detaches each
        // element for a frame to measure it, and the assertion would fire on
        // that transient state instead of retrying.
        await waitFor(
            () => readFill('shared_root') === dangerFill && readFill('shared_child') === dangerFill,
            'both nodes to follow the new default tone'
        );
        assert.strictEqual(paintedNodeCount(), 2, 'a whole-map repaint must not add elements');
    });

    it('repaints the map when the whole declaration is assigned', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Assigned');
        await jm.open(mind);
        assert.strictEqual(
            readFill('shared_root'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Default]!.fillColor,
            'the root should start in the default tone'
        );

        mind.style = { defaultTone: JmTone.Primary };

        const primaryFill = JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!.fillColor;
        await waitFor(
            () => readFill('shared_root') === primaryFill,
            'the assigned declaration to reach the map'
        );
    });

    it('keeps repainting after a theme write is refused', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Refused');
        await jm.open(mind);

        // Not a preset in this version. Before the write was checked, this
        // landed in the model and every later repaint rejected in the
        // coordinator, so the map froze while the declaration said otherwise.
        assert.throws(() => { mind.style.theme = 'dark'; }, /unknown theme: dark/);
        assert.deepStrictEqual({ ...mind.style }, { theme: 'default' }, 'the map keeps the theme it can render');

        mind.style.defaultTone = JmTone.Danger;
        const dangerFill = JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.fillColor;
        await waitFor(
            () => readFill('shared_root') === dangerFill && readFill('shared_child') === dangerFill,
            'the write after a refused theme to repaint the map'
        );
    });

    it('closes the map off the canvas and reopens it with the style it has now', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Reopened');
        await jm.open(mind);
        assert.strictEqual(paintedNodeCount(), 2);
        assert.strictEqual(paintedLineCount(), 1);

        jm.close();

        assert.strictEqual(jm.mind, null);
        assert.strictEqual(paintedNodeCount(), 0, 'a closed map must leave no nodes on the canvas');
        assert.strictEqual(paintedLineCount(), 0, 'a closed map must leave no lines on the canvas');

        // The view forgets the map here too, so a command that needs one reports
        // that instead of acting on the map that was just closed.
        assert.throws(
            () => jm.commander.selectNodes(['shared_child']),
            /No mind map is currently open/,
            'selecting after close must be refused, not applied to the closed map'
        );
        assert.throws(
            () => jm.commander.centerOn('shared_child'),
            /No mind map is currently open/,
            'centring after close must be refused, not applied to the closed map'
        );
        // Clearing a selection is valid in every state, closed included.
        jm.commander.selectNodes(null);

        // No observer is attached now, so this change stays in the model - the
        // state a caller is in when it reopens the map instead of waiting for a
        // repaint.
        const node = mind.findNodeById('shared_child');
        assert.ok(node, 'the closed map keeps its model');
        node.style = { tone: JmTone.Danger };

        await jm.open(mind);

        assert.strictEqual(paintedNodeCount(), 2, 'the reopened map should paint once, not twice');
        assert.strictEqual(
            nodeFill('shared_child'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.fillColor,
            'reopening should paint the style the model carries now, not the one it had on first open'
        );
    });

    it('opening another map on the same view replaces the painted one', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(buildMap('First'));
        assert.strictEqual(paintedNodeCount(), 2);

        // Same ids, different style - the shape of the reported case, where the
        // old elements stayed beside the new ones and the count doubled.
        await jm.open(buildMap('Second', { tone: JmTone.Danger }));

        assert.strictEqual(paintedNodeCount(), 2, 'the previous map must not stay beside the new one');
        assert.strictEqual(paintedLineCount(), 1, 'the previous map\'s line must not stay either');
        assert.strictEqual(
            viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="shared_child"]').length,
            1,
            'the shared id should be painted once'
        );
        assert.strictEqual(
            nodeFill('shared_child'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.fillColor,
            'the node on screen should be the new map\'s'
        );
    });

    it('repaints every node a loop restyles in one measurement pass', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Recoloured' }, { rootNodeId: 'loop_root' });
        const ids = ['loop_a', 'loop_b', 'loop_c'];
        for (const id of ids) {
            mind.addNode(JmNodeContent.createText(id), { parentId: 'loop_root' }, { nodeId: id });
        }
        await jm.open(mind);
        assert.strictEqual(paintedNodeCount(), 4);

        // Count measurement batches, not settle passes. Every measurement waits
        // for a frame, so a repaint that walks the nodes one await at a time
        // shows up here as one batch per node - and it still settles once, which
        // is why counting `settle` passes cannot tell the two implementations
        // apart. A batch is a group of measurements that overlap: all of them
        // start before the first one finishes.
        const originalMeasureElement = DomUtility.measureElement;
        let inFlight = 0;
        let batches = 0;
        let widest = 0;
        DomUtility.measureElement = async (): Promise<DOMRect> => {
            if (inFlight === 0) {
                batches++;
            }
            inFlight++;
            widest = Math.max(widest, inFlight);
            try {
                return await new Promise<DOMRect>((resolve) => {
                    requestAnimationFrame(() => resolve(stubRect(60, 20)));
                });
            } finally {
                inFlight--;
            }
        };
        const settle = JmView.prototype.settle;
        let passes = 0;
        JmView.prototype.settle = async function (this: JmView, ...args) {
            passes++;
            return await settle.apply(this, args);
        };
        try {
            for (const id of ids) {
                const node = mind.findNodeById(id);
                assert.ok(node, `node ${id} should exist`);
                node.style = { tone: JmTone.Warning };
            }

            const warningFill = JSMIND_THEME_DEFAULT.tones![JmTone.Warning]!.fillColor;
            await waitFor(() => ids.every((id) => readFill(id) === warningFill), 'all three nodes to be repainted');
            // Give a second pass the chance it would have had if one had been
            // scheduled, so "one pass" is measured rather than assumed.
            await new Promise((resolve) => setTimeout(resolve, 30));

            assert.strictEqual(batches, 1, `restyling ${ids.length} nodes should measure them in one batch, got ${batches}`);
            assert.strictEqual(widest, ids.length, 'every restyled node should be measured in that same batch');
            assert.strictEqual(passes, 1, `restyling ${ids.length} nodes should settle the map once, got ${passes}`);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            JmView.prototype.settle = settle;
        }
    });

    it('measures a restyled batch unscaled even while the map is zoomed', async () => {
        // The zoom is what this case is about, and it needs an instance that
        // owns the box - which is the default mode.
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = new JmMind({ name: 'Zoomed' }, { rootNodeId: 'zoom_root' });
        const ids = ['zoom_a', 'zoom_b'];
        for (const id of ids) {
            mind.addNode(JmNodeContent.createText(id), { parentId: 'zoom_root' }, { nodeId: id });
        }
        await jm.open(mind);
        jm.commander.zoomTo(2);
        const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
        assert.notStrictEqual(inner.style.transform, 'none', 'the map should be zoomed before the restyle');

        // Sampled where a real measurement reads its box - after the frame, not
        // when the measurement was requested. The transform has to be out of the
        // way for the whole batch: a per-node unscaled window (the tempting
        // `Promise.all` over `refreshNodeStyle`) puts it back as soon as the
        // first node finishes, and the rest would measure at 2x.
        const originalMeasureElement = DomUtility.measureElement;
        const sampled: string[] = [];
        DomUtility.measureElement = async (): Promise<DOMRect> => {
            await new Promise((resolve) => requestAnimationFrame(resolve));
            sampled.push(inner.style.transform);
            return stubRect(50, 20);
        };
        try {
            for (const id of ids) {
                const node = mind.findNodeById(id);
                assert.ok(node, `node ${id} should exist`);
                node.style = { tone: JmTone.Danger };
            }

            await waitFor(() => sampled.length === ids.length, 'every restyled node to be measured');
            assert.ok(
                sampled.every((transform) => transform === 'none'),
                `every node in the batch should be measured unscaled, got ${JSON.stringify(sampled)}`
            );
            assert.notStrictEqual(inner.style.transform, 'none', 'the zoom should be back once the batch is measured');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('takes a node deleted from the model off the canvas for good', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Deleting');
        mind.addNode(JmNodeContent.createText('Doomed'), { parentId: 'shared_child' }, { nodeId: 'doomed_node' });
        await jm.open(mind);
        assert.strictEqual(paintedNodeCount(), 3);

        // The documented way to refresh an open map is to reopen it, so a
        // deleted node that survives its own removal would be painted beside the
        // next rendering - the ghost the issue is about.
        mind.removeNode('shared_child');
        await waitFor(() => paintedNodeCount() === 1, 'the deleted subtree to leave the canvas');
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="doomed_node"]').length, 0,
            'the deleted node\'s own child must go with it');

        jm.close();
        await jm.open(buildMap('Next', { tone: JmTone.Primary }));

        assert.strictEqual(paintedNodeCount(), 2, 'the deleted subtree must not come back with the next map');
        assert.strictEqual(paintedLineCount(), 1);
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="doomed_node"]').length, 0,
            'nothing painted for the deleted subtree should remain');
    });

    it('relayouts an open map after a node is removed, keeping the last settle the only repaint', async () => {
        // jsdom has no layout engine, so without a fixed size every node would
        // measure 0x0 and every coordinate would collapse onto the same value -
        // the assertions below would then hold no matter what a removal does.
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            // No options: the instance a caller who only calls create()/open()
            // gets, which is the default viewport mode the zoom below runs in.
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = new JmMind({ name: 'Relayout' }, { rootNodeId: 'relayout_root' });
            for (const id of ['relayout_a', 'relayout_b', 'relayout_c']) {
                mind.addNode(JmNodeContent.createText(id), { parentId: 'relayout_root' }, { nodeId: id });
            }
            await jm.open(mind);

            const nodesBox = (): HTMLElement => {
                const element = viewRoot().querySelector('.jsmind-nodes');
                assert.ok(element, 'the nodes container should be painted');
                return element as HTMLElement;
            };

            // The layout the removal has to change: three siblings stacked, the
            // canvas tall enough for all of them.
            assert.strictEqual(nodePosition('relayout_a').top, 50);
            assert.strictEqual(nodePosition('relayout_b').top, 90);
            assert.strictEqual(nodePosition('relayout_c').top, 130);
            assert.strictEqual(parseFloat(nodesBox().style.height), 200);

            // Zoomed before the removal: refreshing the picture by reopening the
            // map would clear this, which is the behaviour being removed here.
            jm.commander.zoomTo(2);
            const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
            assert.strictEqual(jm.commander.getViewport().scale, 2);
            assert.notStrictEqual(inner.style.transform, 'none');

            mind.removeNode('relayout_b');

            // The element leaving the canvas is what the old behaviour already
            // did; the assertions below are about everything it left behind.
            await waitFor(() => viewRoot().querySelectorAll('[data-jm-node-id="relayout_b"]').length === 0,
                'the removed node to leave the canvas');

            assert.strictEqual(nodePosition('relayout_a').top, 50, 'the first sibling should stay put');
            assert.strictEqual(nodePosition('relayout_c').top, 90,
                'the siblings below the removed node should move up into its place');
            assert.strictEqual(parseFloat(nodesBox().style.height), 160,
                'the canvas should shrink to the remaining nodes');
            assert.strictEqual(jm.commander.getViewport().scale, 2, 'removing a node must not reset the zoom');
            assert.notStrictEqual(inner.style.transform, 'none', 'the zoom should still be applied');

            jm.close();
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('a style change followed by close does not paint the closed map back', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Closed');
        await jm.open(mind);

        const node = mind.findNodeById('shared_child');
        assert.ok(node, 'the child should be findable by id');
        node.style = { tone: JmTone.Danger };
        // Same turn: the repaint is queued for the next frame and must notice
        // that the map it was queued for is gone.
        jm.close();

        await new Promise((resolve) => setTimeout(resolve, 50));

        assert.strictEqual(paintedNodeCount(), 0, 'a queued repaint must not resurrect a closed map');
    });

    it('a repaint in flight when another map is opened does not touch the canvas', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Raced');
        await jm.open(mind);

        const { reasons, restore: stopTracking } = trackUnhandledRejections();
        const { started, restore: restoreMeasurement } = repaintMeasurementStarted();
        try {
            const node = mind.findNodeById('shared_child');
            assert.ok(node, 'the child should be findable by id');
            node.style = { tone: JmTone.Danger };

            // Act in the frame the repaint spends measuring. Up to that point the
            // repaint only has a queued node; here it holds that node's element
            // out of the document, which is exactly what the next map takes away.
            await started;
            await jm.open(buildMap('Next', { tone: JmTone.Primary }));

            // Give whatever the repaint still had queued the chance to run.
            await new Promise((resolve) => setTimeout(resolve, 50));

            assert.strictEqual(paintedNodeCount(), 2, 'the replaced map must not stay beside the new one');
            assert.strictEqual(paintedLineCount(), 1, 'the replaced map\'s line must not stay either');
            assert.strictEqual(
                viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="shared_child"]').length,
                1,
                'the restyled node must not be painted a second time'
            );
            assert.strictEqual(
                nodeFill('shared_child'),
                JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!.fillColor,
                'the node on screen should be the new map\'s'
            );
            assert.deepStrictEqual(reasons, [], 'a repaint whose map is gone must not reject');
        } finally {
            restoreMeasurement();
            stopTracking();
        }
    });

    it('a repaint in flight when the map is closed leaves the canvas empty', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Raced closed');
        await jm.open(mind);

        const { reasons, restore: stopTracking } = trackUnhandledRejections();
        const { started, restore: restoreMeasurement } = repaintMeasurementStarted();
        try {
            const node = mind.findNodeById('shared_child');
            assert.ok(node, 'the child should be findable by id');
            node.style = { tone: JmTone.Danger };

            await started;
            jm.close();

            await new Promise((resolve) => setTimeout(resolve, 50));

            assert.strictEqual(paintedNodeCount(), 0, 'the closed map must not be painted back');
            assert.strictEqual(paintedLineCount(), 0, 'nor may its line come back');
            assert.deepStrictEqual(reasons, [], 'a repaint whose map is gone must not reject');
        } finally {
            restoreMeasurement();
            stopTracking();
        }
    });

    it('relayouts a reparented node without opening the map again', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Reparent' }, { rootNodeId: 'move_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'move_root' }, { nodeId: 'move_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'move_root' }, { nodeId: 'move_b' });
        mind.addNode(JmNodeContent.createText('C'), { parentId: 'move_a' }, { nodeId: 'move_c' });
        mind.addNode(JmNodeContent.createText('D'), { parentId: 'move_c' }, { nodeId: 'move_d' });
        await jm.open(mind);

        const beforeC = nodePosition('move_c');
        const beforeD = nodePosition('move_d');
        const beforeA = nodePosition('move_a');
        const beforeB = nodePosition('move_b');
        assert.ok(
            distance(beforeC, beforeA) < distance(beforeC, beforeB),
            'C should start next to A, not B'
        );

        mind.moveNode('move_c', { parentId: 'move_b' });

        await waitFor(() => {
            const c = nodePosition('move_c');
            const a = nodePosition('move_a');
            const b = nodePosition('move_b');
            return distance(c, b) < distance(c, a) && (c.left !== beforeC.left || c.top !== beforeC.top);
        }, 'C to be painted next to its new parent B');

        const afterC = nodePosition('move_c');
        const afterD = nodePosition('move_d');
        const afterA = nodePosition('move_a');
        const afterB = nodePosition('move_b');
        assert.ok(
            distance(afterC, afterB) < distance(afterC, afterA),
            `C should land near B, not A; C=${JSON.stringify(afterC)} A=${JSON.stringify(afterA)} B=${JSON.stringify(afterB)}`
        );
        assert.ok(
            afterD.left !== beforeD.left || afterD.top !== beforeD.top,
            'C\'s child should follow C to the new parent'
        );
        assert.ok(
            distance(afterD, afterC) < distance(afterD, beforeC),
            'C\'s child should stay with C after the move'
        );
    });

    it('relayouts siblings when a node is reordered under the same parent', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Reorder' }, { rootNodeId: 'order_root' });
        const ids = ['order_a', 'order_b', 'order_c'] as const;
        for (const id of ids) {
            mind.addNode(JmNodeContent.createText(id), { parentId: 'order_root' }, { nodeId: id });
        }
        await jm.open(mind);

        const topsBefore = ids.map((id) => nodePosition(id).top);
        const stackDirection = Math.sign(topsBefore[1] - topsBefore[0]);
        assert.ok(
            stackDirection !== 0 && Math.sign(topsBefore[2] - topsBefore[1]) === stackDirection,
            `siblings should be stacked in insertion order before the move, got ${JSON.stringify(topsBefore)}`
        );

        mind.moveNode('order_c', { parentId: 'order_root', position: 0 });

        const followsOrder = (order: readonly string[]): boolean => {
            const tops = order.map((id) => nodePosition(id).top);
            return Math.sign(tops[1] - tops[0]) === stackDirection
                && Math.sign(tops[2] - tops[1]) === stackDirection;
        };

        await waitFor(
            () => followsOrder(['order_c', 'order_a', 'order_b']),
            'painted sibling order to follow the new model order'
        );

        assert.ok(
            followsOrder(['order_c', 'order_a', 'order_b']),
            `C, A, B should be painted in the new sibling order, got ${JSON.stringify(ids.map((id) => nodePosition(id).top))}`
        );
    });

    it('hides the expander of a node whose only child is moved away', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Last child moved' }, { rootNodeId: 'last_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'last_root' }, { nodeId: 'last_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'last_a' }, { nodeId: 'last_b' });
        mind.addNode(JmNodeContent.createText('C'), { parentId: 'last_root' }, { nodeId: 'last_c' });
        await jm.open(mind);

        const expanderVisibility = (nodeId: string): string => {
            const element = viewRoot().querySelector(`.jsmind-node-expander[data-jm-node-id="${nodeId}"]`) as HTMLElement | null;
            assert.ok(element, `the expander of ${nodeId} should exist`);
            return element.style.visibility;
        };

        assert.strictEqual(expanderVisibility('last_a'), 'visible', 'A has a child, so its expander is shown');
        assert.strictEqual(expanderVisibility('last_c'), 'hidden', 'C is a leaf, so it has no expander');

        // B is A's only child: moving it under C makes A a leaf and C a parent.
        mind.moveNode('last_b', { parentId: 'last_c' });

        await waitFor(
            () => mind.findNodeById('last_b')?.parent?.id === 'last_c' && expanderVisibility('last_c') === 'visible',
            'C to be painted with an expander after B joins it'
        );
        await waitFor(
            () => expanderVisibility('last_a') === 'hidden',
            'the expander of A to disappear after its only child moved away'
        );
        assert.strictEqual(nodeVisibility('last_a'), 'visible', 'A itself stays on screen');

        // Moving B back swaps the two again.
        mind.moveNode('last_b', { parentId: 'last_a' });

        await waitFor(
            () => expanderVisibility('last_a') === 'visible',
            'the expander of A to come back after B returns'
        );
        await waitFor(
            () => expanderVisibility('last_c') === 'hidden',
            'the expander of C to disappear after its only child moved away'
        );
    });

    it('hides the expander of a node whose only child is removed', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Last child removed' }, { rootNodeId: 'removed_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'removed_root' }, { nodeId: 'removed_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'removed_a' }, { nodeId: 'removed_b' });
        await jm.open(mind);

        const expander = viewRoot().querySelector('.jsmind-node-expander[data-jm-node-id="removed_a"]') as HTMLElement | null;
        assert.ok(expander, 'the expander of A should exist');
        assert.strictEqual(expander.style.visibility, 'visible', 'A has a child, so its expander is shown');

        mind.removeNode('removed_b');

        await waitFor(
            () => expander.style.visibility === 'hidden',
            'the expander of A to disappear after its only child was removed'
        );
    });

    it('keeps the current zoom after a node is moved', async () => {
        // The zoom is what this case is about, and it needs an instance that
        // owns the box - which is the default mode.
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = new JmMind({ name: 'Zoomed move' }, { rootNodeId: 'zoom_move_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'zoom_move_root' }, { nodeId: 'zoom_move_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'zoom_move_root' }, { nodeId: 'zoom_move_b' });
        await jm.open(mind);

        jm.commander.zoomTo(2);
        const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
        assert.strictEqual(jm.commander.getViewport().scale, 2);
        assert.notStrictEqual(inner.style.transform, 'none', 'the map should be zoomed before the move');

        const topA = nodePosition('zoom_move_a').top;
        const topB = nodePosition('zoom_move_b').top;
        mind.moveNode('zoom_move_b', { parentId: 'zoom_move_root', position: 0 });

        await waitFor(() => {
            const a = nodePosition('zoom_move_a');
            const b = nodePosition('zoom_move_b');
            return Math.sign(a.top - b.top) === Math.sign(topB - topA) && a.top !== b.top;
        }, 'the reordered nodes to be painted');

        assert.strictEqual(jm.commander.getViewport().scale, 2, 'moveNode must not reset the zoom');
        assert.notStrictEqual(inner.style.transform, 'none', 'the inner transform must not return to identity');
    });

    it('updates painted text and moves neighbours when a node\'s content changes, without opening the map again', async () => {
        // jsdom has no layout engine, so the measurement has to be stubbed: a
        // content change only moves neighbours when the new text is measured
        // wider than the old one. The stub starts at 60 and jumps to 180 after
        // the assignment, so only the remasure of the updated node picks up
        // the new width.
        const originalMeasureElement = DomUtility.measureElement;
        let width = 60;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(width, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
            const mind = new JmMind({ name: 'Content' }, { rootNodeId: 'content_root' });
            mind.addNode(JmNodeContent.createText('Short'), { parentId: 'content_root' }, { nodeId: 'content_parent' });
            mind.addNode(JmNodeContent.createText('Child'), { parentId: 'content_parent' }, { nodeId: 'content_child' });
            await jm.open(mind);

            assert.strictEqual(nodeText('content_parent'), 'Short');
            const childBefore = nodePosition('content_child');

            width = 180;
            const longer = 'a much longer label than before';
            const node = mind.findNodeById('content_parent');
            assert.ok(node, 'the parent should be findable by id');
            node.content = JmNodeContent.createText(longer);

            await waitFor(
                () => nodeText('content_parent') === longer && nodePosition('content_child').left !== childBefore.left,
                'the painted text to update and the child to move out of the way'
            );

            assert.strictEqual(nodeText('content_parent'), longer, 'the painted node should show the new text');
            const childAfter = nodePosition('content_child');
            assert.notStrictEqual(
                childAfter.left,
                childBefore.left,
                `the child should move when its parent grows; before=${childBefore.left} after=${childAfter.left}`
            );
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('hides and shows children when a node is folded and unfolded, without opening the map again', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Fold' }, { rootNodeId: 'fold_root' });
        mind.addNode(JmNodeContent.createText('Parent'), { parentId: 'fold_root' }, { nodeId: 'fold_parent' });
        mind.addNode(JmNodeContent.createText('Child'), { parentId: 'fold_parent' }, { nodeId: 'fold_child' });
        await jm.open(mind);

        assert.notStrictEqual(nodeVisibility('fold_child'), 'hidden', 'the child should be visible after open');

        const node = mind.findNodeById('fold_parent');
        assert.ok(node, 'the parent should be findable by id');
        node.folded = true;
        await waitFor(
            () => nodeVisibility('fold_child') === 'hidden',
            'the child to be hidden after its parent is folded'
        );
        assert.strictEqual(nodeVisibility('fold_child'), 'hidden');

        node.folded = false;
        await waitFor(
            () => nodeVisibility('fold_child') !== 'hidden',
            'the child to become visible again after its parent is unfolded'
        );
        assert.strictEqual(nodeVisibility('fold_child'), 'visible');
    });

    it('moves a node across the root when its side changes, without opening the map again', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
            const mind = new JmMind({ name: 'Side' }, { rootNodeId: 'side_root' });
            mind.addNode(JmNodeContent.createText('Leaf'), { parentId: 'side_root' }, { nodeId: 'side_leaf' });
            await jm.open(mind);

            const rootBefore = nodePosition('side_root').left;
            const leftBefore = nodePosition('side_leaf').left;
            const sideBefore = Math.sign(leftBefore - rootBefore);
            assert.ok(sideBefore !== 0, `the node should start on one side of the root; leaf=${leftBefore} root=${rootBefore}`);

            const node = mind.findNodeById('side_leaf');
            assert.ok(node, 'the leaf should be findable by id');
            node.side = JmNodeSide.SideB;

            const crossedRoot = (): boolean => {
                const root = nodePosition('side_root').left;
                const leaf = nodePosition('side_leaf').left;
                return Math.sign(leaf - root) === -sideBefore;
            };
            await waitFor(crossedRoot, 'the node to be painted on the other side of the root');

            const rootAfter = nodePosition('side_root').left;
            const leftAfter = nodePosition('side_leaf').left;
            assert.ok(
                crossedRoot(),
                `the node should cross the root on the x axis; before leaf=${leftBefore} root=${rootBefore}, after leaf=${leftAfter} root=${rootAfter}`
            );
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('keeps the current zoom after a node\'s content changes', async () => {
        // The zoom is what this case is about, and it needs an instance that
        // owns the box - which is the default mode. Content is the path that
        // re-measures, so it is the one most likely to clear the transform if
        // the refresh went through open() / takeOverViewport().
        const originalMeasureElement = DomUtility.measureElement;
        let width = 60;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(width, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = new JmMind({ name: 'Zoomed content' }, { rootNodeId: 'zoom_content_root' });
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'zoom_content_root' }, { nodeId: 'zoom_content_a' });
            await jm.open(mind);

            jm.commander.zoomTo(2);
            const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
            assert.strictEqual(jm.commander.getViewport().scale, 2);
            assert.notStrictEqual(inner.style.transform, 'none', 'the map should be zoomed before the content update');

            width = 180;
            const node = mind.findNodeById('zoom_content_a');
            assert.ok(node, 'the node should be findable by id');
            node.content = JmNodeContent.createText('a much longer label than before');

            await waitFor(
                () => nodeText('zoom_content_a') === 'a much longer label than before',
                'the painted text to update after the content change'
            );

            assert.strictEqual(jm.commander.getViewport().scale, 2, 'a content update must not reset the zoom');
            assert.notStrictEqual(inner.style.transform, 'none', 'the inner transform must not return to identity');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('relayouts the siblings when a node is added to an open map', async () => {
        // jsdom has no layout engine, so without a fixed size every node would
        // measure 0x0 and every coordinate would collapse onto the same value -
        // the assertions below would then hold whatever an addition does.
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            // No options: the default mode, which is what the reported case ran.
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = new JmMind({ name: 'Added' }, { rootNodeId: 'added_root' });
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'added_root' }, { nodeId: 'added_a' });
            mind.addNode(JmNodeContent.createText('C'), { parentId: 'added_root' }, { nodeId: 'added_c' });
            await jm.open(mind);

            const nodesBox = (): HTMLElement => {
                const element = viewRoot().querySelector('.jsmind-nodes');
                assert.ok(element, 'the nodes container should be painted');
                return element as HTMLElement;
            };

            // The layout the addition has to change: two siblings stacked, the
            // canvas tall enough for both of them.
            assert.strictEqual(nodePosition('added_a').top, 50);
            assert.strictEqual(nodePosition('added_c').top, 90);
            assert.strictEqual(parseFloat(nodesBox().style.height), 160);
            assert.strictEqual(paintedNodeCount(), 3);
            assert.strictEqual(paintedLineCount(), 2);

            // The reported call: change the model of a map that is already open,
            // with no `open` in between to rebuild the picture.
            mind.addNode(JmNodeContent.createText('B'), { parentId: 'added_root', position: 1 }, { nodeId: 'added_b' });

            await waitFor(
                () => viewRoot().querySelectorAll('[data-jm-node-id="added_b"]').length > 0
                    && nodePosition('added_c').top === 130,
                'the new node to be painted and the sibling below it to make room'
            );

            assert.strictEqual(nodePosition('added_b').top, 90, 'the new node should take the position it asked for');
            assert.strictEqual(nodePosition('added_a').top, 50, 'the sibling above should stay put');
            assert.strictEqual(nodePosition('added_c').top, 130, 'the sibling below should move down');
            assert.strictEqual(parseFloat(nodesBox().style.height), 200, 'the canvas should grow with the new node');
            assert.strictEqual(paintedNodeCount(), 4);
            assert.strictEqual(paintedLineCount(), 3);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('keeps the current zoom when a node is added to an open map', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        try {
            // The zoom is what this case is about, and it needs an instance that
            // owns the box - which is the default mode.
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = new JmMind({ name: 'Zoomed add' }, { rootNodeId: 'zoom_add_root' });
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'zoom_add_root' }, { nodeId: 'zoom_add_a' });
            await jm.open(mind);
            assert.strictEqual(paintedNodeCount(), 2);

            jm.commander.zoomTo(2);
            const inner = viewRoot().querySelector('.jsmind-inner') as HTMLElement;
            assert.strictEqual(jm.commander.getViewport().scale, 2);
            assert.notStrictEqual(inner.style.transform, 'none', 'the map should be zoomed before the addition');

            // `addChildNode` is the call a host makes, and the id it generates is
            // the model's business - the case reads the node it returned instead
            // of guessing one.
            const added = mind.addChildNode('B', mind.root.id);

            await waitFor(
                () => viewRoot().querySelectorAll(`[data-jm-node-id="${added.id}"]`).length > 0,
                'the new node to be painted'
            );

            assert.strictEqual(paintedNodeCount(), 3);
            assert.strictEqual(jm.commander.getViewport().scale, 2, 'adding a node must not reset the zoom');
            assert.notStrictEqual(inner.style.transform, 'none', 'the inner transform must not return to identity');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('clears a deleted subtree when the map is closed before the removal is delivered', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Closed before removal');
        mind.addNode(JmNodeContent.createText('Doomed'), { parentId: 'shared_child' }, { nodeId: 'doomed_node' });
        await jm.open(mind);
        assert.strictEqual(paintedNodeCount(), 3);

        mind.removeNode('shared_child');
        // Same turn: the removal has not been delivered yet, so the deleted
        // subtree is still painted, and it is no longer in the model for a
        // walk over the model to find.
        jm.close();

        assert.strictEqual(paintedNodeCount(), 0, 'the deleted subtree must leave the canvas with the close');
        assert.strictEqual(paintedLineCount(), 0, 'and so must its lines');
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="doomed_node"]').length, 0);

        // Different ids from the deleted map, so anything painted for the
        // deleted subtree can be told apart from the next map's own nodes.
        const next = new JmMind({ name: 'Next' }, { rootNodeId: 'next_root' });
        next.addNode(JmNodeContent.createText('Next'), { parentId: 'next_root' }, { nodeId: 'next_child' });
        await jm.open(next);
        await new Promise((resolve) => setTimeout(resolve, 50));

        assert.strictEqual(paintedNodeCount(), 2, 'the deleted subtree must not appear beside the next map');
        assert.strictEqual(paintedLineCount(), 1);
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="shared_child"]').length, 0,
            'the deleted node must not appear with the next map');
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="doomed_node"]').length, 0,
            'nor may its child');
        jm.close();
    });

    it('leaves the canvas empty when a deleted node is closed after the page caught up', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Closed after removal');
        mind.addNode(JmNodeContent.createText('Doomed'), { parentId: 'shared_child' }, { nodeId: 'doomed_node' });
        await jm.open(mind);

        mind.removeNode('shared_child');
        await waitFor(() => paintedNodeCount() === 1, 'the deleted subtree to leave the canvas');

        jm.close();

        assert.strictEqual(paintedNodeCount(), 0, 'a closed map must leave no nodes on the canvas');
        assert.strictEqual(paintedLineCount(), 0, 'a closed map must leave no lines on the canvas');
        assert.strictEqual(viewRoot().querySelectorAll('.jsmind-nodes').length, 1, 'the nodes layer must stay');
        assert.strictEqual(viewRoot().querySelectorAll('.jsmind-edges').length, 1, 'the edges layer must stay');
    });

    it('paints the nodes still in the model again when the same map is reopened after a deletion', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Reopened after removal' }, { rootNodeId: 'reopen_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'reopen_root' }, { nodeId: 'reopen_a' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'reopen_root' }, { nodeId: 'reopen_b' });
        mind.addNode(JmNodeContent.createText('B1'), { parentId: 'reopen_b' }, { nodeId: 'reopen_b1' });
        await jm.open(mind);
        assert.strictEqual(paintedNodeCount(), 4);

        mind.removeNode('reopen_a');
        // Closed before the removal is delivered.
        jm.close();
        assert.strictEqual(paintedNodeCount(), 0);

        await jm.open(mind);

        assert.strictEqual(paintedNodeCount(), 3, 'the root and the remaining branch should be painted again');
        for (const id of ['reopen_root', 'reopen_b', 'reopen_b1']) {
            assert.strictEqual(viewRoot().querySelectorAll(`.jsmind-node[data-jm-node-id=${id}]`).length, 1,
                `${id} should be painted once`);
        }
        assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="reopen_a"]').length, 0);
        assert.strictEqual(paintedLineCount(), 2, 'the remaining branch should have its lines again');
        assert.ok(viewRoot().querySelector('.jsmind-node-expander[data-jm-node-id="reopen_b"]'),
            'the remaining branch should have its expander again');
        jm.close();
    });

    it('does not record a node style change that arrives after the map is closed', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = buildMap('Late style');
        await jm.open(mind);
        const coordinator = (jm as unknown as {
            coordinator: { pendingStyleNodes: Map<JmMind, Set<unknown>> };
        }).coordinator;

        const node = mind.findNodeById('shared_child');
        assert.ok(node, 'the child should be findable by id');
        node.style = { tone: JmTone.Danger };
        jm.close();

        await new Promise((resolve) => setTimeout(resolve, 0));
        assert.strictEqual(coordinator.pendingStyleNodes.size, 0,
            'a style change delivered after the close must not be recorded as pending');

        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.strictEqual(coordinator.pendingStyleNodes.size, 0);
        assert.strictEqual(paintedNodeCount(), 0, 'a closed map must not be painted back');
    });

    it('does not paint a deleted node back when a measurement of it ends after the close', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        const { reasons, restore: stopTracking } = trackUnhandledRejections();
        let hold = false;
        let measured = false;
        let release: () => void = () => {};
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
            const mind = buildMap('Deleted mid-measure');
            mind.addNode(JmNodeContent.createText('Doomed'), { parentId: 'shared_child' }, { nodeId: 'doomed_node' });
            await jm.open(mind);

            const child = mind.findNodeById('shared_child');
            assert.ok(child, 'the child should be findable by id');
            child.content = JmNodeContent.createText('Renamed');
            await waitFor(() => nodeText('shared_child') === 'Renamed', 'the renamed node to be painted');

            DomUtility.measureElement = async (element: HTMLElement): Promise<DOMRect> => {
                if (hold && element.getAttribute('data-jm-node-id') === 'shared_child') {
                    measured = true;
                    await new Promise<void>((resolve) => {
                        release = resolve;
                    });
                }
                return stubRect(60, 20);
            };
            hold = true;
            child.content = JmNodeContent.createText('Renamed again');
            await waitFor(() => measured, 'the renamed node to be measured');

            mind.removeNode('shared_child');
            jm.close();
            release();

            await new Promise((resolve) => setTimeout(resolve, 50));

            assert.strictEqual(paintedNodeCount(), 0, 'the closed map must not be painted back');
            assert.strictEqual(paintedLineCount(), 0, 'nor may its lines come back');
            assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="shared_child"]').length, 0,
                'the deleted node must not be put back by the measurement that ended after the close');
            assert.deepStrictEqual(reasons, [], 'a measurement whose map is gone must not reject');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            stopTracking();
        }
    });

    it('does not paint a map that is closed while it is being opened', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        const { reasons, restore: stopTracking } = trackUnhandledRejections();
        let hold = false;
        let measured = false;
        const held: (() => void)[] = [];
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
            const mind = buildMap('Closed mid-open');
            await jm.open(mind);
            jm.close();

            DomUtility.measureElement = async (): Promise<DOMRect> => {
                if (hold) {
                    measured = true;
                    await new Promise<void>((resolve) => {
                        held.push(resolve);
                    });
                }
                return stubRect(60, 20);
            };
            hold = true;
            const opening = jm.open(mind);
            await waitFor(() => measured, 'the opened map to be measured');
            jm.close();
            hold = false;
            held.forEach((resolve) => resolve());
            await opening;
            await new Promise((resolve) => setTimeout(resolve, 50));

            assert.strictEqual(paintedNodeCount(), 0, 'the map closed while opening must not be painted');
            assert.strictEqual(paintedLineCount(), 0, 'nor may its lines be drawn');
            assert.deepStrictEqual(reasons, [], 'an open whose map is closed must not reject');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            stopTracking();
        }
    });

    it('does not paint a refresh that was queued while open and starts after the close', async () => {
        for (const change of ['content', 'style'] as const) {
            const originalMeasureElement = DomUtility.measureElement;
            const { reasons, restore: stopTracking } = trackUnhandledRejections();
            let hold = false;
            let measured = false;
            let release: () => void = () => {};
            try {
                const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
                const mind = buildMap('Queued ' + change);
                mind.addNode(JmNodeContent.createText('Other'), { parentId: 'shared_root' }, { nodeId: 'shared_other' });
                await jm.open(mind);
                assert.strictEqual(paintedNodeCount(), 3);

                // The blocker: a content change whose measurement stops, so every
                // measurement queued after it waits.
                DomUtility.measureElement = async (element: HTMLElement): Promise<DOMRect> => {
                    if (hold && element.getAttribute('data-jm-node-id') === 'shared_other') {
                        measured = true;
                        await new Promise<void>((resolve) => {
                            release = resolve;
                        });
                    }
                    return stubRect(60, 20);
                };
                hold = true;
                const other = mind.findNodeById('shared_other');
                assert.ok(other, 'the other node should be findable by id');
                other.content = JmNodeContent.createText('Other, edited');
                await waitFor(() => measured, 'the blocking measurement to start');

                const child = mind.findNodeById('shared_child');
                assert.ok(child, 'the child should be findable by id');
                if (change === 'content') {
                    child.content = JmNodeContent.createText('Child, edited');
                } else {
                    child.style = { tone: JmTone.Danger };
                }
                // Delivery is a timer, and a style repaint waits one more frame
                // before it queues its measurement. Both happen while the map is
                // still open.
                await new Promise((resolve) => setTimeout(resolve, 40));

                jm.close();
                assert.strictEqual(paintedNodeCount(), 0, 'the close must empty the canvas');
                hold = false;
                release();

                await new Promise((resolve) => setTimeout(resolve, 60));

                assert.strictEqual(paintedNodeCount(), 0, 'a queued ' + change + ' refresh must not paint the closed map back');
                assert.strictEqual(viewRoot().querySelectorAll('.jsmind-node-expander').length, 0,
                    'a queued ' + change + ' refresh must not put an expander back');
                assert.strictEqual(paintedLineCount(), 0, 'a queued ' + change + ' refresh must not draw lines back');
                assert.deepStrictEqual(reasons, [], 'a refresh whose map is gone must not reject');
            } finally {
                DomUtility.measureElement = originalMeasureElement;
                stopTracking();
            }
        }
    });

    it('does not paint a queued refresh of a closed map beside the next map', async () => {
        for (const change of ['content', 'style'] as const) {
            const originalMeasureElement = DomUtility.measureElement;
            const { reasons, restore: stopTracking } = trackUnhandledRejections();
            let hold = false;
            let measured = false;
            let release: () => void = () => {};
            try {
                const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
                const mind = buildMap('Queued ' + change + ', next map');
                mind.addNode(JmNodeContent.createText('Other'), { parentId: 'shared_root' }, { nodeId: 'shared_other' });
                await jm.open(mind);

                DomUtility.measureElement = async (element: HTMLElement): Promise<DOMRect> => {
                    if (hold && element.getAttribute('data-jm-node-id') === 'shared_other') {
                        measured = true;
                        await new Promise<void>((resolve) => {
                            release = resolve;
                        });
                    }
                    return stubRect(60, 20);
                };
                hold = true;
                const other = mind.findNodeById('shared_other');
                assert.ok(other, 'the other node should be findable by id');
                other.content = JmNodeContent.createText('Other, edited');
                await waitFor(() => measured, 'the blocking measurement to start');

                const child = mind.findNodeById('shared_child');
                assert.ok(child, 'the child should be findable by id');
                if (change === 'content') {
                    child.content = JmNodeContent.createText('Child, edited');
                } else {
                    child.style = { tone: JmTone.Danger };
                }
                await new Promise((resolve) => setTimeout(resolve, 40));

                jm.close();
                const next = new JmMind({ name: 'Next' }, { rootNodeId: 'next_root' });
                next.addNode(JmNodeContent.createText('Next'), { parentId: 'next_root' }, { nodeId: 'next_child' });
                const opening = jm.open(next);
                hold = false;
                release();
                await opening;
                await new Promise((resolve) => setTimeout(resolve, 60));

                assert.strictEqual(paintedNodeCount(), 2, 'a queued ' + change + ' refresh must not paint the old map beside the next one');
                assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="shared_child"]').length, 0,
                    'the old node must not appear with the next map');
                assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="shared_other"]').length, 0);
                assert.strictEqual(paintedLineCount(), 1);
                assert.deepStrictEqual(reasons, [], 'a refresh whose map is gone must not reject');
                jm.close();
            } finally {
                DomUtility.measureElement = originalMeasureElement;
                stopTracking();
            }
        }
    });

    it('does not duplicate a node when a queued refresh of a closed map meets the same map reopened', async () => {
        for (const change of ['content', 'style'] as const) {
            const originalMeasureElement = DomUtility.measureElement;
            const { reasons, restore: stopTracking } = trackUnhandledRejections();
            let hold = false;
            let measured = false;
            let release: () => void = () => {};
            try {
                const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
                const mind = buildMap('Queued ' + change + ', reopened');
                mind.addNode(JmNodeContent.createText('Other'), { parentId: 'shared_root' }, { nodeId: 'shared_other' });
                await jm.open(mind);

                DomUtility.measureElement = async (element: HTMLElement): Promise<DOMRect> => {
                    if (hold && element.getAttribute('data-jm-node-id') === 'shared_other') {
                        measured = true;
                        await new Promise<void>((resolve) => {
                            release = resolve;
                        });
                    }
                    return stubRect(60, 20);
                };
                hold = true;
                const other = mind.findNodeById('shared_other');
                assert.ok(other, 'the other node should be findable by id');
                other.content = JmNodeContent.createText('Other, edited');
                await waitFor(() => measured, 'the blocking measurement to start');

                const child = mind.findNodeById('shared_child');
                assert.ok(child, 'the child should be findable by id');
                if (change === 'content') {
                    child.content = JmNodeContent.createText('Child, edited');
                } else {
                    child.style = { tone: JmTone.Danger };
                }
                await new Promise((resolve) => setTimeout(resolve, 40));

                jm.close();
                const opening = jm.open(mind);
                hold = false;
                release();
                await opening;
                await new Promise((resolve) => setTimeout(resolve, 60));

                assert.strictEqual(paintedNodeCount(), 3, 'a queued ' + change + ' refresh must not paint a node twice');
                for (const id of ['shared_root', 'shared_child', 'shared_other']) {
                    assert.strictEqual(viewRoot().querySelectorAll('.jsmind-node[data-jm-node-id="' + id + '"]').length, 1,
                        id + ' should be painted once');
                }
                assert.strictEqual(paintedLineCount(), 2);
                assert.deepStrictEqual(reasons, [], 'a queued refresh must not reject when the same map is reopened');
                jm.close();
            } finally {
                DomUtility.measureElement = originalMeasureElement;
                stopTracking();
            }
        }
    });

    it('does not paint a node added to a map that is closed while it is measured', async () => {
        const originalMeasureElement = DomUtility.measureElement;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(60, 20);
        const { reasons, restore: stopTracking } = trackUnhandledRejections();
        let measured = false;
        let released = false;
        let release: () => void = () => {};
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID);
            const mind = new JmMind({ name: 'Closed mid-add' }, { rootNodeId: 'late_root' });
            mind.addNode(JmNodeContent.createText('A'), { parentId: 'late_root' }, { nodeId: 'late_a' });
            await jm.open(mind);
            assert.strictEqual(paintedNodeCount(), 2);

            // Hold the measurement of the node about to be added: that wait is
            // the window in which the map can still be closed under it.
            DomUtility.measureElement = async (): Promise<DOMRect> => {
                if (released) {
                    return stubRect(60, 20);
                }
                measured = true;
                await new Promise<void>((resolve) => {
                    release = (): void => {
                        released = true;
                        resolve();
                    };
                });
                return stubRect(60, 20);
            };

            mind.addNode(JmNodeContent.createText('B'), { parentId: 'late_root' }, { nodeId: 'late_b' });
            await waitFor(() => measured, 'the added node to be measured');
            jm.close();
            release();

            // Give whatever the addition still had queued the chance to run.
            await new Promise((resolve) => setTimeout(resolve, 50));

            assert.strictEqual(paintedNodeCount(), 0, 'the closed map must not be painted back');
            assert.strictEqual(paintedLineCount(), 0, 'nor may its line come back');
            assert.strictEqual(viewRoot().querySelectorAll('[data-jm-node-id="late_b"]').length, 0,
                'the node added before the close must not appear');
            assert.deepStrictEqual(reasons, [], 'a node added to a map that is gone must not reject');
        } finally {
            DomUtility.measureElement = originalMeasureElement;
            stopTracking();
        }
    });

    it('selects one node with a one-id array and moves the selection to the next', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(TEST_MIND);

        /** Ids of the painted nodes wearing the selected class. */
        const selectedIds = (): string[] =>
            [...viewRoot().querySelectorAll('.jsmind-node-selected')]
                .map((element) => element.getAttribute('data-jm-node-id') ?? '');

        assert.deepStrictEqual(selectedIds(), [], 'nothing is selected before a click');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), []);

        jm.commander.selectNodes([TEST_NODE_1.id]);
        assert.deepStrictEqual(selectedIds(), [TEST_NODE_1.id], 'the selected node wears the state');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_1.id]);

        // A one-id array replaces the whole selection, so selecting a second
        // node this way moves the state instead of adding to it.
        jm.commander.selectNodes([TEST_NODE_2.id]);
        assert.deepStrictEqual(selectedIds(), [TEST_NODE_2.id], 'the state moves to the second node');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_2.id]);

        jm.commander.selectNodes(null);
        assert.deepStrictEqual(selectedIds(), [], 'clearing takes the state off');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), []);
    });

    it('keeps the selection on the same node across a relayout', async () => {
        // jsdom has no layout engine, so the measurement is stubbed: a text
        // change only relayouts when the new text measures differently.
        const originalMeasureElement = DomUtility.measureElement;
        let width = 60;
        DomUtility.measureElement = async (): Promise<DOMRect> => stubRect(width, 20);
        try {
            const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
            const mind = new JmMind({ name: 'Selection' }, { rootNodeId: 'sel_root' });
            mind.addNode(JmNodeContent.createText('Parent'), { parentId: 'sel_root' }, { nodeId: 'sel_parent' });
            mind.addNode(JmNodeContent.createText('Child'), { parentId: 'sel_parent' }, { nodeId: 'sel_child' });
            await jm.open(mind);

            /** The node the class is on, or null. */
            const selectedId = (): string | null =>
                viewRoot().querySelector('.jsmind-node-selected')
                    ?.getAttribute('data-jm-node-id') ?? null;

            jm.commander.selectNodes(['sel_child']);
            assert.strictEqual(selectedId(), 'sel_child');

            // A content change: the map settles again, and the element is
            // reused, so the class has to still be on it.
            width = 120;
            const child = mind.findNodeById('sel_child');
            assert.ok(child, 'the child should be findable by id');
            child.content = JmNodeContent.createText('Child, edited');
            await waitFor(() => nodeText('sel_child') === 'Child, edited', 'the relayout after a text change');
            assert.strictEqual(selectedId(), 'sel_child', 'a text change must not move the selection');

            // A fold hides the node and settles; unfolding shows it again. The
            // selection has to survive both, and there must still be one.
            const parent = mind.findNodeById('sel_parent');
            assert.ok(parent, 'the parent should be findable by id');
            parent.folded = true;
            await waitFor(() => nodeVisibility('sel_child') === 'hidden', 'the child to be hidden');
            assert.strictEqual(selectedId(), 'sel_child', 'folding must not drop the selection');

            parent.folded = false;
            await waitFor(() => nodeVisibility('sel_child') === 'visible', 'the child to be shown again');
            assert.strictEqual(selectedId(), 'sel_child', 'unfolding must not drop the selection');
            assert.strictEqual(viewRoot().querySelectorAll('.jsmind-node-selected').length, 1);
        } finally {
            DomUtility.measureElement = originalMeasureElement;
        }
    });

    it('keeps the selection out of the serialized document', async () => {
        // Selection is view state: a save made while a node is highlighted is
        // byte-for-byte the save that was read, which is what keeps the
        // document free of a mode the file cannot carry.
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(TEST_MIND);

        // Serialization is the serializer's job now, not the facade's: the
        // document comes from the open map the caller holds.
        const serialize = () => JSON.stringify(JsMind.Serializer.create('json').serialize(jm.mind!));

        const before = serialize();
        jm.commander.selectNodes([TEST_NODE_1.id]);
        assert.strictEqual(serialize(), before, 'selecting must not change the serialized map');

        jm.commander.selectNodes(null);
        assert.strictEqual(serialize(), before, 'clearing must not change it either');
    });

    it('refuses a selection that names a node outside the open map', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);

        // Clearing is valid in every state, including with no map open: that is
        // the call a click on an empty background makes.
        jm.commander.selectNodes(null);
        assert.throws(() => jm.commander.selectNodes([TEST_NODE_1.id]), /No mind map is currently open/);

        await jm.open(TEST_MIND);
        assert.throws(
            () => jm.commander.selectNodes(['no_such_node']),
            /is not in the open mind map/,
            'an id the map does not have is refused instead of silently selecting nothing'
        );
        // An id that only exists on the prototype must not resolve to a node.
        assert.throws(() => jm.commander.selectNodes(['constructor']), /is not in the open mind map/);
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [], 'a refused selection selects nothing');
    });

    it('selects several nodes at once and replaces the whole selection', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(TEST_MIND);

        const selectedIds = (): string[] =>
            [...viewRoot().querySelectorAll('.jsmind-node-selected')]
                .map((element) => element.getAttribute('data-jm-node-id') ?? '')
                .sort();

        jm.commander.selectNodes([TEST_NODE_1.id, TEST_NODE_2.id]);
        assert.deepStrictEqual(selectedIds(), [TEST_NODE_1.id, TEST_NODE_2.id].sort(), 'both nodes wear the state');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_1.id, TEST_NODE_2.id]);

        // The returned array is a copy.
        const read = jm.commander.getSelectedNodeIds();
        read.push('tampered');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_1.id, TEST_NODE_2.id]);

        // A repeated id is kept once, at its first position.
        jm.commander.selectNodes([TEST_NODE_2.id, TEST_NODE_1.id, TEST_NODE_2.id]);
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_2.id, TEST_NODE_1.id]);

        jm.commander.selectNodes([TEST_NODE_1.id]);
        assert.deepStrictEqual(selectedIds(), [TEST_NODE_1.id], 'the one-id array leaves only that node');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [TEST_NODE_1.id]);

        jm.commander.selectNodes([]);
        assert.deepStrictEqual(selectedIds(), [], 'an empty array clears');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), []);

        jm.commander.selectNodes([TEST_NODE_1.id, TEST_NODE_2.id]);
        jm.commander.selectNodes(null);
        assert.deepStrictEqual(selectedIds(), [], 'null clears');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), []);
    });

    it('clears with an empty array or null when no map is open, and refuses a non-empty one', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        assert.doesNotThrow(() => jm.commander.selectNodes([]));
        assert.doesNotThrow(() => jm.commander.selectNodes(null));
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), []);

        await jm.open(TEST_MIND);
        jm.commander.selectNodes([TEST_NODE_1.id]);
        jm.close();
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), [], 'closing the map clears the selection');
        assert.doesNotThrow(() => jm.commander.selectNodes([]));
        assert.doesNotThrow(() => jm.commander.selectNodes(null));
        assert.throws(() => jm.commander.selectNodes([TEST_NODE_1.id]), /No mind map is currently open/);
    });

    it('keeps the previous selection when one id is not in the open map', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        await jm.open(TEST_MIND);

        jm.commander.selectNodes([TEST_NODE_1.id, TEST_NODE_2.id]);
        assert.throws(
            () => jm.commander.selectNodes([TEST_NODE_11.id, 'no_such_node']),
            /is not in the open mind map/
        );
        assert.deepStrictEqual(
            jm.commander.getSelectedNodeIds(),
            [TEST_NODE_1.id, TEST_NODE_2.id],
            'a refused call leaves the selection as it was'
        );
        assert.strictEqual(viewRoot().querySelectorAll('.jsmind-node-selected').length, 2);
    });

    it('drops a deleted node and its descendants from the selection and keeps the others', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Delete selection' }, { rootNodeId: 'del_root' });
        mind.addNode(JmNodeContent.createText('A'), { parentId: 'del_root' }, { nodeId: 'del_a' });
        mind.addNode(JmNodeContent.createText('A1'), { parentId: 'del_a' }, { nodeId: 'del_a1' });
        mind.addNode(JmNodeContent.createText('B'), { parentId: 'del_root' }, { nodeId: 'del_b' });
        await jm.open(mind);

        jm.commander.selectNodes(['del_a', 'del_a1', 'del_b']);
        mind.removeNode('del_a');
        await waitFor(() => viewRoot().querySelectorAll('[data-jm-node-id="del_a1"]').length === 0,
            'the deleted subtree to leave the canvas');

        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), ['del_b'],
            'the deleted node and its descendant leave the selection, the other stays');
        const painted = [...viewRoot().querySelectorAll('.jsmind-node-selected')]
            .map((element) => element.getAttribute('data-jm-node-id'));
        assert.deepStrictEqual(painted, ['del_b']);
    });

    it('keeps several selected nodes painted across a fold and unfold', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'Fold selection' }, { rootNodeId: 'fold_root' });
        mind.addNode(JmNodeContent.createText('P'), { parentId: 'fold_root' }, { nodeId: 'fold_parent' });
        mind.addNode(JmNodeContent.createText('C1'), { parentId: 'fold_parent' }, { nodeId: 'fold_c1' });
        mind.addNode(JmNodeContent.createText('C2'), { parentId: 'fold_parent' }, { nodeId: 'fold_c2' });
        await jm.open(mind);

        jm.commander.selectNodes(['fold_c1', 'fold_c2']);
        const parent = mind.findNodeById('fold_parent');
        assert.ok(parent);
        parent.folded = true;
        await waitFor(() => nodeVisibility('fold_c1') === 'hidden', 'the children to be hidden');
        parent.folded = false;
        await waitFor(() => nodeVisibility('fold_c1') === 'visible', 'the children to be shown again');

        const painted = [...viewRoot().querySelectorAll('.jsmind-node-selected')]
            .map((element) => element.getAttribute('data-jm-node-id'))
            .sort();
        assert.deepStrictEqual(painted, ['fold_c1', 'fold_c2'], 'both selected nodes come back wearing the class');
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), ['fold_c1', 'fold_c2']);
    });

    it('writes only the state colours a tone states', async () => {
        // A tone that states one colour of a state must not be completed from
        // the palette: the stylesheet's var() fallback keeps the node's own
        // text colour when the selection text property is absent, so writing
        // it here would both duplicate the value and defeat the fallback.
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        const mind = new JmMind({ name: 'StateColours' }, { rootNodeId: 'state_root' });
        mind.addNode(
            JmNodeContent.createText('Toned'),
            { parentId: 'state_root' },
            { nodeId: 'state_child', style: { incoming: {}, tone: JmTone.Primary } }
        );
        mind.style = { tones: { [JmTone.Primary]: { state: { selected: { fillColor: '#010203' } } } } };
        await jm.open(mind);

        const element = viewRoot().querySelector(
            '.jsmind-node[data-jm-node-id="state_child"]'
        ) as HTMLElement | null;
        assert.ok(element, 'the toned node should be rendered');

        assert.strictEqual(element.style.getPropertyValue('--jm-node-selected-fill'), '#010203');
        assert.strictEqual(
            element.style.getPropertyValue('--jm-node-selected-text'),
            '',
            'a text colour the tone did not state must not be written'
        );
        assert.strictEqual(
            element.style.getPropertyValue('--jm-node-hover-fill'),
            JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!.state!.hover!.fillColor,
            'the state the override did not name keeps the colour it already had'
        );
    });

    it('collapseAll relayouts and redraws only once', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = new JmMind({ name: 'BatchFold' }, { rootNodeId: 'bf_root' });
        const a = mind.addNode(JmNodeContent.createText('a'), { parentId: 'bf_root' }, { nodeId: 'bf_a' });
        mind.addNode(JmNodeContent.createText('b'), { parentId: a.id }, { nodeId: 'bf_b' });
        mind.addNode(JmNodeContent.createText('c'), { parentId: 'bf_b' }, { nodeId: 'bf_c' });
        await jm.open(mind);

        const settle = JmView.prototype.settle;
        const calculate = MindmapArranger.prototype.calculate;
        let passes = 0;
        let layouts = 0;
        JmView.prototype.settle = async function (this: JmView, ...args) {
            passes++;
            return await settle.apply(this, args);
        };
        MindmapArranger.prototype.calculate = function (this: MindmapArranger, ...args) {
            layouts++;
            return calculate.apply(this, args);
        };
        try {
            mind.collapseAll();
            await waitFor(() => passes >= 1, 'the batch fold settle');
            await new Promise((resolve) => setTimeout(resolve, 60));
            assert.strictEqual(layouts, 1, `collapseAll should calculate the layout once, got ${layouts}`);
            assert.strictEqual(passes, 1, `collapseAll should settle once, got ${passes}`);

            // A batch that changes nothing must not lay the map out or settle it.
            mind.collapseAll();
            await new Promise((resolve) => setTimeout(resolve, 60));
            assert.strictEqual(layouts, 1, `a no-op collapseAll must not calculate, got ${layouts}`);
            assert.strictEqual(passes, 1, `a no-op collapseAll must not settle, got ${passes}`);
        } finally {
            JmView.prototype.settle = settle;
            MindmapArranger.prototype.calculate = calculate;
        }
    });

    it('clears history when another map is opened or the map is closed', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID, DEFAULT_OPTIONS);
        jm.historyManager.enable();

        const first = new JmMind({ name: 'First' }, { rootNodeId: 'hist_first_root' });
        first.addNode(JmNodeContent.createText('A'), { parentId: 'hist_first_root' }, { nodeId: 'hist_first_a' });
        await jm.open(first);
        const firstNode = first.findNodeById('hist_first_a');
        assert.ok(firstNode);
        firstNode.content = JmNodeContent.createText('A edited');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        const second = new JmMind({ name: 'Second' }, { rootNodeId: 'hist_second_root' });
        second.addNode(JmNodeContent.createText('B'), { parentId: 'hist_second_root' }, { nodeId: 'hist_second_b' });
        await jm.open(second);
        assert.strictEqual(jm.historyManager.canUndo(), false, 'opening another map must clear the history');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.isEnabled(), true, 'opening another map must keep the toggle');

        const secondNode = second.findNodeById('hist_second_b');
        assert.ok(secondNode);
        secondNode.content = JmNodeContent.createText('B edited');
        assert.strictEqual(jm.historyManager.canUndo(), true);

        jm.close();
        assert.strictEqual(jm.historyManager.canUndo(), false, 'closing the map must clear the history');
        assert.strictEqual(jm.historyManager.canRedo(), false);
        assert.strictEqual(jm.historyManager.isEnabled(), true, 'closing the map must keep the toggle');
    });

    it('batch fold leaves viewport and selection unchanged', async () => {
        const jm = await JsMind.create(JSMIND_CONTAINER_ID);
        const mind = new JmMind({ name: 'BatchFoldView' }, { rootNodeId: 'bv_root' });
        const a = mind.addNode(JmNodeContent.createText('a'), { parentId: 'bv_root' }, { nodeId: 'bv_a' });
        mind.addNode(JmNodeContent.createText('b'), { parentId: a.id }, { nodeId: 'bv_b' });
        await jm.open(mind);

        jm.commander.selectNodes(['bv_a', 'bv_b']);
        jm.commander.zoomTo(1.5);
        jm.commander.panTo(12, -8);
        const beforeViewport = jm.commander.getViewport();
        const beforeSelected = jm.commander.getSelectedNodeIds();

        mind.collapseAll();
        await waitFor(() => mind.findNodeById('bv_a')!.folded === true, 'collapse to finish');
        await new Promise((resolve) => setTimeout(resolve, 30));

        const afterViewport = jm.commander.getViewport();
        assert.strictEqual(afterViewport.scale, beforeViewport.scale);
        assert.strictEqual(afterViewport.x, beforeViewport.x);
        assert.strictEqual(afterViewport.y, beforeViewport.y);
        assert.deepStrictEqual(jm.commander.getSelectedNodeIds(), beforeSelected);
    });

});
