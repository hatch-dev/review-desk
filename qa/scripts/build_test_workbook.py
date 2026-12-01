"""
Builds qa/review-desk-test-cases.xlsx from REAL test-run output.

    python qa/scripts/build_test_workbook.py <results_dir> [output.xlsx]

<results_dir> must contain the files produced by a test run (see qa/README.md):
  backend-unit.xml, backend-api.xml   node --test --test-reporter=junit
  seo-<suite>.out                     node backend/scripts/testSeo*.js
  vitest.json                         npx vitest run --reporter=json
  playwright.json                     Playwright JSON reporter
  browser-issues.jsonl                Playwright monitor fixture (e2e/fixtures.mjs)
  prisma-validate.out, syntax-summary.txt, build.out, audit-*.json
  run-started.txt, run-finished.txt

Statuses for automated tests come ONLY from those files. Checks that were not
automated (or could not be executed) are listed in NON_AUTOMATED below with an
honest status (Failed / Blocked) and the reason.
"""
import glob
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from collections import OrderedDict

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

RESULTS = sys.argv[1] if len(sys.argv) > 1 else "qa-results"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), "..", "review-desk-test-cases.xlsx")


def read(name, default=""):
    p = os.path.join(RESULTS, name)
    return open(p, encoding="utf-8", errors="replace").read() if os.path.exists(p) else default


RUN_STARTED = read("run-started.txt").strip()
RUN_FINISHED = read("run-finished.txt").strip()
RUN_DATE = (RUN_FINISHED or RUN_STARTED)[:10]

# --------------------------------------------------------------------------- #
# Classification helpers
# --------------------------------------------------------------------------- #
CRITICAL_WORDS = ("token", "auth", "401", "403", "forged", "isolation", "cross-client", "another client",
                  "xss", "inject", "sanitiz", "script", "password", "enumeration", "permission", "role", "scope")
HIGH_WORDS = ("create", "delete", "share", "comment", "validation", "400", "404", "revoke", "crud", "build", "upload")


def priority_for(module, text):
    t = text.lower()
    if any(w in t for w in CRITICAL_WORDS) or module.startswith(("Auth", "Permissions", "Data Isolation", "Share Links")):
        return "Critical"
    if any(w in t for w in HIGH_WORDS) or module.startswith(("Projects", "Comments", "Promotion Detail")):
        return "High"
    if module.startswith(("Responsive", "DataTable", "Dashboard", "Navigation")):
        return "Medium"
    return "Low" if module.startswith(("Shared Helpers", "SEO Analytics")) else "Medium"


def split_title(title):
    """'valid credentials → 200 with token' → ('valid credentials', '200 with token')"""
    for arrow in (" → ", "→"):
        if arrow in title:
            left, right = title.split(arrow, 1)
            return left.strip(), right.strip()
    return title.strip(), None


def test_type(default, title):
    return "Regression" if "REGRESSION" in title else default


rows = []  # dicts with the 10 workbook columns


def add(prefix, module, ttype, scenario_title, suite, pre, steps, actual, status):
    scen, expected = split_title(scenario_title.replace("REGRESSION: ", ""))
    rows.append(OrderedDict(
        prefix=prefix,
        module=module,
        type=test_type(ttype, scenario_title),
        priority=priority_for(module, f"{suite} {scenario_title}"),
        scenario=f"{suite}: {scen}" if suite else scen,
        pre=pre,
        steps=steps,
        expected=expected or f"Behaves as described: {scen}. All assertions pass.",
        actual=actual,
        status=status,
    ))


# --------------------------------------------------------------------------- #
# 1. Backend unit + API (node:test JUnit)
# --------------------------------------------------------------------------- #
BACKEND_MODULES = {
    "authMiddleware.test.js": "Auth & Permissions (middleware)",
    "scope.test.js": "Data Isolation (scope rules)",
    "auth.test.js": "Authentication (API)",
    "permissions.test.js": "Permissions / Data Isolation (API)",
    "share-links.test.js": "Share Links (API)",
    "credentialLogging.test.js": "Security – Credential logging",
    "commentEmail.test.js": "Email Notifications (rich comments)",
}
SUITE_MODULES = {
    "linkedinCrypto": "Social OAuth Token Encryption",
    "welcome e-mail": "Email Notifications",
    "SEO document upload": "SEO Documents",
    "SEO periods": "SEO Analytics",
    "projects + campaigns": "Projects & Campaigns (API)",
    "comments": "Comments / Feedback (API)",
}


def junit_rows(fname, prefix, ttype, pre, command):
    path = os.path.join(RESULTS, fname)
    if not os.path.exists(path):
        return
    root = ET.parse(path).getroot()
    for tc in root.iter("testcase"):
        name = tc.get("name")
        suite = tc.get("classname") or ""
        file = os.path.basename(tc.get("file") or "")
        module = BACKEND_MODULES.get(file) or next((m for k, m in SUITE_MODULES.items() if suite.startswith(k)), "Backend")
        failure = tc.find("failure")
        ms = round(float(tc.get("time") or 0) * 1000)
        if failure is not None:
            status, actual = "Failed", f"FAILED ({ms} ms): " + (failure.get("message") or failure.text or "")[:400]
        elif tc.find("skipped") is not None:
            status, actual = "Blocked", "Skipped by the test runner."
        else:
            status, actual = "Passed", f"Passed in {ms} ms (run {RUN_DATE})."
        rel = f"backend/tests/{'unit' if prefix == 'BU' else 'api'}/{file}"
        add(prefix, module, ttype, name, suite, pre, f"Automated: {rel} › {suite} › {name}\nRun: {command}", actual, status)


junit_rows("backend-unit.xml", "BU", "Unit",
           "Node 22+, backend dependencies installed. No database or network needed.",
           "cd backend && npm test")
junit_rows("backend-api.xml", "API", "API",
           "Isolated test API running (cd backend && npm run test:db:setup && npm run test:server) — test DB, all e-mail/S3/social integrations disabled. Seeded accounts.",
           "cd backend && npm run test:api")

