import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

import { JmMind } from '../../../src/model/mind.ts';
import { JmMindEventType } from '../../../src/model/event/index.ts';
import type { JmMindEvent, JmMindEventDataOnNodeUpdated } from '../../../src/model/event/data.ts';
import type { JmNode } from '../../../src/model/data/node.ts';
import { JmNodeContent } from '../../../src/model/data/node-content.ts';
import type { JmNodeStyle } from '../../../src/model/data/style.ts';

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

test('writing a style field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = { background: '#fff' };
    const baseline = notify.mock.callCount();

    node.style!.background = '#f00';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    assert.strictEqual(data.originValue, '#fff');
    assert.strictEqual(data.newValue, '#f00');
    // The raw object is the store of record, so the write landed there too.
    assert.strictEqual(node.style!.background, '#f00');
});

test('writing an incoming field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = {};
    node.style!.incoming = { color: '#0f0' };
    const baseline = notify.mock.callCount();

    node.style!.incoming!.color = '#00f';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    assert.strictEqual(data.originValue, '#0f0');
    assert.strictEqual(data.newValue, '#00f');
    assert.strictEqual(node.style!.incoming!.color, '#00f');
});

test('deleting a style field raises a NodeUpdated event', () => {
    const { node, notify } = createFixture();

    node.style = { background: '#fff' };
    const baseline = notify.mock.callCount();

    delete node.style!.background;

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    const data = styleEventAt(notify, baseline);
    assert.strictEqual(data.property, 'style');
    assert.strictEqual(data.node.id, node.id);
    assert.strictEqual(data.originValue, '#fff');
    assert.strictEqual(data.newValue, undefined);
    assert.strictEqual(node.style!.background, undefined);
});

test('assigning null clears the style and reads back as undefined', () => {
    const { node } = createFixture();

    node.style = { background: '#fff' };
    node.style = null as unknown as JmNodeStyle;

    assert.strictEqual(node.style, undefined);
});

test('reading the style twice returns the same reference', () => {
    const { node } = createFixture();

    node.style = { background: '#fff', incoming: { width: 2 } };

    assert.strictEqual(node.style, node.style);
    assert.strictEqual(node.style!.incoming, node.style!.incoming);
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
    assert.strictEqual(node.style!.incoming, node.style!.incoming);

    const baseline = notify.mock.callCount();
    node.style!.incoming!.color = '#123456';

    assert.strictEqual(notify.mock.callCount(), baseline + 1);
    assert.strictEqual(node.style!.incoming!.color, '#123456');
});
