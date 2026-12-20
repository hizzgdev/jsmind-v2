#!/usr/bin/env python3
"""Regression tests for the weka webhook: a human request is never dropped.

Standard library only, like the script under test. Run from the repository root:

    python3 -m unittest discover -s team/automations/weka -p 'test_*.py'

The invariant these tests pin down: a human comment on a PR whose newest card is
`done` (the AI has delivered it) must end in a new card, a comment on the PR's
open card, or a comment on the PR explaining why neither happened; a human
comment on a `weka` issue must end in a card for whoever is assigned, or a
comment on the issue saying why not. "Nothing happened" is the bug, so every
assertion here is about a side effect, never about a log line.
"""
import importlib.util
import os
import sqlite3
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))


def _load_webhook():
    """Import `github-webhook.py`, whose name is not a valid module name."""
    path = os.path.join(HERE, "github-webhook.py")
    spec = importlib.util.spec_from_file_location("weka_webhook", path)
    assert spec is not None and spec.loader is not None, f"cannot load {path}"
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


weka_webhook = _load_webhook()

PR_NUMBER = 151
PR_TITLE = "fix(arranger): correct cousin spacing calculation"
ISSUE_NUMBER = 223
ISSUE_TITLE = "Deliver GitHub comments to cards in every state"
CONFIG = {
    "target_label": "weka",
    "groom_label": "grooming",
    "assignee": "cody",
    "human_login": "hizzgdev",
    "bot_login": "zzgbot",
    "kanban_board": "test-board",
}
GROOM = {"groom_board": "groom-board", "groom_assignee": "scout"}


def pr_payload(labels=("weka",), state="open", number=PR_NUMBER, action="created"):
    """The slice of a GitHub payload `_create_rework_card()` reads."""
    return {
        "action": action,
        "pull_request": {
            "number": number,
            "title": PR_TITLE,
            "html_url": f"https://github.com/hizzgdev/jsmind-v2/pull/{number}",
            "state": state,
            "labels": [{"name": name} for name in labels],
            "head": {"ref": "fix/arranger-cousin-spacing"},
        },
    }


def comment_payload(body, number=PR_NUMBER, login="hizzgdev"):
    """An `issue_comment.created` payload for a comment on a PR."""
    payload = pr_payload()
    payload["issue"] = {
        **payload["pull_request"],
        "pull_request": {"url": f"https://api.github.com/repos/o/r/pulls/{number}"},
    }
    payload["comment"] = {
        "id": 1,
        "body": body,
        "user": {"login": login},
        "html_url": f"https://github.com/hizzgdev/jsmind-v2/pull/{number}#issuecomment-1",
    }
    return payload


def review_payload(state="changes_requested", number=PR_NUMBER, review_id=9):
    """A `pull_request_review.submitted` payload from the human."""
    payload = pr_payload(number=number)
    payload["action"] = "submitted"
    payload["review"] = {
        "id": review_id,
        "state": state,
        "body": "please fix the spacing on the right side",
        "html_url": f"https://github.com/hizzgdev/jsmind-v2/pull/{number}#pullrequestreview-{review_id}",
        "user": {"login": "hizzgdev"},
    }
    return payload


def inline_payload(path="src/arranger.ts", line=42, number=PR_NUMBER, comment_id=5):
    """A `pull_request_review_comment.created` payload from the human."""
    payload = pr_payload(number=number)
    payload["action"] = "created"
    payload["comment"] = {
        "id": comment_id,
        "body": "this line reads wrong",
        "path": path,
        "line": line,
        "user": {"login": "hizzgdev"},
        "html_url": f"https://github.com/hizzgdev/jsmind-v2/pull/{number}#discussion_r{comment_id}",
    }
    return payload


def issue_payload(assignees=("hizzgdev",), labels=("weka",), state="open", number=ISSUE_NUMBER):
    """The slice of a GitHub issue payload the issue-comment path reads."""
    return {
        "number": number,
        "title": ISSUE_TITLE,
        "html_url": f"https://github.com/hizzgdev/jsmind-v2/issues/{number}",
        "state": state,
        "labels": [{"name": name} for name in labels],
        "assignees": [{"login": login} for login in assignees],
    }


def issue_comment_payload(body="这一段需求再确认一下", *, assignees=("hizzgdev",),
                          labels=("weka",), state="open", login="hizzgdev",
                          comment_id=77, number=ISSUE_NUMBER):
    """An `issue_comment.created` payload for a comment on a plain issue.

    No `pull_request` key on the issue: that absence is exactly what used to
    make `handle_issue_comment` return before doing anything.
    """
    return {
        "action": "created",
        "issue": issue_payload(assignees=assignees, labels=labels, state=state, number=number),
        "comment": {
            "id": comment_id,
            "body": body,
            "user": {"login": login},
            "html_url": f"https://github.com/hizzgdev/jsmind-v2/issues/{number}#issuecomment-{comment_id}",
        },
    }


def closed_pr_payload(merged=True, labels=("weka",), number=PR_NUMBER):
    """A `pull_request.closed` payload: the slice `handle_pr` reads."""
    payload = pr_payload(labels=labels, state="closed", number=number, action="closed")
    payload["pull_request"]["merged"] = merged
    payload["sender"] = {"login": "hizzgdev"}
    return payload


