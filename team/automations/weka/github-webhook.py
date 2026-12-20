#!/usr/bin/env python3
"""Weka webhook bridge: GitHub events -> Kanban cards.

Listens on a configurable port and translates a small set of GitHub events into
`hermes kanban` calls, so a GitHub Issue opened with the team label starts a
Kanban task without any LLM round-trip in between.

Events handled:

- issues (opened / labeled with the groom label)          -> arm the settle sweep
- issues (opened / labeled / assigned)                    -> create an issue card
- pull_request_review (submitted by the human, not an
  approval, on a PR whose latest card is done)            -> create a rework card
- issue_comment (created by the human on such a PR)       -> create a rework card
- issue_comment (created by the human on a weka issue)    -> hand it to the
  groom (scout) conversation, to the implementation card, or explain on the
  issue why neither happened
- pull_request_review_comment (created by the human, same
  gate as a review)                                       -> create rework card
- pull_request (closed, merged=true)                      -> clean up worktree, strip labels,
  queue a groom (scout) card
- pull_request (closed, merged=false)                     -> clean up worktree, strip labels only
- issues (closed)                                         -> strip leftover labels

When a card is created, one detached `labels.py --reconcile --once --card <id>`
runs for it: the four flow labels are derived from the board, so this script no
longer adds or removes them by hand. It is spawned, not awaited — a slow handler
loses deliveries. See `labels.py` for the phase table.

Closing is the fallback that ends a label's life on the object. Both close
payloads carry the object's current `labels`, so the cleanup reads that list and
deletes only what is still there — no extra requests, and none of the 404s a
blind DELETE would produce for the labels that are normally absent.

Design contract (see README.md for the full version):

- GitHub is the source of truth. A card is only a trigger: it carries the object
  URL plus a snapshot of the event that created it, and nothing else is
  authoritative.
- The card key is the number of the object that created it, in the title:
  `#85: <title>` for issue cards, `#86: Rework — <title>` for PR cards.
- `weka-*` flow labels have no writer here: `labels.py` derives them from the
  board. The rework gate is the board too — a human event on a PR creates a card
  only when the newest card for that number is `done` (the AI has delivered), and
  only when no card is already open for the same number.
- A human event is never refused silently. Every path out of
  `_create_rework_card()` and `_deliver_issue_comment()` leaves something
  visible on GitHub: a card, a comment on the object's open card, or a comment
  on the object saying why neither happened.
- Capacity is the dispatcher's call (`max_in_progress`,
  `max_in_progress_per_profile`): a card waits in `ready` until a slot frees up.
  The webhook does not refuse work because another card happens to be running.
- There is no "waiting for a human" card state. The human gate lives on GitHub
  (a ready PR that is no longer under review), which is why a finished card
  simply ends.

Configuration is read from `config.json` next to this script. A committed
`config.example.json` documents every field; keep `config.json` out of git (it
holds the webhook secret and machine-specific paths). Pass a path as argv[1] to
override the default location.

Requires Python 3.10+ and the standard library only (plus `git`, and `gh` for
label cleanup and for the comments that make a refusal visible on the PR). Run
it from a pinned virtualenv — see README.md for the version policy and setup
command.
"""
import hashlib
import hmac
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CONFIG = os.path.join(HERE, "config.json")
# The script lives in <repo>/team/automations/weka/, so the repo is three up.
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))


# Card statuses that mean "an agent is (or should be) working on it now".
OPEN_STATUSES = ("todo", "ready", "running", "review", "blocked", "scheduled", "triage")
BUSY_STATUSES = ("running", "review")

# First line of every comment this script posts on GitHub. It is invisible in
# the rendered page and, more importantly, the comment handlers skip it: `gh`
# authenticates as the repository owner here, so without the marker weka would
# read its own explanation back as a human request and trigger itself.
TRACE_MARKER = "<!-- weka-webhook -->"

def parse_worktrees(listing: str) -> list[tuple[str, str | None]]:
    """`(path, branch)` for each block of `git worktree list --porcelain`."""
    worktrees: list[tuple[str, str | None]] = []
    for block in listing.split("\n\n"):
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if not lines or not lines[0].startswith("worktree "):
            continue
        path = lines[0][len("worktree "):]
        branch = None
        for line in lines[1:]:
            if line.startswith("branch refs/heads/"):
                branch = line[len("branch refs/heads/"):]
                break
        worktrees.append((path, branch))
    return worktrees


def load_config(path: str) -> dict:
    if not os.path.exists(path):
        sys.exit(
            f"config not found: {path}\n"
            "(copy config.example.json to config.json and fill in real values)"
        )
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _pr_ref(number: int) -> str:
    """One entry of a groom card's batch: nothing but ``pr/<n>``.

    The number, never the URL. `check_respawn_guard` reads any
    ``github.com/.../pull/<n>`` in a card's *comments* as "this card already
    opened a PR" and holds it for 24 h; a busy repository then keeps the one
    groom card from ever starting. ``pr/<n>`` says the same thing in nine
    characters and cannot freeze the card.

    No prose either: the comment carries the number and nothing else, so a
    worker parses one pattern and there is no sentence to drift out of date. The
    card body explains what the comments are for.
    """
    return f"pr/{number}"


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


