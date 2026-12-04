// Shared analysis: runs in the browser (live refresh) and in Node (scripts/fetch.mjs).
// Pure functions only, no I/O.

export const THRESHOLDS = {
  alive: { tx_h1: 1 },                          // "still trading": at least one trade in the last hour
  thriving: { vol_h24: 10000, reserve: 10000 }, // real money still there
};

// Bonding-curve "launch" venues. A token that also has a pool on any other
// DEX has graduated (migrated) to an AMM with real liquidity.
export const CURVE_DEXES = new Set([
  'pump-fun', 'raydium-launchlab', 'meteora-dbc', 'letsbonk-fun', 'boop-fun',
  'moonit', 'moonshot', 'heaven', 'bags-fm', 'believe', 'token-mill', 'printr-v2', 'memefun',
]);

export const DEX_LABELS = {
  'pump-fun': 'pump.fun (curve)', pumpswap: 'PumpSwap', 'raydium-launchlab': 'Raydium LaunchLab',
  'meteora-dbc': 'Meteora DBC', 'letsbonk-fun': 'letsbonk.fun', 'bags-fm': 'Bags.fm', 'boop-fun': 'Boop.fun',
  moonit: 'Moonit', moonshot: 'Moonshot', heaven: 'Heaven', 'meteora-damm-v2': 'Meteora DAMM v2',
  raydium: 'Raydium AMM', 'raydium-cpmm': 'Raydium CPMM', meteora: 'Meteora DLMM', orca: 'Orca',
};
export const dexLabel = (id) => DEX_LABELS[id] || id;

const num = (x) => { const n = Number(x); return Number.isFinite(n) ? n : 0; };

export function parseTime(s) {
  if (s == null) return null;
  if (typeof s === 'number') return s > 1e12 ? s : s * 1000;
  let t = Date.parse(s);
  if (!Number.isNaN(t)) return t;
  const m = String(s).match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?.*?UTC([+-]\d{2}):(\d{2})/);
  if (m) {
    let h = Number(m[2]);
    if (m[5] === 'PM' && h < 12) h += 12;
    if (m[5] === 'AM' && h === 12) h = 0;
    t = Date.parse(`${m[1]}T${String(h).padStart(2, '0')}:${m[3]}:${m[4] || '00'}${m[6]}:${m[7]}`);
    if (!Number.isNaN(t)) return t;
  }
  return null;
}

// Coingecko/GeckoTerminal pool resource -> compact record
export function slimPool(p) {
  const a = p.attributes || {};
  const tx = a.transactions || {};
  const txn = (w) => (tx[w] ? num(tx[w].buys) + num(tx[w].sells) : 0);
  const v = a.volume_usd || {};
  const created = parseTime(a.pool_created_at);
  return {
    address: a.address || (p.id || '').replace(/^solana_/, ''),
    name: a.name || '',
    dex: p.relationships?.dex?.data?.id || null,
    base: (p.relationships?.base_token?.data?.id || '').replace(/^solana_/, ''),
    created_at: created ? new Date(created).toISOString() : null,
    reserve: num(a.reserve_in_usd),
    fdv: num(a.fdv_usd),
    price_change_h24: a.price_change_percentage?.h24 != null ? num(a.price_change_percentage.h24) : null,
    vol: { m30: num(v.m30), h1: num(v.h1), h6: num(v.h6), h24: num(v.h24) },
    tx: { m30: txn('m30'), h1: txn('h1'), h6: txn('h6'), h24: txn('h24') },
    traders_h24: tx.h24 ? num(tx.h24.buyers) + num(tx.h24.sellers) : 0,
  };
}

