#!/usr/bin/env node
/**
 * Confirm `npm pack` would ship only the 16 published dist files plus
 * package.json, LICENSE, README.md, and README.zh.md.
 * npm always includes both README files even though `files` lists only dist/.
 */
import { execFileSync } from "node:child_process";

const expected = new Set([
    "package.json",
    "README.md",
    "README.zh.md",
    "LICENSE",
    "dist/cli.js",
    "dist/cli.js.map",
    "dist/jsmind.js",
    "dist/jsmind.js.map",
    "dist/jsmind.cjs",
    "dist/jsmind.cjs.map",
    "dist/jsmind.umd.js",
    "dist/jsmind.umd.js.map",
    "dist/jsmind.d.ts",
    "dist/jsmind.interact.js",
    "dist/jsmind.interact.js.map",
    "dist/jsmind.interact.cjs",
    "dist/jsmind.interact.cjs.map",
    "dist/jsmind.interact.umd.js",
    "dist/jsmind.interact.umd.js.map",
    "dist/jsmind.interact.d.ts",
    "dist/artifact.html",
]);

const raw = execFileSync("npm", ["pack", "--dry-run", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
});

let parsed;
try {
    parsed = JSON.parse(raw);
} catch {
    const start = raw.indexOf("[");
    const end = raw.lastIndexOf("]");
    if (start === -1 || end === -1 || end < start) {
        console.error("Could not parse npm pack --json output:");
        console.error(raw);
        process.exit(1);
    }
    parsed = JSON.parse(raw.slice(start, end + 1));
}

// npm 11 prints an array of pack entries; npm 12 prints one entry per package
// keyed by package name. Take the first entry in either shape.
const entries = Array.isArray(parsed) ? parsed : Object.values(parsed ?? {});
const entry = entries[0];

// An unreadable file list is a different failure from a wrong one: stop with
// npm's own output instead of reporting every expected path as missing.
if (!Array.isArray(entry?.files) || entry.files.length === 0) {
    console.error("Could not read the file list from npm pack --json:");
    console.error(raw);
    process.exit(1);
}

const files = entry.files.map((file) => {
    const path = typeof file === "string" ? file : file.path;
    return path.replace(/^package\//, "");
});

const actual = new Set(files);
const missing = [...expected].filter((path) => !actual.has(path)).sort();
const unexpected = [...actual].filter((path) => !expected.has(path)).sort();

if (missing.length || unexpected.length) {
    console.error("npm pack contents do not match the allowed file set.");
    if (missing.length) {
        console.error("Missing:");
        for (const path of missing) {
            console.error(`  ${path}`);
        }
    }
    if (unexpected.length) {
        console.error("Unexpected:");
        for (const path of unexpected) {
            console.error(`  ${path}`);
        }
    }
    process.exit(1);
}

console.log("npm pack contents are as expected:");
for (const path of [...actual].sort()) {
    console.log(`  ${path}`);
}
