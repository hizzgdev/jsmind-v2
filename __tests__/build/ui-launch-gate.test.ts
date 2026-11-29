/**
 * @fileoverview The gate that keeps the UI suite's browser off a developer machine.
 *
 * @remarks
 * The refusal lives in `BrowserHarness.launch()`, ahead of the bundle check and
 * ahead of any process. That placement is the point: an npm `pretest` hook
 * cannot see a direct `node --test` run over the ui directory, so a gate there
 * is advice rather than a gate, and a green run against a stale `dist/` then
 * reads as evidence.
 *
 * Two things are worth pinning: which hosts count as consenting, and that
 * `launch()` is where the answer is applied. The last case drives the real entry
 * point with both switches unset, which is what a developer machine looks like.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BrowserHarness, hostMayRunUiTests } from '../ui/helpers.ts';

describe('the local UI gate', () => {
    it('refuses a host that is neither CI nor explicitly allowed', () => {
        assert.equal(hostMayRunUiTests({}), false);
    });

    it('lets CI through', () => {
        assert.equal(hostMayRunUiTests({ GITHUB_ACTIONS: 'true' }), true);
    });

    it('lets an explicit local run through', () => {
        assert.equal(hostMayRunUiTests({ ALLOW_LOCAL_UI_TESTS: '1' }), true);
    });

    it('does not read any other value of the escape hatch as consent', () => {
        assert.equal(hostMayRunUiTests({ ALLOW_LOCAL_UI_TESTS: '0' }), false);
        assert.equal(hostMayRunUiTests({ ALLOW_LOCAL_UI_TESTS: '' }), false);
    });

    it('applies the answer in launch(), before a browser exists', async () => {
        const actions = process.env.GITHUB_ACTIONS;
        const allow = process.env.ALLOW_LOCAL_UI_TESTS;
        delete process.env.GITHUB_ACTIONS;
        delete process.env.ALLOW_LOCAL_UI_TESTS;

        let launched: BrowserHarness | null = null;
        let refusal: Error | null = null;
        try {
            launched = await BrowserHarness.launch();
        } catch (error) {
            refusal = error as Error;
        } finally {
            // CI sets GITHUB_ACTIONS for every process it starts, including this
            // one, so the bare environment is restored even when the assertion
            // below fails.
            if (actions !== undefined) {
                process.env.GITHUB_ACTIONS = actions;
            }
            if (allow !== undefined) {
                process.env.ALLOW_LOCAL_UI_TESTS = allow;
            }
        }
        if (launched) {
            // The gate is gone. Do not leak the browser it let through.
            await launched.close();
        }

        assert.ok(refusal, 'launch() must refuse rather than hand back a harness');
        assert.match(refusal.message, /^UI tests do not run on this host\./);
        assert.match(refusal.message, /CI runs them\./);
        // The way out is part of the message: the reader who has just been
        // refused is the one who needs it, and it has to be pasteable.
        assert.match(
            refusal.message,
            /ALLOW_LOCAL_UI_TESTS=1 npm run build && ALLOW_LOCAL_UI_TESTS=1 npm run test:ui/
        );
    });
});
