// SolWatch policy. One file, used by the browser dashboard, the CLI agent and the tests,
// so the score a judge sees in the page is the score the agent writes to its digest.
const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
const pct = (n) => `${(n * 100).toFixed(2)}%`;
const sig = (id, label, points, detail, evidence) => ({ id, label, points, detail, evidence });

export const THRESHOLDS = {
  depegHard: 0.5, depegSoft: 0.15,
  drop24hHard: -8, drop24hSoft: -4,
  drop7dHard: -15, drop7dSoft: -8,
  topHoldersHard: 0.6, topHoldersSoft: 0.4,
  liquidityHard: 250000, liquiditySoft: 1000000,
  holderExit: -0.01,
  act: 50, watch: 25,
};

export function scoreToken(t) {
  const s = [];
  const f = t.facts || {};
  const T = THRESHOLDS;

  if (t.role === 'stable' && typeof t.price === 'number') {
    const dev = Math.abs(t.price - 1) * 100;
    if (dev > T.depegHard) s.push(sig('depeg', 'Stablecoin off peg', 40, `$${t.price} is ${dev.toFixed(2)}% from $1.00`, { field: 'price', value: t.price, endpoint: t.endpoint }));
    else if (dev > T.depegSoft) s.push(sig('depeg', 'Slight peg drift', 15, `$${t.price} is ${dev.toFixed(2)}% from $1.00`, { field: 'price', value: t.price, endpoint: t.endpoint }));
  }
  if (typeof t.change24h === 'number') {
    if (t.change24h <= T.drop24hHard) s.push(sig('drawdown24h', '24h drawdown', 30, `${t.change24h.toFixed(2)}% in 24h`, { field: 'change24h', value: t.change24h, threshold: T.drop24hHard, endpoint: t.endpoint }));
    else if (t.change24h <= T.drop24hSoft) s.push(sig('drawdown24h', '24h pullback', 15, `${t.change24h.toFixed(2)}% in 24h`, { field: 'change24h', value: t.change24h, threshold: T.drop24hSoft, endpoint: t.endpoint }));
  }
  if (typeof t.change7d === 'number') {
    if (t.change7d <= T.drop7dHard) s.push(sig('momentum7d', 'Week down hard', 20, `${t.change7d.toFixed(2)}% over 7d`, { field: 'change7d', value: t.change7d, threshold: T.drop7dHard, endpoint: t.endpoint }));
    else if (t.change7d <= T.drop7dSoft) s.push(sig('momentum7d', 'Week drifting down', 10, `${t.change7d.toFixed(2)}% over 7d`, { field: 'change7d', value: t.change7d, threshold: T.drop7dSoft, endpoint: t.endpoint }));
  }
  if (f.ok) {
    if (f.mintAuthorityDisabled === false) s.push(sig('mintAuthority', 'Mint authority still live', 30, 'The deployer can mint new supply at will', { field: 'audit.mintAuthorityDisabled', value: false, endpoint: f.endpoint }));
    if (f.freezeAuthorityDisabled === false) s.push(sig('freezeAuthority', 'Freeze authority still live', 12, 'The deployer can freeze holder accounts', { field: 'audit.freezeAuthorityDisabled', value: false, endpoint: f.endpoint }));
    if (typeof f.topHoldersShare === 'number') {
      if (f.topHoldersShare > T.topHoldersHard) s.push(sig('concentration', 'Concentrated holders', 25, `Top holders own ${pct(f.topHoldersShare)} of supply`, { field: 'audit.topHoldersPercentage', value: f.topHoldersShare, threshold: T.topHoldersHard, endpoint: f.endpoint }));
      else if (f.topHoldersShare > T.topHoldersSoft) s.push(sig('concentration', 'Moderately concentrated', 12, `Top holders own ${pct(f.topHoldersShare)} of supply`, { field: 'audit.topHoldersPercentage', value: f.topHoldersShare, threshold: T.topHoldersSoft, endpoint: f.endpoint }));
    }
    if (typeof f.liquidityUsd === 'number') {
      if (f.liquidityUsd < T.liquidityHard) s.push(sig('liquidity', 'Very thin pool depth', 25, `$${Math.round(f.liquidityUsd).toLocaleString('en-US')} of on-chain liquidity`, { field: 'liquidity', value: f.liquidityUsd, threshold: T.liquidityHard, endpoint: f.endpoint }));
      else if (f.liquidityUsd < T.liquiditySoft) s.push(sig('liquidity', 'Thin pool depth', 12, `$${Math.round(f.liquidityUsd).toLocaleString('en-US')} of on-chain liquidity`, { field: 'liquidity', value: f.liquidityUsd, threshold: T.liquiditySoft, endpoint: f.endpoint }));
    }
    if (typeof f.holderChange24h === 'number' && f.holderChange24h < T.holderExit) {
      s.push(sig('holdersLeaving', 'Holders leaving', 10, `${pct(f.holderChange24h)} holders in 24h`, { field: 'stats24h.holderChange', value: f.holderChange24h, threshold: T.holderExit, endpoint: f.endpoint }));
    }
  }
  const score = clamp(s.reduce((a, x) => a + x.points, 0));
  return { signals: s.sort((a, b) => b.points - a.points), score, verdict: score >= THRESHOLDS.act ? 'act' : score >= THRESHOLDS.watch ? 'watch' : 'ok' };
}

// "Why did it move": plain reading of the same numbers, no extra claims.
export function movement(t) {
  const bits = [];
  if (typeof t.change1h === 'number' && Math.abs(t.change1h) >= 2) bits.push(`${t.change1h > 0 ? 'up' : 'down'} ${Math.abs(t.change1h).toFixed(2)}% in the last hour`);
  if (typeof t.change24h === 'number') bits.push(`${t.change24h > 0 ? 'up' : 'down'} ${Math.abs(t.change24h).toFixed(2)}% over 24h`);
  if (typeof t.change7d === 'number') bits.push(`${t.change7d > 0 ? 'up' : 'down'} ${Math.abs(t.change7d).toFixed(2)}% over 7d`);
  if (!bits.length) return 'No usable move data on this run.';
  const ctx = [];
  if (typeof t.volume24h === 'number' && typeof t.mcap === 'number' && t.mcap > 0) ctx.push(`turnover is ${(t.volume24h / t.mcap * 100).toFixed(2)}% of market cap`);
  if (typeof t.low24h === 'number' && typeof t.high24h === 'number' && typeof t.price === 'number' && t.high24h > t.low24h) {
    const pos = Math.max(0, Math.min(100, ((t.price - t.low24h) / (t.high24h - t.low24h)) * 100));
    ctx.push(`price sits ${pos.toFixed(0)}% up its 24h range`);
  }
  return `It is ${bits.join(', ')}${ctx.length ? '; ' + ctx.join(' and ') : ''}.`;
}
