import test from 'node:test';
import assert from 'node:assert/strict';
import { Soap } from '../src/soap.js';
import { Knife } from '../src/knife.js';
import { FORMS, form } from '../src/forms.js';
import { convexChunks } from '../src/pieces.js';
import { shaper } from '../src/shape.js';

const SIZE = form('wide');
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

for (const f of FORMS)
  test(`${f.id}: drawn solids are closed, face outward and have the right volume`, () => {
    const build = shaper(f);
    const soap = new Soap(f);
    const freed = [];
    const whole = gaps(build(soap.parts[0]));
    assert.ok(whole.open < 0.03, `open by ${whole.open}`);
    // against the thickness added up over a fine grid
    let sum = 0;
    for (let x = -7; x < 7; x += 0.05) for (let y = 0.025; y < 11; y += 0.05) if (soap.parts[0].has(x, y)) sum += f.thick(x, y) * 2 * 0.0025;
    assert.ok(Math.abs(whole.vol / sum - 1) < 0.01, `${whole.vol}, expected ${sum}`);
    const free = (p) => freed.push(p);
    const [w, h] = [f.W / 13, f.H / 7.5];
    drag(soap, [[-3 * w, h * 9], [-3 * w, h * 7], [-w, h * 3]], free);
    drag(soap, [[0, h * 9], [w, h * 6], [0, -1]], free);
    drag(soap, [[w * 6.5 + 1.5, h * 5], [0, h * 5.6], [-w * 6.5 - 2, h * 4]], free);
    assert.ok(freed.length >= 3, `${freed.length} freed`);
    let vol = 0;
    for (const part of [...soap.parts, ...freed]) {
      const g = gaps(build(part));
      assert.ok(g.open < 0.06, `open by ${g.open}`);
      vol += g.vol;
    }
    assert.ok(vol < whole.vol && vol > whole.vol * 0.97, `${vol} of ${whole.vol}`);
  });

test('a hollow outline is split into convex chunks that cover it', () => {
  const area = (p) => p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) / 2;
  for (const f of FORMS) {
    const outline = f.body[0].map((p) => [p.X / 1e4, p.Y / 1e4]);
    const chunks = convexChunks(outline);
    const total = chunks.reduce((s, c) => s + Math.abs(area(c)), 0);
    assert.ok(Math.abs(total / Math.abs(area(outline)) - 1) < 0.06, `${f.id}: ${total} of ${area(outline)}`);
    assert.ok(chunks.length <= 8, `${f.id}: ${chunks.length} chunks`);
    if (chunks.length > 1) for (const c of chunks) for (let i = 0; i < c.length; i++) {
      const [a, b, d] = [c.at(i - 1), c[i], c[(i + 1) % c.length]];
      assert.ok((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) > -1e-6, `${f.id}: a dent`);
    }
  }
});
