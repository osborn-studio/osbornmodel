#!/usr/bin/env python3
"""Drive the verification of OsbornModel. Needs a launched stack (launch.sh) inside the no-network namespace.

usage: drive.py [feature ...]   features: backend-api backend-guard portal-gate backend-gates portal-gates blocked   (default: all)
Every check ends as PASS, FAIL or BLOCKED. BLOCKED = needs an external credential, service, tool or network.
Evidence: $VERIFY_ROOT/evidence/<stamp>-<feature>/{summary.json, logs, screenshots}.
"""
import json, os, re, subprocess, sys, time, urllib.request, urllib.error
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
CACHE = Path(os.environ.get("VERIFY_CACHE") or Path.home() / ".cache/verify-osbornmodel")
ROOT = Path(os.environ.get("VERIFY_ROOT") or "/tmp/verify-osbornmodel")
RUN = ROOT / "run"
LOGS = ROOT / "logs"
NODE_DIR = CACHE / "nodepkg/node_modules/.bin"
BACKEND_PORT = int(os.environ.get("VERIFY_BACKEND_PORT", "18990"))
PORTAL_PORT = int(os.environ.get("VERIFY_PORTAL_PORT", "3101"))
BACKEND = f"http://127.0.0.1:{BACKEND_PORT}"
PORTAL = f"http://127.0.0.1:{PORTAL_PORT}"
KEY = "synthetic-backend-key-not-a-secret"
SYNTH_SUPA = "http://127.0.0.1:9"
SYNTH_ANON = "synthetic-anon-key-not-a-secret"
FEATURES_ALL = ["backend-api", "backend-guard", "portal-gate", "backend-gates", "portal-gates", "blocked"]


def clean_env(**extra):
    home = RUN / "home"; home.mkdir(parents=True, exist_ok=True)
    env = {"PATH": f"{NODE_DIR}:/usr/local/bin:/usr/bin:/bin", "HOME": str(home), "LANG": "C.UTF-8", "NEXT_TELEMETRY_DISABLED": "1",
           "PLAYWRIGHT_BROWSERS_PATH": os.environ.get("PLAYWRIGHT_BROWSERS_PATH", str(Path.home() / ".cache/ms-playwright"))}
    env.update(extra)
    return env