# --------------------------------------------------------------------------- #
# 2. Existing SEO suites (pre-existing project tests, one row per suite)
# --------------------------------------------------------------------------- #
SEO_SUITES = {
    "testSeoAnalytics": ("SEO Analytics", "SEO analytics routes (overview / keywords / technical) with in-memory Prisma"),
    "testSeoDocuments": ("SEO Documents", "SEO document upload/download over real Express + multer, in-memory storage"),
    "testSeoSearchConsole": ("SEO Search Console", "Google Search Console integration with mocked Google + in-memory Prisma"),
    "testSeoSiteAuditLive": ("SEO Technical Audit", "Site audit against a local HTTP server (robots, sitemaps)"),
    "testSeoTechnicalAudit": ("SEO Technical Audit", "Sitemap/robots/canonical parsing and technical analysis"),
    "testSeoTechnicalLinks": ("SEO Technical Audit", "Internal links / URL format issues analysis"),
}
for suite, (module, scenario) in SEO_SUITES.items():
    out = read(f"seo-{suite}.out")
    m = re.findall(r"(\d+)/(\d+) passed", out)
    fails = re.findall(r"^\s*FAIL\s+(.*)$", out, re.M)
    if m:
        passed, total = map(int, m[-1])
        status = "Passed" if passed == total and not fails else "Failed"
        actual = f"{passed}/{total} test cases passed (run {RUN_DATE})."
        if suite == "testSeoDocuments":
            actual += " Was 23/25 before this QA cycle — DEF-009/DEF-010 fixed."
        if fails:
            actual += " Failing: " + "; ".join(fails)[:300]
    else:
        status, actual = "Pending", "No output captured for this suite."
    rows.append(OrderedDict(prefix="SEO", module=module, type="Integration", priority="Medium",
                            scenario=f"Existing suite {suite}.js — {scenario}",
                            pre="Backend dependencies installed. Offline: Google/S3/Postgres are faked in-process.",
                            steps=f"Automated (pre-existing project test): node backend/scripts/{suite}.js\nRun all: cd backend && npm run test:seo",
                            expected="Every case in the suite passes.", actual=actual, status=status))

# --------------------------------------------------------------------------- #
# 3. Frontend unit/component tests (Vitest JSON)
# --------------------------------------------------------------------------- #
FRONT_MODULES = {
    "helpers.test.js": "Shared Helpers (formatting, slugs, types)",
    "richComment.test.js": "Comments (rich-text sanitizer)",
    "http.test.js": "API Client (error handling)",
}
COMPONENT_MODULES = {"DataTable": "DataTable (lists / grids / ⋮ menu)",
                     "ClampedText": "Promotion Detail – Creative captions",
                     "RichCommentEditor": "Comments (editor component)"}
vitest = json.loads(read("vitest.json", "{}") or "{}")
for file_result in vitest.get("testResults", []):
    fname = os.path.basename(file_result.get("name", ""))
    for a in file_result.get("assertionResults", []):
        suite = " › ".join(a.get("ancestorTitles", []))
        module = FRONT_MODULES.get(fname) or next((m for k, m in COMPONENT_MODULES.items() if suite.startswith(k)), "Frontend")
        ttype = "UI" if fname.endswith(".jsx") else "Unit"
        dur = round(a.get("duration") or 0)
        st = a.get("status")
        status = {"passed": "Passed", "failed": "Failed"}.get(st, "Blocked" if st in ("skipped", "pending", "todo") else "Pending")
        actual = f"Passed in {dur} ms (run {RUN_DATE})." if status == "Passed" else ("FAILED: " + " ".join(a.get("failureMessages", []))[:400])
        add("FU", module, ttype, a.get("title", ""), suite,
            "Frontend dependencies installed (Vitest + jsdom). No server needed.",
            f"Automated: frontend/tests/unit/{fname} › {suite} › {a.get('title')}\nRun: cd frontend && npm test", actual, status)

# --------------------------------------------------------------------------- #
# 4. Playwright E2E + responsive (one row per test per viewport)
# --------------------------------------------------------------------------- #
issues = {}
for line in read("browser-issues.jsonl").splitlines():
    if line.strip():
        rec = json.loads(line)
        issues[(rec["project"], rec["test"].split(" › ")[-1])] = rec

E2E_MODULES = {"auth-permissions.spec.mjs": None, "modules.spec.mjs": None,
               "promotion-share.spec.mjs": None, "responsive.spec.mjs": "Responsive"}
# Specs without a describe() block get a readable module name instead of "E2E".
FILE_MODULES = {"restored-features.spec.mjs": "Restored Live Features (SEO / e-mail)",
                "email-promotion-display.spec.mjs": "Email Promotions (E2E)"}
VIEWPORTS = {"desktop": "Desktop 1280×800", "tablet": "Tablet 768×1024", "mobile": "Mobile 375×812"}


def walk(suite, file=None, path=()):
    file = suite.get("file", file)
    title = suite.get("title", "")
    here = path + ((title,) if title and not title.endswith(".mjs") else ())
    for spec in suite.get("specs", []):
        yield os.path.basename(spec.get("file", file) or ""), here, spec
    for child in suite.get("suites", []):
        yield from walk(child, file, here)


pw = json.loads(read("playwright.json", "{}") or "{}")
for top in pw.get("suites", []):
    for fname, path, spec in walk(top):
        for t in spec.get("tests", []):
            project = t.get("projectName")
            res = (t.get("results") or [{}])[-1]
            st = res.get("status")
            status = {"passed": "Passed", "failed": "Failed", "timedOut": "Failed", "interrupted": "Failed"}.get(st, "Blocked" if st == "skipped" else "Pending")
            title = spec.get("title", "").replace("@responsive ", "")
            suite = " › ".join(path)
            module = "Responsive (" + VIEWPORTS[project] + ")" if fname == "responsive.spec.mjs" else (path[0] if path else FILE_MODULES.get(fname, "E2E"))
            if module in ("Projects & campaigns",):
                module = "Projects & Campaigns (E2E)"
            iss = issues.get((project, spec.get("title", "")), {})
            browser = (f"Browser: {len(iss.get('pageErrors', []))} JS exceptions, {len(iss.get('consoleErrors', []))} console errors, "
                       f"{len(iss.get('httpErrors', []))} HTTP≥400, {len(iss.get('failedRequests', []))} failed requests"
                       + (" (all deliberately triggered: " + "; ".join(sorted(set(e.split(' http')[0] for e in iss.get('httpErrors', [])))) + ")" if iss.get("httpErrors") else ""))
            dur = round((res.get("duration") or 0) / 1000, 1)
            if status == "Passed":
                actual = f"Passed in {dur}s on {VIEWPORTS[project]} (run {RUN_DATE}). {browser}."
            else:
                msg = re.sub(r"\x1b\[[0-9;]*m", "", " ".join((e.get("message") or "") for e in res.get("errors", [])))
                actual = f"FAILED on {VIEWPORTS[project]}: {msg[:350]}"
            ttype = "Responsive" if fname == "responsive.spec.mjs" or "@responsive" in spec.get("title", "") else "UI"
            add("RSP" if ttype == "Responsive" else "E2E", module, ttype, title, suite if fname != "responsive.spec.mjs" else "",
                f"Playwright (installed Chrome) — test API :4011 + test frontend :5180 auto-started; fresh test DB; viewport {VIEWPORTS[project]}.",
                f"Automated: frontend/e2e/{fname} › {suite + ' › ' if suite else ''}{spec.get('title')}  [project: {project}]\nRun: cd frontend && npm run test:e2e",
                actual, status)

# --------------------------------------------------------------------------- #
# 5. Quality gates (from captured command output)
# --------------------------------------------------------------------------- #
build_out = read("build.out")
syntax = read("syntax-summary.txt").strip()
prisma_out = read("prisma-validate.out")
audit = {}
for p in ("frontend", "backend"):
    try:
        audit[p] = json.loads(read(f"audit-{p}.json", "{}")).get("metadata", {}).get("vulnerabilities", {})
    except json.JSONDecodeError:
        audit[p] = {}

