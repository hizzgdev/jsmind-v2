#!/usr/bin/env node
/**
 * Refuses to run the UI suite on a developer machine.
 *
 * A green `test:ui` here proves less than it looks: the suite drives a browser
 * against `dist/`, so it can be green on a bundle that no longer matches `src/`,
 * and the browser this host finds is not the one CI finds either. Geometry
 * assertions are sensitive to that difference, and a disagreement between the
 * two then reads as "the test is wrong" for hours. CI is the machine that
 * decides; this gate makes that unavoidable instead of a note in a document,
 * because the reader who would skip the document is the one who runs the
 * command.
 *
 * The gate sits in `package.json` as `pretest:ui`, so it runs for
 * `npm run test:ui` only — invoking the test runner directly with the ui glob
 * bypasses it, and so does anything that spawns the runner itself. It is a
 * reminder at the front door, not a sandbox.
 *
 * Allowed when `GITHUB_ACTIONS` is set (that is CI) or when the caller says
 * `ALLOW_LOCAL_UI_TESTS=1`, which the refusal message tells them how to use.
 */

const allowed = Boolean(process.env.GITHUB_ACTIONS) || process.env.ALLOW_LOCAL_UI_TESTS === '1';

if (allowed) {
    process.exit(0);
}

console.error(`UI tests do not run on this host.

They need a browser and a \`dist/\` build, and this machine is not the one that
decides - a green here can be a green on a stale bundle. CI runs them.

To reproduce a flake locally anyway:
    ALLOW_LOCAL_UI_TESTS=1 npm run build && ALLOW_LOCAL_UI_TESTS=1 npm run test:ui`);
process.exit(1);
