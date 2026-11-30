# Issue shape that gets accepted by weka/cody

`cody` implements from the issue body alone: it reads the body, then pulls the PR/issue history from
GitHub. An issue that leaves a decision open comes back as a PR that picked the other branch, so the body
IS the spec. This is the section order that has survived review repeatedly.

## Order

1. **One-line goal**, in terms of the published artifact (not the file to edit).
2. **Measured current state**, with `file:line` for every place the fact lives. Line numbers come from a
   fresh `git fetch && git reset --hard origin/master` — they are the reader's map and they must be real.
   If the number matters (how many lines reference a URL, how many comment blocks), state the command
   that produced it and the method, because a plausible-looking count is worse than no count.
3. **What to change**, file by file. Quote the new shape (a code block, a config snippet) instead of
   describing it.
4. **What NOT to do** — a named list. This is the section that keeps the PR small: "do not touch the
   content URLs", "do not add the guard test yet", "do not change CI". Without it cody does the adjacent
   work it can see and the diff stops being reviewable.
5. **Acceptance that can fail.** "Assemble twice, `diff -r` the two `_site` trees, must be empty" beats
   "looks right". When the deliverable is a page, name the resolved-URL assertion, not the attribute.
6. **Tests the change will break**, by line, with the instruction *change the assertion, do not delete
   it* — and say what property the old assertion was guarding. Hand-rolled source-text assertions
   (`includes("const BASE = ...")`) are the usual casualty.
7. **Commit type** when the change spans directories, so the title does not come back as `docs` for a
   production-path edit.

## Things that pay for themselves in the body

- **Facts already verified in source**, with the file:line and what they imply. Handing over a checked
  fact (`logoLink` does not go through `withBase`; `tsconfig` only includes `src/**` so no `.d.mts` is
  needed; eslint has no import-resolution rule) removes a whole class of wrong turns.
- **Ordering constraints** — "do not open this PR before #N lands, otherwise the origin gets written down
  twice". If the dependency is real, say it; if it is not, do not invent one.
- **Naming rules** for anything shared (`*_BASE` is a path, `*_URL` is absolute) so the reader does not
  re-derive them from the two existing files.
- **A pinned binary check** when the acceptance is a behaviour: the exact `curl -I` / `grep` that proves it.

## Do not

- Do not restate the codebase map; AGENTS.md already has it.
- Do not write "we could also…" alternatives. Pick one and put the alternative in the chat reply.
- Do not put narration of the investigation in the body ("first I grepped, then I noticed"). The body is
  the order, not the story.
- Do not paste error transcripts; distill to the rule.

## After opening it

The issue gets a `weka` label and an assignee; a kanban card appears. Check that the card exists before
walking away — an issue that never became a card looks identical to one that did, and only the card is
what the worker reads. See `references/weka-webhook-flow.md` for the event → card → worker path.
