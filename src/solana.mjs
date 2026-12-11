// Solana layer. Reads on-chain token facts from Jupiter's token API (pool
// liquidity, holders, mint/freeze authority, holder trend) and builds unsigned
// transactions the user signs in their own wallet. The agent holds no key and
// never sends a transaction.
import web3 from '@solana/web3.js';
const { PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL, createTransferInstruction, getAssociatedTokenAddress } = web3;

const JUP = 'https://lite-api.jup.ag';
const RPCS = (process.env.SOLANA_RPC ? [process.env.SOLANA_RPC] : [
  'https://api.mainnet.solana.com',
  'https://api.mainnet-beta.solana.com',
]);
export const rpcEndpoints = RPCS;

const cache = new Map();
const TTL = 120000;

async function jupGet(path) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) return hit.value;
  const res = await fetch(JUP + path, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Jupiter ${res.status} on ${path}`);
  const value = await res.json();
  cache.set(path, { at: Date.now(), value });
  return value;
}

// On-chain facts for one mint, straight from Jupiter's indexed Solana data.
export async function onchainFacts(mint) {
  try {
    const rows = await jupGet(`/tokens/v2/search?query=${mint}`);
    const t = Array.isArray(rows) ? rows.find((r) => r.id === mint) : null;
    if (!t) return { ok: false, error: 'mint not indexed by Jupiter' };
    return {
      ok: true,
      holderCount: t.holderCount ?? null,
      liquidityUsd: t.liquidity ?? null,
      topHoldersShare: t.audit?.topHoldersPercentage != null ? t.audit.topHoldersPercentage / 100 : null,
      mintAuthorityDisabled: t.audit?.mintAuthorityDisabled ?? null,
      freezeAuthorityDisabled: t.audit?.freezeAuthorityDisabled ?? null,
      holderChange24h: t.stats24h?.holderChange ?? null,
      priceChange24hOnchain: t.stats24h?.priceChange ?? null,
      organicScore: t.organicScore ?? null,
      verified: t.isVerified ?? null,
      at: new Date().toISOString(),
      endpoint: `jupiter tokens/v2/search (solana mainnet, price block ${t.priceBlockId ?? 'n/a'})`,
    };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 140) };
  }
}

async function rpcCall(method, params) {
  let lastErr;
  for (const url of RPCS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(12000),
        });
        const text = await res.text();
        if (!text) throw new Error('empty response from ' + url);
        const json = JSON.parse(text);
        if (json.error) throw new Error(`${json.error.code}: ${json.error.message}`);
        return json.result;
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }
  throw lastErr;
}

// Unsigned transfer: SOL when mint is empty, otherwise an SPL token transfer.
export async function buildTransfer({ from, to, mint, amount }) {
  const fromPk = new PublicKey(from);
  const toPk = new PublicKey(to);
  const { value } = await rpcCall('getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const tx = new Transaction();
  tx.recentBlockhash = value.blockhash;
  tx.feePayer = fromPk;
  if (!mint) {
    tx.add(SystemProgram.transfer({ fromPubkey: fromPk, toPubkey: toPk, lamports: Math.round(Number(amount) * LAMPORTS_PER_SOL) }));
  } else {
    const mintPk = new PublicKey(mint);
    const source = await getAssociatedTokenAddress(mintPk, fromPk);
    const dest = await getAssociatedTokenAddress(mintPk, toPk);
    const supply = await rpcCall('getTokenSupply', [mint]);
    const raw = BigInt(Math.round(Number(amount) * 10 ** supply.value.decimals));
    tx.add(createTransferInstruction(source, dest, fromPk, raw));
  }
  return tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');
}
