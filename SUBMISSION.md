# Submission

**Project name:** Solana Launchpad Survival Tracker

**Bounty / track:** Superteam Earn · Long Tail: Analytics, Data & Media with Coingecko Data

**One-paragraph description:**
Launch dashboards show what is new and what is pumping; nobody shows what happens after the launch. Solana Launchpad Survival Tracker follows real pump.fun launches from birth and measures how many are still trading 1 hour, 1 day, 1 week and 1 month later. Tokens are picked only by their birth time from Solana mainnet (the pump.fun mint authority's signature history), so there is no survivorship bias, and then each one is checked on the CoinGecko onchain API. The headline from the bundled snapshot of 2,248 launches: **a day after launch, only about 1 in 64 pump.fun tokens is still being traded** (1.6%, 4 of 255, 95% CI 0.6–4.0%), down from 84% in the first hour and 0 of 180 at 30 days. Launchpads differ sharply: across 2,802 pools sampled by creation time via `/onchain/pools/megafilter`, 6.4% of PumpSwap pools aged 1–30 days still trade, against 0.3% for the pump.fun curve and Bags.fm. Graduation off the bonding curve is rare (37 of 2,248) but makes survival about five times likelier (27% vs 5.4%), and the money is winner-take-all (the top 5 tokens took 32% of $2.8M in 24h volume). Attention is young: 99% of letsbonk.fun's 200 busiest pools are under a day old, while Bags.fm's median busiest pool is 5 days old. The static site draws the survival curve with 95% confidence intervals, writes a plain-English insight from the numbers, compares launchpads in an age-by-launchpad survival matrix, ranks survivors with 7-day price lines, and lets anyone paste a mint to see how it compares with launches of the same age.

**Coingecko API endpoints used** (Pro `pro-api.coingecko.com/api/v3/onchain`, Demo `api.coingecko.com/api/v3/onchain`, or keyless GeckoTerminal `api.geckoterminal.com/api/v2` fallback):

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | Status of every sampled launch (30 per call): pools, 1h/24h trades and volume, liquidity, bonding curve vs AMM (graduation) |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | "Check a token" tool in the browser |
| `GET /onchain/networks/solana/dexes/{dex}/pools?sort=h24_tx_count_desc` | Busiest pools per launch venue, by pool age |
| `GET /onchain/networks/solana/new_pools` | Fresh pools on every launchpad within minutes of creation |
| `GET /onchain/networks/solana/pools/multi/{addresses}` | Re-check those pools after their first hour |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour?aggregate=4` | 7-day price lines on the survivors leaderboard |
| `GET /onchain/pools/megafilter?networks=solana&dexes=…&pool_created_hour_min/max=…` | (Analyst plan) per-launchpad birth cohorts for the launchpad × age matrix |

Plus Solana JSON-RPC (`getSlot`, `getBlockTime`, `getBlock`, `getSignaturesForAddress`, `getTransaction`) to sample launches by birth time.

**How to run:**
```bash
cp .env.example .env     # COINGECKO_API_KEY=<key>, COINGECKO_PLAN=pro (Analyst) or demo
npm run fetch            # Node 18+, no dependencies -> web/data/snapshot.json
npm run serve            # http://localhost:8080
```
Without a key, skip `npm run fetch`: the site reads the bundled snapshot. Deploy: push to GitHub, Settings → Pages → Source: GitHub Actions (`.github/workflows/pages.yml` publishes `./web`); add `COINGECKO_API_KEY` as an Actions secret to refresh the data every 6 hours.

**Snapshot coverage:** built with the CoinGecko Pro API (Analyst plan). 2,248 pump.fun launches in 10 cohorts (1h–30d), born 31 Oct 2026 14:15 UTC – 2 Dec 2026 13:05 UTC, status checked 2 Dec 2026 14:07 UTC; 2,802 megafilter pools across 6 launchpads (pump.fun curve, PumpSwap, Meteora DBC, Raydium LaunchLab, Bags.fm, letsbonk.fun); 1,200 busiest pools (6 venues × 200); 504 fresh pools from `/new_pools`. About 390 CoinGecko API calls.

**Links (fill in before submitting):**
- Live app: https://bin45042-lgtm.github.io/solana-launchpad-survival-tracker/
- GitHub repo: https://github.com/bin45042-lgtm/solana-launchpad-survival-tracker
- Demo video (≤3 min): `<YouTube / Loom / X link>` (local file: `docs/demo.mp4`)

**Built:** from 1 December 2026 onward, for this hackathon. MIT licensed. Not financial advice.