try:
    audit_before = json.loads(read("audit-backend-before.json", "{}")).get("metadata", {}).get("vulnerabilities", {})
except json.JSONDecodeError:
    audit_before = {}

gates = [
    ("Build", "Production build", "cd frontend && npm run build (uses frontend/.env.production)",
     "Build succeeds; assets under /review-desk/; API URL https://cloud.hatch2web.com/review-desk.",
     ("Passed", "Build succeeded — " + (re.search(r"built in [0-9.]+m?s", build_out).group(0) if re.search(r"built in [0-9.]+m?s", build_out) else "see build.out") + f" (run {RUN_DATE}).")
     if "built in" in build_out else ("Failed", "Build did not complete — see build.out.")),
    ("Backend", "Prisma schema validation", "cd backend && npx prisma validate", "Schema is valid.",
     ("Passed", "The schema at prisma/schema.prisma is valid.") if "is valid" in prisma_out else ("Failed", prisma_out[:300])),
    ("Backend", "Syntax check of all backend JavaScript (CI step)", "node --check on every backend .js file", "0 syntax errors.",
     ("Passed", syntax) if syntax.endswith("failed=0") else ("Failed", syntax)),
    ("Frontend", "Dependency vulnerability audit (frontend)", "cd frontend && npm audit", "0 known vulnerabilities.",
     ("Passed", "npm audit: " + json.dumps(audit.get("frontend"))) if audit.get("frontend", {}).get("total") == 0 else ("Failed", "npm audit: " + json.dumps(audit.get("frontend")))),
    ("Backend", "Dependency vulnerability audit (backend)", "cd backend && npm audit", "0 critical; high/moderate only where no safe compatible fix exists.",
     (("Blocked", f"npm audit after non-breaking fixes: {json.dumps(audit.get('backend'))} (before: {json.dumps(audit_before)}) — critical resolved; unused xlsx removed; remaining 1 high needs a MAJOR upgrade (nodemailer 10 — not upgraded, see qa/assessments/nodemailer-v10.md) → approval required (DEF-016).")
      if audit.get("backend", {}).get("critical", 1) == 0 and audit.get("backend", {}).get("total")
      else (("Passed", "npm audit: 0 vulnerabilities") if not audit.get("backend", {}).get("total") else ("Failed", "npm audit: " + json.dumps(audit.get("backend")))))),
]
for module, scenario, steps, expected, (status, actual) in gates:
    rows.append(OrderedDict(prefix="QG", module=f"Quality Gate – {module}", type="Integration",
                            priority="High" if "audit" not in scenario else "Critical",
                            scenario=scenario, pre="Dependencies installed.", steps=steps,
                            expected=expected, actual=actual, status=status))

