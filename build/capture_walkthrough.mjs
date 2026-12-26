/* Records the real app being used, as a frame sequence plus a subtitle track.
 *
 * This is a screen recording, not a slideshow: every click, keystroke, drag and
 * page transition in the video actually happened in the browser, and the mouse
 * you see is drawn from the same pointer events that drove it. Scripted rather
 * than hand-shot so the walkthrough can be rebuilt whenever the interface
 * changes.
 *
 *   node build/capture_walkthrough.mjs [baseUrl]
 *   python build/make_walkthrough_video.py
 *
 * Writes build/walkthrough/frames/*.jpg and take.json (frame timings + cues).
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';

const BASE = (process.argv[2] ?? 'http://localhost:5178').replace(/\/$/, '');
const OUT = join(import.meta.dirname, 'walkthrough', 'frames');
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const W = 1280;
const H = 720;

/* A pointer the camera can see. The page has no cursor of its own in a
   screencast, so without this every click looks like it happened by itself.
   It follows the same events Puppeteer dispatches, so it cannot drift. */
const CURSOR = () => {
  if (window.__walkthroughCursor) return;
  window.__walkthroughCursor = true;
  const add = () => {
    if (!document.documentElement || document.getElementById('__cursor')) return;
    const el = document.createElement('div');
    el.id = '__cursor';
    el.innerHTML =
      '<svg width="27" height="27" viewBox="0 0 27 27" aria-hidden="true">' +
      '<path d="M4 2.5 L4 20.5 L9.1 15.8 L12.6 23.4 L15.9 21.9 L12.4 14.5 L19.4 14.2 Z" ' +
      'fill="#0B1920" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    Object.assign(el.style, {
      position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none',
      transform: 'translate(-80px,-80px)', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.4))',
      willChange: 'transform',
    });
    document.documentElement.appendChild(el);
  };
  add();
  document.addEventListener('DOMContentLoaded', add);
  addEventListener('mousemove', (e) => {
    const el = document.getElementById('__cursor');
    if (el) el.style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`;
  }, true);
  addEventListener('mousedown', (e) => {
    const ring = document.createElement('div');
    Object.assign(ring.style, {
      position: 'fixed', left: `${e.clientX - 7}px`, top: `${e.clientY - 7}px`,
      width: '14px', height: '14px', borderRadius: '50%', border: '2px solid #2F93A8',
      zIndex: '2147483646', pointerEvents: 'none', opacity: '0.95',
      transition: 'transform .5s ease-out, opacity .5s ease-out',
    });
    document.documentElement.appendChild(ring);
    requestAnimationFrame(() => { ring.style.transform = 'scale(3.6)'; ring.style.opacity = '0'; });
    setTimeout(() => ring.remove(), 560);
  }, true);
};

/* ----------------------------------------------------------------- scenes */

const SCENES = [
  {
    name: 'overview',
    async run(d) {
      await d.open('/');
      await d.say('A network behind every page', 'Compounds, genes and diseases drift in depth behind the content. Every few seconds a drug sends a pulse through its genes to a disease it was never linked to, and a dashed candidate link draws in, labelled with one of the model\'s real top candidates.');
      await d.wait(7400);
      await d.say('Reading one candidate', 'The overview opens on a single drug and disease pair, read out in full rather than buried in a table.');
      await d.wait(3200);
      await d.say('Stepping through the shortlist', 'The arrows move through the top twelve. Watch the dial: two pairs can score almost the same and rest on very different evidence.');
      await d.click('[aria-label="Next candidate"]');
      await d.wait(1900);
      await d.click('[aria-label="Next candidate"]');
      await d.wait(2100);
      await d.say('Keeping one for later', 'Saving a pair puts it in the shortlist drawer, which follows you across the pages.');
      await d.clickText('button', 'Save for later');
      await d.wait(2200);
    },
  },
  {
    name: 'ranking',
    async run(d) {
      await d.say('Ranking every pair', 'Repurposing scores every compound against every disease. All two hundred thousand of them are already scored, so nothing is computed while you wait.');
      await d.clickText('a', 'Repurposing');
      await d.wait(2600);
      await d.say('Filtering to one disease', 'Type a disease and pick it from the list to see its own ranking.');
      await d.type('input[placeholder="Any disease"]', 'alzheimer');
      await d.wait(1500);
      await d.clickText('li[role="option"]', 'alzheimer');
      await d.wait(2600);
      await d.say('Raising the floor', 'The slider drops everything below a score you choose, and the table re-ranks as it moves.');
      await d.slide('#floor', 0.5);
      await d.wait(2400);
      await d.say('Paging through the ranking', 'The pager says where you are in the whole ranking, not just on this screen.');
      await d.clickText('button', 'Next');
      await d.wait(2300);
    },
  },
  {
    name: 'evidence',
    async run(d) {
      await d.say('What a score rests on', 'Opening a pair shows the genes linked to both ends, and the features the model actually used. That is evidence you can check, rather than a number to trust.');
      await d.clickText('button', 'Examine');
      await d.wait(3600);
      await d.scroll(520);
      await d.wait(2600);
    },
  },
  {
    name: 'explorer',
    async run(d) {
      await d.say('Reading a neighbourhood', 'The graph explorer opens on one entity so there is something to read straight away.');
      await d.clickText('a', 'Graph explorer');
      await d.wait(3200);
      await d.say('Turning it in three dimensions', 'A flat drawing stacks unrelated entities on top of each other. Dragging turns the layout, so a crossing stops looking like a connection.');
      await d.drag('.net3d canvas', 230, -70);
      await d.wait(900);
      await d.drag('.net3d canvas', -150, 90);
      await d.wait(1600);
      await d.say('Zooming in', 'The wheel zooms the graph alone. The page behind it stays put.');
      await d.wheel('.net3d canvas', -360);
      await d.wait(1800);
      await d.say('Reaching further out', 'Reach sets how far the neighbourhood goes. At two hops the entities settle into shells: one hop on the inner ring, two on the outer, so distance from the centre means something.');
      await d.clickText('button', '2 hops');
      await d.wait(3400);
      await d.say('Showing one kind at a time', 'Each kind has its own switch. With genes off, a disease reached through a gene still appears, joined by a dashed line that names the gene it went through.');
      await d.clickText('button.kind-toggle', 'Genes');
      await d.wait(3600);
      await d.say('The path home', 'Hovering an entity lights the route it takes back to the centre, link by link.');
      await d.hoverCanvasNode();
      await d.wait(2600);
      await d.clickText('button.kind-toggle', 'Genes');
      await d.wait(1200);
      await d.clickText('button', '1 hop');
      await d.wait(2200);
      await d.say('Following a connection', 'Clicking any entity opens it, and the neighbourhood re-forms around the new centre.');
      await d.clickCanvasNode();
      await d.wait(3400);
    },
  },
  {
    name: 'sources',
    async run(d) {
      await d.say('Adding to the graph', 'The snapshot is from 2017, so anything approved since is missing. Open Targets and STRING fill that in, live.');
      await d.clickText('a', 'Add to the graph');
      await d.wait(2200);
      await d.type('input[type="search"]', 'semaglutide');
      await d.wait(3200);
      await d.say('Fetching one entity', 'Searching Open Targets by name, then pulling everything it records for that drug.');
      await d.clickText('button', 'SEMAGLUTIDE');
      await d.wait(4200);
      await d.say('Reading the parcel before keeping it', 'Seventy-five relationships arrive, and ten of them touch entities the graph already has. That overlap is where new material ties in. Nothing is written until you keep it.');
      await d.scroll(420);
      await d.wait(3400);
      await d.say('Or a table of your own', 'A CSV works too, for data in no public database. There is a sample to try.');
      await d.clickText('a', 'Add to the graph');
      await d.wait(1400);
      await d.clickText('button', 'Try the sample');
      await d.wait(3000);
    },
  },
  {
    name: 'ask',
    async run(d) {
      await d.say('Documents sit beside the questions', 'Ask keeps your papers and notes in a panel next to the conversation. A sample note is there so the flow can be tried without finding a file first.');
      await d.clickText('a', 'Ask and documents');
      await d.wait(1800);
      await d.clickText('button', 'Try a sample note');
      await d.wait(4200);
      await d.say('Asking across both at once', 'A question is answered from your documents and from the graph together.');
      await d.type('#ask-input', 'How are metformin and polycystic ovary syndrome connected?');
      await d.wait(900);
      await d.click('button[type="submit"]');
      await d.wait(3200);
      await d.say('A second pass when it is needed', 'A question about how two things connect gets more evidence: what they share in the graph and the model\'s score for the pair. A second call then writes the final answer from all of it.');
      await d.waitForText('button', 'Show the first answer', 30000);
      await d.wait(2000);
      await d.say('Every claim carries a marker', 'Each marker is a button. Clicking one opens the evidence it points at and highlights that entry.');
      await d.click('.turn button.cite');
      await d.wait(3200);
      await d.clickText('button', 'Show the first answer');
      await d.wait(2600);
    },
  },
  {
    name: 'guide',
    async run(d) {
      await d.say('Switching to the dark theme', 'The theme is chosen rather than inverted, and it holds across every page.');
      await d.click('[aria-label="Dark theme"]');
      await d.wait(2400);
      await d.say('The guide lists every task', 'Five things people come here to do, each with its steps and a sample to try. Methods sets out the model, its scores, and what it cannot tell you.');
      await d.clickText('a', 'Guide');
      await d.wait(3400);
      await d.scroll(520);
      await d.wait(2600);
      await d.say('The network, in the dark', 'Back on the overview, the backdrop carries on in the dark theme, turning with each change of page.');
      await d.clickText('a', 'Overview');
      await d.wait(6800);
    },
  },
];

/* ------------------------------------------------------------------ driver */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeDriver(page, state) {
  const now = () => Date.now() - state.t0;

  const centre = async (selector) => {
    const box = await page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return null;
    }, selector).then(() => sleep(450)).then(() => page.$eval(selector, (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    }));
    if (!box) throw new Error(`Nothing matched ${selector}`);
    return box;
  };

  const glide = async (x, y) => {
    await page.mouse.move(x, y, { steps: 26 });
    await sleep(140);
  };

  const d = {
    async say(title, text) {
      if (state.cues.length) state.cues.at(-1).end = now();
      state.cues.push({ start: now(), end: null, title, text });
      process.stdout.write(`  ${(now() / 1000).toFixed(1)}s  ${title}\n`);
    },
    wait: (ms) => sleep(ms),
    /** Waits until an element with this text exists, for steps whose length the network decides. */
    async waitForText(tag, text, limit = 20000) {
      const until = Date.now() + limit;
      while (Date.now() < until) {
        const found = await page.evaluate((t, needle) => [...document.querySelectorAll(t)]
          .some((e) => e.textContent.toLowerCase().includes(needle.toLowerCase())), tag, text);
        if (found) return;
        await sleep(400);
      }
    },
    async open(path) {
      await page.goto(BASE + path, { waitUntil: 'networkidle2' });
      await page.evaluate(CURSOR);
      await sleep(1200);
    },
    async click(selector) {
      const b = await centre(selector);
      await glide(b.x, b.y);
      await page.mouse.down();
      await sleep(70);
      await page.mouse.up();
      await sleep(200);
    },
    async clickText(tag, text) {
      const box = await page.evaluate((t, needle) => {
        const el = [...document.querySelectorAll(t)]
          .find((e) => e.textContent.trim().toLowerCase().includes(needle.toLowerCase()));
        if (!el) return null;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return true;
      }, tag, text);
      if (!box) throw new Error(`No ${tag} containing "${text}"`);
      await sleep(450);
      const r = await page.evaluate((t, needle) => {
        const el = [...document.querySelectorAll(t)]
          .find((e) => e.textContent.trim().toLowerCase().includes(needle.toLowerCase()));
        const b = el.getBoundingClientRect();
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
      }, tag, text);
      await glide(r.x, r.y);
      await page.mouse.down();
      await sleep(70);
      await page.mouse.up();
      await sleep(250);
    },
    async type(selector, text) {
      const b = await centre(selector);
      await glide(b.x, b.y);
      await page.mouse.click(b.x, b.y);
      await sleep(250);
      await page.type(selector, text, { delay: 62 });
    },
    async select(selector, value) {
      const b = await centre(selector);
      await glide(b.x, b.y);
      await page.mouse.down();
      await sleep(80);
      await page.mouse.up();
      await sleep(260);
      await page.select(selector, value);
      await sleep(200);
    },
    /** Drags a range input to a fraction of its track, so the move is visible. */
    async slide(selector, fraction) {
      const b = await centre(selector);
      const left = b.x - b.w / 2 + 6;
      const target = left + (b.w - 12) * fraction;
      await glide(left, b.y);
      await page.mouse.down();
      for (let i = 1; i <= 18; i++) {
        await page.mouse.move(left + (target - left) * (i / 18), b.y);
        await sleep(45);
      }
      await page.mouse.up();
      await sleep(250);
    },
    async drag(selector, dx, dy) {
      const b = await centre(selector);
      await glide(b.x, b.y);
      await page.mouse.down();
      for (let i = 1; i <= 24; i++) {
        await page.mouse.move(b.x + (dx * i) / 24, b.y + (dy * i) / 24);
        await sleep(26);
      }
      await page.mouse.up();
      await sleep(200);
    },
    async wheel(selector, dy) {
      const b = await centre(selector);
      await glide(b.x, b.y);
      for (let i = 0; i < 6; i++) {
        await page.mouse.wheel({ deltaY: dy / 6 });
        await sleep(90);
      }
      await sleep(250);
    },
    /** Clicks a drawn node that is not the centre, to open a neighbour. */
    async clickCanvasNode() {
      const hit = await page.evaluate(() => {
        const c = document.querySelector('.net3d canvas');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        // The layout spreads around the middle; a point out on the ring is a neighbour.
        return { x: r.left + r.width * 0.70, y: r.top + r.height * 0.40, r };
      });
      if (!hit) throw new Error('No canvas');
      // Hover across the ring until a label appears, then click there.
      for (const [fx, fy] of [[0.70, 0.40], [0.66, 0.58], [0.34, 0.42], [0.50, 0.26], [0.74, 0.62],
                              [0.28, 0.62], [0.58, 0.72], [0.42, 0.30], [0.80, 0.50], [0.20, 0.44]]) {
        const p = await page.evaluate((a, b2) => {
          const r = document.querySelector('.net3d canvas').getBoundingClientRect();
          return { x: r.left + r.width * a, y: r.top + r.height * b2 };
        }, fx, fy);
        await glide(p.x, p.y);
        await sleep(420);
        const over = await page.evaluate(() => {
          const tip = document.querySelector('.net3d-tip b');
          if (!tip) return false;
          // Not the centre: clicking that would only reopen the page it is already on.
          return tip.textContent.trim() !== document.querySelector('h1')?.textContent.trim();
        });
        if (over) { await page.mouse.down(); await sleep(70); await page.mouse.up(); await sleep(300); return; }
      }
      throw new Error('No neighbour under the pointer');
    },
    /** Hovers across the 3D view until a tooltip shows, and stays there. */
    async hoverCanvasNode() {
      for (const [fx, fy] of [[0.62, 0.38], [0.36, 0.40], [0.70, 0.60], [0.30, 0.62], [0.50, 0.24], [0.80, 0.46], [0.22, 0.48], [0.56, 0.74]]) {
        const p = await page.evaluate((a, b2) => {
          const r = document.querySelector('.net3d canvas').getBoundingClientRect();
          return { x: r.left + r.width * a, y: r.top + r.height * b2 };
        }, fx, fy);
        await glide(p.x, p.y);
        await sleep(380);
        if (await page.evaluate(() => !!document.querySelector('.net3d-tip'))) return;
      }
    },
    async scroll(dy) {
      for (let i = 0; i < 8; i++) {
        await page.mouse.wheel({ deltaY: dy / 8 });
        await sleep(70);
      }
      await sleep(300);
    },
  };
  return d;
}

const main = async () => {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: 'new',
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
    args: ['--force-color-profile=srgb', '--hide-scrollbars', `--window-size=${W},${H}`],
  });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(CURSOR);
  page.on('console', (m) => m.type() === 'error' && console.warn('  page error:', m.text().slice(0, 110)));

  const state = { t0: Date.now(), cues: [], frames: [] };
  const client = await page.createCDPSession();
  let n = 0;
  client.on('Page.screencastFrame', ({ data, sessionId }) => {
    const file = `f${String(++n).padStart(5, '0')}.jpg`;
    writeFileSync(join(OUT, file), Buffer.from(data, 'base64'));
    state.frames.push({ t: Date.now() - state.t0, file });
    client.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  // A first paint before the camera rolls, so the recording does not open blank.
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2' });
  await sleep(1800);

  state.t0 = Date.now();
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 74, maxWidth: W, maxHeight: H, everyNthFrame: 2 });

  const d = makeDriver(page, state);
  for (const scene of SCENES) {
    console.log(`\n[${scene.name}]`);
    try {
      await scene.run(d);
    } catch (err) {
      console.log(`  SKIPPED rest of ${scene.name}: ${err.message}`);
    }
  }

  await sleep(600);
  await client.send('Page.stopScreencast').catch(() => {});
  if (state.cues.length) state.cues.at(-1).end = Date.now() - state.t0;
  const duration = state.frames.length ? state.frames.at(-1).t : 0;

  writeFileSync(join(OUT, 'take.json'), JSON.stringify({
    width: W, height: H, duration, base: BASE,
    cues: state.cues, frames: state.frames,
  }));
  await browser.close();
  console.log(`\n${state.frames.length} frames over ${(duration / 1000).toFixed(1)}s, ${state.cues.length} cues -> ${OUT}`);
};

main().catch((e) => { console.error(e); process.exit(1); });
