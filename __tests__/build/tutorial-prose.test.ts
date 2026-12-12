/**
 * @fileoverview `scripts/check-tutorial-prose.mjs` keeps tutorial numbers out
 * of the published prose.
 *
 * A number is an author-side coordinate — it lives in file names, asset names
 * and `team/development/tutorials-catalog.md`, never in what a reader sees — so
 * the check fails when a page cites one. Every failure mode of this check is
 * silent: a regex that is one character too greedy stops reporting, and the
 * build stays green while the numbers come back. That is why the boundaries are
 * pinned here rather than left to whoever edits the script next.
 *
 * The tests drive the script as a process against throwaway tutorial trees, one
 * shape per tree, and finish by running it against this repository, so a number
 * committed into a page fails the suite instead of waiting for review.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = join(ROOT, 'scripts/check-tutorial-prose.mjs');

describe('check-tutorial-prose', () => {
    it('reports a bare number with its file and line', () => {
        withTutorials({
            'tutorials/zh/posts/177-restyle-document-look.md': [
                '---',
                'id: 177',
                'title: 给整张导图换一套文档级外观',
                '---',
                '',
                '## 起手',
                '',
                '见 169 的做法。',
                '',
            ].join('\n'),
        }, dir => {
            const result = run(dir);
            assert.equal(result.status, 1, result.stdout);
            assert.match(result.stdout, /^tutorials\/zh\/posts\/177-restyle-document-look\.md:8$/m);
            // The `id:` in the frontmatter names the same tutorial and is not
            // what a reader sees, so it must not count as a hit.
            assert.match(result.stdout, /^1 处$/m);
        });
    });

    it('reports a number used as a pointer, not only a bare one', () => {
        // The two round-1 boundaries: the inline-code form was stripped whole,
        // so `` `169` `` passed; and a number kept as link text survived the
        // link rewrite. Both point a reader at one article by its number.
        const cases: Array<{ shape: string; text: string }> = [
            { shape: 'plain text', text: '见 169 的做法。' },
            { shape: 'inline code', text: '见 `169` 的做法。' },
            { shape: 'link text', text: '见 [169](./169-embed-readonly-mind-map)。' },
        ];
        for (const { shape, text } of cases) {
            withTutorials({ 'tutorials/zh/posts/probe.md': `# 起手\n\n${text}\n` }, dir => {
                const result = run(dir);
                assert.equal(result.status, 1, `${shape}: ${result.stdout}`);
                assert.match(result.stdout, /^tutorials\/zh\/posts\/probe\.md:3$/m, shape);
            });
        }
    });

    it('checks the English posts as well as the Chinese ones', () => {
        withTutorials({
            'tutorials/en/posts/166-style-beyond-tones.md': '# 起手\n\nSee 169 for the embed flags.\n',
        }, dir => {
            const result = run(dir);
            assert.equal(result.status, 1, result.stdout);
            assert.match(result.stdout, /^tutorials\/en\/posts\/166-style-beyond-tones\.md:3$/m);
        });
    });

    it('leaves the numbers that are not a pointer to a tutorial alone', () => {
        withTutorials({
            'tutorials/zh/posts/165-embed-readonly-mind-map.md': [
                '---',
                'id: 165',
                'title: 把导图只读嵌进网页',
                '---',
                '',
                'import shot from \'../../assets/165-embed.zh.png\'',
                '',
                '# 起手',
                '',
                '![嵌入后的样子](../../assets/165-embed.zh.png)',
                '',
                '见[把思维导图交给别人](./164-hand-a-mind-map-to-someone-else)。',
                '',
                '尺寸 2400x1600 (169.6KB)，也有 2400x1600 (169.6 KB)。行号 150 / 1690 / 1697。',
                '',
                '```',
                'jsmind mind find map.json --node-id 169',
                '```',
                '',
            ].join('\n'),
        }, dir => {
            const result = run(dir);
            assert.equal(result.status, 0, result.stdout);
            assert.match(result.stdout, /^0 处$/m);
        });
    });

    it('resumes scanning after a fenced block closes', () => {
        // Skipping a fence is a toggle, not "stop at the first backticks": a
        // reader types `--id 169` in a shell example, but the sentence after
        // the block is prose again and the number there is a citation.
        withTutorials({
            'tutorials/zh/posts/probe.md': ['# 起手', '', '```', '--id 169', '```', '', '见 169。', ''].join('\n'),
        }, dir => {
            const result = run(dir);
            assert.equal(result.status, 1, result.stdout);
            assert.match(result.stdout, /^tutorials\/zh\/posts\/probe\.md:7$/m);
            assert.doesNotMatch(result.stdout, /probe\.md:4/);
        });
    });

    it('this repository keeps tutorial numbers out of the prose', () => {
        const result = run(ROOT);
        assert.equal(result.status, 0, result.stdout);
        assert.match(result.stdout, /^0 处$/m);
    });
});

/**
 * Runs the check against a tutorial tree.
 *
 * @param cwd - Directory holding `tutorials/{zh,en}/posts/`.
 * @returns The completed process.
 */
function run(cwd: string) {
    return spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
}

/**
 * Writes a throwaway tutorial tree and hands it to the test body.
 *
 * @remarks
 * The script reads both language directories, so each tree starts with one
 * benign page per language; a fixture adds to or replaces those files.
 *
 * @param files - Paths relative to the tree root, mapped to their contents.
 * @param body - Receives the tree root.
 */
function withTutorials(files: Record<string, string>, body: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), 'tutorial-prose-'));
    try {
        const tree: Record<string, string> = {
            'tutorials/zh/posts/162-color-nodes-with-tones.md': '# 给指定节点上色\n',
            'tutorials/en/posts/162-color-nodes-with-tones.md': '# Color specific nodes\n',
            ...files,
        };
        for (const [name, text] of Object.entries(tree)) {
            const path = join(dir, name);
            mkdirSync(dirname(path), { recursive: true });
            writeFileSync(path, text);
        }
        body(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
