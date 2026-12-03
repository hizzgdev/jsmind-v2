/**
 * @fileoverview `npm run pack:check` reads the tarball's file list from
 * `npm pack --dry-run --json`, and npm does not print that list the same way
 * in every version: npm 11 emits an array of entries, npm 12 emits one entry
 * per package keyed by package name. The script has to read both, and an
 * output it cannot read has to fail on its own message - not by reporting
 * every expected path as missing, which is what a shape it silently ignores
 * produces.
 *
 * The script is run for real against a stub `npm` on PATH, so the exit code
 * and the two streams are the contract being tested, not an imported helper.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(ROOT, 'scripts/verify-npm-pack.mjs');

/** The tarball's allowed set, as `verify-npm-pack.mjs` expects it. */
const PACK_FILES = [
    'package.json',
    'README.md',
    'README.zh.md',
    'LICENSE',
    'dist/cli.js',
    'dist/cli.js.map',
    'dist/jsmind.js',
    'dist/jsmind.js.map',
    'dist/jsmind.cjs',
    'dist/jsmind.cjs.map',
    'dist/jsmind.umd.js',
    'dist/jsmind.umd.js.map',
    'dist/jsmind.d.ts',
    'dist/jsmind.interact.js',
    'dist/jsmind.interact.js.map',
    'dist/jsmind.interact.cjs',
    'dist/jsmind.interact.cjs.map',
    'dist/jsmind.interact.umd.js',
    'dist/jsmind.interact.umd.js.map',
    'dist/jsmind.interact.d.ts',
    'dist/artifact.html',
];

/** One `npm pack --json` entry, with `files` in the shape npm prints. */
function packEntry() {
    return {
        id: 'jsmind@2.3.0',
        name: 'jsmind',
        version: '2.3.0',
        filename: 'jsmind-2.3.0.tgz',
        files: PACK_FILES.map((path) => ({ path, size: 1, mode: 420 })),
    };
}

/**
 * Run the check with a stub `npm` that prints `json` instead of packing.
 * Nothing is written by the stub, so the run needs no built `dist/`.
 */
function runCheck(json: string) {
    const dir = mkdtempSync(join(tmpdir(), 'jsmind-pack-'));
    try {
        const fixture = join(dir, 'pack.json');
        writeFileSync(fixture, json);
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        writeFileSync(join(bin, 'npm'), '#!/bin/sh\ncat "$FAKE_NPM_PACK_JSON"\n');
        chmodSync(join(bin, 'npm'), 0o755);
        return spawnSync(process.execPath, [SCRIPT], {
            encoding: 'utf8',
            env: {
                ...process.env,
                FAKE_NPM_PACK_JSON: fixture,
                PATH: `${bin}:${process.env.PATH ?? ''}`,
            },
        });
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** What the check prints for a tarball holding exactly the allowed files. */
function expectedReport(): string {
    return ['npm pack contents are as expected:', ...[...PACK_FILES].sort().map((path) => `  ${path}`), ''].join('\n');
}

describe('verify-npm-pack reads npm pack --json', () => {
    it('reads the array npm 11 prints', () => {
        const result = runCheck(JSON.stringify([packEntry()]));
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, expectedReport());
        assert.equal(result.stderr, '');
    });

    it('reads the object keyed by package name that npm 12 prints', () => {
        const result = runCheck(JSON.stringify({ jsmind: packEntry() }));
        assert.equal(result.status, 0, result.stderr);
        assert.equal(result.stdout, expectedReport());
        assert.equal(result.stderr, '');
    });

    it('fails on a shape it cannot read instead of listing every file as missing', () => {
        const raw = '{"unpackedSize": 1}\n';
        const result = runCheck(raw);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Could not read the file list from npm pack --json:/);
        assert.ok(result.stderr.includes(raw), 'the output npm printed is shown');
        assert.doesNotMatch(result.stderr, /Missing:/);
    });
});
