# Solana Launchpad Survival Tracker

**How many new Solana tokens are still alive after 1 hour, 1 day, 1 week and 1 month?**

Launch dashboards show what is new and what is pumping. Nobody shows what happens *after* the launch. This project follows real Solana launches from birth and measures how many still trade, how many graduate from the bonding curve to a real AMM pool, and how many are thriving, by age and by launchpad. It then writes a plain-English read-out of what the numbers mean.

Built for the Coingecko × Superteam **Long Tail** hackathon, track **Analytics, Data & Media**. Everything in this repo was built from **1 December 2026** onward.

- **Live demo:** https://bin45042-lgtm.github.io/solana-launchpad-survival-tracker/
- **Repo:** https://github.com/bin45042-lgtm/solana-launchpad-survival-tracker
- **Demo video (about 2 min):** https://youtu.be/0G8MGxApyPw (file: [`docs/demo.mp4`](docs/demo.mp4))

![Hero and survival curve](docs/screenshots/1-hero-and-curve.png)

## Headline finding

> **A day after launch, only about 1 in 64 pump.fun tokens is still being traded.**

From 2,248 real pump.fun launches, sampled only by birth time on Solana mainnet and checked with the **CoinGecko Pro API (Analyst plan)** on 2 Dec 2026 (14:07 UTC), plus 2,802 launchpad pools sampled by birth time with the megafilter endpoint:

| Age | Still trading (≥1 trade in the last hour) | Sample |
|---|---|---|
| 1 hour | **84%** (95% CI 77–90%) | 101 of 120 |
| 3 hours | 2.6% | 3 of 117 |
| 1 day | **1.6%** (95% CI 0.6–4.0%) | 4 of 255 |
| 7 days | 0.8% | 2 of 240 |
| 30 days | **0%** (95% CI 0–2.1%) | 0 of 180 |

- **The cliff is in hours, not days.** 84% trade in their first hour; the share halves by about the 2-hour mark and is under 4% from 3 hours on. Of 1,077 launches aged two days to a month, 5 were still trading (0.5%); none of the 360 aged 14 or 30 days was.
- **Launchpads compared: graduated pools last, curve pools don't.** Among megafilter pools aged one day to a month, **PumpSwap keeps 6.4% trading (23 of 360)**, against Raydium LaunchLab 1.5% (5 of 330), Meteora DBC 0.9% (3 of 342), letsbonk.fun 0.6% (1 of 164), Bags.fm 0.3% (1 of 308) and the pump.fun bonding curve 0.3% (1 of 360). Every launchpad starts at 83–100% in hour one.
- **Graduation is rare but it matters.** Only 37 of 2,248 launches (1.6%) ever left the bonding curve for an AMM pool; 10 of those 37 (27%) are still trading, against 5.4% of tokens that never graduated.
- **Winner-take-all, and attention is young.** Of the $2.8M traded across every sampled token in the last 24 hours, 11% came from one token and 32% from the top five (0.2% of the sample); only 3 of 2,248 launches are "thriving" ($10k+ liquidity and $10k+ 24h volume). 99% of letsbonk.fun's 200 busiest pools were born in the last 24 hours (median age 10h); Bags.fm is the outlier, with 28% of its busiest pools over a week old (median age 5 days).

The numbers above are from the bundled snapshot. The page recomputes all of them (and rewrites the insight text) from whatever snapshot it loads.

## What you get

| Section | What it answers |
|---|---|
| **Headline + KPI tiles** | Share of launches still trading at 1h, 1d, 7d, 30d, with sample size and 95% confidence interval |
| **Survival curve** | The full curve across 10 birth cohorts (1h → 30d), plus graduation and "thriving" lines; hover for flatlined share |
| **What the numbers mean** | An auto-written insight paragraph (half-life, graduation effect, week-1 vs month-1 stickiness, launchpad contrasts) |
| **Check a token** | Paste any Solana mint: its age, pulse, liquidity, graduation, and how it compares with launches of the same age |
| **Cohorts table** | Birth window, age at check, n, still trading / graduated / thriving / flatlined |
| **Launchpads compared** | Age profile of the busiest pools on pump.fun, PumpSwap, Raydium LaunchLab, letsbonk.fun, Meteora DBC and Bags.fm; a launchpad × age survival matrix (1h → 30d, plus a pooled 1d–30d column) from megafilter birth cohorts (Analyst key); and fresh pools from `/new_pools` head to head |
| **Survivors leaderboard** | Sampled launches older than a day that are still trading, with 7-day price lines from pool OHLCV |
| **Method & coverage** | Sample sizes, definitions, endpoints, caveats, all on the page |

![Insight and token checker](docs/screenshots/2-insight-and-check.png)

![Launchpads and leaderboard](docs/screenshots/3-launchpads-and-leaderboard.png)

## Quick start

Requirements: Node 18+ (no npm dependencies). Python + Playwright only if you want to re-render the demo video.