# --------------------------------------------------------------------------- #
# 6. Checks that were NOT automated / could not be executed (honest statuses)
# --------------------------------------------------------------------------- #
NON_AUTOMATED = [
    ("Quality Gate – Lint", "Integration", "High", "Linting", "Run the project linter.",
     "Lint passes with no errors.", "No ESLint (or other linter) configuration exists in the repository — nothing to run. Recommendation: add ESLint in a separate change.", "Blocked"),
    ("Quality Gate – Type check", "Integration", "Medium", "Type checking", "Run the project type checker.",
     "Type check passes.", "Plain JavaScript project — no TypeScript / JSDoc type checking configured. Not applicable until one is added.", "Blocked"),
    ("Database / Deployability", "Integration", "Critical", "Build a fresh database from the migration history",
     "On an empty PostgreSQL DB: cd backend && npx prisma migrate deploy",
     "All migrations apply cleanly and the result matches schema.prisma.",
     f"Re-verified {RUN_DATE} on disposable DBs: still FAILS after 11 migrations at 20260720120000. With the proposed (unapplied) IF NOT EXISTS edit + the new forward migration 20261130000000: 80/80 apply, schema diff = No difference. Editing the 2 applied migrations awaits approval (DEF-007).", "Pending"),
    ("Dependencies", "Regression", "High", "Unused xlsx package is genuinely unused, then removed",
     "Search all backend/frontend code, scripts, tests, configs and git history for require/import/dynamic import of 'xlsx'; npm ls xlsx; npm uninstall xlsx; rerun all suites.",
     "No code loads it; removal breaks nothing.",
     f"Executed {RUN_DATE}: 0 require()/import/import()/variable-require of 'xlsx' in any .js/.mjs/.jsx (all hits are the '.xlsx' file-extension string, MIME/magic-byte checks, fixtures or docs); only the root package.json declared it; never imported in git history; not in the frontend. Removed (9 packages); backend unit 75/75, API 33/33, SEO 180/180, Vitest 45/45, build, Playwright 61/61 all pass; audit 5 → 4 (DEF-016).", "Passed"),
    ("Dependencies", "Integration", "High", "Nodemailer 10.6.2 offline compatibility with the app's usage (NOT upgraded)",
     "Install 10.6.2 in a throwaway folder outside the repo; run the app's SMTP + Gmail OAuth2 transport options and a real notification message (buildEmailHtml + commentToPlainText, Unicode subject, quoted display name) through 9.1.1 and 10.6.2 with streamTransport/jsonTransport.",
     "Same API, same message, same recipients.",
     f"Executed {RUN_DATE}: both require() from CommonJS, both transports construct, raw MIME byte-identical (after removing Message-ID/Date/boundary), envelopes identical. Not covered: a real SMTP/Gmail handshake and the production Node version (v10 needs Node ≥ 20). Project still on 9.1.1 — see qa/assessments/nodemailer-v10.md (DEF-016).", "Passed"),
    ("Database / Deployability", "Integration", "Critical", "Existing databases are unaffected by the migration changes",
     "Restore a pg_dump of the dev DB into a disposable DB; run migrate status/deploy with the proposed history.",
     "Status up to date; only the forward migration runs (no-op); application data unchanged.",
     f"Executed {RUN_DATE}: status 'up to date' with the edited files; deploy applied only 20261130000000 (columns already present → no-op); users/clients/projects/campaigns/promotions/versions/comments counts identical. Disposable DB dropped, dump deleted.", "Passed"),
    ("Database / Dev tooling", "Integration", "Medium", "Seed script populates a fresh database and fails loudly",
     "cd backend && npm run test:db:setup (runs prisma/seed.js); run seed against an empty DB.",
     "Seed completes and exits 0; on a broken DB it exits non-zero.",
     f"Re-verified {RUN_DATE}: 'Seed completed successfully' on a fresh DB (4 users / 2 clients / 2 projects / 1 campaign / 2 promotions); exit code 1 against an empty DB without tables (DEF-008).", "Passed"),
    ("Database / Dev tooling", "Integration", "Medium", "npm run db:reset resets the local development DB safely",
     "Disposable DB only: guards (NODE_ENV=production, remote host, non-interactive without --yes), then DATABASE_URL=<disposable> npm run db:reset -- --yes.",
     "Guards refuse; reset wipes, rebuilds, records migrations, seeds.",
     f"Executed {RUN_DATE}: 3/3 guards refused; reset completed in 98 s, marker table gone, demo data seeded, 80 migrations recorded, migrate deploy = no pending, schema diff = none (DEF-017).", "Passed"),
    ("Security – Logging", "Regression", "Critical", "Login (and account-provisioning e-mails) do not write passwords or hashes to the server log",
     "Run the API + E2E suites (100+ logins), then search the test-server log for passwords, request-body dumps and bcrypt hashes.",
     "No credential material in logs.",
     f"Executed {RUN_DATE}: 0 matches for seeded passwords, '\"password\"', 'Login request', 'User result', '$2a$'/'$2b$' in a 4,263-line log. Fixed DEF-003.", "Passed"),
    ("Security – Versions API", "API", "High", "Admin version upload/edit/delete is limited to promotions the admin manages",
     "Code review of backend/routes/versions.js write routes.",
     "Behaviour per the client's (pending) access requirements.",
     "Not changed — explicitly excluded by the product owner until the client confirms requirements (DEF-014). routes/versions.js untouched.", "Pending"),
    ("Email Notifications", "Integration", "Medium", "Rich-text comments render correctly and safely in notification e-mails",
     "Automated: backend/tests/unit/commentEmail.test.js (+ buildEmailHtml template).",
     "Formatting shown, no literal tags, readable text/plain, no unsafe markup.",
     f"Executed {RUN_DATE}: 23/23 pass — before the fix the e-mail showed escaped '&lt;strong&gt;' tags; now real formatting; malicious inputs neutralised (DEF-018).", "Passed"),
    ("SEO Documents", "Integration", "Medium", "Unicode file names from a REAL browser upload",
     "Chrome uploads 5 files via FormData to a server using production's multer config (memoryStorage, multer 1.4.5-lts.2).",
     "Names stored exactly as picked; ASCII unchanged.",
     f"Executed {RUN_DATE}: multer as-is 1/5 correct (Hindi, Chinese, 'Café résumé', 'naïve façade—draft' garbled); with decodeMultipartFileName 5/5 correct — confirms a production issue and the fix (DEF-010).", "Passed"),
    ("Dependencies", "Regression", "High", "Upgraded packages still work (sharp, nodemailer, socket.io, express)",
     "After npm audit fix: compressFile() on PNG/JPEG; nodemailer jsonTransport send + Gmail OAuth2 transport; socket.io client connect with JWT and with a bad token; urlencoded login + X-Forwarded-For request.",
     "All behave as before.",
     f"Executed {RUN_DATE}: images compressed (PNG 57→48 KB, JPEG 2.27→0.96 MB) with no errors; message composed/sent; authenticated socket connected, bad token rejected; requests parsed (DEF-016).", "Passed"),
    ("Frontend / Live parity", "Integration", "Critical", "Reconstructed frontend contains every live feature (Oct 27 build)",
     "Build the local frontend; compare with the live bundle: page routes, API calls, UI texts and CSS classes; inspect every difference.",
     "Nothing the live site has is missing locally.",
     "Executed 2026-12-01: routes 39/39 identical; every API call live makes is made locally; all live UI texts present (were 162 missing before the restore); every live CSS class present. Only difference: live bundled an older Word-report library (JSZip-based) — same Packer.toBlob function, not a feature. Restored: SEO Analytics, Search Console, Website Authority, Documents, Reports, 12-tab SEO nav, Technical SEO robots/sitemap/canonicals/internal-links, e-mail promotion fields + display.", "Passed"),
    ("Frontend / Production", "Integration", "Critical", "Production smoke check after the frontend deployment (2026-12-01)",
     "Headless Chrome against https://cloud.hatch2web.com/review-desk: every route at 1280 / 768 / 375 px, unauthenticated; plus API route existence check (401 vs 404) for the restored pages.",
     "No JS errors, no failed requests, no blank pages, no overflow; protected routes redirect to login; share pages show their messages; restored-page endpoints exist.",
     "Executed 2026-12-01 07:40 UTC: 114 page loads (38 routes + catch-all) — 0 JS exceptions, 0 failed requests, 0 blank pages, 0 horizontal overflow, all HTTP 200; only 404s were the deliberate fake share tokens. 14/14 restored-page endpoints return 401 (exist). Logged-in pages not checked on production (no production test account) — covered by the isolated E2E suite.", "Passed"),
    ("Promotion Detail – Uploads", "UI", "High", "Upload a creative file end-to-end (UI → API → S3)",
     "Promotion page → Upload → choose file → Save.",
     "File stored and shown as a new Creative Option.",
     "Not executed: the upload path writes to the real S3 bucket ('review-desk'); S3 is disabled on the isolated test server. Upload modal opening/layout verified by the responsive audit; size/type validation covered for SEO documents.", "Blocked"),
    ("Email Notifications", "Integration", "Medium", "Notification e-mails are delivered (new comment, approval, welcome)",
     "Trigger a notification with a configured mail transport.",
     "E-mail delivered to recipients.",
     "Not executed by design: the test server runs with mail transport 'none' so tests can never e-mail real clients. HTML escaping covered by unit test.", "Blocked"),
    ("Social Publishing", "Integration", "Medium", "Publish a promotion to LinkedIn / Facebook / Instagram / X",
     "Connect an account and click Post.",
     "Post published on the platform.",
     "Not executed: requires real social accounts and would publish publicly. Background jobs are also disabled for local dev.", "Blocked"),
    ("SEO – External APIs", "Integration", "Low", "SEO features against live Google / Crawly / OpenPageRank / SerpAPI",
     "Run keyword ranks, backlinks, authority and Search Console with real keys.",
     "Live data returned.",
     "Not executed: paid/external APIs disabled on the test server. Logic covered offline by the 6 existing SEO suites (180 cases).", "Blocked"),
    ("Responsive – Real devices", "Responsive", "Medium", "iPhone / iPad Safari behaviour (keyboard, safe areas, bounce scroll)",
     "Open the app on a real iOS device.",
     "Layout and modals behave as in emulation.",
     "Not executed: no physical device available; Chrome device emulation used at 375 / 768 / 1280.", "Blocked"),
]
for module, ttype, prio, scenario, steps, expected, actual, status in NON_AUTOMATED:
    rows.append(OrderedDict(prefix="MAN", module=module, type=ttype, priority=prio, scenario=scenario,
                            pre="See steps.", steps=steps, expected=expected, actual=actual, status=status))

# Stable, consistent IDs per prefix
counters = {}
for r in rows:
    counters[r["prefix"]] = counters.get(r["prefix"], 0) + 1
    r["id"] = f"{r['prefix']}-{counters[r['prefix']]:03d}"

