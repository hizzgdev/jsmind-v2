# Sweeping merged PRs for deferred work

Use when the owner asks what was left undone across a run of merges ("里面都留了一些没有处理的事情，
列举一下"). The deliverable is a graded list plus a recommendation, not a transcript of PR bodies.

## 1. Refresh before reading anything

```bash
git fetch -q origin master && git reset --hard -q origin/master
```

Half this audit is "does the tree say what the PR body claims". Against a stale checkout the answer is no
for every claim, and the audit reports landed work as missing. Merges keep arriving while the sweep runs,
so refresh once more before the final report if the sweep took a while.

## 2. Machine pass over the bodies

```bash
gh pr list --repo hizzgdev/jsmind-v2 --state merged --limit 12 \
  --json number,title,mergedAt --jq '.[] | "#\(.number) \(.mergedAt[0:16]) \(.title)"'

for n in <numbers>; do
  gh pr view $n --repo hizzgdev/jsmind-v2 --json body --jq .body \
    | grep -inE "out of scope|not in (this|scope)|follow-?up|defer|TODO|later|先不|后续|不在(本|这次)|遗留|已知(限制|问题)"
done
```

A marker hit is a lead, not a finding. Then print the whole section it sits in: an AWS-style deferral here
is usually a heading whose body is the real content, and the grep only tells you the heading exists.

## 3. Structural pass — the headings carry the answer

The weka workers write Chinese PR bodies with a fixed set of tail sections. Read these in full, per PR:

```bash
gh pr view $n --repo hizzgdev/jsmind-v2 --json body --jq .body \
  | awk '/^#{2,4} (范围|遗留|没做的|说明|已知限制|取舍|待定)/{p=1;print;next} /^#{2,4} /{p=0} p'
```

- `## 范围` / `## 没做的` — deliberate scope-outs. Most are product decisions, not debt.
- `## 遗留` / `## 已知限制` — the real leftovers, sometimes with the fix already named.
- `## 说明` — reconcilations with a rebase; usually nothing to do.
- A one-off heading ("一个仍待定的点：…") is where the worker asked the owner a question. It merged, so
  the question is answered by acceptance — treat it as "keep this wording until the next release".

## 4. Second source: the requirements file

`docs/requirements/v2-cli.md` §8 未定项 is a table of decisions. `~~struck through~~` rows are settled;
plain rows are genuinely open and belong in the report as "仍待定", not as debt. Same for any
`design/*.md` with an open-questions section.

## 5. Third source: code comments (usually empty)

```bash
grep -rn "TODO\|FIXME\|XXX" src/ docs/ skills/ --include=*.ts --include=*.md
```

This repo records leftovers in prose, not in `TODO:` comments, so an empty result is expected — do not
read the absence as "nothing was deferred".

## 6. Verify every candidate before reporting it

This is the step that decides whether the report is worth anything. A leftover named by PR N is routinely
closed by PR N+1..N+3, and the body of N keeps claiming it. For each candidate:

```bash
git log -3 --format='%h %s' -- <file>     # did a later PR touch the file the leftover lives in?
sed -n '<range>p' <file>                  # does the current text still say that?
```

Getting this wrong in the direction of "still broken" is the costly mistake: it asks the owner to
schedule work that is already done, and the next look shows the report was stale.

## 7. Grade the list, then recommend a batch

Report in four buckets, in this order, and keep each item to two lines:

1. **Now** — cheap, and the artefact currently lies (a test that cannot fail, a doc that contradicts the
   code). These earn a recommendation, not just a mention.
2. **Wait** — blocked on a release or on the next natural touch of the same file.
3. **Deliberate** — a scope-out that is a product decision (§8 rows, missing write commands for fields
   nobody has asked for). Say "not debt" so it does not get scheduled.
4. **Closed** — already fixed by a later PR; name the PR that fixed it, so the owner does not re-open it.

End with the shape of the fix, not a menu: "1 and 2 are one card, one PR — a dozen lines". A flat list of
ten items hands the sequencing back to the owner, which is the thing to avoid.

## 8. Filing it

One issue even when the parts touch different files, because the owner asked for those parts and the
"one card per layer" rule loses to an explicit scope. Title in English Conventional Commits, body in the input language, filed per `team/operations/writing-issues.md`, and a `## 不在本卡` section naming everything the
sweep found but deliberately excluded — that is what keeps the next sweep from re-reporting it.
