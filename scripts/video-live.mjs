// Records the demo against the published dashboard. No mocks: the page fetches
// CoinGecko, Jupiter and the committed RPC snapshot exactly as a judge would see it.
import { chromium } from 'playwright';
import { mkdir, rm } from 'node:fs/promises';

const URL_ = process.env.DEMO_URL || 'https://newerasolanamaxi.github.io/solwatch/';
const OUT = process.env.DEMO_DIR || '/tmp/solwatch-rec';
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
});
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(URL_, { waitUntil: 'load', timeout: 90000 });
// Wait for the live fetch to finish rather than sleeping a fixed time.
await page.waitForFunction(() => {
  const s = document.querySelector('#stamp')?.textContent || '';
  return s.startsWith('live') || s.includes('failed');
}, { timeout: 90000 }).catch(() => {});
await wait(2500);

await page.evaluate(() => window.scrollTo({ top: 260, behavior: 'smooth' }));
await wait(3000);
await page.evaluate(() => window.scrollTo({ top: 620, behavior: 'smooth' }));
await wait(4000);
await page.evaluate(() => window.scrollTo({ top: 1180, behavior: 'smooth' }));
await wait(3500);
await page.evaluate(() => window.scrollTo({ top: 1900, behavior: 'smooth' }));
await wait(3500);
await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
await wait(4000);
await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
await wait(1500);
// Prove it is live: press Run again and let the timestamp change.
await page.click('#run');
await page.waitForFunction(() => (document.querySelector('#stamp')?.textContent || '').startsWith('live'), { timeout: 90000 }).catch(() => {});
await wait(3000);

await ctx.close();
await browser.close();
console.log('recording written to', OUT);