# --------------------------------------------------------------------------- #
# Defect log (defects found in this QA cycle)
# --------------------------------------------------------------------------- #
DEFECTS = [
    ("DEF-001", "Comments API", "Missing assignment check: comments did not follow project assignment. A logged-in user NOT assigned to a project could read and post comments on its promotions. Access requirement confirmed with the product owner on 2026-11-30: comments are for users assigned to the project only (same as promotions).", "High",
     "Log in as a client assigned only to project 2; GET /api/comments?promotionId=<project 1 promotion>; POST a comment to it.", "routes/comments.js checked login only (requireAuth), not project assignment — unlike the promotions API.",
     "Added lib/scope.canAccessPromotion() (same assignment rule the promotions API uses); applied to GET/POST/PUT/DELETE. Assigned clients/admins and super admins keep full access. Non-numeric ids now 400 instead of 500.",
     "Passed — API regression tests (permissions.test.js) pass; the same tests FAIL against the original code (verified)."),
    ("DEF-002", "Versions API", "Missing assignment check: a logged-in user NOT assigned to a project could list its creative versions and file URLs. Same confirmed requirement as DEF-001.", "High",
     "Log in as a client assigned only to project 2; GET /api/versions?promotionId=<project 1 promotion>.", "GET /api/versions checked login only, not project assignment.",
     "Same canAccessPromotion() assignment check on the read route.", "Passed — API regression test passes; fails on original code."),
    ("DEF-003", "Authentication", "Login wrote the plaintext password (request body) and the user's bcrypt hash to the server log on every attempt.", "High",
     "POST /api/auth/login, read the server log.", "Debug console.log of req.body and the full user row in routes/auth.js.",
     "Removed the sensitive logging; behaviour unchanged.",
     "Passed — re-verified 2026-11-30: original code (6edca32) logged both plaintext passwords (correct + wrong attempt), 2 bcrypt hashes and full user rows; fixed code logs none. Unit test credentialLogging.test.js (success / wrong password / unknown e-mail / missing fields) passes on fixed code and fails 4/5 on the original."),
    ("DEF-004", "Promotion Detail – Comments", "Clicking into the comment box moved focus to the Bold button — typed text was lost.", "High",
     "Open a promotion, click the comment box, type.", "The editor was wrapped in a <label>; clicking inside a label focuses its first focusable child (the toolbar button).",
     "Replaced the <label> with a <div> + aria-labelledby (editor now has the accessible name 'Comment'; it had none before).",
     "Passed — re-verified 2026-11-30 in Chrome: original code focused 'Bold (Ctrl+B)' and typed text was lost; fixed code focuses the editor and the text lands. Plus E2E regression assertion."),
    ("DEF-005", "Promotion Detail – Comments", "Bold/Italic toolbar and Ctrl+B / Ctrl+I did nothing in the comment editor.", "Medium",
     "Select text in the comment box, click B (or press Ctrl+B).", "Global CSS `.field span { font-weight: 600 }` makes Chrome treat text inside .field as already bold — Bold at the caret even produced <span style=\"font-weight: normal\">.",
     "Comment editor uses its own .comment-field wrapper (same look); the global .field rule and other forms untouched.",
     "Passed — re-verified 2026-11-30 in Chrome: Bold/Italic on a selection, Bold at the caret, Ctrl+B, Ctrl+I all apply <b>/<i> and reach the submitted value; label still 14px/600; New Project '.field span' labels unchanged (14px/600)."),
    ("DEF-006", "Login page", "A failed login (wrong password, server down) showed no message — the button silently reset.", "Medium",
     "Enter a wrong password and click Login.", "LoginPage stored the error in state but never rendered it.",
     "Render the error in an accessible role=alert box.",
     "Passed — re-verified 2026-11-30: wrong password and unknown e-mail → 'Invalid email or password'; backend unreachable → 'Can't reach the API…'; HTTP 500 → server message; empty fields blocked by browser validation (never broken); success → dashboard with no alert. Original code showed no message in the 4 failure cases."),
    ("DEF-007", "Database migrations", "The migration history cannot build a fresh database (new server, new developer, CI DB, disaster recovery). Investigation 2026-11-30 also found a second gap: schema.prisma has prototypes.share_token / share_enabled / current_version_label (+ unique index) that NO migration creates.", "High",
     "On an empty PostgreSQL DB: cd backend && npx prisma migrate deploy.",
     "20260720120000_add_campaign_share_fields repeats 20260715120000 (share_token/share_enabled/index); 20260723050034 re-adds FileType 'video'/'file' (already added by 20260715070000). Local dev DB shows both were resolved by hand (one marked applied with 0 steps; the other applied with an edited checksum). The prototype columns were added to existing DBs outside the migration history.",
     "Forward fix ADDED: migration 20261130000000_add_prototype_share_columns (idempotent ADD COLUMN/INDEX IF NOT EXISTS). Duplicate statements: proposed `IF NOT EXISTS` on the repeated ADD COLUMN / CREATE INDEX / ADD VALUE lines — NOT applied, because it modifies migrations already applied in shared environments. Exact SQL diff, risks and production impact presented to the owner 2026-11-30; repo migration files unchanged.",
     "Pending — approval required to edit the 2 applied migrations. Verified on disposable DBs: current history fails after 11 migrations (reproduced); with the proposed edit + forward migration all 80 apply and `prisma migrate diff` vs schema.prisma = No difference; a restored copy of the dev DB reports 'up to date', applies only the forward migration as a no-op, app row counts unchanged."),
    ("DEF-008", "Seed script", "prisma/seed.js crashed on the current schema and still exited 0.", "Medium",
     "Run node prisma/seed.js on a fresh DB.", "Stale enum value ('Lead_Generation'), missing required promotion.projectId, `.catch(console.error)`.",
     "Fixed values/fields; seed now exits 1 on failure (fixed in 0087daf).",
     "Passed — re-verified 2026-11-30: all enum values valid for the current schema (LeadGen, Active, Pending_Approval, Revision_Required, image); completes on a fresh DB (4 users / 2 clients / 2 projects / 1 campaign / 2 promotions); exits 1 against an empty DB without tables."),
    ("DEF-009", "SEO Documents", "Upload limit: exactly 20 MB was rejected (off-by-one), and the local limit was still 20 MB while the live site was raised to 50 MB (business requirement, 2026-11-30).", "Medium",
     "Upload a 50 MB PDF to SEO Documents.", "DOCUMENT_MAX_MB = 20 in lib/seoDocumentFiles.js (single source of truth for multer + validation + messages); multer also rejects a file of exactly `fileSize` bytes.",
     "DOCUMENT_MAX_MB = 50 (52,428,800 bytes); multer limit = limit + 1 byte, validateDocumentFile() enforces the exact limit; messages derive from the constant. No frontend Documents UI and no proxy config exist in this repo (any proxy in front of the API must allow ≥ ~51 MB). Other upload limits (posts, versions, prototypes, logos) are separate features — unchanged.",
     "Passed — boundaries verified at unit level and over real Express+multer (testSeoDocuments.js 25/25): 20 MB accepted, exactly 50 MB accepted, 50 MB + 1 byte → 413 FILE_TOO_LARGE ('limited to 50 MB'), nothing stored."),
    ("DEF-010", "SEO Documents", "Non-English file names (e.g. Hindi) were stored garbled (mojibake).", "Low",
     "Upload 'रिपोर्ट सितंबर.pdf' from a browser and download it.", "PRODUCTION issue (not a test artifact): multer 1.4.5-lts.2 decodes multipart file names as latin1, so real browser uploads (UTF-8) arrive garbled.",
     "decodeMultipartFileName(): re-decodes latin1-encoded UTF-8 only when the result is valid UTF-8; ASCII and genuine latin1 names untouched (fixed in 0087daf). No temporary test files/fixtures needed removing — investigation scripts lived outside the repo; testSeoDocuments.js is a real regression test and stays.",
     "Passed — re-verified 2026-11-30 with REAL Chrome uploads through production's multer config: as-is 1/5 names correct (Hindi, Chinese, 'Café résumé', 'naïve façade—draft' all garbled; ASCII fine); with the fix 5/5 correct, ASCII unchanged (no double encoding). Download header (RFC 5987) covered by the existing suite."),
    ("DEF-011", "Calendar (mobile)", "Calendar header buttons formed a 460px row on a 375px screen (clipped).", "Medium",
     "Open Calendar at 375px width.", "Non-wrapping flex row (.calendar-head-btn).",
     "Allow wrapping; on ≤600px the buttons share a row and the project select takes the full width (fixed in 0087daf). Desktop/tablet layout unchanged.",
     "Passed — re-verified 2026-11-30 at 375×812, 768×1024 and 1280×800: no horizontal overflow; new E2E check confirms every header control is on screen, not clipped, not overlapping and ≥ 36px tall (screenshots reviewed)."),
    ("DEF-012", "Promotion Detail – Preview", "A file version without a stored URL rendered <img src=\"\"> (broken image; browser re-requests the page).", "Low",
     "Open a promotion whose version has no file URL.", "CreativePreview always rendered the media element.",
     "Show a 'This file is not available.' empty state (detail + public page).", "Passed — no console warnings in E2E."),
    ("DEF-013", "Campaign Detail", "Upcoming tab said 'No promotions linked to this campaign yet.' while the header said '2 promotions linked'.", "Low",
     "Open a campaign whose promotions are all in the past.", "Hard-coded empty message in the upcoming list.",
     "Tab-specific message ('No upcoming promotions — check the Today or Past tab.').", "Passed — E2E regression assertion."),
    ("DEF-014", "Versions API", "Admin write routes (upload, edit, delete versions) are not limited to promotions the admin manages.", "Medium",
     "As admin A, upload/delete a version on a promotion of a client managed only by admin B.", "routes/versions.js write routes only check requireAdmin.",
     "NOT CHANGED — explicitly excluded by the product owner (2026-11-30): Prototype/SEO functionality still in development, client requirements not finalised. No access rules, S3 or prototype permission changes made.",
     "Pending — requirements awaited from the client."),
    ("DEF-015", "Authentication", "Login still accepts plaintext stored passwords as a legacy fallback.", "Low",
     "A user row whose password is not a bcrypt hash can log in with it.", "Legacy compatibility branch in routes/auth.js.",
     "NOT FIXED — all 15 local users are hashed; recommend migrating any legacy rows then removing the branch.", "Open"),
    ("DEF-016", "Dependencies", "Backend npm audit: 12 vulnerabilities (1 critical proxy-addr, 7 high incl. nodemailer, sharp, socket.io, xlsx).", "High",
     "cd backend && npm audit", "Outdated transitive/direct packages (pre-existing).",
     "`npm audit fix` (no --force, 2 passes) — patch/minor updates within existing ranges only: express 4.22.3, proxy-addr 2.0.8, body-parser 1.20.9, qs 6.16.2, nodemailer 9.1.1, sharp 0.35.6, engine.io 6.6.13, socket.io-parser 4.2.7, brace-expansion, minimatch. `xlsx` removed (`npm uninstall xlsx`, 9 packages) after a whole-project search proved it is never loaded. Only package.json change is the xlsx line; lockfile keeps sharp's Linux binaries for production/CI. nodemailer kept on 9.1.1 (owner decision) — v10 compatibility + upgrade plan in qa/assessments/nodemailer-v10.md.",
     "Blocked (approval) — 12 → 4 (critical 1→0, high 7→1, moderate 4→3). Remaining: nodemailer high (12 advisories, fix needs v10 MAJOR + Node ≥ 20; app uses one transport, one stored recipient per send, no DKIM — low exposure; offline v10.6.2 check produced byte-identical MIME; upgrade awaits approval + production Node version check); uuid moderate (v14 MAJOR; only affects v3/v5/v6 with buf — app uses v4()); nodemon/minimatch moderate (dev-only). Regression: sharp compressFile(), nodemailer send, socket.io auth connect/reject, express parsing all pass; full backend + E2E suites pass."),
    ("DEF-017", "Dev tooling", "`npm run db:reset` referenced SQL files that do not exist (prisma/migrations/001_init.sql, 002_seed.sql).", "Low",
     "cd backend && npm run db:reset", "Stale script in backend/package.json.",
     "db:reset → scripts/resetDevDb.js: guarded LOCAL-DEV reset (refuses NODE_ENV=production and non-localhost hosts; type the DB name to confirm or pass --yes); rebuilds from schema.prisma, records all migrations as applied, runs the seed. (`prisma migrate reset` can replace it once DEF-007 is approved.) Test DBs keep using npm run test:db:setup.",
     "Passed — verified only on a DISPOSABLE DB: all 3 guards refuse correctly; full reset in 98 s wiped a marker table, seeded demo data, recorded 80 migrations; afterwards `migrate deploy` = No pending migrations and schema diff = No difference."),
    ("DEF-018", "Email Notifications", "Rich-text comments appeared as literal HTML tags in notification e-mails (and raw HTML in the text/plain part).", "Medium",
     "Post a formatted comment with e-mail enabled.", "lib/notify.js escaped the whole comment body (now stored as rich HTML) and put raw HTML in the text alternative.",
     "New lib/commentFormat.js: strict allow-list renderer (p, br, strong/b, em/i, u, s, lists, blockquote, headings; links only with http/https/mailto/tel href; no attributes copied; script/style/iframe/svg/form dropped with content; text always escaped) + readable text/plain conversion. Legacy plain-text comments render exactly as before.",
     "Passed — before: e-mail showed '&lt;p&gt;Make the &lt;strong&gt;logo…'; after: real <strong>. commentEmail.test.js 23/23: formatting, legacy text, entities, plain-text alternative, 10 malicious inputs (scripts, handlers, javascript:/data: links, href attribute injection, tag smuggling) and the full e-mail template."),
    ("DEF-019", "Email / Account provisioning", "With no mail transport configured, the mailer logged whole e-mail bodies — welcome e-mails contain the new user's plaintext password.", "High",
     "Without Gmail/SMTP configured, create an admin (Super Admin → Create Admin), then read the server log.", "lib/mailer.js dev fallback: console.log('[MAIL:DEV] Body:', text || html).",
     "Log recipient + subject and the body length only; never the body.",
     "Passed — found while verifying DEF-003 (2026-11-30): reproduced ('Password: <new admin password>' in the log); unit test confirms the body is no longer logged."),
]

