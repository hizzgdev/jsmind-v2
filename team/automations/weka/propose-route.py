#!/usr/bin/env python3
"""Daily backlog-proposer gate (deployed copy under ~/.hermes/scripts/).

Zero-token: only when the jsmind-v2 queue is fully idle — no open issue, no
open PR, no running/review card — does this spawn the one-shot proposer agent
(`SOUL.propose.md`). Otherwise it exits silently and the cron run costs nothing.

Source of truth: `team/automations/weka/propose-route.py`. This copy under
~/.hermes/scripts/ is a deploy artifact — refresh it from master, same as the
SOUL files (see `team/automations/weka/groom-flow.md`). The repo lives at the
standing clone path `~/repos/jsmind-v2`.
"""
import os
import shutil
import subprocess
import sys

REPO_ROOT = os.path.expanduser("~/repos/jsmind-v2")
SOUL = os.path.join(REPO_ROOT, "team", "automations", "weka", "SOUL.propose.md")
GH = shutil.which("gh") or os.path.expanduser("~/.local/bin/gh")
HERMES = shutil.which("hermes") or os.path.expanduser("~/.local/bin/hermes")
DB = os.path.expanduser("~/.hermes/kanban/boards/jsmind-v2/kanban.db")


def _run(cmd):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        return (r.stdout or "").strip()
    except (OSError, subprocess.TimeoutExpired):
        # Any failure reads as "busy" — fail toward doing nothing, never toward
        # spending a proposal run on a state we could not read.
        return "1"


def _last_line(text):
    return (text or "").splitlines()[-1].strip() if (text or "").strip() else ""


def _idle():
    issues = _run([GH, "issue", "list", "--state", "open", "--limit", "1",
                   "--json", "number", "-q", "length"])
    prs = _run([GH, "pr", "list", "--state", "open", "--limit", "1",
                "--json", "number", "-q", "length"])
    cards = _last_line(_run(["sqlite3", f"file:{DB}?mode=ro",
                             "select count(*) from tasks where status in ('running','review');"]))
    return issues == "0" and prs == "0" and cards == "0"


def main():
    if not _idle():
        return 0  # busy or unreadable: stay silent, spend nothing
    if not os.path.exists(SOUL):
        print("[propose] SOUL.propose.md missing", file=sys.stderr)
        return 0
    try:
        subprocess.Popen(
            [HERMES, "-p", "default", "chat", "--query-file", SOUL,
             "--in", REPO_ROOT, "--oneshot", "--quiet"],
            stdin=subprocess.DEVNULL, start_new_session=True, close_fds=True,
        )
        print("[propose] queue idle — spawned the backlog proposer")
    except OSError as exc:
        print(f"[propose] not spawned: {exc}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
