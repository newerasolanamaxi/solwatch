// The agent: reads CoinGecko market data and Solana on-chain facts, scores every
// watchlist token against a stated policy, and writes a brief that cites the
// exact number and source behind each finding.
import { markets, attribution } from './coingecko.mjs';
import { onchainFacts } from './solana.mjs';
import { buildBrief } from './brief.mjs';
import { readFile } from 'node:fs/promises';

// The scheduled job writes a Solana RPC snapshot. When it is present, its authority,
// supply and holder numbers win over the indexer's, because they come from the chain.
async function loadSnapshot() {
  try {
    return JSON.parse(await readFile(new URL('../data/onchain.json', import.meta.url), 'utf8'));
  } catch {
    return null;
  }
}

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
const pct = (n) => `${(n * 100).toFixed(2)}%`;
const sig = (id, label, points, detail, evidence) => ({ id, label, points, detail, evidence });

export function scoreToken(t) {
  const s = [];
  const f = t.facts || {};

  if (t.role === 'stable' && typeof t.price === 'number') {
    const dev = Math.abs(t.price - 1) * 100;
    if (dev > 0.5) s.push(sig('depeg', 'Stablecoin off peg', 40, `$${t.price} is ${dev.toFixed(2)}% from $1.00`, { field: 'price', value: t.price, endpoint: t.endpoint }));
    else if (dev > 0.15) s.push(sig('depeg', 'Slight peg drift', 15, `$${t.price} is ${dev.toFixed(2)}% from $1.00`, { field: 'price', value: t.price, endpoint: t.endpoint }));
  }
  if (typeof t.change24h === 'number') {
    if (t.change24h <= -8) s.push(sig('drawdown24h', '24h drawdown', 30, `${t.change24h.toFixed(2)}% in 24h`, { field: 'change24h', value: t.change24h, threshold: -8, endpoint: t.endpoint }));
    else if (t.change24h <= -4) s.push(sig('drawdown24h', '24h pullback', 15, `${t.change24h.toFixed(2)}% in 24h`, { field: 'change24h', value: t.change24h, threshold: -4, endpoint: t.endpoint }));
  }
  if (typeof t.change7d === 'number') {
    if (t.change7d <= -15) s.push(sig('momentum7d', 'Week down hard', 20, `${t.change7d.toFixed(2)}% over 7d`, { field: 'change7d', value: t.change7d, threshold: -15, endpoint: t.endpoint }));
    else if (t.change7d <= -8) s.push(sig('momentum7d', 'Week drifting down', 10, `${t.change7d.toFixed(2)}% over 7d`, { field: 'change7d', value: t.change7d, threshold: -8, endpoint: t.endpoint }));
  }
  if (f.ok) {
    if (f.mintAuthorityDisabled === false) s.push(sig('mintAuthority', 'Mint authority still live', 30, 'The deployer can mint new supply at will', { field: 'audit.mintAuthorityDisabled', value: false, endpoint: f.endpoint }));
    if (f.freezeAuthorityDisabled === false) s.push(sig('freezeAuthority', 'Freeze authority still live', 12, 'The deployer can freeze holder accounts', { field: 'audit.freezeAuthorityDisabled', value: false, endpoint: f.endpoint }));
    if (typeof f.topHoldersShare === 'number') {
      if (f.topHoldersShare > 0.6) s.push(sig('concentration', 'Concentrated holders', 25, `Top holders own ${pct(f.topHoldersShare)} of supply`, { field: 'audit.topHoldersPercentage', value: f.topHoldersShare, threshold: 0.6, endpoint: f.endpoint }));
      else if (f.topHoldersShare > 0.4) s.push(sig('concentration', 'Moderately concentrated', 12, `Top holders own ${pct(f.topHoldersShare)} of supply`, { field: 'audit.topHoldersPercentage', value: f.topHoldersShare, threshold: 0.4, endpoint: f.endpoint }));
    }
    if (typeof f.liquidityUsd === 'number') {
      if (f.liquidityUsd < 250000) s.push(sig('liquidity', 'Very thin pool depth', 25, `$${Math.round(f.liquidityUsd).toLocaleString('en-US')} of on-chain liquidity`, { field: 'liquidity', value: f.liquidityUsd, threshold: 250000, endpoint: f.endpoint }));
      else if (f.liquidityUsd < 1000000) s.push(sig('liquidity', 'Thin pool depth', 12, `$${Math.round(f.liquidityUsd).toLocaleString('en-US')} of on-chain liquidity`, { field: 'liquidity', value: f.liquidityUsd, threshold: 1000000, endpoint: f.endpoint }));
    }
    if (typeof f.holderChange24h === 'number' && f.holderChange24h < -0.01) {
      s.push(sig('holdersLeaving', 'Holders leaving', 10, `${pct(f.holderChange24h)} holders in 24h`, { field: 'stats24h.holderChange', value: f.holderChange24h, threshold: -0.01, endpoint: f.endpoint }));
    }
  }
  const score = clamp(s.reduce((a, x) => a + x.points, 0));
  return { signals: s.sort((a, b) => b.points - a.points), score, verdict: score >= 50 ? 'act' : score >= 25 ? 'watch' : 'ok' };
}

