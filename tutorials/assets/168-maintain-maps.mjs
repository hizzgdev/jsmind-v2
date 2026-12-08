#!/usr/bin/env node
/**
 * Maintain one or more jsMind 2.x maps in automation:
 * validate → dry-run document restyle → apply with --backup →
 * optional node highlight → validate again → export PNG.
 *
 * Usage:
 *   node maintain-maps.mjs [--apply] [--export-dir <dir>] <map.json> [more.json ...]
 *
 * Without --apply: validate + dry-run only (safe for PR checks).
 * With --apply: write --default-tone primary (with --backup), mark a
 * highlight node if HIGHLIGHT_TEXT is set, re-validate, and export PNG.
 *
 * Exit codes follow the CLI: 0 ok, 1 invalid data, 2 usage, 3 IO/runtime.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const jsmind = process.env.JSMIND_BIN?.split(/\s+/).filter(Boolean) ?? ['npx', 'jsmind@2'];
const DEFAULT_TONE = process.env.DEFAULT_TONE || 'primary';
const HIGHLIGHT_TEXT = process.env.HIGHLIGHT_TEXT || '';

function run(args, { expectJson = false, allowFail = false } = {}) {
  const full = [...jsmind, ...args, ...(expectJson ? ['--json'] : [])];
  const result = spawnSync(full[0], full.slice(1), {
    encoding: 'utf8',
    env: process.env,
  });
  if (result.status !== 0 && !allowFail) {
    const err = (result.stderr || result.stdout || '').trim();
    const code = result.status ?? 3;
    console.error(err || `jsmind failed with exit ${code}`);
    process.exit(code);
  }
  const out = (result.stdout || '').trim();
  if (expectJson && out) return { status: result.status ?? 0, data: JSON.parse(out), raw: out };
  return { status: result.status ?? 0, raw: out, err: (result.stderr || '').trim() };
}

function parseArgs(argv) {
  const maps = [];
  let apply = false;
  let exportDir = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') apply = true;
    else if (a === '--export-dir') exportDir = argv[++i];
    else if (a.startsWith('-')) {
      console.error(`Unknown option: ${a}`);
      process.exit(2);
    } else maps.push(a);
  }
  return { maps, apply, exportDir };
}

const { maps, apply, exportDir } = parseArgs(process.argv.slice(2));
if (maps.length === 0) {
  console.error('Usage: node maintain-maps.mjs [--apply] [--export-dir <dir>] <map.json>...');
  process.exit(2);
}

if (exportDir) mkdirSync(exportDir, { recursive: true });

for (const map of maps) {
  const mapPath = resolve(map);
  console.log(`\n== ${mapPath}`);

  const v = run(['validate', mapPath], { allowFail: true });
  console.log(v.raw || v.err);
  if (v.status !== 0) process.exit(v.status);

  console.log(`dry-run: mind set-style --default-tone ${DEFAULT_TONE}`);
  run(['mind', 'set-style', mapPath, '--default-tone', DEFAULT_TONE, '--dry-run']);

  if (!apply) {
    console.log('dry-run only (pass --apply to write)');
    continue;
  }

  run(['mind', 'set-style', mapPath, '--default-tone', DEFAULT_TONE, '--backup']);
  console.log(`applied default-tone=${DEFAULT_TONE} (backup: ${mapPath}.bak)`);

  if (HIGHLIGHT_TEXT) {
    const ctx = run(['context', mapPath, '--highlight', HIGHLIGHT_TEXT], { expectJson: true });
    const hit = ctx.data?.highlighted?.[HIGHLIGHT_TEXT];
    if (!hit?.id) {
      console.error(`highlight not found: ${HIGHLIGHT_TEXT}`);
      process.exit(1);
    }
    run(['node', 'set-style', mapPath, '--node-id', hit.id, '--tone', 'warning']);
    console.log(`marked ${hit.id} (${HIGHLIGHT_TEXT}) tone=warning`);
  }

  const v2 = run(['validate', mapPath], { allowFail: true });
  console.log(v2.raw || v2.err);
  if (v2.status !== 0) process.exit(v2.status);

  if (exportDir) {
    const png = join(resolve(exportDir), basename(mapPath).replace(/\.json$/i, '.png'));
    const exp = run(['export', 'image', mapPath, png]);
    console.log(exp.raw);
  }
}

console.log('\nok');
