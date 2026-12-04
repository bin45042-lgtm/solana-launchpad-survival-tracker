import {
  computeAll, slimPool, tokenStatus, parseTime, ageLabel, dexLabel, THRESHOLDS,
} from './analysis.js';

const $ = (s) => document.querySelector(s);
const state = { snap: null, stats: null, live: false };
const fmtPct = (x, d = 0) => `${(100 * x).toFixed(x === 0 ? 0 : d)}%`;
const fmtUsd = (x) => {
  if (x == null || !Number.isFinite(x)) return '–';
  if (x >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (x >= 1e6) return `$${(x / 1e6).toFixed(2)}M`;
  if (x >= 1e3) return `$${(x / 1e3).toFixed(1)}k`;
  return `$${x.toFixed(0)}`;
};
const SOURCE_LABELS = { 'coingecko-pro': 'the CoinGecko Pro API (Analyst plan)', 'coingecko-demo': 'the CoinGecko Demo API', 'geckoterminal-public': 'the public GeckoTerminal API' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC';
const gtPool = (a) => `https://www.geckoterminal.com/solana/pools/${a}?utm_source=launchpad-survival&utm_medium=referral`;
const ATTR = { gt: 'https://www.geckoterminal.com/?utm_source=launchpad-survival&utm_medium=referral', cg: 'https://www.coingecko.com/en/api?utm_source=launchpad-survival&utm_medium=referral' };

// ------------------------------------------------------------- API (browser)
function apiConfig() {
  const key = localStorage.getItem('cg_key') || '';
  const plan = localStorage.getItem('cg_plan') || 'pro';
  if (key && plan === 'demo') return { base: 'https://api.coingecko.com/api/v3/onchain', headers: { 'x-cg-demo-api-key': key }, gap: 2100, label: 'Coingecko Demo API' };
  if (key) return { base: 'https://pro-api.coingecko.com/api/v3/onchain', headers: { 'x-cg-pro-api-key': key }, gap: 130, label: 'Coingecko Pro API' };
  return { base: 'https://api.geckoterminal.com/api/v2', headers: {}, gap: 2500, label: 'GeckoTerminal public API' };
}
let lastCall = 0;
async function api(path) {
  const c = apiConfig();
  for (let i = 0; i < 6; i++) {
    const w = lastCall + c.gap - Date.now();
    if (w > 0) await new Promise((r) => setTimeout(r, w));
    lastCall = Date.now();
    const r = await fetch(c.base + path, { headers: { accept: 'application/json', ...c.headers } });
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 4000 * (i + 1))); continue; }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  throw new Error('rate limited, try again in a minute');
}

function toast(msg, ms = 3500) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}