// Combine all pools of one token into one status record.
export function tokenStatus(pools) {
  const s = { indexed: pools.length > 0, tx_m30: 0, vol_m30: 0, tx_h1: 0, vol_h1: 0, tx_h24: 0, vol_h24: 0, reserve: 0, amm_reserve: 0, graduated: false, venues: [] };
  for (const p of pools) {
    s.tx_m30 += p.tx.m30; s.vol_m30 += p.vol.m30; s.tx_h1 += p.tx.h1 || 0; s.vol_h1 += p.vol.h1 || 0; s.tx_h24 += p.tx.h24; s.vol_h24 += p.vol.h24;
    s.reserve = Math.max(s.reserve, p.reserve);
    if (p.dex && !CURVE_DEXES.has(p.dex)) { s.graduated = true; s.amm_reserve = Math.max(s.amm_reserve, p.reserve); }
    if (p.dex && !s.venues.includes(p.dex)) s.venues.push(p.dex);
  }
  return classify(s);
}

export function classify(s) {
  const T = THRESHOLDS;
  s.alive = (s.tx_h1 || 0) >= T.alive.tx_h1;
  s.traded24 = s.indexed && s.tx_h24 > 0;
  s.thriving = s.alive && s.vol_h24 >= T.thriving.vol_h24 && s.reserve >= T.thriving.reserve;
  s.flatlined = !s.indexed || s.tx_h24 === 0;
  return s;
}

export function poolStatus(p) {
  return classify({
    indexed: true, tx_m30: p.tx.m30, vol_m30: p.vol.m30, tx_h1: p.tx.h1 || 0, vol_h1: p.vol.h1 || 0, tx_h24: p.tx.h24, vol_h24: p.vol.h24,
    reserve: p.reserve, graduated: p.dex ? !CURVE_DEXES.has(p.dex) : false,
  });
}

// Wilson score interval, 95%
export function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96, p = k / n, d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n), r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)];
}

export function ageLabel(h) {
  if (h < 24) return `${Math.round(h)}h`;
  const d = h / 24;
  return `${Math.round(d)}d`;
}

export function cohortStats(cohort, nowMs = Date.now()) {
  const ts = cohort.tokens.filter((t) => t.status);
  const n = ts.length;
  const k = (f) => ts.filter(f).length;
  const alive = k((t) => t.status.alive), thriving = k((t) => t.status.thriving);
  const graduated = k((t) => t.status.graduated), flat = k((t) => t.status.flatlined);
  const traded24 = k((t) => t.status.traded24 ?? (t.status.indexed && t.status.tx_h24 > 0));
  const gradAlive = k((t) => t.status.graduated && t.status.alive);
  const curveAlive = k((t) => !t.status.graduated && t.status.alive);
  return {
    age_h: cohort.age_h, label: ageLabel(cohort.age_h), n,
    alive, thriving, graduated, flatlined: flat, traded24, traded24_pct: n ? traded24 / n : 0, traded24_ci: wilson(traded24, n),
    alive_pct: n ? alive / n : 0, thriving_pct: n ? thriving / n : 0,
    graduated_pct: n ? graduated / n : 0, flatlined_pct: n ? flat / n : 0,
    alive_ci: wilson(alive, n), thriving_ci: wilson(thriving, n),
    grad_alive_rate: graduated ? gradAlive / graduated : null,
    curve_alive_rate: n - graduated ? curveAlive / (n - graduated) : null,
    age_at_check_h: (() => { const a = ts.map((t) => (nowMs - parseTime(t.created_at)) / 3.6e6).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; })(),
    first_birth: ts.map((t) => t.created_at).sort()[0] || null,
    last_birth: ts.map((t) => t.created_at).sort().slice(-1)[0] || null,
  };
}

const AGE_BUCKETS = [
  { key: '<1h', max: 1 }, { key: '1–24h', max: 24 }, { key: '1–7d', max: 168 }, { key: '7–30d', max: 720 }, { key: '30d+', max: Infinity },
];

export function busiestProfile(group, nowMs) {
  const ages = group.pools.map((p) => (nowMs - parseTime(p.created_at)) / 3.6e6).filter((x) => Number.isFinite(x) && x >= 0);
  const buckets = AGE_BUCKETS.map((b) => ({ key: b.key, n: 0 }));
  for (const a of ages) {
    const i = AGE_BUCKETS.findIndex((b) => a < b.max);
    buckets[i].n++;
  }
  const sorted = [...ages].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
  return {
    dex: group.dex, label: dexLabel(group.dex), n: ages.length,
    buckets: buckets.map((b) => ({ ...b, pct: ages.length ? b.n / ages.length : 0 })),
    median_age_h: median,
    under24_pct: ages.length ? ages.filter((a) => a < 24).length / ages.length : 0,
    over7d_pct: ages.length ? ages.filter((a) => a >= 168).length / ages.length : 0,
  };
}

