/**
 * @fileoverview First UI test: does the renderer put nodes where the layout says?
 *
 * @remarks
 * The view layer is not finished, so this covers the one thing that already
 * works end to end — a root with three children gets laid out and drawn. It is
 * deliberately small: the point is the harness and the shape of the assertions,
 * and cases get added as the view grows.
 *
 * What "correct position" means here, given no finished view to compare against:
 *
 * 1. The CSS coordinates the renderer writes are the ones the browser resolves.
 *    If `style.left` says 407.594 and the element paints at 380, the renderer is
 *    lying and every later assertion is meaningless. This one is checked first.
 * 2. The tree relationships hold: children to the right of the parent, siblings
 *    at the same x, siblings ordered down the page at a constant gap.
 * 3. Nothing overlaps.
 *
 * No absolute pixel values are asserted anywhere except the constant gap between
 * siblings, which is a layout option and therefore expected to be stable within
 * one environment. Text widths vary with the font, so they are never hardcoded.
 */

import { before, after } from 'node:test';
import assert from 'node:assert';

import { BrowserHarness, testWithShot } from './helpers.ts';

/** Fixed viewport: a geometry test needs the container size to be a constant. */
const CONTAINER_WIDTH = 800;
const CONTAINER_HEIGHT = 600;

/** One rendered node as reported from the page. */
interface RenderedNode {
    text: string;
    css: { left: number; top: number };
    rect: { x: number; y: number; width: number; height: number };
}

let browser: BrowserHarness;

/**
 * Renders a fixed tree and reports every node's position.
 *
 * @remarks
 * Positions come back two ways on purpose: the CSS values the renderer wrote,
 * and the rectangles the browser resolved. Comparing them is what proves the
 * renderer's coordinates actually reach the screen.
 *
 * @returns The rendered nodes, in document order.
 */