// ------------------------------------------------------------------ render
function render() {
  const { snap } = state;
  state.stats = computeAll(snap);
  const S = state.stats;
  const checked = parseTime(snap.status_checked_at || snap.generated_at);
  $('#asOf').textContent = `checked ${fmtDate(checked)}`;
  const pill = $('#sourcePill');
  pill.textContent = state.live ? `live · ${apiConfig().label}` : `snapshot · ${snap.source}`;
  pill.classList.toggle('live', state.live);

  const ins = S.insight;
  $('#headline').innerHTML = esc(ins.headline).replace(/(\d+(?:\.\d+)?%)/, '<span class="hl">$1</span>');
  $('#kicker').textContent = ins.kicker;
  renderKpis(S.cohorts);
  renderCurve(S.cohorts);
  $('#insight').innerHTML = ins.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('') + (ins.bullets.length ? `<ul>${ins.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '');
  renderCohortTable(S.cohorts);
  renderPads(S);
  renderLeader(snap.leaderboard || []);
  renderMethod(snap, S);
  renderExamples();
  renderOdds();
}

function pickCohort(C, h) {
  return C.reduce((best, c) => (!best || Math.abs(Math.log(c.age_h / h)) < Math.abs(Math.log(best.age_h / h)) ? c : best), null);
}

function renderKpis(C) {
  const want = [[1, 'after 1 hour'], [24, 'after 1 day'], [168, 'after 7 days'], [720, 'after 30 days']];
  $('#kpis').innerHTML = want.map(([h, lbl]) => {
    const c = pickCohort(C, h);
    if (!c) return '';
    return `<div class="kpi"><div class="k-label">Still trading ${c.age_h === h ? lbl : `after ${c.label}`}</div>
      <div class="k-val">${fmtPct(c.alive_pct, c.alive_pct < 0.1 ? 1 : 0)}</div>
      <div class="k-sub">${c.alive} of ${c.n} launches · 95% CI ${fmtPct(c.alive_ci[0])}–${fmtPct(c.alive_ci[1])}</div>
      <div class="bar"><i style="width:${Math.max(1.5, 100 * c.alive_pct)}%"></i></div></div>`;
  }).join('');
}

function renderCurve(C) {
  const el = $('#curve');
  const mode = state.curveMode || 'hour';
  document.querySelectorAll('#curveToggle button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  const mainKey = mode === 'hour' ? 'alive' : 'traded24';
  if (!C.length) { el.innerHTML = '<p class="sub">No cohort data.</p>'; return; }
  const W = 1100, H = 400, m = { l: 56, r: 24, t: 20, b: 46 };
  const xs = C.map((c) => c.age_h);
  const x0 = Math.log(Math.min(...xs) * 0.8), x1 = Math.log(Math.max(...xs) * 1.15);
  const ymaxRaw = Math.max(...C.map((c) => Math.max(c[mainKey + '_ci'][1], c.graduated_pct)));
  const ymax = Math.min(1, Math.ceil((ymaxRaw * 1.12) * 10) / 10 || 0.1);
  const X = (h) => m.l + ((Math.log(h) - x0) / (x1 - x0)) * (W - m.l - m.r);
  const Y = (p) => H - m.b - (p / ymax) * (H - m.t - m.b);
  const line = (f) => C.map((c, i) => `${i ? 'L' : 'M'}${X(c.age_h).toFixed(1)},${Y(f(c)).toFixed(1)}`).join('');
  const band = C.map((c, i) => `${i ? 'L' : 'M'}${X(c.age_h)},${Y(c[mainKey + '_ci'][1])}`).join('') + [...C].reverse().map((c) => `L${X(c.age_h)},${Y(c[mainKey + '_ci'][0])}`).join('') + 'Z';
  const yt = []; for (let v = 0; v <= ymax + 1e-9; v += ymax <= 0.3 ? 0.05 : 0.1) yt.push(v);
  const series = [
    { key: 'alive', color: '#14f195', label: mode === 'hour' ? 'Still trading (≥1 trade in the last hour)' : 'Any trade in the past 24 hours', f: (c) => c[mainKey + '_pct'], w: 3.2 },
    { key: 'grad', color: '#9945ff', label: 'Graduated to an AMM pool', f: (c) => c.graduated_pct, w: 2, dash: '6 5' },
    { key: 'thr', color: '#4cc9ff', label: 'Thriving ($10k+ liq & 24h vol)', f: (c) => c.thriving_pct, w: 2 },
  ];
  $('#curveLegend').innerHTML = series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Survival curve">
    <defs><linearGradient id="bandg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#14f195" stop-opacity=".22"/><stop offset="1" stop-color="#14f195" stop-opacity=".05"/></linearGradient>
    <linearGradient id="areag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#14f195" stop-opacity=".18"/><stop offset="1" stop-color="#14f195" stop-opacity="0"/></linearGradient></defs>
    <g class="grid">${yt.map((v) => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
    <g class="axis">${yt.map((v) => `<text x="${m.l - 10}" y="${Y(v) + 4}" text-anchor="end">${Math.round(v * 100)}%</text>`).join('')}
      ${C.map((c) => `<text x="${X(c.age_h)}" y="${H - m.b + 22}" text-anchor="middle">${c.label}</text>`).join('')}
      <text x="${(W + m.l) / 2}" y="${H - 6}" text-anchor="middle" style="fill:#8b97ad">token age (log scale)</text></g>
    <path d="${line(series[0].f)}L${X(C[C.length - 1].age_h)},${Y(0)}L${X(C[0].age_h)},${Y(0)}Z" fill="url(#areag)"/>
    <path d="${band}" fill="url(#bandg)" stroke="none"/>
    ${series.slice(1).map((s) => `<path d="${line(s.f)}" fill="none" stroke="${s.color}" stroke-width="${s.w}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linejoin="round"/>`).join('')}
    <path d="${line(series[0].f)}" fill="none" stroke="#14f195" stroke-width="3.2" stroke-linejoin="round" style="filter:drop-shadow(0 0 6px rgba(20,241,149,.5))"/>
    ${C.map((c) => { const v = series[0].f(c); return `<circle cx="${X(c.age_h)}" cy="${Y(v)}" r="5" fill="#07090f" stroke="#14f195" stroke-width="2.5"/>
      <text class="ptlabel" x="${X(c.age_h)}" y="${Y(v) - 12}" text-anchor="middle">${fmtPct(v, v < 0.1 && v > 0 ? 1 : 0)}</text>`; }).join('')}
    ${C.map((c, i) => { const a = i ? (X(C[i - 1].age_h) + X(c.age_h)) / 2 : m.l; const b = i < C.length - 1 ? (X(C[i + 1].age_h) + X(c.age_h)) / 2 : W - m.r; return `<rect data-i="${i}" x="${a}" y="${m.t}" width="${b - a}" height="${H - m.t - m.b}" fill="transparent"/>`; }).join('')}
  </svg>`;
  const tip = $('#tooltip');
  el.querySelectorAll('rect[data-i]').forEach((r) => {
    r.addEventListener('mousemove', (e) => {
      const c = C[+r.dataset.i];
      tip.hidden = false;
      tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 14}px`;
      tip.innerHTML = `<b>Born ~${c.label} ago</b> · n=${c.n}<br><span style="color:#14f195">Still trading (last hour): ${fmtPct(c.alive_pct, 1)}</span> (${fmtPct(c.alive_ci[0])}–${fmtPct(c.alive_ci[1])})<br>Any trade in 24h: ${fmtPct(c.traded24_pct, 1)}<br><span style="color:#9945ff">Graduated: ${fmtPct(c.graduated_pct, 1)}</span><br><span style="color:#4cc9ff">Thriving: ${fmtPct(c.thriving_pct, 1)}</span><br><span style="color:#ff5c7a">Flatlined (0 trades/24h): ${fmtPct(c.flatlined_pct)}</span>`;
    });
    r.addEventListener('mouseleave', () => (tip.hidden = true));
  });
}

