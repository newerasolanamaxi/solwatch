// Records the demo: a real agent run in the running dashboard, then a walk
// through the findings, the table and the transaction builder.
import { chromium } from 'playwright';
import { mkdir, readdir, rename } from 'node:fs/promises';

const base = process.env.SHOT_BASE || 'http://localhost:3111';
const dir = '/tmp/vid';
await mkdir(dir, { recursive: true });
await mkdir('docs', { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, recordVideo: { dir, size: { width: 1440, height: 900 } } });
const page = await ctx.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForSelector('#tokens tbody tr');
await page.waitForTimeout(3000);

// A real run: click, wait for the stamp to change.
await page.click('#run');
await page.waitForTimeout(6000);

await page.locator('#findings').scrollIntoViewIfNeeded();
await page.waitForTimeout(4000);
await page.locator('#tokens').scrollIntoViewIfNeeded();
await page.waitForTimeout(4000);
await page.locator('#brief').scrollIntoViewIfNeeded();
await page.waitForTimeout(3500);
await page.locator('#txTo').scrollIntoViewIfNeeded();
await page.fill('#txTo', '9xQeWvG816bUx9EPfDb5pMoVD1z8m6d3cE7yWb9xVJ7Y');
await page.fill('#txAmount', '0.5');
await page.waitForTimeout(4000);
await page.locator('footer').scrollIntoViewIfNeeded();
await page.waitForTimeout(2000);
await ctx.close();
await browser.close();

const files = (await readdir(dir)).filter((f) => f.endsWith('.webm')).sort();
const newest = files[files.length - 1];
await rename(`${dir}/${newest}`, 'docs/demo.webm');
console.log('video written to docs/demo.webm');
