// The brief. Every finding names the rule, the value it compared, the threshold that
// made it fire, and the call that returned the value. Movement is read from the same
// numbers; nothing here is a model estimate.
import { movement } from '../docs/rules.js';

const show = (v) => (typeof v === 'number'
  ? Math.abs(v) >= 100 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(Number(v.toFixed(4)))
  : String(v));

export function findingLines(t, limit = 4) {
  return t.signals.slice(0, limit).map((s) => {
    const e = s.evidence || {};
    const cmp = e.threshold != null ? ` (threshold ${e.threshold})` : '';
    return `- ${s.label}: ${s.detail}${cmp}. data point: ${e.field} = ${show(e.value)}. call: ${e.endpoint}`;
  });
}

export function buildBrief(tokens, findings, startedAt) {
  const L = [];
  L.push(`# SolWatch brief, ${new Date(startedAt).toUTCString()}`);
  L.push('');
  L.push(`${tokens.length} Solana tokens checked against policy. ${findings.length} need attention.`);
  const live = tokens.filter((t) => t.facts?.ok).length;
  L.push(`${live} of ${tokens.length} carried on-chain facts on this run (mint authority, freeze authority, top-10 holder share).`);
  if (!findings.length) {
    L.push('');
    L.push('Nothing crossed a threshold. Every token is inside its policy band.');
  }
  for (const t of findings.slice(0, 6)) {
    L.push('');
    L.push(`## ${t.symbol}, risk ${t.score}/100 (${t.verdict})`);
    L.push(`Why it moved: ${movement(t)}`);
    L.push(...findingLines(t));
    if (t.action) L.push(`- Do: ${t.action.proposal}`);
  }
  L.push('');
  L.push('---');
  L.push('Sources on this run:');
  L.push('- CoinGecko /coins/markets: price, market cap, 24h volume, 1h/24h/7d/30d change, 24h range, distance from ATH');
  L.push('- Solana mainnet RPC getAccountInfo: mint authority, freeze authority, supply');
  L.push('- Solana mainnet RPC getTokenLargestAccounts: top-10 holder share');
  L.push('- Jupiter token API: pool liquidity, holder count, 24h holder change');
  L.push('');
  L.push('Every number above is the value the rule compared, with the call that returned it.');
  return L.join('\n');
}
