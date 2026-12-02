#!/usr/bin/env python3
"""A pretend Jira (REST API subset) for the QuietSignal demo: issues with
sub-tasks, linked CM- changes and pull requests. Token: "demo-token"."""
import json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 47990  # two run at once in the browser test (one per half)
BASE = f"http://127.0.0.1:{PORT}"

DONE = {"Done", "Closed", "Resolved", "Released"}

def f(summary, status, kind, resolved=None):
    cat = "done" if status in DONE else "indeterminate"
    out = {"summary": summary, "status": {"name": status, "statusCategory": {"key": cat}}, "issuetype": {"name": kind}}
    if resolved:
        out["resolutiondate"] = resolved
    return out

def sub(key, summary, status="To Do"):
    return {"key": key, "fields": f(summary, status, "Sub-task")}

def link(key, summary, status, out="implements", inn="is implemented by"):
    return {"type": {"outward": out, "inward": inn}, "outwardIssue": {"key": key, "fields": f(summary, status, "Change")}}

ISSUES = {
    "PAY-123": ("10123", {**f("Refund limits for merchants", "In Progress", "Story"), "assignee": {"displayName": "Ann Dev"},
        "subtasks": [sub("PAY-124", "CM- deploy to UAT", "Done"), sub("PAY-125", "Write tests", "In Progress"), sub("PAY-126", "CM- deploy to PROD")],
        "issuelinks": [link("CM-4411", "PROD release 4.2.1", "Scheduled"), link("OPS-9", "Unrelated ops task", "Open", "relates to", "relates to")]},
        [("PAY-123 refund limits API", "https://bitbucket.acme.local/projects/PAY/repos/pay-api/pull-requests/42", "OPEN", "pay-api"),
         ("PAY-123 DB migration", "https://bitbucket.acme.local/projects/PAY/repos/pay-db/pull-requests/7", "MERGED", "pay-db")]),
    "PAY-130": ("10130", {**f("Refund limits screen in Picasso", "Code Review", "Story"), "assignee": {"displayName": "Raj Dev"},
        "subtasks": [sub("PAY-131", "CM- UAT deployment", "To Do")], "issuelinks": []},
        [("PAY-130 limits UI", "https://bitbucket.acme.local/projects/PAY/repos/picasso-ui/pull-requests/88", "OPEN", "picasso-ui"),
         ("PAY-130 old attempt", "https://bitbucket.acme.local/projects/PAY/repos/picasso-ui/pull-requests/80", "DECLINED", "picasso-ui")]),
    "OPS-77": ("10077", {**f("Renew batch server certificates", "To Do", "Task"), "assignee": None, "subtasks": [],
        "issuelinks": [link("CM-4420", "Certificate renewal window", "Approved")]}, []),
    # My completed work (found by "Add my completed").
    "PAY-101": ("10101", {**f("Refund report CSV export", "Done", "Story", "2026-11-12T16:20:00.000+0000"), "assignee": {"displayName": "Me"},
        "subtasks": [sub("PAY-102", "CM- deploy to PROD", "Done")], "issuelinks": [link("CM-4390", "PROD release 4.1.7", "Closed")]},
        [("PAY-101 refund CSV", "https://bitbucket.acme.local/projects/PAY/repos/pay-api/pull-requests/38", "MERGED", "pay-api")]),
    "PAY-088": ("10088", {**f("Batch retry for failed refunds", "Closed", "Story", "2026-10-28T11:05:00.000+0000"), "assignee": {"displayName": "Me"},
        "subtasks": [sub("PAY-089", "CM- UAT deployment", "Done")], "issuelinks": []},
        [("PAY-088 batch retry", "https://bitbucket.acme.local/projects/PAY/repos/pay-batch/pull-requests/12", "MERGED", "pay-batch")]),
    "OPS-61": ("10061", {**f("Rotate Touchpoint TLS certificates", "Resolved", "Task", "2026-10-02T09:40:00.000+0000"), "assignee": {"displayName": "Me"},
        "subtasks": [], "issuelinks": [link("CM-4301", "Certificate change window", "Closed")]}, []),
    # An epic whose stories point to it (Jira Cloud "parent"): found as child work items.
    "PAY-200": ("10200", {**f("Merchant refunds 2.0", "In Progress", "Epic"), "assignee": {"displayName": "Me"}, "subtasks": [],
        "issuelinks": [link("CM-4433", "Refunds 2.0 go-live", "Scheduled")]}, []),
    "PAY-201": ("10201", {**f("Refund approval workflow", "In Progress", "Story"), "assignee": {"displayName": "Me"},
        "subtasks": [sub("PAY-202", "Approval rules engine", "In Progress"), sub("PAY-203", "Approval emails", "To Do"),
                     sub("PAY-204", "CM- deploy approval workflow to UAT", "Done")],
        "issuelinks": [link("CM-4433", "Refunds 2.0 go-live", "Scheduled"), link("QA-31", "Regression pack for approvals", "Open", "is tested by", "tests")]},
        [("PAY-201 approval workflow", "https://bitbucket.acme.local/projects/PAY/repos/pay-api/pull-requests/57", "OPEN", "pay-api"),
         ("PAY-201 approval emails", "https://bitbucket.acme.local/projects/PAY/repos/pay-notify/pull-requests/9", "MERGED", "pay-notify")]),
    "OPS-90": ("10090", {**f("Scale refund batch for 2.0 volumes", "To Do", "Task"), "assignee": {"displayName": "Me"},
        "subtasks": [sub("OPS-91", "Add batch node", "To Do")], "issuelinks": []}, []),
    "PAY-205": ("10205", {**f("Refund limits per merchant tier", "Blocked", "Story"), "assignee": {"displayName": "Me"}, "subtasks": [], "issuelinks": []},
        [("PAY-205 tier limits (draft)", "https://bitbucket.acme.local/projects/PAY/repos/pay-api/pull-requests/61", "DECLINED", "pay-api")]),
}
MINE_DONE = ["PAY-101", "PAY-088", "OPS-61"]
CHILDREN = {"PAY-123": [("PAY-140", "Validate refund limits in the API", "In Progress", "Story"),
                         ("PAY-141", "Show limit errors to merchants", "To Do", "Story")],
            # the epic's stories, from two projects
            "PAY-200": [("PAY-201", "Refund approval workflow", "In Progress", "Story"), ("PAY-205", "Refund limits per merchant tier", "Blocked", "Story"),
                        ("OPS-90", "Scale refund batch for 2.0 volumes", "To Do", "Task"), ("PAY-206", "Refund reports for finance", "Done", "Story")]}
