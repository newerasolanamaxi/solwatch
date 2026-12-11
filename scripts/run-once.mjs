// One-shot run, for cron or a Render cron job. Writes data/last-run.json and
// prints the brief to stdout.
import { readFile, writeFile } from 'node:fs/promises';
import { runAgent } from '../src/agent.mjs';

const wl = JSON.parse(await readFile(new URL('../data/watchlist.json', import.meta.url), 'utf8')).tokens;
const run = await runAgent(wl);
await writeFile(new URL('../data/last-run.json', import.meta.url), JSON.stringify(run, null, 1));
console.log(run.brief);
console.error(`\n${run.tokens.length} tokens, ${run.findings.length} findings, written to data/last-run.json`);
