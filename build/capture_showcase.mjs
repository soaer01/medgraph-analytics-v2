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

/** Clicks the first element of this kind whose text contains the words. */
async function clickText(page, tag, text) {
  const ok = await page.evaluate((t, needle) => {
    const el = [...document.querySelectorAll(t)].find((e) => e.textContent.trim().toLowerCase().includes(needle.toLowerCase()));
    if (el) el.click();
    return Boolean(el);
  }, tag, text);
  if (!ok) throw new Error(`No ${tag} containing "${text}"`);
}

/** Waits for the backdrop to start a discovery, then for its labelled link to finish drawing. */
async function discovery(page) {
  await page.waitForFunction(() => document.querySelector('.backdrop')?.dataset.discovery !== 'running', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('.backdrop')?.dataset.discovery === 'running', { timeout: 20000 });
  await settle(page, 4200);
}

/** Rests the pointer on a two-hop entity in the 3D view, so its path home and tooltip show. */
async function hoverFarEntity(page) {
  const at = await page.evaluate(() => {
    const c = document.querySelector('.net3d canvas');
    const r = c.getBoundingClientRect();
    const pts = (c.__points ?? []).filter((p) => p.node.hop === 2 && p.node.kind !== 'Gene'
      && p.sx > 120 && p.sx < r.width - 160 && p.sy > 80 && p.sy < r.height - 80);
    pts.sort((a, b) => b.depth - a.depth);
    const p = pts[0];
    return p ? { x: r.left + p.sx, y: r.top + p.sy } : null;
  });
  if (!at) return;
  await page.mouse.move(at.x, at.y, { steps: 12 });
  await settle(page, 900);
}

const SHOTS = [
  {
    file: '1-overview-light', theme: 'light', path: '/',
    async run(page) { await settle(page, 1500); await discovery(page); },
  },
  {
    file: '2-overview-dark', theme: 'dark', path: '/',
    async run(page) { await settle(page, 1500); await discovery(page); },
  },
  {
    file: '3-backdrop-discovery-dark', theme: 'dark', path: '/ask',
    async run(page) { await settle(page, 1500); await discovery(page); },
  },
  {
    file: '4-explorer-3d-two-hops-dark', theme: 'dark', path: '/explorer/Disease%3A%3ADOID%3A1612',
    async run(page) {
      await settle(page, 1500);
      await clickText(page, 'button', 'Depth');
      await clickText(page, 'button', '2 hops');
      await settle(page, 4800);
      await page.evaluate(() => { document.querySelector('.net3d')?.closest('.card')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
      await settle(page, 1200);
      await hoverFarEntity(page);
    },
  },
  {
    file: '5-explorer-flat-no-genes-light', theme: 'light', path: '/explorer/Disease%3A%3ADOID%3A1612',
    async run(page) {
      await settle(page, 1500);
      await clickText(page, 'button', 'Flat');
      await clickText(page, 'button', '2 hops');
      await clickText(page, 'button.kind-toggle', 'Genes');
      await settle(page, 3600);
      await page.evaluate(() => { document.querySelector('.graph-tools')?.closest('.card')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
      await settle(page, 1000);
    },
  },
  {
    file: '6-ask-two-pass-light', theme: 'light', path: '/ask',
    async run(page) {
      await settle(page, 1500);
      await clickText(page, 'button', 'Try a sample note');
      await settle(page, 3500);
      await page.type('#ask-input', 'How are metformin and polycystic ovary syndrome connected?');
      await page.click('button[type="submit"]');
      await page.waitForFunction(() => [...document.querySelectorAll('button')]
        .some((b) => b.textContent.includes('Show the first answer')), { timeout: 60000 });
      await settle(page, 1500);
      await page.click('.turn button.cite');
      await settle(page, 1200);
      await page.evaluate(() => { document.querySelector('.turn')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -24); });
      await settle(page, 900);
    },
  },
  {
    file: '7-ranked-pairs-light', theme: 'light', path: '/predictions',
    async run(page) { await settle(page, 2600); await page.evaluate(() => window.scrollTo(0, 560)); await settle(page, 1400); },
  },
  {
    file: '8-add-to-the-graph-light', theme: 'light', path: '/sources',
    async run(page) {
      await settle(page, 2000);
      await page.type('input[type="search"]', 'semaglutide');
      await settle(page, 3400);
      await clickText(page, 'button', 'SEMAGLUTIDE');
      await settle(page, 5000);
      await page.evaluate(() => { document.querySelector('.parcel')?.scrollIntoView({ block: 'start' }); window.scrollBy(0, -16); });
      await settle(page, 1000);
    },
  },
];

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: [`--window-size=${W},${H}`, '--hide-scrollbars'],
});
// ONLY=name,name re-takes just those shots and leaves the others in place.
const ONLY = process.env.ONLY?.split(',');
if (!ONLY) rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const page = await browser.newPage();
await page.setViewport({ width: W, height: H, deviceScaleFactor: 2 });
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });

for (const shot of SHOTS) {
  if (ONLY && !ONLY.some((n) => shot.file.startsWith(n))) continue;
  await theme(page, shot.theme);
  await page.goto(`${BASE}${shot.path}`, { waitUntil: 'networkidle2' });
  await shot.run(page);
  const file = join(OUT, `${shot.file}.png`);
  await page.screenshot({ path: file });
  console.log(`  ${shot.file}.png  ${shot.theme}  ${shot.path}`);
}

await browser.close();
console.log(`\n${SHOTS.length} shots in ${OUT}`);
