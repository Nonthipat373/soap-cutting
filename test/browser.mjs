// Drives the built page in real Chrome with the mouse and with touch.
// Pictures go to .shots/. Usage: node test/browser.mjs play|soaps|deal|touch|sides|sound|shape:star
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import puppeteer from 'puppeteer-core';
import { FORMS, form } from '../src/forms.js';
import { K } from '../src/soap.js';

const part = process.argv[2];
const url = process.env.URL ?? pathToFileURL('docs/index.html').href;
const shaped = (id) => `${url}?shape=${id}`; // the wide bar unless a check says otherwise
const executablePath = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
await mkdir('.shots', { recursive: true });
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--mute-audio', '--hide-scrollbars'] });
// If the page freezes, close our own browser and say so.
setTimeout(() => {
  console.log(`${part}: gave up after 40 s`);
  browser.process().kill('SIGKILL');
  process.exit(1);
}, 40000).unref();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const S = (p) => p.evaluate(() => window.__soap.state());
const until = async (p, f, ms = 12000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(40)) if (f(await S(p))) return S(p);
  assert.fail(`timed out: ${f} ${JSON.stringify(await S(p))}`);
};
const shot = (p, name) => p.screenshot({ path: `.shots/${name}.png` });

async function open(viewport, to = shaped('wide')) {
  const p = await browser.newPage();
  const problems = [];
  p.on('pageerror', (e) => problems.push(String(e)));
  p.on('console', (m) => ['error', 'warn'].includes(m.type()) && problems.push(m.text()));
  p.on('request', (r) => r.url().startsWith('http') && !url.startsWith('http') && problems.push(`network: ${r.url()}`));
  await p.setViewport(viewport);
  await p.goto(to);
  await until(p, (s) => s.phase === 'play');
  return { p, problems };
}
const screen = (p, ...at) => p.evaluate((a) => window.__soap.screen(...a), at);
// Drag through points given in soap units: x across, y up from the board, z toward us.
async function drag(p, points, steps = 10, mid) {
  const [a, ...rest] = await Promise.all(points.map((q) => screen(p, ...q)));
  await p.mouse.move(...a);
  await p.mouse.down();
  for (const q of rest) await p.mouse.move(...q, { steps });
  if (mid) await shot(p, mid);
  await p.mouse.up();
  await until(p, (s) => !s.stroke);
}
async function layout(p, name) {
  const bad = await p.evaluate(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
    const bs = [...document.querySelectorAll('button')].map((b) => [b, b.getBoundingClientRect()]);
    for (const [b, r] of bs) {
      if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) out.push(`off screen: ${b.title || b.textContent}`);
      if (r.height < 40 || r.width < 40) out.push(`too small: ${b.title || b.textContent} ${r.width}x${r.height}`);
      for (const [c, s] of bs)
        if (b !== c && r.left < s.right - 1 && s.left < r.right - 1 && r.top < s.bottom - 1 && s.top < r.bottom - 1) out.push('buttons overlap');
    }
    const hint = document.querySelector('#hint').getBoundingClientRect();
    for (const [b, r] of bs) if (hint.left < r.right && r.left < hint.right && hint.top < r.bottom && r.top < hint.bottom) out.push(`hint covers ${b.title || b.textContent}`);
    const [w, h] = window.__soap.state().size;
    for (const x of [-w / 2, w / 2]) for (const y of [0, h]) {
      const [a, b] = window.__soap.screen(x, y);
      if (a < 0 || a > innerWidth || b < 0 || b > innerHeight) out.push(`soap off screen at ${x},${y}`);
    }
    return out;
  });
  assert.deepEqual(bad, [], name);
}
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b}`);

try {
  if (part === 'play') {
    const { p, problems } = await open({ width: 1280, height: 800 });
    await layout(p, '1280x800');
    await shot(p, '1-start');
    await p.mouse.move(...(await screen(p, -2, 7.5, 0)));
    await p.mouse.move(...(await screen(p, 2, 7.5, 0)), { steps: 8 });
    await wait(250);
    await shot(p, '2-aim');
    assert.equal((await S(p)).left, 1, 'hovering must not cut');

    // on the soap: a chop that goes where the hand goes
    const at = (x, y) => p.evaluate((a, b) => window.__soap.solidAt(a, b), x, y);
    await drag(p, [[2.6, 7.6, 0], [2.6, 7, 0], [4.1, 4, 0], [3.4, 1.5, 0]], 12, '3-chopping');
    let s = await S(p);
    assert.equal(s.pieces, 0, 'a chop alone frees nothing');
    assert.ok(s.left < 1);
    assert.equal(s.audio, 'running');
    const groove = async (y, from, to) => {
      for (let x = from; x < to; x += 0.02) if (!(await at(x, y))) return x;
      return NaN;
    };
    near(await groove(1.8, 2, 5), 3.3, 0.45, 'turns a little toward the hand, no more');
    await drag(p, [[0.6, 9], [0.6, 7.6], [0, 4], [0.7, -0.5]], 8); // to the board
    await drag(p, [[-1.2, 9], [-1.2, 7.4], [-2.4, 1.5]], 8);
    await drag(p, [[-4.6, 9], [-4.4, 7], [-3.8, -0.5]], 8);
    await drag(p, [[-3, 5], [-3, 4.2]], 8); // pressed on the front: cuts from the top, a little
    s = await S(p);
    await shot(p, '4-chopped');
    assert.equal(s.parts, 2, 'cut through to the board');
    assert.equal(s.pieces, 1, 'the round-bottomed end cannot stand by itself, so it falls');
    assert.ok(!(await at(-3, 7.3)) || Number.isFinite(await groove(7.2, -3.3, -2.7)), 'starts at the top');
    await shot(p, '4-chopped');
    // sideways across the front of the soap must still be a chop
    const before = (await S(p)).pieces;
    const [a, b] = [await screen(p, 5, 6), await screen(p, -5, 5.9)];
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move(...b, { steps: 12 });
    assert.notEqual((await S(p)).stroke, 'slice', 'no slicing from on top of the soap');
    await p.mouse.up();
    await until(p, (x) => !x.stroke);
    assert.equal((await S(p)).pieces, before);

    // from beside it: a slice, also free
    await drag(p, [[8, 5], [2, 5.4], [-0.5, 5.2]], 14, '5-slicing');
    s = await S(p);
    assert.ok(s.pieces >= 2, `sections passed come off: ${s.pieces}`);
    await shot(p, '6-half-slice');
    await drag(p, [[8, 5.2], [-8.5, 5]], 24);
    s = await S(p);
    assert.ok(s.pieces >= 5 && s.high < 5.6, `${s.pieces} pieces, ${s.high} high`);
    s = await until(p, (x) => !x.moving);
    await shot(p, '7-settled');
    assert.ok(s.lowest > -0.9, `nothing under the table: ${s.lowest}`);

    // slice the rest away, back and forth with the button held
    const ys = [4, 3, 2, 1.1, 0];
    await drag(p, ys.flatMap((y, k) => (k % 2 ? [[-9, y], [9, y]] : [[9, y], [-9, y]])), 16, '8-pile');
    s = await S(p);
    assert.ok(s.left < 0.05, `the bar can be finished: ${s.left}`);
    if (s.moving) await until(p, (x) => !x.moving || x.phase !== 'play');
    await shot(p, '9-all');
    console.log(`play: ${s.pieces} pieces, ${s.fps.toFixed(0)} fps while falling`);
    assert.ok(s.fps > 50, `fps ${s.fps}`);
    await until(p, (x) => x.phase === 'play' && x.pieces === 0 && x.left === 1);
    await until(p, (x) => x.idle);
    assert.deepEqual(problems, []);
  }

  if (part === 'soaps') {
    const { p, problems } = await open({ width: 1440, height: 900 });
    for (const k of [2, 3, 4]) {
      await p.click(`#soaps button:nth-child(${k})`);
      for (const x of [3.6, 1.2, -2]) await drag(p, [[x, 8, 0], [x + 0.2, 6, 0], [x - 0.6, 2, 0]], 6);
      await drag(p, [[8, 5.5], [0, 5], [-9, 5.6]], 14);
      assert.equal((await S(p)).pieces, 4);
      await wait(250);
      await shot(p, `soap${k}`);
      await p.click('#fresh');
      await until(p, (x) => x.phase === 'play' && x.pieces === 0);
    }
    // awkward input: clicks, dragging up, in the air, beside the soap, off the window
    await p.mouse.click(700, 300);
    for (const q of [[[0, 3], [0, 9]], [[-12, 3], [-13, 3]], [[12, 12], [12, -2]], [[-9, 2], [-10, 2]], [[0, 11], [4, 9]]]) await drag(p, q, 3);
    assert.equal((await S(p)).left, 1, 'nothing cut');
    await p.mouse.move(700, 100);
    await p.mouse.down();
    for (let i = 0; i < 60; i++) await p.mouse.move(720 + 700 * Math.sin(i * 1.9), 420 + 400 * Math.cos(i * 2.7));
    await p.mouse.up();
    await until(p, (x) => !x.stroke);
    await shot(p, 'scribble');
    // an unsteady slice: over the top, down, steep, back a little. Never a chop.
    await p.click('#fresh');
    await until(p, (x) => x.phase === 'play' && x.left === 1);
    const seen = new Set();
    await p.mouse.move(...(await screen(p, 8, 6.5)));
    await wait(200); // a real hand takes a moment to get there, and the knife turns to face the soap
    await p.mouse.down();
    for (const q of [[4, 7.8], [2, 8], [0.5, 5.5], [0, 2.5], [1, 4], [-3, 5], [-4, 7.9], [-9, 5]]) {
      const [x, y] = await screen(p, ...q);
      for (let k = 0; k < 4; k++) {
        await p.mouse.move(x + k, y, { steps: 2 });
        const { stroke, roll } = await S(p);
        if (stroke) seen.add(stroke);
        assert.ok(Math.abs(Math.sin(roll)) > 0.7, `blade tipped up at ${q}: ${roll}`);
      }
    }
    await shot(p, 'wobble');
    await p.mouse.up();
    await until(p, (x) => !x.stroke);
    assert.deepEqual([...seen], ['slice']);
    // chop part-way, out beside the soap without letting go, and back through: a slice
    await p.click('#fresh');
    await until(p, (x) => x.phase === 'play' && x.left === 1);
    const order = [];
    await p.mouse.move(...(await screen(p, 2.5, 8.5)));
    await p.mouse.down();
    for (const q of [[2.5, 5], [5, 4.8], [8.5, 4.6], [8.5, 2.8], [5, 2.8], [1, 2.8], [-3, 2.8], [-8.5, 2.8]]) {
      await p.mouse.move(...(await screen(p, ...q)), { steps: 6 });
      const { stroke, zone } = await S(p);
      if (stroke && stroke !== order.at(-1)) order.push(stroke);
      if (q[0] === 8.5 && q[1] === 2.8) {
        assert.equal(zone, 'side');
        await until(p, (x) => Math.abs(Math.sin(x.roll)) > 0.95);
        await shot(p, 'chop-to-slice-1');
      }
      if (q[0] === 1) await shot(p, 'chop-to-slice-2');
    }
    await p.mouse.up();
    await until(p, (x) => !x.stroke);
    assert.deepEqual(order, ['chop', 'slice']);
    // two quick flicks, faster than the screen redraws
    await p.click('#fresh');
    await until(p, (x) => x.phase === 'play' && x.left === 1);
    for (const x of [-2, 2]) await drag(p, [[x, 9], [x, -0.5]], 1);
    assert.equal((await S(p)).parts, 3, 'a flick is a full chop');
    await p.click('#mute');
    assert.equal(await p.$eval('#mute', (b) => b.textContent), 'เปิดเสียง');
    assert.deepEqual(problems, []);
  }

  // every shape: fits on a phone and a desktop, chops, slices, can be finished
  if (part.startsWith('shape:')) {
    const { id, W, H } = form(part.slice(6));
    const { p, problems } = await open({ width: 390, height: 844, deviceScaleFactor: 2 }, shaped(id));
    await layout(p, `${id} on a phone`);
    await p.setViewport({ width: 1000, height: 700 });
    await wait(150);
    await layout(p, `${id} on a desktop`);
    assert.equal((await S(p)).shape, id);
    await shot(p, `shape-${id}-1`);
    await p.evaluate((y) => new Promise((done) => requestAnimationFrame(() => { // the very top sliced off within one slow frame
      for (const end = performance.now() + 80; performance.now() < end;);
      const c = document.querySelector('#stage');
      const [a, b] = [window.__soap.screen(8, y), window.__soap.screen(-8, y)];
      const send = (type, [clientX, clientY]) => c.dispatchEvent(new PointerEvent(type, { clientX, clientY, pointerId: 1, pointerType: 'mouse' }));
      c.setPointerCapture = () => {};
      send('pointerdown', a);
      send('pointermove', b);
      done();
    })), H - 0.1);
    await wait(200);
    await p.evaluate(() => document.querySelector('#stage').dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 })));
    await until(p, (x) => !x.stroke);
    assert.ok((await S(p)).left < 1, 'the top was cut');
    const top = (x) => p.evaluate((a) => window.__soap.topAt(a), x);
    // chop the end off and hold on, an unsteady hand: the knife stays upright, no skips
    await p.click('#fresh');
    await until(p, (x) => x.phase !== 'play');
    await until(p, (x) => x.phase === 'play');
    const end = W / 2 - 0.9;
    await p.mouse.move(...(await screen(p, end, H + 1)), { steps: 4 });
    await wait(250);
    await p.evaluate(() => {
      const log = (window.__log = []);
      const look = () => {
        const { shown, roll } = window.__soap.state();
        log.push([...shown, roll]);
        requestAnimationFrame(look);
      };
      look();
    });
    await p.mouse.down();
    for (const [x, y] of [[end, H * 0.5], [end + 0.1, -0.5], [end + 0.35, -0.6], [end + 0.2, -0.4], [end + 0.3, H + 1], [0.4, H + 1.2], [0.3, H * 0.5], [0.5, -0.6]])
      await p.mouse.move(...(await screen(p, x, y)), { steps: 9 });
    await wait(120);
    await shot(p, `shape-${id}-hold`);
    const log = await p.evaluate(() => window.__log);
    await p.mouse.up();
    const lean = Math.max(...log.map((l) => Math.abs(l[2])));
    const skip = Math.max(...log.slice(1).map((l, k) => Math.hypot(l[0] - log[k][0], l[1] - log[k][1])));
    assert.ok(lean < 1, `${id}: the knife leaned to ${lean}`);
    assert.ok(skip < 4, `${id}: the knife skipped ${skip}`);
    console.log(`${part}: leaned at most ${((lean * 180) / Math.PI).toFixed(0)} degrees, moved at most ${skip.toFixed(1)} in a frame`);
    await until(p, (x) => !x.stroke);
    await p.click('#fresh');
    await until(p, (x) => x.phase !== 'play');
    await until(p, (x) => x.phase === 'play');
    for (const x of [W * 0.17, -W * 0.15]) await drag(p, [[x, (await top(x)) + 1], [x, H * 0.5], [x, -0.8]], 8);
    let s = await S(p);
    assert.ok(s.parts + s.pieces >= 3, `${id}: ${s.parts} parts, ${s.pieces} pieces after two chops`);
    await drag(p, [[W / 2 + 1.5, H * 0.45], [-W / 2 - 1.5, H * 0.45]], 14);
    s = await S(p);
    assert.ok(s.pieces >= 2 && s.high < H * 0.45 + 0.6, `${id}: ${s.pieces} pieces, ${s.high} high`);
    await wait(300);
    await shot(p, `shape-${id}-2`);
    await drag(p, [[W / 2 + 1.5, 0], [-W / 2 - 1.5, 0]], 14);
    assert.ok((await S(p)).left < 0.05, `${id}: can be finished`);
    await until(p, (x) => x.phase === 'play' && x.pieces === 0 && x.left === 1);
    assert.deepEqual(problems, []);
  }

  // new bars: all shapes come up, never the same twice running
  if (part === 'deal') {
    const { p, problems } = await open({ width: 900, height: 640 }, url);
    const seen = [(await S(p)).shape];
    while (seen.length < FORMS.length * 2) {
      await p.click('#fresh');
      await until(p, (x) => x.phase !== 'play');
      seen.push((await until(p, (x) => x.phase === 'play')).shape);
    }
    console.log(`deal: ${seen.join(' ')}`);
    for (const half of [seen.slice(0, FORMS.length), seen.slice(FORMS.length)]) assert.equal(new Set(half).size, FORMS.length);
    seen.forEach((id, k) => assert.notEqual(id, seen[k - 1]));
    assert.deepEqual(problems, []);
  }

  if (part === 'touch')
    for (const [w, h] of [[390, 844], [360, 640], [844, 390]]) {
      const { p, problems } = await open({ width: w, height: h, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
      await layout(p, `${w}x${h}`);
      const swipe = async (a, b) => {
        const [q, r] = [await screen(p, ...a), await screen(p, ...b)];
        await p.touchscreen.touchStart(...q);
        for (let k = 1; k <= 12; k++) await p.touchscreen.touchMove(q[0] + ((r[0] - q[0]) * k) / 12, q[1] + ((r[1] - q[1]) * k) / 12);
        await p.touchscreen.touchEnd();
        await until(p, (s) => !s.stroke);
      };
      await swipe([1, 8.2], [1.6, 2]);
      await swipe([-2, 8.2], [-2.6, 2]);
      await swipe([7.2, 5.2], [-7.2, 5.4]);
      assert.equal((await S(p)).pieces, 3, 'finger works like the mouse');
      await wait(200);
      await shot(p, `phone${w}`);
      assert.deepEqual(problems, []);
      await p.close();
    }

  // On a phone held upright there must be room for a finger beside every soap, clear
  // of the edge of the screen, where a swipe means "back".
  if (part === 'sides') {
    const phone = (width, height) => ({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const room = async (p) => {
      const { shape } = await S(p);
      const { rings, depths } = form(shape);
      const points = rings.flatMap((ring, k) => ring.flat().filter((_, i) => i % 3 === 0)
        .flatMap((q) => [-1, 1].map((way) => [q.X / K, Math.max(0, q.Y / K), way * depths[k]])));
      const [from, to] = await p.evaluate((all) => {
        const xs = all.map((q) => window.__soap.screen(...q)[0]);
        return [Math.min(...xs), Math.max(...xs)];
      }, points);
      const { width } = p.viewport();
      const found = `${shape} at ${width}: ${from.toFixed(0)} px left, ${(width - to).toFixed(0)} px right, soap ${(to - from).toFixed(0)} px`;
      console.log(`  ${found}`);
      assert.ok(Math.min(from, width - to) >= 78, `too little room beside it: ${found}`);
      assert.ok(to - from >= 150, `too small to aim at: ${found}`);
      return [from, to];
    };
    for (const f of FORMS) {
      const { p, problems } = await open(phone(360, 640), shaped(f.id));
      await room(p);
      await p.setViewport(phone(390, 844)); // turned or resized while playing
      await wait(150);
      const [from] = await room(p);
      const y = (await screen(p, 0, f.H * 0.45))[1];
      await p.touchscreen.touchStart(from / 2, y);
      for (let x = from / 2; x < 200; x += 12) await p.touchscreen.touchMove(x, y);
      const s = await S(p);
      assert.deepEqual([s.zone, s.stroke], ['side', 'slice'], `${f.id}: starting beside it slices`);
      await p.touchscreen.touchEnd();
      await until(p, (now) => !now.stroke);
      await shot(p, `sides-${f.id}`);
      assert.deepEqual(problems, []);
      await p.close();
    }
    // and after the soap has been swapped for another shape
    const { p } = await open(phone(390, 844), url);
    for (let k = 0; k < 3; k++) {
      await p.evaluate(() => document.querySelector('#fresh').click());
      await until(p, (s) => s.phase !== 'play');
      await until(p, (s) => s.phase === 'play');
      await room(p);
    }
    await p.close();
  }

  // Rendered offline: present, not clipped, stops when it should.
  if (part === 'sound') {
    const p = await browser.newPage();
    const { outputFiles } = await build({ entryPoints: ['src/audio.js'], bundle: true, format: 'iife', globalName: 'A', write: false });
    await p.evaluate(outputFiles[0].text + ';window.A = A');
    const snd = await p.evaluate(async () => {
      const ctx = new OfflineAudioContext(2, 44100 * 1.5, 44100);
      const a = new window.A.SoapAudio(ctx);
      const at = (t, f) => ctx.suspend(t).then(() => (f(), ctx.resume()));
      for (let k = 0; k < 24; k++) at(0.1 + k * 0.03, () => { a.scrape(30); a.crunch(8, 0); a.land(16, 0.2, 2); if (k % 6 === 0) { a.snap(2, 0); a.board(0); } });
      at(0.85, () => a.scrape(0));
      const d = (await ctx.startRendering()).getChannelData(0);
      const peak = (f, t) => { let m = 0; for (let i = f * 44100; i < t * 44100; i++) m = Math.max(m, Math.abs(d[i | 0])); return +m.toFixed(3); };
      return { before: peak(0, 0.08), during: peak(0.1, 0.85), after: peak(1.3, 1.5) };
    });
    console.log('sound peaks', snd);
    assert.ok(snd.before < 0.001 && snd.during > 0.1 && snd.during < 1 && snd.after < 0.01, JSON.stringify(snd));
  }
  console.log(`${part}: passed in ${(performance.now() / 1000).toFixed(1)} s`);
} catch (e) {
  console.log(`${part}: FAILED`, e);
  process.exitCode = 1;
}
// Chrome sometimes never answers a polite close; do not let that fail the run.
await Promise.race([browser.close(), wait(2000)]);
browser.process()?.kill('SIGKILL');
process.exit();
