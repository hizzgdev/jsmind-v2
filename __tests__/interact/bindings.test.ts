/**
 * @fileoverview Binding merge and match rules for `jsmind/interact`.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
    DEFAULT_GROUPS,
    PRESET_GROUPS,
    bindingKey,
    matchBinding,
    resolveBindings,
} from '../../src/interact/index.ts';
import type { InteractBinding } from '../../src/interact/index.ts';

describe('interact bindings', () => {
    it('defaults to the viewport and browse groups', () => {
        assert.deepStrictEqual(DEFAULT_GROUPS, ['viewport', 'browse']);
        const resolved = resolveBindings();
        assert.deepStrictEqual(
            resolved.map((binding) => bindingKey(binding.action, binding.target)),
            [
                'wheel:*',
                'drag:background',
                'drag:node',
                'dblclick:background',
                'click:expander',
                'click:node',
                'click:background',
            ]
        );
    });

    it('fills browse with toggleFold and the two selection rules', () => {
        assert.deepStrictEqual(PRESET_GROUPS.browse, [
            { action: 'click', target: 'expander', command: 'toggleFold' },
            { action: 'click', target: 'node', command: 'select' },
            { action: 'click', target: 'background', command: 'select' },
        ]);
        assert.deepStrictEqual(PRESET_GROUPS.editing, [
            { action: 'drag', target: 'node', command: 'moveNode' },
        ]);
        const browse = resolveBindings({ groups: ['browse'] });
        assert.deepStrictEqual(
            browse.map((binding) => bindingKey(binding.action, binding.target)),
            ['click:expander', 'click:node', 'click:background']
        );
        assert.strictEqual(browse[0]?.command, 'toggleFold');
        // Selection is bound on the node and on the background, and the
        // expander keeps its own rule: a click that lands on the control folds
        // and does not select.
        assert.strictEqual(matchBinding(browse, 'click', 'node')?.command, 'select');
        assert.strictEqual(matchBinding(browse, 'click', 'background')?.command, 'select');
        assert.strictEqual(matchBinding(browse, 'click', 'expander')?.command, 'toggleFold');
    });

    it('keeps moveNode out of the default groups', () => {
        const resolved = resolveBindings();
        assert.deepStrictEqual(
            resolved.map((binding) => binding.command),
            ['zoom', 'pan', 'pan', 'fit', 'toggleFold', 'select', 'select']
        );
        assert.ok(
            !resolved.some((binding) => binding.command === 'moveNode'),
            'a default attach(jm) must not move nodes'
        );

        const editing = resolveBindings({ groups: ['editing'] });
        assert.deepStrictEqual(
            editing.map((binding) => bindingKey(binding.action, binding.target)),
            ['drag:node']
        );
        assert.strictEqual(editing[0]?.command, 'moveNode');
    });

    it('lets editing override the viewport pan on a node and leaves the background pan alone', () => {
        assert.strictEqual(
            matchBinding(resolveBindings({ groups: ['viewport'] }), 'drag', 'node')?.command,
            'pan'
        );
        const both = resolveBindings({ groups: ['viewport', 'editing'] });
        assert.strictEqual(matchBinding(both, 'drag', 'node')?.command, 'moveNode');
        assert.strictEqual(matchBinding(both, 'drag', 'background')?.command, 'pan');
        assert.strictEqual(matchBinding(both, 'dblclick', 'background')?.command, 'fit');
    });

    it('lets later groups and user bindings override the same action and target', () => {
        const userRun = (): void => {};
        const resolved = resolveBindings({
            groups: ['viewport'],
            bindings: [{ action: 'wheel', run: userRun }],
        });
        const wheel = matchBinding(resolved, 'wheel', 'background');
        assert.ok(wheel);
        assert.strictEqual(wheel.run, userRun);
        assert.strictEqual(wheel.command, undefined);
    });

    it('prefers a more specific target over an unrestricted rule', () => {
        const bindings: InteractBinding[] = [
            { action: 'click', command: 'fit' },
            { action: 'click', target: 'node', run: () => {} },
        ];
        const onNode = matchBinding(bindings, 'click', 'node');
        const onBackground = matchBinding(bindings, 'click', 'background');
        assert.ok(onNode);
        assert.ok(onBackground);
        assert.notEqual(onNode, onBackground);
        assert.strictEqual(onNode.target, 'node');
        assert.strictEqual(onBackground.target, undefined);
        assert.strictEqual(matchBinding(bindings, 'drag', 'node'), undefined);
    });

    it('rejects an unknown group name', () => {
        assert.throws(
            () => resolveBindings({ groups: ['unknown' as 'viewport'] }),
            /unknown interact group: unknown/
        );
    });
});