function mini(p, color) { return `<span class="mini"><i style="width:${Math.max(p > 0 ? 2 : 0, 100 * p)}%;background:${color}"></i></span>`; }

function renderCohortTable(C) {
  $('#cohortTable').innerHTML = `<thead><tr><th>Age</th><th>Born (UTC)</th><th class="num">Age at check</th><th class="num">Launches</th><th>Still trading</th><th>Graduated</th><th>Thriving</th><th>Flatlined</th></tr></thead><tbody>
  ${C.map((c) => `<tr><td><b>${c.label}</b></td><td class="mono">${c.first_birth ? fmtDate(parseTime(c.first_birth)) : ''}</td><td class="num mono">${c.age_at_check_h != null ? (c.age_at_check_h < 48 ? c.age_at_check_h.toFixed(1) + 'h' : (c.age_at_check_h / 24).toFixed(1) + 'd') : '–'}</td><td class="num">${c.n}</td>
    <td>${fmtPct(c.alive_pct, 1)}${mini(c.alive_pct, '#14f195')}</td>
    <td>${fmtPct(c.graduated_pct, 1)}${mini(c.graduated_pct, '#9945ff')}</td>
    <td>${fmtPct(c.thriving_pct, 1)}${mini(c.thriving_pct, '#4cc9ff')}</td>
    <td>${fmtPct(c.flatlined_pct, 0)}${mini(c.flatlined_pct, '#ff5c7a')}</td></tr>`).join('')}</tbody>`;
}

