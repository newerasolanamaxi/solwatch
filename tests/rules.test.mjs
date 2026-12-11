import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreToken, movement, THRESHOLDS } from '../docs/rules.js';

const token = (o = {}) => ({ symbol: 'T', role: 'alt', endpoint: 'GET /coins/markets?ids=t', facts: { ok: true, endpoint: 'GET /tokens/v2/search' }, ...o });

test('a quiet token scores zero and reads ok', () => {
  const r = scoreToken(token({ change24h: 1.2, change7d: 2, facts: { ok: true, mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersShare: 0.1, liquidityUsd: 5e6 } }));
  assert.equal(r.score, 0);
  assert.equal(r.verdict, 'ok');
});

test('24h drawdown thresholds add the stated points', () => {
  assert.equal(scoreToken(token({ change24h: -4.5 })).score, 15);
  assert.equal(scoreToken(token({ change24h: -9 })).score, 30);
});

test('live mint authority is the heaviest single signal', () => {
  const r = scoreToken(token({ facts: { ok: true, mintAuthorityDisabled: false } }));
  assert.equal(r.score, 30);
  assert.equal(r.signals[0].id, 'mintAuthority');
});

test('concentration and liquidity stack, and cross the act line', () => {
  const r = scoreToken(token({ facts: { ok: true, topHoldersShare: 0.71, liquidityUsd: 120000 } }));
  assert.equal(r.score, 50);
  assert.equal(r.verdict, 'act');
});

test('a stablecoin off peg is caught', () => {
  const r = scoreToken(token({ role: 'stable', price: 0.97 }));
  assert.equal(r.score, 40);
  assert.equal(r.signals[0].id, 'depeg');
});

test('missing on-chain facts add nothing and do not throw', () => {
  const r = scoreToken(token({ facts: { ok: false, error: 'rate limited' } }));
  assert.equal(r.score, 0);
});

test('score never leaves 0..100', () => {
  const r = scoreToken(token({ role: 'stable', price: 0.5, change24h: -30, change7d: -50, facts: { ok: true, mintAuthorityDisabled: false, freezeAuthorityDisabled: false, topHoldersShare: 0.9, liquidityUsd: 1000, holderChange24h: -0.5 } }));
  assert.ok(r.score <= 100 && r.score >= 0);
});

test('thresholds are the ones the page documents', () => {
  assert.equal(THRESHOLDS.act, 50);
  assert.equal(THRESHOLDS.watch, 25);
});

test('movement reads the numbers without adding a story', () => {
  const s = movement({ change1h: 3.1, change24h: -9.4, change7d: 12, mcap: 1e6, volume24h: 5e4, price: 0.6, low24h: 0.5, high24h: 0.7 });
  assert.match(s, /up 3\.10% in the last hour/);
  assert.match(s, /down 9\.40% over 24h/);
  assert.match(s, /turnover is 5\.00% of market cap/);
});
