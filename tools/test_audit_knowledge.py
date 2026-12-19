#!/usr/bin/env python3
# INFRA-0005 — synthetic checks for tools/audit-knowledge.py.
# stdlib only; every fixture is a pair of real temporary Git repositories
# with a local bare "origin", so no network and no test dependencies.
import contextlib
import importlib.util
import io
import os
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = importlib.util.spec_from_file_location(
    "audit_knowledge", os.path.join(HERE, "audit-knowledge.py"))
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)


def git(cwd, *args):
    r = subprocess.run(["git", "-C", cwd, *args], capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise AssertionError("git %s failed: %s" % (" ".join(args), r.stderr.strip()))
    return r.stdout.strip()


def write(repo, rel, text):
    path = os.path.join(repo, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


class Fixture:
    """Build app + vault repos, push both to local bare origins."""

    def __init__(self, tmp, *, historical_ids=(), new_ids=(), cards=(),
                 reports=(), reviews=(), status_mode="ok", duplicate=False,
                 vault_ahead=0, dirty=False, app_origin_ok=True,
                 vault_origin_ok=True, unprocessed=0):
        self.app = os.path.join(tmp, "app")
        self.vault = os.path.join(tmp, "vault")
        self.app_origin = os.path.join(tmp, "app-origin.git")
        self.vault_origin = os.path.join(tmp, "vault-origin.git")
        for bare in (self.app_origin, self.vault_origin):
            subprocess.run(["git", "init", "-q", "--bare", bare], check=True,
                           capture_output=True)
        for repo in (self.app, self.vault):
            os.makedirs(repo)
            git(repo, "init", "-q", "-b", "main")
            git(repo, "config", "user.name", "Fixture")
            git(repo, "config", "user.email", "fixture@example.invalid")
            git(repo, "config", "commit.gpgsign", "false")

        # App: baseline, archived reports/reviews, historical DIN- commits.
        write(self.app, "README.md", "app\n")
        for did in reports:
            write(self.app, "docs/reports/%s.md" % did, "report %s\n" % did)
        for did in reviews:
            write(self.app, "docs/reviews/REV-%s.md" % did, "review %s\n" % did)
        git(self.app, "add", ".")
        git(self.app, "commit", "-q", "-m", "baseline with archived artifacts")
        self.baseline = git(self.app, "rev-parse", "HEAD")
        for i, did in enumerate(historical_ids):
            write(self.app, "docs/historical-%d.md" % i, did + "\n")
            git(self.app, "add", ".")
            git(self.app, "commit", "-q", "-m", "%s: historical work" % did)
        self.release = git(self.app, "rev-parse", "HEAD")
        origin = self.app_origin if app_origin_ok else os.path.join(tmp, "no-app-origin.git")
        git(self.app, "remote", "add", "origin", origin)
        if app_origin_ok:
            git(self.app, "push", "-q", "origin", "HEAD:refs/heads/integration/alpha-6")
        # New work sits after the release branch and is not pushed.
        for i, did in enumerate(new_ids):
            write(self.app, "docs/new-%d.md" % i, did + "\n")
            git(self.app, "add", ".")
            git(self.app, "commit", "-q", "-m", "%s: new task" % did)

        # Vault: STATUS, task cards, optional inbox cards.
        if status_mode == "ok":
            status = "branch integration/alpha-6\nsha %s\nupdated: 2099-01-01\n" % self.release
        elif status_mode == "missing_sha":
            status = "branch integration/alpha-6\nupdated: 2099-01-01\n"
        elif status_mode == "old_date":
            status = "branch integration/alpha-6\nsha %s\nupdated: 2000-01-01\n" % self.release
        else:
            raise ValueError(status_mode)
        write(self.vault, "STATUS.md", status)
        # Vault layout matches the real knowledge base: task cards live in
        # "03 — Задачи/Задачи/" and inbox reports in
        # "03 — Задачи/Входящие отчёты/", which the audit globs expect.
        for i, did in enumerate(cards):
            write(self.vault, "03 — Задачи/Задачи/card-%d.md" % i, "id: %s\n" % did)
        if duplicate:
            write(self.vault, "03 — Задачи/Задачи/card-dup.md",
                  "id: %s\n" % (cards[0] if cards else "DIN-0018"))
        for i in range(unprocessed):
            write(self.vault, "03 — Задачи/Входящие отчёты/in-%d.md" % i,
                  "processed: false\n")
        git(self.vault, "add", ".")
        git(self.vault, "commit", "-q", "-m", "vault baseline")
        vault_origin = self.vault_origin if vault_origin_ok else os.path.join(tmp, "no-vault-origin.git")
        git(self.vault, "remote", "add", "origin", vault_origin)
        if vault_origin_ok:
            git(self.vault, "push", "-q", "origin", "main")
        for i in range(vault_ahead):
            write(self.vault, "draft-%d.md" % i, "unpublished\n")
            git(self.vault, "add", ".")
            git(self.vault, "commit", "-q", "-m", "local draft %d" % i)
        if dirty:
            write(self.vault, "dirty.md", "not committed\n")

    def audit(self):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            report = AUDIT.audit(self.app, self.vault, baseline=self.baseline)
        return report, buf.getvalue()


class AuditKnowledgeTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.tmp = self._tmp.name

    def test_actual_base_has_no_errors_or_warnings(self):
        f = Fixture(self.tmp, historical_ids=["DIN-0018"], cards=["DIN-0018"],
                    reports=["DIN-0018"], reviews=["DIN-0018"])
        report, out = f.audit()
        self.assertFalse(report.failed, out)
        self.assertEqual(report.warnings, [], out)
        self.assertIn("errors: 0, warnings: 0", out)

    def test_historical_gaps_are_warnings_only(self):
        f = Fixture(self.tmp, historical_ids=["DIN-0011A"])
        report, out = f.audit()
        self.assertFalse(report.failed, out)
        self.assertTrue(any("WARN:" in line and "no card" in line for line in out.splitlines()), out)
        self.assertTrue(any("no git-tracked docs/reports/DIN-0011A" in line and line.startswith("WARN:")
                            for line in out.splitlines()), out)

    def test_new_task_without_report_is_an_error(self):
        f = Fixture(self.tmp, historical_ids=["DIN-0018"], new_ids=["DIN-9001"],
                    cards=["DIN-0018", "DIN-9001"], reports=["DIN-0018"],
                    reviews=["DIN-0018"])
        report, out = f.audit()
        self.assertTrue(report.failed, out)
        self.assertTrue(any(line.startswith("ISSUE:") and
                            "no git-tracked docs/reports/DIN-9001" in line
                            for line in out.splitlines()), out)
        self.assertTrue(any(line.startswith("WARN:") and "REV-DIN-9001" in line
                            for line in out.splitlines()), out)

    def test_similarly_named_report_does_not_cover_new_task(self):
        # DIN-0011A artifacts must not satisfy the checks for DIN-0011.
        f = Fixture(self.tmp, historical_ids=["DIN-0018"], new_ids=["DIN-0011"],
                    cards=["DIN-0018", "DIN-0011"],
                    reports=["DIN-0018", "DIN-0011A"],
                    reviews=["DIN-0018", "DIN-0011A"])
        report, out = f.audit()
        self.assertTrue(any(line.startswith("ISSUE:") and
                            "no git-tracked docs/reports/DIN-0011" in line
                            for line in out.splitlines()), out)
        self.assertTrue(any(line.startswith("WARN:") and "REV-DIN-0011" in line
                            for line in out.splitlines()), out)

    def test_stale_status_sha_is_an_error(self):
        f = Fixture(self.tmp, status_mode="missing_sha")
        report, out = f.audit()
        self.assertTrue(report.failed, out)
        self.assertTrue(any("STATUS.md lacks full" in line for line in report.issues), out)

    def test_old_status_date_is_an_error(self):
        f = Fixture(self.tmp, status_mode="old_date")
        report, out = f.audit()
        self.assertTrue(any("older than integration commit" in i for i in report.issues), out)

    def test_duplicate_ids_are_an_error(self):
        f = Fixture(self.tmp, cards=["DIN-0018"], duplicate=True)
        report, out = f.audit()
        self.assertTrue(any("duplicate id:" in i for i in report.issues), out)

    def test_unpublished_vault_commits_are_an_error(self):
        f = Fixture(self.tmp, vault_ahead=1)
        report, out = f.audit()
        self.assertTrue(any("unpushed commit" in i for i in report.issues), out)

    def test_dirty_vault_is_an_error(self):
        f = Fixture(self.tmp, dirty=True)
        report, out = f.audit()
        self.assertIn("vault has uncommitted changes", report.issues, out)

    def test_unreachable_app_origin_is_an_error(self):
        f = Fixture(self.tmp, app_origin_ok=False)
        report, out = f.audit()
        self.assertTrue(report.failed, out)
        self.assertTrue(any("origin unreachable" in i for i in report.issues), out)

    def test_unreachable_vault_origin_is_an_error(self):
        f = Fixture(self.tmp, vault_origin_ok=False)
        report, out = f.audit()
        self.assertTrue(any("vault origin unreachable" in i for i in report.issues), out)

    def test_unprocessed_inbox_is_a_warning(self):
        f = Fixture(self.tmp, unprocessed=1)
        report, out = f.audit()
        self.assertFalse(report.failed, out)
        self.assertTrue(any("unprocessed inbox card" in w for w in report.warnings), out)

    def test_missing_vault_is_an_error(self):
        report = AUDIT.audit(self.tmp, os.path.join(self.tmp, "not-a-vault"))
        self.assertTrue(report.failed)
        self.assertTrue(any("not a git repo" in i for i in report.issues))


if __name__ == "__main__":
    unittest.main()
