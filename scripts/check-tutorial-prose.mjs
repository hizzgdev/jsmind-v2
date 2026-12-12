// Fails when a published tutorial names another tutorial by its number.
//
// The numbers are an author-side coordinate: they live in file names, asset
// names and team/development/tutorials-catalog.md. A reader should never see
// them, so the prose may only cross-reference a tutorial by its title
// (`[Hand a mind map to someone else](./164-...)`).
//
// Run from the repo root: node scripts/check-tutorial-prose.mjs

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// A bare 16x/17x that is not part of a path, an identifier or a longer number.
const TUTORIAL_NUMBER = /(?<![\w/.-])1[6-9]\d(?![\w/-])/;

let hits = 0;

for (const lang of ['zh', 'en']) {
    const dir = join('tutorials', lang, 'posts');
    for (const name of readdirSync(dir).sort()) {
        if (!name.endsWith('.md')) continue;
        const file = join(dir, name);
        let frontMatterDelimiters = 0;
        readFileSync(file, 'utf8')
            .split('\n')
            .forEach((line, index) => {
                if (line.trim() === '---' && frontMatterDelimiters < 2) {
                    frontMatterDelimiters += 1;
                    return;
                }
                // Frontmatter holds `id:` and the imports hold asset names;
                // both are author-side and never rendered.
                if (frontMatterDelimiters === 1 || line.startsWith('import ')) return;
                const prose = line
                    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
                    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
                    .replace(/`[^`]*`/g, '')
                    .replace(/\S*assets\/\S*/g, '')
                    .replace(/\d+(\.\d+)? KB/g, '');
                // Links keep their text above, so `[162](./162-...)` is a hit:
                // a number used as link text is the same defect as a bare one.
                if (TUTORIAL_NUMBER.test(prose)) {
                    hits += 1;
                    console.log(`${file}:${index + 1}`);
                }
            });
    }
}

console.log(`${hits} 处`);
process.exit(hits === 0 ? 0 : 1);
