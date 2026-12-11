#!/usr/bin/env node
// SolWatch as an MCP server, so another agent can use it as a tool.
//
// Transport: stdio, newline-delimited JSON-RPC 2.0. No dependencies.
// Tools:
//   get_token_facts  live CoinGecko market data plus Solana on-chain facts for one token
//   score_token      the policy score, verdict and the evidence behind each signal
//   build_swap       an unsigned transfer the caller signs in its own wallet
//
// Run: node mcp/server.mjs   (then speak MCP on stdin/stdout)
import { readFile } from 'node:fs/promises';
import { markets } from '../src/coingecko.mjs';
import { onchainFacts, buildTransfer } from '../src/solana.mjs';
import { scoreToken, movement } from '../docs/rules.js';

const PROTOCOL = '2024-11-05';
const watchlist = JSON.parse(await readFile(new URL('../data/watchlist.json', import.meta.url), 'utf8')).tokens;

function findToken(args) {
  const key = String(args.symbol || args.mint || args.query || '').trim();
  if (!key) throw new Error('pass symbol or mint');
  const t = watchlist.find((w) => w.symbol.toLowerCase() === key.toLowerCase() || w.mint === key);
  if (!t) throw new Error(`not in the watchlist: ${key}`);
  return t;
}

async function factsFor(args) {
  const w = findToken(args);
  const rows = await markets([w.coingeckoId]);
  const m = rows[0] || {};
  const facts = await onchainFacts(w.mint);
  return {
    symbol: w.symbol, name: w.name, mint: w.mint, coingeckoId: w.coingeckoId,
    price: m.price ?? null, mcap: m.mcap ?? null, volume24h: m.volume24h ?? null,
    change1h: m.change1h ?? null, change24h: m.change24h ?? null, change7d: m.change7d ?? null,
    high24h: m.high24h ?? null, low24h: m.low24h ?? null,
    role: w.role,
    endpoint: m.endpoint || 'GET https://api.coingecko.com/api/v3/coins/markets',
    facts,
  };
}

const tools = [
  {
    name: 'get_token_facts',
    description: 'Live CoinGecko market data plus Solana on-chain facts (mint authority, freeze authority, top-10 holder share, pool liquidity) for one watchlist token.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string', description: 'Token symbol, e.g. JTO' }, mint: { type: 'string', description: 'Solana mint address' } } },
  },
  {
    name: 'score_token',
    description: 'Score one token against the SolWatch policy. Returns the score, the verdict, and for each signal the rule, the value compared, the threshold and the endpoint. Pass token to score an object you already have, offline.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, mint: { type: 'string' }, token: { type: 'object', description: 'A token object to score without any network call' } } },
  },
  {
    name: 'build_swap',
    description: 'Build an unsigned transfer for the caller to sign. Returns base64 of an unsigned Solana transaction. SolWatch never signs or sends.',
    inputSchema: { type: 'object', required: ['from', 'to', 'amount'], properties: { from: { type: 'string' }, to: { type: 'string' }, amount: { type: 'number' }, symbol: { type: 'string', description: 'Omit for SOL' } } },
  },
];

async function call(name, args = {}) {
  if (name === 'get_token_facts') {
    const t = await factsFor(args);
    return { content: [{ type: 'text', text: JSON.stringify(t, null, 2) }] };
  }
  if (name === 'score_token') {
    const t = args.token && typeof args.token === 'object' ? args.token : await factsFor(args);
    const scored = scoreToken(t);
    const out = { symbol: t.symbol, score: scored.score, verdict: scored.verdict, why: movement(t), signals: scored.signals };
    return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
  }
  if (name === 'build_swap') {
    if (!args.from || !args.to || args.amount == null) throw new Error('from, to and amount are required');
    const mint = args.symbol ? findToken(args).mint : null;
    const tx = await buildTransfer({ from: args.from, to: args.to, mint, amount: args.amount });
    return { content: [{ type: 'text', text: JSON.stringify({ unsignedTransaction: tx, encoding: 'base64', signed: false, note: 'Sign in your own wallet. SolWatch holds no key and sends nothing.' }, null, 2) }] };
  }
  throw new Error(`unknown tool: ${name}`);
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

async function handle(msg) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return { jsonrpc: '2.0', id, result: { protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'solwatch', version: '1.0.0' } } };
  }
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools } };
  if (method === 'tools/call') {
    try {
      const result = await call(params?.name, params?.arguments || {});
      return { jsonrpc: '2.0', id, result };
    } catch (e) {
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } };
    }
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method && method.startsWith('notifications/')) return null;
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `method not found: ${method}` } };
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', async (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); continue; }
    const res = await handle(msg);
    if (res) send(res);
  }
});
process.stdin.on('end', () => process.exit(0));
