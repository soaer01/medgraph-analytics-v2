/* Saves the handful of screenshots a project page is shown with.
 *
 * Driven rather than hand-shot, so the set can be rebuilt after any change and
 * every frame is the real app, both themes included.
 *
 * Usage: node build/capture_showcase.mjs [baseUrl]
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'https://medgraph-analytics-v2.vercel.app';
const OUT = join(import.meta.dirname, 'showcase');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 1280, H = 800;

const settle = (page, ms) => page.evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);

/** Set the theme the way the app does, then reload so it applies everywhere. */
async function theme(page, mode) {
  await page.evaluate((m) => localStorage.setItem('medgraph.theme', m), mode);
}

const SHOTS = [
  {
    file: '1-overview-light', theme: 'light', path: '/',
    async run(page) { await settle(page, 2800); },
  },
  {
    file: '2-overview-dark', theme: 'dark', path: '/',
    async run(page) { await settle(page, 2800); },
  },
  {
    file: '3-explorer-3d-dark', theme: 'dark', path: '/explorer/Disease%3A%3ADOID%3A1612',
    async run(page) {
      await settle(page, 1200);
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Depth');
        if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
      });
      await settle(page, 4200);
    },
  },
  {
    file: '4-ranked-pairs-light', theme: 'light', path: '/predictions',
    async run(page) { await settle(page, 2600); await page.evaluate(() => window.scrollTo(0, 560)); await settle(page, 1400); },
  },
  {
    file: '5-add-to-the-graph-light', theme: 'light', path: '/sources',
    async run(page) { await settle(page, 2600); },
  },
  {
    file: '6-methods-dark', theme: 'dark', path: '/methods',
    async run(page) { await settle(page, 2400); },
  },
];

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: [`--window-size=${W},${H}`, '--hide-scrollbars'],
});
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });

for (const shot of SHOTS) {
  await theme(page, shot.theme);
  await page.goto(`${BASE}${shot.path}`, { waitUntil: 'networkidle2' });
  await shot.run(page);
  const file = join(OUT, `${shot.file}.png`);
  await page.screenshot({ path: file });
  console.log(`  ${shot.file}.png  ${shot.theme}  ${shot.path}`);
}

await browser.close();
console.log(`\n${SHOTS.length} shots in ${OUT}`);