class FakeWeka(weka_webhook.Weka):
    """A Weka that records its side effects instead of performing them."""

    def __init__(self, cards=(), busy=(), kanban_ok=True, groom_cards=(), config=None,
                 latest=None, fail_verbs=()):
        super().__init__({**CONFIG, **(config or {})})
        self.cards = list(cards)              # values open_card_for() should return
        self.groom_cards = list(groom_cards)  # the same, on the groom board
        self.busy = list(busy)                # values busy_cards() should return
        # Per-verb failures: `kanban_ok` is the all-or-nothing switch, this is
        # the one call in a sequence that GitHub/Hermes refuses.
        self.fail_verbs = tuple(fail_verbs)
        # The rework gate. Default is the state a human comment normally arrives
        # in: the newest card for the number is `done`, i.e. the AI delivered.
        self.latest = list(latest) if latest is not None else [("t_delivered", "done")]
        self.kanban_ok = kanban_ok
        self.kanban_calls = []
        self.board_calls = []                 # (args, board) for every kanban call
        self.object_comments = []             # (number, body) visible on GitHub
        self.reconciled = []                  # card ids handed to labels.py
        self.lookups = []                     # ("open"|"latest", number, branch) asked
        self.pr_ref_lookups = []               # (card_id, pr number) asked of the batch

    def reconcile_card(self, card_id):
        # The real one spawns a subprocess; here the card id is the side effect.
        self.reconciled.append(card_id)

    def kanban(self, *args, board=None):
        self.kanban_calls.append(args)
        self.board_calls.append((args, board))
        if args and args[0] in self.fail_verbs:
            return False
        if self.kanban_ok and args and args[0] == "create" and board:
            # The groom board grows a card the very next lookup must find: the
            # caller appends the batch line by reading the board back after the
            # create, precisely because `kanban create` hands back no task id.
            self.groom_cards.append((f"t_created_{len(self.kanban_calls)}", "ready"))
        return self.kanban_ok

    def open_card_for(self, number, board=None, branch=None):
        # Any board argument is the groom board here; None is the flow's own.
        self.lookups.append(("open", number, branch))
        pool = self.groom_cards if board else self.cards
        return pool[0] if pool else None

    def latest_card_for(self, number, board=None, branch=None):
        # The rework gate: `(card_id, status)` of the newest card for the number.
        self.lookups.append(("latest", number, branch))
        return self.latest[0] if self.latest else None

    def open_groom_card(self):
        # One stream on the groom board: the first entry stands for it.
        return self.groom_cards[0] if self.groom_cards else None

    def ready_groom_card(self):
        # Only an un-started card joins a batch; `groom_cards=` decides which
        # status the fake is standing in for.
        card = self.groom_cards[0] if self.groom_cards else None
        return card if card and card[1] == "ready" else None

    def pr_ref_exists(self, card_id, number):
        # Answers from the appends this fake has already recorded, which is what
        # makes a redelivery test observable: the second call sees the first's
        # comment and must not write a second one.
        self.pr_ref_lookups.append((card_id, number))
        return any(args[0] == "comment" and args[2] == f"pr/{number}"
                   for args in self.kanban_calls)

    def busy_cards(self):
        return self.busy

    def comment_on_object(self, number, body):
        self.object_comments.append((number, body))
        return True

    def _run(self, cmd) -> tuple[int, str]:
        # A subprocess here means a test run would post to GitHub or touch git:
        # every method that reaches out has to be intercepted explicitly.
        raise AssertionError(f"FakeWeka must not run a subprocess: {cmd}")

    # -- assertions helpers --------------------------------------------------

    def creates(self):
        return [call for call in self.kanban_calls if call[0] == "create"]

    def card_comments(self):
        return [call for call in self.kanban_calls if call[0] == "comment"]

    def comment_boards(self):
        return [board for args, board in self.board_calls if args[0] == "comment"]

    def create_boards(self):
        return [board for args, board in self.board_calls if args[0] == "create"]

    def create_keys(self):
        return [args[args.index("--idempotency-key") + 1] for args in self.creates()]

    def trigger(self, text="this branch spacing is off, please re-check"):
        self._create_rework_card(
            pr_payload(),
            event="issue_comment.created",
            actor="hizzgdev",
            text=text,
            ref_url=f"https://github.com/hizzgdev/jsmind-v2/pull/{PR_NUMBER}#issuecomment-1",
            idem_key="gh-pr-151-comment-1",
        )


class RealBoardWeka(FakeWeka):
    """A `FakeWeka` whose two card lookups are the real SQL, on a real board.

    `FakeWeka` stubs both of them, which is how a title-only query on `#<pr>:`
    passed the whole suite while answering None on the live board for the card
    that owned the PR. Only the side effects are faked here.
    """

    open_card_for = weka_webhook.Weka.open_card_for
    latest_card_for = weka_webhook.Weka.latest_card_for

    def __init__(self, db_path, **kwargs):
        self._test_db = str(db_path)
        super().__init__(**kwargs)

    def _board_db(self, board=None):
        return self._test_db


BOARD_SCHEMA = """
CREATE TABLE tasks (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    body        TEXT,
    assignee    TEXT,
    status      TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    branch_name TEXT
);
"""


def make_board(rows):
    """A temp kanban.db holding just the columns the gate reads.

    `rows` are `(id, title, status, created_at, branch_name)`.
    """
    tmp = tempfile.TemporaryDirectory()
    path = os.path.join(tmp.name, "kanban.db")
    db = sqlite3.connect(path)
    try:
        db.executescript(BOARD_SCHEMA)
        for row in rows:
            db.execute(
                "INSERT INTO tasks (id, title, status, created_at, branch_name) "
                "VALUES (?,?,?,?,?)", row,
            )
        db.commit()
    finally:
        db.close()
    return tmp, path


HEAD_REF = "fix/arranger-cousin-spacing"


class ARunningCardElsewhereTests(unittest.TestCase):
    """The regression: capacity used to be read as "drop the request"."""

    def test_a_running_card_on_the_board_does_not_swallow_the_rework(self):
        busy = [("t_57c8763e", "running", "#149: some other work")]
        weka = FakeWeka(busy=busy)

        weka.trigger()

        creates = weka.creates()
        self.assertEqual(
            len(creates), 1,
            "a card running elsewhere is the dispatcher's problem, not a reason to drop "
            f"the human request; calls={weka.kanban_calls} comments={weka.object_comments}",
        )
        self.assertTrue(creates[0][1].startswith(f"#{PR_NUMBER}: Rework — "), creates[0][1])
        self.assertEqual(weka.object_comments, [], "a created card needs no excuse on the PR")

    def test_a_card_in_review_does_not_swallow_the_rework(self):
        weka = FakeWeka(busy=[("t_1", "review", "#150: Rework — something")])

        weka.trigger()

        self.assertEqual(len(weka.creates()), 1)


class RefusalsAreVisibleTests(unittest.TestCase):
    """Whatever still refuses has to say so where the human can read it."""

    def test_a_failed_create_is_reported_on_the_pr(self):
        weka = FakeWeka(kanban_ok=False)

        weka.trigger()

        self.assertTrue(
            weka.object_comments,
            "hermes kanban create returned False; the request is in no queue, so the PR "
            "must say so instead of nothing",
        )
        self.assertIn("返工卡失败", weka.object_comments[0][1])
        self.assertEqual(weka.object_comments[0][0], PR_NUMBER)

    def test_a_pr_whose_latest_card_is_archived_says_why_on_the_pr(self):
        # The gate is the newest card's status: archived means the flow gave up
        # on this number, so a human comment is not a rework request.
        weka = FakeWeka(latest=[("t_old", "archived")])

        weka._create_rework_card(
            pr_payload(labels=("weka", "weka-reviewing")),
            event="issue_comment.created",
            actor="hizzgdev",
            text="please also handle the edge case",
            ref_url="",
            idem_key="gh-pr-151-comment-2",
        )

        self.assertEqual(weka.creates(), [])
        self.assertTrue(weka.object_comments, "the kept gate must explain itself on the PR")
        self.assertIn("不是 `done`", weka.object_comments[0][1])

    def test_a_pr_with_no_card_at_all_is_ignored_on_the_pr(self):
        # No card for the number: this PR never entered the flow. It still gets
        # an explanation because it carries `weka`, so a human is not left
        # wondering.
        weka = FakeWeka(latest=[])

        weka._create_rework_card(
            pr_payload(), event="issue_comment.created", actor="hizzgdev",
            text="anything?", ref_url="", idem_key="k",
        )

        self.assertEqual(weka.creates(), [])
        self.assertEqual(len(weka.object_comments), 1)
        self.assertIn("没有卡", weka.object_comments[0][1])

    def test_a_done_card_is_what_opens_the_gate(self):
        weka = FakeWeka(latest=[("t_delivered", "done")])

        weka.trigger()

        self.assertEqual(len(weka.creates()), 1, weka.kanban_calls)
        self.assertEqual(weka.object_comments, [], "a created card needs no excuse")

    def test_an_unrelated_pr_is_not_replied_to(self):
        # No card and no `weka` label: not this flow's thread.
        weka = FakeWeka(latest=[])
        payload = pr_payload(labels=("bug",), number=77)

        weka._create_rework_card(
            payload, event="issue_comment.created", actor="hizzgdev",
            text="thanks", ref_url="", idem_key="k",
        )

        self.assertEqual(weka.creates(), [])
        self.assertEqual(weka.object_comments, [], "weka must not comment on PRs it never owned")

    def test_a_closed_pr_is_not_replied_to(self):
        # `handle_pr` completes the card at close, so the board gate would read
        # `done`; the state check is what keeps a merged PR from getting a card.
        weka = FakeWeka()
        payload = pr_payload(labels=("weka",), state="closed")

        weka._create_rework_card(
            payload, event="issue_comment.created", actor="hizzgdev",
            text="thanks for the fix", ref_url="", idem_key="k",
        )

        self.assertEqual(weka.creates(), [])
        self.assertEqual(weka.object_comments, [], "a merged PR has nothing left to rework")


