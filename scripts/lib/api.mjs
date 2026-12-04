// Data-access layer: Coingecko onchain API (Pro / Demo) with a keyless
// GeckoTerminal fallback, plus a tiny Solana JSON-RPC client.
//
// All Coingecko onchain endpoints live under `/onchain/...` on
// pro-api.coingecko.com (Pro/Analyst keys) or api.coingecko.com (Demo keys).
// GeckoTerminal's public API (api.geckoterminal.com/api/v2) serves the same
// onchain data with the same paths minus the `/onchain` prefix, so one code
// path handles all three.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeCoingecko(env = process.env) {
  const key = (env.COINGECKO_API_KEY || '').trim();
  let plan = (env.COINGECKO_PLAN || '').trim().toLowerCase(); // pro | demo
  if (key && !plan) plan = 'pro';
  let base, headers, minGapMs, source;
  if (key && plan === 'demo') {
    base = env.COINGECKO_BASE_URL || 'https://api.coingecko.com/api/v3/onchain';
    headers = { 'x-cg-demo-api-key': key };
    minGapMs = 2100; // Demo: 30 calls/min
    source = 'coingecko-demo';
  } else if (key) {
    base = env.COINGECKO_BASE_URL || 'https://pro-api.coingecko.com/api/v3/onchain';
    headers = { 'x-cg-pro-api-key': key };
    minGapMs = Number(env.CG_MIN_GAP_MS || 200); // Analyst: 500 calls/min allowed; 200 ms keeps us near 300/min
    source = 'coingecko-pro';
  } else {
    base = env.GECKOTERMINAL_BASE_URL || 'https://api.geckoterminal.com/api/v2';
    headers = {};
    minGapMs = 6500; // public GeckoTerminal: be gentle
    source = 'geckoterminal-public';
  }
  let last = 0;
  let calls = 0;
  async function get(path, { tries = 8, allow404 = false } = {}) {
    for (let i = 0; i < tries; i++) {
      const wait = last + minGapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      calls++;
      let res;
      try {
        res = await fetch(base + path, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(45000) });
      } catch (e) {
        await sleep(3000 * (i + 1));
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep((source === 'geckoterminal-public' ? 12000 : 3000) * (i + 1));
        continue;
      }
      if (res.status === 404 && allow404) return null;
      const body = await res.text();
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${path}: ${body.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      return JSON.parse(body);
    }
    throw new Error(`Gave up after ${tries} tries: ${path}`);
  }
  return { get, base, source, plan: key ? plan : null, hasKey: !!key, calls: () => calls };
}

export function makeSolanaRpc(env = process.env) {
  const url = env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
  let last = 0;
  const gap = Number(env.SOLANA_RPC_GAP_MS || 260);
  async function call(method, params, { tries = 8 } = {}) {
    for (let i = 0; i < tries; i++) {
      const wait = last + gap - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      let j;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(60000),
        });
        if (res.status === 429 || res.status >= 500) { await sleep(2000 * (i + 1)); continue; }
        j = await res.json();
      } catch (e) { await sleep(2000 * (i + 1)); continue; }
      if (j.error) {
        const err = new Error(`${method}: ${j.error.message}`);
        err.code = j.error.code;
        // -32007 / -32009: slot skipped or missing; let the caller step over it
        if ([-32007, -32009, -32004].includes(j.error.code)) throw err;
        if (j.error.code === 429 || /rate/i.test(j.error.message)) { await sleep(2000 * (i + 1)); continue; }
        throw err;
      }
      return j.result;
    }
    throw new Error(`RPC gave up: ${method}`);
  }
  return { call, url };
}

// GeckoTerminal / Coingecko timestamps are ISO-8601. Be tolerant of other
// human-readable renderings too (some proxies rewrite them).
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
    const iso = `${m[1]}T${String(h).padStart(2, '0')}:${m[3]}:${m[4] || '00'}${m[6]}:${m[7]}`;
    t = Date.parse(iso);
    if (!Number.isNaN(t)) return t;
  }
  return null;
}