MINE_OPEN = ["PAY-123", "PAY-130", "PAY-200", "PAY-201", "OPS-90", "PAY-205"]  # assigned to me, not done (found by "Add my issues")

# CM change issues with an implementation window (times relative to today, so
# the demo calendar always has some).
import datetime as _dt
def _at(days, hour, minute=0):
    d = _dt.datetime.now().astimezone().replace(hour=hour, minute=minute, second=0, microsecond=0) + _dt.timedelta(days=days)
    return d.strftime("%Y-%m-%dT%H:%M:%S.000%z")
CM = {
    "CM-4411": ("PROD release 4.2.1", "Scheduled", _at(2, 21), _at(2, 23, 30)),
    "CM-4420": ("Certificate renewal window", "Approved", _at(6, 19), _at(6, 20)),
    "CM-4390": ("PROD release 4.1.7", "Closed", _at(-10, 21), _at(-10, 22)),
    "CM-4433": ("Refunds 2.0 go-live", "Scheduled", _at(1, 20), _at(1, 23)),
}

# A pretend Confluence (at /wiki, same login) for 🔎 Ask: a few pages.
PAGES = {
    "9001": ("Batch server restart runbook", "OPS", "<h2>Restart order</h2><p>Stop the refund batch first: <code>/opt/batch/stop.sh</code>, wait for the queue to drain, then restart the app servers.</p><p>Start the batch again with <code>/opt/batch/start.sh</code> and check logs/batch.log for ERROR lines.</p>"),
    "9002": ("Refund limits per merchant tier", "PAY", "<p>Tier A merchants may refund up to 5000 EUR per day, tier B 2500 EUR, tier C 1000 EUR. Limits are approved by the risk team; changes go through a CM change.</p>"),
    "9003": ("Release checklist 4.2", "PAY", "<p>Before the PROD release: freeze merges, run the regression pack, get CM approval, announce the window in the release channel.</p>"),
    "9004": ("Team lunch menu", "SOCIAL", "<p>Pizza on Fridays.</p>"),
    "9005": ("Restarting payment services after an outage", "OPS", "<p>If payments stop after an outage, restarting the payment API pods usually clears stuck connections. Check the ORA errors in the log first.</p>"),
    "9006": ("Certificate renewal procedure", "OPS", "<p>Certificates on the batch servers expire yearly. Renew them in the keystore and restart the batch afterwards.</p>"),
}
DESC = {"PAY-123": "Merchants need a daily refund limit. Limits per tier come from the risk team.", "PAY-205": "Blocked: waiting for the tier list (refund limits per merchant tier) from the merchant team.",
        "OPS-77": "Renew the TLS certificates on the batch servers before they expire; restart the batch after.", "PAY-201": "Refunds above the merchant limit need a second approver."}

