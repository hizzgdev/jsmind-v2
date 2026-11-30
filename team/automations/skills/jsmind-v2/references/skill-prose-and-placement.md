# Writing the shipped jsmind skill: prose and placement

The skill text gets reviewed line by line, and the review has come back on formatting twice. These are the
conventions to write to on the first attempt.

## Version

- The skill's `version` stays on the CLI's major line: it starts at the CLI version it was written against
  and moves within that major. A large rewrite is not a new major — `2.x` only.
- A `3.x` value slips past CI, which is why the rule has to be remembered: `scripts/check-version-refs.mjs`
  matches only `2.x.y` literals (so a 3.x number is never scanned), and `scripts/check-skill-meta.mjs`
  validates `metadata.jsmind.cli` against `package.json` but never compares `version` itself.

## Layout

- One paragraph per line, one bullet per line. No hard wrapping at 80 or 100 columns: the reader reflows,
  nobody wants to rejoin lines. Only frontmatter, headings, tables and code fences keep their own line
  structure.
- The frontmatter `description` is a single line, not a `>-` folded block broken by hand.
- Do not defend a formatting choice by pointing at a skill in another directory — the comparison only
  holds between files that live under the same directory and rules.

## Language

- The shipped skill is English throughout, sample trees and labels included (`Solar system`, `Earth`,
  `Moon`). Chinese belongs in the internal simulation file, not here.

## Content

- Document what the CLI does today. A command or flag whose feature is unfinished stays out of both the
  action table and the command list — the same rule as the CLI help (see `cli-agent-surface.md`).
- Name which command owns what: structure goes to `mind`, one node's own fields to `node`, and `create` /
  `validate` / `export` / `context` sit at the top level. Without it an agent reads `--help` only to learn
  that `add-child` is not under `node`.
- A trap that silently changes an answer belongs in the body, not left to `--help`. `context` prints two
  levels and stops, `--json` obeys the same limit, and nothing warns when the tree was cut — a missing
  grandchild then reads as missing data.

## Where an internal skill file may live

- `<skills root>/<name>/SKILL.md` — the directory name is the skill name and `SKILL.md` sits one level under
  the root. Nothing else installs as a skill.
- This repo's root for internal agent skills is `team/automations/skills/`, beside `jsmind-review` and
  `weka-deploy`.
- Not `skills/`: `scripts/assemble-site.ts` copies that directory wholesale into `_site/skills`, so a file
  left there is published.
- Not `__tests__/`: `npm test` collects only `*.test.ts` below it (`__tests__/!(ui)/**/*.test.ts`), so a
  manual harness sits in a directory labelled for automated tests and never runs.
- `team/` is the shelf for internal material generally: outside the npm package, outside the site build,
  and unlinked from the product README.
