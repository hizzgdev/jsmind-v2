# Maintaining `skills/jsmind/SKILL.md`

How the page is laid out, what the CI checks enforce, and how to rewrite it without corrupting it. Facts about the repo (which scripts exist, which command list is expected) are cheaper to re-read than to recall — check them before asserting.

## Layout rules the owner asked for

- **One paragraph per line.** No manual wrapping at 80/100 columns. A bullet is one line; a prose paragraph is one line. Code blocks and tables keep their own line structure.
- **Frontmatter `description` is a single line.** Wrapping it across lines is a review finding, not a style choice.
- **Version always starts with `2`.** The page's version tracks the CLI it was written against (the `metadata.jsmind.cli` range is the precise claim); bumping to `3.x` reads as "written for a CLI 3.0" and is wrong even after a large rewrite. Content fixes are patch bumps.
- **Every action gets one recipe, not a catalogue.** If a section turns into a rule list the reader has to assemble, rewrite it as "to do X, run Y" with the decision points (which flag, which level) called out.

## Unwrapping a hand-wrapped file without breaking it

When converting wrapped prose to one-line paragraphs, three things go wrong, in this order of likelihood:

1. **YAML frontmatter gets joined.** Frontmatter keys are not Markdown paragraphs: they must stay one per line. Split the frontmatter off before the join pass and reattach it unchanged.
2. **Spaces appear inside Chinese words** (`文件权 限`, `污 染`). A continuation line is usually indented, so test the *stripped* first character; and join with **no space only when both sides are CJK**, otherwise keep one space (`先比一次 `md5sum`` needs it).
3. **Blank lines collapse or double.** Normalise to one blank line between blocks.

Verify by content, not by eye: strip all whitespace from the old and new file and compare, expecting equality except for the edits you meant to make. Then grep for the failure shape:

```bash
grep -n '[一-龥] [一-龥]' skills/jsmind/SKILL.md        # spaces inside Chinese words
grep -n '[，。；：、）]\s\+[一-龥]' skills/jsmind/SKILL.md  # space after full-width punctuation
```

## Checks to run before committing the page

- The skill-meta script validates frontmatter and that the page's command list matches what the CLI actually offers. A command that does not exist, or one missing from the list, fails here.
- The EOF-newline script fails a file without a trailing newline.
- The version-reference script only matches `2.x.y`-shaped literals, and does not scan `team/` at all. It is therefore **not** a guard on the page's own `version:` field — that rule is enforced by review, so bump it deliberately.

## Editing the page from an agent session

- The library copy of the `jsmind-v2` skill can be too large for the skill-management tool to rewrite; editing the repo file with the file tools is the normal path.
- `write_file` refuses to overwrite a file the session has not read. Read it first, then write the whole page — partial rewrites of a restructured page are how contradictory sections survive.
- Keep the command list and the sections that describe the same behaviour consistent in one pass: deleting a command means deleting the places that promise it, not just its row in the table.