class TheGateFindsTheCardThatOpenedThePrTests(unittest.TestCase):
    """The gate on a real SQLite board: the PR number is not the card's number.

    Cards are titled with the issue they were opened for (`#304: …`), so PR #151
    has no card whose title starts `#151:` until a rework card exists. The branch
    is the second key, and the title-only query that shipped first answered None
    for the card that owned the PR — so every PR's first human rework request was
    refused as "this PR has no card", and only a PR reworked once before could be
    reworked again.
    """

    def weka(self, rows, **kwargs):
        tmp, path = make_board(rows)
        self.addCleanup(tmp.cleanup)
        return RealBoardWeka(path, **kwargs)

    def test_the_running_card_that_opened_the_pr_absorbs_the_comment(self):
        weka = self.weka(
            [("t_304", "#304: fix(weka): flow labels", "running", 1000, HEAD_REF)],
            latest=[],
        )

        weka.trigger()

        self.assertEqual(weka.creates(), [], "the card that opened this PR is still open")
        self.assertEqual([call[1] for call in weka.card_comments()], ["t_304"])
        self.assertEqual(weka.object_comments, [])

    def test_a_done_card_that_opened_the_pr_opens_the_gate(self):
        weka = self.weka([("t_304", "#304: fix(weka): flow labels", "done", 1000, HEAD_REF)])

        weka.trigger()

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        self.assertTrue(creates[0][1].startswith(f"#{PR_NUMBER}: Rework — "), creates[0][1])

    def test_an_archived_card_is_explained_on_the_pr(self):
        weka = self.weka(
            [("t_304", "#304: fix(weka): flow labels", "archived", 1000, HEAD_REF)],
            latest=[],
        )

        weka.trigger()

        self.assertEqual(weka.creates(), [])
        self.assertEqual(len(weka.object_comments), 1)
        self.assertIn("不是 `done`", weka.object_comments[0][1])

    def test_no_card_at_all_is_explained_on_the_pr(self):
        weka = self.weka([])

        weka.trigger()

        self.assertEqual(weka.creates(), [])
        self.assertIn("没有卡", weka.object_comments[0][1])

    def test_a_rework_card_still_wins_by_its_title(self):
        # The union is read newest-first, so the newer rework card beats the
        # older issue card that opened the PR.
        weka = self.weka([
            ("t_304", "#304: fix(weka): flow labels", "done", 1000, HEAD_REF),
            ("t_rework", f"#{PR_NUMBER}: Rework — fix(arranger)", "ready", 2000, ""),
        ])

        weka.trigger()

        self.assertEqual(weka.creates(), [], "one open card per number")
        self.assertEqual([call[1] for call in weka.card_comments()], ["t_rework"])

    def test_a_card_on_another_branch_is_not_claimed(self):
        # The branch key must not turn every card into an owner: this one is on
        # `#304`, and its branch is not PR #151's head ref.
        weka = self.weka(
            [("t_304", "#304: fix(weka): flow labels", "done", 1000, "jsmind-v2/t_304-other")],
            latest=[],
        )

        weka.trigger()

        self.assertEqual(weka.creates(), [])
        self.assertIn("没有卡", weka.object_comments[0][1])


class TheHeadRefLookupTests(unittest.TestCase):
    """`issue_comment` on a PR carries the issue object, which has no `head`."""

    class GhWeka(RealBoardWeka):
        def __init__(self, db_path, rc=0, head_ref=HEAD_REF, **kwargs):
            self.rc, self.head_ref, self.commands = rc, head_ref, []
            super().__init__(db_path, **kwargs)

        def repo_slug(self):
            return "hizzgdev/jsmind-v2"

        def _run(self, cmd):
            self.commands.append(list(cmd))
            return self.rc, self.head_ref

    def make(self, **kwargs):
        tmp, path = make_board([("t_304", "#304: fix(weka): flow labels", "done", 1000, HEAD_REF)])
        self.addCleanup(tmp.cleanup)
        return self.GhWeka(path, **kwargs)

    def trigger_without_head(self, weka):
        payload = comment_payload("please rework this")
        # A real `issue_comment` payload carries the *issue* object at the top
        # level; the PR fields live under `issue` and there is no `head` there.
        del payload["pull_request"]
        del payload["issue"]["head"]
        weka.handle_issue_comment(payload)

    def test_the_branch_is_read_when_the_payload_does_not_carry_it(self):
        weka = self.make()

        self.trigger_without_head(weka)

        self.assertEqual(len(weka.commands), 1, weka.commands)
        self.assertEqual(
            weka.commands[0][2:],
            [f"repos/hizzgdev/jsmind-v2/pulls/{PR_NUMBER}", "-q", ".head.ref"],
            "one gh read, and it asks for the head ref rather than the whole PR",
        )
        self.assertEqual(len(weka.creates()), 1, weka.kanban_calls)

    def test_a_failed_read_falls_back_to_the_title_key(self):
        weka = self.make(rc=1, head_ref="HTTP 404: Not Found")

        self.trigger_without_head(weka)

        self.assertEqual(weka.creates(), [], "no branch, so the title is the only key")
        self.assertIn("没有卡", weka.object_comments[0][1])


class AnOpenCardAbsorbsTheCommentTests(unittest.TestCase):
    def test_the_open_card_receives_the_feedback_text(self):
        weka = FakeWeka(cards=[("t_rework", "running")])

        weka.trigger(text="the label on line 42 is wrong")

        self.assertEqual(weka.creates(), [], "one open card per number: no second card")
        comments = weka.card_comments()
        self.assertEqual(len(comments), 1)
        self.assertEqual(comments[0][1], "t_rework")
        self.assertIn("the label on line 42 is wrong", comments[0][2])
        self.assertEqual(weka.comment_boards(), [None],
                         "a PR card lives on this flow's board, so no --board override")

    def test_a_card_still_absorbs_the_comment_whatever_the_labels(self):
        """The card lookup comes first, so labels cannot hide a live card."""
        weka = FakeWeka(cards=[("t_rework", "running")])
        payload = pr_payload(labels=())

        weka._create_rework_card(
            payload, event="issue_comment.created", actor="hizzgdev",
            text="and this one too", ref_url="", idem_key="k",
        )

        self.assertEqual(len(weka.card_comments()), 1)
        self.assertEqual(weka.object_comments, [], "no refusal note: the request was absorbed")

    def test_a_failed_append_is_reported_on_the_pr(self):
        weka = FakeWeka(cards=[("t_rework", "running")], kanban_ok=False)

        weka.trigger()

        self.assertTrue(weka.object_comments, "the comment on the card failed too: say it on the PR")


