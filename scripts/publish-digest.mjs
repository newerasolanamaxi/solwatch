// Copies the agent's last run into the dashboard as docs/digest.json, so the published
// page shows the scheduled run and not just the browser's own fetch.
import { readFile, writeFile } from 'node:fs/promises';

const run = JSON.parse(await readFile(new URL('../data/last-run.json', import.meta.url), 'utf8'));
const digest = {
  ranAt: run.startedAt || run.ranAt || null,
  tokens: (run.tokens || []).map((t) => ({ symbol: t.symbol, score: t.score, verdict: t.verdict })),
  findings: (run.findings || []).length,
  brief: run.brief || '',
};
await writeFile(new URL('../docs/digest.json', import.meta.url), JSON.stringify(digest, null, 1) + '\n');
console.log(`digest published: ${digest.tokens.length} tokens, ${digest.findings} findings, ran ${digest.ranAt}`);
