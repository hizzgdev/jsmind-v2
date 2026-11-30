/**
 * @fileoverview Tests for the observable `mind.style` declaration: the default
 * it starts with, the event a write reports, and what the serializer and the
 * loader do with it.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { JmMind } from '../../src/model/mind.ts';
import type { JmStyle, JmNodeStyle } from '../../src/model/data/style.ts';
import { JmTone } from '../../src/model/data/style.ts';
import type { JmMindEvent, JmMindEventDataOnStyleUpdated } from '../../src/model/event/data.ts';
import { JmMindEventType } from '../../src/model/event/index.ts';
import type { JmObserver } from '../../src/observer/index.ts';
import { JmMindJsonSerializer, JSMIND_FORMAT_V2, type SerializedMindMap } from '../../src/serialization/json.ts';

/**
 * Builds an observer that records every event it is handed.
 *
 * @returns The observer, and the array its events land in.
 */
function collectingObserver(): { observer: JmObserver<JmMind>; events: JmMindEvent[] } {
    const events: JmMindEvent[] = [];
    return {
        observer: {
            update(_observedObject: JmMind, event: unknown): void {
                events.push(event as JmMindEvent);
            }
        },
        events
    };
}

/**
 * Waits until the collected events reach the expected count.
 *
 * @param events - The collected events.
 * @param count - The count to wait for.
 * @param what - Description used in the failure message.
 * @remarks
 * Observation is asynchronous - each observer is notified through its own
 * timer - so a write is not visible on the next statement. Polling says that
 * explicitly instead of guessing a delay.
 */
async function waitForEvents(events: JmMindEvent[], count: number, what: string): Promise<void> {
    const deadline = Date.now() + 1000;
    while (Date.now() < deadline) {
        if (events.length >= count) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`timed out waiting for ${what}, got ${events.length} event(s)`);
}

/**
 * Reads the payload of a `StyleUpdated` event.
 *
 * @param event - The event to read.
 * @returns Its data, typed as the style payload.
 */
function stylePayload(event: JmMindEvent): JmMindEventDataOnStyleUpdated {
    assert.strictEqual(event.type, JmMindEventType.StyleUpdated, 'the event should be StyleUpdated');
    return event.data as JmMindEventDataOnStyleUpdated;
}

