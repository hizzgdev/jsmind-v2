#!/usr/bin/env node
/**
 * Generate a jsMind 2.x map from a docs outline JSON, then validate and export.
 *
 * Usage:
 *   node generate-map.mjs <outline.json> <out-map.json> [out.png] [out.html]
 *
 * Requires: Node.js 22.12+, jsmind 2.x on PATH (or set JSMIND_BIN to the binary)
 * For PNG export: a Chromium browser (set CHROME_PATH if needed)
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const jsmind = process.env.JSMIND_BIN?.split(/\s+/).filter(Boolean) ?? ['npx', 'jsmind@2'];

function run(args, { expectJson = false } = {}) {
  const full = [...jsmind, ...args, ...(expectJson ? ['--json'] : [])];
  const result = spawnSync(full[0], full.slice(1), {
    encoding: 'utf8',
    env: process.env,
  });
  if (result.status !== 0) {
    const err = (result.stderr || result.stdout || '').trim();
    throw new Error(`jsmind ${args.join(' ')} failed (exit ${result.status}): ${err}`);
  }
  const out = (result.stdout || '').trim();
  if (expectJson) {
    return JSON.parse(out);
  }
  return out;
}

function usage() {
  console.error('Usage: node generate-map.mjs <outline.json> <out-map.json> [out.png] [out.html]');
  process.exit(2);
}

const [outlinePath, outMap, outPng, outHtml] = process.argv.slice(2);
if (!outlinePath || !outMap) usage();

const outline = JSON.parse(readFileSync(outlinePath, 'utf8'));
if (!outline.title || !Array.isArray(outline.sections)) {
  throw new Error('outline must have { title, sections[] }');
}

const mapPath = resolve(outMap);

const created = run(
  ['create', mapPath, '--title', outline.title, '--force', '--author', 'docs-outline-script'],
  { expectJson: true },
);
const rootId = created.rootNodeId || 'root';

run(['mind', 'set-style', mapPath, '--default-tone', 'primary']);

for (const section of outline.sections) {
  const addArgs = [
    'mind', 'add-child', mapPath,
    '--parent-id', rootId,
    '--text', section.name,
  ];
  if (section.side === 'left' || section.side === 'right') {
    addArgs.push('--side', section.side);
  }
  const added = run(addArgs, { expectJson: true });
  const sectionId = added.id;
  if (!sectionId) {
    throw new Error(`add-child did not return id for section ${section.name}: ${JSON.stringify(added)}`);
  }

  if (section.tone) {
    run(['node', 'set-style', mapPath, '--node-id', sectionId, '--tone', section.tone]);
  }

  for (const page of section.pages || []) {
    run(['mind', 'add-child', mapPath, '--parent-id', sectionId, '--text', page]);
  }
}

console.log(run(['validate', mapPath]));

if (outPng) {
  console.log(run(['export', 'image', mapPath, resolve(outPng)]));
}

if (outHtml) {
  const htmlOut = run(['export', 'html', mapPath, resolve(outHtml)]);
  console.log(htmlOut || `wrote ${resolve(outHtml)}`);
}

console.log(`ok: ${mapPath}`);