const BUCKET_COLORS = ['#14f195', '#4cc9ff', '#9945ff', '#ffb547', '#ff5c7a'];
function renderPads(S) {
  const B = [...S.busiest].sort((a, b) => b.under24_pct - a.under24_pct);
  $('#ageLegend').innerHTML = B.length ? B[0].buckets.map((b, i) => `<span><i style="background:${BUCKET_COLORS[i]}"></i>${b.key}</span>`).join('') : '';
  $('#pads').innerHTML = B.map((g) => `<div class="pad-row"><div class="pad-name">${esc(g.label)}<small>${g.n} busiest pools</small></div>
    <div class="stack">${g.buckets.map((b, i) => b.pct > 0 ? `<i style="width:${100 * b.pct}%;background:${BUCKET_COLORS[i]}" title="${b.key}: ${b.n} pools"><span>${b.pct >= 0.07 ? fmtPct(b.pct) : ''}</span></i>` : '').join('')}</div>
    <div class="pad-med">median age ${g.median_age_h != null ? ageLabel(g.median_age_h) : '–'}</div></div>`).join('') || '<p class="sub">No launchpad data in this snapshot.</p>';

  const F = S.followups;
  $('#followups').innerHTML = F.length ? `<div class="subhead">Fresh pools, head to head</div><p class="sub">Pools caught within minutes of creation (<code>/new_pools</code>) and re-checked once they were at least an hour old (median age ${ageLabel(F[0].median_age_h)}). Share with at least one trade in the last hour.</p>
    ${F.map((g) => `<div class="hbar"><div class="pad-name">${esc(g.label)}<small>n=${g.n} · median age ${ageLabel(g.median_age_h)}</small></div><div class="track"><i style="width:${Math.max(1, 100 * g.alive_pct)}%"></i></div><div class="pad-med">${fmtPct(g.alive_pct, 1)} alive</div></div>`).join('')}` : '';

  const M = S.megafilter;
  if (M.length) {
    const dexes = [...new Set(M.map((g) => g.dex))];
    const ages = [...new Set(M.map((g) => g.age_h))].sort((a, b) => a - b);
    const cell = (d, a) => { const g = M.find((x) => x.dex === d && x.age_h === a); if (!g) return '<td class="num mono">–</td>'; const p = g.alive_pct; return `<td class="num" style="background:rgba(20,241,149,${(0.05 + 0.6 * Math.sqrt(p)).toFixed(2)});color:${p > 0.35 ? '#04140d' : 'inherit'}">${fmtPct(p, p < 0.1 ? 1 : 0)}<div class="mono" style="font-size:10px;opacity:.7">n=${g.n}</div></td>`; };
    const pooled = (d) => { const g = (S.megafilterPooled || []).find((x) => x.dex === d); if (!g || !g.n) return '<td class="num mono">–</td>'; return `<td class="num"><b>${fmtPct(g.alive_pct, g.alive_pct < 0.1 ? 1 : 0)}</b><div class="mono" style="font-size:10px;opacity:.7">${g.alive}/${g.n}</div></td>`; };
    $('#mega').innerHTML = `<div class="subhead">Survival matrix by launchpad (megafilter cohorts)</div><p class="sub">Pools sampled by creation time with <code>/onchain/pools/megafilter</code> (pool_created_hour_min/max), share still trading.</p>
      <div class="table-wrap"><table><thead><tr><th>Launchpad</th>${ages.map((a) => `<th class="num">${ageLabel(a)}</th>`).join('')}<th class="num">1d–30d pooled</th></tr></thead><tbody>${dexes.map((d) => `<tr><td><b>${esc(dexLabel(d))}</b></td>${ages.map((a) => cell(d, a)).join('')}${pooled(d)}</tr>`).join('')}</tbody></table></div>
      <p class="sub">Pool-level: when a pump.fun token graduates, its trading moves from the curve pool to a PumpSwap pool, so curve pools die faster than the tokens on them. Launchpads with no pools in a window (Boop.fun, Heaven) are left out.</p>`;
  } else $('#mega').innerHTML = '';
}

