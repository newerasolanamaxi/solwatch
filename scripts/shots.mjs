// Screenshots of the running dashboard, for the README. Requires the server on
// PORT (default 3111).
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = process.env.SHOT_BASE || 'http://localhost:3111';
const out = new URL('../screenshots/', import.meta.url).pathname;
await mkdir(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.goto(base, { waitUntil: 'networkidle' });
await page.waitForSelector('#tokens tbody tr');
await page.waitForTimeout(1200);
await page.screenshot({ path: out + '1-dashboard.png', fullPage: true });
await page.locator('#findings').scrollIntoViewIfNeeded();
await page.waitForTimeout(800);
await page.screenshot({ path: out + '2-findings.png', fullPage: false });
await page.locator('#txTo').scrollIntoViewIfNeeded();
await page.fill('#txTo', '9xQeWvG816bUx9EPfDb5pMoVD1z8m6d3cE7yWb9xVJ7Y');
await page.fill('#txAmount', '0.5');
await page.waitForTimeout(1500);
await page.screenshot({ path: out + '3-transaction.png', fullPage: false });
await ctx.close();
await browser.close();
console.log('screenshots written');
