/**
 * @fileoverview Tests for style/theme/format serialization
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
    JmMindJsonSerializer,
    JSMIND_FORMAT_V2,
    type SerializedMindMap,
} from '../../src/serialization/json.ts';
import { JmMind } from '../../src/model/mind.ts';
import { JmNodeContent } from '../../src/model/data/node-content.ts';
import { JmEdgeType } from '../../src/model/data/edge.ts';
import { JmTone, JmLinePattern, type JmNodeStyle } from '../../src/model/data/style.ts';

test('json-style - serialize writes the v2 format identifier', () => {
    const serializer = new JmMindJsonSerializer();
    const data = serializer.serialize(new JmMind());

    assert.strictEqual(data.format, JSMIND_FORMAT_V2);
    assert.strictEqual(data.format, 'jsmind_v2');
});

test('json-style - serialize omits style when the mind map has none', () => {
    const serializer = new JmMindJsonSerializer();
    const data = serializer.serialize(new JmMind());

    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(data, 'style'),
        false,
        'absent style must not appear as an undefined key'
    );
});

test('json-style - serialize omits node style when the node has none', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();
    mind.addNode(JmNodeContent.createText('Child'), { parentId: mind.root.id });

    const data = serializer.serialize(mind);

    for (const node of Object.values(data.nodes)) {
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(node, 'style'),
            false,
            `node ${node.id} should have no style key`
        );
    }
});

test('json-style - serialize writes no style key at all for an unstyled map', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();
    mind.addNode(JmNodeContent.createText('Child'), { parentId: mind.root.id });

    // The model holds a style on every node; the file says nothing about it.
    const json = JSON.stringify(serializer.serialize(mind));

    assert.strictEqual(json.includes('"style"'), false, `an empty style reached the document: ${json}`);
    assert.strictEqual(json.includes('"incoming"'), false, `an empty line block reached the document: ${json}`);
});

test('json-style - a style keeps the shape it was given, without an empty line block', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();
    const node = mind.addNode(
        JmNodeContent.createText('Toned'),
        { parentId: mind.root.id },
        { style: { tone: JmTone.Primary, incoming: {} } }
    );

    const serialized = serializer.serialize(mind).nodes[node.id];

    assert.deepStrictEqual(serialized.style, { tone: JmTone.Primary });
});

test('json-style - a style assigned without a line block is written without one', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();
    const node = mind.addNode(JmNodeContent.createText('Toned'), { parentId: mind.root.id });

    // The model fills the missing block in; the file must not receive the
    // filled-in empty one back.
    node.style = { tone: JmTone.Primary } as unknown as JmNodeStyle;

    const serialized = serializer.serialize(mind).nodes[node.id];

    assert.deepStrictEqual(serialized.style, { tone: JmTone.Primary });
});

test('json-style - reading a style back fills in the line block', () => {
    const serializer = new JmMindJsonSerializer();

    const source: SerializedMindMap = {
        format: JSMIND_FORMAT_V2,
        meta: { name: 'Bare', author: '', version: '2.0.0' },
        root: 'root',
        nodes: {
            root: {
                id: 'root',
                content: { type: 'text', value: 'Root' },
                parent: null,
                children: [],
                folded: false,
                side: 0,
                data: {},
                style: { tone: JmTone.Info },
            },
        },
        edges: {},
    };

    const mind = serializer.deserialize(source);

    // The file may leave `incoming` out; the model never does.
    assert.deepStrictEqual(mind._nodes['root'].style, { tone: JmTone.Info, incoming: {} });
    assert.deepStrictEqual(mind._nodes['root'].style.incoming, {});
});

test('json-style - serialize carries node style', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();

    const node = mind.addNode(
        JmNodeContent.createText('Warn'),
        { parentId: mind.root.id },
        {
            style: {
                tone: JmTone.Warning,
                fontSize: 18,
                fontWeight: 'bold',
                borderWidth: 2,
                borderStyle: JmLinePattern.Dashed,
                incoming: { color: '#ff8800', width: 3, pattern: JmLinePattern.Dotted },
            },
        }
    );

    const data = serializer.serialize(mind);
    const serialized = data.nodes[node.id];

    assert.ok(serialized.style, 'style should be serialized');
    assert.strictEqual(serialized.style.tone, JmTone.Warning);
    assert.strictEqual(serialized.style.fontSize, 18);
    assert.strictEqual(serialized.style.fontWeight, 'bold');
    assert.strictEqual(serialized.style.borderWidth, 2);
    assert.strictEqual(serialized.style.borderStyle, JmLinePattern.Dashed);
    assert.deepStrictEqual(serialized.style.incoming, {
        color: '#ff8800',
        width: 3,
        pattern: JmLinePattern.Dotted,
    });
});

test('json-style - serialize carries the mind map style', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();
    mind.style = { theme: 'default', background: '#fafafa' };

    const explicit = serializer.serialize(mind).style;
    assert.ok(explicit, 'style should be serialized');
    assert.strictEqual(explicit.theme, 'default');
    assert.strictEqual(explicit.background, '#fafafa');

    // Naming the inherited theme is optional: inheriting default is implied.
    mind.style = { background: '#101010' };
    const implied = serializer.serialize(mind).style;
    assert.strictEqual(implied?.theme, undefined, 'theme may be left out');
    assert.strictEqual(implied?.background, '#101010');
});

test('json-style - serialize carries edge style', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();

    const a = mind.addNode(JmNodeContent.createText('A'), { parentId: mind.root.id });
    const b = mind.addNode(JmNodeContent.createText('B'), { parentId: mind.root.id });
    const edge = mind.addEdge(a.id, b.id, JmEdgeType.Link, {
        label: 'relates',
        style: { color: '#00aa00', width: 2, pattern: JmLinePattern.Dashed },
    });

    const serialized = serializer.serialize(mind).edges[edge.id];
    assert.ok(serialized.style, 'edge style should be serialized');
    assert.deepStrictEqual(serialized.style, {
        color: '#00aa00',
        width: 2,
        pattern: JmLinePattern.Dashed,
    });
});

test('json-style - deserialize restores the mind map style', () => {
    const serializer = new JmMindJsonSerializer();

    const source: SerializedMindMap = {
        format: JSMIND_FORMAT_V2,
        style: { theme: 'default', background: '#fafafa' },
        meta: { id: 'm1', name: 'Styled', author: '', version: '2.0.0' },
        root: 'root',
        nodes: {
            root: {
                id: 'root',
                content: { type: 'text', value: 'Root' },
                parent: null,
                children: ['n1'],
                folded: false,
                side: 1,
                data: {},
            },
            n1: {
                id: 'n1',
                content: { type: 'text', value: 'Child' },
                parent: 'root',
                children: [],
                folded: false,
                side: 1,
                data: {},
                style: {
                    tone: JmTone.Success,
                    fontSize: 16,
                    incoming: { color: '#00ff00', width: 1 },
                },
            },
        },
        edges: {},
    };

    const mind = serializer.deserialize(source);

    assert.deepStrictEqual(mind.style, source.style, 'style should round-trip');
    assert.strictEqual(mind._nodes['n1'].style?.tone, JmTone.Success);
    assert.strictEqual(mind._nodes['n1'].style?.fontSize, 16);
    assert.deepStrictEqual(mind._nodes['n1'].style?.incoming, {
        color: '#00ff00',
        width: 1,
    });
});

test('json-style - serialized style does not share nested objects with the model', () => {
    const serializer = new JmMindJsonSerializer();
    const mind = new JmMind();

    const node = mind.addNode(
        JmNodeContent.createText('X'),
        { parentId: mind.root.id },
        { style: { incoming: { color: '#111111' } } }
    );

    const serialized = serializer.serialize(mind);

    // Mutating the live model must not reach back into the snapshot.
    node.style.incoming.color = '#999999';
    assert.strictEqual(
        serialized.nodes[node.id].style!.incoming!.color,
        '#111111',
        'snapshot should be detached from the live model'
    );
});

test('json-style - round trip is byte-for-byte identical', () => {
    // The S1 acceptance criterion: a JSON carrying style and theme, read in and
    // written back out, must come out byte-for-byte the same.
    const serializer = new JmMindJsonSerializer();

    const original: SerializedMindMap = {
        format: JSMIND_FORMAT_V2,
        style: {
            theme: 'default',
            background: '#ffffff',
            tones: { [JmTone.Primary]: { fillColor: '#e8f3ff', textColor: '#1a5fb4' } },
            node: { radius: 6, fontSize: 15 },
            line: { width: 3, pattern: JmLinePattern.Solid },
        },
        meta: { id: 'm2', name: 'Round trip', author: 'me', version: '2.0.0' },
        root: 'root',
        nodes: {
            root: {
                id: 'root',
                content: { type: 'text', value: 'Root' },
                parent: null,
                children: ['n1'],
                folded: false,
                side: 1,
                data: { pinned: true },
                style: { tone: JmTone.Primary, fontSize: 20 },
            },
            n1: {
                id: 'n1',
                content: { type: 'text', value: 'Child' },
                parent: 'root',
                children: [],
                folded: false,
                side: -1,
                data: {},
                style: {
                    tone: JmTone.Danger,
                    borderStyle: JmLinePattern.Dotted,
                    incoming: { color: '#d97069', width: 2, pattern: JmLinePattern.Dashed },
                },
            },
        },
        edges: {},
    };

    const firstPass = JSON.stringify(serializer.serialize(serializer.deserialize(original)), null, 2);
    const secondPass = JSON.stringify(
        serializer.serialize(serializer.deserialize(JSON.parse(firstPass))),
        null,
        2
    );

    assert.strictEqual(secondPass, firstPass, 'repeated round trips must be byte-for-byte stable');
    assert.deepStrictEqual(
        JSON.parse(firstPass),
        original,
        'the round-tripped data must equal the original'
    );
});

test('json-style - data without the format field is rejected', () => {
    // S2 made the format field mandatory (E_FORMAT). This reverses the
    // tolerance S1 had: there is no v2 data in the wild without the field, so
    // accepting it would only hide documents that predate the format.
    const serializer = new JmMindJsonSerializer();

    const missingFormat = {
        meta: { name: 'Legacy', author: '', version: '2.0.0' },
        root: 'root',
        nodes: {
            root: {
                id: 'root',
                content: { type: 'text', value: 'Root' },
                parent: null,
                children: [],
                folded: false,
                side: 1,
                data: {},
            },
        },
        edges: {},
    };

    assert.throws(
        () => serializer.deserialize(missingFormat as unknown as SerializedMindMap),
        (err: unknown) => (err as { code?: string }).code === 'E_FORMAT',
        'missing format should be rejected with E_FORMAT'
    );
});

test('json-style - data with an unknown format value is rejected', () => {
    const serializer = new JmMindJsonSerializer();

    const wrongFormat = {
        format: 'jsmind_v1',
        meta: { name: 'Mislabelled', author: '', version: '2.0.0' },
        root: 'root',
        nodes: {
            root: {
                id: 'root',
                content: { type: 'text', value: 'Root' },
                parent: null,
                children: [],
                folded: false,
                side: 1,
                data: {},
            },
        },
        edges: {},
    };

    const result = serializer.check(wrongFormat);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errors[0].code, 'E_FORMAT');
});
