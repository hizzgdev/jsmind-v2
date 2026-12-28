#!/usr/bin/env python3
"""Reconcile the weka flow labels on GitHub against the Kanban board.

The board says which phase a card is in; this script says which flow label its
object should carry, reads what is there, and writes only the difference. It
owns exactly four labels — `weka-queue` / `weka-working` / `weka-reviewing` /
`weka-blocked` — and never adds or removes `weka` (a participation marker).
There is no fifth label: a finished review is a card state, not a label.

Why a script and not a step in the SOULs: a model that is told to label its
object does it late, or not at all, and a label that is wrong on GitHub is
indistinguishable from a card that crashed. The phase is a pure function of
`(status, assignee)`, so it does not need a model in the loop.

One event source feeds one reconcile function, and there is no timer: the board's
own `task_events` table. Every real status transition appends a row there,
whoever wrote it (`kanban_*` tools, the dispatcher, the webhook's `hermes kanban
create`), so the table is the fact this sweep reads instead of guessing a card
from a profile:

- a batch of events since a per-board cursor (`--events`, the detached child of
  the hook), plus the card the firing payload names directly (`extra.task_id` on
  the three lifecycle events, `tool_input.task_id` when the model passed one);
- one card (`--card <id>`, spawned detached by `github-webhook.py`): `kanban
  create` is a CLI call, so no tool hook sees it, and the new card waits in
  `ready` without a session — that window is exactly what `weka-queue` is for;
- the whole board (`--full`), a manual read-only check.

Every tenth wake additionally runs a fallback sweep — all non-running live cards
plus the ten cards with the most recent status events — which is what repairs a
batch whose labels were never written. The pick still excludes running cards, but
the sweep then pulls every other card on the same GitHub object (running ones
included) in as a same-object companion and reconciles them together, ordered by
`created_at` so the newest card wins. The companion pass is what keeps a live
card's label: reconciling the previous round's `done` card alone is how
`weka-reviewing` gets stripped off an approved PR.

A hook that is slow is a hook that gets killed: `agent/shell_hooks.py` drains
stdout/stderr to EOF for up to the hook's own `timeout` (`hooks.<event>[].timeout`,
default 60s, cap 300 — `agent/shell_hooks.py:37-38`), then kills the hook's whole
process group. So hook mode decides the scope, re-executes itself *detached* (own
session, no inherited pipes, output to the log) and exits immediately. Its
stdout stays empty, which is also what `hermes hooks doctor` requires.

The board is read, never written: SQLite in `mode=ro` with a busy timeout. That
is also why no worker-identity env has to be stripped any more — the old path
shelled out to `hermes kanban list`, which runs a board write internally and is
fenced inside a worker.

Everything it prints in hook mode goes to `~/.hermes/state/weka-labels/log`;
the human-readable lines are printed directly by `--dry-run` and by a manual
`--full` / `--card` run.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CONFIG = os.path.join(HERE, "config.json")
SCRIPT = os.path.abspath(__file__)

# Shared by every profile that runs this script on purpose — the default profile
# fires the lifecycle events, the three worker profiles the tool-call wakes. Each
# has its own HERMES_HOME, so a state dir under `profiles/<p>/` would be four
# independent cursors.
STATE_DIR = Path(os.path.expanduser("~/.hermes/state/weka-labels"))

LABEL_QUEUE = "weka-queue"
LABEL_WORKING = "weka-working"
LABEL_REVIEWING = "weka-reviewing"
LABEL_BLOCKED = "weka-blocked"
FLOW_LABELS = (LABEL_QUEUE, LABEL_WORKING, LABEL_REVIEWING, LABEL_BLOCKED)

# A module constant, not a config field: a sweep frequency is fixed behaviour,
# not something an operator tunes (see `operating-notes.md`, semantic fields only).
FULL_SWEEP_EVERY = 10

# A full sweep takes every unfinished card plus this many of the most recently
# finished ones, not all ~100 `done` cards the board keeps. Each card costs an
# object read (and an issue card a `gh pr list`), so sweeping the lot made one
# pass ~100 requests.
FULL_SWEEP_DONE_LIMIT = 10

# The fallback sweep's second half: the cards with the most recent status events.
# It is a repair window for "the event was consumed but the label write failed",
# not a history replay.
FALLBACK_EVENT_WINDOW = 10

# One batch is bounded so a cold cursor cannot turn into an unbounded run; the
# next wake continues from where this one stopped.
EVENT_BATCH_LIMIT = 200

# How many wakes a card whose label write failed is retried before the ledger
# gives up on it. A rejected write (`403` rate limit, a `5xx`, a label someone
# deleted by hand) must not consume the event batch for good — the cursor stays
# put while a card is still waiting — and it must not pin the cursor forever
# either, because then every later event stops arriving. So: retry on every
# wake, then drop the card and let the cursor move on with one warning.
PENDING_RETRY_LIMIT = 3

# The event kinds that never move a card's phase, so the batch query skips them
# before they reach Python (`heartbeat` alone is more than half the table).
#
# A denylist, not an allowlist. An unknown kind costs one card read and one
# idempotent compare; a *missing* kind costs a card that keeps another card's
# label until something else happens. The retry paths are why: a circuit-break
# sets `blocked` and appends only `gave_up` (behind `timed_out` / `crashed` /
# `rate_limited`), never firing `kanban_task_blocked`, and a blocked card makes
# no tool calls — so no hook and no fallback wake ever arrives to correct
# `weka-working`. Same shape for `stale` / `reconciled` / `reclaimed`
# (requeued by the dispatcher), `dependency_wait` (parked in `todo`),
# `promoted_manual` and `assigned` (which changes the assignee `phase()` reads).
# Enumerating the state-changing kinds means re-auditing Hermes on every
# upgrade; enumerating the chatter means an upgrade can only add reads.
NON_STATE_EVENT_KINDS = (
    "heartbeat",             # phase stays put
    "commented",             # card text, not status
    "attached",
    "attachment_removed",
    "edited",
    "reprioritized",
    "linked",
    "unlinked",
    "pr_acceptance",
    "spawned",               # run bookkeeping; the status event came earlier
    "worker_registered",
    "worker_bound",
    "worker_result",
    "owner_admitted",
    "terminal_worker_reaped",
    "claim_rejected",
    "reclaim_deferred",
    "respawn_guarded",
    "skipped_nonspawnable",
    "archive_worker_termination",
    "tip_scratch_workspace",
)

# `review` is a queue, not a review in progress: the card waits there until reed
# claims it, so at that instant nobody is touching the PR.
QUEUED_STATUSES = ("ready", "todo", "scheduled", "triage", "review")
CLOSED_STATUSES = ("done", "archived")

# `blocked` keeps its own phase but shares the finished-card window: the moment
# a card blocks its event is reconciled, so an old blocked card outside the
# window has already been labelled for its last transition.
WINDOWED_STATUSES = CLOSED_STATUSES + ("blocked",)

# The columns `refs_for` and the window need; the board's `tasks` table has many
# more and none of them matter here.
CARD_COLUMNS = "id, title, body, status, assignee, branch_name, created_at, started_at, completed_at"

CARD_TITLE_RE = re.compile(r"^#(\d+):")
OBJECT_URL_RE = re.compile(r"^https://github\.com/([\w.-]+)/([\w.-]+)/(issues|pull)/(\d+)")

_STREAM = sys.stdout


def say(message: str) -> None:
    """Progress line. In hook mode `_STREAM` is the log file, never stdout."""
    print(message, file=_STREAM, flush=True)


class BoardError(RuntimeError):
    """The board could not be read; the message carries the reason."""


def phase(status: str, assignee: str | None, config: dict) -> str | None:
    """The flow label a card in this state should put on its object, or None.

    None means "no process label" — either the card is finished (strip only) or
    its assignee is not one this flow knows. The caller logs the second case;
    the distinction is a status check, so it never gets guessed here.
    """
    if status in QUEUED_STATUSES:
        return LABEL_QUEUE
    if status in CLOSED_STATUSES:
        return None
    if status == "blocked":
        return LABEL_BLOCKED
    if status == "running":
        if assignee and assignee == config.get("assignee"):
            return LABEL_WORKING
        if assignee and assignee == config.get("reviewer"):
            return LABEL_REVIEWING
    return None


@dataclass(frozen=True)
class Ref:
    """One GitHub object that carries labels: `kind` is "issue" or "pr"."""

    kind: str
    slug: str
    number: int


@dataclass
class Report:
    cards: int = 0
    changes: list[str] = field(default_factory=list)
    # Card ids whose label write GitHub refused. The event cursor must not move
    # past them: the batch is the only time those writes are attempted.
    failed: list[str] = field(default_factory=list)

    def line(self) -> str:
        body = "\n".join(self.changes)
        if not self.failed:
            return body or f"no change ({self.cards} cards)"
        left = ", ".join(self.failed[:3]) + (", …" if len(self.failed) > 3 else "")
        return (f"{body or 'no change'} ({self.cards} cards)\n"
                f"[WARN] {len(self.failed)} card(s) whose labels could not be written: {left}")


def _stamp(card: dict, key: str) -> float:
    value = card.get(key)
    return float(value) if isinstance(value, (int, float)) else 0.0


def _finished_at(card: dict) -> float:
    """When a finished card stopped moving. `tasks` keeps `completed_at`."""
    for key in ("completed_at", "started_at", "created_at"):
        stamp = _stamp(card, key)
        if stamp:
            return stamp
    return 0.0


def sweep_window(cards: list[dict], limit: int = FULL_SWEEP_DONE_LIMIT) -> list[dict]:
    """The cards one full sweep looks at, in the order they are applied.

    Every unfinished card, plus the `limit` most recently finished or blocked
    ones. The result is ordered by `created_at` ascending, because the caller
    resolves an object claimed by two cards by "last assignment wins": board
    order happens to be oldest-first today, but filtering and concatenating
    changes it, and an old `done` card landing after a live one would strip the
    live card's label.

    Newest-last is what makes a live card win: the later assignment overwrites
    the earlier one, and a card still in flight was created after the finished
    cards that share its object.
    """
    live = [card for card in cards if (card.get("status") or "") not in WINDOWED_STATUSES]
    finished = [card for card in cards if (card.get("status") or "") in WINDOWED_STATUSES]
    finished.sort(key=_finished_at, reverse=True)
    return sorted(live + finished[:limit], key=lambda card: _stamp(card, "created_at"))


def fallback_cards(cards: list[dict], recent_ids: list[str],
                   limit: int = FALLBACK_EVENT_WINDOW) -> list[dict]:
    """The cards the every-tenth-wake repair pass picks.

    Two halves, both excluding `running`: every live (not done/archived) card
    that is not running, plus the `limit` cards whose status events are newest.

    The pick excludes `running`, but the sweep does not: the caller pulls every
    other card on the same GitHub object — running ones included — in as a
    same-object companion and reconciles them all together, ordered by
    `created_at` with the newest card winning. A running card's label was written
    when `claimed` fired, and the companion pass is what keeps it there:
    reconciling the previous round's `done` card alone is how `weka-reviewing`
    gets stripped off an approved PR.
    """
    by_id = {card.get("id"): card for card in cards}
    picked: dict[str, dict] = {}
    for card in cards:
        status = card.get("status") or ""
        if status == "running" or status in CLOSED_STATUSES:
            continue
        picked[card.get("id") or ""] = card
    for task_id in recent_ids[:limit]:
        card = by_id.get(task_id)
        if card is None or (card.get("status") or "") == "running":
            continue
        picked[task_id] = card
    return sorted(picked.values(), key=lambda card: _stamp(card, "created_at"))


# ---- board: read-only SQLite -----------------------------------------------


def board_db_path(config: dict) -> str:
    """`~/.hermes/kanban/boards/<slug>/kanban.db`, or the default-board file."""
    board = (config.get("kanban_board") or "").strip()
    root = os.path.expanduser("~/.hermes/kanban")
    if not board:
        return os.path.join(root, "kanban.db")
    return os.path.join(root, "boards", board, "kanban.db")


class Board:
    """Read-only view of one board: its cards and its event log.

    Direct SQLite rather than `hermes kanban list` because the event cursor has
    no CLI equivalent, and because `list` internally runs `recompute_ready()` —
    a write — which a hook firing inside a worker is fenced off. This connection
    only reads, so no fence applies.
    """

    def __init__(self, config: dict, path: str | None = None):
        self.path = path or board_db_path(config)

    def _connect(self) -> sqlite3.Connection:
        if not os.path.exists(self.path):
            raise BoardError(f"board database not found: {self.path}")
        try:
            db = sqlite3.connect(f"file:{self.path}?mode=ro", uri=True, timeout=10)
            # Both boards are WAL: a reader can land while a writer holds the
            # write lock, so wait rather than fail the sweep.
            db.execute("PRAGMA busy_timeout = 10000")
        except sqlite3.Error as exc:
            raise BoardError(f"cannot open {self.path}: {exc}")
        db.row_factory = sqlite3.Row
        return db

    def _fetch(self, sql: str, params: tuple) -> list[sqlite3.Row]:
        db = self._connect()
        try:
            return db.execute(sql, params).fetchall()
        except sqlite3.Error as exc:
            raise BoardError(f"cannot read {self.path}: {exc}")
        finally:
            db.close()

    def cards(self) -> list[dict]:
        rows = self._fetch(f"SELECT {CARD_COLUMNS} FROM tasks ORDER BY created_at", ())
        return [dict(row) for row in rows]

    def max_event_id(self) -> int:
        rows = self._fetch("SELECT COALESCE(MAX(id), 0) FROM task_events", ())
        return int(rows[0][0])

    def events_since(self, cursor: int, limit: int = EVENT_BATCH_LIMIT) -> list[dict]:
        marks = ", ".join("?" for _ in NON_STATE_EVENT_KINDS)
        rows = self._fetch(
            f"SELECT id, task_id, kind FROM task_events "
            f"WHERE id > ? AND kind NOT IN ({marks}) ORDER BY id LIMIT ?",
            (cursor, *NON_STATE_EVENT_KINDS, limit),
        )
        return [dict(row) for row in rows]

    def recent_event_task_ids(self, limit: int = FALLBACK_EVENT_WINDOW) -> list[str]:
        marks = ", ".join("?" for _ in NON_STATE_EVENT_KINDS)
        rows = self._fetch(
            f"SELECT task_id, MAX(id) AS last FROM task_events "
            f"WHERE kind NOT IN ({marks}) GROUP BY task_id ORDER BY last DESC LIMIT ?",
            (*NON_STATE_EVENT_KINDS, limit),
        )
        return [str(row["task_id"]) for row in rows]


def read_board(config: dict) -> list[dict]:
    """The board's cards. Kept as a function so the tests can stub one lookup."""
    return Board(config).cards()