async function renderFixture(): Promise<RenderedNode[]> {
    // No stylesheet to load: the view installs its own rules inside the shadow
    // root it creates. That is the point of the shadow boundary — a caller
    // cannot forget to include the CSS, and a caller's CSS cannot leak in.
    await browser.setContent(
        `<div id="container" style="width:${CONTAINER_WIDTH}px;height:${CONTAINER_HEIGHT}px"></div>`
    );
    await browser.loadBundle();

    const nodes = await browser.evaluate<RenderedNode[]>(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'ui-test' });
            mind.root.content = new (mind.root.content.constructor)('text', 'Root');
            mind.addChildNode('Alpha', mind.root.id);
            mind.addChildNode('Bravo', mind.root.id);
            mind.addChildNode('Charlie', mind.root.id);
            await jm.open(mind);

            // Rendered nodes live in the shadow root the view created.
              return [...container.shadowRoot.querySelectorAll('.jsmind-node')].map(el => {
                const r = el.getBoundingClientRect();
                return {
                    text: el.textContent.trim(),
                    css: { left: parseFloat(el.style.left), top: parseFloat(el.style.top) },
                    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
                };
            });
        })()
    `,
        true
    );
    return nodes;
}

before(async () => {
    browser = await BrowserHarness.launch();
});

after(async () => {
    await browser.close();
});

testWithShot('ui - the fixture renders a root and its three children', async () => {
    const nodes = await renderFixture();

    assert.strictEqual(nodes.length, 4, 'one root plus three children');
    assert.deepStrictEqual(
        nodes.map(n => n.text),
        ['Root', 'Alpha', 'Bravo', 'Charlie'],
        'nodes should appear in tree order'
    );
});

testWithShot('ui - every node is painted where the renderer said it would be', async () => {
    // Checked first and separately: if CSS coordinates and painted rectangles
    // disagree, the renderer has a bug upstream of layout and the geometric
    // assertions below would be testing the wrong thing.
    const nodes = await renderFixture();

    for (const node of nodes) {
        assert.ok(
            Number.isFinite(node.css.left) && Number.isFinite(node.css.top),
            `${node.text}: renderer should write numeric left/top, got ${node.css.left}/${node.css.top}`
        );
        assert.ok(
            Math.abs(node.css.left - node.rect.x) < 0.5,
            `${node.text}: style.left ${node.css.left} but painted at x=${node.rect.x}`
        );
        assert.ok(
            Math.abs(node.css.top - node.rect.y) < 0.5,
            `${node.text}: style.top ${node.css.top} but painted at y=${node.rect.y}`
        );
    }
});

testWithShot('ui - children sit to the right of the parent, at the same x as each other', async () => {
    const [root, ...children] = await renderFixture();

    for (const child of children) {
        assert.ok(
            child.rect.x > root.rect.x + root.rect.width,
            `${child.text} should start after the root ends ` +
                `(root ends at ${root.rect.x + root.rect.width}, child starts at ${child.rect.x})`
        );
    }

    // Same side, same level: the x coordinate is a property of the column, not
    // of the node. A per-node x slip here is the classic "nodes look scattered"
    // regression.
    const firstX = children[0].rect.x;
    for (const child of children) {
        assert.ok(
            Math.abs(child.rect.x - firstX) < 0.5,
            `${child.text} should align with its siblings at x=${firstX}, got ${child.rect.x}`
        );
    }
});

testWithShot('ui - siblings stack down the page at a constant gap', async () => {
    const [, ...children] = await renderFixture();

    // Leaves only, so the gap is between node boxes, not subtree blocks.
    for (let i = 1; i < children.length; i++) {
        assert.ok(
            children[i].rect.y > children[i - 1].rect.y,
            `${children[i].text} should be below ${children[i - 1].text}`
        );
    }

    const gaps = children.slice(1).map((child, i) => child.rect.y - children[i].rect.y);
    for (const gap of gaps) {
        assert.ok(gap > 0, 'the layout must leave room between siblings');
        assert.ok(
            Math.abs(gap - gaps[0]) < 0.5,
            `sibling gaps should match: got ${gaps.map(g => g.toFixed(2)).join(', ')}`
        );
    }
});

testWithShot('ui - no two nodes overlap', async () => {
    // The single most informative check: a wrong text measurement, a missed
    // offset, or a bad gap all surface here before anything else notices.
    const nodes = await renderFixture();

    for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i].rect;
            const b = nodes[j].rect;
            const overlaps =
                a.x < b.x + b.width &&
                b.x < a.x + a.width &&
                a.y < b.y + b.height &&
                b.y < a.y + a.height;
            assert.ok(
                !overlaps,
                `${nodes[i].text} and ${nodes[j].text} overlap: ` +
                    `${JSON.stringify(a)} vs ${JSON.stringify(b)}`
            );
        }
    }
});

testWithShot('ui - the root is vertically centred on its children', async () => {
    const [root, ...children] = await renderFixture();

    const first = children[0].rect;
    const last = children[children.length - 1].rect;
    const childrenCentre = (first.y + last.y + last.height) / 2;
    const rootCentre = root.rect.y + root.rect.height / 2;

    // Tolerance is one node height: the root centres on the block, and the
    // block's centre need not align exactly with an odd number of children.
    const tolerance = Math.max(root.rect.height, first.height);
    assert.ok(
        Math.abs(rootCentre - childrenCentre) <= tolerance,
        `root centre ${rootCentre.toFixed(1)} should be near children centre ` +
            `${childrenCentre.toFixed(1)} (tolerance ${tolerance.toFixed(1)})`
    );
});

/** One node's resolved appearance, as the browser computed it. */
interface StyledNode {
    text: string;
    fill: string;
    color: string;
    width: number;
    height: number;
}

/**
 * Renders a root plus one child, optionally with a tone and a mind-level style,
 * and reports the colours and sizes the browser resolved.
 *
 * @param tone - Tone to put on the child, if any.
 * @param mindStyle - Style declaration to put on the mind map, if any.
 * @returns Both nodes, in tree order: root first, then the child.
 */
async function renderStyled(tone?: string, mindStyle?: Record<string, unknown>): Promise<StyledNode[]> {
    await browser.setContent(
        `<div id="container" style="width:${CONTAINER_WIDTH}px;height:${CONTAINER_HEIGHT}px"></div>`
    );
    await browser.loadBundle();

    const nodes = await browser.evaluate<StyledNode[]>(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'style-test' });
            ${mindStyle ? `mind.style = ${JSON.stringify(mindStyle)};` : ''}
            mind.root.content = new (mind.root.content.constructor)('text', 'Root');
            const child = mind.addChildNode('Child', mind.root.id);
            ${tone ? `child.style = { tone: ${JSON.stringify(tone)} };` : ''}
            await jm.open(mind);

            return [...container.shadowRoot.querySelectorAll('.jsmind-node')].map(el => {
                const computed = getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return {
                    text: el.textContent.trim(),
                    fill: computed.backgroundColor,
                    color: computed.color,
                    width: rect.width,
                    height: rect.height,
                };
            });
        })()
    `,
        true
    );
    return nodes;
}

