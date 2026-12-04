"""Render the demo video and README screenshots from the live static site.

    pip install playwright && python -m playwright install chromium
    python tools/demo/record_demo.py            # serves ./web on :8765, writes docs/

Frames are captured with headless Chromium (1920x1080) and stitched with
ffmpeg. Captions are drawn into the page as an overlay, so no voice-over is
needed. The "Check a token" scene replays a real Coingecko/GeckoTerminal
response captured right before recording (no live call during capture).
"""
import json, os, shutil, subprocess, sys, threading, time, urllib.request
import http.server, socketserver, functools
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fontproxy  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
OUT = ROOT / "docs"
FR = OUT / "_frames"
FPS = 30
PORT = 8765


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Quiet, directory=str(WEB))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), h)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


CSS = """
#demo-cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:999;max-width:1120px;width:max-content;
 background:rgba(5,8,14,.92);border:1px solid rgba(20,241,149,.45);border-radius:14px;padding:14px 22px;color:#e8edf6;
 font:600 21px/1.4 Inter,system-ui,sans-serif;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.6)}
#demo-cap b{color:#14f195}
#demo-card{position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;
 background:radial-gradient(900px 500px at 80% 0%,rgba(153,69,255,.28),transparent 60%),radial-gradient(800px 500px at 0% 100%,rgba(20,241,149,.18),transparent 60%),#07090f;
 color:#e8edf6;font-family:Inter,system-ui,sans-serif;text-align:center;padding:60px}
#demo-card h1{font-size:62px;line-height:1.05;letter-spacing:-.03em;margin:0;max-width:1100px}
#demo-card h1 span{background:linear-gradient(90deg,#14f195,#4cc9ff);-webkit-background-clip:text;background-clip:text;color:transparent}
#demo-card p{font-size:26px;color:#a9b4c8;margin:0;max-width:1000px;line-height:1.45}
#demo-card .tag{font:600 16px/1 'JetBrains Mono',monospace;color:#14f195;letter-spacing:.08em;text-transform:uppercase}
#demo-card .flow{display:flex;gap:14px;align-items:stretch;margin-top:10px}
#demo-card .flow div{background:#0f1522;border:1px solid #1c2536;border-radius:14px;padding:16px 18px;width:250px;font-size:17px;line-height:1.45;color:#c9d1df;text-align:left}
#demo-card .flow b{display:block;color:#14f195;font-size:15px;margin-bottom:6px;font-family:'JetBrains Mono',monospace}
#demo-card .small{font-size:18px;color:#7d8aa3}
"""


