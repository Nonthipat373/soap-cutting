import test from 'node:test';
import assert from 'node:assert/strict';
import { Soap } from '../src/soap.js';
import { Knife } from '../src/knife.js';
import { Pieces, TABLE } from '../src/pieces.js';
import { shaper } from '../src/shape.js';

const SIZE = { W: 13, H: 7.5, D: 4, R: 1.9, B: 0.85 };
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

// Every triangle edge is met by its opposite, so there are no holes to see through.
// Points are matched loosely: neighbouring faces are clipped separately.
function gaps(geo) {
  const p = geo.attributes.position.array;
  const cap = geo.attributes.cap.array;
  let [vol, open] = [0, 0];
  const flow = [0, 0, 0];
  for (let i = 0; i < p.length; i += 9) {
    if (cap[i / 3] > 1.5) continue;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9);
    vol += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    const n = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
    n.forEach((x, k) => (flow[k] += x / 2));
  }
  open = Math.hypot(...flow); // the directed areas of a closed surface cancel out
  return { vol, open };
}

test('drawn solids are closed, face outward and have the right volume', () => {
  const build = shaper(SIZE);
  const soap = new Soap(SIZE);
  const freed = [];
  const whole = gaps(build(soap.parts[0]));
  assert.ok(whole.open < 0.02 && whole.vol > 0.85 * 13 * 7.5 * 4, JSON.stringify(whole));
  drag(soap, [[-3, 9], [-3, 7], [-1, 3]]);
  drag(soap, [[0, 9], [1, 6], [0, -1]]);
  drag(soap, [[8, 5], [0, 5.6], [-9, 4]], (p) => freed.push(p));
  assert.equal(freed.length, 3); // both chops reach below the slice
  let vol = 0;
  for (const part of [...soap.parts, ...freed]) {
    const g = gaps(build(part));
    assert.ok(g.open < 0.05, `open by ${g.open}`);
    vol += g.vol;
  }
  assert.ok(vol < whole.vol && vol > whole.vol * 0.98, `${vol} of ${whole.vol}`);
});

test('cut pieces always come to rest, on the table', async () => {
  const stuck = [];
  let [onBar, total] = [0, 0];
  for (let seed = 1; seed <= 24; seed++) {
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
      const x = (r() - 0.5) * 12;
      drag(soap, [[x, 9], [x + (r() - 0.5) * 2, 4], [x + (r() - 0.5) * 3, r() * 3 - 1]], add);
      run(10);
    }
    for (let y = 6; y > (seed % 3 ? 2 : -0.5); y -= 0.6 + r()) {
      drag(soap, [[9, y], [0, y + r() - 0.5], [-9, y]], add);
      run(30);
    }
    if (seed % 3 === 0) drag(soap, [[9, 0], [-9, 0]], add);
    run(60 * 9);
    if (pieces.awake) stuck.push(`seed ${seed} never settles`);
    for (const p of pieces.list) {
      const t = p.body.translation();
      const at = `seed ${seed}: ${t.x.toFixed(2)}, ${t.y.toFixed(2)}, ${t.z.toFixed(2)}`;
      total++;
      if (!p.body.isSleeping() && p.calm < 1) stuck.push(`restless ${at}`);
      if (Math.abs(t.z) < SIZE.D / 2 && soap.topAt(t.x) && t.y > soap.topAt(t.x)) onBar++;
      if (!(t.y > TABLE - 0.05)) stuck.push(`through the table ${at}`);
    }
    pieces.world.free();
  }
  console.log(`${total} pieces, ${stuck.length} bad, ${onBar} left on the bar`);
  assert.deepEqual(stuck, []);
  assert.ok(onBar / total < 0.03, `${onBar} of ${total} left lying on the bar`);
});