function spark(ohlcv) {
  if (!ohlcv || ohlcv.length < 2) return '<span class="mono">–</span>';
  const W = 130, H = 34, c = ohlcv.map((k) => k[1]).filter((v) => v > 0);
  if (c.length < 2) return '<span class="mono">–</span>';
  const lo = Math.min(...c), hi = Math.max(...c);
  const y = (v) => H - 3 - ((Math.log(v) - Math.log(lo)) / ((Math.log(hi) - Math.log(lo)) || 1)) * (H - 6);
  const pts = c.map((v, i) => `${((i / (c.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = c[c.length - 1] >= c[0];
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><polyline points="${pts}" fill="none" stroke="${up ? '#14f195' : '#ff5c7a'}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function renderLeader(L) {
  if (!L.length) { $('#leaderTable').innerHTML = '<tr><td class="sub">No launch older than a day had any trade in the past 24 hours.</td></tr>'; return; }
  const now = parseTime(state.snap.status_checked_at || state.snap.generated_at);
  $('#leaderTable').innerHTML = `<thead><tr><th>#</th><th>Token</th><th class="num">Age</th><th>Venue</th><th class="num">Liquidity</th><th class="num">24h volume</th><th class="num">24h trades</th><th class="num">24h</th><th>7d price</th></tr></thead><tbody>
  ${L.map((r, i) => `<tr><td class="mono">${i + 1}</td>
    <td><a class="tok" href="${gtPool(r.pool)}" target="_blank" rel="noopener">${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph'}))">` : '<span class="ph"></span>'}<span><div class="sym">${esc(r.symbol || '?')}</div><div class="nm">${esc(r.name || '')}</div></span></a></td>
    <td class="num">${ageLabel((now - parseTime(r.created_at)) / 3.6e6)}</td>
    <td>${esc(dexLabel(r.dex))}${r.graduated ? ' <span class="tag thriving">grad</span>' : ''} ${r.alive === false ? '<span class="tag quiet">fading</span>' : '<span class="tag alive">trading</span>'}</td>
    <td class="num">${fmtUsd(r.reserve)}</td><td class="num">${fmtUsd(r.vol_h24)}</td><td class="num">${(r.tx_h24 || 0).toLocaleString()}</td>
    <td class="num ${r.price_change_h24 >= 0 ? 'pos' : 'neg'}">${r.price_change_h24 == null ? '–' : `${r.price_change_h24 >= 0 ? '+' : ''}${r.price_change_h24.toFixed(0)}%`}</td>
    <td>${spark(r.ohlcv)}</td></tr>`).join('')}</tbody>`;
}

function renderMethod(snap, S) {
  const C = S.cohorts;
  const n = C.reduce((s, c) => s + c.n, 0);
  const births = C.flatMap((c) => [c.first_birth, c.last_birth]).filter(Boolean).map(parseTime).sort((a, b) => a - b);
  const reg = snap.registry || [];
  const busyN = S.busiest.reduce((s, g) => s + g.n, 0);
  $('#method').innerHTML = `<h2>Method &amp; coverage</h2>
  <div class="cols"><div>
    <h4>What this snapshot covers</h4>
    <ul>
      <li><b>${n.toLocaleString('en-US')}</b> pump.fun launches in <b>${C.length}</b> birth cohorts (${C.map((c) => c.label).join(', ')}), born between ${births.length ? fmtDate(births[0]) : '?'} and ${births.length ? fmtDate(births[births.length - 1]) : '?'}.</li>
      <li>Status of every token checked at ${fmtDate(parseTime(snap.status_checked_at || snap.generated_at))} via <b>${esc(SOURCE_LABELS[snap.source] || snap.source)}</b>. Tokens are grouped by their real age at that moment.</li>
      <li><b>${busyN.toLocaleString('en-US')}</b> busiest pools across ${S.busiest.length} launch venues (top by 24h transactions).</li>
      ${reg.length ? `<li><b>${reg.length}</b> brand-new pools from <code>/new_pools</code> followed and re-checked once they were at least an hour old.</li>` : ''}
      ${S.megafilter.length ? `<li><b>${S.megafilter.reduce((s, g) => s + g.n, 0).toLocaleString('en-US')}</b> pools in megafilter birth cohorts across ${new Set(S.megafilter.map((g) => g.dex)).size} launchpads (1h to 30d).</li>` : '<li>Per-launchpad megafilter cohorts run when an Analyst-plan key is configured (not in this snapshot).</li>'}
    </ul>
    <h4>Definitions</h4>
    <ul>
      <li><b>Still trading</b>: at least ${THRESHOLDS.alive.tx_h1} trade across the token's pools in the last hour.</li>
      <li><b>Any trade in 24h</b>: at least one trade in the past 24 hours (for cohorts under a day old this includes launch trading).</li>
      <li><b>Thriving</b>: still trading, plus $${THRESHOLDS.thriving.reserve.toLocaleString()}+ pool liquidity and $${THRESHOLDS.thriving.vol_h24.toLocaleString()}+ 24h volume.</li>
      <li><b>Graduated</b>: the token has a pool on an AMM (e.g. PumpSwap, Raydium, Meteora) and not only its bonding curve.</li>
      <li><b>Flatlined</b>: zero trades in 24h, or no pool indexed at all.</li>
    </ul></div><div>
    <h4>How tokens are picked (no survivorship bias)</h4>
    <p>Cohorts come straight from Solana mainnet: we find the block from N hours ago, then read the signature history of the pump.fun mint authority <code>TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM</code> just before it. Every row is a real launch picked by birth time only, then looked up on Coingecko.</p>
    <h4>Coingecko endpoints</h4>
    <ul>
      <li><code>/onchain/networks/solana/tokens/multi/{addresses}?include=top_pools</code></li>
      <li><code>/onchain/networks/solana/dexes/{dex}/pools?sort=h24_tx_count_desc</code></li>
      <li><code>/onchain/networks/solana/new_pools</code> + <code>/pools/multi/{addresses}</code></li>
      <li><code>/onchain/networks/solana/pools/{address}/ohlcv/hour</code></li>
      <li><code>/onchain/networks/solana/tokens/{address}?include=top_pools</code> (Check a token)</li>
      <li><code>/onchain/pools/megafilter</code> (Analyst plan)</li>
    </ul>
    <h4>Caveats</h4>
    <p>Each cohort is measured once, at the check time above (cross-sectional), so neighbouring cohorts were born on different days. Small samples carry wide intervals, shown on the chart. Pool liquidity on bonding curves includes virtual reserves. The launchpad matrix is pool-level: a graduated token's curve pool goes quiet while it keeps trading on PumpSwap.</p>
  </div></div>
  <div class="attrib small">On-chain data powered by <a href="${ATTR.gt}" target="_blank" rel="noopener">GeckoTerminal</a> · Powered by <a href="${ATTR.cg}" target="_blank" rel="noopener">Coingecko API</a></div>`;
}

// ------------------------------------------------------------- check token
function renderExamples() {
  const out = $('#checkOut');
  if (out.dataset.used) return;
  const all = (state.snap.pump_cohorts || []).flatMap((c) => c.tokens);
  const alive = all.filter((t) => t.status?.alive && (Date.now() - parseTime(t.created_at)) > 864e5).slice(0, 2);
  const dead = all.filter((t) => t.status?.flatlined && (Date.now() - parseTime(t.created_at)) > 864e5).slice(0, 1);
  const ex = [...alive, ...dead];
  out.innerHTML = ex.length ? `<p class="sub" style="margin-bottom:8px">Try one from the sample:</p><div class="examples">${ex.map((t) => `<button class="chip" data-mint="${t.mint}">${esc(t.symbol || t.mint.slice(0, 6))} · ${t.mint.slice(0, 4)}…${t.mint.slice(-4)}</button>`).join('')}</div>` : '';
  out.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { $('#mintInput').value = b.dataset.mint; checkToken(b.dataset.mint); }));
}

