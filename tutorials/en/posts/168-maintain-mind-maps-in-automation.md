---
title: Maintain mind maps in automation
id: 168
date: "2026-12-08"
tags:
  - How-to
---

# Maintain mind maps in automation

> Applies to jsMind 2.x (currently a preview; details may change between releases).

The maps already live in the repository. Re-validating by hand, changing the default tone, and re-exporting PNGs after every edit is easy to skip. Put those steps in CI or a scheduled job: fail the run when validation fails, keep a backup when you write, and refresh the pictures when the maps change. This page gives one **readable, adaptable** automation example — not a tutorial on CI platforms themselves.

If you still need to generate a new map from structured data, see [Generate a mind map from existing data with a script](./167-generate-mind-map-from-data) first. This page assumes the `.json` files are already in the repo.

The walkthrough uses a “Docs site overview” map: validate on pull requests; on the default branch, unify the document default tone, mark one maintain tip, and re-export a PNG. Your paths and names can differ.

This page does **not** cover relation edges.

<script setup>
import beforeMap from '../../assets/168-before.en.json?url'
import afterMap from '../../assets/168-after.en.json?url'
import maintainScript from '../../assets/168-maintain-maps.mjs?url'
import workflowFragment from '../../assets/168-github-actions.fragment.yml?url'
</script>

![Docs site overview before automation](../../assets/168-before.en.png)

## What you will make

1. Check maps in the repo with `validate`, and use the exit codes
2. Preview document-level edits with `--dry-run`, then write safely with `--backup`
3. Update style by rule (and one node highlight), validate again
4. Export a fresh PNG
5. Wire the steps into a GitHub Actions fragment

Companion files:

- Before: <a :href="beforeMap" download="site-overview.json">site-overview.json</a>
- After: <a :href="afterMap" download="site-overview-maintained.json">site-overview-maintained.json</a>
- Maintain script: <a :href="maintainScript" download="maintain-maps.mjs">maintain-maps.mjs</a>
- Workflow fragment: <a :href="workflowFragment" download="maintain-mind-maps.yml">maintain-mind-maps.yml</a>

## What you need

- One or more jsMind 2.x maps already in the repository (official suffix: `.json`)
- Node.js 22.12.0 or later, and jsMind 2.x
- A Chromium-based browser in the environment that exports PNGs (CI images often install `chromium` and set `CHROME_PATH`)

```bash
npm i jsmind@2
```

The script calls `npx jsmind@2` by default; set `JSMIND_BIN` to override.

## Why put maintenance in automation

| Easy to miss by hand | Fixed in automation |
| --- | --- |
| Edit JSON, forget to validate | Run `validate` on every PR |
| README image drifts from the map | Re-export PNG after merge |
| Overwrite with no rollback | `--dry-run` first, `--backup` on write |
| Parse log text for success | Drive the job with exit codes |

This page does not design your whole release pipeline. It only shows how to embed the jsMind CLI in one job.

## Validate maps in the repository first

```bash
npx jsmind@2 validate site-overview.json
# site-overview.json: valid
echo $?
# 0
```

Exit codes that matter for scripts and CI:

| Code | Meaning | Typical source |
| --- | --- | --- |
| `0` | Success | `validate` passed; a write succeeded |
| `1` | Invalid data | `validate` failed; a write was rejected and rolled back |
| `2` | Usage error | Missing args, or an unknown option with `--strict` |
| `3` | IO / runtime error | Unreadable file, browser failed to start for export, … |

For `validate` alone: `0` valid, `1` invalid data, `3` cannot read the file.

Prefer `--strict` in scripts and agent flows: an unknown option becomes a usage error (exit `2`) instead of a stderr warning while the command continues — callers that only read stdout never see that warning.

```bash
npx jsmind@2 mind find site-overview.json --node-id root --sdie --strict
# Unknown option for "mind find": --sdie
# exit 2
```

## Preview with `--dry-run`, then write with `--backup` or `--output`

Write options apply only to commands that change a map file: `create`, and the writing `mind` / `node` subcommands. `validate`, `context`, and `export` reject them.

