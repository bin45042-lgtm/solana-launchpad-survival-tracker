#!/usr/bin/env node
// Solana Launchpad Survival Tracker - data pipeline.
//
//   node scripts/fetch.mjs                 full run -> web/data/snapshot.json
//   node scripts/fetch.mjs --followup-only re-check the /new_pools registry and rebuild the snapshot
//
// Env (see .env.example): COINGECKO_API_KEY, COINGECKO_PLAN=pro|demo,
// SOLANA_RPC_URL, COHORT_HOURS, PER_ANCHOR, BUSIEST_PAGES, NEW_POOL_PAGES.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCoingecko, makeSolanaRpc } from './lib/api.mjs';
import { samplePumpCohort, verifyMints } from './lib/solana-cohorts.mjs';
import { slimPool, tokenStatus, computeAll, parseTime } from '../web/js/analysis.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadDotEnv(path.join(ROOT, '.env'));
const args = new Set(process.argv.slice(2));
const env = process.env;

const OUT = path.join(ROOT, 'web', 'data', 'snapshot.json');
const COHORT_FILE = path.join(ROOT, 'data', 'pump-cohorts.json');
const REGISTRY_FILE = path.join(ROOT, 'data', 'new-pools-registry.json');

const COHORT_HOURS = (env.COHORT_HOURS || '1,3,6,12,24,48,72,168,336,720').split(',').map(Number);
const PER_ANCHOR = Number(env.PER_ANCHOR || 15);
const ANCHORS = (env.ANCHORS || '0.94,0.98,1.02,1.06').split(',').map(Number);
const MEGA_MIN = Number(env.MEGAFILTER_MIN || 30);
const LAUNCHPADS = (env.LAUNCHPADS || 'pump-fun,pumpswap,raydium-launchlab,letsbonk-fun,meteora-dbc,bags-fm,boop-fun,heaven').split(',');

const cg = makeCoingecko(env);
const rpc = makeSolanaRpc(env);
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };

