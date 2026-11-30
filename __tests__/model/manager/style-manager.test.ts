import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

import { JmMind } from '../../../src/model/mind.ts';
import { JmMindEventType } from '../../../src/model/event/index.ts';
import type { JmMindEvent, JmMindEventDataOnNodeUpdated } from '../../../src/model/event/data.ts';
import type { JmNode } from '../../../src/model/data/node.ts';
import { JmNodeContent } from '../../../src/model/data/node-content.ts';
import { EMPTY_NODE_STYLE, type JmLineStyle, type JmNodeStyle } from '../../../src/model/data/style.ts';

/**
 * Builds a mind map with one styled child node and a recorder for the events
 * the model emits.
 *
 * @remarks
 * The observer manager is mocked rather than subscribed to: `notifyObservers`
 * defers each observer to its own timer, so a real subscriber would make these
 * assertions depend on wall-clock scheduling. The mocked method records the
 * exact event the model produced, which is what the coordinator consumes.
 *
 * @returns The mind map, the child node, and the recorder.
 */
function createFixture(): { mind: JmMind; node: JmNode; notify: ReturnType<typeof mock.method> } {
    const mind = new JmMind({ name: 'style manager' });
    const node = mind.addNode(JmNodeContent.createText('child'), { parentId: mind.root.id });
    const notify = mock.method(mind.observerManager, 'notifyObservers');
    return { mind, node, notify };
}

/**
 * Reads the style update event recorded at a given call index.
 *
 * @param notify - The recorder from {@link createFixture}.
 * @param index - Call index in the mock's call history.
 * @returns The event's payload.
 */
function styleEventAt(notify: ReturnType<typeof mock.method>, index: number): JmMindEventDataOnNodeUpdated {
    const event = notify.mock.calls[index].arguments[0] as JmMindEvent;
    assert.strictEqual(event.type, JmMindEventType.NodeUpdated);
    return event.data as JmMindEventDataOnNodeUpdated;
}

test('a new node carries a style that overrides nothing', () => {
    const { mind, node } = createFixture();

    // Both levels exist from construction, so a caller can write through the
    // chain without asking whether the node styles anything yet.
    assert.ok(node.style);
    assert.ok(node.style.incoming);
    assert.ok(mind.root.style);
    assert.ok(mind.root.style.incoming);
    assert.deepStrictEqual(node.style, EMPTY_NODE_STYLE);
});

test('each node owns its style object', () => {
    const { mind, node } = createFixture();
    const other = mind.addNode(JmNodeContent.createText('other'), { parentId: mind.root.id });

    // The empty style is a value, not a store: two nodes sharing one object
    // would mean the next write showed up on both.
    assert.notStrictEqual(node.style, other.style);
    assert.notStrictEqual(node.style.incoming, other.style.incoming);

    node.style.tone = 'primary';

    assert.deepStrictEqual(other.style, EMPTY_NODE_STYLE);
    const later = mind.addNode(JmNodeContent.createText('later'), { parentId: mind.root.id });
    assert.deepStrictEqual(later.style, EMPTY_NODE_STYLE, 'a later node must still start empty');
});

test('assigning the empty style gives the node its own copy', () => {
    const { node } = createFixture();

    node.style = { tone: 'primary', background: '#fff', incoming: {} };
    node.style = EMPTY_NODE_STYLE;

    assert.deepStrictEqual(node.style, EMPTY_NODE_STYLE);
    assert.notStrictEqual(node.style, EMPTY_NODE_STYLE);

    node.style.tone = 'danger';

    assert.strictEqual(EMPTY_NODE_STYLE.tone, undefined, 'the shared constant must stay empty');
    assert.strictEqual(node.style.tone, 'danger');
});