class Weka:
    def __init__(self, config: dict):
        self.secret = (config.get("secret") or "").encode("utf-8")
        # systemd's PATH lacks ~/.local/bin; fall back to the standard install shim.
        self.hermes_bin = shutil.which("hermes") or os.path.expanduser("~/.local/bin/hermes")
        self.label = config["target_label"]
        # scout files follow-ups under this label and leaves `target_label`
        # off; a comment on such an issue is still weka's thread, so the
        # issue-comment gate must recognise both.
        self.groom_label = (config.get("groom_label") or "grooming").strip()
        self.assignee = config.get("assignee", "cody")
        self.human = config.get("human_login", "hizzgdev")
        # Assignee gate: an issue triggers the flow only when assigned to this
        # bot account, so strangers on the public repo cannot burn LLM budget.
        self.gate_login = config.get("bot_login", "zzgbot")
        self.board = config.get("kanban_board")
        # A board's DB sits at ~/.hermes/kanban/boards/<slug>/kanban.db — derive
        # it instead of asking users to hand-fill a path that follows naturally.
        self.kanban_db = self._board_db(self.board)
        # Groom (scout) target: a human comment on an issue assigned to the human
        # starts a conversation card somewhere else than the implementation
        # board. Both keys stay optional; the branch below is skipped with a
        # trace until the scout flow is deployed with its own board/profile.
        self.groom_board = (config.get("groom_board") or "").strip() or None
        self.groom_assignee = (config.get("groom_assignee") or "").strip() or None
        # weka is scoped to jsMind-V2: always work in a worktree of the project.
        self.create_args = ["--workspace", "worktree", "--project", "jsmind-v2"]
        # `owner/repo` for the gh API calls, looked up at most once per process.
        self._slug: str | None = None
        self._slug_known = False
        # systemd's PATH lacks ~/.local/bin: fall back to the install shim, same
        # story as hermes_bin. gh is flow-critical now — it carries the visible
        # traces — so it is resolved once and reused.
        local_gh = os.path.expanduser("~/.local/bin/gh")
        self.gh = shutil.which("gh") or (local_gh if os.path.exists(local_gh) else "")
        # settle: debounced sweep of the grooming queue. `settle_window` (seconds)
        # is the quiet period a burst of grooming issues must pass before one
        # sweep runs; the sweep's instruction source is SOUL.settle.md, next to
        # this script, so nothing else needs installing on a fresh host.
        self.settle_window = int(config.get("settle_window_seconds") or 600)
        self._settle_timer: threading.Timer | None = None

    # ---- hermes CLI helpers -------------------------------------------------

    def kanban(self, *args, board: str | None = None) -> bool:
        """Run one `hermes kanban` command, against this flow's board by default.

        `board` overrides the target for a single call: the groom card lives on
        its own board, and everything else must keep addressing `kanban_board`.
        """
        cmd = [self.hermes_bin, "kanban"]
        target = self.board if board is None else board
        if target:
            cmd += ["--board", target]
        cmd += list(args)
        result = subprocess.run(cmd, capture_output=True, text=True)
        if result.returncode != 0:
            print(f"[ERROR] {' '.join(cmd)}: {result.stderr.strip()}", file=sys.stderr)
            return False
        print(f"[OK] {' '.join(cmd)}")
        return True

    # ---- board lookups ------------------------------------------------------

    def _board_db(self, board: str | None) -> str:
        """Path of `board`'s kanban.db; None (or this flow's board) is its own."""
        if board is None or board == self.board:
            return (
                os.path.expanduser(f"~/.hermes/kanban/boards/{self.board}/kanban.db")
                if self.board
                else os.path.expanduser("~/.hermes/kanban.db")
            )
        return os.path.expanduser(f"~/.hermes/kanban/boards/{board}/kanban.db")

    def _query(self, sql: str, params: tuple, board: str | None = None) -> list[tuple]:
        db = sqlite3.connect(f"file:{self._board_db(board)}?mode=ro", uri=True)
        try:
            return db.execute(sql, params).fetchall()
        finally:
            db.close()

    def _owner_card(self, number: int | None, board: str | None, branch: str | None,
                    *, open_only: bool) -> tuple[str, str] | None:
        """`(task_id, status)` of the newest card that owns this PR, else None.

        Two keys, unioned and read newest-first:

        - the title prefix `#<number>:` — prefix-anchored so that a card
          mentioning `#86:` mid-title never shadows the card that owns the number;
        - `branch_name` equal to the PR's head ref.

        The second key is not decoration. Cards are titled with the **issue**
        number they were opened for (`#304: fix(weka)…`); the PR number only ever
        appears on a rework card (`#305: Rework — …`). A title-only lookup
        therefore answers None for the card that opened the PR, and on the live
        board it did: `latest_card_for(305)` returned None while PR #305's owner
        card was `running`. Every PR's *first* human rework request would have
        been refused as "this PR has no card", and only a PR that had already
        been reworked once could ever be reworked again.

        `branch` empty falls back to the title key alone — the old behaviour,
        and the right one when the payload and `gh` both cannot name a branch.
        """
        if number is None:
            return None
        clauses = ["title LIKE ?"]
        params: list = [f"#{number}:%"]
        if branch:
            clauses.append("branch_name = ?")
            params.append(branch)
        sql = f"SELECT id, status FROM tasks WHERE ({' OR '.join(clauses)})"
        if open_only:
            sql += " AND status NOT IN ('done', 'archived')"
        sql += " ORDER BY created_at DESC LIMIT 1"
        try:
            rows = self._query(sql, tuple(params), board=board)
        except Exception as exc:
            what = "card" if open_only else "latest card"
            print(f"[WARN] {what} lookup failed for #{number}: {exc}", file=sys.stderr)
            return None
        return (rows[0][0], rows[0][1]) if rows else None

    def open_card_for(self, number: int | None, board: str | None = None,
                      branch: str | None = None) -> tuple[str, str] | None:
        """`(task_id, status)` of the open card that owns this number, else None.

        `board` selects the board to search; None is this flow's own, so every
        existing caller keeps looking exactly where it did. The groom card lives
        on its own board, and a number can be open there as well.
        """
        return self._owner_card(number, board, branch, open_only=True)

    def latest_card_for(self, number: int | None, board: str | None = None,
                        branch: str | None = None) -> tuple[str, str] | None:
        """`(task_id, status)` of the newest card that owns this number, any state.

        The rework gate reads this instead of a label. Board order is the truth:
        the newest owning card is the one that most recently represented the PR,
        so its status says whether the AI has delivered (`done`), is still
        working (`running`/`review`/`ready`, which `open_card_for` has already
        absorbed), or gave up on it (`archived`).
        """
        return self._owner_card(number, board, branch, open_only=False)

    def pr_head_ref(self, number: int | None, pr: dict) -> str:
        """A PR's head branch, from the payload or one `gh api` read.

        `pull_request.*` payloads carry `head.ref`. An `issue_comment` on a PR
        carries the plain **issue** object instead — no `head` — and the gate
        needs the branch to find the card that opened the PR (cards are titled
        with the issue number). Best effort throughout: no branch just means the
        title key is the only one.
        """
        ref = ((pr.get("head") or {}).get("ref")) or ""
        if ref or number is None:
            return ref
        slug = self.repo_slug()
        if slug is None or not self.gh:
            return ""
        rc, out = self._run([
            self.gh, "api", f"repos/{slug}/pulls/{number}", "-q", ".head.ref",
        ])
        if rc != 0:
            print(f"[WARN] cannot read the head ref of PR #{number}: {out}", file=sys.stderr)
            return ""
        return (out.splitlines() or [""])[-1].strip()

    def open_groom_card(self) -> tuple[str, str] | None:
        """`(task_id, status)` of the one open card on the groom board, else None.

        Groom is a single conversation lane, not one lane per number: a round of
        "what should the repository do next" reads the same milestones, roadmap
        and open issues whatever object triggered it. So the idempotency key here
        is the board, not a number — a second trigger while scout is still
        working appends to that card instead of opening a parallel conversation
        about the same state of the repository.
        """
        if not self.groom_board:
            return None
        try:
            rows = self._query(
                "SELECT id, status FROM tasks WHERE status NOT IN ('done', 'archived') "
                "ORDER BY created_at DESC LIMIT 1",
                (),
                board=self.groom_board,
            )
        except Exception as exc:
            print(f"[WARN] groom card lookup failed: {exc}", file=sys.stderr)
            return None
        return (rows[0][0], rows[0][1]) if rows else None

    def ready_groom_card(self) -> tuple[str, str] | None:
        """`(task_id, status)` of the groom board's un-started card, else None.

        Batch intake only ever joins a card no worker has claimed yet. A running
        card *does* get new comments steered into its live turn
        (`tools/kanban_tools.py` `inject_new_comments_from_env`, a 6 s poll), so a
        number added there is not lost by itself — but it races the worker's own
        wrap-up: one that lands while the worker is finishing is steered into a
        turn that is about to complete, and the card then closes as `done` with
        that number unprocessed. A fresh card costs one more short run and has no
        such window, so a merge arriving after the claim starts one.
        """
        if not self.groom_board:
            return None
        try:
            rows = self._query(
                "SELECT id, status FROM tasks WHERE status = 'ready' "
                "ORDER BY created_at DESC LIMIT 1",
                (),
                board=self.groom_board,
            )
        except Exception as exc:
            print(f"[WARN] groom ready-card lookup failed: {exc}", file=sys.stderr)
            return None
        return (rows[0][0], rows[0][1]) if rows else None

    def pr_ref_exists(self, card_id: str, number: int) -> bool:
        """Whether `card_id` already carries this PR's entry (`pr/<n>`).

        The append has no idempotency key of its own (`kanban comment` takes
        none), so a redelivery would write the same number twice and the worker
        would file the same follow-up twice. Reading the card first is what makes
        the append idempotent.
        """
        try:
            rows = self._query(
                "SELECT COUNT(*) FROM task_comments WHERE task_id = ? AND body = ?",
                (card_id, _pr_ref(number)),
                board=self.groom_board,
            )
        except Exception as exc:
            print(f"[WARN] pr entry lookup failed: {exc}", file=sys.stderr)
            return False
        return bool(rows and rows[0][0])

    def busy_cards(self) -> list[tuple[str, str, str]]:
        """Cards with an agent working them right now: `(id, status, title)`.

        Informational only, for the journal line: capacity belongs to the
        dispatcher (`max_in_progress*`), which holds a new card in `ready` until
        a slot frees up. Nothing here may decide that a human request is dropped.
        """
        try:
            return self._query(
                "SELECT id, status, title FROM tasks WHERE status IN ('running', 'review') "
                "ORDER BY created_at DESC LIMIT 5",
                (),
            )
        except Exception as exc:
            print(f"[WARN] busy-card lookup failed: {exc}", file=sys.stderr)
            return []

    # ---- git / gh helpers ---------------------------------------------------

    def _run(self, cmd: list[str]) -> tuple[int, str]:
        result = subprocess.run(cmd, capture_output=True, text=True, cwd=REPO_ROOT)
        return result.returncode, (result.stderr or result.stdout or "").strip()

    def repo_slug(self) -> str | None:
        """`owner/repo` for the gh API, resolved once. None when gh cannot say.

        Run from REPO_ROOT so gh picks the repository up from the working tree
        instead of needing the slug in config.json, which follows the checkout.
        """
        if self._slug_known:
            return self._slug
        self._slug_known = True
        if not self.gh:
            print("[WARN] gh not found: cannot reach GitHub", file=sys.stderr)
            return None
        rc, out = self._run([self.gh, "repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"])
        if rc != 0:
            print(f"[WARN] repo lookup failed: {out}", file=sys.stderr)
            return None
        slug = (out.splitlines() or [""])[-1].strip()
        if slug.count("/") != 1:
            print(f"[WARN] repo lookup returned {slug!r}: not owner/repo", file=sys.stderr)
            return None
        self._slug = slug
        return slug

    def comment_on_object(self, number: int | None, body: str) -> bool:
        """Post `body` under the issue or PR so a refusal or a failure is visible.

        The journal answers "why did nothing happen" for the operator, not for
        the human who left the comment on GitHub. So a gate that keeps refusing,
        and a card whose creation failed, say why on the object itself. Issues and
        PRs share one comment endpoint, which is why the same call serves both.

        The body starts with TRACE_MARKER, which the comment handlers skip: the
        token here belongs to the repository owner, so without the marker weka
        would treat its own explanation as a fresh human request.
        """
        if number is None:
            print("[WARN] no PR number in payload: cannot leave a visible trace", file=sys.stderr)
            return False
        slug = self.repo_slug()
        if slug is None:
            return False
        rc, out = self._run([
            self.gh, "api", "-X", "POST", f"repos/{slug}/issues/{number}/comments",
            "-f", f"body={TRACE_MARKER}\n{body.strip()}",
        ])
        if rc != 0:
            # Nothing else can be done from here: this run's only record is the
            # journal line, which is why the attempt is logged rather than raised.
            print(f"[WARN] comment on #{number} failed: {out}", file=sys.stderr)
            return False
        print(f"[OK] commented on #{number}")
        return True

    def cleanup_branch(self, branch: str, merged: bool) -> None:
        """Drop the worktree checked out on `branch`, then its local branch."""
        if not branch:
            print("[WARN] cleanup skipped: no branch in payload", file=sys.stderr)
            return
        removed = self.remove_worktree(branch)
        if removed == "kept":
            print(
                f"[INFO] kept local branch {branch}: still checked out in a worktree",
                file=sys.stderr,
            )
            return
        if removed is None and self.worktree_for(branch):
            # The main checkout has it; deleting a checked-out branch only fails.
            return
        if merged:
            rc, out = self._run(["git", "branch", "-D", branch])
            if rc != 0:
                print(f"[WARN] branch delete failed for {branch}: {out}", file=sys.stderr)
            else:
                print(f"[OK] deleted local branch {branch}")
        else:
            print(f"[INFO] PR closed unmerged: kept local branch {branch}", file=sys.stderr)
        self._run(["git", "fetch", "--prune", "origin"])

    def worktree_for(self, branch: str) -> str | None:
        """Path of the worktree with `branch` checked out, if any."""
        rc, out = self._run(["git", "worktree", "list", "--porcelain"])
        if rc != 0:
            print(f"[ERROR] git worktree list failed: {out}", file=sys.stderr)
            return None
        for path, checked_out in parse_worktrees(out):
            if checked_out == branch:
                return path
        return None

    def remove_worktree(self, branch: str) -> str | None:
        """Remove `branch`'s worktree. `removed` on success, `kept`, or None.

        None means no worktree had that branch checked out — the normal case for
        a branch that was never worked on locally, and also the case for the main
        checkout, which must never be removed.
        """
        path = self.worktree_for(branch)
        if path is None:
            return None
        if os.path.realpath(path) == os.path.realpath(REPO_ROOT):
            # The PR branch is checked out in our own working tree (someone
            # developed it in place). git refuses `worktree remove` on a main
            # working tree, so skip it instead of failing once per merge.
            print(
                f"[INFO] {branch} is checked out in the main working tree; leaving it",
                file=sys.stderr,
            )
            return None
        # No --force, and no list of "artifact" names here: git already makes the
        # distinction that matters. It removes a worktree whose only untracked
        # content is ignored, and refuses one that holds a modification or an
        # untracked path. Anything it refuses is either somebody's uncommitted
        # work or a build artifact that `.gitignore` does not cover — both want a
        # human, not a bigger hammer. (The old --force ran on the opposite
        # condition, "status is empty", which is why a worker's gitignored
        # node_modules link pinned its worktree after every merge.)
        rc, out = self._run(["git", "worktree", "remove", path])
        if rc != 0:
            print(f"[WARN] kept worktree {path}: {out}", file=sys.stderr)
            return "kept"
        print(f"[OK] removed worktree {path}")
        return "removed"

    def strip_labels(self, number: int | None, labels: list[str]) -> None:
        """Best-effort removal of every flow label still carrying `number`.

        `labels` is the object's label list from the close payload, so only the
        flow labels that are actually present get a request. A label that is
        already gone needs none, which is the normal case on most closes: an
        issue usually carries one `weka-*` label, and a PR at merge time often
        carries `weka` alone.

        Targets are matched by the `<target_label>-` prefix, not against a list
        of the flow's own label names: that set lives in `labels.py` and grows,
        and an enumeration here silently stopped covering the labels it did not
        know (`weka-queue`, `weka-blocked`). `weka` itself is not a target — it
        has no hyphen, and it is the entry gate a reopened issue still needs.
        """
        if number is None:
            print("[WARN] close payload carries no number: leaving flow labels in place", file=sys.stderr)
            return
        prefix = f"{self.label}-"
        targets = [name for name in labels if name.startswith(prefix)]
        if not targets:
            print(f"[INFO] #{number} closed without flow labels: nothing to strip", file=sys.stderr)
            return
        gh = self.gh
        if not gh:
            print("[WARN] gh not found: leaving flow labels in place", file=sys.stderr)
            return
        slug = self.repo_slug()
        if slug is None:
            return
        for label in targets:
            rc, err = self._run(
                [gh, "api", "-X", "DELETE", f"repos/{slug}/issues/{number}/labels/{label}"]
            )
            if rc != 0:
                # The list said it was there, so a 404 means someone removed it
                # in between: the goal state either way, not a failure. Reserving
                # WARN for real errors keeps it meaningful.
                if "HTTP 404" in err or "Label does not exist" in err:
                    continue
                print(f"[WARN] label {label} not removed from #{number}: {err}", file=sys.stderr)
            else:
                print(f"[OK] removed {label} from #{number}")

    # ---- settle sweep -------------------------------------------------------

    def _arm_settle(self) -> None:
        """Debounce a grooming-issue burst and return at once.

        Every grooming-label event pushes the sweep back `settle_window`; it
        fires only after the queue goes quiet that long, so a scout that files
        several follow-ups in one round collapses into one settle run. The
        timer lives in this process only — a restart inside the window drops it,
        but that costs one sweep's freshness, never an issue: the sweep is a
        full `gh issue list` pass, so the next grooming event sweeps everything
        the dropped timer would have.
        """
        if self._settle_timer is not None:
            self._settle_timer.cancel()
        self._settle_timer = threading.Timer(self.settle_window, self._fire_settle)
        self._settle_timer.daemon = True
        self._settle_timer.start()

    def _fire_settle(self) -> None:
        """Run SOUL.settle.md as a one-shot agent, detached.

        The instruction source is the repo file next to this script, so a fresh
        host needs nothing else installed for settle to work — no cron job, no
        per-host registration. `--quiet --oneshot` runs one agent turn and
        exits; the child inherits stdout/stderr, which under the systemd unit is
        the journal.
        """
        soul = os.path.join(HERE, "SOUL.settle.md")
        if not os.path.exists(soul):
            print("[WARN] settle sweep not run: SOUL.settle.md missing", file=sys.stderr)
            return
        try:
            subprocess.Popen(
                [
                    self.hermes_bin, "-p", "default", "chat",
                    "--query-file", soul, "--in", REPO_ROOT,
                    "--oneshot", "--quiet",
                ],
                stdin=subprocess.DEVNULL,
                start_new_session=True,
                close_fds=True,
            )
            print("[OK] settle sweep triggered", file=sys.stderr)
        except OSError as exc:
            print(f"[WARN] settle sweep not triggered: {exc}", file=sys.stderr)

    # ---- event handlers -----------------------------------------------------

    def handle_issue(self, payload: dict) -> None:
        action = payload.get("action", "")
        issue = payload.get("issue", {})
        label_names = [lbl.get("name", "") for lbl in issue.get("labels", [])]
        number = issue.get("number")

        # Closing is the fallback that ends a label's life on the issue: an issue
        # card puts weka-working on the Issue, and no worker is left holding it
        # once the card is done, so a label that outlives the issue would stay
        # forever. Checked before the open-time gates, which a close never passes.
        if action == "closed":
            self.strip_labels(number, label_names)
            return

        if action not in ("opened", "labeled", "assigned"):
            return
        # A grooming follow-up entered the queue: arm the settle sweep. Checked
        # before the weka-label gate so a scout-filed issue (grooming, no weka)
        # refreshes the sweep, and the sweep covers the whole queue, not one
        # issue.
        if action in ("opened", "labeled") and self.groom_label in label_names:
            self._arm_settle()
        if self.label not in label_names:
            return

        # Resource gate: only an issue assigned to the bot account proceeds —
        # otherwise anyone on the public repo could open an issue with the label
        # and drain the team's LLM budget.
        assigned = self._assignees(issue)
        if self.gate_login not in assigned:
            print(
                f"[GATE] Issue #{number} not assigned to {self.gate_login} "
                f"(assignees={', '.join(assigned) or 'none'}), skipping",
                file=sys.stderr,
            )
            return

        existing = self.open_card_for(number)
        if existing:
            self.kanban("comment", existing[0], f"issue event {action} (ignored: card is {existing[1]})")
            return

        title = issue.get("title", "")
        url = issue.get("html_url", "")
        issue_body = (issue.get("body") or "").strip()
        body = (
            f"{url}\n\n"
            "## trigger\n"
            f"- event: issues.{action}\n"
            f"- actor: {(issue.get('user') or {}).get('login', '')}\n"
            f"- received: {_now()}\n"
            "\n## issue body\n"
            f"{issue_body or '(empty)'}\n"
            "\n> Source of truth is GitHub. Fetch anything else yourself:\n"
            f"> `gh issue view {number} --comments`\n"
        )
        self._create_card(
            number,
            f"#{number}: {title}",
            body,
            f"gh-issue-{number}",
            board=None,
            assignee=self.assignee,
            create_args=tuple(self.create_args),
            failure_text=(
                f"这条 issue 没有进队列：建卡时 `hermes kanban create` 非零退出。"
                "webhook journal 里有具体错误，也可以在 GitHub 的 webhook 投递记录里 "
                "redeliver 这一条。"
            ),
        )

    def handle_pr_review(self, payload: dict) -> None:
        if payload.get("action") != "submitted":
            return
        review = payload.get("review") or {}
        login = (review.get("user") or {}).get("login", "")
        if login != self.human:
            # Bots and other collaborators do not drive the flow; log it so a
            # "why did nothing happen" question has an answer in the journal.
            print(f"[GATE] review by {login or 'unknown'} ignored (not {self.human})", file=sys.stderr)
            return
        state = review.get("state", "")
        if state == "approved":
            print(f"[INFO] human approved PR #{self._pr_number(payload)}: nothing to trigger", file=sys.stderr)
            return
        self._create_rework_card(
            payload,
            event=f"pull_request_review.submitted ({state})",
            actor=(review.get("user") or {}).get("login", ""),
            text=review.get("body") or "",
            ref_url=review.get("html_url") or "",
            idem_key=f"gh-pr-{self._pr_number(payload)}-review-{review.get('id', '')}",
        )

    def handle_issue_comment(self, payload: dict) -> None:
        if payload.get("action") != "created":
            return
        issue = payload.get("issue") or {}
        comment = payload.get("comment") or {}
        body = comment.get("body") or ""
        if body.lstrip().startswith(TRACE_MARKER):
            # weka's own explanation of a refusal. gh posts it as the repository
            # owner, so without this check the note would read back as a fresh
            # human request and weka would answer its own answer.
            print(f"[SKIP] #{issue.get('number')}: comment is weka's own trace", file=sys.stderr)
            return
        if (comment.get("user") or {}).get("login", "") != self.human:
            return
        if issue.get("pull_request"):
            self._create_rework_card(
                payload,
                event="issue_comment.created",
                actor=(comment.get("user") or {}).get("login", ""),
                text=body,
                ref_url=comment.get("html_url") or "",
                idem_key=f"gh-pr-{self._pr_number(payload)}-comment-{comment.get('id', '')}",
            )
            return
        self._deliver_issue_comment(issue, comment, body)

    def _deliver_issue_comment(self, issue: dict, comment: dict, body: str) -> None:
        """Route a human comment on a plain issue, or say why it was not routed.

        This is the branch that used to be a bare `return` for every non-PR
        comment, so an issue comment reached nobody: the card that owns the
        number went on working from an old picture of what the human wanted, and
        a groom (scout) conversation had no way in at all.

        Order, and why:

        1. An open card holding this number absorbs the note, labels, assignee
           and issue state aside — the same rule the PR path already uses, and
           checked before both gates for the same reason (`_create_rework_card`):
           the card that is working is where the human's new words have to land.
           A `running` card gets it through the comment injection, one in
           `review` when the reviewer's first `kanban_show()` reads it, one in
           `ready` when its worker starts.
        2. Otherwise the assignee decides who gets a new card: the human (groom
           conversation) or the bot account (the implementation path).
        3. A closed issue with no card anywhere wins over both: there is nothing
           left to work on, so it stays silent in the journal (the same silence a
           closed PR gets). An open issue with neither assignee gets a trace on
           the issue — "nothing happened" is the bug this flow exists to fix.

        Two boards can each hold an open card for one number (see README
        "卡片与编号"), so both are searched. The implementation board wins: a
        card that is writing code is the one whose worker must hear the human
        first.
        """
        number = issue.get("number")
        labels = [lbl.get("name", "") for lbl in (issue.get("labels") or [])]
        event = "issue_comment.created"
        actor = (comment.get("user") or {}).get("login", "")
        ref_url = comment.get("html_url") or ""
        idem_key = f"gh-issue-{number}-comment-{comment.get('id', '')}"

        # The board the card was found on travels with it: `hermes kanban
        # comment` resolves the task inside one board's database, so appending
        # without it would report `unknown task` for every groom card.
        existing = self.open_card_for(number)
        target_board = None
        if not existing and self.groom_board:
            existing = self.open_card_for(number, board=self.groom_board)
            target_board = self.groom_board
        if existing:
            self._append_to_card(existing, number=number, event=event, actor=actor,
                                 text=body, board=target_board)
            return

        if self.label not in labels and self.groom_label not in labels:
            # Ownership, not a refusal: an issue nobody handed to weka and no
            # card is working on is not weka's thread to answer in — the same
            # silence an unrelated PR gets. A scout-filed grooming issue is
            # weka's own queue even without the trigger label, so it is in too.
            print(f"[GATE] issue #{number} is not a weka issue: comment ignored", file=sys.stderr)
            return

        if (issue.get("state") or "open") != "open":
            # A closed issue has nothing left to implement, so a card created for
            # it would be work on a dead issue. Journal only, like a closed PR:
            # there is no next step for the human to take.
            print(f"[GATE] issue #{number} is closed: comment ignored", file=sys.stderr)
            return

        assigned = self._assignees(issue)
        if self.human in assigned:
            self._create_groom_card(
                number, issue, labels, event=event, actor=actor, text=body,
                ref_url=ref_url, idem_key=idem_key,
            )
            return
        if self.gate_login in assigned:
            self._create_issue_rework_card(
                number, issue, labels, event=event, actor=actor, text=body,
                ref_url=ref_url, idem_key=idem_key,
            )
            return

        self.comment_on_object(
            number,
            f"这条评论没有进卡：这个 issue 既没有指派给 `{self.gate_login}`（实现），"
            f"也没有指派给 `{self.human}`（groom）。指派之后再留一次言即可。",
        )

    def _create_groom_card(self, number: int | None, issue: dict, labels: list[str], *,
                           event: str, actor: str, text: str, ref_url: str,
                           idem_key: str) -> None:
        """Hand the comment to the groom (scout) conversation for this issue.

        The groom card lives on `groom_board` and is worked by `groom_assignee`,
        both optional: the scout flow is its own card, so enabling this branch
        before that exists would only create cards nobody reads. An unconfigured
        branch is skipped with a trace — never an error, and never silence.

        No `--workspace worktree --project` here: a conversation about what an
        issue should become is not a code task, so it gets the board's default
        workspace instead of a checkout of this repository.

        Reached only when neither board holds an open card for the number:
        `_deliver_issue_comment` has already looked, in the same order, so this
        is the create half and nothing here re-decides who owns the number.
        """
        if not (self.groom_board and self.groom_assignee):
            print(
                f"[GATE] issue #{number}: groom_board/groom_assignee not configured, "
                "comment ignored",
                file=sys.stderr,
            )
            self.comment_on_object(
                number,
                "这条评论没有进卡：issue 指派给了 "
                f"`{self.human}`（groom 流程），但 webhook 还没有配置 "
                "`groom_board` / `groom_assignee`，这一支暂时是关的。配置补上之后再留一次言即可。",
            )
            return

        self._create_card(
            number,
            f"#{number}: {(issue.get('title') or '')[:110]}",
            self._issue_card_body(number, issue, labels, event=event, actor=actor,
                                  text=text, ref_url=ref_url),
            idem_key,
            board=self.groom_board,
            assignee=self.groom_assignee,
            create_args=(),
            failure_text=(
                f"收到 `{event}`，但建 groom 卡失败（`hermes kanban create` 非零退出），"
                "请求没有进队列。webhook journal 里有具体错误，也可以在 GitHub 的 webhook "
                "投递记录里 redeliver 这一条。"
            ),
        )

    def _queue_groom_for_pr(self, number: int | None, pr: dict, payload: dict,
                            labels: list[str]) -> None:
        """Add a merged PR to the batch card, or start a new one.

        Only a merge is an event with follow-ups: the code lands, and whatever it
        leaves behind is what scout files issues for. `handle_pr` keeps an
        abandoned close out of here — that PR's code never landed, and its issue
        simply goes back to the pool, so a batch card would have nothing to read.

        Joining is scoped to a card still in `ready` (`ready_groom_card`): a card
        a worker has already claimed has been read past, so a number appended now
        would never be looked at and a fresh card starts instead. The per-number
        idempotency key guards the create; `pr_ref_exists` guards the append,
        which has no key of its own.

        No `--workspace worktree --project`: scout reads documents and writes an
        issue, so a checkout of this repository buys nothing (same reasoning as
        `_create_groom_card`).
        """
        if number is None:
            # Nothing to name in the batch list, and `#None: Groom — …` would be
            # a card no worker could act on. Journal only, like a missing profile.
            print("[WARN] merged PR carries no number: no groom card", file=sys.stderr)
            return
        if not (self.groom_board and self.groom_assignee):
            # Journal only, unlike an unconfigured groom branch reached from an
            # issue comment: a close is not a human request, so a note on the PR
            # would be noise nobody asked for.
            print(
                f"[GATE] PR #{number} merged: groom_board/groom_assignee not configured, "
                "no groom card",
                file=sys.stderr,
            )
            return
        actor = (payload.get("sender") or {}).get("login") or "github"
        existing = self.ready_groom_card()
        if existing:
            if not self.pr_ref_exists(existing[0], number):
                self.kanban("comment", existing[0], _pr_ref(number),
                            board=self.groom_board)
            return
        title = (pr.get("title") or "").strip()
        created = self._create_card(
            number,
            f"#{number}: Groom — {title}"[:120],
            self._pr_groom_body(),
            f"gh-pr-{number}-closed",
            board=self.groom_board,
            assignee=self.groom_assignee,
            create_args=(),
            failure_text=(
                f"PR #{number} 已合并，但建 groom 卡失败（`hermes kanban create` 非零退出），"
                "下一轮对账没有进队列。webhook journal 里有具体错误，也可以在 GitHub 的 "
                "webhook 投递记录里 redeliver 这一条。"
            ),
        )
        if not created:
            return
        # The body names no PR: this first number goes in as the first comment, so
        # `list_comments_after` is the only place a batch ever has to be read from.
        new_card = self.ready_groom_card()
        if new_card is None:
            print(f"[WARN] groom card for PR #{number} not found after create: "
                  "pr entry not written", file=sys.stderr)
            return
        if not self.kanban("comment", new_card[0], _pr_ref(number),
                           board=self.groom_board):
            self.comment_on_object(
                number,
                f"groom 卡已建（`{new_card[0]}`），但这个编号没写进去"
                f"（`hermes kanban comment` 非零退出）。在卡上补一行 `{_pr_ref(number)}`，"
                "或者 redeliver 这条 webhook。",
            )

    @staticmethod
    def _pr_groom_body() -> str:
        """Body of a groom card: it names no PR of its own.

        Every number the batch covers arrives as a `pr/<n>` comment, the
        triggering PR included, so the body says only where to look. Keeping it
        constant is the point: there is one place the list lives, and no second
        copy that can drift out of step with it.
        """
        return (
            "## batch\n\n"
            "这张卡要处理的 PR 全在评论里：每条评论就是一个 `pr/<n>`，别的什么都没有。"
            "触发这张卡的那个也在其中。逐个对账的做法见 `SOUL.scout.md`。\n"
        )

    def _create_issue_rework_card(self, number: int | None, issue: dict, labels: list[str], *,
                                  event: str, actor: str, text: str, ref_url: str,
                                  idem_key: str) -> None:
        """Deliver the comment to the implementation card for this issue.

        Reached only when no card is open for the number (`_deliver_issue_comment`
        has already tried to annotate one), so this is the PR rework path's
        create half, retargeted at an issue: same `#<number>: Rework — …` title,
        same worktree create args, same failure trace. A comment on a plain
        issue is delivered on the assignee's say-so, so there is no board gate
        here: `_deliver_issue_comment` has already looked for an open card and
        resolved who the issue points at.
        """
        self._create_card(
            number,
            f"#{number}: Rework — {issue.get('title') or ''}"[:120],
            self._issue_card_body(number, issue, labels, event=event, actor=actor,
                                  text=text, ref_url=ref_url),
            idem_key,
            board=None,
            assignee=self.assignee,
            create_args=tuple(self.create_args),
            failure_text=self._rework_failure_text(event),
        )

    @staticmethod
    def _rework_failure_text(event: str) -> str:
        """Trace a failed rework-card create, on the PR or the issue.

        One string for both objects: the human asking for the change sees the
        same sentence wherever they left the comment, and the PR side keeps the
        text it has always posted.
        """
        return (
            f"收到 `{event}`，但建返工卡失败（`hermes kanban create` 非零退出），"
            "请求没有进队列。webhook journal 里有具体错误，也可以在 GitHub 的 webhook "
            "投递记录里 redeliver 这一条。"
        )

    @staticmethod
    def _issue_card_body(number: int | None, issue: dict, labels: list[str], *,
                         event: str, actor: str, text: str, ref_url: str) -> str:
        """Card body for a card created from an issue comment."""
        body = (
            f"{issue.get('html_url') or ''}\n\n"
            "## trigger\n"
            f"- event: {event}\n"
            f"- actor: {actor}\n"
            f"- received: {_now()}\n"
            f"- labels at trigger: {', '.join(labels)}\n"
        )
        if ref_url:
            body += f"- source: {ref_url}\n"
        body += (
            f"\n## human feedback\n{text.strip() or '(empty)'}\n"
            "\n> Source of truth is GitHub. Read the whole thread, not just this text:\n"
            f"> `gh issue view {number} --comments`\n"
        )
        return body

    @staticmethod
    def _assignees(issue: dict) -> list[str]:
        """Logins of everyone assigned, tolerating the legacy scalar field.

        `assignees` is the full list; the scalar `assignee` is order-dependent
        when several people are assigned, so the list wins whenever it has any
        name in it.
        """
        logins = [a.get("login") for a in (issue.get("assignees") or []) if a]
        logins = [login for login in logins if login]
        if logins:
            return logins
        scalar = (issue.get("assignee") or {}).get("login")
        return [scalar] if scalar else []

    def handle_pr_review_comment(self, payload: dict) -> None:
        """Inline review comments arrive as their own event type.

        GitHub sends `pull_request_review_comment` for a comment left inside the
        diff; a review submitted with only inline comments produces that event
        and an empty review body. Treating them as feedback is what makes a
        drive-by inline comment trigger a rework card.
        """
        if payload.get("action") != "created":
            return
        comment = payload.get("comment") or {}
        login = (comment.get("user") or {}).get("login", "")
        body = comment.get("body") or ""
        if body.lstrip().startswith(TRACE_MARKER):
            # Same reason as issue_comment: do not answer our own trace.
            print(f"[SKIP] PR #{self._pr_number(payload)}: inline comment is weka's own trace", file=sys.stderr)
            return
        if login != self.human:
            return
        where = comment.get("path") or ""
        line = comment.get("line") or comment.get("original_line")
        if where and line:
            where = f"{where}:{line}"
        self._create_rework_card(
            payload,
            event="pull_request_review_comment.created",
            actor=login,
            text=f"{where}\n{body}".strip(),
            ref_url=comment.get("html_url") or "",
            idem_key=f"gh-pr-{self._pr_number(payload)}-review-comment-{comment.get('id', '')}",
        )

    def _create_rework_card(self, payload: dict, *, event: str, actor: str, text: str,
                            ref_url: str, idem_key: str) -> None:
        """Annotate the PR's open card, or create one — never drop the request.

        Every exit from here leaves something visible on GitHub: a new card, a
        comment on the card that is already open, or a comment on the PR saying
        why neither happened. Capacity is not a reason to refuse — a card waits
        in `ready` until the dispatcher has a slot, while a webhook-side gate has
        no queue behind it, so "board is busy" used to mean "discarded".
        """
        pr = payload.get("pull_request") or (payload.get("issue") or {})
        number = pr.get("number")
        labels = [lbl.get("name", "") for lbl in (pr.get("labels") or [])]
        # The gate's second key: cards are titled with the issue number, so the
        # branch is how the card that opened this PR is recognised. An
        # `issue_comment` payload has no `head`; that path pays one `gh api`.
        branch = self.pr_head_ref(number, pr)

        # Checked before the gate on purpose: while a card still owns this
        # number, the human's words belong on that card whatever its state.
        existing = self.open_card_for(number, branch=branch)
        if existing:
            self._append_to_card(existing, number=number, event=event, actor=actor, text=text)
            return

        # A merged or abandoned PR has no code left to rework. `handle_pr` has
        # already completed the card it owned, so the board gate alone would read
        # `done` and open a card against a dead branch.
        if (pr.get("state") or "open") != "open":
            print(f"[GATE] PR #{number} is closed: human event ignored", file=sys.stderr)
            return

        # The gate is the board, not a label. `weka-reviewed` used to mean "the
        # AI handed this to the human" and gated card creation, but it had two
        # writers and no invariant: a label sweep could add it back after
        # `pass-review.sh` removed it, and only cody remembered to strip it on a
        # rework. The board records the same fact without anyone maintaining it:
        # the newest card owning this PR — by `#<pr>:` title *or* by the branch
        # that opened it — is `done` exactly when the AI delivered it and nobody
        # has picked the PR up again.
        latest = self.latest_card_for(number, branch=branch)
        if latest is None or latest[1] != "done":
            print(
                f"[GATE] PR #{number}: latest card is {latest[1] if latest else 'missing'} "
                f"(branch: {branch or '-'}; labels: {', '.join(labels) or 'none'}): "
                "human event ignored",
                file=sys.stderr,
            )
            self._explain_refusal(
                pr,
                labels,
                "这条评论没有触发返工：看板上这张 PR 没有卡，或者它最新的一张卡不是 "
                "`done`（可能是已归档）。认领按两种键取最新的一张：标题以 `#"
                f"{number}:` 开头，或分支名等于这张 PR 的 head"
                f"（`{branch or '未知'}`）。weka 只在 AI 已经把 PR 交回来之后接人的返工请求；"
                "让这张 PR 先走完 cody → reed 的流程，再留一次言即可。",
            )
            return

        # Context only, no longer a gate: the dispatcher owns capacity
        # (max_in_progress / max_in_progress_per_profile) and holds a card in
        # `ready` until a slot frees up. Refusing here had nothing behind it but
        # a journal line the human on GitHub cannot see.
        busy = self.busy_cards()
        if busy:
            print(
                f"[INFO] PR #{number}: {len(busy)} card(s) already in progress "
                f"({', '.join(f'{t} {s}' for t, s, _ in busy)}); queuing the rework card anyway",
                file=sys.stderr,
            )

        # `branch` came from the gate above; it is also the card body's record of
        # which branch this rework was filed against.
        pr_url = pr.get("html_url") or ""
        pr_title = pr.get("title") or ""
        body = (
            f"{pr_url}\n\n"
            "## trigger\n"
            f"- event: {event}\n"
            f"- actor: {actor}\n"
            f"- received: {_now()}\n"
            f"- labels at trigger: {', '.join(labels)}\n"
        )
        if ref_url:
            body += f"- source: {ref_url}\n"
        body += (
            "\n## branch\n"
            f"{branch or '(unknown)'}\n"
            f"\n## human feedback\n{text.strip() or '(empty)'}\n"
            "\n> Source of truth is GitHub. Read the whole history, not just this text:\n"
            f"> `gh pr view {number} --comments`\n"
            f"> `gh api repos/{{owner}}/{{repo}}/pulls/{number}/reviews`\n"
            f"> `gh api repos/{{owner}}/{{repo}}/pulls/{number}/comments`\n"
            f"> `gh pr diff {number}`\n"
        )
        self._create_card(
            number,
            f"#{number}: Rework — {pr_title}"[:120],
            body,
            idem_key,
            board=None,
            assignee=self.assignee,
            create_args=tuple(self.create_args),
            failure_text=self._rework_failure_text(event),
        )

    def _append_to_card(self, card: tuple[str, str], *, number: int | None, event: str,
                        actor: str, text: str, board: str | None = None) -> None:
        """Record the note on the card that already owns the number.

        One open card per number is the key rule, so the note goes into that card
        instead of next to it. If the append itself fails, say so on GitHub: the
        request would otherwise exist only as a journal line nobody reads.

        `board` is the board the card was found on, and must be passed through:
        the CLI looks the task up inside that board's own database, so a groom
        card addressed on the implementation board is simply `unknown task`.
        None is this flow's board, which is where every PR card lives.
        """
        card_id, status = card
        note = f"{event} from {actor}: card already {status}"
        if text.strip():
            note += f"\n\n{text.strip()}"
        if not self.kanban("comment", card_id, note, board=board):
            self.comment_on_object(
                number,
                f"收到这条评论，但追加到卡片 `{card_id}` 失败（`hermes kanban comment` "
                "非零退出），请求没有记录进去。webhook journal 里有具体错误。",
            )
            return
        self._resume_blocked(card_id, status, number=number, board=board)

    def _resume_blocked(self, card_id: str, status: str, *, number: int | None,
                        board: str | None) -> None:
        """A human just answered: a card waiting on that answer goes back to work.

        `blocked` in this flow means "stopped, waiting on a human decision", so
        the comment carrying the decision is what ends the wait. Leaving the card
        blocked turned a conversation into a dead end: the owner answered three
        questions on PR #311 and the card sat there while the journal said
        `card already blocked`.

        Two limits, both deliberate. `board is not None` is another board (the
        scout/groom one), where `blocked` can mean something else and this flow
        has no business resuming it. `scheduled` is not resumed either: that
        status means "waiting on time", and a comment is not a clock.

        The unblock fires no lifecycle hook — `kanban_task_unblocked` does not
        exist — so the label would stay `weka-blocked` until some unrelated wake
        reached this card. Ask for the reconcile here, the same way
        `_create_card` does.
        """
        if board is not None or status != "blocked":
            return
        if not self.kanban("unblock", card_id, board=board):
            self.comment_on_object(
                number,
                f"评论已经进了卡片 `{card_id}`，但把它从 `blocked` 恢复失败"
                "（`hermes kanban unblock` 非零退出），卡片仍是 blocked。"
                "webhook journal 里有具体错误。",
            )
            return
        print(f"[OK] card {card_id} unblocked: the human answered on #{number}", file=sys.stderr)
        self.reconcile_card(card_id)

    def reconcile_card(self, card_id: str) -> None:
        """Fire one flow-label reconcile for a card, detached, and return at once.

        `kanban create` is a CLI call, so no `post_tool_call` hook sees it, and a
        new card waits in `ready` with no session attached until the dispatcher
        picks it up — that window is exactly what `weka-queue` is for. This must
        never block the delivery thread: the bridge is a single-threaded
        `HTTPServer` and GitHub does not redeliver, so a slow handler loses
        events. The child inherits stdout/stderr, which under the systemd unit is
        the journal — the same place every other flow trace is read.
        """
        script = os.path.join(HERE, "labels.py")
        if not os.path.exists(script):
            return
        try:
            subprocess.Popen(
                [sys.executable, script, "--reconcile", "--once", "--card", card_id],
                stdin=subprocess.DEVNULL,
                start_new_session=True,
                close_fds=True,
            )
        except OSError as exc:
            print(f"[WARN] label reconcile not started for {card_id}: {exc}", file=sys.stderr)

    def _create_card(self, number: int | None, title: str, body: str, idem_key: str, *,
                     board: str | None, assignee: str, create_args: tuple[str, ...],
                     failure_text: str) -> bool:
        """Create one card, and report a failed create on the object it came from.

        The one create path for every card this webhook opens — the initial issue
        card, a PR rework card, an issue rework card and a groom (scout) card —
        so the failure trace and the post-create reconcile exist once instead of
        in each caller. The initial issue card was the last caller to be moved
        here: it used to `kanban create` on its own, so nothing asked for the
        reconcile and a card that waited in `ready` left its issue without
        `weka-queue` (`created` fires no lifecycle hook; see `reconcile_card`).

        `board`, `assignee` and `create_args` are explicit because the groom card
        lives on another board, is worked by another profile, and has no checkout
        of this repository: the three differ per recipient, and a default would
        silently send one kind to the other's board. `board=None` is this flow's
        own board, where every PR and issue rework card lives.

        A card created on this flow's board is handed straight to `labels.py`:
        the create is a CLI call that no tool hook sees, and the card sits in
        `ready` without a session until the dispatcher claims it.
        """
        created = self.kanban(
            "create", title,
            "--assignee", assignee,
            "--body", body,
            "--idempotency-key", idem_key,
            *create_args,
            board=board,
        )
        if not created:
            self.comment_on_object(number, failure_text)
            return False
        if board is not None:
            # A groom card lives on another board and is not part of this flow's
            # label contract, so it gets no reconcile.
            return True
        found = self.open_card_for(number, board=board)
        if found is None:
            # Idempotency hit on a card that is already finished, or a create
            # that raced past this lookup: log it and stop. A full sweep here
            # would turn every duplicate delivery into ~15 GitHub requests.
            print(f"[WARN] no open card for #{number}: label reconcile skipped", file=sys.stderr)
            return True
        self.reconcile_card(found[0])
        return True

    def _explain_refusal(self, pr: dict, labels: list[str], reason: str) -> None:
        """Post `reason` on the PR — but only where a human can act on it.

        Two refusals stay journal-only and neither leaves anyone waiting: a PR
        without the `weka` label was never in this flow (weka does not comment on
        unrelated pull requests), and a closed PR has no code left to rework.
        Every other refusal is answered on the thread.
        """
        number = pr.get("number")
        if self.label not in labels:
            print(f"[GATE] PR #{number} is not a weka PR: no comment left", file=sys.stderr)
            return
        if (pr.get("state") or "open") != "open":
            print(f"[GATE] PR #{number} is closed: no comment left", file=sys.stderr)
            return
        self.comment_on_object(number, reason)

    def handle_pr(self, payload: dict) -> None:
        if payload.get("action") != "closed":
            return
        pr = payload.get("pull_request") or {}
        number = pr.get("number")
        merged = bool(pr.get("merged"))
        branch = ((pr.get("head") or {}).get("ref")) or ""
        labels = [lbl.get("name", "") for lbl in (pr.get("labels") or [])]
        print(f"[INFO] PR #{number} closed (merged={merged}), cleaning up {branch}", file=sys.stderr)

        existing = self.open_card_for(number)
        if existing:
            self.kanban("comment", existing[0], f"PR #{number} closed (merged={merged}); card closed by webhook")
            self.kanban(
                "complete", existing[0],
                "--result", f"PR #{number} closed by the webhook (merged={merged}); no further work.",
            )

        self.cleanup_branch(branch, merged)
        self.strip_labels(number, labels)
        # Last, so this cannot cost the cleanup that precedes it: the worktree and
        # the labels are gone either way, and a failed create leaves its trace on
        # the PR instead of raising.
        if merged:
            self._queue_groom_for_pr(number, pr, payload, labels)
        else:
            # Nothing landed, so there is no follow-up for scout to reconcile: the
            # issue goes back to the pool on its own. Journal only — a close is not
            # a human request and nobody is waiting on this.
            print(f"[INFO] PR #{number} closed unmerged: no groom card", file=sys.stderr)

    @staticmethod
    def _pr_number(payload: dict) -> int | None:
        pr = payload.get("pull_request") or (payload.get("issue") or {})
        return pr.get("number")


