"""Nucleus Engine automated tests.

Starts the local static server, opens the app in a headless Chromium-based browser (Edge or
Chrome) via the DevTools protocol and runs every suite in tests/suites/*.test.js inside the page.
Each suite gets a fresh page load. Uncaught page exceptions fail the run.

usage:  python tests/run_tests.py                 # all suites
        python tests/run_tests.py quantum replay  # suites whose file name contains a word
requirements: Python 3.9+, `pip install websockets`, Microsoft Edge or Google Chrome / Chromium.
Set NUCLEUS_BROWSER to the browser executable if it is not found automatically.
"""
import asyncio, json, os, shutil, socket, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SUITES = ROOT / "tests" / "suites"
# Exceptions that come from synthetic pointer events in the tests, not from the app.
IGNORED_EXCEPTIONS = ("setPointerCapture", "releasePointerCapture")


def find_browser():
    env = os.environ.get("NUCLEUS_BROWSER")
    if env and Path(env).exists():
        return env
    candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "msedge"):
        p = shutil.which(name)
        if p:
            return p
    return None


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Page:
    def __init__(self, ws):
        self.ws, self.mid, self.errors, self.logs = ws, 0, [], []

    def _handle(self, msg):
        m = msg.get("method")
        if m == "Runtime.exceptionThrown":
            d = msg["params"]["exceptionDetails"]
            text = (d.get("exception", {}) or {}).get("description") or d.get("text", "")
            if not any(x in text for x in IGNORED_EXCEPTIONS):
                self.errors.append(text.split("\n")[0])
        elif m == "Runtime.consoleAPICalled" and msg["params"]["type"] == "error":
            self.logs.append(" ".join(str(a.get("value", a.get("description", ""))) for a in msg["params"]["args"]))

    async def send(self, method, params=None, timeout=300):
        self.mid += 1
        my = self.mid
        await self.ws.send(json.dumps({"id": my, "method": method, "params": params or {}}))
        end = time.time() + timeout
        while True:
            msg = json.loads(await asyncio.wait_for(self.ws.recv(), timeout=max(0.1, end - time.time())))
            if "method" in msg:
                self._handle(msg)
            if msg.get("id") == my:
                return msg

    async def eval(self, expr, timeout=300):
        r = await self.send("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True}, timeout)
        res = r.get("result", {})
        if "exceptionDetails" in res:
            d = res["exceptionDetails"]
            raise RuntimeError((d.get("exception", {}) or {}).get("description") or d.get("text"))
        return res.get("result", {}).get("value")


HELPERS = r"""
window.__results = [];
window.__T = {
  ok(name, cond, detail) { __results.push({ name, pass: !!cond, detail: detail === undefined ? '' : String(typeof detail === 'object' ? JSON.stringify(detail) : detail) }); return !!cond; },
  eq(name, a, b) { const p = JSON.stringify(a) === JSON.stringify(b); return this.ok(name, p, p ? '' : `got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); },
  near(name, a, b, tol) { const p = Math.abs(a - b) <= tol; return this.ok(name, p, `${a} vs ${b} (±${tol})`); },
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  // poll until fn() is truthy (rendered frames can be slow under software rendering)
  async until(fn, ms = 4000) { const t0 = performance.now(); while (!fn() && performance.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50)); return fn(); },
  steps(n, k = 1) { for (let i = 0; i < k; i++) n.sim.stepFixed(1 / 120); },
};
'ready'
"""


async def run_suite(page, url, path):
    await page.send("Page.navigate", {"url": url})
    for _ in range(200):
        await asyncio.sleep(0.1)
        try:
            if await page.eval("!!(window.nucleus && window.nucleus.renderer && window.nucleus.sim.bodies)", 5):
                break
        except Exception:
            pass
    else:
        return [{"name": "app booted", "pass": False, "detail": "timeout waiting for window.nucleus"}]
    await asyncio.sleep(0.8)
    await page.eval(HELPERS)
    src = path.read_text(encoding="utf-8")
    try:
        await page.eval(f"({src})(window.__T, window.nucleus).then(() => 'done')", timeout=600)
    except Exception as e:  # the suite threw: record it as a failure
        await page.eval(f"__T.ok('suite completed without throwing', false, {json.dumps(str(e)[:400])})")
    return await page.eval("window.__results")


async def main(filters):
    import websockets
    browser = find_browser()
    if not browser:
        print("No Chromium-based browser found. Set NUCLEUS_BROWSER to Edge/Chrome's executable.")
        return 2
    port, dbg = free_port(), free_port()
    server = subprocess.Popen([sys.executable, str(ROOT / "serve.py"), str(port), "--no-browser"], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    prof = tempfile.mkdtemp(prefix="nucleus-tests-")
    proc = subprocess.Popen([browser, "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                             "--no-first-run", "--no-default-browser-check", f"--remote-debugging-port={dbg}",
                             f"--user-data-dir={prof}", "--window-size=1600,950", "about:blank"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    total_fail = 0
    try:
        ws_url = None
        for _ in range(100):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{dbg}/json"))
                pages = [t for t in tabs if t.get("type") == "page"]
                if pages:
                    ws_url = pages[0]["webSocketDebuggerUrl"]
                    break
            except Exception:
                pass
            time.sleep(0.2)
        suites = sorted(SUITES.glob("*.test.js"))
        if filters:
            suites = [s for s in suites if any(f in s.name for f in filters)]
        url = f"http://127.0.0.1:{port}/index.html?gfx=medium&tutorial=0&seed=12345"
        t_all = time.time()
        for path in suites:
            async with websockets.connect(ws_url, max_size=100_000_000) as ws:
                page = Page(ws)
                await page.send("Runtime.enable")
                await page.send("Page.enable")
                await page.send("Emulation.setDeviceMetricsOverride", {"width": 1600, "height": 950, "deviceScaleFactor": 1, "mobile": False})
                t0 = time.time()
                results = await run_suite(page, url, path)
                if len(results) == 1 and results[0]["name"] == "app booted" and not results[0]["pass"]:
                    # software GPU processes occasionally crash at start-up: retry once and say so
                    print(f"\n{path.name}: app did not boot (browser GPU process issue?) — retrying once")
                    page.errors.clear()
                    results = await run_suite(page, url, path)
                for e in page.errors:
                    results.append({"name": "no uncaught page exceptions", "pass": False, "detail": e})
                fails = [r for r in results if not r["pass"]]
                total_fail += len(fails)
                print(f"\n{path.name}: {len(results) - len(fails)}/{len(results)} passed ({time.time() - t0:.1f} s)")
                for r in results:
                    mark = "  ok  " if r["pass"] else "  FAIL"
                    detail = f"  — {r['detail']}" if r["detail"] and (not r["pass"] or os.environ.get("VERBOSE")) else ""
                    print(f"{mark} {r['name']}{detail}")
        print(f"\n{'ALL TESTS PASSED' if total_fail == 0 else f'{total_fail} FAILURE(S)'} — {len(suites)} suites in {time.time() - t_all:.0f} s")
    finally:
        proc.terminate()
        server.terminate()
        shutil.rmtree(prof, ignore_errors=True)
    return 1 if total_fail else 0


if __name__ == "__main__":
    try:
        import websockets  # noqa: F401
    except ImportError:
        print("This test runner needs the 'websockets' package:  pip install websockets")
        sys.exit(2)
    sys.exit(asyncio.run(main(sys.argv[1:])))
