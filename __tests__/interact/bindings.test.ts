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
            ['wheel:*', 'drag:background', 'drag:node', 'dblclick:background', 'click:expander']
        );
    });

    it('fills browse with toggleFold and keeps editing empty', () => {
        assert.deepStrictEqual(PRESET_GROUPS.browse, [
            { action: 'click', target: 'expander', command: 'toggleFold' },
        ]);
        assert.deepStrictEqual(PRESET_GROUPS.editing, []);
        const browse = resolveBindings({ groups: ['browse'] });
        assert.deepStrictEqual(
            browse.map((binding) => bindingKey(binding.action, binding.target)),
            ['click:expander']
        );
        assert.strictEqual(browse[0]?.command, 'toggleFold');
        assert.deepStrictEqual(resolveBindings({ groups: ['editing'] }), []);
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