def words_of(s):
    import re
    return [w for w in re.findall(r"[a-z0-9-]+", s.lower()) if len(w) > 1]

def hits(text, words, any_word):
    t = text.lower()
    return any(w in t for w in words) if any_word else all(w in t for w in words)

# ---- a pretend Azure DevOps under /ado (organization "http://127.0.0.1:<port>/ado", project Payments) ----
# Sign-in: personal access token "demo-pat". Made-up work items; changes stay in memory.
import base64, re as _re
ADO_AUTH = "Basic " + base64.b64encode(b":demo-pat").decode()
ME = {"displayName": "Demo User", "uniqueName": "demo.user@acme.example.com"}
ADO = {
    4101: {"System.Title": "Refund limits per merchant tier", "System.State": "Active", "System.WorkItemType": "User Story", "System.AssignedTo": ME, "Microsoft.VSTS.Common.Priority": 1,
           "System.Description": "<div>Tier <b>A</b> 5000 EUR, tier B 2500, tier C 1000 per day.</div>", "System.Tags": "payments; refunds", "System.IterationPath": "Payments\\Sprint 42"},
    4102: {"System.Title": "Write limit tests", "System.State": "New", "System.WorkItemType": "Task", "System.AssignedTo": ME},
    4103: {"System.Title": "Limit check skipped on retries", "System.State": "Active", "System.WorkItemType": "Bug", "System.AssignedTo": ME, "Microsoft.VSTS.Common.Priority": 2,
           "System.Description": "<p>Retries after a timeout bypass the daily limit.</p>"},
    4100: {"System.Title": "Refunds 2.0", "System.State": "Active", "System.WorkItemType": "Feature"},
    4090: {"System.Title": "Old refund report", "System.State": "Closed", "System.WorkItemType": "Bug", "System.AssignedTo": ME},
}
ADO_RELS = {4101: [{"rel": "System.LinkTypes.Hierarchy-Reverse", "url": BASE + "/ado/_apis/wit/workItems/4100"},
                   {"rel": "System.LinkTypes.Hierarchy-Forward", "url": BASE + "/ado/_apis/wit/workItems/4102"},
                   {"rel": "ArtifactLink", "url": "vstfs:///Git/PullRequestId/Payments%2Fpay-api%2F57", "attributes": {"name": "Pull Request"}}]}
ADO_COMMENTS = {4101: [{"text": "<p>Risk team confirmed the tiers.</p>", "createdDate": "2026-11-27T09:12:00Z", "createdBy": {"displayName": "Ann Dev"}}]}

def ado_wi(i):
    return {"id": i, "fields": {**ADO[i], "System.TeamProject": "Payments", "System.AreaPath": "Payments", "System.ChangedDate": "2026-11-28T10:00:00Z"}, "relations": ADO_RELS.get(i, [])}

