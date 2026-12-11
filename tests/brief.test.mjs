import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrief } from '../src/brief.mjs';
import { scoreToken } from '../docs/rules.js';

const token = {
  symbol: 'JTO', name: 'Jito', role: 'alt', price: 0.15, change24h: -9, change7d: -20,
  low24h: 0.14, high24h: 0.17, mcap: 1e6, volume24h: 3e5,
  endpoint: 'GET https://api.coingecko.com/api/v3/coins/markets?ids=jito',
  facts: { ok: true, endpoint: 'POST https://api.mainnet-beta.solana.com getAccountInfo', mintAuthorityDisabled: false, freezeAuthorityDisabled: true, topHoldersShare: 0.53, liquidityUsd: 218000 },
};
const scored = { ...token, ...scoreToken(token) };
const brief = buildBrief([scored], [scored], '2026-12-11T05:00:00Z');

test('every finding line names the data point and the call behind it', () => {
  const findingsSection = brief.split('\n---\n')[0];
  const lines = findingsSection.split('\n').filter((l) => l.startsWith('- '));
  assert.ok(lines.length >= 3);
  for (const l of lines) {
    if (l.startsWith('- Do:')) continue;
    assert.match(l, /data point: /, `missing data point: ${l}`);
    assert.match(l, /call: /, `missing call: ${l}`);
  }
});

test('the brief says why it moved and where each fact came from', () => {
  assert.match(brief, /Why it moved: It is down 9\.00% over 24h/);
  assert.match(brief, /Sources on this run:/);
  assert.match(brief, /getTokenLargestAccounts/);
  assert.match(brief, /Jupiter token API/);
});

test('a quiet run says so instead of padding', () => {
  const quiet = { ...token, change24h: 0.5, change7d: 1, facts: { ok: true, mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersShare: 0.1, liquidityUsd: 5e6 } };
  const q = { ...quiet, ...scoreToken(quiet) };
  const b = buildBrief([q], [], '2026-12-11T05:00:00Z');
  assert.match(b, /Nothing crossed a threshold/);
  assert.match(b, /1 of 1 carried on-chain facts/);
});