describe('JmMind style', () => {
    it('starts with a declaration that is present and names the default theme', () => {
        const mind = new JmMind();

        assert.notStrictEqual(mind.style, undefined, 'mind.style must never be undefined');
        assert.notStrictEqual(mind.style, null, 'mind.style must never be null');
        assert.deepStrictEqual({ ...mind.style }, { theme: 'default' }, 'a fresh map names the built-in preset');
        // The write the playground teaches: no existence check in front of it.
        mind.style.defaultTone = JmTone.Danger;
        assert.strictEqual(mind.style.defaultTone, JmTone.Danger);
    });

    it('hands out one wrapper per declaration', () => {
        const mind = new JmMind();

        assert.strictEqual(mind.style, mind.style, 'repeated reads must not create a new wrapper each time');
        const style = mind.style;
        // Handing the wrapper back must not stack a second layer of reporting.
        mind.style = style;
        assert.deepStrictEqual(mind.style, { theme: 'default' });
    });

    it('reports a field write with its property and both values', async () => {
        const mind = new JmMind({ name: 'styled' });
        const { observer, events } = collectingObserver();
        mind.observerManager.addObserver(observer);

        mind.style.defaultTone = JmTone.Danger;
        await waitForEvents(events, 1, 'the style write to be reported');

        const data = stylePayload(events[0]);
        assert.strictEqual(data.mind, mind, 'the payload names the map that changed');
        assert.strictEqual(data.property, 'defaultTone');
        assert.strictEqual(data.originValue, undefined, 'the field had no value before');
        assert.strictEqual(data.newValue, JmTone.Danger);
    });

    it('is silent when a field is written with the value it already holds', async () => {
        const mind = new JmMind();
        const { observer, events } = collectingObserver();
        mind.observerManager.addObserver(observer);

        mind.style.theme = 'default';
        await new Promise((resolve) => setTimeout(resolve, 30));

        assert.deepStrictEqual(events, [], 'restating a value changed nothing, so nothing is reported');
    });

    it('reports a whole declaration assignment with detached copies', async () => {
        const mind = new JmMind();
        const { observer, events } = collectingObserver();
        mind.observerManager.addObserver(observer);

        mind.style = { defaultTone: JmTone.Primary, background: '#101010' };
        await waitForEvents(events, 1, 'the assignment to be reported');

        const data = stylePayload(events[0]);
        assert.strictEqual(data.property, 'style', 'a whole assignment names the field that was assigned');
        assert.deepStrictEqual(data.originValue, { theme: 'default' });
        assert.deepStrictEqual(data.newValue, { defaultTone: JmTone.Primary, background: '#101010' });

        // The payload must be a snapshot: a later write to the live declaration
        // makes the event describe a state that never was, if it is not.
        mind.style.background = '#ffffff';
        assert.strictEqual((data.newValue as JmStyle).background, '#101010');
    });

    it('refuses to drop the declaration', () => {
        const mind = new JmMind();

        assert.throws(
            () => { mind.style = null as unknown as JmStyle; },
            /mind\.style cannot be null or undefined/
        );
        assert.throws(
            () => { mind.style = undefined as unknown as JmStyle; },
            /mind\.style cannot be null or undefined/
        );
        assert.deepStrictEqual(mind.style, { theme: 'default' }, 'a refused assignment leaves the declaration alone');
    });

    it('refuses a write the renderer could not resolve, and keeps the declaration it had', async () => {
        // A theme name this version does not have. Storing it would leave the
        // map in a state `resolveJmStyle` cannot render: the repaint that
        // follows the write throws, and every later style write throws with it.
        const mind = new JmMind();
        const { observer, events } = collectingObserver();
        mind.observerManager.addObserver(observer);

        assert.throws(
            () => { mind.style.theme = 'dark'; },
            /unknown theme: dark/,
            'a field write must fail synchronously'
        );
        assert.deepStrictEqual({ ...mind.style }, { theme: 'default' }, 'a refused field write leaves the declaration alone');

        assert.throws(
            () => { mind.style = { theme: 'dark' }; },
            /unknown theme: dark/,
            'a whole assignment must fail synchronously too'
        );
        assert.deepStrictEqual({ ...mind.style }, { theme: 'default' }, 'a refused assignment leaves the declaration alone');

        // Inherited names are not presets: the preset record is a plain object,
        // so a bare lookup accepts `toString` and merges a function into it.
        assert.throws(() => { mind.style.theme = 'toString'; }, /unknown theme: toString/);
        assert.deepStrictEqual({ ...mind.style }, { theme: 'default' });

        await new Promise((resolve) => setTimeout(resolve, 30));
        assert.deepStrictEqual(events, [], 'a refused write reports nothing to observers');

        // The map is still writable: a refused value must not poison the field.
        mind.style.defaultTone = JmTone.Danger;
        await waitForEvents(events, 1, 'the write after a refused theme to be reported');
        assert.strictEqual(stylePayload(events[0]).property, 'defaultTone');
    });

    it('stays observable after the map is loaded from a document', async () => {
        // The common case: every map on screen was read from a file, and the
        // loader assigns the declaration as a whole. A wrapper created in the
        // constructor only would be replaced here, and the field would go
        // unobserved for the rest of the map's life.
        const source: SerializedMindMap = {
            format: JSMIND_FORMAT_V2,
            style: { defaultTone: JmTone.Warning },
            meta: { name: 'Loaded', author: '', version: '2.0.0' },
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
        const mind = new JmMindJsonSerializer().deserialize(source);
        const { observer, events } = collectingObserver();
        mind.observerManager.addObserver(observer);

        mind.style.background = '#000000';
        await waitForEvents(events, 1, 'a write through a loaded declaration to be reported');

        const data = stylePayload(events[0]);
        assert.strictEqual(data.property, 'background');
        assert.strictEqual(data.newValue, '#000000');
    });

    it('writes a declaration that says something, and no key when it says nothing', () => {
        const serializer = new JmMindJsonSerializer();
        const unstyled = serializer.serialize(new JmMind());
        assert.strictEqual(
            Object.prototype.hasOwnProperty.call(unstyled, 'style'),
            false,
            'the default declaration must not reach the document'
        );

        const mind = new JmMind();
        mind.style = { background: '#101010' };
        const serialized = serializer.serialize(mind);
        assert.deepStrictEqual(serialized.style, { background: '#101010' });

        // A detached copy, so the document cannot be rewritten through the model.
        mind.style.background = '#ffffff';
        assert.strictEqual(serialized.style?.background, '#101010');
    });

    it('keeps node styles out of it', () => {
        // The map-level declaration and a node's own style are separate
        // objects: writing one must not be mistaken for writing the other.
        const mind = new JmMind();
        const node = mind.addChildNode('Child', mind.root.id);

        // A node style may be assigned without the line block; the model fills
        // it in. The map-level declaration must not be touched by it.
        node.style = { tone: JmTone.Info } as unknown as JmNodeStyle;
        assert.deepStrictEqual(mind.style, { theme: 'default' });
        assert.strictEqual(node.style.tone, JmTone.Info);
    });
});