// Pools seen in /new_pools and re-checked later, grouped by launch venue.
export function followupStats(registry, minAgeH = 1) {
  const by = {};
  for (const p of registry) {
    if (!p.last || p.last_age_h == null || p.last_age_h < minAgeH) continue;
    const g = (by[p.dex] ||= { dex: p.dex, label: dexLabel(p.dex), n: 0, alive: 0, flat: 0, ages: [] });
    g.n++; g.ages.push(p.last_age_h);
    const st = poolStatus(p.last);
    if (st.alive) g.alive++;
    if (st.flatlined) g.flat++;
  }
  return Object.values(by).filter((g) => g.n >= 5).map((g) => ({
    ...g, alive_pct: g.alive / g.n, alive_ci: wilson(g.alive, g.n),
    median_age_h: g.ages.sort((a, b) => a - b)[Math.floor(g.ages.length / 2)], ages: undefined,
  })).sort((a, b) => b.n - a.n);
}

export function megafilterStats(groups) {
  // groups: [{dex, age_h, pools:[slimPool]}]
  return groups.filter((g) => g.pools.length).map((g) => {
    const st = g.pools.map(poolStatus);
    const n = st.length, alive = st.filter((s) => s.alive).length, thr = st.filter((s) => s.thriving).length;
    return { dex: g.dex, label: dexLabel(g.dex), age_h: g.age_h, n, alive, thriving: thr, alive_pct: alive / n, thriving_pct: thr / n, alive_ci: wilson(alive, n) };
  });
}

// One number per launchpad: share of pools aged >= minAge (default 1 day) still trading, pooled over cohorts.
export function megafilterPooledStats(M, minAge = 24) {
  const by = {};
  for (const g of M) {
    if (g.age_h < minAge) continue;
    const r = (by[g.dex] ||= { dex: g.dex, label: g.label, n: 0, alive: 0 });
    r.n += g.n; r.alive += g.alive;
  }
  return Object.values(by).map((r) => ({ ...r, alive_pct: r.n ? r.alive / r.n : 0, alive_ci: wilson(r.alive, r.n) }));
}

const pct = (x, d = 0) => `${(100 * x).toFixed(d)}%`;
const pctS = (x) => (x > 0 && x < 0.1 ? pct(x, 1) : pct(x));
function oneIn(k, n) {
  if (!n) return '';
  if (!k) return `none of ${n}`;
  const r = n / k;
  return r >= 1.5 ? `about 1 in ${Math.round(r)}` : pct(k / n);
}

function interpCross(stats, level, key = 'alive_pct') {
  for (let i = 1; i < stats.length; i++) {
    const a = stats[i - 1], b = stats[i];
    if (a[key] >= level && b[key] < level) {
      const la = Math.log(a.age_h), lb = Math.log(b.age_h);
      const f = (a[key] - level) / (a[key] - b[key] || 1);
      return Math.exp(la + f * (lb - la));
    }
  }
  return null;
}