def make_handler(weka: Weka):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            # Keep the default per-request line out of the journal.
            pass

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)

            signature = self.headers.get("X-Hub-Signature-256", "")
            if weka.secret:
                expected = "sha256=" + hmac.new(weka.secret, raw, hashlib.sha256).hexdigest()
                if not hmac.compare_digest(signature, expected):
                    self.send_response(403)
                    self.end_headers()
                    return

            try:
                payload = json.loads(raw.decode("utf-8"))
            except ValueError:
                self.send_response(400)
                self.end_headers()
                return

            event = self.headers.get("X-GitHub-Event", "")
            try:
                if event == "issues":
                    weka.handle_issue(payload)
                elif event == "pull_request_review":
                    weka.handle_pr_review(payload)
                elif event == "issue_comment":
                    weka.handle_issue_comment(payload)
                elif event == "pull_request_review_comment":
                    weka.handle_pr_review_comment(payload)
                elif event == "pull_request":
                    weka.handle_pr(payload)
                else:
                    # Silence here is what makes "the webhook ignored me" undebuggable:
                    # name the event so the subscription can be checked.
                    print(f"[SKIP] unhandled event: {event}", file=sys.stderr)
            except Exception as exc:
                print(f"[ERROR] {event}: {exc}", file=sys.stderr)

            self.send_response(200)
            self.end_headers()

    return Handler


def main() -> None:
    config_path = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_CONFIG
    config = load_config(config_path)
    weka = Weka(config)
    port = int(config.get("port", 9180))
    # Loopback only: nginx faces the public net and proxies /weka-webhook here.
    server = HTTPServer(("127.0.0.1", port), make_handler(weka))
    print(f"weka webhook listening on 127.0.0.1:{port} (label={weka.label}, board={weka.board or 'default'})")
    server.serve_forever()


if __name__ == "__main__":
    main()