def ado(h, method):
    u = urlparse(h.path); path = u.path[len("/ado"):] or "/"
    from urllib.parse import parse_qs, unquote
    q = {k: v[0] for k, v in parse_qs(u.query).items()}
    if not path.startswith("/_apis") and "/_apis/" not in path:  # a work item page in the browser
        m = _re.search(r"/_workitems/edit/(\d+)", path); i = int(m.group(1)) if m else 0
        body = f"<h1>#{i} {ADO[i]['System.Title']}</h1><p>{ADO[i]['System.State']}</p>" if i in ADO else "<h1>Azure DevOps (demo)</h1>"
        h.send_response(200); h.send_header("Content-Type", "text/html; charset=utf-8"); h.end_headers(); h.wfile.write(("<!doctype html><meta charset=utf-8>" + body).encode()); return
    if h.headers.get("Authorization") != ADO_AUTH:
        h.send_response(203); h.send_header("Content-Type", "text/html"); h.end_headers(); h.wfile.write(b"<html>Sign in</html>"); return
    n = int(h.headers.get("Content-Length") or 0); data = json.loads(h.rfile.read(n) or b"null") if n else None
    if path == "/_apis/connectionData":
        return h.send({"authenticatedUser": {"id": "me-0001", "providerDisplayName": "Demo User", "properties": {"Account": {"$value": ME["uniqueName"]}}}})
    m = _re.match(r"^/[^/]+/_apis/git/repositories/[^/]+/pullrequests/(\d+)$", path)
    if m:  # a pull request linked to a work item
        return h.send({"pullRequestId": int(m.group(1)), "title": "Refund limits per tier", "status": "active", "createdBy": {"displayName": "Ann Dev"}, "repository": {"name": "pay-api", "project": {"name": "Payments"}}})
    if path.endswith("/_apis/git/pullrequests"):  # waiting for my review
        return h.send({"value": [
            {"pullRequestId": 61, "title": "Retry limit check", "status": "active", "creationDate": "2026-11-29T08:00:00Z", "createdBy": {"displayName": "Ann Dev"}, "repository": {"name": "pay-api", "project": {"name": "Payments"}}, "reviewers": [{"id": "me-0001", "vote": 0}]},
            {"pullRequestId": 63, "title": "Batch window config", "status": "active", "isDraft": True, "creationDate": "2026-11-30T07:30:00Z", "createdBy": {"displayName": "Raj Ops"}, "repository": {"name": "batch-jobs", "project": {"name": "Payments"}}, "reviewers": [{"id": "me-0001", "vote": 0}]},
            {"pullRequestId": 58, "title": "Already approved", "status": "active", "createdBy": {"displayName": "Ann Dev"}, "repository": {"name": "pay-api", "project": {"name": "Payments"}}, "reviewers": [{"id": "me-0001", "vote": 10}]}]})
    if path.endswith("/_apis/build/builds/901/timeline"):  # why the nightly failed
        return h.send({"records": [{"name": "Checkout", "type": "Task", "result": "succeeded", "log": {"id": 2}},
                                   {"name": "Run batch tests", "type": "Task", "result": "failed", "log": {"id": 6},
                                    "issues": [{"type": "error", "message": "SettlementBatchTest.cutoff: expected 02:00 but was 01:30"}, {"type": "error", "message": "Process completed with exit code 1."}]},
                                   {"name": "Nightly", "type": "Job", "result": "failed"}]})
    if path.endswith("/_apis/build/builds/901/logs/6"):
        lines = [f"2026-11-30T02:0{i // 10}:{i % 10}0Z [test] {t}" for i, t in enumerate(["Running SettlementBatchTest"] * 3 + ["cutoff ... FAILED", "expected 02:00 but was 01:30", "Tests: 41 passed, 1 failed", "##[error]Process completed with exit code 1."])]
        return h.send({"count": len(lines), "value": lines})
    if path.endswith("/_apis/build/builds"):  # the latest run of each pipeline
        web = lambda n: {"web": {"href": f"{BASE}/ado/Payments/_build/results?buildId={n}"}}
        return h.send({"value": [
            {"id": 904, "definition": {"name": "pay-api CI"}, "buildNumber": "20261130.4", "status": "completed", "result": "succeeded", "sourceBranch": "refs/heads/main", "finishTime": "2026-11-30T09:10:00Z", "_links": web(904)},
            {"id": 901, "definition": {"name": "batch-jobs nightly"}, "buildNumber": "20261130.1", "status": "completed", "result": "failed", "sourceBranch": "refs/heads/release/4.2.1", "finishTime": "2026-11-30T02:05:00Z", "_links": web(901)},
            {"id": 907, "definition": {"name": "pay-ui CI"}, "buildNumber": "20261130.7", "status": "inProgress", "result": "", "sourceBranch": "refs/heads/feature/PAY-130-limits-ui", "_links": web(907)}]})
    if path == "/_apis/wit/workitems" and method == "GET":
        return h.send({"value": [ado_wi(int(i)) for i in q.get("ids", "").split(",") if i.isdigit() and int(i) in ADO]})
    if path.endswith("/_apis/wit/wiql") and "CONTAINS" in (data or {}).get("query", ""):  # Ask: the words in the title or description
        words = [w.lower() for w in _re.findall(r"CONTAINS '([^']*)'", data["query"])]
        any_word = " OR (" in data["query"] or ") OR (" in data["query"]
        text = lambda f: (f.get("System.Title", "") + " " + _re.sub(r"<[^>]*>", " ", f.get("System.Description", ""))).lower()
        return h.send({"workItems": [{"id": i} for i, f in ADO.items() if (any if any_word else all)(w in text(f) for w in words)]})
    if path.endswith("/_apis/wit/wiql"):
        return h.send({"workItems": [{"id": i} for i, f in ADO.items() if f.get("System.AssignedTo") and f["System.State"] not in ("Closed", "Done", "Removed")]})
    m = _re.match(r"^/_apis/wit/workitems/(\d+)$", path)
    if m and method == "PATCH":
        i = int(m.group(1))
        for op in data or []:
            k = op["path"].replace("/fields/", "")
            if k == "System.AssignedTo":
                if op["value"]: ADO[i][k] = {**ME, "uniqueName": op["value"]}
                else: ADO[i].pop(k, None)
            else: ADO[i][k] = op["value"]
        return h.send(ado_wi(i))
    m = _re.match(r"^/[^/]+/_apis/wit/workItems/(\d+)/comments$", path)
    if m:
        i = int(m.group(1))
        if method == "POST":
            ADO_COMMENTS.setdefault(i, []).append({"text": data["text"], "createdDate": "2026-11-29T12:00:00Z", "createdBy": {"displayName": "Demo User"}})
        return h.send({"comments": ADO_COMMENTS.get(i, [])})
    if path.endswith("/states"):
        return h.send({"value": [{"name": s} for s in ("New", "Active", "Resolved", "Closed")]})
    if path.endswith("/_apis/wit/workitemtypes"):
        return h.send({"value": [{"name": t} for t in ("Bug", "Task", "User Story", "Feature", "Test Case")]})
    m = _re.match(r"^/[^/]+/_apis/wit/workitems/\$(.+)$", path)
    if m and method == "POST":
        i = max(ADO) + 1; it = {"System.WorkItemType": unquote(m.group(1)), "System.State": "New"}
        for op in data or []:
            if op["path"].startswith("/fields/"):
                it[op["path"][8:]] = {**ME, "uniqueName": op["value"]} if op["path"].endswith("AssignedTo") else op["value"]
            elif op["path"] == "/relations/-":
                ADO_RELS.setdefault(i, []).append({"rel": op["value"]["rel"], "url": op["value"]["url"]})
                pm = _re.search(r"/(\d+)$", op["value"]["url"])
                if pm: ADO_RELS.setdefault(int(pm.group(1)), []).append({"rel": "System.LinkTypes.Hierarchy-Forward", "url": f"{BASE}/ado/_apis/wit/workItems/{i}"})
        ADO[i] = it
        return h.send({"id": i})
    h.send({"message": "not in the demo: " + path}, 404)