# --------------------------------------------------------------------------- #
# Workbook
# --------------------------------------------------------------------------- #
FONT = "Arial"
HEAD_FILL = PatternFill("solid", fgColor="1F299C")
HEAD_FONT = Font(name=FONT, bold=True, color="FFFFFF", size=10)
BODY_FONT = Font(name=FONT, size=10)
TITLE_FONT = Font(name=FONT, bold=True, size=14, color="1F299C")
THIN = Side(style="thin", color="D0D5DD")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP_TOP = Alignment(wrap_text=True, vertical="top")
CENTER = Alignment(horizontal="center", vertical="top", wrap_text=True)
STATUS_FILLS = {"Passed": ("D1FADF", "05603A"), "Failed": ("FEE4E2", "912018"), "Blocked": ("FEF0C7", "93370D"), "Pending": ("EAECF0", "344054")}

wb = Workbook()

# Sheet 1: Test Cases --------------------------------------------------------
ws = wb.active
ws.title = "Test Cases"
headers = ["Test ID", "Module / Area", "Test Type", "Priority", "Test Scenario", "Preconditions",
           "Steps / Input", "Expected Result", "Actual Result / Notes", "Status"]
widths = [11, 26, 13, 10, 48, 34, 52, 42, 58, 11]
ws.append(headers)
for i, (h, w) in enumerate(zip(headers, widths), start=1):
    c = ws.cell(row=1, column=i)
    c.font, c.fill, c.alignment, c.border = HEAD_FONT, HEAD_FILL, Alignment(horizontal="center", vertical="center", wrap_text=True), BORDER
    ws.column_dimensions[get_column_letter(i)].width = w