This example changes the document default tone from `default` to `primary`. Preview first:

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --dry-run
```

`--dry-run` prints the **document that would be written** and leaves the disk alone. When it looks right, write and keep a backup:

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --backup
# set style of site-overview.json: default-tone=primary
# also leaves site-overview.json.bak
```

To leave the input untouched, write somewhere else with `--output`:

```bash
npx jsmind@2 mind set-style site-overview.json --default-tone primary --output site-overview.next.json
```

Remember: `--output` is not for `create` / `export` — those take the output path as a positional argument.

## Update style or content by rule, then validate again

After the document default tone changes, you can locate a “maintain tip” node with `context --highlight` and give it a `warning` tone so it stands out on the overview:

```bash
npx jsmind@2 context site-overview.json --highlight "Unify default tone" --json
# read the id from highlighted, then:

npx jsmind@2 node set-style site-overview.json --node-id <id> --tone warning
npx jsmind@2 validate site-overview.json
```

The companion script packs “validate → dry-run → (optional) write+backup → highlight → validate → export” into one entry point:

```bash
# PR check: validate + dry-run only, no writes
node maintain-maps.mjs site-overview.json

# After merge: write for real and export PNG
export HIGHLIGHT_TEXT="Unify default tone"
export CHROME_PATH=/usr/bin/google-chrome   # adjust in CI
node maintain-maps.mjs --apply --export-dir exports site-overview.json
```

Environment variables:

| Variable | Role |
| --- | --- |
| `JSMIND_BIN` | CLI invocation (default `npx jsmind@2`) |
| `DEFAULT_TONE` | Document default tone to apply (default `primary`) |
| `HIGHLIGHT_TEXT` | Optional; highlight by label and set `warning` |
| `CHROME_PATH` | Browser path for PNG export |

The script forwards the CLI exit code to the caller so CI can rely on it.

![Docs site overview after automation](../../assets/168-after.en.png)

Before / after:

- <a :href="beforeMap" download="site-overview.json">site-overview.json</a>
- <a :href="afterMap" download="site-overview-maintained.json">site-overview-maintained.json</a>

## Export a fresh image

```bash
npx jsmind@2 export image site-overview.json site-overview.png
```

Use `export html` when you need an offline page (no browser to write). Export failures are often a missing Chromium — install a browser in the CI image and set `CHROME_PATH`.

Whether you upload the PNG as an artifact or commit it back into docs is your repo’s convention. This page only requires a successful export.

## Wire the steps in CI

The file below is a **fragment**, not an org-wide CI course. Pull requests only validate; `main` runs `--apply` and uploads PNG artifacts.

Download: <a :href="workflowFragment" download="maintain-mind-maps.yml">maintain-mind-maps.yml</a>

The shape:

```yaml
jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - run: npm i jsmind@2
      - name: Validate maps (no writes)
        env:
          JSMIND_BIN: npx jsmind@2
        run: node tutorials/assets/168-maintain-maps.mjs docs/maps/*.json

  restyle-and-export:
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    needs: validate
    runs-on: ubuntu-latest
    steps:
      # …install Node, jsmind, Chromium…
      - name: Apply default tone, backup, re-export PNG
        env:
          JSMIND_BIN: npx jsmind@2
          CHROME_PATH: /usr/bin/chromium-browser
          DEFAULT_TONE: primary
          HIGHLIGHT_TEXT: Unify default tone
        run: |
          node tutorials/assets/168-maintain-maps.mjs \
            --apply \
            --export-dir docs/maps/exports \
            docs/maps/*.json
```

Swap `docs/maps/`, highlight text, and the browser path for your repository. You do not need a full docs-site generator for these two commands.

## What to read next

Next: [Embed a read-only mind map in a web page](./169-embed-readonly-mind-map)


- [Generate a mind map from existing data with a script](./167-generate-mind-map-from-data) — build a new map from structured data (this page maintains existing files)
- [Hand a mind map to someone else](./164-hand-a-mind-map-to-someone-else) — when to hand over PNG / HTML / `.json`
- [Build your first mind map with the jsMind Skill](./161-first-mind-map-with-skill) — starting point for the CLI and skill
- <a href="../../../docs/en/guide/cli.html">CLI</a> — exit codes, write options, `validate`, `mind set-style`, `export`
- <a href="../../../playground.html">Playground</a> — open the before/after `.json` files