# Jira changes from QuietSignal's Jira page (status, comment, assign) — kept in memory
JIRA_FLOW = ["To Do", "In Progress", "Code Review", "Blocked", "Done"]
def jira_write(h, method):
    if h.headers.get("Authorization") != "Bearer demo-token":
        return h.send({}, 401)
    n = int(h.headers.get("Content-Length") or 0); data = json.loads(h.rfile.read(n) or b"{}") if n else {}
    parts = urlparse(h.path).path.split("/")
    if urlparse(h.path).path == "/rest/api/2/issue" and method == "POST":  # a new issue (◆ Create in Jira)
        fl = data.get("fields", {}); proj = fl.get("project", {}).get("key", "PAY")
        num = 900 + sum(1 for k in ISSUES if k.startswith(proj + "-9"))
        key = f"{proj}-{num}"
        ISSUES[key] = (str(20000 + num), {**f(fl.get("summary", ""), "To Do", fl.get("issuetype", {}).get("name", "Task")), "assignee": None, "subtasks": [], "issuelinks": []}, [])  # same shape as the others
        return h.send({"id": ISSUES[key][0], "key": key}, 201)
    if len(parts) < 7 or parts[5] not in ISSUES:
        return h.send({"errorMessages": ["Issue does not exist"]}, 404)
    fields = ISSUES[parts[5]][1]
    if parts[6] == "transitions" and method == "POST":
        name = JIRA_FLOW[int(data["transition"]["id"]) - 1]
        fields["status"] = f("", name, "")["status"]
        return h.send({}, 200)
    if parts[6] == "comment" and method == "POST":
        fields.setdefault("comment", {"comments": []})["comments"].append({"author": {"displayName": "Demo User"}, "body": data.get("body", ""), "created": "2026-12-01T09:00:00.000+0000"})
        return h.send({"id": "1"}, 201)
    if parts[6] == "assignee" and method == "PUT":
        fields["assignee"] = {"name": data["name"], "displayName": "Demo User"} if data.get("name") else None
        return h.send({}, 200)
    h.send({}, 404)

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(b)
    def do_POST(self):
        if self.path.startswith("/ado"): return ado(self, "POST")
        return jira_write(self, "POST")
    def do_PUT(self):
        return jira_write(self, "PUT")
    def do_PATCH(self):
        if self.path.startswith("/ado"): return ado(self, "PATCH")
        self.send({}, 404)
    def do_GET(self):
        if self.path.startswith("/ado"): return ado(self, "GET")
        u = urlparse(self.path); q = dict(p.split("=", 1) for p in u.query.split("&") if "=" in p)
        if self.headers.get("Authorization") != "Bearer demo-token":
            return self.send({}, 401)
        parts = u.path.split("/")
        if u.path == "/rest/api/2/myself":
            return self.send({"name": "demo", "displayName": "Demo User"})
        if u.path.startswith("/rest/api/2/issue/") and u.path.endswith("/transitions"):
            return self.send({"transitions": [{"id": str(i), "name": n, "to": {"name": n}} for i, n in enumerate(JIRA_FLOW, 1)]})
        if u.path == "/wiki/rest/api/space":
            return self.send({"results": [{"key": "OPS", "name": "Operations"}, {"key": "PAY", "name": "Payments"}, {"key": "SOCIAL", "name": "Social"}], "size": 3})
        if u.path == "/wiki/rest/api/content/search":  # the local copy: a space's pages, two per answer
            from urllib.parse import unquote_plus, quote
            import re
            cql = unquote_plus(q.get("cql", "")); m = re.search(r'space = "([^"]+)"', cql)
            mine = [(pid, v) for pid, v in PAGES.items() if m and v[1] == m.group(1)]
            start = int(q.get("cursor", "0")); chunk = mine[start:start + 2]
            res = [{"id": pid, "type": "page", "title": t, "version": {"number": 1, "when": "2026-11-18T09:00:00.000Z"}, "space": {"key": sp, "name": {"OPS": "Operations", "PAY": "Payments"}.get(sp, sp)},
                    "body": {"storage": {"value": body}}, "_links": {"webui": f"/spaces/{sp}/pages/{pid}"}} for pid, (t, sp, body) in chunk]
            links = {"base": BASE + "/wiki"}
            if start + 2 < len(mine) and "lastmodified" not in cql:
                links["next"] = "/rest/api/content/search?cql=" + quote(cql) + "&expand=body.storage,version,space&limit=50&cursor=" + str(start + 2)
            return self.send({"results": res if "lastmodified" not in cql else [], "_links": links})
        if u.path == "/wiki/rest/api/search":
            from urllib.parse import unquote_plus
            import re
            cql = unquote_plus(q.get("cql", "")); words = [w for t in re.findall(r'text ~ "([^"]*)"', cql) for w in words_of(t)]
            res = []
            for pid, (title, space, body) in PAGES.items():
                plain = re.sub("<[^>]+>", " ", body)
                if hits(title + " " + plain, words, False):
                    res.append({"content": {"id": pid, "type": "page", "title": title}, "title": title, "url": f"/spaces/{space}/pages/{pid}",
                        "excerpt": " ".join(plain.split())[:160], "lastModified": "2026-11-18T09:00:00.000Z", "resultGlobalContainer": {"title": space}})
            return self.send({"results": res, "_links": {"base": BASE + "/wiki"}})
        if u.path.startswith("/wiki/rest/api/content/"):
            pid = parts[5]
            if pid in PAGES:
                return self.send({"id": pid, "title": PAGES[pid][0], "body": {"storage": {"value": PAGES[pid][2]}}})
            return self.send({}, 404)
        if u.path in ("/rest/api/3/search/jql", "/rest/api/2/search"):
            from urllib.parse import unquote_plus
            jql = unquote_plus(q.get("jql", ""))
            if "text ~" in jql:  # 🔎 Ask: issues whose summary / description has the words
                import re
                terms = re.findall(r'text ~ "([^"]*)"', jql); any_word = " OR " in jql
                words = [w for t in terms for w in words_of(t)]
                out = []
                for k, (iid, fields, _) in ISSUES.items():
                    if hits(fields["summary"] + " " + DESC.get(k, ""), words, any_word):
                        out.append({"key": k, "fields": {**fields, "description": DESC.get(k, ""), "updated": "2026-11-20T10:00:00.000+0000",
                            "project": {"name": k.split("-")[0]}, "comment": {"comments": []}}})
                return self.send({"issues": out})
            if jql.startswith("parent = ") or jql.startswith('"Epic Link" = '):  # child work items (Cloud parent / Server Epic Link)
                kids = CHILDREN.get(jql.split(" = ")[1].split()[0], [])
                return self.send({"issues": [{"key": k, "fields": {"summary": s, "status": {"name": st}, "issuetype": {"name": t}}} for k, s, st, t in kids]})
            keys = MINE_OPEN if "!=" in jql else MINE_DONE
            return self.send({"issues": [{"key": k} for k in keys], "total": len(keys)})
        if u.path.startswith("/rest/api/2/issue/CM-") and parts[5] in CM:
            summary, status, start, end = CM[parts[5]]
            return self.send({"key": parts[5], "names": {"summary": "Summary", "customfield_10501": "Planned start", "customfield_10502": "Planned end"},
                "fields": {"summary": summary, "status": {"name": status}, "customfield_10501": start, "customfield_10502": end}})
        if u.path.startswith("/rest/api/2/issue/"):
            key = parts[5]
            if key not in ISSUES:
                return self.send({}, 404)
            if u.path.endswith("/remotelink"):
                return self.send([])
            iid, fields, _ = ISSUES[key]
            return self.send({"id": iid, "key": key, "fields": fields})
        by_id = {v[0]: v for v in ISSUES.values()}
        iss = by_id.get(q.get("issueId", ""))
        if u.path.endswith("/issue/summary"):
            return self.send({"summary": {"pullrequest": {"byInstanceType": {"stash": {}} if iss and iss[2] else {}}}})
        if u.path.endswith("/issue/detail"):
            prs = [{"name": n, "url": url, "status": s, "repositoryName": r, "author": {"name": "dev"}} for n, url, s, r in (iss[2] if iss else [])]
            return self.send({"detail": [{"pullRequests": prs}]})
        self.send({}, 404)

ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
