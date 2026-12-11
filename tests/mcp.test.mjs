import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Speaks MCP to the server over stdio exactly as another agent would.
function session(replies, timeoutMs = 10000) {
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const p = spawn(process.execPath, ['mcp/server.mjs'], { cwd });
  const out = [];
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { for (const line of d.split('\n')) if (line.trim()) out.push(JSON.parse(line)); });
  const send = (o) => p.stdin.write(JSON.stringify(o) + '\n');
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { p.kill(); reject(new Error(`timed out, got ${out.length} replies`)); }, timeoutMs);
    const wait = setInterval(() => {
      if (out.length >= replies) { clearTimeout(t); clearInterval(wait); p.kill(); resolve(out); }
    }, 50);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'score_token', arguments: { token: { symbol: 'JTO', role: 'alt', change24h: -9, change7d: -20, price: 0.15, low24h: 0.14, high24h: 0.17, mcap: 1e6, volume24h: 3e5, endpoint: 'GET /coins/markets', facts: { ok: true, endpoint: 'POST rpc', mintAuthorityDisabled: false, freezeAuthorityDisabled: true, topHoldersShare: 0.53, liquidityUsd: 218000 } } } } });
    send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'score_token', arguments: { symbol: 'NOT_A_TOKEN' } } });
  });
}

test('MCP server answers initialize, lists its three tools and scores a token offline', async () => {
  const [init, list, scored] = await session(4);
  assert.equal(init.result.serverInfo.name, 'solwatch');
  assert.deepEqual(list.result.tools.map((t) => t.name), ['get_token_facts', 'score_token', 'build_swap']);
  const body = JSON.parse(scored.result.content[0].text);
  assert.equal(body.verdict, 'act');
  assert.ok(body.score >= 50);
  assert.ok(body.signals[0].evidence.endpoint);
});

test('an unknown token comes back as a tool error, not a crash', async () => {
  const replies = await session(4);
  const err = replies[3];
  assert.equal(err.result.isError, true);
  assert.match(err.result.content[0].text, /not in the watchlist/);
});