function loadDotEnv(f) {
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

// ---------------------------------------------------------------- 1. cohorts
async function sampleCohorts() {
  if (args.has('--reuse-cohorts') || args.has('--followup-only')) {
    const c = readJson(COHORT_FILE, null);
    if (c) { log(`reusing ${c.cohorts.length} cohorts from ${COHORT_FILE}`); return c; }
  }
  const slot = await rpc.call('getSlot', [{ commitment: 'finalized' }]);
  const time = await rpc.call('getBlockTime', [slot]);
  let ref = { slot, time };
  log(`Solana RPC ${rpc.url}: slot ${slot} @ ${new Date(time * 1000).toISOString()}`);
  const prev = args.has('--merge-cohorts') ? readJson(COHORT_FILE, null) : null;
  if (prev) {
    await verifyMints(rpc, prev.cohorts.flatMap((c) => c.tokens), log);
    for (const c of prev.cohorts) { const seen = new Set(); c.tokens = c.tokens.filter((t) => !seen.has(t.mint) && seen.add(t.mint)); }
    writeJson(COHORT_FILE, prev);
  }
  const cohorts = [];
  // oldest first, so the youngest cohorts are freshest when their status is read
  for (const h of [...COHORT_HOURS].sort((a, b) => b - a)) {
    log(`sampling pump.fun launches born ~${h}h ago`);
    try { const sl = await rpc.call('getSlot', [{ commitment: 'finalized' }]); ref = { slot: sl, time: await rpc.call('getBlockTime', [sl]) }; } catch (e) { /* keep previous ref */ }
    const tokens = await samplePumpCohort(rpc, { ageHours: h, perAnchor: PER_ANCHOR, anchors: ANCHORS, ref, log });
    const old = prev?.cohorts.find((c) => c.age_h === h)?.tokens || [];
    const seen = new Set(old.map((t) => t.mint));
    cohorts.push({ age_h: h, tokens: [...old, ...tokens.filter((t) => !seen.has(t.mint))] });
  }
  for (const c of prev?.cohorts || []) if (!cohorts.some((x) => x.age_h === c.age_h)) cohorts.push(c);
  cohorts.sort((a, b) => a.age_h - b.age_h);
  const out = { sampled_at: new Date().toISOString(), first_sampled_at: prev?.first_sampled_at || prev?.sampled_at || new Date().toISOString(), ref_slot: slot, rpc: rpc.url.replace(/api-key=[^&]+/, 'api-key=***'), cohorts };
  writeJson(COHORT_FILE, out);
  return out;
}

// ---------------------------------------------------- 2. token status via CG
async function enrichTokens(cohortFile) {
  const all = cohortFile.cohorts.flatMap((c) => c.tokens);
  const byMint = new Map(all.map((t) => [t.mint, t]));
  for (const batch of chunk([...byMint.keys()], 30)) {
    const j = await cg.get(`/networks/solana/tokens/multi/${batch.join(',')}?include=top_pools`);
    const pools = new Map((j.included || []).filter((x) => x.type === 'pool').map((p) => [p.id, slimPool(p)]));
    const seen = new Set();
    for (const t of j.data || []) {
      const mint = t.attributes.address;
      const rec = byMint.get(mint);
      if (!rec) continue;
      seen.add(mint);
      rec.symbol = t.attributes.symbol;
      rec.name = t.attributes.name;
      rec.image = t.attributes.image_url && !/missing/.test(t.attributes.image_url) ? t.attributes.image_url : null;
      rec.pools = (t.relationships?.top_pools?.data || []).map((r) => pools.get(r.id)).filter(Boolean);
    }
    for (const m of batch) if (!seen.has(m)) byMint.get(m).pools = [];
    log(`  token status ${[...byMint.values()].filter((t) => t.pools).length}/${byMint.size}`);
  }
  const checked = new Date().toISOString();
  for (const t of all) { t.status = tokenStatus(t.pools || []); t.checked_at = checked; }
  return checked;
}

// ----------------------------------------- 3. busiest pools per launch venue
async function busiest() {
  const pages = Number(env.BUSIEST_PAGES || (cg.hasKey ? 10 : 5));
  const out = [];
  for (const dex of LAUNCHPADS) {
    const pools = [];
    for (let p = 1; p <= pages; p++) {
      try {
        const j = await cg.get(`/networks/solana/dexes/${dex}/pools?sort=h24_tx_count_desc&page=${p}`);
        const d = (j.data || []).map(slimPool);
        pools.push(...d);
        if (d.length < 20) break;
      } catch (e) { log(`  busiest ${dex} p${p}: ${e.message}`); break; }
    }
    log(`  busiest ${dex}: ${pools.length}`);
    out.push({ dex, checked_at: new Date().toISOString(), pools: pools.map(({ address, name, created_at, reserve, vol, tx }) => ({ address, name, created_at, reserve, vol_h24: vol.h24, tx_h24: tx.h24 })) });
  }
  return out;
}

// ------------------------- 4. megafilter cohorts per launchpad (Analyst key)
async function megafilter() {
  if (!cg.hasKey || cg.plan === 'demo' || args.has('--no-megafilter')) return [];
  const pages = Number(env.MEGAFILTER_PAGES || 3);
  const out = [];
  for (const dex of LAUNCHPADS) {
    for (const h of COHORT_HOURS) {
      // start with a +/-15% birth window; widen to +/-35% when a quieter launchpad has too few pools in it
      let pools = [], win = 0;
      for (const w of [0.15, 0.35]) {
        const lo = +(h * (1 - w)).toFixed(2), hi = +(h * (1 + w)).toFixed(2);
        pools = []; win = w;
        for (let p = 1; p <= pages; p++) {
          try {
            const j = await cg.get(`/pools/megafilter?networks=solana&dexes=${dex}&pool_created_hour_min=${lo}&pool_created_hour_max=${hi}&sort=pool_created_at_desc&page=${p}`);
            const d = (j.data || []).map(slimPool);
            pools.push(...d);
            if (d.length < 20) break;
          } catch (e) {
            log(`  megafilter unavailable (${e.status || ''}): ${e.message.slice(0, 120)}`);
            return out;
          }
        }
        if (pools.length >= MEGA_MIN) break;
      }
      log(`  megafilter ${dex} ~${h}h (+/-${win * 100}%): ${pools.length}`);
      out.push({ dex, age_h: h, window: win, checked_at: new Date().toISOString(), pools });
    }
  }
  return out;
}

// ------------------- 5. follow fresh pools from /new_pools across launchpads
async function followNewPools() {
  const reg = readJson(REGISTRY_FILE, { pools: {} });
  const now = Date.now();
  const pages = Number(env.NEW_POOL_PAGES || 10);
  let added = 0;
  for (let p = 1; p <= pages; p++) {
    try {
      const j = await cg.get(`/networks/solana/new_pools?page=${p}`);
      for (const raw of j.data || []) {
        const sp = slimPool(raw);
        if (!reg.pools[sp.address]) { reg.pools[sp.address] = { address: sp.address, dex: sp.dex, name: sp.name, created_at: sp.created_at, first_seen: new Date(now).toISOString() }; added++; }
      }
    } catch (e) { log(`  new_pools p${p}: ${e.message}`); break; }
  }
  log(`  registry +${added} (total ${Object.keys(reg.pools).length})`);
  // re-check pools older than 50 minutes that have not been checked in the last 20 minutes
  const due = Object.values(reg.pools).filter((p) => {
    const age = (now - parseTime(p.created_at)) / 3.6e6;
    const lastAt = p.last_checked ? parseTime(p.last_checked) : 0;
    return age >= 0.83 && age <= 72 && now - lastAt > 20 * 60e3;
  });
  for (const b of chunk(due.map((p) => p.address), 30)) {
    try {
      const j = await cg.get(`/networks/solana/pools/multi/${b.join(',')}`);
      const t = new Date().toISOString();
      const got = new Set();
      for (const raw of j.data || []) {
        const sp = slimPool(raw);
        const r = reg.pools[sp.address];
        if (!r) continue;
        got.add(sp.address);
        r.last = sp; r.last_checked = t; r.last_age_h = +((Date.now() - parseTime(r.created_at)) / 3.6e6).toFixed(2);
      }
      for (const a of b) if (!got.has(a)) { const r = reg.pools[a]; r.last = { tx: { m30: 0, h1: 0, h6: 0, h24: 0 }, vol: { m30: 0, h1: 0, h6: 0, h24: 0 }, reserve: 0, dex: r.dex }; r.last_checked = t; r.last_age_h = +((Date.now() - parseTime(r.created_at)) / 3.6e6).toFixed(2); }
    } catch (e) { log(`  pools/multi: ${e.message}`); }
  }
  log(`  re-checked ${due.length} registry pools`);
  for (const [a, p] of Object.entries(reg.pools)) if ((now - parseTime(p.created_at)) / 3.6e6 > 24 * 14) delete reg.pools[a];
  writeJson(REGISTRY_FILE, reg);
  return Object.values(reg.pools)
    .filter((p) => p.last)
    .map(({ address, dex, name, created_at, first_seen, last_checked, last_age_h, last }) => ({ address, dex, name, created_at, first_seen, last_checked, last_age_h, last: { dex: last.dex, reserve: last.reserve, vol: last.vol, tx: last.tx } }));
}

// ------------------------------------------- 6. leaderboard with OHLCV lines
async function leaderboard(cohortFile) {
  const rows = [];
  for (const c of cohortFile.cohorts) for (const t of c.tokens) {
    t.status = tokenStatus(t.pools || []);
    if (!t.status.traded24) continue;
    const ageH = (Date.now() - parseTime(t.created_at)) / 3.6e6;
    if (ageH < 20) continue;
    const best = [...(t.pools || [])].sort((a, b) => b.vol.h24 - a.vol.h24)[0];
    if (!best) continue;
    rows.push({ mint: t.mint, alive: t.status.alive, symbol: t.symbol, name: t.name, image: t.image, created_at: t.created_at, cohort_h: c.age_h, pool: best.address, dex: best.dex, reserve: t.status.reserve, vol_h24: t.status.vol_h24, tx_h24: t.status.tx_h24, graduated: t.status.graduated, fdv: best.fdv, price_change_h24: best.price_change_h24 });
  }
  rows.sort((a, b) => b.vol_h24 - a.vol_h24);
  const top = rows.slice(0, Number(env.LEADERBOARD_SIZE || 10));
  for (const r of top) {
    try {
      const j = await cg.get(`/networks/solana/pools/${r.pool}/ohlcv/hour?aggregate=4&limit=42&currency=usd`);
      r.ohlcv = (j.data?.attributes?.ohlcv_list || []).map((k) => [k[0], +k[4], +k[5]]).reverse();
    } catch (e) { log(`  ohlcv ${r.symbol}: ${e.message}`); r.ohlcv = []; }
  }
  return top;
}

// ------------------------------------------------------------------- main
(async () => {
  const t0 = Date.now();
  log(`data source: ${cg.source} (${cg.base})`);
  const prev = readJson(OUT, {});
  let cohortFile, statusAt, busy = prev.busiest || [], mega = prev.megafilter || [], lead = prev.leaderboard || [];
  if (!args.has('--followup-only')) {
    cohortFile = await sampleCohorts();
    statusAt = await enrichTokens(cohortFile);
    if (!args.has('--skip-busiest')) busy = await busiest();
    mega = await megafilter();
  } else {
    cohortFile = { cohorts: prev.pump_cohorts || [], sampled_at: prev.cohorts_sampled_at };
    statusAt = prev.status_checked_at;
  }
  const registry = await followNewPools();
  if (!args.has('--followup-only') || args.has('--with-leaderboard')) lead = await leaderboard(cohortFile);

  const snap = {
    project: 'Solana Launchpad Survival Tracker',
    generated_at: new Date().toISOString(),
    status_checked_at: statusAt,
    cohorts_sampled_at: cohortFile.sampled_at,
    source: cg.source,
    api_base: cg.base,
    attribution: { text: 'On-chain data powered by GeckoTerminal / Coingecko API', url: 'https://www.coingecko.com/en/api' },
    method: {
      cohort_hours: cohortFile.cohorts.map((c) => c.age_h),
      per_cohort_target: PER_ANCHOR * ANCHORS.length,
      sampling: 'pump.fun launches picked by birth time from the Solana signature history of the pump.fun mint authority (TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM), consecutive launches taken just before several anchor times spread around each cohort age',
    },
    pump_cohorts: cohortFile.cohorts.map((c) => ({ age_h: c.age_h, tokens: c.tokens.map(({ mint, symbol, name, image, created_at, signature, status, pools }) => ({ mint, symbol, name, image, created_at, signature, status, pools: (pools || []).map(({ address, dex, reserve, fdv, price_change_h24, vol, tx }) => ({ address, dex, reserve, fdv, price_change_h24, vol, tx })) })) })),
    busiest: busy,
    megafilter: mega,
    registry,
    leaderboard: lead,
  };
  snap.stats = computeAll(snap);
  writeJson(OUT, snap);
  log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB) in ${((Date.now() - t0) / 60000).toFixed(1)} min, ${cg.calls()} API calls`);
  log('HEADLINE:', snap.stats.insight.headline);
})().catch((e) => { console.error(e); process.exit(1); });
