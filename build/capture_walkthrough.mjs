/* Drives the running app and saves a screenshot for each step of the tour.
 *
 * Scripted rather than hand-shot so the walkthrough can be rebuilt whenever the
 * interface changes, and so every frame shows the real app rather than a mock.
 *
 * Usage: node build/capture_walkthrough.mjs [baseUrl]
 */
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = process.argv[2] ?? 'http://localhost:5178';
const OUT = join(import.meta.dirname, 'walkthrough', 'frames');
const CHROME = process.env.CHROME_PATH
  ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const W = 1280;
const H = 720;

/** Each step: a caption for the video, and what to do before the shot. */
const STEPS = [
  {
    file: '01-overview', title: 'Start on the overview',
    caption: 'One candidate is read out in full: its score, the genes it shares with the disease, and whether the graph already records a treatment.',
    async run(page) {
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
      await settle(page, 2600);
    },
  },
  {
    file: '02-stepper', title: 'Step through the shortlist',
    caption: 'Two pairs can score almost the same and rest on very different evidence. The arrows move through them; the dial follows.',
    async run(page) {
      await click(page, '[aria-label="Next candidate"]');
      await click(page, '[aria-label="Next candidate"]');
      await settle(page, 1400);
    },
  },
  {
    file: '03-repurposing', title: 'Rank the candidates',
    caption: 'Every compound scored against every disease. Filter to one disease, set a floor, and read down the list.',
    async run(page) {
      await page.goto(`${BASE}/predictions`, { waitUntil: 'networkidle2' });
      await settle(page, 2200);
    },
  },
  {
    file: '04-evidence', title: 'Check what a score rests on',
    caption: 'Opening a pair shows the genes linked to both ends. That is evidence you can check, rather than a number to trust.',
    async run(page) {
      await page.goto(`${BASE}/predictions?compound=Compound%3A%3ADB00997&disease=Disease%3A%3ADOID%3A10652`, { waitUntil: 'networkidle2' });
      await settle(page, 2200);
    },
  },
  {
    file: '05-explorer', title: 'Explore the graph',
    caption: 'Any entity, with its neighbourhood in three dimensions. Drag or use the arrow keys to turn it; scroll to zoom.',
    async run(page) {
      await page.goto(`${BASE}/explorer`, { waitUntil: 'networkidle2' });
      await settle(page, 3400);
    },
  },
  {
    file: '06-explorer-gene', title: 'Follow a connection',
    caption: 'Selecting an entity opens it. APOE sits between Alzheimer\u2019s disease and the genes it interacts with.',
    async run(page) {
      await page.goto(`${BASE}/explorer/Gene%3A%3A348`, { waitUntil: 'networkidle2' });
      await settle(page, 3400);
    },
  },
  {
    file: '07-sources', title: 'Add what the 2017 snapshot is missing',
    caption: 'Pull an entity from Open Targets or STRING. The count that matters is how much of it lands on entities the graph already has.',
    async run(page) {
      await page.goto(`${BASE}/sources`, { waitUntil: 'networkidle2' });
      await type(page, 'input[type="search"]', 'semaglutide');
      await settle(page, 3000);
    },
  },
  {
    file: '08-parcel', title: 'Read it before you keep it',
    caption: 'Seventy-five relationships arrive, ten of them touching entities already in the graph. Nothing is written until you say so.',
    async run(page) {
      await clickText(page, 'button', 'SEMAGLUTIDE');
      await settle(page, 4000);
      await scrollTo(page, '.parcel');
      await settle(page, 900);
    },
  },
  {
    file: '09-file', title: 'Or bring a table of your own',
    caption: 'A CSV of relationships works too, for data that is in no public database. There is a sample to try.',
    async run(page) {
      await page.goto(`${BASE}/sources`, { waitUntil: 'networkidle2' });
      await settle(page, 1200);
      await clickText(page, 'button', 'Try the sample');
      await settle(page, 2400);
      await scrollTo(page, '.parcel');
      await settle(page, 900);
    },
  },
  {
    file: '10-documents', title: 'Add your own reading',
    caption: 'Papers and notes are split and embedded in this browser. A sample note is provided so the flow can be tried straight away.',
    async run(page) {
      await page.goto(`${BASE}/documents`, { waitUntil: 'networkidle2' });
      await settle(page, 1800);
    },
  },
  {
    file: '11-ask', title: 'Ask across both at once',
    caption: 'A question is answered from your documents and from the graph together, with a marker on every claim so it can be checked.',
    async run(page) {
      await page.goto(`${BASE}/ask`, { waitUntil: 'networkidle2' });
      await settle(page, 1800);
    },
  },
  {
    file: '12-guide', title: 'The guide lists every task',
    caption: 'Five things people come here to do, each with its steps. Methods sets out the model, its scores, and what it cannot tell you.',
    async run(page) {
      await page.goto(`${BASE}/guide`, { waitUntil: 'networkidle2' });
      await settle(page, 1800);
    },
  },
];

const settle = (page, ms) => new Promise((r) => setTimeout(r, ms));

async function click(page, selector) {
  const el = await page.$(selector);
  if (!el) throw new Error(`Nothing matched ${selector}`);
  await el.click();
}

async function clickText(page, tag, text) {
  const handle = await page.evaluateHandle((t, needle) =>
    [...document.querySelectorAll(t)].find((e) => e.textContent.trim().includes(needle)), tag, text);
  const el = handle.asElement();
  if (!el) throw new Error(`No ${tag} containing "${text}"`);
  await el.click();
}

async function type(page, selector, text) {
  await page.focus(selector);
  await page.type(selector, text, { delay: 55 });
}

const scrollTo = (page, selector) => page.evaluate((s) => {
  document.querySelector(s)?.scrollIntoView({ block: 'center' });
}, selector);

const main = async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    defaultViewport: { width: W, height: H, deviceScaleFactor: 2 },
    args: ['--force-color-profile=srgb', '--hide-scrollbars'],
  });
  const page = await browser.newPage();
  page.on('console', (m) => m.type() === 'error' && console.warn('  page error:', m.text().slice(0, 100)));

  const manifest = [];
  for (const [i, step] of STEPS.entries()) {
    process.stdout.write(`${String(i + 1).padStart(2, '0')}  ${step.title} … `);
    try {
      await step.run(page);
      const path = join(OUT, `${step.file}.png`);
      await page.screenshot({ path });
      manifest.push({ file: `${step.file}.png`, title: step.title, caption: step.caption });
      console.log('captured');
    } catch (err) {
      console.log(`SKIPPED (${err.message})`);
    }
  }

  const { writeFileSync } = await import('node:fs');
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
  await browser.close();
  console.log(`\n${manifest.length} of ${STEPS.length} frames in ${OUT}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
