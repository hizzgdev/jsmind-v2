# CLI options and node ids: what is true, and what the page may claim

## `--output` is a global option, and it should not be

- `src/cli/options.ts` lists `output` in `GLOBAL_OPTIONS`, with a comment defending it ("it names the file the command writes").
- The only reader is the mutation pipeline: `src/cli/mutate.ts`, `const target = options.output ?? file;` — so `mind *` and `node *` honour it.
- `create` writes to its positional and ignores the flag. `export` has its own `options.output`, built from its positional, which is a different field. `validate` and `context` write nothing.
- Consequence on every other command: accepted, silently ignored, and `--strict` cannot catch it because the option is known. An unknown flag would warn; this one hides.
- Agreed direction: keep `--output` on the write commands only. Elsewhere it should degrade to an unknown option (warn, ignore, error under `--strict`). `--dry-run` and `--backup` share the same defect. Owner paused on this; no issue existed as of the review.

## `create` does not support `--json`

`jsmind create x.json --title T --json` still prints `created x.json`. Any "return the root id" work needs to decide the structured shape first, since `--json` is currently a no-op there.

## The root node id is data, not a constant

- Loading a document takes it from the file: `src/serialization/json.ts`, `new JmMind(data.meta, { rootNodeId: data.root })`.
- `root` is only the default (`src/common/option.ts`, `rootNodeId: 'root'`), which is why `create` happens to produce it.
- `validate` requires `"root"` to be a non-empty string pointing at an existing node; it never requires the literal `root`.
- So never write "the root node id is `root`" in the skill or help text. The honest instruction: use the id the command hands back (`create` once it returns one, otherwise `context`), and never assume the name.

## Reply shapes the page relies on

`add-child` leads with the new id (`added jm-xxxx under <parent>`); that is the model to copy when `create` starts returning the root id.