testWithShot('ui - a node without a tone is painted with the default palette', async () => {
    const [, child] = await renderStyled();

    // #ffffff and #333333 from JSMIND_THEME_DEFAULT.tones.default
    assert.strictEqual(child.fill, 'rgb(255, 255, 255)', 'default fill is white');
    assert.strictEqual(child.color, 'rgb(51, 51, 51)', 'default text is #333333');
});

testWithShot('ui - a tone recolours the node that carries it and nothing else', async () => {
    const [root, child] = await renderStyled('danger');

    // #d9534f / #ffffff from JSMIND_THEME_DEFAULT.tones.danger
    assert.strictEqual(child.fill, 'rgb(217, 83, 79)', 'child takes the danger fill');
    assert.strictEqual(child.color, 'rgb(255, 255, 255)', 'and its text colour');

    assert.strictEqual(root.fill, 'rgb(255, 255, 255)', 'root keeps the default fill');
    assert.strictEqual(root.color, 'rgb(51, 51, 51)', 'root keeps the default text');
});

testWithShot('ui - every semantic tone resolves to its own palette', async () => {
    const expected: Record<string, string> = {
        primary: 'rgb(66, 139, 202)', // #428bca
        success: 'rgb(92, 184, 92)', // #5cb85c
        warning: 'rgb(240, 173, 78)', // #f0ad4e
        danger: 'rgb(217, 83, 79)', // #d9534f
        info: 'rgb(93, 192, 222)', // #5dc0de
        accent: 'rgb(155, 89, 182)', // #9b59b6
    };

    for (const [tone, fill] of Object.entries(expected)) {
        const [, child] = await renderStyled(tone);
        assert.strictEqual(child.fill, fill, `tone ${tone} should paint ${fill}`);
    }
});

testWithShot('ui - a mind-level style override reaches the rendered node', async () => {
    const [, base] = await renderStyled();
    const [, padded] = await renderStyled(undefined, { node: { padding: 30 } });

    // Padding is a measurement input: growing it must grow the box, which is
    // the whole reason the theme has to be applied before measuring.
    assert.ok(
        padded.width > base.width,
        `padding 30 should widen the node (base ${base.width}, padded ${padded.width})`
    );
});

/** The expander's box and the glyph's computed style inside it. */
interface ExpanderBox {
    width: number;
    height: number;
    boxSizing: string;
    borderWidth: string;
    borderRadius: string;
    display: string;
    alignItems: string;
    justifyContent: string;
    glyphFontSize: string;
    glyphLineHeight: string;
}

/**
 * Renders a node with a collapsed child and reports the expander's geometry.
 *
 * @returns The expander's painted box and the resolved style of its glyph.
 */