test('creating a node with the empty style gives it a copy', () => {
    const { mind } = createFixture();

    // Creation options take the short path through the model rather than the
    // proxy, so the copy has to happen there too.
    const created = mind.addNode(
        JmNodeContent.createText('created'),
        { parentId: mind.root.id },
        { style: EMPTY_NODE_STYLE }
    );

    assert.notStrictEqual(created.style, EMPTY_NODE_STYLE);
    created.style.tone = 'success';

    assert.strictEqual(EMPTY_NODE_STYLE.tone, undefined, 'the shared constant must stay empty');
    assert.strictEqual(created.style.tone, 'success');
});

test('a style assigned without a line block still has one to write through', () => {
    const { mind, node } = createFixture();

    // `incoming` was optional before this change, so an object built by hand or
    // by a caller written against the old type leaves it out. Storing it as-is
    // would hand back the undefined field this change exists to remove.
    node.style = { tone: 'primary' } as unknown as JmNodeStyle;

    assert.deepStrictEqual(node.style.incoming, {});
    node.style.incoming.color = '#f00';
    assert.strictEqual(node.style.incoming.color, '#f00');
    assert.strictEqual(node.style.tone, 'primary');

    // The creation options are the other path into the model.
    const created = mind.addNode(
        JmNodeContent.createText('created'),
        { parentId: mind.root.id },
        { style: { tone: 'danger' } as unknown as JmNodeStyle }
    );

    assert.deepStrictEqual(created.style.incoming, {});
    created.style.incoming.width = 3;
    assert.strictEqual(created.style.incoming.width, 3);
});

test('a style spread from the empty style has a writable line block', () => {
    const { node } = createFixture();

    // `{ ...EMPTY_NODE_STYLE, tone }` is the obvious way to start from "no
    // overrides" and add one; the spread copies the frozen empty block itself,
    // which rejects a field write.
    node.style = { ...EMPTY_NODE_STYLE, tone: 'primary' };

    node.style.incoming.color = '#f00';

    assert.strictEqual(node.style.incoming.color, '#f00');
    assert.strictEqual(EMPTY_NODE_STYLE.incoming.color, undefined, 'the shared constant must stay empty');
});

test('the line block can be emptied but not removed', () => {
    const { node, notify } = createFixture();

    node.style = { tone: 'primary', incoming: { color: '#f00' } };
    const baseline = notify.mock.callCount();

    assert.throws(
        () => {
            node.style.incoming = null as unknown as JmLineStyle;
        },
        /node\.style\.incoming cannot be null or undefined/
    );
    assert.throws(
        () => {
            node.style.incoming = undefined as unknown as JmLineStyle;
        },
        /node\.style\.incoming cannot be null or undefined/
    );
    assert.throws(
        () => {
            delete (node.style as unknown as Record<string, unknown>).incoming;
        },
        /node\.style\.incoming cannot be deleted/
    );

    // A rejected write is not a change, so it reports nothing.
    assert.strictEqual(notify.mock.callCount(), baseline);
    assert.deepStrictEqual(node.style.incoming, { color: '#f00' });

    // Naming the empty block is how the overrides go away.
    node.style.incoming = {};
    assert.deepStrictEqual(node.style.incoming, {});
    assert.strictEqual(notify.mock.callCount(), baseline + 1);
});

test('writing a style field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: {}, background: '#fff' };
    const baseline = notify.mock.callCount();

    node.style.background = '#f00';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    // The old side is the style before the write, the new side the style after
    // it: a listener compares two styles, not two values of one field.
    assert.deepStrictEqual(data.originValue, { incoming: {}, background: '#fff' });
    assert.deepStrictEqual(data.newValue, { incoming: {}, background: '#f00' });
    // The raw object is the store of record, so the write landed there too.
    assert.strictEqual(node.style.background, '#f00');
});

