import test from 'node:test';
import assert from 'node:assert/strict';
import { Soap, KERF } from '../src/soap.js';
import { Knife } from '../src/knife.js';
import { FORMS, form } from '../src/forms.js';

const SIZE = form('wide');
const seeded = (s) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const near = (a, b, tol, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a}, expected ${b}`);
const sum = (parts) => parts.reduce((s, p) => s + p.area, 0);

// Drag with the button held through [x, y] points, then let go.
function drag(soap, points, { frames = 14, knife = new Knife(soap) } = {}) {
  const got = { knife, freed: [], length: 0, board: 0, kinds: new Set(), flattest: 1, wasOut: false, early: false };
  const tick = (x, y) => {
    got.wasOut ||= !soap.topAt(x) && y < soap.high;
    const m = knife.move(1 / 60, x, y);
    got.freed.push(...m.freed);
    got.length += m.length;
    got.board += m.board;
    if (knife.stroke) got.kinds.delete(knife.stroke.kind); // kept in order of last use
    if (knife.stroke) got.kinds.add(knife.stroke.kind);
    if (knife.stroke?.kind === 'slice' && !got.wasOut) got.early = true;
    if (knife.stroke) got.flattest = Math.min(got.flattest, Math.abs(Math.sin(knife.roll)));
  };
  let [px, py] = points[0];
  knife.press(px, py);
  for (const [x, y] of points.slice(1)) {
    for (let k = 1; k <= frames; k++) tick(px + ((x - px) * k) / frames, py + ((y - py) * k) / frames);
    [px, py] = [x, y];
  }
  knife.release();
  for (let k = 0; k < 40; k++) tick(px, py);
  assert.equal(knife.stroke, null, 'the stroke ends');
  return got;
}
// x of the groove at height y: where the soap is missing along a level line.
function grooveAt(soap, y, from = -6, to = 6) {
  const hits = [];
  for (let x = from; x < to; x += 0.01)
    if (!soap.parts.some((p) => odd(p.rings, x * 1e4, y * 1e4))) hits.push(x);
  return hits.length ? hits[hits.length >> 1] : null;
}
function odd(rings, x, y) {
  let o = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i].Y > y !== r[j].Y > y && x < ((r[j].X - r[i].X) * (y - r[i].Y)) / (r[j].Y - r[i].Y) + r[i].X) o = !o;
  return o;
}

// The groove's x at every height, from the top down.
const trace = (soap, near, top = 7.4) => {
  const xs = [];
  for (let y = top; y > 0.1; y -= 0.1) {
    const x = grooveAt(soap, y, near - 3, near + 3);
    if (x === null) break;
    xs.push(x);
  }
  return xs;
};

test('a chop turns a little toward the hand, never much', () => {
  for (const way of [1, -1]) {
    const soap = new Soap(SIZE);
    drag(soap, [[0, 9], [0, 7.6], [5 * way, 0]], { frames: 40 });
    const xs = trace(soap, 0);
    assert.ok(xs.length > 65, 'down to the board');
    const end = xs.at(-1) * way;
    assert.ok(end > 0.8 && end < 1.9, `ends ${end} to the side`);
    xs.slice(5).forEach((x, k) => assert.ok(Math.abs(x - xs[k]) < 0.17, 'at most about 15 degrees, with no kinks'));
  }
});

test('waving sideways in the soap does not cut sideways', () => {
  const soap = new Soap(SIZE);
  const { length, kinds } = drag(soap, [[0, 9], [0, 5], [5, 5.1], [-5, 4.95], [4, 5]], { frames: 20 });
  assert.deepEqual([...kinds], ['chop']);
  near(length, 2.5, 0.35, 'as deep as the hand went and no more');
  for (const x of trace(soap, 0)) assert.ok(Math.abs(x) < 0.5, `groove at ${x}`);
});

test('after a small lift with the hand off to the side it stays in its groove', () => {
  const soap = new Soap(SIZE);
  const { knife } = drag(soap, [[0, 9], [0, 4], [2.5, 3.5], [2.6, 4.2], [2.5, 3], [2.5, -1]], { frames: 20 });
  assert.equal(soap.parts.length, 2, 'one groove, right through');
  assert.equal(knife.stroke, null);
});

test('on the soap it only ever chops, whichever way the hand sets off', () => {
  for (const path of [[[2, 7.6], [-9, 7.4]], [[2, 7.6], [-3, 6]], [[3, 4], [-3, 3]], [[0, 3], [5, 2]]])
    assert.ok(!drag(new Soap(SIZE), path).kinds.has('slice'), JSON.stringify(path));
});

test('pressed on the front, the knife starts at the top, not mid-soap', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[1, 4], [1, 2]]);
  assert.ok(grooveAt(soap, 6.5, 0, 2) !== null && grooveAt(soap, 4.5, 0, 2) === null);
});

test('from beside the soap it slices, and frees what it goes through', () => {
  const soap = new Soap(SIZE);
  for (const x of [-2, 3]) drag(soap, [[x, 9], [x, -1]]);
  assert.equal(soap.parts.length, 3, 'chopped to the board: three parts, still standing');
  const { kinds, freed } = drag(soap, [[8, 5], [-8, 5]], { frames: 40 });
  assert.deepEqual([...kinds], ['slice']);
  assert.equal(freed.length, 3);
  assert.ok(freed[0].centre[0] > freed[1].centre[0] && freed[1].centre[0] > freed[2].centre[0], 'in the order it meets them');
  near(soap.high, 5, 0.1);
});

test('a slice follows the hand too', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[8, 3], [0, 5.5], [-8, 3]], { frames: 40 });
  assert.ok(soap.topAt(0) > soap.topAt(4) + 0.7 && soap.topAt(0) > soap.topAt(-4) + 0.7);
});

// Regression: a slice kept turning into a chop part-way.
test('a hold that starts beside the soap slices until it is let go', () => {
  const paths = {
    'rises out over the top, then comes back down': [[8, 7], [2, 8.2], [0, 6], [-8, 5.5]],
    'skims just above the soap, then dips': [[8, 7.8], [3, 7.7], [1, 6.5], [-8, 6]],
    'turns steeply down in the soap': [[8, 6], [2, 6], [1.8, 2], [-8, 2]],
    'wobbles': [[8, 6], [4, 7.4], [2, 5], [0, 7.6], [-2, 5.5], [-8, 6.5]],
    'pulls back and goes on': [[8, 6], [0, 6], [2, 5], [-1, 4], [-8, 5]],
    'comes down on top from the air': [[8, 9], [2, 9], [2, 5], [-3, 5]],
  };
  for (const [what, path] of Object.entries(paths)) {
    const { kinds, flattest } = drag(new Soap(SIZE), path, { frames: 24 });
    assert.deepEqual([...kinds], ['slice'], what);
    assert.ok(flattest > 0.7, `${what}: the blade tipped up to ${flattest}`);
  }
});

test('any hold from beside the soap only slices; one on it chops until it has been out beside', () => {
  const r = seeded(11);
  for (let k = 0; k < 60; k++) {
    const soap = new Soap(SIZE);
    for (let j = 0; j < 3; j++) drag(soap, [[r() * 10 - 5, 9], [r() * 10 - 5, r() * 6]]);
    const rest = Array.from({ length: 5 }, () => [(r() - 0.5) * 18, r() * 10]);
    const side = drag(soap, [[r() < 0.5 ? 7.5 : -7.5, r() * 7], ...rest]);
    assert.ok(!side.kinds.has('chop'), `side ${k}`);
    if (!soap.topAt(0)) continue;
    const top = drag(soap, [[0, soap.topAt(0) + 0.05], ...rest]);
    assert.ok(!top.early, `top ${k}: sliced before it was out`);
    if (top.kinds.has('slice')) assert.equal([...top.kinds].at(-1), 'slice', `top ${k}: went back to chopping`);
  }
});

test('a chop that is dragged out beside the soap, still held, goes on as a slice', () => {
  const paths = {
    'out through the end': [[2, 9], [2, 5], [9, 4.8], [9, 2.5], [-8, 2.5]],
    'out through the other end': [[-2, 9], [-2, 5], [-9, 4.8], [-9, 2.5], [8, 2.5]],
    'from the board': [[1, 9], [1, -1], [9, -1], [9, 4], [-8, 4]],
    'after lifting it out': [[1, 9], [1, 3], [1, 9], [9, 9], [9, 4], [-8, 4]],
    'rising on the way out': [[1, 9], [1, 3], [9, 5], [-8, 5]],
  };
  for (const [what, path] of Object.entries(paths)) {
    const { kinds, freed } = drag(new Soap(SIZE), path, { frames: 24 });
    assert.deepEqual([...kinds], ['chop', 'slice'], what);
    assert.ok(freed.length >= 1, `${what}: ${freed.length} freed`);
  }
  // without a chop first: over the end in the air, down beside it, and in
  const { kinds, freed } = drag(new Soap(SIZE), [[3, 8.5], [9, 8.5], [9, 4], [-8, 4]], { frames: 24 });
  assert.deepEqual([...kinds], ['slice']);
  assert.equal(freed.length, 1);
});

test('a flick out and straight back in is a slice too', () => {
  for (const frames of [2, 3, 5]) {
    const { kinds, freed } = drag(new Soap(SIZE), [[3, 8], [3, 5], [8, 4.5], [-8, 3]], { frames });
    assert.equal([...kinds].at(-1), 'slice', `${frames} frames`);
    assert.ok(freed.length >= 1, `${frames} frames`);
  }
});

// Regression: the page looked for the stroke after it was already over, and threw.
test('a slice begun and finished within one slow frame still says what it was', () => {
  const star = form('star');
  const knife = new Knife(new Soap(star));
  knife.press(8, star.H - 0.1); // just the tip
  const m = knife.move(0.05, -9, star.H - 0.1);
  assert.ok(m.length > 0.1 && !knife.stroke, `all in one go: ${m.length}`);
  assert.equal(m.kind, 'slice');
});

test('leaving a chop by the side pulls the knife back out, it does not cut its way there', () => {
  const soap = new Soap(SIZE);
  const { length, kinds, freed } = drag(soap, [[2, 9], [2, 4], [9, 4]], { frames: 24 });
  assert.deepEqual([...kinds], ['chop']);
  assert.equal(freed.length, 0);
  near(length, 3.5, 0.35, 'only the way down');
});

test('passing high over the end of the soap does not end chopping', () => {
  const soap = new Soap(SIZE);
  const { kinds } = drag(soap, [[3, 9], [8, 9], [2, 9], [2, -1]], { frames: 24 });
  assert.deepEqual([...kinds], ['chop']);
  assert.equal(soap.parts.length, 2);
});

// Regression: the knife stayed stuck in the soap after the button came up.
test('a cut let go after the hand drew back a little is over', () => {
  for (const back of [0.03, 0.1, 0.2, 0.3]) {
    drag(new Soap(SIZE), [[1, 9], [1, 4], [1, 4 + back]]);
    drag(new Soap(SIZE), [[8, 4], [1, 4], [1 + back, 4]]);
    drag(new Soap(SIZE), [[-8, 4], [1, 4], [1 - back, 4]]);
  }
});

test('a slice goes on after the hand hesitates or backs up', () => {
  const soap = new Soap(SIZE);
  assert.equal(drag(soap, [[8, 5], [0, 5], [2.5, 5], [-8, 5]], { frames: 30 }).freed.length, 1);
});

test('pressing right at the end of the soap still slices, all the way from the edge', () => {
  const soap = new Soap(SIZE);
  const { kinds, freed } = drag(soap, [[6.2, 4], [-8, 4]], { frames: 40 });
  assert.deepEqual([...kinds], ['slice']);
  assert.equal(freed.length, 1);
});

test('the blade stays level all through a held slice, also once it is out the far side', () => {
  for (const way of [1, -1]) {
    const knife = new Knife(new Soap(SIZE));
    knife.press(9 * way, 5);
    for (let k = 0; k < 20; k++) knife.move(1 / 60, 9 * way, 5); // the blade comes level first
    let flattest = 1;
    for (let k = 1; k <= 120; k++) {
      knife.move(1 / 60, way * (9 - Math.min(18, k * 0.2)), 5 + Math.sin(k / 4) * 0.8);
      flattest = Math.min(flattest, Math.abs(Math.sin(knife.roll)));
    }
    assert.equal(knife.soap.parts.length, 1, 'the top came off');
    assert.ok(flattest > 0.7, `tipped up to ${flattest.toFixed(2)} going ${way > 0 ? 'left' : 'right'}`);
  }
});

test('a chop goes on after a small lift', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[1, 9], [1, 4], [1, 5], [1, -1]], { frames: 20 });
  assert.equal(soap.parts.length, 2);
});

test('a chop that is too shallow does not divide the slab below it', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[0, 9], [0, 6]]);
  assert.equal(drag(soap, [[8, 4.5], [-8, 4.5]], { frames: 40 }).freed.length, 1);
});

test('crossing chops cut out a wedge', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[-0.4, 8], [-0.4, 7.5], [2.5, 1]], { frames: 30 });
  const { freed } = drag(soap, [[0.4, 8], [0.4, 7.5], [-2.5, 1]], { frames: 30 });
  assert.equal(freed.length, 1);
});

test('a chop leaning out through the side near the end takes the corner off', () => {
  const soap = new Soap(SIZE);
  const { freed } = drag(soap, [[5.6, 9], [5.6, 7], [7, 2]], { frames: 30 });
  assert.equal(freed.length, 1);
  assert.equal(soap.parts.length, 1);
});

test('chop, lift, chop again without letting go', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[-3, 9], [-3, -1], [-3, 9], [2, 9], [2, -1]]);
  assert.equal(soap.parts.length, 3);
});

test('back and forth in one held stroke slices layer after layer', () => {
  const soap = new Soap(SIZE);
  const { freed } = drag(soap, [[9, 6], [-9, 6], [-9, 4.5], [9, 4.5], [9, 3], [-9, 3]], { frames: 30 });
  assert.equal(freed.length, 3);
  near(soap.high, 3, 0.1);
});

test('stopping half way leaves a slit; pulling out does not cut more', () => {
  const soap = new Soap(SIZE);
  const { freed, length } = drag(soap, [[8, 5], [0, 5], [8, 4.6]], { frames: 40 });
  assert.equal(freed.length, 0);
  near(length, 6.5, 0.4, 'only the way in');
});

test('let go nearly through and it snaps', () => {
  const soap = new Soap(SIZE);
  assert.equal(drag(soap, [[8, 5], [-6.1, 5]], { frames: 40 }).freed.length, 1);
});

test('along the board a slice frees everything', () => {
  const soap = new Soap(SIZE);
  drag(soap, [[0, 9], [0, -1]]);
  assert.equal(drag(soap, [[9, 0], [-9, 0]], { frames: 40 }).freed.length, 2);
  assert.equal(soap.left, 0);
});

test('hovering, clicking and moving beside the soap cut nothing', () => {
  const soap = new Soap(SIZE);
  const knife = new Knife(soap);
  for (let k = 0; k < 200; k++) knife.move(1 / 60, Math.sin(k) * 9, 4 + Math.cos(k * 1.7) * 5);
  drag(soap, [[1, 4], [1, 4]]);
  drag(soap, [[8, 4], [12, 1], [9, 6]]);
  drag(soap, [[0, 12], [3, 9]]);
  assert.equal(soap.left, 1);
});

for (const seed of [1, 2, 3, 4])
  test(`scribbling: soap is only ever lost to the groove (seed ${seed})`, () => {
    const r = seeded(seed);
    const soap = new Soap(SIZE);
    let [freed, length] = [0, 0];
    for (let k = 0; k < 40; k++) {
      const pts = Array.from({ length: 2 + Math.floor(r() * 4) }, () => [(r() - 0.5) * 20, r() * 11 - 1.5]);
      const g = drag(soap, pts, { frames: 6 + Math.floor(r() * 14) });
      freed += sum(g.freed);
      length += g.length;
      for (const p of [...soap.parts, ...g.freed]) assert.ok(p.area > 0 && p.rings[0].length > 2 && Number.isFinite(p.centre[0]));
      for (const p of soap.parts) assert.ok(p.stands, 'whatever stays is standing');
    }
    const total = sum(soap.parts) + freed + length * KERF;
    near(total, soap.whole, soap.whole * 0.01, 'soap accounted for');
  });

// Regression: the knife fell flat in the middle of chopping, because the piece it had
// just cut off fell away and left the hand beside the soap; and it jumped about.
test('chopping like people do, the knife stays upright and never jumps', () => {
  const r = seeded(5);
  const shake = (a) => (r() + r() + r() - 1.5) * a;
  let [chops, tipped, rough] = [0, 0, 0];
  for (const f of FORMS) for (let round = 0; round < 8; round++) {
    const soap = new Soap(f);
    const knife = new Knife(soap);
    let [hx, hy] = [0, f.H + 2];
    let [was, speed, handSpeed] = [null, null, null];
    let upright = false;
    const tick = (x, y) => {
      knife.move(1 / 60, x, y);
      const now = knife.shown;
      const v = was && [now.x - was.x, now.y - was.y];
      const h = [x - hx, y - hy];
      // a sudden change of speed that the hand did not make
      if (speed && handSpeed && Math.hypot(v[0] - speed[0], v[1] - speed[1]) > 1 + 1.5 * Math.hypot(h[0] - handSpeed[0], h[1] - handSpeed[1])) rough++;
      [was, speed, handSpeed, hx, hy] = [now, v, h, x, y];
      const near = [-0.8, -0.4, 0, 0.4, 0.8].some((d) => soap.topAt(x + d));
      return upright && near && Math.abs(knife.roll) > 1;
    };
    for (let c = 0; c < 6 && soap.left > 0.1; c++) {
      const lo = Math.min(...soap.parts.map((p) => p.box[0]));
      const hi = Math.max(...soap.parts.map((p) => p.box[2]));
      const [x, up, low, drift] = [lo + 0.5 + r() * Math.max(0.1, hi - lo - 1), f.H + 0.6 + r(), -1 + r() * 1.3, shake(1.2)];
      const [gx, gy] = [hx, hy];
      for (let i = 1; i <= 20; i++) tick(gx + ((x - gx) * i) / 20, gy + ((up - gy) * i) / 20);
      knife.press(x, up);
      const n = 14 + Math.floor(r() * 22);
      let [j, bad] = [0, false];
      const hold = (a, b) => {
        j = j * 0.8 + shake(0.08);
        const tip = tick(a + j, b);
        if (Math.abs(knife.roll) < 0.5) upright = knife.zone === 'top' || upright; // it may still be turning up from hovering
        bad ||= tip;
      };
      for (let i = 1; i <= n; i++) hold(x + (drift * i) / n, up + (low - up) * (i / n) ** 2 * (3 - (2 * i) / n));
      for (let i = 0; i < 10; i++) hold(x + drift, low + shake(0.05));
      if (r() < 0.5) for (let i = 1; i <= 15; i++) hold(x + drift, low + ((up - low) * i) / 15);
      knife.release();
      upright = false;
      for (let i = 0; i < 8; i++) tick(hx, hy);
      chops++;
      if (bad) tipped++;
    }
  }
  assert.ok(chops > 200, `${chops} chops`);
  assert.deepEqual({ tipped, rough }, { tipped: 0, rough: 0 }, `of ${chops} chops`);
});

test('after an end piece falls the hold goes on chopping', () => {
  for (const f of FORMS) {
    const soap = new Soap(f);
    const x = f.W / 2 - 0.7;
    const { kinds, knife } = drag(soap, [[x, f.H + 1], [x, -1], [x + 0.3, -1], [x + 0.2, f.H + 1], [0, f.H + 1], [0, -1]], { frames: 20 });
    assert.deepEqual([...kinds], ['chop'], f.id);
    assert.ok(Math.abs(knife.roll) < 0.6, `${f.id}: rolled to ${knife.roll}`);
  }
});

for (const f of FORMS) {
  const mid = f.H / 2;
  test(`${f.id}: stands, can be chopped in half and sliced away`, () => {
    const soap = new Soap(f);
    assert.ok(soap.parts.length === 1 && soap.parts[0].stands);
    near(soap.parts[0].box[1], 0, 0.001, 'sits on the board');
    near(soap.parts[0].box[0] + soap.parts[0].box[2], 0, 0.02, 'in the middle');
    const chop = drag(soap, [[0.1, f.H + 1.5], [0.1, -1]]);
    assert.deepEqual([...chop.kinds], ['chop']);
    assert.ok(chop.board === 1 && !chop.freed.length && soap.parts.length === 2, 'both halves stay up');
    const { kinds, freed } = drag(soap, [[f.W / 2 + 2, mid], [-f.W / 2 - 2, mid]], { frames: 40 });
    assert.deepEqual([...kinds], ['slice']);
    assert.ok(freed.length >= 2, `${freed.length} freed`);
    drag(soap, [[f.W / 2 + 2, 0], [-f.W / 2 - 2, 0]], { frames: 40 });
    assert.equal(soap.left, 0);
  });

  test(`${f.id}: chopping anywhere along it goes down to the board`, () => {
    for (let x = -f.W / 2 + 0.4; x < f.W / 2 - 0.3; x += 0.55) {
      const soap = new Soap(f);
      const { kinds, freed } = drag(soap, [[x, f.H + 1.5], [x, -1]]);
      assert.deepEqual([...kinds], ['chop'], `at ${x}`);
      for (let y = 0.1; y < f.H; y += 0.1) assert.ok(!soap.parts.some((p) => p.has(x, y)), `soap left at ${x}, ${y}`);
      assert.ok(soap.parts.length + freed.length >= 2, `at ${x}`);
    }
  });

  test(`${f.id}: pressed anywhere above the soap and pulled down, it chops`, () => {
    for (let x = -f.W / 2 + 0.4; x < f.W / 2 - 0.3; x += 0.45)
      for (const over of [0.3, 0.8, 1.5, 2.5]) {
        const soap = new Soap(f);
        const y = soap.topAt(x) + over;
        const { kinds } = drag(soap, [[x, y], [x, y - over - 2]]);
        assert.deepEqual([...kinds], ['chop'], `${over} above it at ${x}`);
      }
  });

  test(`${f.id}: a slice goes right across, gaps and all, even when flicked`, () => {
    for (const frames of [3, 8, 30]) {
      const soap = new Soap(f);
      const y = 1.2; // below the arms of the star: two legs
      drag(soap, [[f.W / 2 + 2, y], [-f.W / 2 - 2, y]], { frames });
      for (let x = -f.W / 2; x < f.W / 2; x += 0.1) assert.ok(!soap.parts.some((p) => p.has(x, y + 0.3)), `soap left at ${x}`);
      near(soap.high, y, 0.1);
    }
  });

  test(`${f.id}: scribbling keeps the rules and loses no soap`, () => {
    const r = seeded(f.id.length * 7);
    for (let round = 0; round < 3; round++) {
      const soap = new Soap(f);
      let [freed, length] = [0, 0];
      for (let k = 0; k < 12 && soap.left > 0.05; k++) {
        const pts = Array.from({ length: 2 + Math.floor(r() * 4) }, () => [(r() - 0.5) * 18, r() * 12 - 1.5]);
        const g = drag(soap, pts, { frames: 6 + Math.floor(r() * 14) });
        if (g.kinds.has('slice')) assert.equal([...g.kinds].at(-1), 'slice');
        freed += sum(g.freed);
        length += g.length;
        for (const p of soap.parts) assert.ok(p.stands);
      }
      near(sum(soap.parts) + freed + length * KERF, soap.whole, soap.whole * 0.01, 'soap accounted for');
    }
  });
}
