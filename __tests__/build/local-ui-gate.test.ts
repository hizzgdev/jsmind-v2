/**
 * @fileoverview The gate that keeps the UI suite off a developer machine.
 *
 * @remarks
 * `pretest:ui` runs `scripts/refuse-local-ui-tests.mjs`, which fails `npm run
 * test:ui` unless CI is running or the caller asked for it by name. The whole
 * value of that gate is that it is unavoidable at the front door, so the two
 * things worth pinning are the answer it gives (exit status and message) and
 * that `package.json` still puts it in front of the suite. A gate that was
 * quietly unhooked would leave a green local run looking like evidence again.
 *
 * The script is driven as a process against this repository, because the
 * contract is the command's output, not an internal function.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(ROOT, 'scripts/refuse-local-ui-tests.mjs');

/** One script invocation. */
interface Run {
    code: number | null;
    stdout: string;
    stderr: string;
}

/**
 * The environment with both switches removed, so "no reason to allow" is what
 * the default case measures - CI sets `GITHUB_ACTIONS` for every process it
 * starts, including this one.
 *
 * @returns A copy of the real environment without the two variables.
 */
function bareEnvironment(): NodeJS.ProcessEnv {
    const env = { ...process.env };
    delete env.GITHUB_ACTIONS;
    delete env.ALLOW_LOCAL_UI_TESTS;
    return env;
}

/**
 * Runs the gate with one environment.
 *
 * @param env - Environment for the child; defaults to {@link bareEnvironment}.
 * @returns Exit status and both streams.
 */
function runGate(env: NodeJS.ProcessEnv = bareEnvironment()): Run {
    const result = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8', env });
    return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('the local UI gate', () => {
    it('refuses when the machine is neither CI nor explicitly allowed', () => {
        const result = runGate();

        assert.equal(result.code, 1, 'the command has to fail, not warn');
        assert.match(result.stderr, /^UI tests do not run on this host\./);
        assert.match(result.stderr, /CI runs them\./);
        // The way out is part of the message: the reader who is refused is the
        // one who needs it, and a refusal that does not say how to proceed is
        // just a wall.
        assert.match(
            result.stderr,
            /ALLOW_LOCAL_UI_TESTS=1 npm run build && ALLOW_LOCAL_UI_TESTS=1 npm run test:ui/
        );
        assert.equal(result.stdout, '', 'a refusal is an error message, not normal output');
    });

    it('lets CI through', () => {
        const result = runGate({ ...bareEnvironment(), GITHUB_ACTIONS: 'true' });

        assert.equal(result.code, 0, 'CI is the machine that decides, so it is never refused');
        assert.equal(result.stderr, '', 'and it says nothing on the way through');
    });

    it('lets an explicit local run through', () => {
        assert.equal(runGate({ ...bareEnvironment(), ALLOW_LOCAL_UI_TESTS: '1' }).code, 0);
    });

    it('is wired in front of `npm run test:ui`', () => {
        const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
            scripts: Record<string, string>;
        };

        assert.equal(
            scripts['pretest:ui'],
            'node scripts/refuse-local-ui-tests.mjs',
            'npm runs `pretest:ui` before `test:ui`, and that is the entire gate'
        );
        assert.match(scripts['test:ui'] ?? '', /node --test/);
        assert.equal(
            scripts['test']?.includes('refuse-local-ui-tests'),
            false,
            'the non-UI suite must not pay for a browser it never starts'
        );
    });
});
