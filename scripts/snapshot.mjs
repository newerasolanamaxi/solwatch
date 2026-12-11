// Reads Solana mainnet directly over JSON-RPC for the facts a price API cannot give you:
// who can still mint, who can still freeze, and how much of supply the ten largest
// accounts hold. Writes data/onchain.json. Run by the scheduled job; safe to run by hand.
import { readFile, writeFile } from 'node:fs/promises';

const RPC = process.env.SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
const OUT = new URL('../data/onchain.json', import.meta.url);

let id = 0;
async function rpc(method, params, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
      });
      if (r.status === 429) throw new Error('rate limited');
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'rpc error');
      return j.result;
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise((res) => setTimeout(res, 800 * (i + 1)));
    }
  }
}

async function facts(mint) {
  const endpoint = `POST ${RPC} getAccountInfo+getTokenLargestAccounts ${mint}`;
  try {
    const info = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed' }]);
    const parsed = info?.value?.data?.parsed?.info;
    if (!parsed) return { ok: false, error: 'not a parsed mint', endpoint };
    const supply = Number(parsed.supply) / 10 ** parsed.decimals;
    let top10 = null;
    try {
      const largest = await rpc('getTokenLargestAccounts', [mint]);
      const vals = (largest?.value || []).map((a) => Number(a.amount) / 10 ** parsed.decimals);
      if (vals.length) top10 = vals.slice(0, 10).reduce((a, b) => a + b, 0) / supply;
    } catch { /* largest accounts can fail on very large holder sets */ }
    return {
      ok: true,
      endpoint,
      mintAuthority: parsed.mintAuthority ?? null,
      freezeAuthority: parsed.freezeAuthority ?? null,
      supply,
      decimals: parsed.decimals,
      top10Share: top10,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e), endpoint };
  }
}

const wl = JSON.parse(await readFile(new URL('../data/watchlist.json', import.meta.url), 'utf8'));
const slot = await rpc('getSlot', []).catch(() => null);
const tokens = {};
for (const t of wl.tokens) {
  if (!t.mint) continue;
  tokens[t.mint] = await facts(t.mint);
  await new Promise((r) => setTimeout(r, 250));
}
const out = { fetchedAt: new Date().toISOString(), rpc: RPC, slot, tokens };
const body = JSON.stringify(out, null, 2) + '\n';
await writeFile(OUT, body);
// The dashboard is served from /docs, so it needs its own copy of the snapshot.
await writeFile(new URL('../docs/onchain.json', import.meta.url), body);
const ok = Object.values(tokens).filter((t) => t.ok).length;
console.log(`onchain snapshot: ${ok}/${Object.keys(tokens).length} mints read, slot ${slot}`);