```bash
git clone <this repo> && cd solana-launchpad-survival-tracker
cp .env.example .env          # set COINGECKO_API_KEY=<your key> (free Analyst key for hackathon builders: https://tally.so/r/4arjxO)
npm run fetch                 # samples launches on Solana, reads them on Coingecko -> web/data/snapshot.json
npm run serve                 # http://localhost:8080  (or any static server pointed at ./web)
```

No key yet? Skip `npm run fetch`: the site loads the bundled snapshot in `web/data/snapshot.json`.

```bash
npx --yes http-server web -p 8080   # or: python3 -m http.server 8080 -d web
```

- **With a key** (`COINGECKO_PLAN=pro` for Analyst/Lite/Pro keys, `demo` for Demo keys) the script calls `https://pro-api.coingecko.com/api/v3/onchain/...` (or `api.coingecko.com` for Demo) and, on Analyst plans, adds per-launchpad megafilter cohorts. With an Analyst key the Coingecko part of a run takes about 2 minutes and under 400 calls (paced at 200 ms, about 300 calls/min, well under the 500/min limit; set `CG_MIN_GAP_MS` to change it). Sampling launches on the public Solana RPC is the slow part (about 30 minutes at `PER_ANCHOR=30`); set `SOLANA_RPC_URL` to a Helius/Triton URL to speed it up.
- **Proxy note:** Node's built-in `fetch` ignores `HTTPS_PROXY`. Behind a proxy, run with `NODE_USE_ENV_PROXY=1` (Node 22.21+/24.5+).
- **Without a key** it falls back to the public GeckoTerminal API (Coingecko's onchain data, same response shapes, no `/onchain` prefix). It works but is heavily rate-limited, so a run takes 30+ minutes.
- `npm run followup` re-checks the pools caught from `/new_pools` on an earlier run (run it an hour or more after `npm run fetch` to fill the first-hour head-to-head chart).
- The site is fully static: it reads `web/data/snapshot.json`. **Refresh live** re-reads every sampled token from the API in the browser and recomputes all stats and the insight. A key entered under **API key** stays in your browser's localStorage and is sent only to Coingecko.

### Deploy

- **GitHub Pages:**
  1. Create a public GitHub repo and push this folder to its `main` branch (`git init && git add . && git commit -m init && git remote add origin <repo> && git push -u origin main`).
  2. In the repo: Settings → Pages → Build and deployment → Source: **GitHub Actions**.
  3. Re-run the *Deploy site to GitHub Pages* workflow (Actions tab) or push again. `.github/workflows/pages.yml` publishes `./web` to `https://<user>.github.io/<repo>/`. All asset paths are relative, so the project sub-path works as is.
- **Auto-refresh:** add `COINGECKO_API_KEY` as an Actions secret. `.github/workflows/refresh-data.yml` re-runs the pipeline every 6 hours, commits the new snapshot and redeploys Pages.
- **Vercel / Netlify:** set the project root (output directory) to `web`, no build command.

### `.env.example`

```ini
COINGECKO_API_KEY=
COINGECKO_PLAN=pro            # pro | demo
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
COHORT_HOURS=1,3,6,12,24,48,72,168,336,720
PER_ANCHOR=15                 # launches per anchor, 4 anchors per cohort (the bundled snapshot used 30)
# MEGAFILTER_PAGES=3          # 20 pools per page per launchpad x cohort (Analyst plan)
# MEGAFILTER_MIN=30           # widen the birth window from +/-15% to +/-35% when a launchpad has fewer pools
# CG_MIN_GAP_MS=200           # pacing between Coingecko calls
LAUNCHPADS=pump-fun,pumpswap,raydium-launchlab,letsbonk-fun,meteora-dbc,bags-fm,boop-fun,heaven
```

No key is committed anywhere in this repo. `.env` is git-ignored.

## How the Coingecko API is used

Coingecko onchain data is the measurement instrument: Solana tells us *which* tokens were born when, Coingecko tells us whether they are still alive. All calls go through one fetch layer ([`scripts/lib/api.mjs`](scripts/lib/api.mjs)) that switches between Pro (`x-cg-pro-api-key`), Demo (`x-cg-demo-api-key`) and the keyless GeckoTerminal fallback.

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Status of every sampled launch, 30 tokens per call: all its pools, 30-minute / 24-hour trades and volume, liquidity, which DEX (bonding curve vs. AMM = graduation) |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | The **Check a token** tool in the browser |
| `GET /onchain/networks/solana/dexes/{dex}/pools?sort=h24_tx_count_desc` | Busiest pools per launch venue, to see how old the pools people trade today are |
| `GET /onchain/networks/solana/new_pools` | Catch fresh pools on every launchpad within minutes of creation |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | Re-check those fresh pools after their first hour |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour?aggregate=4` | 7-day price lines for the survivors leaderboard |
| `GET /onchain/pools/megafilter?networks=solana&dexes=…&pool_created_hour_min=…&pool_created_hour_max=…&sort=pool_created_at_desc` | (Analyst plan) per-launchpad birth cohorts for the launchpad × age survival matrix (up to 60 pools per launchpad × cohort; window ±15%, widened to ±35% when a launchpad has fewer than 30 pools) |

Attribution ("On-chain data powered by GeckoTerminal", "Powered by Coingecko API", with links) sits under every block that shows data, following the [Coingecko attribution guide](https://brand.coingecko.com/resources/attribution-guide).

## How Solana is used

- **Unbiased launch sampling from Solana mainnet** ([`scripts/lib/solana-cohorts.mjs`](scripts/lib/solana-cohorts.mjs)). Every pump.fun token is created in a transaction signed by the pump.fun mint authority `TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM`. For each cohort age (1h … 30d) the script finds the block from that moment (`getSlot`, `getBlockTime` secant search, `getBlock`), reads the mint authority's signature history just before it (`getSignaturesForAddress` with a `before` cursor), and decodes each create transaction (`getTransaction`) to get the new mint. Tokens are picked **only by birth time**, never by performance, which is what keeps survivorship bias out of the study. Each token keeps its creation signature in the snapshot, so any row can be verified on a Solana explorer.
- **Solana onchain market data** via Coingecko's Solana network endpoints: pools, bonding curves vs. AMM pools (PumpSwap, Raydium, Meteora), trades, liquidity and OHLCV.

## Method

- **Cohorts:** 10 birth ages (1h, 3h, 6h, 12h, 24h, 2d, 3d, 7d, 14d, 30d). Each cohort is 4 anchors (0.94×, 0.98×, 1.02×, 1.06× the age) × `PER_ANCHOR` consecutive launches (30 in the bundled snapshot = up to 120 tokens per run). Samples from an earlier run are merged in and every token is re-binned by its real age at the check time, which is why some cohorts hold more.
- **Still trading:** at least 1 trade across the token's pools in the last hour (the curve toggle also shows "any trade in the past 24 hours").
- **Thriving:** still trading + ≥ $10k liquidity + ≥ $10k 24h volume.
- **Graduated:** has a pool on an AMM, not only the bonding curve.
- **Flatlined:** zero trades in 24h, or no pool indexed.
- **Launchpad matrix:** pool-level, not token-level. When a pump.fun token graduates, its trading moves from the curve pool to a PumpSwap pool, so curve pools die faster than the tokens on them. Boop.fun and Heaven had no pools in any megafilter window and are left out.
- **Confidence:** 95% Wilson intervals, shown on the curve and the tiles.
- **Caveats:** each cohort is observed once at the check time (cross-sectional, not one cohort followed over 30 days), so cohorts were born on different days and market conditions. Bonding-curve liquidity includes virtual reserves. Megafilter returns the newest pools in each birth window first, so each launchpad × age cell is a slice of launches from a short span of time. Some cells are small where a launchpad had few launches in that window (Raydium LaunchLab 1h–6h, letsbonk.fun 3h/14d/30d, Bags.fm 1h–12h).

## Snapshot coverage (bundled `web/data/snapshot.json`)

Built with the **CoinGecko Pro API (Analyst plan)**, `pro-api.coingecko.com/api/v3/onchain`.

- **2,248 pump.fun launches** in 10 birth cohorts, born between **31 Oct 2026, 14:15 UTC and 2 Dec 2026, 13:05 UTC**, status checked **2 Dec 2026, 14:07 UTC**. Per cohort (by real age at the check): 1h 120 · 3h 117 · 6h 340 · 12h 339 · 1d 255 · 2d 240 · 3d 237 · 7d 240 · 14d 180 · 30d 180.
- **2,802 launchpad pools** in megafilter birth cohorts (1h → 30d): pump.fun curve 600, PumpSwap 587, Meteora DBC 578, Raydium LaunchLab 413, Bags.fm 322, letsbonk.fun 302. Boop.fun and Heaven returned no pools.
- **1,200 busiest pools** across 6 launch venues, top 200 by 24h transactions each.
- **504 fresh pools** caught from `/new_pools`; 305 of them re-checked once at least an hour old.
- **About 390 Coingecko API calls** in total (380 for the data run, about 2.3 minutes, plus a handful of endpoint checks), out of 500,000 monthly credits. Sampling launches on the public Solana RPC took about 30 minutes.

## Repo layout

```
scripts/fetch.mjs              pipeline: Solana sampling -> Coingecko status -> snapshot.json
scripts/lib/api.mjs            Coingecko Pro/Demo/GeckoTerminal client + Solana RPC client
scripts/lib/solana-cohorts.mjs birth-time sampling of pump.fun launches from Solana mainnet
web/                           static site (index.html, styles.css, js/app.js, js/analysis.js)
web/js/analysis.js             shared stats + auto-written insight (runs in Node and in the browser)
web/data/snapshot.json         cached snapshot the site reads
data/                          sampled cohorts and the /new_pools registry (inputs for re-runs)
tools/demo/record_demo.py      renders docs/demo.mp4 and the screenshots with headless Chromium + ffmpeg
.github/workflows/             Pages deploy + 6-hourly data refresh
```

## License

MIT. Not financial advice. Not affiliated with or endorsed by Coingecko.
