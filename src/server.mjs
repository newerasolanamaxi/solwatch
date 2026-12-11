import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAgent } from './agent.mjs';
import { buildTransfer } from './solana.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dataDir = join(root, 'data');
const lastRunPath = join(dataDir, 'last-run.json');
const port = Number(process.env.PORT || 3000);
const intervalSec = Number(process.env.AGENT_INTERVAL_SECONDS || 900);

let lastRun = null;
let running = false;

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

async function watchlist() {
  const raw = await readFile(join(dataDir, 'watchlist.json'), 'utf8');
  return JSON.parse(raw).tokens;
}

async function persist(run) {
  lastRun = run;
  await mkdir(dataDir, { recursive: true });
  await writeFile(lastRunPath, JSON.stringify(run, null, 1));
}

export async function triggerRun(reason = 'manual') {
  if (running) return { skipped: 'a run is already in progress' };
  running = true;
  try {
    const run = await runAgent(await watchlist());
    run.reason = reason;
    await persist(run);
    return run;
  } finally {
    running = false;
  }
}

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname === '/api/state') {
      if (!lastRun) await triggerRun('first load');
      return json(res, 200, lastRun);
    }
    if (url.pathname === '/api/run' && req.method === 'POST') {
      const run = await triggerRun('manual');
      return json(res, 200, run);
    }
    if (url.pathname === '/api/prepare-tx' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const { from, to, mint, amount } = JSON.parse(body || '{}');
      if (!from || !to || !amount) return json(res, 400, { error: 'from, to and amount are required' });
      const tx = await buildTransfer({ from, to, mint: mint || null, amount });
      return json(res, 200, { tx, note: 'Unsigned. Sign it in your own wallet. SolWatch never sends a transaction.' });
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = join(root, 'public', path);
    if (!file.startsWith(join(root, 'public'))) return json(res, 403, { error: 'forbidden' });
    const buf = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch (e) {
    if (e.code === 'ENOENT') return json(res, 404, { error: 'not found' });
    json(res, 500, { error: String(e.message || e) });
  }
});

server.listen(port, () => {
  console.log(`SolWatch on http://localhost:${port}`);
  triggerRun('startup').catch((e) => console.error('startup run failed:', e.message));
  if (intervalSec > 0) setInterval(() => triggerRun('schedule').catch((e) => console.error('scheduled run failed:', e.message)), intervalSec * 1000);
});