async function measureExpander(): Promise<ExpanderBox> {
    await browser.setContent(
        `<div id="container" style="width:${CONTAINER_WIDTH}px;height:${CONTAINER_HEIGHT}px"></div>`
    );
    await browser.loadBundle();

    const box = await browser.evaluate<ExpanderBox>(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'expander-test' });
            mind.root.content = new (mind.root.content.constructor)('text', 'Root');
            const child = mind.addChildNode('Child', mind.root.id);
            mind.addChildNode('Leaf', child.id);
            await jm.open(mind);

            const el = container.shadowRoot.querySelector('.jsmind-node-expander');
            const computed = getComputedStyle(el);
            const glyph = getComputedStyle(el, '::after');
            const rect = el.getBoundingClientRect();
            return {
                width: rect.width,
                height: rect.height,
                boxSizing: computed.boxSizing,
                borderWidth: computed.borderWidth,
                borderRadius: computed.borderRadius,
                display: computed.display,
                alignItems: computed.alignItems,
                justifyContent: computed.justifyContent,
                glyphFontSize: glyph.fontSize,
                glyphLineHeight: glyph.lineHeight,
            };
        })()
    `,
        true
    );
    return box;
}

testWithShot('ui - the char expander is a 13px circle with no border', async () => {
    const box = await measureExpander();

    assert.strictEqual(box.width, 13);
    assert.strictEqual(box.height, 13);
    assert.strictEqual(box.borderRadius, '6.5px', 'half of 13px, i.e. a circle');
    assert.strictEqual(box.boxSizing, 'border-box');

    // The regression this guards: a border here sits inside border-box and
    // narrows the content area to 11px, so the 13px-wide glyph below gets
    // clipped unevenly and the minus sign reads as off-centre.
    assert.strictEqual(box.borderWidth, '0px', 'the char variant must not draw a border');
});

testWithShot('ui - the expander centres its glyph with flex, not with a margin', async () => {
    const box = await measureExpander();

    // 18px in a 13px box on purpose: the overhang is clipped on both sides.
    assert.strictEqual(box.glyphFontSize, '18px');

    // Flex centring, so the ink is centred whatever font the machine
    // substitutes. The previous approach was text-align plus a hand-tuned
    // margin-top, which compensates for one font's ascent and side bearings and
    // drifts by about a pixel on any other.
    assert.strictEqual(box.display, 'flex');
    assert.strictEqual(box.alignItems, 'center');
    assert.strictEqual(box.justifyContent, 'center');
});

/** One rendered line as reported from the page. */
interface RenderedLine {
    d: string;
    stroke: string | null;
    width: string | null;
    dash: string | null;
    linecap: string | null;
}

/**
 * Renders a root with one child and reports the line between them.
 *
 * @param config - Optional tone, per-node `incoming` override, and mind style.
 * @returns Every visible line, in document order.
 */
async function renderLines(
    config: { childTone?: string; incoming?: Record<string, unknown>; mindStyle?: Record<string, unknown> } = {}
): Promise<RenderedLine[]> {
    const { childTone, incoming, mindStyle } = config;
    await browser.setContent(
        `<div id="container" style="width:${CONTAINER_WIDTH}px;height:${CONTAINER_HEIGHT}px"></div>`
    );
    await browser.loadBundle();

    const lines = await browser.evaluate<RenderedLine[]>(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'line-test' });
            ${mindStyle ? `mind.style = ${JSON.stringify(mindStyle)};` : ''}
            mind.root.content = new (mind.root.content.constructor)('text', 'Root');
            const child = mind.addChildNode('Child', mind.root.id);
            ${childTone || incoming ? `child.style = ${
                JSON.stringify({
                    ...(childTone ? { tone: childTone } : {}),
                    ...(incoming ? { incoming } : {}),
                })
            };` : ''}
            await jm.open(mind);

            // Placeholder paths at "M 0 0 L 0 0" are the elements the view
            // pre-creates and hides; they are not drawn lines.
            return [...container.shadowRoot.querySelectorAll('path')]
                .filter(el => el.getAttribute('d') && el.getAttribute('d') !== 'M 0 0 L 0 0')
                .map(el => ({
                    d: el.getAttribute('d'),
                    stroke: el.getAttribute('stroke'),
                    width: el.getAttribute('stroke-width'),
                    dash: el.getAttribute('stroke-dasharray'),
                    linecap: el.getAttribute('stroke-linecap'),
                }));
        })()
    `,
        true
    );
    return lines;
}

