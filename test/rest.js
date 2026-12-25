// Cut a soap up at random, many times, and see where the pieces end up. One shape per
// process (SHAPE=star), so that run-node.mjs can do them side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Soap } from '../src/soap.js';
import { Knife } from '../src/knife.js';
import { form } from '../src/forms.js';
import { Pieces, TABLE } from '../src/pieces.js';

const SIZE = form(process.env.SHAPE ?? 'wide');
const SEEDS = +(process.env.SEEDS ?? 24);
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const mesh = () => ({ position: { set() {} }, quaternion: { set() {} } });
function drag(soap, points, onFree = () => {}) {
  const knife = new Knife(soap);
  let [px, py] = points[0];
  const tick = (x, y) => knife.move(1 / 60, x, y).freed.forEach(onFree);
  knife.press(px, py);
  for (const [x, y] of points.slice(1)) {
    for (let k = 1; k <= 20; k++) tick(px + ((x - px) * k) / 20, py + ((y - py) * k) / 20);
    [px, py] = [x, y];
  }
  knife.release();
  for (let k = 0; k < 30; k++) tick(px, py);
}

test(`${SIZE.id}: cut pieces always come to rest, on the table`, async () => {
  const stuck = [];
  let [onBar, total] = [0, 0];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const r = seeded(seed);
    const pieces = await Pieces.load(SIZE);
    const soap = new Soap(SIZE);
    const add = (part) => {
      const [a, b, c, d] = part.box;
      const out = r() < 0.7 ? 1 : -1;
      pieces.add(part, mesh(), [(a + c) / 2, (b + d) / 2, 0], [r() * 4 - 2, 3.2 + r() * 1.6, out * (3 + r() * 2)], [out * (1.5 + r() * 2.5), r() - 0.5, r()], out);
    };
    const run = (n) => {
      pieces.setBar(soap.parts);
      for (let i = 0; i < n; i++) pieces.step(1 / 60, soap, () => {});
    };
    for (let k = 0; k < 7; k++) {
      const x = (r() - 0.5) * (SIZE.W - 1);
      drag(soap, [[x, SIZE.H + 1.5], [x + (r() - 0.5) * 2, 4], [x + (r() - 0.5) * 3, r() * 3 - 1]], add);
      run(10);
    }
    for (let y = SIZE.H - 1.5; y > (seed % 3 ? 2 : -0.5); y -= 0.6 + r()) {
      drag(soap, [[9, y], [0, y + r() - 0.5], [-9, y]], add);
      run(30);
    }
    if (seed % 3 === 0) drag(soap, [[9, 0], [-9, 0]], add);
    run(60 * 9);
    // Now and then one slips late, and rest is judged over a second: allow 3 s more.
    for (let i = 0; i < 180 && pieces.awake; i++) pieces.step(1 / 60, soap, () => {});
    if (pieces.awake) stuck.push(`seed ${seed} never settles`);
    for (const p of pieces.list) {
      const t = p.body.translation();
      const at = `seed ${seed}: ${t.x.toFixed(2)}, ${t.y.toFixed(2)}, ${t.z.toFixed(2)}`;
      total++;
      if (!p.body.isSleeping() && p.calm < 1) stuck.push(`restless ${at}`);
      if (Math.abs(t.z) < SIZE.D / 2 && soap.topAt(t.x) && t.y > soap.topAt(t.x)) onBar++;
      if (Math.hypot(t.x, t.z) > 45) stuck.push(`shot off ${at}`);
      if (!(t.y > TABLE - 0.05)) stuck.push(`through the table ${at}`);
    }
    pieces.world.free();
  }
  console.log(`${SIZE.id}: ${total} pieces, ${stuck.length} bad, ${onBar} left on the bar`);
  assert.deepEqual(stuck, []);
  assert.ok(onBar / total < 0.03, `${onBar} of ${total} left lying on the bar`);
});