class Report:
    def __init__(self, feature):
        self.feature = feature
        self.dir = ROOT / "evidence" / f"{datetime.now():%Y%m%d-%H%M%S}-{feature}"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.checks = []

    def check(self, name, status, detail=""):
        if not isinstance(status, str):
            status = "PASS" if status else "FAIL"
        self.checks.append({"check": name, "status": status, "detail": str(detail)[:600]})
        print(f"{status:7} {self.feature}: {name}" + (f" -- {str(detail)[:200]}" if status != "PASS" and detail else ""), flush=True)

    def finish(self):
        counts = {k: sum(c["status"] == k for c in self.checks) for k in ("PASS", "FAIL", "BLOCKED")}
        head = subprocess.run(["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()
        (self.dir / "summary.json").write_text(json.dumps({"feature": self.feature, "head": head, "counts": counts, "checks": self.checks}, ensure_ascii=False, indent=1))
        return counts


def run(cmd, report, name, cwd=REPO, env=None, timeout=900):
    log = report.dir / (re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_")[:80] + ".log")
    try:
        p = subprocess.run(cmd, cwd=cwd, env=env or clean_env(), capture_output=True, text=True, timeout=timeout)
        rc, text = p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired as e:
        rc, text = 124, f"TIMEOUT after {timeout}s\n{(e.stdout or b'')[-2000:]!r}"
    log.write_text(text)
    return rc, text


def api(method, path, body=None, key=KEY, base=BACKEND, raw=False):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    req = urllib.request.Request(base + path, method=method, headers=headers, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            t = r.read().decode("utf-8", "replace")
            return r.status, (t if raw else json.loads(t)), dict(r.headers)
    except urllib.error.HTTPError as e:
        t = e.read().decode("utf-8", "replace")
        try:
            return e.code, (t if raw else json.loads(t)), dict(e.headers)
        except Exception:
            return e.code, t, dict(e.headers)


def wait_done(job_id, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        s, j, _ = api("GET", f"/jobs/{job_id}")
        j = j.get("job", j) if isinstance(j, dict) else {}
        if j.get("status") not in ("queued", "running", "leased", "pending"):
            return j
        time.sleep(1)
    return j


# ---------------------------------------------------------------- backend-api
def f_backend_api(r):
    s, j, _ = api("GET", "/health", key=None)
    r.check("GET /health is public and returns {ok:true}", s == 200 and j == {"ok": True}, j)
    s, j, _ = api("GET", "/ready", key=None)
    r.check("GET /ready: ready true, bridge not expired", s == 200 and j.get("ready") is True and j.get("bridgeExpired") is False, j)
    for m, p in [("GET", "/jobs"), ("POST", "/jobs"), ("GET", "/jobs/x"), ("POST", "/search"), ("POST", "/dcf"), ("POST", "/pitch"), ("POST", "/fresh-data"), ("GET", "/finance-lab/catalog")]:
        s, _, _ = api(m, p, {} if m == "POST" else None, key=None)
        r.check(f"{m} {p} without bearer -> 401", s == 401, s)
    s, _, _ = api("GET", "/jobs", key="wrong-key")
    r.check("a wrong bearer -> 401", s == 401, s)
    s, j, _ = api("POST", "/jobs", {"taskType": "nope"})
    r.check("unknown task type -> 400", s == 400 and "未知任务类型" in json.dumps(j, ensure_ascii=False), j)
    s, j, _ = api("POST", "/jobs", {"companyName": "合成科技有限公司", "idempotencyKey": "bad key!"})
    r.check("invalid idempotencyKey -> 400 INVALID_IDEMPOTENCY_KEY", s == 400 and j.get("code") == "INVALID_IDEMPOTENCY_KEY", j)
    body = {"companyName": "合成科技有限公司", "notes": "验证用，合成数据", "idempotencyKey": "verify-om-0001"}
    s, j, _ = api("POST", "/jobs", body)
    jid = j.get("jobId", "") if isinstance(j, dict) else ""
    r.check("POST /jobs (diligence) -> 201 with jobId, not deduplicated", s == 201 and re.fullmatch(r"[0-9a-f-]{36}", jid or "") is not None and j.get("deduplicated") is False, j)
    s2, j2, _ = api("POST", "/jobs", body)
    r.check("same idempotencyKey again -> same jobId, deduplicated true", j2.get("jobId") == jid and j2.get("deduplicated") is True, j2)
    job = wait_done(jid)
    r.check("job runs to done through the real queue/worker/pipeline (mock providers)", job.get("status") == "done", json.dumps({k: job.get(k) for k in ("status", "stage", "error")}, ensure_ascii=False))
    s, html, _ = api("GET", f"/jobs/{jid}/report", raw=True)
    (r.dir / "report.html").write_text(html if isinstance(html, str) else "")
    r.check("GET /jobs/:id/report is the HTML report; it is the mock output (（Mock）) and says so", s == 200 and "<html" in html and "（Mock）" in html, html[:120])
    s, j, _ = api("GET", "/jobs")
    ids = [x.get("id") for x in (j.get("jobs") if isinstance(j, dict) else [])]
    r.check("GET /jobs lists the job", jid in ids, ids[:3])
    s, j, _ = api("POST", "/search", {"query": "合成"})
    r.check("POST /search (mock provider) returns results", s == 200 and j.get("results"), j)
    for p, b, frag in [("/dcf", {}, "company"), ("/pitch", {}, "material"), ("/fresh-data", {}, "entity")]:
        s, j, _ = api("POST", p, b)
        r.check(f"POST {p} with an empty body -> 400 naming the missing field", s == 400 and frag in json.dumps(j, ensure_ascii=False), j)
    s, j, _ = api("POST", "/jobs", {"companyName": "合成取消测试公司", "idempotencyKey": "verify-om-cancel-1"})
    cid = j.get("jobId", "")
    s, cj, _ = api("POST", f"/jobs/{cid}/cancel")
    final = wait_done(cid)
    r.check("POST /jobs/:id/cancel is accepted and the job ends in a terminal state (cancelled or already done)", s in (200, 409) and final.get("status") in ("cancelled", "done"), f"{s} {final.get('status')}")
    # durability: kill -9 the process, start it again on the same data dir, the finished job is still there
    subprocess.run([str(HERE / "backend.sh"), "kill9"], check=False)
    time.sleep(1)
    st = subprocess.run([str(HERE / "backend.sh"), "start"], capture_output=True, text=True)
    s, j, _ = api("GET", f"/jobs/{jid}")
    j = j.get("job", j) if isinstance(j, dict) else {}
    s2, html2, _ = api("GET", f"/jobs/{jid}/report", raw=True)
    r.check("after kill -9 and restart on the same SQLite file the finished job and its report are still served", st.returncode == 0 and j.get("status") == "done" and s2 == 200 and "（Mock）" in html2, st.stderr or j.get("status"))


# ---------------------------------------------------------------- backend-guard
def f_backend_guard(r):
    data = RUN / "guard-data"; data.mkdir(parents=True, exist_ok=True)
    base = dict(PORT="18991", BACKEND_API_KEY=KEY, DATA_ROOT=str(data), DATABASE_PATH=str(data / "g.db"))
    rc, out = run(["node_modules/.bin/tsx", "src/index.ts"], r, "production with mock providers", cwd=REPO / "research-backend", env=clean_env(NODE_ENV="production", **base), timeout=60)
    r.check("NODE_ENV=production with no provider configured refuses to start: exit 78, names PRIMARY_PROVIDER", rc == 78 and "PRIMARY_PROVIDER" in out, f"rc={rc} {out[-200:]}")
    rc, out = run(["node_modules/.bin/tsx", "src/index.ts"], r, "production explicit mock", cwd=REPO / "research-backend",
                  env=clean_env(NODE_ENV="production", PRIMARY_PROVIDER=" MoCk ", VERIFIER_PROVIDER="mock", SEARCH_PROVIDER="mock", **base), timeout=60)
    r.check("explicit mock providers in production (case/space-insensitive) are refused: exit 78", rc == 78 and "mock" in out.lower(), f"rc={rc} {out[-200:]}")
    rc, out = run(["node_modules/.bin/tsx", "src/index.ts"], r, "no backend key", cwd=REPO / "research-backend", env=clean_env(PORT="18991", DATA_ROOT=str(data), DATABASE_PATH=str(data / "g2.db")), timeout=60)
    r.check("no BACKEND_API_KEY: the backend does not start (fail-closed auth)", rc != 0 and "BACKEND_API_KEY" in out, f"rc={rc} {out[-200:]}")


# ---------------------------------------------------------------- portal-gate
def f_portal_gate(r):
    from playwright.sync_api import sync_playwright
    for p in ("/login", "/register", "/recover", "/reset", "/pending"):
        s = urllib.request.urlopen(PORTAL + p, timeout=15).status
        r.check(f"public page {p} answers 200 without a session", s == 200, s)
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        ctx = b.new_context(viewport={"width": 1440, "height": 1000})
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(PORTAL + "/login?from=/models/income-hold")
        pg.wait_for_load_state("networkidle")
        pg.screenshot(path=str(r.dir / "login.png"), full_page=True)
        r.check("/login renders the form: email + password inputs and the 进入工作台 button", pg.get_by_placeholder("you@example.com").count() == 1 and pg.get_by_role("button", name="进入工作台").count() == 1, pg.title())
        r.check("/login: no uncaught page error", not errs, errs)
        # the repo's own Playwright specs log in with getByPlaceholder(<password placeholder>): prove those handles exist on the real page
        for spec in sorted((REPO / "portal-v2/e2e").glob("*.spec.ts")):
            m = re.search(r'getByPlaceholder\("([^"]+)"\)\.fill\(password\)', spec.read_text())
            if m:
                r.check(f"e2e/{spec.name}: its login helper's password handle getByPlaceholder(\"{m.group(1)}\") exists on the real /login page", pg.get_by_placeholder(m.group(1)).count() == 1,
                        f"the page's password input placeholder is {pg.locator('input[type=password]').get_attribute('placeholder')!r}")
        for path in ("/", "/models/income-hold", "/diligence", "/history", "/admin", "/dcf"):
            resp = pg.goto(PORTAL + path)
            pg.wait_for_load_state("networkidle")
            u = pg.url
            r.check(f"anonymous {path} is redirected to /login (from= keeps the target)", "/login" in u and resp is not None and resp.status == 200, u)
        pg.goto(PORTAL + "/login")
        pg.get_by_placeholder("you@example.com").fill("nobody@example.invalid")
        pg.get_by_placeholder("输入登录密码").fill("wrong-password-123")
        pg.get_by_role("button", name="进入工作台").click()
        pg.wait_for_timeout(3000)
        body = pg.locator(".login-error").first.inner_text() if pg.locator(".login-error").count() else ""
        pg.screenshot(path=str(r.dir / "login-failed.png"), full_page=True)
        r.check("a login attempt with the unreachable synthetic Supabase stays on /login (no session, no crash)", "/login" in pg.url and pg.get_by_role("button", name="进入工作台").count() == 1, pg.url)
        r.check("the failed login shows the page's own error (认证服务暂不可用，请稍后再试), not a blank failure", len(body) > 0 and any(w in body for w in ("认证服务暂不可用", "登录失败", "连接暂时中断")), body[:200].replace("\n", " | "))
        b.close()
    for p in ("/api/models", "/api/runs", "/api/history", "/api/search", "/api/dcf", "/api/pitch", "/api/activity", "/api/valuation-workbench", "/api/review-analyzer"):
        for m in ("GET", "POST"):
            req = urllib.request.Request(PORTAL + p, method=m, data=b"{}" if m == "POST" else None, headers={"Content-Type": "application/json"})
            try:
                s = urllib.request.urlopen(req, timeout=15).status; body = ""
            except urllib.error.HTTPError as e:
                s = e.code; body = e.read().decode("utf-8", "replace")
            r.check(f"anonymous {m} {p} -> 401 UNAUTHENTICATED JSON", s == 401 and "UNAUTHENTICATED" in body, f"{s} {body[:80]}")


# ---------------------------------------------------------------- gates
def counts_from_vitest(text):
    g = lambda pat: (re.search(pat, text) or [None, "0"])[1]
    return {"files": g(r"Test Files\s+(?:\d+ failed \| )?(\d+) passed"), "tests": g(r"Tests\s+(?:\d+ failed \| )?(\d+) passed"), "failed": g(r"(\d+) failed")}


def f_backend_gates(r):
    cwd = REPO / "research-backend"
    rc, out = run(["npm", "run", "build"], r, "research-backend tsc", cwd=cwd)
    r.check("research-backend: npm run build (tsc --noEmit)", rc == 0, out[-300:])
    rc, out = run(["npm", "test"], r, "research-backend vitest", cwd=cwd, timeout=1500)
    c = counts_from_vitest(out)
    fails = [l for l in out.splitlines() if "FAIL" in l or "✗" in l or "×" in l][:6]
    r.check(f"research-backend: npm test (vitest): {c['tests']} tests in {c['files']} files, {c['failed']} failed", rc == 0 and c["failed"] == "0" and int(c["tests"]) > 0, "\n".join(fails) or out[-300:])


def f_portal_gates(r):
    cwd = REPO / "portal-v2"
    rc, out = run(["npm", "run", "lint"], r, "portal lint", cwd=cwd)
    r.check("portal-v2: npm run lint (ESLint 9 flat)", rc == 0, out[-300:])
    rc_file = LOGS / "portal-build.rc"
    built = rc_file.exists() and rc_file.read_text().strip() == "0"
    r.check("portal-v2: npm run build (type-check + Next 16 production build; run by setup.sh with network because next/font/google fetches fonts at build time)", built, (LOGS / "portal-build.log").read_text()[-300:] if (LOGS / "portal-build.log").exists() else "no build log")
    rc, out = run(["npm", "test"], r, "portal vitest", cwd=cwd, timeout=2400)
    c = counts_from_vitest(out)
    fails = [l for l in out.splitlines() if "FAIL" in l or "×" in l][:8]
    r.check(f"portal-v2: npm test (vitest): {c['tests']} tests in {c['files']} files, {c['failed']} failed", rc == 0 and c["failed"] == "0" and int(c["tests"]) > 0, "\n".join(fails) or out[-300:])
    rc, out = run(["node", "tests/earnings-quality/browser.verify.mjs"], r, "earnings quality chromium", cwd=cwd, timeout=300)
    r.check("portal-v2: earnings-quality component in Chromium (mock auth boundary, the CI step)", rc == 0, out[-300:])
    rc, out = run(["node", "portal-v2/scripts/ci/secret-scan.mjs"], r, "secret scan", cwd=REPO)
    r.check("secret / PII basic scan of the whole tree (CI step)", rc == 0, out[-300:])
    rc, out = run(["npx", "vitest", "run", "tests/versions.test.ts"], r, "versions digest", cwd=cwd)
    r.check("manifest / digest validation (tests/versions.test.ts)", rc == 0, out[-300:])


BLOCKED = [
    ("Signed-in portal: model black boxes, run history and replay, research queue, DCF, valuation workbench, admin approval", "need a real Supabase project (auth, profiles/RLS, migrations in portal-v2/supabase) and the E2E_EMAIL/E2E_PASSWORD account; no Supabase stand-in ships with the repo. Their logic is covered by the mocked vitest suite (portal-gates)."),
    ("`npm run test:e2e` (Playwright specs run-history, research-queue, dcf-fresh-data)", "log in with E2E_EMAIL / E2E_PASSWORD against a real Supabase project"),
    ("Portal -> research-backend proxy (`lib/backend-proxy.ts`)", "a production build only talks to https://research-api.osbornmodel.com (the build refuses any other origin), which is unreachable offline"),
    ("Real LLM and search providers (Anthropic, OpenAI-compatible, Brave, Tavily, AnySearch, CNInfo, EDGAR), `finance-lab` canary, cloud model pair", "need provider keys and the network; backend runs show only the mock pipeline"),
    ("PostgreSQL storage (RESEARCH_STORAGE_BACKEND=postgres, rm3:* scripts, Supavisor sustain)", "need the managed Research PostgreSQL project; the SQLite adapter is what is driven"),
    ("`docker build` of research-backend and the container contracts (non-root user, ABI, read-only data path)", "no docker daemon: rootless docker is not running and a root dockerd must not be started"),
    ("`npm audit --audit-level=high` (both packages)", "needs the npm registry; the session runs offline"),
    ("rm2-availability and rm2-synthetic-proof workflows, production smoke, cloud acceptance scripts", "need the production URLs and the SHADOW_ORIGIN / SHADOW_BEARER secrets"),
    ("Tencent Cloud deployment (deploy/tencent, rm2 tencent-preflight, backup/restore against production data)", "need the hosts and credentials"),
]


def f_blocked(r):
    for name, why in BLOCKED:
        r.check(name, "BLOCKED", why)


FEATURES = {"backend-api": f_backend_api, "backend-guard": f_backend_guard, "portal-gate": f_portal_gate, "backend-gates": f_backend_gates, "portal-gates": f_portal_gates, "blocked": f_blocked}


def main(argv):
    names = argv or FEATURES_ALL
    unknown = [n for n in names if n not in FEATURES]
    if unknown:
        sys.exit(f"unknown feature(s) {unknown}; choose from {list(FEATURES)}")
    total = {"PASS": 0, "FAIL": 0, "BLOCKED": 0}
    for n in names:
        r = Report(n)
        t0 = time.time()
        try:
            FEATURES[n](r)
        except Exception as e:
            r.check("driver crashed", "FAIL", repr(e))
        c = r.finish()
        print(f"== {n}: {c} in {time.time() - t0:.0f}s -> {r.dir}", flush=True)
        for k in total:
            total[k] += c[k]
    print(f"TOTAL {total}")
    return 1 if total["FAIL"] or total["BLOCKED"] else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