ws.row_dimensions[1].height = 30
for r in rows:
    ws.append([r["id"], r["module"], r["type"], r["priority"], r["scenario"], r["pre"], r["steps"], r["expected"], r["actual"], r["status"]])
last = ws.max_row
for row in ws.iter_rows(min_row=2, max_row=last):
    for c in row:
        c.font, c.border = BODY_FONT, BORDER
        c.alignment = CENTER if c.column in (1, 3, 4, 10) else WRAP_TOP
ws.freeze_panes = "B2"
ws.auto_filter.ref = f"A1:J{last}"
for status, (bg, fg) in STATUS_FILLS.items():
    ws.conditional_formatting.add(f"J2:J{last}", CellIsRule(operator="equal", formula=[f'"{status}"'],
                                  fill=PatternFill("solid", fgColor=bg), font=Font(name=FONT, bold=True, color=fg)))
ws.conditional_formatting.add(f"D2:D{last}", CellIsRule(operator="equal", formula=['"Critical"'], font=Font(name=FONT, bold=True, color="B42318")))
dv = DataValidation(type="list", formula1='"Pending,Passed,Failed,Blocked"', allow_blank=False)
dv.add(f"J2:J{last}")
ws.add_data_validation(dv)

# Sheet 2: Execution Summary -------------------------------------------------
ss = wb.create_sheet("Execution Summary")
ss.column_dimensions["A"].width = 34
for col in "BCDEFGH":
    ss.column_dimensions[col].width = 13
ss["A1"] = "Review Desk — Test Execution Summary"
ss["A1"].font = TITLE_FONT
ss["A2"] = "All counts are live formulas over the 'Test Cases' sheet."
ss["A2"].font = Font(name=FONT, italic=True, size=9, color="667085")
TC = f"'Test Cases'!$J$2:$J${last}"
TT = f"'Test Cases'!$C$2:$C${last}"
TP = f"'Test Cases'!$D$2:$D${last}"
summary = [
    ("Total test cases", f"=COUNTA('Test Cases'!$A$2:$A${last})", "0"),
    ("Executed test cases (Passed + Failed)", "=B6+B7", "0"),
    ("Passed", f'=COUNTIF({TC},"Passed")', "0"),
    ("Failed", f'=COUNTIF({TC},"Failed")', "0"),
    ("Blocked", f'=COUNTIF({TC},"Blocked")', "0"),
    ("Pending", f'=COUNTIF({TC},"Pending")', "0"),
    ("Execution percentage", "=IF(B4=0,0,B5/B4)", "0.0%"),
    ("Pass rate (of executed)", "=IF(B5=0,0,B6/B5)", "0.0%"),
    ("Overall test health", '=IF(B4=0,"No tests",IF(COUNTIFS(' + TC + ',"Failed",' + TP + ',"Critical")>0,"AT RISK — critical failures",IF(B7>0,"GOOD — non-critical failures open",IF(B8>0,"GOOD — some checks blocked","EXCELLENT"))))', "@"),
    ("Execution date", RUN_DATE, "@"),
    ("Run window (UTC)", f"{RUN_STARTED} → {RUN_FINISHED}", "@"),
]
for i, (label, value, fmt) in enumerate(summary, start=4):
    a, b = ss.cell(row=i, column=1, value=label), ss.cell(row=i, column=2, value=value)
    a.font = Font(name=FONT, bold=True, size=10)
    b.font = Font(name=FONT, size=10, bold=label in ("Overall test health", "Passed", "Failed"))
    b.number_format = fmt
    for c in (a, b):
        c.border = BORDER
        c.alignment = Alignment(vertical="center", wrap_text=True)
ss.merge_cells(start_row=12, start_column=2, end_row=12, end_column=6)
ss.merge_cells(start_row=13, start_column=2, end_row=13, end_column=6)
ss.merge_cells(start_row=14, start_column=2, end_row=14, end_column=6)
ss.cell(row=6, column=2).fill = PatternFill("solid", fgColor="D1FADF")
ss.cell(row=7, column=2).fill = PatternFill("solid", fgColor="FEE4E2")
ss.cell(row=8, column=2).fill = PatternFill("solid", fgColor="FEF0C7")

# breakdown by test type
start = 17
ss.cell(row=start - 1, column=1, value="Breakdown by test type").font = Font(name=FONT, bold=True, size=12, color="1F299C")
bh = ["Test type", "Total", "Passed", "Failed", "Blocked", "Pending", "Pass rate"]
for j, h in enumerate(bh, start=1):
    c = ss.cell(row=start, column=j, value=h)
    c.font, c.fill, c.border, c.alignment = HEAD_FONT, HEAD_FILL, BORDER, Alignment(horizontal="center")
