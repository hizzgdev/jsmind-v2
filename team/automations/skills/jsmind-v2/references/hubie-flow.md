# The Hubie flow (grokbot side)

Depth for the `hubie` half of this repo. The always-on rules stay in SKILL.md; this file holds the roster,
the entry paths and the vocabulary, needed only when touching that process or reviewing its docs.

Hubie runs on the **grokbot** platform (the owner's external Grokbot setup), NOT on Hermes, and it is
documented in `team/automations/hubie/agent-team-collaboration.md` — read that before touching the
process; do not write a second copy of the conventions.

It is a separate flow from the Hermes weka one, not its successor: two flows on two platforms, so keep
their conventions apart and do not read one as the evolution of the other.

| Role | Name | Notes |
|---|---|---|
| Coordinator | Holt | Entry point and dispatcher |
| Project Manager | Mira | Writes issues, briefs Holt directly |
| Developer | Cody | Writes code, opens PRs, reports to Holt |
| Reviewer | Reed | Reviews PRs, reports to Holt only |
| Marketing | Moka | Not in the dev flow |

All bots share the GitHub account `zzgbot`; final review and merge are done by the owner as `hizzgdev`.
Bots never merge.

The team is self-contained — it runs its own loop and does not take orders from me. Do not assign issues
to `zzgbot`, do not add `hubie` to anything, and do not write PR comments meant as instructions to
Holt/Cody/Reed. If I need work done in this repo, I do it myself via PR or talk to the owner directly.

`hubie` declares **ownership**, not a trigger: the owner has handed that item to the team. An item
without it is deliberately not the team's, so nothing happens — the intended outcome, not a missed
switch. That reading comes from the retired label-as-trigger bots below; do not transfer it to `hubie`.

**Read this document in its own vocabulary first.** It defines its own terms (归属 / 开工信号 / 回声):
"silently do nothing when the label is absent" is intended behaviour, not a defect waiting to be
repaired. Reviewing it through a trigger-and-retry lens produces invented problems — missing echoes,
watchdogs, CI gates — that the owner will reject. Same for the roster: `Hubie` is the team name, `Holt`
the coordinator; they are not two generations of staff.

Entry paths Holt acts on: an issue assigned to `zzgbot` that carries `hubie`, an internal brief from
Mira, or a comment by `hizzgdev` on a `zzgbot` PR. Sub-bots never hear the name `hizzgdev` — that
separation is deliberate, so do not mention the owner to a developer or reviewer agent.

The old label-driven trio (**Gobe** developer / **Bobo** reviewer / **Cleo** cleanup, `gobe:request`,
`bobo:approve`, …) is retired: labels used to *be* the trigger. Its instructions are archived under
`team/automations/bots/legacy/` and marked do-not-use; the labels still exist on GitHub, so do not
mistake them for the current process.