function actionFor(t, scored) {
  if (scored.verdict === 'ok') return null;
  const worst = scored.signals[0];
  return {
    token: t.symbol,
    mint: t.mint,
    why: worst ? `${worst.label}: ${worst.detail}` : 'risk score above policy',
    proposal: `Reduce ${t.symbol} exposure. SolWatch can build an unsigned transfer of ${t.symbol} to an address you choose; you sign it in your own wallet, and the agent never signs or sends.`,
    signable: true,
  };
}

export async function runAgent(watchlist) {
  const startedAt = new Date().toISOString();
  const rows = await markets(watchlist.map((w) => w.coingeckoId).filter(Boolean));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const snapshot = await loadSnapshot();
  const tokens = [];
  for (const w of watchlist) {
    const m = byId.get(w.coingeckoId) || {};
    const facts = w.mint ? await onchainFacts(w.mint) : { ok: false, error: 'no mint' };
    const chain = snapshot?.tokens?.[w.mint];
    if (chain?.ok) {
      facts.mintAuthorityDisabled = chain.mintAuthority === null;
      facts.freezeAuthorityDisabled = chain.freezeAuthority === null;
      if (typeof chain.top10Share === 'number') facts.topHoldersShare = chain.top10Share;
      facts.supply = chain.supply;
      facts.chainEndpoint = chain.endpoint;
      facts.chainFetchedAt = snapshot.fetchedAt;
      if (!facts.endpoint) facts.endpoint = chain.endpoint;
      facts.ok = true;
    }
    const t = {
      symbol: w.symbol, name: w.name, mint: w.mint, role: w.role, coingeckoId: w.coingeckoId,
      price: m.price ?? null, mcap: m.mcap ?? null, volume24h: m.volume24h ?? null,
      change1h: m.change1h ?? null, change24h: m.change24h ?? null, change7d: m.change7d ?? null,
      change30d: m.change30d ?? null, high24h: m.high24h ?? null, low24h: m.low24h ?? null,
      endpoint: m.endpoint || 'coingecko /coins/markets', facts,
    };
    Object.assign(t, scoreToken(t));
    t.action = actionFor(t, t);
    tokens.push(t);
  }
  tokens.sort((a, b) => b.score - a.score);
  const findings = tokens.filter((t) => t.verdict !== 'ok');
  return {
    startedAt, finishedAt: new Date().toISOString(), attribution,
    sources: [
      'CoinGecko /coins/markets: price, market cap, 24h volume, 1h/24h/7d/30d change',
      'Jupiter token API on Solana mainnet: pool liquidity, holder count, top-holder share, mint and freeze authority, 24h holder change',
    ],
    tokens, findings, brief: buildBrief(tokens, findings, startedAt),
  };
}