testWithShot('ui - a line is a bezier that leaves both of its ends horizontally', async () => {
    const [line] = await renderLines();

    assert.ok(line.d.includes(' C '), `expected a cubic bezier, got ${line.d}`);

    // Both control points sit on the horizontal midpoint. That is what makes
    // the curve depart the source and arrive at the target along the horizontal
    // axis; v1 anchored the first control point two thirds of the way out and
    // the second directly above the source, which skews the bulge.
    const numbers = line.d.match(/-?[\d.]+/g)!.map(Number);
    const [x1, y1, c1x, c1y, c2x, c2y, x2, y2] = numbers;
    const midX = (x1 + x2) / 2;

    assert.strictEqual(c1x, midX, 'first control point sits on the midpoint x');
    assert.strictEqual(c2x, midX, 'second control point sits on the midpoint x');
    assert.strictEqual(c1y, y1, 'first control point keeps the source y, so the line leaves flat');
    assert.strictEqual(c2y, y2, 'second control point keeps the target y, so the line arrives flat');

    // v1 set `ctx.lineCap = 'round'` on canvas; the SVG path has to say so.
    assert.strictEqual(line.linecap, 'round', 'caps match v1, and dotted depends on them');
});

testWithShot('ui - a line takes its colour from the tone of the node it leads to', async () => {
    const [plain] = await renderLines();
    const [toned] = await renderLines({ childTone: 'danger' });

    // #b0b0b0 is tones.default.lineColor; #df6f6b is tones.danger.lineColor.
    // The line belongs to the child, so toning the child recolours it.
    assert.strictEqual(plain.stroke, '#b0b0b0', 'no tone falls back to the default palette');
    assert.strictEqual(toned.stroke, '#df6f6b', 'the child tone colours the line leading to it');
});

testWithShot('ui - the theme sets the line width, and two is the default', async () => {
    const [line] = await renderLines();
    const [thin] = await renderLines({ mindStyle: { line: { width: 1 } } });

    assert.strictEqual(line.width, '2', 'v1 drew two-pixel lines and so does v2');
    assert.strictEqual(thin.width, '1', 'a mind-level override reaches the stroke');
});

testWithShot('ui - a solid line sets no dash array and a dashed one sets a real gap', async () => {
    const [solid] = await renderLines();
    const [dashed] = await renderLines({ incoming: { pattern: 'dashed' } });

    // Absence of the attribute is what makes a line solid.
    assert.strictEqual(solid.dash, null, 'a solid line sets no dash array');

    assert.ok(dashed.dash, 'a dashed line sets one');
    const [on, off] = dashed.dash!.split(' ').map(Number);
    assert.ok(on > 0 && off > 0, `dash array should be two positive lengths, got ${dashed.dash}`);
});

testWithShot('ui - a dotted line is drawn as round dots, not as short dashes', async () => {
    const [dotted] = await renderLines({ incoming: { pattern: 'dotted' } });

    // A zero-length dash is the only way to get a circle out of a dash array:
    // the round cap extends half the stroke width past each end of the dash, so
    // the visible mark is a dot of diameter `stroke-width`. A non-zero on-length
    // would paint a short rectangle instead, which is what `dotted` must not be.
    const [on, off] = dotted.dash!.split(' ').map(Number);
    assert.strictEqual(on, 0, `a dot has zero length along the path, got ${dotted.dash}`);
    assert.ok(off > 0, 'dots still need a gap between them');

    // Without round caps a zero-length dash vanishes entirely.
    assert.strictEqual(dotted.linecap, 'round', 'the cap is what draws the dot');
});

testWithShot('ui - a straight incoming curve produces a line command, not a bezier', async () => {
    const [curved] = await renderLines();
    const [straight] = await renderLines({ incoming: { curve: 'straight' } });

    assert.ok(curved.d.includes(' C '), 'the default is a curve');
    assert.ok(straight.d.includes(' L '), `expected a straight segment, got ${straight.d}`);
    assert.ok(!straight.d.includes(' C '), 'a straight line carries no control points');
});

/** One exported image as reported from the page. */
interface ExportedPixel {
    r: number;
    g: number;
    b: number;
    a: number;
}

interface ExportedImage {
    type: string;
    bytes: number;
    width: number;
    height: number;
    cssWidth: number;
    cssHeight: number;
    /** First bytes of the file, hex, for checking the container magic. */
    magic: string;
    /** RGBA of the four image corners, used to inspect the background. */
    corners: ExportedPixel[];
    /** Messages passed to `console.warn` during `commands.exportImage`. */
    warnings: string[];
}