class IssueCommentRoutingTests(unittest.TestCase):
    """A comment on a plain issue used to leave `handle_issue_comment` at once."""

    def test_a_human_assigned_issue_creates_a_scout_card_on_the_groom_board(self):
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        create = creates[0]
        self.assertEqual(create[1], f"#{ISSUE_NUMBER}: {ISSUE_TITLE}")
        self.assertEqual(create[create.index("--assignee") + 1], "scout")
        self.assertEqual(weka.create_boards(), ["groom-board"])
        self.assertIn("这一段需求再确认一下", create[create.index("--body") + 1])
        self.assertNotIn(
            "--workspace", create,
            "a conversation about an issue is not a code task: no checkout of the repo",
        )
        self.assertEqual(weka.object_comments, [], "a created card needs no excuse")

    def test_a_scout_filed_grooming_issue_creates_a_scout_card_without_the_trigger_label(self):
        # scout deliberately leaves `weka` off; `grooming` alone is still weka's
        # queue, so the owner's answer reaches the scout conversation.
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(labels=("grooming",)))

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        create = creates[0]
        self.assertEqual(create[create.index("--assignee") + 1], "scout")
        self.assertEqual(weka.create_boards(), [GROOM["groom_board"]])
        self.assertEqual(weka.object_comments, [], "a created card needs no excuse")

    def test_an_unconfigured_groom_branch_is_skipped_with_a_trace(self):
        weka = FakeWeka()          # no groom_board / groom_assignee

        weka.handle_issue_comment(issue_comment_payload())

        self.assertEqual(weka.creates(), [], "the branch stays off until it is configured")
        self.assertEqual(len(weka.object_comments), 1)
        self.assertEqual(weka.object_comments[0][0], ISSUE_NUMBER)
        self.assertIn("groom_board", weka.object_comments[0][1])

    def test_a_bot_assigned_issue_reuses_the_rework_path(self):
        weka = FakeWeka()

        weka.handle_issue_comment(issue_comment_payload(assignees=("zzgbot",)))

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        create = creates[0]
        self.assertTrue(create[1].startswith(f"#{ISSUE_NUMBER}: Rework — "), create[1])
        self.assertEqual(create[create.index("--assignee") + 1], "cody")
        self.assertEqual(weka.create_boards(), [None], "the implementation board")
        self.assertIn("--project", create, "an implementation card still gets a worktree")
        self.assertEqual(weka.object_comments, [])

    def test_an_unassigned_issue_gets_a_trace_and_no_card(self):
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(assignees=()))

        self.assertEqual(weka.creates(), [])
        self.assertEqual(len(weka.object_comments), 1)
        note = weka.object_comments[0][1]
        self.assertIn("zzgbot", note)
        self.assertIn("hizzgdev", note)

    def test_an_issue_without_the_label_stays_silent(self):
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(labels=("bug",)))

        self.assertEqual(weka.kanban_calls, [])
        self.assertEqual(
            weka.object_comments, [],
            "weka does not answer a thread nobody handed to it",
        )

    def test_a_closed_issue_without_a_card_creates_nothing(self):
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(state="closed"))

        self.assertEqual(weka.kanban_calls, [])
        self.assertEqual(
            weka.object_comments, [],
            "a closed issue has no next step for the human to take",
        )

    def test_an_open_card_absorbs_the_issue_comment(self):
        weka = FakeWeka(cards=[("t_issue", "running")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        self.assertEqual(weka.creates(), [], "one open card per number: no second card")
        comments = weka.card_comments()
        self.assertEqual(len(comments), 1)
        self.assertEqual(comments[0][1], "t_issue")
        self.assertIn("这一段需求再确认一下", comments[0][2])

    def test_a_card_still_absorbs_the_comment_after_the_label_was_stripped(self):
        """The card lookup is before the assignee fork, so labels cannot hide it."""
        weka = FakeWeka(cards=[("t_issue", "running")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(labels=("bug",)))

        self.assertEqual(weka.creates(), [], "the running card owns the number")
        self.assertEqual(weka.card_comments()[0][1], "t_issue")
        self.assertEqual(weka.object_comments, [], "no refusal note: the card took the comment")

    def test_a_closed_issue_keeps_feeding_the_card_that_is_still_open(self):
        """`Closes #N` closes the issue while the work is still on the board."""
        weka = FakeWeka(cards=[("t_issue", "review")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(state="closed"))

        self.assertEqual(weka.creates(), [])
        self.assertEqual(weka.card_comments()[0][1], "t_issue")

    def test_the_groom_card_takes_a_comment_on_a_closed_issue(self):
        weka = FakeWeka(groom_cards=[("t_scout", "running")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(state="closed"))

        self.assertEqual(weka.creates(), [], "the scout card on its board owns the number")
        self.assertEqual(weka.card_comments()[0][1], "t_scout")
        self.assertEqual(
            weka.comment_boards(), [GROOM["groom_board"]],
            "the comment is addressed at the board the card was found on; the CLI "
            "resolves the task inside that board's own database",
        )
        self.assertEqual(weka.object_comments, [], "no false 'append failed' trace")

    def test_the_implementation_card_wins_when_both_boards_hold_one(self):
        weka = FakeWeka(cards=[("t_issue", "running")],
                        groom_cards=[("t_scout", "running")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        self.assertEqual(weka.card_comments()[0][1], "t_issue",
                         "the card that is writing code hears the human first")
        self.assertEqual(weka.comment_boards(), [None],
                         "the implementation card lives on this flow's board")

    def test_a_second_comment_continues_the_groom_conversation(self):
        weka = FakeWeka(groom_cards=[("t_scout", "blocked")], config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        self.assertEqual(weka.creates(), [], "the scout card on its board owns the number")
        self.assertEqual(weka.card_comments()[0][1], "t_scout")
        self.assertEqual(weka.comment_boards(), [GROOM["groom_board"]])

    def test_a_failed_scout_create_is_reported_on_the_issue(self):
        weka = FakeWeka(kanban_ok=False, config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        self.assertTrue(weka.object_comments, "the request is in no queue: say so on the issue")
        self.assertIn("groom 卡失败", weka.object_comments[0][1])

    def test_weka_does_not_answer_its_own_trace_on_an_issue(self):
        weka = FakeWeka(config=GROOM)
        payload = issue_comment_payload(f"{weka_webhook.TRACE_MARKER}\n这条评论没有进卡")

        weka.handle_issue_comment(payload)

        self.assertEqual(weka.kanban_calls, [])
        self.assertEqual(weka.object_comments, [])

    def test_a_comment_from_someone_else_is_ignored(self):
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload(login="randomuser"))

        self.assertEqual(weka.kanban_calls, [])
        self.assertEqual(weka.object_comments, [])


class DedupeWeka(FakeWeka):
    """Models `hermes kanban create --idempotency-key` and the card it leaves.

    `create_task()` returns the existing task instead of a duplicate, and the CLI
    exits 0 for that, which is why a redelivery must not read as a failure.

    The card the first delivery created is open by the time the second arrives,
    so `open_card_for()` has to see it — that is what the second delivery
    actually does, and it is how the note below gets appended.
    """

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.keys = set()
        self.created_titles = []

    def kanban(self, *args, board=None):
        if args[0] == "create":
            key = args[args.index("--idempotency-key") + 1]
            if key in self.keys:
                return True
            self.keys.add(key)
            self.created_titles.append(args[1])
            # `board=None` is this flow's own board; anything else is the groom board.
            pool = self.groom_cards if board else self.cards
            pool.append((f"t_created_{len(self.created_titles)}", "ready"))
        return super().kanban(*args, board=board)


class RedeliveryTests(unittest.TestCase):
    """A redelivered comment must not create a second card.

    What it does do is append a second note: by the time GitHub redelivers, the
    card from the first delivery is open, so the delivery lands on the
    "already has a card" branch. The idempotency key guards the create, not the
    append — the known limit the README records, pinned here so nobody reads the
    class name as a stronger promise.
    """

    def test_a_redelivered_issue_comment_creates_one_card_and_repeats_the_note(self):
        weka = DedupeWeka(config=GROOM)
        payload = issue_comment_payload()

        weka.handle_issue_comment(payload)
        weka.handle_issue_comment(payload)

        self.assertEqual(len(weka.created_titles), 1, weka.kanban_calls)
        self.assertEqual(weka.create_keys()[0], f"gh-issue-{ISSUE_NUMBER}-comment-77")
        self.assertEqual(weka.object_comments, [], "a deduplicated create is not a failure")
        # Second delivery: one note on the card the first one created, on the
        # board that card lives on.
        self.assertEqual(len(weka.card_comments()), 1, weka.kanban_calls)
        self.assertIn("这一段需求再确认一下", weka.card_comments()[0][2])
        self.assertEqual(weka.comment_boards(), ["groom-board"])


class ClosedPRWeka(FakeWeka):
    """FakeWeka that records the close-path side effects instead of running them.

    `close_events` is one ordered list across all three steps on purpose: the
    order between cleanup and the groom card is itself the contract (a card that
    cannot be created must not cost the worktree removal that precedes it), and
    three separate lists would let the calls be swapped without a red test.
    """

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.cleaned = []
        self.stripped = []
        self.close_events = []

    def cleanup_branch(self, branch, merged):
        self.close_events.append("cleanup")
        self.cleaned.append((branch, merged))

    def strip_labels(self, number, labels):
        self.close_events.append("strip")
        self.stripped.append((number, tuple(labels)))

    def _queue_groom_for_pr(self, number, pr, payload, labels):
        self.close_events.append("create")
        return super()._queue_groom_for_pr(number, pr, payload, labels)


class GroomAfterPRCloseTests(unittest.TestCase):
    """A merged close joins the batch card, or starts one.

    Only a merge lands code, and the follow-ups it leaves behind are what scout
    files issues for; an abandoned close is not queued at all, because nothing
    landed and its issue goes back to the pool by itself. Intake joins a card
    still in `ready` and starts a fresh one otherwise: a card a worker has
    claimed has already been read past, so a number appended then is lost.
    """

    def test_a_merged_pr_queues_a_scout_card_on_the_groom_board(self):
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(closed_pr_payload(merged=True))

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        create = creates[0]
        self.assertEqual(create[1], f"#{PR_NUMBER}: Groom — {PR_TITLE}")
        self.assertEqual(create[create.index("--assignee") + 1], "scout")
        self.assertEqual(weka.create_boards(), [GROOM["groom_board"]])
        self.assertEqual(weka.create_keys(), [f"gh-pr-{PR_NUMBER}-closed"])
        self.assertNotIn(
            "--workspace", create,
            "scout reads documents and writes an issue: a checkout of this repo buys nothing",
        )
        body = create[create.index("--body") + 1]
        self.assertIn("SOUL.scout.md", body)
        self.assertNotIn(
            str(PR_NUMBER), body,
            "the body names no PR: the batch lives in the comments, the triggering one included",
        )
        self.assertEqual(weka.object_comments, [], "a created card needs no excuse on the PR")
        # The first number lands as the card's first comment, not in its body.
        comments = weka.card_comments()
        self.assertEqual(len(comments), 1, weka.kanban_calls)
        self.assertEqual(comments[0][2], f"pr/{PR_NUMBER}")
        self.assertEqual(weka.comment_boards(), [GROOM["groom_board"]])

    def test_cleanup_runs_before_the_groom_card(self):
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(weka.cleaned, [("fix/arranger-cousin-spacing", True)])
        self.assertEqual(weka.stripped, [(PR_NUMBER, ("weka",))])
        self.assertEqual(
            weka.close_events, ["cleanup", "strip", "create"],
            "cleanup must land before the card create: the branches and labels are "
            "gone whatever the create does",
        )

    def test_a_closed_unmerged_pr_queues_no_scout_card(self):
        """Nothing landed, so there is no follow-up for scout to reconcile.

        An abandoned PR frees its issue by itself — that is cleanup's job, not a
        batch card's. A card raised here is read by a worker that then finds no
        merged code to look at, which costs a turn and buys nothing.
        """
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(closed_pr_payload(merged=False))

        self.assertEqual(weka.creates(), [], "an abandoned close must not start a batch")
        self.assertEqual(weka.card_comments(), [], "and must not join one either")
        self.assertEqual(
            weka.close_events, ["cleanup", "strip"],
            "cleanup and the label strip still run; only the card is skipped",
        )
        self.assertEqual(
            weka.cleaned, [("fix/arranger-cousin-spacing", False)],
            "an unmerged close keeps the local branch",
        )
        self.assertEqual(weka.stripped, [(PR_NUMBER, ("weka",))])

    def test_a_ready_groom_card_takes_the_close_as_an_entry(self):
        """A card no worker has claimed yet *is* the batch: the number joins it."""
        weka = ClosedPRWeka(groom_cards=[("t_scout", "ready")], config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(weka.creates(), [], "a ready card is still this flow's open batch")
        comments = weka.card_comments()
        self.assertEqual(len(comments), 1, weka.kanban_calls)
        self.assertEqual(comments[0][1], "t_scout")
        self.assertEqual(comments[0][2], f"pr/{PR_NUMBER}")
        self.assertEqual(
            weka.comment_boards(), [GROOM["groom_board"]],
            "the comment is addressed at the board the card was found on",
        )

    def test_the_entry_carries_no_link(self):
        """`check_respawn_guard` freezes a card whose comments hold a PR URL.

        One link per close kept the one groom card from starting for six days
        (`team/automations/weka/groom-flow.md`). The number alone says the same
        thing and cannot be read as "this card already opened a PR".
        """
        weka = ClosedPRWeka(groom_cards=[("t_scout", "ready")], config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertNotIn("github.com", weka.card_comments()[0][2])

    def test_a_running_groom_card_is_not_joined(self):
        """A running card is steered live, but a number can race the wrap-up.

        `inject_new_comments_from_env` does deliver mid-run comments, so the note
        is not silently dropped at write time. What it cannot promise is that the
        worker still processes it: one steered in while the worker is finishing
        lands in a turn that completes anyway. A fresh card has no such window.
        """
        weka = ClosedPRWeka(groom_cards=[("t_scout", "running")], config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(
            weka.card_comments(), [],
            "a number appended to a running card is a note nobody reads",
        )
        self.assertEqual(len(weka.creates()), 1)
        self.assertEqual(weka.create_boards(), [GROOM["groom_board"]])

    def test_a_redelivered_close_does_not_repeat_the_entry(self):
        weka = ClosedPRWeka(groom_cards=[("t_scout", "ready")], config=GROOM)

        weka.handle_pr(closed_pr_payload())
        weka.handle_pr(closed_pr_payload())

        self.assertEqual(len(weka.card_comments()), 1, weka.kanban_calls)
        self.assertEqual(len(weka.pr_ref_lookups), 2, "each delivery asks the card first")

    def test_the_new_card_body_is_constant(self):
        """No trigger snapshot, no URL, no number: one fixed string."""
        first_close = ClosedPRWeka(config=GROOM)
        first_close.handle_pr(closed_pr_payload(merged=True))
        other = closed_pr_payload(merged=True, number=PR_NUMBER + 1)
        other["pull_request"]["title"] = "a different PR entirely"
        second_close = ClosedPRWeka(config=GROOM)
        second_close.handle_pr(other)

        first = first_close.creates()[0]
        second = second_close.creates()[0]
        self.assertNotEqual(first[1], second[1],
                            "the titles differ, or this comparison says nothing")
        self.assertEqual(
            first[first.index("--body") + 1], second[second.index("--body") + 1],
            "the body must not vary per PR",
        )

    def test_the_first_entry_is_written_after_the_create(self):
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(closed_pr_payload())

        kinds = [args[0] for args in weka.kanban_calls]
        self.assertEqual(
            kinds, ["create", "comment"],
            "the number is appended once the card exists, because the create hands back no id",
        )

    def test_the_implementation_card_does_not_absorb_the_next_round(self):
        """The card that owned the PR number is completed by the same close."""
        weka = ClosedPRWeka(cards=[("t_rework", "running")], config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(len(weka.creates()), 1)
        self.assertEqual(weka.create_boards(), [GROOM["groom_board"]])

    def test_an_unconfigured_groom_branch_stays_silent_on_the_pr(self):
        weka = ClosedPRWeka()

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(weka.creates(), [], "the branch stays off until it is configured")
        self.assertEqual(
            weka.object_comments, [],
            "a close is not a human request to answer; a note here would be noise",
        )
        self.assertEqual(weka.cleaned, [("fix/arranger-cousin-spacing", True)],
                         "cleanup still happens with the groom branch off")

    def test_a_failed_groom_create_is_reported_on_the_pr(self):
        weka = ClosedPRWeka(kanban_ok=False, config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertTrue(weka.object_comments, "the next round is in no queue: say it")
        self.assertIn("groom 卡失败", weka.object_comments[0][1])
        self.assertEqual(weka.object_comments[0][0], PR_NUMBER)

    def test_a_non_close_action_queues_nothing(self):
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(pr_payload(action="edited"))

        self.assertEqual(weka.creates(), [])
        self.assertEqual(weka.cleaned, [])


class CreatedCardReconcileTests(unittest.TestCase):
    """A new card is labelled at once, because nothing else can see it.

    `kanban create` is a CLI call, so no `post_tool_call` hook fires for it, and
    the card waits in `ready` with no session until the dispatcher claims it —
    which is exactly the window `weka-queue` is for.
    """

    class LateCardWeka(FakeWeka):
        """`open_card_for` answers None until the create has landed."""

        def open_card_for(self, number, board=None, branch=None):
            if not self.creates():
                return None
            return super().open_card_for(number, board, branch)

    def test_a_created_card_is_reconciled_by_its_own_card_id(self):
        weka = self.LateCardWeka(cards=[("t_9f2c", "ready")])

        weka.trigger()

        self.assertEqual(len(weka.creates()), 1, weka.kanban_calls)
        self.assertEqual(weka.reconciled, ["t_9f2c"],
                         "the reconcile is addressed at the card, never the PR number")

    def test_a_create_that_finds_no_open_card_does_not_fall_back_to_a_full_sweep(self):
        # An idempotency hit on a card that is already finished looks exactly
        # like this. A full sweep would turn every duplicate delivery into a
        # ~15-request reconciliation of the whole board.
        weka = FakeWeka(cards=[])

        weka.trigger()

        self.assertEqual(len(weka.creates()), 1, weka.kanban_calls)
        self.assertEqual(weka.reconciled, [])

    def test_a_failed_create_reconciles_nothing(self):
        weka = FakeWeka(cards=[("t_9f2c", "ready")], kanban_ok=False)

        weka.trigger()

        self.assertEqual(weka.reconciled, [], "there is no new card to label")
        self.assertTrue(weka.object_comments, "the failure is still reported")

    def test_a_groom_card_is_not_part_of_the_label_contract(self):
        weka = ClosedPRWeka(config=GROOM)

        weka.handle_pr(closed_pr_payload())

        self.assertEqual(len(weka.creates()), 1, weka.kanban_calls)
        self.assertEqual(weka.create_boards(), [GROOM["groom_board"]])
        self.assertEqual(weka.reconciled, [], "the groom board has its own labels")


class PRCommentRegressionTests(unittest.TestCase):
    """The three PR shapes keep producing exactly what they produced before."""

    def test_a_conversation_comment_creates_the_rework_card(self):
        weka = FakeWeka()

        weka.handle_issue_comment(comment_payload("please also handle the edge case"))

        creates = weka.creates()
        self.assertEqual(len(creates), 1)
        self.assertTrue(creates[0][1].startswith(f"#{PR_NUMBER}: Rework — "), creates[0][1])
        self.assertEqual(creates[0][creates[0].index("--idempotency-key") + 1],
                         f"gh-pr-{PR_NUMBER}-comment-1")
        body = creates[0][creates[0].index("--body") + 1]
        self.assertIn("## branch", body)
        self.assertIn("gh pr view", body)
        self.assertEqual(weka.create_boards(), [None])

    def test_a_submitted_review_creates_the_rework_card(self):
        weka = FakeWeka()

        weka.handle_pr_review(review_payload())

        creates = weka.creates()
        self.assertEqual(len(creates), 1)
        self.assertEqual(creates[0][creates[0].index("--idempotency-key") + 1],
                         f"gh-pr-{PR_NUMBER}-review-9")
        self.assertIn("pull_request_review.submitted (changes_requested)",
                      creates[0][creates[0].index("--body") + 1])

    def test_an_inline_comment_creates_the_rework_card(self):
        weka = FakeWeka()

        weka.handle_pr_review_comment(inline_payload())

        creates = weka.creates()
        self.assertEqual(len(creates), 1)
        self.assertEqual(creates[0][creates[0].index("--idempotency-key") + 1],
                         f"gh-pr-{PR_NUMBER}-review-comment-5")
        self.assertIn("src/arranger.ts:42", creates[0][creates[0].index("--body") + 1])

    def test_an_issue_payload_never_reaches_the_pr_path(self):
        """The fork is decided once, on `pull_request` being present."""
        weka = FakeWeka(config=GROOM)

        weka.handle_issue_comment(issue_comment_payload())

        self.assertEqual(
            [key for key in weka.create_keys() if key.startswith("gh-pr-")], [],
            "a plain issue must not be keyed as a PR",
        )


class SelfFeedingTests(unittest.TestCase):
    """`gh` posts as the repository owner, so weka's own notes look human."""

    def test_weka_does_not_trigger_on_its_own_trace_comment(self):
        weka = FakeWeka()
        payload = comment_payload(f"{weka_webhook.TRACE_MARKER}\n这条评论没有触发返工")

        weka.handle_issue_comment(payload)

        self.assertEqual(weka.kanban_calls, [])

    def test_a_human_comment_still_goes_through(self):
        weka = FakeWeka()

        weka.handle_issue_comment(comment_payload("please fix the spacing"))

        self.assertEqual(len(weka.creates()), 1)

    def test_weka_does_not_trigger_on_an_inline_trace_comment(self):
        weka = FakeWeka()
        payload = comment_payload(f"{weka_webhook.TRACE_MARKER}\nno card")
        payload["comment"]["path"] = "src/arranger.ts"
        payload["comment"]["line"] = 42

        weka.handle_pr_review_comment(payload)

        self.assertEqual(weka.kanban_calls, [])


class StripLabelsTests(unittest.TestCase):
    """A close strips every `weka-*` label the object still carries, and only those."""

    def make(self):
        weka = weka_webhook.Weka(dict(CONFIG))
        weka._slug = "hizzgdev/jsmind-v2"
        weka._slug_known = True
        weka.gh = "/usr/bin/gh"
        calls = []

        def fake_run(cmd):
            calls.append(cmd)
            return 0, ""

        weka._run = fake_run  # type: ignore[method-assign]
        return weka, calls

    @staticmethod
    def deleted(calls):
        """The label names the DELETE requests target, in order."""
        return [call[-1].rsplit("/", 1)[-1] for call in calls]

    def test_every_flow_label_goes_and_weka_itself_stays(self):
        weka, calls = self.make()

        weka.strip_labels(PR_NUMBER, [
            "weka", "weka-queue", "weka-working", "weka-reviewing", "weka-blocked",
        ])

        self.assertEqual(
            self.deleted(calls),
            ["weka-queue", "weka-working", "weka-reviewing", "weka-blocked"],
            calls,
        )
        # `weka` is the entry gate `issues.labeled` / `assigned` reads, so a
        # reopened issue needs it back; it has no hyphen and is never a target.
        self.assertNotIn("weka", self.deleted(calls), calls)

    def test_a_flow_label_the_script_does_not_name_is_still_stripped(self):
        # The flow's label set lives in `labels.py` and grows. `weka-reviewed`
        # was retired (its GitHub label deleted), so it stands for any name this
        # script has never heard of: the prefix alone has to decide.
        weka, calls = self.make()

        weka.strip_labels(PR_NUMBER, ["weka", "weka-reviewed"])

        self.assertEqual(self.deleted(calls), ["weka-reviewed"], calls)

    def test_a_label_that_merely_contains_the_prefix_is_not_a_target(self):
        weka, calls = self.make()

        weka.strip_labels(PR_NUMBER, ["weka", "my-weka-working"])

        self.assertEqual(calls, [])

    def test_unrelated_labels_are_never_touched(self):
        weka, calls = self.make()

        weka.strip_labels(PR_NUMBER, ["weka", "bug", "documentation"])

        self.assertEqual(calls, [])

    def test_a_close_carrying_only_weka_sends_no_request(self):
        weka, calls = self.make()

        weka.strip_labels(PR_NUMBER, ["weka"])

        self.assertEqual(calls, [])


class CommentShapeTests(unittest.TestCase):
    """The trace goes through gh, and carries the marker that stops the loop."""

    def test_comment_on_object_posts_a_marked_body_via_gh(self):
        weka = weka_webhook.Weka(dict(CONFIG))
        weka._slug = "hizzgdev/jsmind-v2"
        weka._slug_known = True
        calls = []

        def fake_run(cmd):
            calls.append(cmd)
            return 0, ""

        weka._run = fake_run  # type: ignore[method-assign]
        weka.gh = "/usr/bin/gh"

        self.assertTrue(weka.comment_on_object(PR_NUMBER, "为什么没有建卡"))

        self.assertEqual(calls[0][:5], [
            "/usr/bin/gh", "api", "-X", "POST", "repos/hizzgdev/jsmind-v2/issues/151/comments",
        ])
        body = calls[0][calls[0].index("-f") + 1]
        self.assertTrue(body.startswith("body=" + weka_webhook.TRACE_MARKER))
        self.assertIn("为什么没有建卡", body)

    def test_a_comment_without_a_number_is_a_no_op_not_a_crash(self):
        weka = weka_webhook.Weka(dict(CONFIG))

        self.assertFalse(weka.comment_on_object(None, "x"))


class ScriptedGitWeka(weka_webhook.Weka):
    """A Weka whose git/gh calls are scripted, so a cleanup decision is testable."""

    def __init__(self, worktrees, remove_fails=()):
        super().__init__(dict(CONFIG))
        self.calls = []
        self.worktrees = list(worktrees)          # [(path, branch)]
        self.remove_fails = set(remove_fails)     # paths git refuses to remove
        self.removed = []

    def _run(self, cmd):
        self.calls.append(cmd)
        if cmd[:3] == ["git", "worktree", "list"]:
            blocks = []
            for path, branch in self.worktrees:
                block = f"worktree {path}\nHEAD 0123456789abcdef"
                if branch:
                    block += f"\nbranch refs/heads/{branch}"
                blocks.append(block)
            return 0, "\n\n".join(blocks)
        if cmd[:3] == ["git", "worktree", "remove"]:
            path = cmd[-1]
            if path in self.remove_fails:
                return 1, f"fatal: '{path}' contains modified or untracked files, use --force to delete it"
            self.removed.append(path)
            return 0, ""
        return 0, ""


class WorktreeCleanupTests(unittest.TestCase):
    """A close event must actually remove the worktree it is responsible for."""

    def test_a_worktree_git_accepts_removing_is_removed(self):
        # `git worktree remove` succeeds when the only untracked content is
        # ignored, so no name list of ours has to know what build litter is.
        weka = ScriptedGitWeka([("/repo/.worktrees/t_x", "fix/x")])

        weka.cleanup_branch("fix/x", merged=True)

        self.assertEqual(weka.removed, ["/repo/.worktrees/t_x"])
        self.assertIn(["git", "branch", "-D", "fix/x"], weka.calls)

    def test_a_worktree_git_refuses_keeps_the_worktree_and_its_branch(self):
        weka = ScriptedGitWeka([("/repo/.worktrees/t_x", "fix/x")], remove_fails={"/repo/.worktrees/t_x"})

        weka.cleanup_branch("fix/x", merged=True)

        self.assertEqual(weka.removed, [])
        self.assertNotIn(["git", "branch", "-D", "fix/x"], weka.calls)

    def test_the_main_checkout_is_never_removed(self):
        main = weka_webhook.REPO_ROOT
        weka = ScriptedGitWeka([(main, "fix/x")])

        weka.cleanup_branch("fix/x", merged=True)

        self.assertEqual(weka.removed, [])
        self.assertNotIn(["git", "branch", "-D", "fix/x"], weka.calls)


class SweepTests(unittest.TestCase):
    """The backstop for close events the service never saw lives in
    `scripts/cleanup-worktrees.py` — its own tests are next to it."""

    def test_the_webhook_has_no_sweep_mode_of_its_own(self):
        # The service has one job: turn events into cards and clean up after the
        # close event it was given. A maintenance pass of the whole checkout is a
        # different purpose, and lives in its own script so this one stays a
        # bridge rather than a toolbox.
        self.assertFalse(hasattr(weka_webhook.Weka, "sweep_worktrees"))


class CreatedCardWeka(FakeWeka):
    """A `FakeWeka` that only finds the card *after* the create.

    `handle_issue` asks the board before creating (one open card per number), so a
    fake that always answers "there is a card" would take the already-open branch
    and never create anything.
    """

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.opens = 0

    def open_card_for(self, number, board=None, branch=None):
        self.opens += 1
        if self.opens == 1:
            self.lookups.append(("open", number, branch))
            return None
        return super().open_card_for(number, board=board, branch=branch)


class IssueCardCreateTests(unittest.TestCase):
    """The issue card is created by the webhook, so the webhook must label it.

    `kanban create` is a CLI call no tool hook sees, and `created` fires no
    lifecycle event, so a card that lands in `ready` is labelled only because the
    code that created it asked for a reconcile. This path used to skip
    `_create_card`: #309's card sat in `ready` with nothing but `weka` on the
    issue, while the cards that looked healthy were the ones the dispatcher
    claimed within seconds — `claimed` writes `weka-working` first and hides the
    gap.
    """

    def assigned(self, **kwargs):
        return {"action": "assigned", "issue": issue_payload(assignees=("zzgbot",), **kwargs)}

    def test_an_assigned_issue_creates_the_card_and_reconciles_it(self):
        weka = CreatedCardWeka(cards=[("t_issue", "ready")])

        weka.handle_issue(self.assigned())

        creates = weka.creates()
        self.assertEqual(len(creates), 1, weka.kanban_calls)
        create = creates[0]
        self.assertEqual(create[1], f"#{ISSUE_NUMBER}: {ISSUE_TITLE}")
        self.assertEqual(create[create.index("--assignee") + 1], CONFIG["assignee"])
        self.assertEqual(weka.create_keys(), [f"gh-issue-{ISSUE_NUMBER}"])
        self.assertEqual(weka.create_boards(), [None])
        self.assertEqual(
            weka.reconciled, ["t_issue"],
            "the card waits in `ready`: labels.py is what puts weka-queue on the issue",
        )

    def test_a_failed_issue_create_is_traced_on_the_issue(self):
        weka = FakeWeka(kanban_ok=False)

        weka.handle_issue(self.assigned())

        self.assertEqual(len(weka.object_comments), 1, weka.object_comments)
        self.assertEqual(weka.object_comments[0][0], ISSUE_NUMBER)
        self.assertIn("hermes kanban create", weka.object_comments[0][1])
        self.assertEqual(weka.reconciled, [], "no card, nothing to label")

    def test_an_issue_not_assigned_to_the_bot_still_creates_nothing(self):
        weka = FakeWeka(cards=[("t_issue", "ready")])

        weka.handle_issue({"action": "assigned", "issue": issue_payload(assignees=("hizzgdev",))})

        self.assertEqual(weka.creates(), [])
        self.assertEqual(weka.reconciled, [])


class SettleSweepTests(unittest.TestCase):
    """A grooming label arms the settle sweep, and only a grooming label does.

    The sweep is a debounce: every grooming-label event re-arms it, and it fires
    `settle_window` after the last one. `threading.Timer` is patched so the arm
    is observable as a constructor call without spinning a real thread; the
    actual fire (a detached one-shot agent) is exercised in deploy, not here.
    """

    def grooming(self, action="labeled", assignees=(), number=ISSUE_NUMBER):
        return {
            "action": action,
            "issue": issue_payload(labels=("grooming",), assignees=assignees, number=number),
        }

    def test_a_grooming_label_arms_the_sweep(self):
        weka = FakeWeka()
        with mock.patch.object(weka_webhook.threading, "Timer") as Timer:
            weka.handle_issue(self.grooming())

        Timer.assert_called_once()
        self.assertEqual(Timer.call_args[0][0], 600)  # settle_window default
        self.assertEqual(Timer.call_args[0][1], weka._fire_settle)

    def test_an_opened_grooming_issue_arms_the_sweep_too(self):
        weka = FakeWeka()
        with mock.patch.object(weka_webhook.threading, "Timer") as Timer:
            weka.handle_issue(self.grooming(action="opened"))

        Timer.assert_called_once()

    def test_rearming_resets_the_window(self):
        # A second grooming event before the window closes cancels the first
        # timer and starts a fresh one, so a burst collapses into one sweep.
        weka = FakeWeka()
        with mock.patch.object(weka_webhook.threading, "Timer") as Timer:
            weka.handle_issue(self.grooming())
            weka.handle_issue(self.grooming(number=ISSUE_NUMBER + 1))

        self.assertEqual(Timer.call_count, 2)
        self.assertTrue(Timer.return_value.cancel.called)

    def test_a_non_grooming_label_does_not_arm_the_sweep(self):
        weka = FakeWeka()
        with mock.patch.object(weka_webhook.threading, "Timer") as Timer:
            weka.handle_issue(
                {"action": "assigned", "issue": issue_payload(assignees=("zzgbot",))}
            )

        Timer.assert_not_called()

    def test_grooming_alone_still_fails_the_weka_gate(self):
        # Arming the sweep must not, on its own, create an implementation card:
        # scout files grooming without `weka`, and the card is owner's call.
        weka = FakeWeka(cards=[("t_issue", "ready")])
        with mock.patch.object(weka_webhook.threading, "Timer"):
            weka.handle_issue(self.grooming(assignees=("hizzgdev",)))

        self.assertEqual(weka.creates(), [])


class BlockedCardResumeTests(unittest.TestCase):
    """A blocked card waits on this human, so the human's answer resumes it.

    `blocked` is this flow's "stopped, waiting on a human decision". Appending the
    answer to a card that stays blocked turns the conversation into a dead end:
    the owner answered three questions on PR #311 and the journal recorded
    `card already blocked`.
    """

    def test_a_comment_on_the_pr_unblocks_the_card_it_landed_on(self):
        weka = FakeWeka(cards=[("t_blocked", "blocked")])

        weka.handle_issue_comment(comment_payload("1. 文案不用改\n2. 纯文本\n3. 纯英文"))

        self.assertEqual([call[0] for call in weka.kanban_calls],
                         ["comment", "unblock"], weka.kanban_calls)
        self.assertIn("1. 文案不用改", weka.card_comments()[0][2])
        self.assertEqual(
            weka.reconciled, ["t_blocked"],
            "the unblock fires no lifecycle hook, so the webhook asks labels.py itself",
        )

    def test_the_unblock_names_no_board(self):
        weka = FakeWeka(cards=[("t_blocked", "blocked")])

        weka.handle_issue_comment(comment_payload("go on"))

        board = [board for args, board in weka.board_calls if args[0] == "unblock"][0]
        self.assertIsNone(board, "the implementation board is this flow's default, never named")

    def test_a_running_card_gets_the_comment_and_nothing_else(self):
        weka = FakeWeka(cards=[("t_running", "running")])

        weka.handle_issue_comment(comment_payload("keep going"))

        self.assertEqual([call[0] for call in weka.kanban_calls], ["comment"])
        self.assertEqual(weka.reconciled, [])

    def test_a_failed_unblock_is_reported_on_the_pr(self):
        weka = FakeWeka(cards=[("t_blocked", "blocked")], fail_verbs=("unblock",))

        weka.handle_issue_comment(comment_payload("go on"))

        self.assertEqual(len(weka.object_comments), 1, weka.object_comments)
        self.assertIn("blocked", weka.object_comments[0][1])
        self.assertEqual(weka.reconciled, [], "still blocked: there is no label change to ask for")

    def test_a_blocked_groom_card_is_not_resumed_by_a_pr_close(self):
        weka = ClosedPRWeka(groom_cards=[("t_groom", "blocked")])

        weka.handle_pr(closed_pr_payload(merged=True))

        self.assertNotIn(
            "unblock", [call[0] for call in weka.kanban_calls],
            "another board's blocked card is not this flow's to resume",
        )


if __name__ == "__main__":
    unittest.main()