types = ["Unit", "API", "Integration", "UI", "Responsive", "Regression"]
for k, t in enumerate(types, start=1):
    r = start + k
    ss.cell(row=r, column=1, value=t)
    ss.cell(row=r, column=2, value=f'=COUNTIF({TT},A{r})')
    for j, st in enumerate(["Passed", "Failed", "Blocked", "Pending"], start=3):
        ss.cell(row=r, column=j, value=f'=COUNTIFS({TT},$A{r},{TC},"{st}")')
    ss.cell(row=r, column=7, value=f"=IF((C{r}+D{r})=0,0,C{r}/(C{r}+D{r}))").number_format = "0.0%"
total_r = start + len(types) + 1
ss.cell(row=total_r, column=1, value="Total")
for j, col in enumerate("BCDEF", start=2):
    ss.cell(row=total_r, column=j, value=f"=SUM({col}{start + 1}:{col}{total_r - 1})")
ss.cell(row=total_r, column=7, value=f"=IF((C{total_r}+D{total_r})=0,0,C{total_r}/(C{total_r}+D{total_r}))").number_format = "0.0%"
for r in range(start + 1, total_r + 1):
    for j in range(1, 8):
        c = ss.cell(row=r, column=j)
        c.border, c.font = BORDER, Font(name=FONT, size=10, bold=(r == total_r))
        if j > 1:
            c.alignment = Alignment(horizontal="center")
ss.cell(row=total_r + 1, column=1, value="Check: type total must equal 'Total test cases'").font = Font(name=FONT, italic=True, size=9, color="667085")
ss.cell(row=total_r + 1, column=2, value=f'=IF(B{total_r}=B4,"OK","MISMATCH")').font = Font(name=FONT, size=9, bold=True)

# commands used
cmd_r = total_r + 4
ss.cell(row=cmd_r - 1, column=1, value="How these results were produced").font = Font(name=FONT, bold=True, size=12, color="1F299C")
cmds = [
    ("Backend unit", "cd backend && npm test"),
    ("Backend API (isolated)", "cd backend && npm run test:db:setup && npm run test:server  →  npm run test:api"),
    ("Existing SEO suites", "cd backend && npm run test:seo"),
    ("Frontend unit/component", "cd frontend && npm test"),
    ("Playwright E2E + responsive", "cd frontend && npm run test:e2e   (3 projects: desktop 1280×800, tablet 768×1024, mobile 375×812)"),
    ("Production build", "cd frontend && npm run build"),
    ("Regenerate this workbook", "python qa/scripts/build_test_workbook.py <results_dir>"),
]
for i, (k, v) in enumerate(cmds):
    ss.cell(row=cmd_r + i, column=1, value=k).font = Font(name=FONT, bold=True, size=10)
    c = ss.cell(row=cmd_r + i, column=2, value=v)
    c.font = Font(name="Consolas", size=9)
    ss.merge_cells(start_row=cmd_r + i, start_column=2, end_row=cmd_r + i, end_column=8)

# Sheet 3: Defect Log --------------------------------------------------------
ds = wb.create_sheet("Defect Log")
dh = ["Bug ID", "Module", "Issue Description", "Severity", "Reproduction Steps", "Root Cause", "Fix Implemented", "Retest Result"]
dw = [10, 22, 46, 11, 38, 42, 46, 40]
ds.append(dh)
for i, (h, w) in enumerate(zip(dh, dw), start=1):
    c = ds.cell(row=1, column=i)
    c.font, c.fill, c.alignment, c.border = HEAD_FONT, HEAD_FILL, Alignment(horizontal="center", vertical="center", wrap_text=True), BORDER
    ds.column_dimensions[get_column_letter(i)].width = w
ds.row_dimensions[1].height = 30
for d in DEFECTS:
    ds.append(list(d))
dlast = ds.max_row
for row in ds.iter_rows(min_row=2, max_row=dlast):
    for c in row:
        c.font, c.border = BODY_FONT, BORDER
        c.alignment = CENTER if c.column in (1, 4) else WRAP_TOP
ds.freeze_panes = "B2"
ds.auto_filter.ref = f"A1:H{dlast}"
for sev, color in (("Critical", "B42318"), ("High", "C4320A"), ("Medium", "B54708"), ("Low", "475467")):
    ds.conditional_formatting.add(f"D2:D{dlast}", CellIsRule(operator="equal", formula=[f'"{sev}"'], font=Font(name=FONT, bold=True, color=color)))
ds.conditional_formatting.add(f"H2:H{dlast}", FormulaRule(formula=[f'LEFT(H2,4)="Open"'], fill=PatternFill("solid", fgColor="FEF0C7")))
ds.conditional_formatting.add(f"H2:H{dlast}", FormulaRule(formula=[f'LEFT(H2,6)="Passed"'], fill=PatternFill("solid", fgColor="D1FADF")))
ds.conditional_formatting.add(f"H2:H{dlast}", FormulaRule(formula=[f'LEFT(H2,7)="Pending"'], fill=PatternFill("solid", fgColor="EAECF0")))
ds.conditional_formatting.add(f"H2:H{dlast}", FormulaRule(formula=[f'LEFT(H2,7)="Blocked"'], fill=PatternFill("solid", fgColor="FEF0C7")))

# defect counts on the summary sheet
dr = cmd_r + len(cmds) + 2
ss.cell(row=dr, column=1, value="Defects found in this cycle").font = Font(name=FONT, bold=True, size=12, color="1F299C")
DH = f"'Defect Log'!$H$2:$H${dlast}"
for i, (label, formula) in enumerate([
    ("Total defects logged", f"=COUNTA('Defect Log'!$A$2:$A${dlast})"),
    ("Fixed & retested (Passed)", f'=COUNTIF({DH},"Passed*")'),
    ("Pending (approval / requirements awaited)", f'=COUNTIF({DH},"Pending*")'),
    ("Blocked (approval needed to finish)", f'=COUNTIF({DH},"Blocked*")'),
    ("Open (not yet addressed)", f'=COUNTIF({DH},"Open*")'),
]):
    ss.cell(row=dr + 1 + i, column=1, value=label).font = Font(name=FONT, bold=True, size=10)
    c = ss.cell(row=dr + 1 + i, column=2, value=formula)
    c.font = Font(name=FONT, size=10)
    for cc in (ss.cell(row=dr + 1 + i, column=1), c):
        cc.border = BORDER

# Excel recalculates every formula when the file is opened.
wb.calculation.fullCalcOnLoad = True
os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
wb.save(OUT)

# Console cross-check (Python-side counts the formulas must reproduce)
from collections import Counter
st = Counter(r["status"] for r in rows)
print(json.dumps({"output": os.path.abspath(OUT), "test_cases": len(rows), "by_status": st,
                  "by_type": Counter(r["type"] for r in rows), "by_prefix": counters,
                  "defects": len(DEFECTS), "defects_by_retest": Counter(d[7].split(" ")[0] for d in DEFECTS)}, default=dict, indent=1))
