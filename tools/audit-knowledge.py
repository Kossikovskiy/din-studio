#!/usr/bin/env python3
# INFRA-0005 audit-knowledge.py — read-only knowledge vault audit. No writes, no deps.
"""Read-only audit of the knowledge vault against the application repository.

INFRA-0005 separates two outcomes:

* ISSUE — a synchronisation error. Any ISSUE makes the exit code 1.
* WARN  — a historical gap (tasks committed before ``integration/alpha-6``
  did not have to have a report/review/card). Warnings never fail the audit.

Task IDs committed after the integration branch are new: a missing report or
card for such an ID is an ISSUE. A missing independent review stays a WARN
because the review can still be scheduled.

The module is importable: ``audit(repo, vault)`` returns a Report with
``issues``, ``warnings`` and ``info`` lists; the CLI prints them and exits 1
only when there are issues. Paths of both Git repositories and the baseline
commit are injectable so the audit can be exercised on synthetic repos.
"""
import glob
import os
import re
import subprocess
import sys
from collections import Counter

BASELINE = "98d85e3"                    # start of the historical Alpha 6 slice
BRANCH = "integration/alpha-6"          # release branch audited by INFRA-0005
SHA_RE = re.compile(r"[0-9a-f]{40}\Z")
# Grandfathered by the INFRA-0005 report even when no commit subject mentions it.
LEGACY_IDS = frozenset({"DIN-0018"})
ID_RE = r"DIN-\d+[A-Za-z0-9]*(?:-[A-Za-z0-9]+)*"


class GitError(RuntimeError):
    """A Git command failed; the message contains the command and stderr."""

    def __init__(self, args, stderr=""):
        self.cmd = list(args)
        self.stderr = (stderr or "").strip()
        super().__init__("git " + " ".join(self.cmd) +
                         (": " + self.stderr if self.stderr else ""))