# ---- state: cursor, counter, lock, dirty marker -----------------------------


def _path(name: str) -> Path:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    return STATE_DIR / name


def _board_key(config: dict) -> str:
    """A filename-safe board name: the cursor is per board, never per board id.

    The groom board is a second database with its own id space, so one shared
    cursor would strand whichever board moved last.
    """
    name = (config.get("kanban_board") or "").strip() or "default"
    return re.sub(r"[^A-Za-z0-9_.-]", "_", name)


def cursor_path(config: dict) -> Path:
    return _path(f"events-{_board_key(config)}")


def read_cursor(config: dict) -> int | None:
    path = cursor_path(config)
    try:
        raw = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return None
    try:
        return int(raw)
    except ValueError:
        say(f"[WARN] cursor held {raw!r}, not an integer; re-initialising")
        return None


def write_cursor(config: dict, value: int) -> None:
    path = cursor_path(config)
    tmp = path.parent / f"{path.name}.tmp"
    tmp.write_text(f"{value}\n", encoding="utf-8")
    os.replace(tmp, path)


def pending_path(config: dict) -> Path:
    """Cards whose labels could not be written, per board, with a retry count."""
    return _path(f"pending-{_board_key(config)}")


def read_pending(config: dict) -> dict[str, int]:
    path = pending_path(config)
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except ValueError:
        say(f"[WARN] {path.name} is not JSON; dropping the retry list")
        return {}
    if not isinstance(raw, dict):
        return {}
    pending: dict[str, int] = {}
    for card_id, attempts in raw.items():
        try:
            pending[str(card_id)] = int(attempts)
        except (TypeError, ValueError):
            continue
    return pending