def main():
    if FR.exists():
        shutil.rmtree(FR)
    FR.mkdir(parents=True)
    (OUT / "screenshots").mkdir(parents=True, exist_ok=True)
    snap = json.loads((WEB / "data" / "snapshot.json").read_text())
    # pick a real token for the "check a token" scene: an alive survivor older than a day
    lb = snap.get("leaderboard") or []
    young = [r for r in lb if 20 <= r.get("cohort_h", 0) <= 240]
    mint = (young or lb or [{"mint": snap["pump_cohorts"][-1]["tokens"][0]["mint"]}])[0]["mint"]
    mint = os.environ.get("DEMO_MINT", mint)
    cached = None
    cache_file = FR / "check_token.json"
    for i in range(6):
        try:
            req = urllib.request.Request(f"https://api.geckoterminal.com/api/v2/networks/solana/tokens/{mint}?include=top_pools", headers={"accept": "application/json"})
            cached = urllib.request.urlopen(req, timeout=30).read()
            cache_file.write_bytes(cached)
            break
        except Exception as e:
            time.sleep(10 * (i + 1))
    if cached is None and cache_file.exists():
        cached = cache_file.read_bytes()

    httpd = serve()
    segs = []  # (list_of_frame_paths, hold_seconds)
    n = [0]

    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_page(viewport={"width": 1280, "height": 720}, device_scale_factor=1.5)
        fontproxy.install(pg)
        if cached:
            pg.route("**/networks/solana/tokens/" + mint + "*", lambda r: r.fulfill(status=200, body=cached, headers={"content-type": "application/json", "access-control-allow-origin": "*"}))
        pg.goto(f"http://127.0.0.1:{PORT}/index.html")
        pg.wait_for_selector("#kpis .kpi")
        pg.wait_for_timeout(1500)
        pg.add_style_tag(content=CSS)

        def shot():
            p = FR / f"f{n[0]:05d}.png"
            n[0] += 1
            pg.screenshot(path=str(p))
            return p

        def cap(html):
            pg.evaluate("""h=>{let e=document.getElementById('demo-cap');if(!h){e&&e.remove();return}
              if(!e){e=document.createElement('div');e.id='demo-cap';document.body.appendChild(e)}e.innerHTML=h}""", html)

        def card(html):
            pg.evaluate("""h=>{let e=document.getElementById('demo-card');if(!h){e&&e.remove();return}
              if(!e){e=document.createElement('div');e.id='demo-card';document.body.appendChild(e)}e.innerHTML=h}""", html)

        def hold(sec):
            segs.append(([shot()], sec))

        def scroll_to(sel, offset=80, dur=1.0):
            y0 = pg.evaluate("window.scrollY")
            y1 = pg.evaluate("([s,o])=>Math.max(0,Math.min(document.documentElement.scrollHeight-innerHeight,document.querySelector(s).getBoundingClientRect().top+scrollY-o))", [sel, offset])
            frames = []
            k = max(2, int(dur * FPS / 2))  # 15 fps capture, each frame shown twice
            for i in range(1, k + 1):
                t = i / k
                e = t * t * (3 - 2 * t)
                pg.evaluate(f"window.scrollTo(0,{y0 + (y1 - y0) * e})")
                frames.append(shot())
            segs.append((frames, None))

        # 1. title
        card("<div class='tag'>Coingecko × Superteam · Long Tail · Analytics</div><h1>Solana Launchpad <span>Survival Tracker</span></h1><p>How many new Solana tokens are still alive after 1 hour, 1 day, 1 week, 1 month?</p><p class='small'>Built with the CoinGecko Pro API (Analyst plan) · Solana mainnet · open source</p>")
        hold(5)
        # 2. problem
        card("<div class='tag'>The problem</div><h1>Thousands of tokens launch on Solana <span>every day</span>.</h1><p>Launch dashboards show what's new and what's pumping.<br>Nobody shows what happens <b style='color:#e8edf6'>after</b> the launch: how many tokens are still trading a day, a week or a month later?</p>")
        hold(7)
        card(None)
        # 3. hero
        C = [c for c in (snap.get("stats") or {}).get("cohorts", [])]
        cap("A launch-cohort study: real pump.fun launches, picked <b>only by birth time</b> on Solana, then checked on Coingecko.")
        hold(7)
        cap("The headline updates itself from the data. Each tile is one birth cohort, with its sample size and 95% confidence interval.")
        hold(6)
        # 4. curve
        scroll_to("#curveCard", 70)
        cap("The <b>survival curve</b>: share of launches still trading, by age. Most of the dying happens in the first day.")
        hold(6)
        box = pg.locator("#curve svg").bounding_box()
        if box:
            rects = pg.locator("#curve rect[data-i]")
            idx = min(4, rects.count() - 1)
            rb = rects.nth(idx).bounding_box()
            pg.mouse.move(rb["x"] + rb["width"] / 2, rb["y"] + rb["height"] * 0.35)
            pg.wait_for_timeout(300)
        cap("Hover any cohort: survival, graduation to an AMM pool, and the share that flatlined with <b>zero trades</b> in 24h.")
        hold(6)
        pg.mouse.move(5, 5)
        pg.click("#curveToggle button[data-mode=day]")
        pg.wait_for_timeout(300)
        cap("Switch to <b>any trade in the past 24 hours</b>: launch-day activity carries tokens through day one, then the cliff.")
        hold(7)
        pg.click("#curveToggle button[data-mode=hour]")
        pg.wait_for_timeout(200)
        # 5. insight
        scroll_to("#insightCard", 70)
        cap("<b>What the numbers mean</b>: a plain-English read-out, written automatically from the numbers on the page.")
        hold(9)
        # 6. check token
        pg.fill("#mintInput", mint)
        cap("<b>Check a token</b>: paste any Solana mint. We read its pools from Coingecko and compare it with launches of the same age.")
        hold(3)
        pg.click("#checkForm button")
        pg.wait_for_selector(".verdict, #checkOut p", timeout=20000)
        pg.wait_for_timeout(400)
        hold(6)
        # 7. cohorts
        scroll_to("#cohortTable", 150)
        cap("Every cohort in one table: when it was born, how old it was when checked, and what share is trading, graduated, thriving or flatlined.")
        hold(7)
        # 8. launchpads
        scroll_to("#padsCard", 70)
        cap("<b>Launchpads compared</b>: how old are the pools people actually trade today, venue by venue?")
        hold(7)
        if pg.locator("#mega table").count():
            scroll_to("#mega", 90)
            M = (snap.get("stats") or {}).get("megafilter") or []
            day = sorted([g for g in M if g["age_h"] == 24 and g["n"] >= 20], key=lambda g: -g["alive_pct"])
            def fp(x):
                return "under 1%" if 0 < x < 0.005 else f"{100 * x:.0f}%"
            if len(day) >= 2:
                hi, lo = day[0], day[-1]
                cap(f"<b>Survival by launchpad and age</b> (megafilter, Analyst key). One day after launch: <b>{hi['label']}</b> {fp(hi['alive_pct'])} still trading vs <b>{lo['label']}</b> {fp(lo['alive_pct'])}.")
            else:
                cap("<b>Survival by launchpad and age</b>: birth cohorts per launchpad from the Coingecko megafilter endpoint (Analyst key).")
            hold(9)
        if pg.locator("#followups .hbar").count():
            scroll_to("#followups", 120)
            cap("Fresh pools from every launchpad are caught within minutes and re-checked after their first hour.")
            hold(6)
        # 9. leaderboard
        scroll_to("#leaderTable", 160)
        cap("The <b>survivors leaderboard</b>: sampled launches that are still alive, with 7-day price lines from Coingecko pool OHLCV.")
        hold(7)
        # 10. method
        scroll_to("#method", 70)
        cap("Method and coverage are on the page: sample sizes, definitions, every endpoint used, and the caveats.")
        hold(7)
        cap(None)
        # 11. how it works
        card("<div class='tag'>How it works</div><h1>Solana picks the sample. <span>Coingecko</span> tells us who survived.</h1><div class='flow'>"
             "<div><b>1 · Solana RPC</b>Find the block from N hours ago, read the pump.fun mint authority's launches right before it.</div>"
             "<div><b>2 · Coingecko onchain</b>tokens/multi + top_pools, dex pools, new_pools, pools/multi, OHLCV, megafilter.</div>"
             "<div><b>3 · Snapshot</b>Node script writes a cached JSON. No backend, no secrets in the repo.</div>"
             "<div><b>4 · Static site</b>Curves, insight, launchpads, leaderboard. Refresh live with your own key.</div></div>")
        hold(9)
        card("<div class='tag'>Solana Launchpad Survival Tracker</div><h1>Insight over <span>raw numbers</span>.</h1><p>Open source · runs from the README · refreshes every 6 hours with a Coingecko API key</p><p class='small'>On-chain data powered by GeckoTerminal · Powered by Coingecko API · Not financial advice</p>")
        hold(5)
        card(None)

        # README screenshots (clean, no overlays)
        cap(None)
        pg.set_viewport_size({"width": 1440, "height": 900})
        pg.evaluate("window.scrollTo(0,0)")
        pg.wait_for_timeout(500)
        pg.screenshot(path=str(OUT / "screenshots" / "1-hero-and-curve.png"))
        pg.evaluate("document.querySelector('#insightCard').scrollIntoView({block:'start'});window.scrollBy(0,-80)")
        pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT / "screenshots" / "2-insight-and-check.png"))
        pg.evaluate("document.querySelector('#padsCard').scrollIntoView({block:'start'});window.scrollBy(0,-80)")
        pg.wait_for_timeout(300)
        pg.screenshot(path=str(OUT / "screenshots" / "3-launchpads-and-leaderboard.png"))
        b.close()
    httpd.shutdown()

    # stitch: concat demuxer with per-frame durations
    lst = FR / "list.txt"
    with open(lst, "w") as f:
        for frames, h in segs:
            for p in frames:
                f.write(f"file '{p.name}'\nduration {h if h else 2 / FPS:.4f}\n")
        f.write(f"file '{segs[-1][0][-1].name}'\n")
    mp4 = OUT / "demo.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst),
                    "-vf", f"fps={FPS},scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "medium",
                    "-crf", "20", "-movflags", "+faststart", str(mp4)], check=True, cwd=FR)
    total = sum((h if h else 2 / FPS * len(fr)) for fr, h in segs)
    print(f"wrote {mp4} (~{total:.0f}s) and 3 screenshots")
    shutil.rmtree(FR)


if __name__ == "__main__":
    main()
