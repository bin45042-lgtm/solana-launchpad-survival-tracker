// Unbiased launch-cohort sampling straight from Solana mainnet.
//
// Every pump.fun token is created by a transaction that the pump.fun mint
// authority (TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM) takes part in. So the
// signature history of that one account is the launch log of pump.fun. To
// sample "tokens born N hours ago" we:
//   1. find the slot whose blockTime is N hours ago (secant search on getBlockTime),
//   2. take any signature from that block as a cursor,
//   3. call getSignaturesForAddress(mintAuthority, {before: cursor, limit})
//      -> the launches that happened right before that moment,
//   4. getTransaction for each to read the new mint address.
// This picks tokens by birth time only, never by how well they did, which is
// what removes survivorship bias from the study.

export const PUMP_MINT_AUTHORITY = 'TSLvdd1pWpHVjahSpsvCXUbgwsL3JAcvokwaKt1eokM';
const QUOTE_MINTS = new Set([
  'So11111111111111111111111111111111111111112', // wSOL
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', // USDT
  'USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB', // USD1
  'pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn', // PUMP
]);

async function blockTimeNear(rpc, slot) {
  for (let k = 0; k < 40; k++) {
    try {
      const t = await rpc.call('getBlockTime', [slot + k]);
      if (t) return { slot: slot + k, time: t };
    } catch (e) { /* skipped slot */ }
  }
  throw new Error('no block near slot ' + slot);
}

export async function slotAtTime(rpc, targetSec, ref) {
  // ref: {slot, time} of a recent block
  let guess = { ...ref };
  let rate = 0.4; // seconds per slot, refined as we go
  for (let i = 0; i < 6; i++) {
    const dt = guess.time - targetSec;
    if (Math.abs(dt) <= 20) break;
    const next = Math.max(1, Math.round(guess.slot - dt / rate));
    const b = await blockTimeNear(rpc, next);
    if (b.slot !== guess.slot && b.time !== guess.time) {
      const r = (guess.time - b.time) / (guess.slot - b.slot);
      if (r > 0.2 && r < 0.8) rate = r;
    }
    guess = b;
  }
  return guess;
}

// The launched mint is the one initialised in this transaction with the
// pump.fun mint authority. (Quote assets are no longer always SOL/USDC, so a
// balance-based guess can pick the quote token instead.)
function mintFromParsed(tx) {
  const ixs = [...(tx?.transaction?.message?.instructions || []), ...((tx?.meta?.innerInstructions || []).flatMap((g) => g.instructions || []))];
  for (const ix of ixs) {
    const p = ix.parsed;
    if (p && typeof p === 'object' && /^initializeMint/.test(p.type || '') && p.info?.mint) {
      if (!p.info.mintAuthority || p.info.mintAuthority === PUMP_MINT_AUTHORITY) return p.info.mint;
    }
  }
  return null;
}

function mintFromTx(tx) {
  const parsed = mintFromParsed(tx);
  if (parsed) return parsed;
  const post = tx?.meta?.postTokenBalances || [];
  const pre = new Set((tx?.meta?.preTokenBalances || []).map((b) => b.mint));
  const mints = [...new Set(post.map((b) => b.mint))].filter((m) => !QUOTE_MINTS.has(m));
  const fresh = mints.filter((m) => !pre.has(m));
  const pick = (arr) => arr.find((m) => m.endsWith('pump')) || arr[0];
  return pick(fresh) || pick(mints) || null;
}

function isCreate(tx) {
  const logs = tx?.meta?.logMessages || [];
  return logs.some((l) => /Instruction: Create(V2)?$/.test(l) || /Instruction: CreateCoin/.test(l));
}

export async function samplePumpCohort(rpc, { ageHours, perAnchor = 12, anchors = [0.94, 0.98, 1.02, 1.06], ref, log = () => {} }) {
  const nowSec = ref.time;
  const tokens = [];
  const seen = new Set();
  for (const f of anchors) {
    const target = Math.round(nowSec - ageHours * 3600 * f);
    let at;
    try { at = await slotAtTime(rpc, target, ref); } catch (e) { log(`  anchor ${f}: ${e.message}`); continue; }
    let block;
    for (let k = 0; k < 10 && !block; k++) {
      try {
        block = await rpc.call('getBlock', [at.slot + k, { transactionDetails: 'signatures', rewards: false, maxSupportedTransactionVersion: 1 }]);
      } catch (e) { /* skipped */ }
    }
    if (!block?.signatures?.length) { log(`  anchor ${f}: no block`); continue; }
    const sigs = await rpc.call('getSignaturesForAddress', [PUMP_MINT_AUTHORITY, { before: block.signatures[0], limit: perAnchor + 4 }]);
    let got = 0;
    for (const s of sigs) {
      if (got >= perAnchor) break;
      if (s.err) continue;
      let tx;
      try {
        tx = await rpc.call('getTransaction', [s.signature, { maxSupportedTransactionVersion: 1, encoding: 'jsonParsed' }]);
      } catch (e) { continue; }
      if (!tx || !isCreate(tx)) continue;
      const mint = mintFromTx(tx);
      if (!mint || seen.has(mint)) continue;
      seen.add(mint);
      tokens.push({ mint, verified: true, created_at: new Date((s.blockTime || tx.blockTime) * 1000).toISOString(), slot: s.slot, signature: s.signature });
      got++;
    }
    log(`  ${ageHours}h anchor x${f}: ${got} launches near ${new Date(target * 1000).toISOString()}`);
  }
  return tokens;
}

// Re-derive the mint of already-sampled launches from their creation signature.
export async function verifyMints(rpc, tokens, log = () => {}) {
  let fixed = 0, done = 0;
  for (const t of tokens) {
    if (t.verified || !t.signature) continue;
    try {
      const tx = await rpc.call('getTransaction', [t.signature, { maxSupportedTransactionVersion: 1, encoding: 'jsonParsed' }]);
      const m = mintFromParsed(tx);
      if (m && m !== t.mint) { t.mint = m; fixed++; delete t.symbol; delete t.name; delete t.pools; delete t.status; }
      if (m) t.verified = true;
    } catch (e) { /* leave unverified */ }
    if (++done % 100 === 0) log(`  verified ${done} launches, corrected ${fixed}`);
  }
  log(`  mint verification: ${done} checked, ${fixed} corrected`);
  return fixed;
}