def write_pending(config: dict, pending: dict[str, int]) -> None:
    path = pending_path(config)
    if not pending:
        path.unlink(missing_ok=True)
        return
    tmp = path.parent / f"{path.name}.tmp"
    tmp.write_text(json.dumps(pending, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def note_failures(pending: dict[str, int], report: Report,
                  reconciled: set[str]) -> dict[str, int]:
    """Carry this pass's rejected cards into the retry list, drop the healed ones.

    A card that failed is retried on every wake (`_events_once` reads this list)
    until it succeeds or `PENDING_RETRY_LIMIT` is reached. Giving up is sticky:
    the entry stays at the limit and the card is no longer read, so a permanent
    failure costs a bounded number of `gh` calls instead of pinning the cursor
    forever — otherwise one unreachable issue would stop every later event.
    """
    for card_id in reconciled - set(report.failed):
        pending.pop(card_id, None)
    for card_id in report.failed:
        attempts = min(pending.get(card_id, 0) + 1, PENDING_RETRY_LIMIT)
        if attempts >= PENDING_RETRY_LIMIT and pending.get(card_id) != PENDING_RETRY_LIMIT:
            say(f"[WARN] {card_id}: {attempts} label write(s) failed in a row; "
                "no longer retried (its labels may stay stale)")
        pending[card_id] = attempts
    return pending


def pending_retry_ids(pending: dict[str, int]) -> list[str]:
    """The cards still worth retrying: a card at the limit has been given up on."""
    return [card_id for card_id, attempts in pending.items()
            if attempts < PENDING_RETRY_LIMIT]


def _lock(path: Path, *, blocking: bool) -> int | None:
    """An exclusive flock on `path`; None when a non-blocking attempt loses."""
    fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX if blocking else fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    return fd


def bump_counter() -> int:
    """Advance the shared trigger counter and return the new value."""
    path = _path("counter")
    fd = _lock(path, blocking=True)
    assert fd is not None
    try:
        raw = path.read_text(encoding="utf-8").strip()
        try:
            count = int(raw) + 1
        except ValueError:
            if raw:
                say(f"[WARN] counter held {raw!r}, not an integer; restarting at 1")
            count = 1
        path.write_text(f"{count}\n", encoding="utf-8")
        return count
    finally:
        os.close(fd)


def mark_dirty(scope: str) -> None:
    _path("dirty").write_text(f"{scope}\n", encoding="utf-8")


def take_dirty() -> str | None:
    path = _path("dirty")
    try:
        scope = path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return None
    path.unlink(missing_ok=True)
    return scope or None


DIRTY_EVENTS = "events"
DIRTY_FULL = "full"


def dirty_scope(scope: str) -> str:
    """The dirty marker for a reconcile scope: `full`, `events` or `card:<id>`.

    The marker used to hold the bare scope, which made the two kinds of wake
    indistinguishable: a lost `--card` race wrote the card id, a lost event wake
    wrote `events`, and `reconcile_locked` fed whichever it found to
    `Reconciler.run()` as a card id. So a completion hook that lost the lock to
    a webhook `--card` child handed the holder `events`, the holder looked for a
    card by that name, found none, and dropped the whole batch the event wake had
    already read — `card events is not on the board; nothing to reconcile`. That
    card had just gone `done`, so nothing else was coming to fix its labels.
    """
    if scope in (DIRTY_FULL, DIRTY_EVENTS):
        return scope
    return f"card:{scope}"


def dirty_target(marker: str) -> tuple[str, str | None]:
    """`(kind, card id)` for a dirty marker; kind is `full`, `events` or `card`."""
    if marker == DIRTY_FULL:
        return (DIRTY_FULL, None)
    if marker == DIRTY_EVENTS or not marker:
        return (DIRTY_EVENTS, None)
    if marker.startswith("card:"):
        return ("card", marker[len("card:"):])
    # A marker left by an older version is a bare card id; still means that card.
    return ("card", marker)


# ---- GitHub ----------------------------------------------------------------


def _which(name: str) -> str | None:
    return shutil.which(name)


def _run(cmd: list[str]) -> tuple[int, str, str]:
    try:
        # explicit utf-8: under a systemd unit or a hook the locale may be C, and
        # `gh api` prints the object's title/body, which is where non-ASCII lives.
        proc = subprocess.run(cmd, capture_output=True, text=True,
                              encoding="utf-8", errors="replace")
    except OSError as exc:
        return 127, "", str(exc)
    return proc.returncode, proc.stdout, proc.stderr


class Github:
    """The only place this script touches GitHub: two writes, two reads."""

    def __init__(self, gh: str | None = None):
        self.bin = gh or _which("gh") or os.path.expanduser("~/.local/bin/gh")

    def object_state(self, ref: Ref) -> dict | None:
        rc, out, err = _run([self.bin, "api", f"repos/{ref.slug}/issues/{ref.number}"])
        if rc != 0:
            say(f"[WARN] cannot read {ref.kind} #{ref.number}: {(err or out).strip()}")
            return None
        try:
            state = json.loads(out)
        except ValueError:
            say(f"[WARN] {ref.kind} #{ref.number}: gh api did not print JSON")
            return None
        return state if isinstance(state, dict) else None

    def pr_for_branch(self, slug: str, branch: str) -> int | None:
        rc, out, err = _run(
            [self.bin, "pr", "list", "--repo", slug, "--head", branch,
             "--state", "all", "--json", "number"]
        )
        if rc != 0:
            say(f"[WARN] cannot look up a PR for {branch}: {(err or out).strip()}")
            return None
        try:
            found = json.loads(out)
        except ValueError:
            return None
        if not found:
            return None
        return int(found[0]["number"])

    def add_label(self, ref: Ref, label: str) -> bool:
        rc, out, err = _run(
            [self.bin, "api", "-X", "POST", f"repos/{ref.slug}/issues/{ref.number}/labels",
             "-f", f"labels[]={label}"]
        )
        if rc != 0:
            say(f"[WARN] {label} not added to {ref.kind} #{ref.number}: {(err or out).strip()}")
            return False
        return True

    def remove_label(self, ref: Ref, label: str) -> bool:
        rc, out, err = _run(
            [self.bin, "api", "-X", "DELETE",
             f"repos/{ref.slug}/issues/{ref.number}/labels/{label}"]
        )
        if rc != 0:
            # The read said it was there, so a 404 means someone removed it in
            # between: the goal state either way, not a failure.
            if "HTTP 404" in (err or "") or "Label does not exist" in (err or ""):
                return True
            say(f"[WARN] {label} not removed from {ref.kind} #{ref.number}: {(err or out).strip()}")
            return False
        return True


# ---- reconcile -------------------------------------------------------------


def direct_ref(card: dict) -> Ref | None:
    """The object a card names in its first body line, without asking GitHub.

    Same shape `refs_for` accepts: a keyed card title plus a body URL. Used to
    find companions on the same object without a `gh pr list` per issue card.
    """
    body = (card.get("body") or "").lstrip()
    first = body.splitlines()[0].strip() if body else ""
    match = OBJECT_URL_RE.match(first)
    if not match or not CARD_TITLE_RE.match(card.get("title") or ""):
        return None
    owner, repo, kind, number = match.groups()
    return Ref("pr" if kind == "pull" else "issue", f"{owner}/{repo}", int(number))


class Reconciler:
    """One board read, one label read per object, writes only where they differ."""

    def __init__(self, config: dict, github: Github | None = None,
                 cards: list[dict] | None = None, board: Board | None = None,
                 dry_run: bool = False):
        self.config = config
        self.gh = github or Github()
        self.cards = cards          # injected by the tests; None reads the board
        self.board = board or Board(config)
        self.dry_run = dry_run
        self._refs_cache: dict[str, list[Ref]] = {}

    def refs_for(self, card: dict) -> list[Ref]:
        key = str(card.get("id") or id(card))
        if key not in self._refs_cache:
            self._refs_cache[key] = self._refs_for(card)
        return self._refs_cache[key]

    def _refs_for(self, card: dict) -> list[Ref]:
        """The objects a card is keyed to, read off the card itself.

        A rework card (`#86: Rework — …`) is keyed to that PR. An issue card
        (`#85: …`) is keyed to the issue, plus the PR its `branch_name` opened.

        There is no "phase" gate any more. A finished card's PR used to be left
        alone on the theory that `pass-review.sh` had already cleared it; when a
        sweep wrote `weka-reviewing` back onto a just-approved PR (#297), the
        card went `done` right afterwards and nothing ever looked at the PR
        again. Only open objects are written to (`_apply`), so resolving a
        merged PR's number costs one lookup and changes nothing.

        Only those two shapes count. `branch_name` and a body URL are not enough
        on their own: a side card that quotes a URL in its first line (a
        follow-up card linking the PR it follows) would otherwise claim that
        object and, being newer, win against the card actually working on it.
        """
        body = (card.get("body") or "").lstrip()
        first = body.splitlines()[0].strip() if body else ""
        match = OBJECT_URL_RE.match(first)
        if not match:
            say(f"{card.get('id')}: body does not start with a GitHub object URL; skipping")
            return []
        titled = CARD_TITLE_RE.match(card.get("title") or "")
        if not titled:
            say(f"{card.get('id')}: title does not start with `#<number>:`; skipping")
            return []
        owner, repo, kind, number = match.groups()
        slug = f"{owner}/{repo}"
        ref = Ref("pr" if kind == "pull" else "issue", slug, int(number))
        if int(titled.group(1)) != ref.number:
            say(f"{card.get('id')}: title says #{titled.group(1)}, body points at "
                f"#{ref.number}; trusting the body")
        refs = [ref]
        branch = (card.get("branch_name") or "").strip()
        if ref.kind == "issue" and branch:
            pr = self.gh.pr_for_branch(slug, branch)
            if pr is not None and pr != ref.number:
                refs.append(Ref("pr", slug, pr))
        return refs

    def run(self, scope: str) -> Report:
        """Reconcile one scope: `"full"` or a card id."""
        cards = self.cards if self.cards is not None else self.board.cards()
        if scope == "full":
            return self.reconcile(sweep_window(cards))
        selected = [card for card in cards if card.get("id") == scope]
        if not selected:
            # `hooks doctor`'s synthetic payload names a task that is not on
            # any board. Logging is the whole answer: falling back to a sweep
            # would make a doctor probe write to GitHub.
            say(f"card {scope} is not on the board; nothing to reconcile")
            return Report(0)
        return self.reconcile(selected)

    def reconcile(self, cards: list[dict]) -> Report:
        """Write the labels for a set of cards, newest card last.

        One object can be claimed by more than one card (an issue card and a
        rework card for the PR it opened). Ordering by `created_at` makes the
        newest claim the last write for a ref, so it wins; the disagreement is
        logged rather than silently resolved.
        """
        cards = sorted(cards, key=lambda card: _stamp(card, "created_at"))
        report = Report(cards=len(cards))
        desired: dict[Ref, str | None] = {}
        claimed: dict[Ref, str] = {}
        for card in cards:
            status, assignee = card.get("status") or "", card.get("assignee")
            label = phase(status, assignee, self.config)
            if label is None and status not in CLOSED_STATUSES:
                say(f"{card.get('id')}: status={status} assignee={assignee or '-'} is not "
                    "in the phase table; skipping")
                continue
            for ref in self.refs_for(card):
                if ref in desired and desired[ref] != label:
                    say(f"{card.get('id')}: {ref.kind} #{ref.number} was {desired[ref]!r} "
                        f"for {claimed[ref]}, now {label!r}")
                desired[ref] = label
                claimed[ref] = str(card.get("id"))

        for ref, label in desired.items():
            if not self._apply(ref, label, claimed[ref], report):
                card_id = claimed[ref]
                if card_id not in report.failed:
                    report.failed.append(card_id)
        return report

    def _apply(self, ref: Ref, label: str | None, card_id: str, report: Report) -> bool:
        """Write one object's labels; False means GitHub refused at least one.

        The caller needs the answer: an event batch is consumed once, so a
        batch whose writes were rejected must not be recorded as done.
        """
        state = self.gh.object_state(ref)
        if state is None:
            # An unreadable object leaves the labels exactly as unknown as a
            # rejected write does, so it counts the same way.
            return False
        # A closed object keeps whatever it has: the close-time cleanup is the
        # webhook's job, and re-adding a label to a merged PR would be a lie.
        if str(state.get("state") or "").lower() != "open":
            return True
        names = {item.get("name") for item in state.get("labels") or [] if isinstance(item, dict)}
        present = {name for name in names if isinstance(name, str)}
        flow = present & set(FLOW_LABELS)
        want = {label} if label else set()
        add, remove = sorted(want - flow), sorted(flow - want)
        if not add and not remove:
            return True
        parts = [f"-{name}" for name in remove] + [f"+{name}" for name in add]
        report.changes.append(f"{card_id} #{ref.number} {ref.kind}: {' '.join(parts)}")
        if self.dry_run:
            return True
        ok = True
        for name in remove:
            if not self.gh.remove_label(ref, name):
                ok = False
        for name in add:
            if not self.gh.add_label(ref, name):
                ok = False
        return ok


# ---- event cursor ----------------------------------------------------------


def payload_card(payload: dict) -> str | None:
    """The card id the firing event names directly, if it names one at all.

    The three lifecycle events carry the real card id in `extra.task_id`.
    `post_tool_call` carries the model's own argument there — usually absent,
    and `extra.task_id` is `effective_task_id` (`task_id or str(uuid4())`), a
    per-turn uuid. A uuid simply matches no card and costs one dict lookup;
    the rest of the work comes from the cursor, which is the point.
    """
    for container in (payload.get("tool_input"), payload.get("extra")):
        if not isinstance(container, dict):
            continue
        task_id = container.get("task_id")
        if isinstance(task_id, str) and task_id.strip():
            return task_id.strip()
    return None


def _events_once(config: dict, named: str | None, fallback: bool, dry_run: bool) -> int:
    board = Board(config)
    cards = board.cards()
    by_id = {card.get("id"): card for card in cards}

    cursor = read_cursor(config)
    batch: list[dict] = []
    if cursor is None:
        # Never start at 0: this board has thousands of historical events, and
        # replaying them is a `gh` rate-limit incident, not a repair.
        cursor = board.max_event_id()
        say(f"event cursor: none; initialised at {cursor} (history is not replayed)")
        if not dry_run:
            write_cursor(config, cursor)
    else:
        batch = board.events_since(cursor)

    pending = read_pending(config)
    retry = pending_retry_ids(pending)
    if retry:
        say(f"retry list: {len(retry)} card(s) whose label write failed on an earlier wake")
    wanted = list(dict.fromkeys([str(event["task_id"]) for event in batch]
                                + ([named] if named else []) + retry))
    known = [by_id[task_id] for task_id in wanted if task_id in by_id]
    unknown = [task_id for task_id in wanted if task_id not in by_id]
    if unknown:
        shown = ", ".join(unknown[:3]) + (", …" if len(unknown) > 3 else "")
        say(f"{len(unknown)} trigger id(s) name no card on this board ({shown}); cursor only")
    if batch:
        say(f"events: {len(batch)} status event(s) since {cursor}, {len(known)} card(s) to read")

    reconciler = Reconciler(config, cards=cards, board=board, dry_run=dry_run)
    report = reconciler.reconcile(known)
    say(report.line())

    # Labels first, cursor second: a crash in between replays this batch, and
    # the reconcile is idempotent. A rejected write is not consumed work either,
    # so the retry list is written *before* the cursor moves: if the cursor went
    # first, this batch would never be read again and the cards it named would
    # keep their stale labels until the tenth-wake sweep happened to reach them.
    if not dry_run:
        pending = note_failures(pending, report, {str(card.get("id")) for card in known})
        write_pending(config, pending)

    batch_ids = {str(event["task_id"]) for event in batch}
    held = [card_id for card_id in report.failed
            if card_id in batch_ids and pending.get(card_id, 0) < PENDING_RETRY_LIMIT]
    if batch and not dry_run:
        if held:
            say(f"cursor held at {cursor}: {len(held)} card(s) still owe a label write")
        else:
            write_cursor(config, int(batch[-1]["id"]))

    if fallback:
        extra = fallback_cards(cards, board.recent_event_task_ids())
        # The subset alone can strip a label a newer live card on the same
        # object still owns — that card is often `running`, so it is not in the
        # subset. Pull same-object peers into the one reconcile and let
        # `created_at` decide, as the full sweep does.
        targets = {ref for card in extra for ref in reconciler.refs_for(card)}
        picked_ids = {str(card.get("id") or "") for card in extra}
        expanded = list(extra) + [
            card for card in cards
            if str(card.get("id") or "") not in picked_ids
            and direct_ref(card) in targets
        ]
        say(f"fallback sweep: {len(extra)} card(s) + "
            f"{len(expanded) - len(extra)} same-object companion(s)")
        swept = reconciler.reconcile(expanded)
        say(swept.line())
        if not dry_run:
            write_pending(config, note_failures(read_pending(config), swept,
                                                {str(card.get("id")) for card in expanded}))
    return 0


def events_pass(config: dict, named: str | None = None, fallback: bool = False,
                dry_run: bool = False) -> int:
    """Read new events, reconcile their cards, advance the cursor.

    Under the same board-wide lock as every other pass: two hook children that
    read the same cursor would both do the work. A lost race marks the dirties
    and retries after the holder finishes — the cursor alone would eventually
    catch up on the next wake, but the wake that lost the race may be the last
    one (a completion, for instance).
    """
    holder = _lock(_path("lock"), blocking=False)
    if holder is None:
        mark_dirty(dirty_scope(named) if named else DIRTY_EVENTS)
        where = f"events card {named}" if named else "events"
        say(f"{where}: a reconcile is already running; marked dirty")
        return 0
    try:
        for _ in range(5):
            try:
                status = _events_once(config, named, fallback, dry_run)
            except BoardError as exc:
                say(f"[ERROR] {exc}")
                return 1
            if status != 0:
                return status
            pending = take_dirty()
            if pending is None:
                break
            named, fallback = _follow_dirty(pending, config, dry_run)
    finally:
        os.close(holder)
    return 0


def _follow_dirty(marker: str, config: dict, dry_run: bool) -> tuple[str | None, bool]:
    """Turn a dirty marker into the next event-pass scope.

    The holder has to honour the marker it was left, whichever kind of wake
    wrote it: a `--card` or `--full` child losing the lock leaves a card id or
    `full` behind, and only an event child leaves `events`.
    """
    kind, card_id = dirty_target(marker)
    if kind == DIRTY_FULL:
        say(f"events: a full sweep was pending too ({marker!r}); running it")
        try:
            review = Reconciler(config, dry_run=dry_run).run(DIRTY_FULL)
        except BoardError as exc:
            say(f"[ERROR] {exc}")
            return (None, False)
        say(review.line())
        return (None, False)
    if kind == DIRTY_EVENTS:
        say("events: another wake asked for the same batch; re-reading it")
        return (None, False)
    say(f"events: a direct card wake was pending too ({card_id})")
    return (card_id, False)


def reconcile_locked(scope: str, config: dict, dry_run: bool = False) -> int:
    """Run one reconcile under the board-wide lock, honouring a dirty marker.

    Two kinds of wake can lose this lock: another `--card` / `--full` run, and
    an event child (a hook's detached `--events` pass). The marker says which;
    `_events_once` is the only thing that consumes an event batch, so a holder
    that finds `events` pending has to run it rather than look for a card by
    that name.
    """
    holder = _lock(_path("lock"), blocking=False)
    if holder is None:
        # Never sleep outside the lock: the holder already covers this run, so
        # record that one is wanted after it and get out of the way.
        mark_dirty(dirty_scope(scope))
        say(f"scope={scope}: a reconcile is already running; marked dirty")
        return 0
    try:
        current = scope
        for _ in range(5):
            try:
                if current == DIRTY_EVENTS:
                    status = _events_once(config, None, False, dry_run)
                else:
                    status = 0
                    say(Reconciler(config, dry_run=dry_run).run(current).line())
            except BoardError as exc:
                say(f"[ERROR] {exc}")
                return 1
            if status != 0:
                return status
            pending = take_dirty()
            if pending is None:
                break
            if current == DIRTY_FULL:
                break           # a full sweep already covers whatever was asked for
            # Two pending cards collapse into the last one, which is the newest
            # state anyone asked about. The special scopes keep their meaning.
            kind, card_id = dirty_target(pending)
            if kind == DIRTY_FULL:
                current = DIRTY_FULL
            elif kind == DIRTY_EVENTS:
                current = DIRTY_EVENTS
            elif card_id:
                current = card_id
            else:
                break           # an empty marker: nothing left to honour
    finally:
        os.close(holder)
    return 0


# ---- hook mode -------------------------------------------------------------


def detach(named: str | None, fallback: bool, log, config_path: str) -> None:
    """Re-exec this script in its own session and return without waiting.

    The child must not inherit the hook's three pipes: `_spawn()` reads the
    hook's stdout/stderr to EOF, so a grandchild holding them makes the hook
    hang until `timeout` and then kills the reconcile mid-run.
    """
    argv = [sys.executable, SCRIPT, "--reconcile", "--once", "--config", config_path, "--events"]
    if named:
        argv += ["--card", named]
    if fallback:
        argv.append("--fallback")
    subprocess.Popen(
        argv,
        stdin=subprocess.DEVNULL,
        stdout=log,
        stderr=log,
        start_new_session=True,
        close_fds=True,
    )


def run_hook(config_path: str) -> None:
    global _STREAM
    try:
        # Read bytes and decode ourselves: a C locale must not turn a payload with
        # non-ASCII in it into "no payload".
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8", "replace") or "{}")
    except ValueError:
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    _STREAM = open(_path("log"), "a", encoding="utf-8", buffering=1)
    try:
        count = bump_counter()
        named = payload_card(payload)
        fallback = count % FULL_SWEEP_EVERY == 0
        say(f"trigger {count}: " + (f"card {named}" if named else "cursor only")
            + (f" + fallback (every {FULL_SWEEP_EVERY}th wake)" if fallback else ""))
        detach(named, fallback, _STREAM, config_path)
    except Exception as exc:                                  # never fails a tool call
        say(f"[ERROR] hook: {exc!r}")
    finally:
        _STREAM.flush()
    # os._exit: no atexit handlers, no flush of a stdout we never wrote, and no
    # chance of a forked helper holding the pipes. The exit code is always 0 —
    # a label sweep must never look like a failed tool call.
    os._exit(0)


# ---- CLI -------------------------------------------------------------------


def load_config(path: str) -> dict:
    if not os.path.exists(path):
        sys.exit(f"config not found: {path}\n(copy config.example.json to config.json first)")
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Reconcile weka flow labels against the board.")
    parser.add_argument("--reconcile", action="store_true", help="reconcile now (the only action)")
    parser.add_argument("--once", action="store_true", help="single pass; present for symmetry")
    parser.add_argument("--from-hook", action="store_true",
                        help="hook mode: read the payload on stdin, spawn a worker, exit")
    parser.add_argument("--events", action="store_true",
                        help="reconcile the cards named by new board events (the hook's child)")
    parser.add_argument("--fallback", action="store_true",
                        help="with --events: also run the every-tenth-wake repair sweep")
    parser.add_argument("--full", action="store_true", help="reconcile every card on the board")
    parser.add_argument("--card", metavar="ID", help="reconcile only this card")
    parser.add_argument("--dry-run", action="store_true", help="print the difference, write nothing")
    parser.add_argument("--config", default=DEFAULT_CONFIG, help=f"config path (default {DEFAULT_CONFIG})")
    args = parser.parse_args(argv)

    if args.from_hook:
        run_hook(args.config)
        return 0                                  # not reached: run_hook exits

    config = load_config(args.config)
    if args.events:
        return events_pass(config, named=args.card, fallback=args.fallback,
                           dry_run=args.dry_run)
    return reconcile_locked("full" if args.full or not args.card else args.card,
                            config, dry_run=args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
