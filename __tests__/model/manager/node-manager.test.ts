import assert from 'node:assert/strict';
import test from 'node:test';

import { JmNodeManager } from '../../../src/model/manager/node-manager.ts';
import type { NodeChangeHandler } from '../../../src/model/manager/types.ts';
import { JmNode } from '../../../src/model/data/node.ts';
import { JmNodeContent } from '../../../src/model/data/node-content.ts';

/** One callback invocation, as the manager reported it. */
type ChangeCall = Parameters<NodeChangeHandler>;

/**
 * Builds a raw node and a managed one over it, with a recorder for the changes
 * the manager reports.
 *
 * @remarks
 * The manager is constructed directly rather than through `JmMind`: the
 * callback is its input, so the recorded calls are the whole contract under
 * test, with no observer scheduling in between.
 *
 * @returns The raw node, the managed node, and the recorded calls.
 */
function createFixture(): { raw: JmNode; node: JmNode; calls: ChangeCall[] } {
    const raw = new JmNode('jm-test', JmNodeContent.createText('node'));
    const calls: ChangeCall[] = [];
    const node = new JmNodeManager((...args: ChangeCall) => {
        calls.push(args);
    }).manage(raw);
    return { raw, node, calls };
}

test('a field write invokes the callback once with the old and new value', () => {
    const { raw, node, calls } = createFixture();

    node.folded = true;

    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(calls[0], [raw, 'folded', false, true]);
});

test('writing a value the field already holds invokes nothing', () => {
    const { node, calls } = createFixture();

    node.folded = false;

    assert.strictEqual(calls.length, 0);
});

test('a style field write is reported as a change of the style property', () => {
    const { raw, node, calls } = createFixture();

    node.style = { background: '#fff', incoming: {} };
    const baseline = calls.length;

    node.style.background = '#f00';

    assert.strictEqual(calls.length, baseline + 1);
    // The whole style on both sides, before and after the write.
    assert.deepStrictEqual(calls[baseline], [
        raw,
        'style',
        { background: '#fff', incoming: {} },
        { background: '#f00', incoming: {} }
    ]);
});

test('a readonly field write is refused and reported by nothing', () => {
    const { node, calls } = createFixture();

    assert.throws(() => {
        node.id = 'jm-other';
    }, /readonly/);
    assert.strictEqual(calls.length, 0);
});