// Plain-English "what the numbers mean". Every sentence is computed from `stats`.
export function writeInsight(stats) {
  const C = stats.cohorts || [];
  const out = { headline: '', kicker: '', paragraphs: [], bullets: [] };
  if (!C.length) { out.headline = 'Not enough data yet.'; return out; }
  const N = C.reduce((s, c) => s + c.n, 0);
  const pick = (h) => C.reduce((b, c) => (!b || Math.abs(Math.log(c.age_h / h)) < Math.abs(Math.log(b.age_h / h)) ? c : b), null);
  const first = C[0], day = pick(24), week = pick(168), month = pick(720);
  const late = C.filter((c) => c.age_h >= 48);
  const lateN = late.reduce((s, c) => s + c.n, 0), lateAlive = late.reduce((s, c) => s + c.alive, 0);

  out.headline = day.alive
    ? `A day after launch, only ${oneIn(day.alive, day.n)} pump.fun tokens is still being traded.`
    : `A day after launch, none of the ${day.n} pump.fun tokens we followed was still being traded.`;
  out.kicker = `We followed ${N.toLocaleString('en-US')} real pump.fun launches, picked only by their birth time on Solana, and checked each one on Coingecko. Most are dead within hours.`;

  // paragraph 1: the curve
  const p1 = [];
  p1.push(`An hour or so after launch, ${pctS(first.alive_pct)} of tokens still get at least one trade an hour (${first.alive} of ${first.n}).`);
  const half = interpCross(C, first.alive_pct / 2);
  if (half && half > first.age_h) p1.push(`That share halves by about the ${ageLabel(half)} mark.`);
  p1.push(`At one day it is ${pctS(day.alive_pct)}.`);
  if (lateN) p1.push(lateAlive ? `Among the ${lateN.toLocaleString('en-US')} launches aged two days to a month, ${lateAlive} ${lateAlive === 1 ? 'was' : 'were'} still trading (${pctS(lateAlive / lateN)}).` : `Among the ${lateN} launches aged two days to a month, not one was still trading.`);
  out.paragraphs.push(p1.join(' '));

  // paragraph 2: the 24-hour tail and flatlines
  const d2 = pick(48);
  if (day && d2 && d2 !== day) {
    out.paragraphs.push(`The end is abrupt, not gradual. ${pctS(day.traded24_pct)} of day-old tokens still had some trade in the past 24 hours, mostly launch-day activity, but by day two that falls to ${pctS(d2.traded24_pct)}. After that, most tokens are not just quiet: ${pctS(late.reduce((s, c) => s + c.flatlined, 0) / (lateN || 1))} of the older ones show zero trades in 24 hours, and many have dropped out of the DEX index entirely.`);
  }

  // concentration
  const K = stats.concentration;
  if (K && K.total > 0) {
    out.paragraphs.push(`It is winner-take-all. Of the ${fmtUsdShort(K.total)} traded across every sampled token in the last 24 hours, ${pct(K.top1_share)} came from a single token and ${pct(K.top5_share)} from the top five (${pct(5 / K.n, 1)} of the sample).`);
  }

  // graduation
  const gradN = C.reduce((s, c) => s + c.graduated, 0);
  const gAlive = C.reduce((s, c) => s + Math.round((c.grad_alive_rate || 0) * c.graduated), 0);
  const cN = N - gradN;
  const cAlive = C.reduce((s, c) => s + Math.round((c.curve_alive_rate || 0) * (c.n - c.graduated)), 0);
  if (gradN) {
    const gr = gAlive / gradN, cr = cN ? cAlive / cN : 0;
    out.bullets.push(`Graduation is rare and it matters: only ${gradN} of ${N.toLocaleString('en-US')} launches (${pctS(gradN / N)}) ever left the bonding curve for an AMM pool. ${gAlive} of those ${gradN} are still trading (${pctS(gr)}), against ${pctS(cr)} of tokens that never graduated.`);
  }
  const thr = C.reduce((s, c) => s + c.thriving, 0);
  out.bullets.push(`Only ${thr} of ${N.toLocaleString('en-US')} sampled launches are "thriving" right now: still trading, with $10k+ of liquidity and $10k+ of 24h volume.`);

  const B = stats.busiest || [];
  if (B.length) {
    const young = [...B].sort((a, b) => b.under24_pct - a.under24_pct)[0];
    const old = [...B].sort((a, b) => b.over7d_pct - a.over7d_pct)[0];
    out.bullets.push(`Attention is young: on ${young.label}, ${pct(young.under24_pct)} of today's ${young.n} busiest pools were born in the last 24 hours.${old.dex !== young.dex ? ` ${old.label} has the oldest crowd: ${pct(old.over7d_pct)} of its busiest pools are over a week old.` : ''}`);
  }
  const F = stats.followups || [];
  if (F.length >= 2) {
    const s = [...F].filter((g) => g.n >= 10).sort((a, b) => b.alive_pct - a.alive_pct);
    const med = [...F].sort((a, b) => b.n - a.n)[0].median_age_h;
    if (s.length >= 2) out.bullets.push(`Head to head from birth (pools caught by /new_pools and re-checked about ${ageLabel(med)} later): ${s.map((g) => `${g.label} ${pctS(g.alive_pct)} (n=${g.n})`).join(', ')} still trading.`);
  }
  const P = (stats.megafilterPooled || []).filter((g) => g.n >= 30).sort((a, b) => b.alive_pct - a.alive_pct);
  if (P.length >= 2) {
    const N1 = (stats.megafilter || []).reduce((s, g) => s + g.n, 0);
    out.bullets.unshift(`Launchpads compared (${N1.toLocaleString('en-US')} pools sampled by birth time with megafilter): among pools aged one day to a month, ${P.map((g) => `${g.label} ${pctS(g.alive_pct)} (${g.alive} of ${g.n})`).join(', ')} still trade.${P[0].dex === 'pumpswap' ? ' PumpSwap, the AMM that graduated pump.fun tokens move to, keeps the most; the bonding-curve venues are close to zero after day one.' : ''}`);
  }

  out.paragraphs.push('What it means: a fresh pump.fun token is a lottery ticket with a fuse measured in hours. Nearly all of the risk sits in the first day, almost all of the money ends up in a handful of tokens, and a token that is still trading after a few days is a rare survivor rather than a typical outcome. Size positions, and set alerts, accordingly.');
  return out;
}