test('writing an incoming field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = { tone: 'primary', incoming: {} };
    node.style.incoming = { color: '#0f0' };
    const baseline = notify.mock.callCount();

    node.style.incoming.color = '#00f';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    // One level deeper or not, the event is about the whole style.
    assert.deepStrictEqual(data.originValue, { tone: 'primary', incoming: { color: '#0f0' } });
    assert.deepStrictEqual(data.newValue, { tone: 'primary', incoming: { color: '#00f' } });
    assert.strictEqual(node.style.incoming.color, '#00f');
});

test('deleting a style field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: {}, background: '#fff' };
    const baseline = notify.mock.callCount();

    delete node.style.background;

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    assert.deepStrictEqual(data.originValue, { incoming: {}, background: '#fff' });
    // What is left is the empty style, not `undefined`: the field is still
    // there, it just overrides nothing.
    assert.deepStrictEqual(data.newValue, EMPTY_NODE_STYLE);
    assert.strictEqual(node.style.background, undefined);
});

test('a style event hands out copies, not the live style', () => {
    const { node, notify } = createFixture();

    node.style = { tone: 'primary', background: '#fff', incoming: {} };
    const baseline = notify.mock.callCount();

    node.style.background = '#f00';
    const data = styleEventAt(notify, baseline);

    // Later writes must not reach back into what the listener was handed, and
    // a listener must not be able to write into the model through it.
    node.style.background = '#00f';
    node.style.tone = 'danger';

    assert.deepStrictEqual(data.originValue, { tone: 'primary', background: '#fff', incoming: {} });
    assert.deepStrictEqual(data.newValue, { tone: 'primary', background: '#f00', incoming: {} });
    assert.notStrictEqual(data.newValue, node.style);
});

test('a whole-object assignment reports the style before and after', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: {}, background: '#fff' };
    const baseline = notify.mock.callCount();

    node.style = { incoming: {}, background: '#f00', tone: 'primary' };

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.deepStrictEqual(data.originValue, { incoming: {}, background: '#fff' });
    assert.deepStrictEqual(data.newValue, { incoming: {}, background: '#f00', tone: 'primary' });
});

test('assigning the empty style reports the style that was dropped', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: {}, background: '#fff' };
    const baseline = notify.mock.callCount();

    node.style = EMPTY_NODE_STYLE;

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.deepStrictEqual(data.originValue, { incoming: {}, background: '#fff' });
    // Dropping the overrides leaves an empty style, not no style: the field
    // every caller reads through is still there.
    assert.deepStrictEqual(data.newValue, EMPTY_NODE_STYLE);
});

test('assigning null or undefined is rejected', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: {}, background: '#fff' };
    const baseline = notify.mock.callCount();

    assert.throws(
        () => {
            node.style = null as unknown as JmNodeStyle;
        },
        /node\.style cannot be null or undefined/
    );
    assert.throws(
        () => {
            node.style = undefined as unknown as JmNodeStyle;
        },
        /node\.style cannot be null or undefined/
    );

    assert.deepStrictEqual(node.style, { incoming: {}, background: '#fff' });
    assert.strictEqual(notify.mock.callCount(), baseline, 'a rejected write reports nothing');
});

test('reading the style twice returns the same reference', () => {
    const { node } = createFixture();

    node.style = { incoming: { width: 2 }, background: '#fff' };

    assert.strictEqual(node.style, node.style);
    assert.strictEqual(node.style.incoming, node.style.incoming);
});

test('copy-and-overwrite keeps one event per field write', () => {
    const { node, notify } = createFixture();

    node.style = { incoming: { color: '#0f0' } };
    // The pattern example/playground.html teaches: the read hands out proxies,
    // and the assign hands them back inside a fresh style object.
    for (let i = 0; i < 6; i++) {
        node.style = Object.assign({}, node.style, { tone: 'primary' }) as unknown as JmNodeStyle;
    }

    assert.strictEqual(node.style, node.style);
    assert.strictEqual(node.style.incoming, node.style.incoming);

    const baseline = notify.mock.callCount();
    node.style.incoming.color = '#123456';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    assert.strictEqual(node.style.incoming.color, '#123456');
});