def git(cwd, *args):
    """Run Git in *cwd* and return stripped stdout; raise GitError on failure."""
    r = subprocess.run(["git", "--no-optional-locks", "-C", cwd, *args],
                       capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode:
        raise GitError(args, r.stderr or r.stdout)
    return r.stdout.strip()


def first_field(out):
    return out.split("\t")[0].strip() if out else ""


def read_text(path):
    with open(path, encoding="utf-8", errors="replace") as fh:
        return fh.read()


def has_artifact(paths, subdir, did):
    """Exact-ID match: DIN-0011A.md must not satisfy a check for DIN-0011."""
    prefix = "docs/%s/%s" % (subdir, did)
    return any(p.startswith(prefix + ".") or p.startswith(prefix + "-")
               for p in paths)


class Report:
    def __init__(self):
        self.issues = []
        self.warnings = []
        self.info = []

    def issue(self, msg):
        self.issues.append(msg)
        print("ISSUE:", msg)

    def warn(self, msg):
        self.warnings.append(msg)
        print("WARN:", msg)

    def note(self, msg):
        self.info.append(msg)
        print("INFO:", msg)

    @property
    def failed(self):
        return bool(self.issues)


def audit(repo, vault, baseline=BASELINE, branch=BRANCH):
    """Audit *vault* against *repo*; print findings and return a Report."""
    report = Report()
    if not vault or not os.path.exists(os.path.join(vault, ".git")):
        report.issue("VAULT not set / not a git repo: " + str(vault))
        return report

    # 1. remote integration branch against vault main / HEAD
    try:
        remote_sha = first_field(git(repo, "ls-remote", "origin", "refs/heads/" + branch))
    except GitError as exc:
        report.issue("origin unreachable for %s: %s" % (branch, exc))
        return report
    if not SHA_RE.fullmatch(remote_sha):
        report.issue("origin/%s missing or not a full SHA: %r" % (branch, remote_sha))
        return report
    try:
        vault_head = git(vault, "rev-parse", "HEAD")
    except GitError as exc:
        report.issue("vault HEAD unreadable: " + str(exc))
        return report
    try:
        remotes = git(vault, "remote")
    except GitError as exc:
        report.issue("vault remotes unreadable: " + str(exc))
        return report
    vault_main = ""
    if "origin" in remotes.splitlines():
        try:
            vault_main = first_field(git(vault, "ls-remote", "origin", "refs/heads/main"))
        except GitError as exc:
            report.issue("vault origin unreachable (main): " + str(exc))
    if not vault_main:
        report.issue("vault origin/main missing or unreachable: cannot confirm publication")
    elif vault_main != vault_head:
        report.issue("vault main %s != vault HEAD %s" % (vault_main, vault_head))

    # 2. STATUS.md: branch + full SHA, updated date vs integration commit date
    status_path = os.path.join(vault, "STATUS.md")
    if not os.path.isfile(status_path):
        report.issue("STATUS.md missing in vault")
    else:
        text = read_text(status_path)
        if remote_sha not in text:
            report.issue("STATUS.md lacks full %s SHA" % branch)
        if branch not in text:
            report.issue("STATUS.md lacks branch " + branch)
        m = re.search(r"updated[:\s]*(\d{4}-\d{2}-\d{2})", text, re.I)
        report.note("STATUS %s %s %s vault main %s" %
                    (m.group(1) if m else "?", branch, remote_sha, vault_main))
        if not m:
            report.issue("STATUS.md lacks updated: YYYY-MM-DD")
        else:
            try:
                cdate = git(repo, "show", "-s", "--format=%cs", remote_sha)
            except GitError as exc:
                report.issue("integration commit date unreadable: " + str(exc))
                cdate = ""
            if cdate and m.group(1) < cdate:
                report.issue("STATUS.md updated %s older than integration commit %s" %
                             (m.group(1), cdate))

    # 3. vault dirty / unpublished commits
    try:
        dirty = git(vault, "status", "--porcelain")
    except GitError as exc:
        report.issue("vault status failed: " + str(exc))
        dirty = ""
    if dirty:
        report.issue("vault has uncommitted changes")
    if vault_main and vault_main != vault_head:
        try:
            n = git(vault, "rev-list", "--count", vault_main + "..HEAD")
        except GitError as exc:
            report.issue("vault rev-list failed: " + str(exc))
            n = "?"
        if n != "0":
            report.issue("vault has %s unpushed commit(s)" % n)

    # 4. duplicate IDs in 03*/Задачи/*.md
    ids = Counter()
    for path in glob.glob(os.path.join(vault, "03*", "Задачи", "*.md")):
        for line in read_text(path).splitlines():
            m = re.match(r"\s*id:\s*(\S+)", line, re.I)
            if m:
                ids[m.group(1).strip(chr(34) + chr(39)).upper()] += 1
    for key, count in sorted(ids.items()):
        if count > 1:
            report.issue("duplicate id: %s x%d in 03*/Задачи/" % (key, count))

    # 5. unprocessed inbox cards — a transition state, not a sync error
    pending = []
    for path in glob.glob(os.path.join(vault, "03*", "Входящие*", "*.md")):
        if re.search(r"processed:\s*false", read_text(path), re.I):
            pending.append(os.path.basename(path))
    if pending:
        report.warn("%d unprocessed inbox card(s): %s" %
                    (len(pending), ", ".join(pending[:10])))

    # 6. DIN IDs: historical slice (baseline..integration) vs new work (integration..HEAD)
    try:
        old_log = git(repo, "log", "--format=%s", baseline + ".." + remote_sha)
    except GitError as exc:
        report.issue("git log %s..%s failed: %s" % (baseline, branch, exc))
        old_log = ""
    try:
        new_log = git(repo, "log", "--format=%s", remote_sha + "..HEAD")
    except GitError as exc:
        report.issue("git log %s..HEAD failed: %s" % (branch, exc))
        new_log = ""
    historical = set(re.findall(ID_RE, old_log)) | LEGACY_IDS
    new_ids = set(re.findall(ID_RE, new_log)) - historical
    try:
        tracked = set(git(repo, "ls-files", "docs/reports", "docs/reviews").splitlines())
    except GitError as exc:
        report.issue("git ls-files failed: " + str(exc))
        tracked = set()
    for did in sorted(historical | new_ids):
        is_new = did in new_ids
        state = "new" if is_new else "historical"
        level = report.issue if is_new else report.warn
        if did not in ids:
            level("%s: no card in vault 03*/Задачи/ [%s]" % (did, state))
        if not has_artifact(tracked, "reports", did):
            level("%s: no git-tracked docs/reports/%s*.md [%s]" % (did, did, state))
        if not has_artifact(tracked, "reviews", "REV-" + did):
            report.warn("%s: no git-tracked docs/reviews/REV-%s*.md [review pending]" %
                        (did, did))
    report.note("checked %d DIN- IDs (%d new, %d historical), %d task cards; "
                "errors: %d, warnings: %d" %
                (len(historical | new_ids), len(new_ids), len(historical),
                 sum(ids.values()), len(report.issues), len(report.warnings)))
    return report


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    vault = argv[0] if argv else ""
    return 1 if audit(os.getcwd(), vault).failed else 0


if __name__ == "__main__":
    sys.exit(main())