function fmtUsdShort(x) {
  if (x >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(0)}k`;
  return `$${x.toFixed(0)}`;
}

// Re-bin every sampled token by its real age when its status was read, so a
// token sampled as "1h" but checked at 2.5h counts as ~3h.
export function rebinCohorts(snap, nowMs) {
  const ages = [...new Set([...(snap.method?.cohort_hours || []), ...(snap.pump_cohorts || []).map((c) => c.age_h)])].sort((a, b) => a - b);
  const bins = ages.map((a) => ({ age_h: a, tokens: [] }));
  const seen = new Set();
  for (const c of snap.pump_cohorts || []) for (const t of c.tokens) {
    if (seen.has(t.mint)) continue; // a launch sampled twice (overlapping runs) counts once
    seen.add(t.mint);
    const age = (nowMs - parseTime(t.created_at)) / 3.6e6;
    if (!(age > 0)) continue;
    let best = 0;
    for (let i = 1; i < ages.length; i++) if (Math.abs(Math.log(age / ages[i])) < Math.abs(Math.log(age / ages[best]))) best = i;
    bins[best].tokens.push(t);
  }
  return bins;
}

export function computeAll(snap) {
  const now = parseTime(snap.status_checked_at || snap.generated_at) || Date.now();
  // statuses are always recomputed from the raw pool numbers, so definitions stay in one place
  for (const c of snap.pump_cohorts || []) for (const t of c.tokens) if (t.pools) t.status = tokenStatus(t.pools);
  const cohorts = rebinCohorts(snap, now).map((c) => cohortStats(c, now)).filter((c) => c.n);
  const uniq = [...new Map((snap.pump_cohorts || []).flatMap((c) => c.tokens).map((t) => [t.mint, t])).values()];
  const vols = uniq.map((t) => t.status?.vol_h24 || 0).sort((a, b) => b - a);
  const total = vols.reduce((a, b) => a + b, 0);
  const concentration = { n: vols.length, total, top1_share: total ? vols[0] / total : 0, top5_share: total ? vols.slice(0, 5).reduce((a, b) => a + b, 0) / total : 0 };
  const busiest = (snap.busiest || []).map((g) => busiestProfile(g, parseTime(g.checked_at) || now)).filter((g) => g.n >= 20);
  const followups = followupStats(snap.registry || []);
  const megafilter = megafilterStats(snap.megafilter || []);
  const megafilterPooled = megafilterPooledStats(megafilter, 24);
  const stats = { cohorts, busiest, followups, megafilter, megafilterPooled, concentration };
  stats.insight = writeInsight(stats);
  return stats;
}