function renderOdds() {
  const C = state.stats.cohorts;
  const odds = (k, n) => (!k ? `0 of ${n}` : n / k < 2 ? `${Math.round((10 * k) / n)} in 10` : `1 in ${Math.round(n / k)}`);
  $('#odds').innerHTML = `<div class="subhead" style="margin-top:4px">Odds at a glance</div><p class="sub">Chance that a pump.fun launch is still trading at each age.</p>
    <div class="odds">${C.map((c) => `<div><span>${c.label}</span><b>${odds(c.alive, c.n)}</b><i style="width:${Math.max(c.alive ? 3 : 0, 100 * c.alive_pct / Math.max(...C.map((x) => x.alive_pct), 0.01))}%"></i></div>`).join('')}</div>`;
}

async function checkToken(mint) {
  const out = $('#checkOut');
  out.dataset.used = '1';
  mint = mint.trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) { out.innerHTML = '<p class="sub">That does not look like a Solana address.</p>'; return; }
  out.innerHTML = '<p class="sub">Reading pools from Coingecko…</p>';
  try {
    const j = await api(`/networks/solana/tokens/${mint}?include=top_pools`);
    if (!j?.data) { out.innerHTML = '<p class="sub">No pools found for this token. On our definition it has flatlined (or never traded).</p>'; return; }
    const pools = (j.included || []).filter((x) => x.type === 'pool').map(slimPool);
    const st = tokenStatus(pools);
    const ta = j.data.attributes || {};
    // A just-migrated token can show $0 on every pool for a while; fall back to the token-level total.
    if (!st.reserve && Number(ta.total_reserve_in_usd) > 0) st.reserve = Number(ta.total_reserve_in_usd);
    if (ta.launchpad_details?.completed) st.graduated = true;
    const born = Math.min(...pools.map((p) => parseTime(p.created_at)).filter(Boolean));
    const ageH = (Date.now() - born) / 3.6e6;
    const C = state.stats.cohorts;
    const cur = C.reduce((a, c) => (Math.abs(Math.log(c.age_h / Math.max(ageH, 0.5))) < Math.abs(Math.log(a.age_h / Math.max(ageH, 0.5))) ? c : a), C[0]);
    const next = C[C.indexOf(cur) + 1];
    const tag = st.thriving ? '<span class="tag thriving">thriving</span>' : st.alive ? '<span class="tag alive">still trading</span>' : st.flatlined ? '<span class="tag dead">flatlined</span>' : '<span class="tag quiet">quiet</span>';
    let p = `Tokens about ${ageLabel(Math.max(1, ageH))} old: ${fmtPct(cur.alive_pct, 1)} are still trading in our sample (n=${cur.n}).`;
    if (st.alive && next && cur.alive_pct > 0) {
      const r = Math.min(1, next.alive_pct / cur.alive_pct);
      const share = r === 0 ? 'none in our sample' : r < 0.005 ? 'almost none (under 1%)' : `roughly ${fmtPct(r)}`;
      p += ` Of those, ${share} ${r === 0 ? 'is' : 'are'} still going at ${next.label} (cross-sectional estimate).`;
    }
    if (ageH > 720) p = `This token is older than our oldest cohort (30d). Only ${fmtPct(C[C.length - 1].alive_pct, 1)} of 30-day-old launches still trade, so it is already in the long tail of survivors.`;
    out.innerHTML = `<div class="verdict"><div class="v-title">${esc(j.data.attributes.symbol || '')} ${tag}</div>
      <div class="v-stats"><div><b>${ageLabel(Math.max(1, ageH))}</b><span>age (oldest pool)</span></div><div><b>${st.tx_m30}</b><span>trades, last 30m</span></div><div><b>${fmtUsd(st.vol_h24)}</b><span>24h volume</span></div>
      <div><b>${fmtUsd(st.reserve)}</b><span>best pool liquidity</span></div><div><b>${st.graduated ? 'yes' : 'no'}</b><span>graduated</span></div><div><b>${pools.length}</b><span>pools</span></div></div>
      <p>${esc(p)}</p></div>`;
  } catch (e) { out.innerHTML = `<p class="sub">Could not read this token: ${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------ live refresh
async function refreshLive() {
  const btn = $('#refreshBtn');
  btn.disabled = true;
  try {
    const snap = state.snap;
    const all = snap.pump_cohorts.flatMap((c) => c.tokens);
    const byMint = new Map(all.map((t) => [t.mint, t]));
    const mints = [...byMint.keys()];
    for (let i = 0; i < mints.length; i += 30) {
      btn.textContent = `Refreshing ${Math.min(100, Math.round((100 * i) / mints.length))}%`;
      const batch = mints.slice(i, i + 30);
      const j = await api(`/networks/solana/tokens/multi/${batch.join(',')}?include=top_pools`);
      const pools = new Map((j?.included || []).filter((x) => x.type === 'pool').map((p) => [p.id, slimPool(p)]));
      const seen = new Set();
      for (const t of j?.data || []) {
        const rec = byMint.get(t.attributes.address); if (!rec) continue;
        seen.add(rec.mint);
        rec.pools = (t.relationships?.top_pools?.data || []).map((r) => pools.get(r.id)).filter(Boolean);
        rec.status = tokenStatus(rec.pools);
      }
      for (const m of batch) if (!seen.has(m)) { const r = byMint.get(m); r.pools = []; r.status = tokenStatus([]); }
    }
    snap.status_checked_at = new Date().toISOString();
    state.live = true;
    render();
    toast(`Updated ${mints.length} tokens from ${apiConfig().label}. Cohorts are now ${ageLabel((Date.now() - parseTime(snap.cohorts_sampled_at)) / 3.6e6)} older than when sampled.`, 6000);
  } catch (e) { toast(`Live refresh failed: ${e.message}`); }
  btn.disabled = false; btn.textContent = 'Refresh live';
}

// --------------------------------------------------------------- settings
function initSettings() {
  const dlg = $('#settings');
  $('#settingsBtn').addEventListener('click', () => {
    $('#keyInput').value = localStorage.getItem('cg_key') || '';
    $('#planSel').value = localStorage.getItem('cg_plan') || 'pro';
    dlg.showModal();
  });
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'save') {
      localStorage.setItem('cg_key', $('#keyInput').value.trim());
      localStorage.setItem('cg_plan', $('#planSel').value);
      toast(`Using ${apiConfig().label}`);
    } else if (dlg.returnValue === 'clear') {
      localStorage.removeItem('cg_key');
      toast('Key cleared. Using the public GeckoTerminal API.');
    }
    if (state.snap) $('#sourcePill').textContent = state.live ? `live · ${apiConfig().label}` : `snapshot · ${state.snap.source}`;
  });
}

async function main() {
  initSettings();
  $('#refreshBtn').addEventListener('click', refreshLive);
  document.querySelectorAll('#curveToggle button').forEach((b) => b.addEventListener('click', () => { state.curveMode = b.dataset.mode; renderCurve(state.stats.cohorts); }));
  $('#checkForm').addEventListener('submit', (e) => { e.preventDefault(); checkToken($('#mintInput').value); });
  try {
    const r = await fetch(`data/snapshot.json?v=${Date.now()}`);
    state.snap = await r.json();
    render();
    if (new URLSearchParams(location.search).get('check')) { const m = new URLSearchParams(location.search).get('check'); $('#mintInput').value = m; checkToken(m); }
  } catch (e) {
    $('#headline').textContent = 'No snapshot yet. Run `npm run fetch` to build web/data/snapshot.json.';
  }
}
main();
