import typescript from '@rollup/plugin-typescript';
import terser from '@rollup/plugin-terser';
import dts from 'rollup-plugin-dts';

const banner = `/**
 * @license BSD-3-Clause
 * @copyright 2014-2026 hizzgdev@163.com
 *
 * Project Home:
 *   https://github.com/hizzgdev/jsmind-v2/
 */`;

/**
 * Maps must carry the TypeScript itself. `src/` is not published, so a map
 * that only points at `../src/...` is useless once the package is installed.
 */
const typescriptPlugin = () => typescript({
    tsconfig: './tsconfig.json',
    declaration: false,
    declarationMap: false,
    sourceMap: true,
    inlineSources: true,
});

/**
 * Minify published JS bundles. Rollup prepends `output.banner` before this
 * plugin (and keeps a leading shebang on the CLI). Only the official
 * BSD-3-Clause header is kept; other comments — including file-level
 * `@license` blocks from individual sources — are stripped so they do not
 * remain mid-bundle. Source maps stay on via `output.sourcemap`; the plugin
 * chains them, and TypeScript sources remain inlined by the typescript plugin.
 */
const minifyPlugin = () => terser({
    format: {
        comments: (_node, comment) => /@license\s+BSD-3-Clause/.test(comment.value),
    },
});

const jsPlugins = [typescriptPlugin(), minifyPlugin()];

export default [
    // ESM entry. package.json is "type": "module", so this `.js` file is what
    // `import` and `<script type="module">` load. A UMD wrapper cannot be this
    // file: Node would parse it as ESM and the `module.exports` branch would
    // never run.
    {
        input: 'src/application/jsmind.ts',
        output: {
            file: 'dist/jsmind.js',
            format: 'es',
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    // CJS entry. `.cjs` stays CommonJS even when the package is `"type":
    // "module"`, so `require('jsmind')` receives the library on every supported
    // Node, not only where require() of an ES module happens to be enabled.
    // `exports: 'default'` makes that value the class itself, not `{ default }`.
    {
        input: 'src/application/jsmind.ts',
        output: {
            file: 'dist/jsmind.cjs',
            format: 'cjs',
            exports: 'default',
            esModule: false,
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    // Classic `<script src>` entry. `jsmind.js` is ESM, so a script tag without
    // `type="module"` throws on `export`. This file has no import or export;
    // the wrapper assigns `jsMind` on the page, which is what v1 pages load.
    {
        input: 'src/application/jsmind.ts',
        output: {
            file: 'dist/jsmind.umd.js',
            format: 'umd',
            name: 'jsMind',
            exports: 'default',
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    // CLI bundle for Node — must not pull in the renderer, which needs a DOM.
    // Stays ESM, beside the library bundles, so it can read `jsmind.js` via
    // `__dirname` / `import.meta.url`.
    {
        input: 'src/cli/index.ts',
        output: {
            file: 'dist/cli.js',
            format: 'es',
            banner: banner,
            sourcemap: true,
        },
        external: [/^node:/],
        plugins: jsPlugins,
    },
    // Optional interact module: a separate entry so the core bundles stay
    // free of DOM listeners. UMD extends `jsMind.interact` and must be loaded
    // after the core UMD.
    {
        input: 'src/interact/index.ts',
        output: {
            file: 'dist/jsmind.interact.js',
            format: 'es',
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    {
        input: 'src/interact/index.ts',
        output: {
            file: 'dist/jsmind.interact.cjs',
            format: 'cjs',
            exports: 'named',
            esModule: true,
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    {
        input: 'src/interact/index.ts',
        output: {
            file: 'dist/jsmind.interact.umd.js',
            format: 'umd',
            name: 'jsMind.interact',
            extend: true,
            exports: 'named',
            banner: banner,
            sourcemap: true,
        },
        plugins: jsPlugins,
    },
    // TypeScript declaration files
    {
        input: 'src/application/jsmind.ts',
        output: {
            file: 'dist/jsmind.d.ts',
            format: 'es',
            banner: banner,
        },
        plugins: [dts()],
    },
    {
        input: 'src/interact/index.ts',
        output: {
            file: 'dist/jsmind.interact.d.ts',
            format: 'es',
            banner: banner,
        },
        plugins: [dts()],
    },
];
