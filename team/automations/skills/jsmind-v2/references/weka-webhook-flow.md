# How human feedback reaches cody (and where it stalls)

Pipeline: GitHub event → `team/automations/weka/github-webhook.py` (systemd unit `github-webhook.service`,
nginx in front from `nginx.conf`; it binds `127.0.0.1`, so there is no tunnel process to look for when
deliveries stop) → `hermes kanban` call → card → dispatcher spawns a worker.

**cody does not trust the card's text for feedback.** `SOUL.cody.md` step 5 makes it pull the PR history
itself (`gh pr diff`, `gh api .../reviews`, `gh api .../comments`, `gh pr view --comments`) at the start
of every run. So a new review's content never has to be pushed anywhere — judge every mechanism by
**whether a new run starts**, not by whether it carried text.

## The four card states

| card state | new human event arrives | does the work get picked up? |
|---|---|---|
| `ready` (waiting for a slot) | `_create_rework_card` finds the open card and appends a comment | yes — the worker reads the card at claim time |
| `running` (mid-work) | comment appended to the DB only | **no** — nothing polls comments mid-run; `kanban context` renders title/status/body and nothing else. It lands on the *next* run |
| `review` (PR open, waiting for a human) | comment appended only | **no** — `open_card_for` counts `review` as open, so no new card is created either. The card sits there |
| `done` / `archived` | `open_card_for` filters both out, so a **new** rework card is created | yes, a fresh run |

"cody went quiet after I left a review" therefore usually means the card was `running` or `review` — not
that nothing arrived. Check the board before suspecting the bridge.

## The lever for `review`: reopen-review

`hermes kanban reopen-review <id> --reason "…"` — `review` → `ready`/`todo`, restoring the implementer from
the `review_requested` event, so the next run re-reads GitHub and picks the feedback up. `request-changes`
is *not* it: that one needs a `running` card whose run was claimed from `review`.

The bridge does not do this automatically — its `existing` branch comments and returns without looking at
the status it already fetched. Making it reopen on `review` is a few lines plus a case in
`test_github_webhook.py`; decide two things first: one review carrying inline comments arrives as a
`pull_request_review` plus N `pull_request_review_comment` events (the first reopen wins, the rest fail
against a card that is no longer in `review`), and `ready`/`running` must stay comment-only.

## Writing into a live card

A comment on a `running` card is a note for the next run, not a delivery. Say that out loud when reporting
the correction, and put the same text on the PR too: the PR copy is what the next run reads while pulling
history, and it leaves a public record the reviewer can see. Then name the follow-up — if the card lands in
`review` with the feedback still unread, `reopen-review` is what applies it.

## When the event never arrived

The diagnosis (journal via `_PID=`, absence of a log line as evidence, the `pull_request_review` vs
`pull_request_review_comment` split, no-quota answer, manual replay with `hermes kanban create`) lives in
the class-level skill **`hermes-kanban-worker-triage` → "Human feedback that never arrives"**. Read that
first. Two things here are repo-specific: the subscription is a settings-page click needing
`admin:repo_hook` (the `gh` token here has none), and a replay card must quote the missed review body
verbatim — a review body routinely overturns a decision an earlier card implemented, so name the
conflict in the card instead of leaving cody to guess which version wins.