/**
 * Opens a map in a viewport of the given size and exports it.
 *
 * @param viewport - CSS size the map is laid out in.
 * @param options - Options passed through to `commands.exportImage`.
 * @param children - How many children to give the root.
 * @returns What the page reported.
 */
async function exportMap(
    viewport: { width: number; height: number },
    options: Record<string, unknown>,
    children = 3
): Promise<ExportedImage> {
    await browser.setContent(
        `<div id="container" style="width:${viewport.width}px;height:${viewport.height}px"></div>`
    );
    await browser.loadBundle();

    const result = await browser.evaluate<ExportedImage>(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'export-test' });
            mind.root.content = new (mind.root.content.constructor)('text', 'Root');
            for (let i = 0; i < ${children}; i++) {
                mind.addChildNode('Child ' + i, mind.root.id);
            }
            await jm.open(mind);
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

            const warnings = [];
            const originalWarn = console.warn;
            console.warn = (...args) => {
                warnings.push(args.map(String).join(' '));
                originalWarn.apply(console, args);
            };
            let result;
            try {
                result = await jm.commander.exportImage(${JSON.stringify(options)});
            } finally {
                console.warn = originalWarn;
            }

            // Only the first bytes matter: enough to see the container magic
            // without shipping the whole file back as a string.
            const head = new Uint8Array(await result.blob.slice(0, 8).arrayBuffer());
            const magic = [...head].map(b => b.toString(16).padStart(2, '0')).join(' ');

            const bitmap = await createImageBitmap(result.blob);
            const canvas = document.createElement('canvas');
            canvas.width = result.width;
            canvas.height = result.height;
            const context = canvas.getContext('2d');
            context.drawImage(bitmap, 0, 0);
            const corners = [
                [0, 0],
                [result.width - 1, 0],
                [0, result.height - 1],
                [result.width - 1, result.height - 1],
            ].map(([x, y]) => {
                const data = context.getImageData(x, y, 1, 1).data;
                return { r: data[0], g: data[1], b: data[2], a: data[3] };
            });

            return {
                type: result.blob.type,
                bytes: result.blob.size,
                width: result.width,
                height: result.height,
                cssWidth: result.cssWidth,
                cssHeight: result.cssHeight,
                magic,
                corners,
                warnings,
            };
        })()
    `,
        true
    );
    return result as ExportedImage;
}

testWithShot('ui - exportImage returns a PNG whose bytes really are a PNG', async () => {
    const image = await exportMap({ width: 800, height: 600 }, {});

    assert.strictEqual(image.type, 'image/png');
    assert.ok(image.bytes > 0, 'the blob has content');
    // The 8-byte PNG signature. A canvas that silently produced a different
    // format, or an empty blob, would fail here.
    assert.strictEqual(image.magic, '89 50 4e 47 0d 0a 1a 0a', 'PNG signature');
});

testWithShot('ui - exportImage sizes the image from the content, at the requested scale', async () => {
    const one = await exportMap({ width: 800, height: 600 }, { scale: 1 });
    const two = await exportMap({ width: 800, height: 600 }, { scale: 2 });

    // Scale multiplies the pixels but not the layout: the CSS size is the same
    // picture measured in layout units.
    assert.strictEqual(one.cssWidth, two.cssWidth, 'layout size does not change with scale');
    assert.strictEqual(one.width, Math.round(one.cssWidth), 'scale 1 maps one pixel per CSS pixel');
    assert.strictEqual(two.width, Math.round(two.cssWidth * 2), 'scale 2 doubles it');
    assert.strictEqual(two.height, Math.round(two.cssHeight * 2));
});

testWithShot('ui - exportImage keeps the whitespace when the map is smaller than the viewport', async () => {
    const image = await exportMap({ width: 1400, height: 900 }, { scale: 1 });

    // Three children never fill a 1400x900 box, so the export is the box: the
    // empty margin around the map is part of the picture.
    assert.strictEqual(image.cssWidth, 1400, 'the viewport width is kept');
    assert.strictEqual(image.cssHeight, 900, 'the viewport height is kept');
});

testWithShot('ui - exportImage grows past the viewport instead of cropping the map', async () => {
    const image = await exportMap({ width: 320, height: 240 }, { scale: 1 }, 6);

    // Six children cannot fit in 320x240. The view sizes itself to the map, so
    // the export has to follow it out rather than cutting at the viewport.
    assert.ok(
        image.cssWidth > 320 || image.cssHeight > 240,
        `expected the export to exceed the viewport, got ${image.cssWidth}x${image.cssHeight}`
    );
});

testWithShot('ui - exportImage honours the requested format', async () => {
    const jpeg = await exportMap({ width: 800, height: 600 }, { scale: 1, type: 'image/jpeg' });

    assert.strictEqual(jpeg.type, 'image/jpeg');
    // JPEG starts with the SOI marker, FF D8.
    assert.strictEqual(jpeg.magic.slice(0, 5), 'ff d8', 'JPEG signature');
});

testWithShot('ui - exportImage keeps an opaque background by default', async () => {
    // A viewport this large leaves the corners empty, so they are the canvas
    // color rather than a node or an edge.
    const image = await exportMap({ width: 1400, height: 900 }, { scale: 1 });

    assert.ok(image.corners.length === 4, 'four corners were sampled');
    for (const corner of image.corners) {
        assert.strictEqual(corner.a, 255, `default background should be opaque, got ${JSON.stringify(corner)}`);
        assert.strictEqual(corner.r, 255, `default theme canvas is white, got ${JSON.stringify(corner)}`);
        assert.strictEqual(corner.g, 255, `default theme canvas is white, got ${JSON.stringify(corner)}`);
        assert.strictEqual(corner.b, 255, `default theme canvas is white, got ${JSON.stringify(corner)}`);
    }
});

testWithShot('ui - exportImage can emit a transparent background', async () => {
    const image = await exportMap({ width: 1400, height: 900 }, { scale: 1, transparent: true });

    assert.strictEqual(image.type, 'image/png');
    assert.strictEqual(image.magic, '89 50 4e 47 0d 0a 1a 0a', 'PNG signature');
    for (const corner of image.corners) {
        assert.strictEqual(corner.a, 0, `transparent export should have an empty background, got ${JSON.stringify(corner)}`);
    }
});

testWithShot('ui - exportImage warns and still emits an opaque JPEG when transparent is requested', async () => {
    const image = await exportMap(
        { width: 1400, height: 900 },
        { scale: 1, type: 'image/jpeg', transparent: true }
    );

    assert.strictEqual(image.type, 'image/jpeg');
    assert.strictEqual(image.magic.slice(0, 5), 'ff d8', 'JPEG signature');
    assert.ok(
        image.warnings.some(message =>
            message.includes('JPEG has no alpha channel, so the transparent option is ignored')
        ),
        `expected a warning that transparency was ignored, got: ${JSON.stringify(image.warnings)}`
    );
    // JPEG has no alpha, so the ignored flag must still produce a filled
    // background rather than failing the export.
    for (const corner of image.corners) {
        assert.strictEqual(corner.a, 255, `JPEG background should stay opaque, got ${JSON.stringify(corner)}`);
    }
});

testWithShot('ui - exportImage can emit a transparent WebP background', async () => {
    const image = await exportMap(
        { width: 1400, height: 900 },
        { scale: 1, type: 'image/webp', transparent: true }
    );

    assert.strictEqual(image.type, 'image/webp');
    assert.strictEqual(image.magic.slice(0, 11), '52 49 46 46', 'RIFF signature');
    assert.deepStrictEqual(image.warnings, [], 'WebP should accept a transparent background without a warning');
    for (const corner of image.corners) {
        assert.strictEqual(corner.a, 0, `transparent WebP should have an empty background, got ${JSON.stringify(corner)}`);
    }
});

/**
 * One painted node's colours, as the browser resolved them.
 *
 * @remarks
 * Computed values, not the custom properties: the point of the selection style
 * is what the reader sees, and the custom-property half (which value was
 * written, which was left absent) is pinned in the jsdom suite where the
 * stylesheet's var() fallback cannot be observed.
 */
interface SelectionPaint {
    id: string;
    selected: boolean;
    background: string;
    color: string;
    shadow: string;
}

/**
 * Renders a two-child map under the given style declaration, selects one child
 * and reports the colours both children are painted with.
 *
 * @param style - The document's `style` block, or nothing for the default theme.
 * @param tone - Tone to give the selected child, when the case needs one.
 * @returns Every painted node's computed colours plus what the command reports.
 */
async function selectionPaint(style?: unknown, tone?: string): Promise<{
    nodes: SelectionPaint[];
    selectedIds: string[];
}> {
    await browser.setContent(
        `<div id="container" style="width:${CONTAINER_WIDTH}px;height:${CONTAINER_HEIGHT}px"></div>`
    );
    await browser.loadBundle();

    return await browser.evaluate(
        `
        (async () => {
            const container = document.getElementById('container');
            const jm = await jsMind.create(container);
            const mind = new jsMind.Mind({ name: 'selection' }, { rootNodeId: 'root' });
            mind.addChildNode('Alpha', mind.root.id);
            const bravo = mind.addChildNode('Bravo', mind.root.id);
            const style = ${JSON.stringify(style ?? null)};
            if (style) {
                mind.style = style;
            }
            const tone = ${JSON.stringify(tone ?? null)};
            if (tone) {
                bravo.style = Object.assign({}, bravo.style, { tone });
            }
            await jm.open(mind);
            jm.commander.selectNodes([bravo.id]);

            const nodes = [...container.shadowRoot.querySelectorAll('.jsmind-node')].map(el => {
                const computed = getComputedStyle(el);
                return {
                    id: el.getAttribute('data-jm-node-id'),
                    selected: el.classList.contains('jsmind-node-selected'),
                    background: computed.backgroundColor,
                    color: computed.color,
                    shadow: computed.boxShadow,
                };
            });
            return { nodes, selectedIds: jm.commander.getSelectedNodeIds() };
        })()
        `,
        true
    );
}

testWithShot('ui - a selected node is painted differently from an unselected one', async () => {
    // The bug this closes: the selected stylesheet rule existed but nothing put
    // the class on a node, and the colours it named were the hover ones, so a
    // selected node looked exactly like an unselected one once the pointer left.
    const paint = await selectionPaint();
    const selected = paint.nodes.filter((node) => node.selected);
    const plain = paint.nodes.filter((node) => !node.selected);

    assert.strictEqual(selected.length, 1, `exactly one node should be selected, got ${JSON.stringify(paint.nodes)}`);
    assert.strictEqual(selected[0]!.id, paint.selectedIds[0], 'the painted selection is the one the command reports');
    assert.strictEqual(plain.length, 2, 'the root and the other child stay unselected');

    for (const node of plain) {
        assert.notStrictEqual(
            selected[0]!.background,
            node.background,
            `a selected node must not paint the same fill as an unselected one (both ${node.background})`
        );
        assert.notStrictEqual(
            selected[0]!.shadow,
            node.shadow,
            `a selected node must not paint the same shadow as an unselected one (both ${node.shadow})`
        );
    }
});

testWithShot('ui - a tone that states only a selected fill keeps its own text colour', async () => {
    // The default mechanism is the stylesheet's second var() argument: a state
    // that does not state a text colour writes no property, and the node keeps
    // the colour its tone gave it. Filling that in from JS would make this pass
    // for the wrong reason, which is why the jsdom suite pins the absent
    // property as well.
    const paint = await selectionPaint(
        { tones: { primary: { textColor: '#123456', state: { selected: { fillColor: '#010203' } } } } },
        'primary'
    );
    const selected = paint.nodes.find((node) => node.selected);
    assert.ok(selected, 'the toned child should be the selected one');

    assert.strictEqual(selected.background, 'rgb(1, 2, 3)', 'selection paints the fill the tone stated');
    assert.strictEqual(selected.color, 'rgb(18, 52, 86)', 'an unstated state text colour falls back to the tone text');

    const unselected = paint.nodes.find((node) => !node.selected && node.id !== 'root');
    assert.ok(unselected, 'the other child should still be painted');
    assert.notStrictEqual(unselected.background, selected.background);
});
