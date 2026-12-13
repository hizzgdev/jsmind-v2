/**
 * @fileoverview `mind.style` writes at a zoom, measured in a real browser.
 *
 * @remarks
 * A style write repaints the map, and a repaint measures every node. Measuring
 * reads `getBoundingClientRect()`, which includes the viewport transform, so
 * the renderer clears the transform for the measurement and puts it back after.
 * That is a window, and two measurement passes open it twice: the first to
 * finish puts the transform back while the second is still reading, and the
 * second records every node at the zoomed size. The layout computed from those
 * sizes is wrong, and it stays wrong until something repaints the map again.
 *
 * One write is one pass, so any two style writes in the same turn used to hit
 * exactly that. This is the case that pins it: zoom in, write two fields, and
 * compare the map-space layout against the same map at scale 1 — and against
 * the layout it had before the writes, since neither field changes geometry.
 */

import { before, after } from 'node:test';
import assert from 'node:assert';

import { BrowserHarness, testWithShot } from './helpers.ts';

/** One node in a fixture document. */
interface FixtureNode {
    id: string;
    content: { type: string; value: string };
    parent: string | null;
    children: string[];
    folded: boolean;
    side: number;
    data: Record<string, unknown>;
}

/** One rendered node, in map space. */
interface RenderedNode {
    text: string;
    /** The CSS position the renderer wrote, i.e. the node's map-space corner. */
    left: number;
    top: number;
    /** Layout size, which the viewport transform does not change. */
    width: number;
    height: number;
}

/** What one turn of writes left behind. */
interface Layout {
    plain: RenderedNode[];
    zoomedBefore: RenderedNode[];
    zoomed: RenderedNode[];
    /** The transform left on the zoomed map's inner box, after the passes ran. */
    transform: string;
    /** The tone the model ended up with, so a no-op write cannot pass. */
    tone: string;
}

/** The window the maps are shown in. */
const HOST = { width: 600, height: 400 };

/**
 * A small tree with content of different lengths on both sides.
 *
 * @returns The document, ready to be serialised into the page.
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
        meta: { name: 'style', author: 'tests', version: '1.0' },
        root: 'root',
        nodes: {
            root: node('root', '样式测试', null, ['a', 'b'], 0),
            a: node('a', '左侧分支', 'root', ['a1', 'a2'], -1),
            a1: node('a1', '子节点', 'a', [], -1),
            a2: node('a2', '另一个子节点', 'a', [], -1),
            b: node('b', '右侧分支', 'root', ['b1'], 1),
            b1: node('b1', '子节点', 'b', [], 1),
        },
        edges: {},
    };
}

let browser: BrowserHarness;

before(async () => {
    browser = await BrowserHarness.launch();
    await browser.setViewport(HOST.width * 2, HOST.height);
});

after(async () => {
    await browser.close();
});

testWithShot('ui mind style - two writes in one turn at a zoom keep the layout at its own size', async () => {
    // Two instances in one page, the same document and the same box: one stays
    // at scale 1 and is the reference for "the size the nodes really have".
    await browser.setContent(
        `<div id="plain" style="width:${HOST.width}px;height:${HOST.height}px"></div>` +
            `<div id="zoomed" style="width:${HOST.width}px;height:${HOST.height}px"></div>`
    );
    await browser.loadBundle();

    const layout = await browser.evaluate<Layout>(
        `
        (async () => {
            const document_ = ${JSON.stringify(fixture())};
            const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            const setup = async id => {
                const container = document.getElementById(id);
                // Both instances take the box over: one is zoomed below, and the
                // comparison is about measurement, not about the mode.
                const jm = await jsMind.create(container, { view: { viewportMode: 'viewport' } });
                const mind = jsMind.Serializer.create('json').deserialize(document_);
                await jm.open(mind);
                await frames();
                return jm;
            };
            const read = id => [...document.getElementById(id).shadowRoot.querySelectorAll('.jsmind-node')].map(el => ({
                text: (el.textContent || '').trim(),
                left: parseFloat(el.style.left),
                top: parseFloat(el.style.top),
                width: el.offsetWidth,
                height: el.offsetHeight,
            }));

            const plain = await setup('plain');
            const zoomed = await setup('zoomed');
            zoomed.commander.zoomTo(2);
            await frames();
            const zoomedBefore = read('zoomed');

            // Two writes in one turn, on each map. Each write is its own repaint
            // pass, so this asks for two measuring passes at once - the shape
            // that used to record the second one at twice the size.
            const write = jm => {
                jm.mind.style.defaultTone = 'warning';
                jm.mind.style.background = '#f4f4f4';
            };
            write(plain);
            write(zoomed);
            // The repaint is asynchronous and there is no promise to await from
            // outside, so give it the time a reader would.
            await new Promise(r => setTimeout(r, 1200));

            const inner = document.getElementById('zoomed').shadowRoot.querySelector('.jsmind-inner');
            return {
                plain: read('plain'),
                zoomedBefore,
                zoomed: read('zoomed'),
                transform: inner.style.transform,
                tone: zoomed.mind.style.defaultTone,
            };
        })()
        `,
        true
    );

    assert.strictEqual(layout.tone, 'warning', 'the write did not reach the model, so nothing is being tested');
    assert.match(layout.transform, /scale\(2\)/, 'the zoomed map is not painted at its zoom any more');
    assert.strictEqual(layout.zoomed.length, layout.plain.length, 'both maps have the same nodes');

    for (const [index, node] of layout.zoomed.entries()) {
        const reference = layout.plain[index]!;
        const beforeWrites = layout.zoomedBefore[index]!;
        assert.strictEqual(node.text, reference.text, `node ${index} should be the same node`);

        // Neither field changes geometry, so the map must be laid out exactly
        // where it was before the writes. A pass that measured at 2x doubles
        // every recorded box and moves the whole map.
        assert.ok(
            Math.abs(node.left - beforeWrites.left) < 0.01 && Math.abs(node.top - beforeWrites.top) < 0.01,
            `${node.text} moved from ${beforeWrites.left}/${beforeWrites.top} to ${node.left}/${node.top} when the style was written at 2x`
        );
        // And it must be where the same map is laid out at scale 1: the zoom
        // belongs to the viewport, not to the layout.
        assert.ok(
            Math.abs(node.left - reference.left) < 0.01 && Math.abs(node.top - reference.top) < 0.01,
            `${node.text} is laid out at ${node.left}/${node.top} when zoomed, but at ${reference.left}/${reference.top} when not`
        );
        assert.strictEqual(node.width, reference.width, `${node.text} records a different width when zoomed`);
        assert.strictEqual(node.height, reference.height, `${node.text} records a different height when zoomed`);
    }
});
