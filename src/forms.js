// The shapes a bar of soap comes in. Each is an outline seen from the front plus how
// its thickness swells from that outline to the middle: a softened edge on most, all
// the way in on the ball. Those that would touch the board at a point sit in it a
// little, so they have a foot to stand on.
import { K, both, grow, trim } from './soap.js';

const path = (pts) => pts.map(([x, y]) => ({ X: Math.round(x * K), Y: Math.round(y * K) }));
const circle = (r, cx = 0, cy = 0, n = 96) =>
  path(Array.from({ length: n }, (_, k) => [cx + r * Math.cos((k / n) * 2 * Math.PI), cy + r * Math.sin((k / n) * 2 * Math.PI)]));

class Form {
  // outline(inset) → paths; rim(x, y) → [distance in from the outline, direction out of it]
  constructor({ id, D, B, bands = 5, sink = 0, grip = 0, front = D / 2, face = D / 2 - 0.01, label, frame }, outline, rim) {
    const [edge] = outline(0);
    const xs = edge.map((p) => p.X / K);
    Object.assign(this, {
      id, D, B, bands, rim,
      grip, // how far off its foot a part may lean and still stay up
      front, // the upright plane the hand moves in when it is beside the soap
      face, // the name is pressed in where the surface is at least this far forward
      frame, // the pressed line around the name
      label, // where the name goes: middle, height and widest
      W: Math.max(...xs) - Math.min(...xs),
      H: Math.max(...edge.map((p) => p.Y)) / K,
      outline,
    });
    const step = (k) => (k / bands) * (Math.PI / 2);
    this.insets = Array.from({ length: bands + 1 }, (_, k) => B * (1 - Math.cos(step(k))));
    this.depths = this.insets.map((_, k) => D / 2 - B + B * Math.sin(step(k)));
    this.rings = this.insets.map(outline);
    const above = path([[-50, 0], [50, 0], [50, 50], [-50, 50]]);
    this.body = sink ? both([edge], [above])[0] : [edge];
  }

  depth(x, y) {
    return this.rim(x, y)[0];
  }

  // Half the thickness at this distance in from the outline. Straight between the
  // bevel rings, exactly as it is drawn.
  zAt(d) {
    const { insets, depths, bands } = this;
    if (d >= this.B) return this.D / 2;
    let k = 1;
    while (k < bands && d > insets[k]) k++;
    return depths[k - 1] + ((d - insets[k - 1]) / (insets[k] - insets[k - 1])) * (depths[k] - depths[k - 1]);
  }

  thick(x, y) {
    return this.zAt(this.depth(x, y));
  }
}

function roundRect(W, H, R, cy) {
  const pts = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
    for (let k = 0; k <= 16; k++) {
      const a = ((from + k / 16) * Math.PI) / 2;
      pts.push([sx * (W / 2 - R) + Math.cos(a) * R, cy + sy * (H / 2 - R) + Math.sin(a) * R]);
    }
  return [path(pts)];
}

function bar({ W, H, R, ...rest }) {
  const rim = (x, y) => {
    const cy = y - H / 2;
    const [qx, qy] = [Math.abs(x) - (W / 2 - R), Math.abs(cy) - (H / 2 - R)];
    const [sx, sy] = [Math.sign(x) || 1, Math.sign(cy) || 1];
    if (qx > 0 && qy > 0) {
      const l = Math.hypot(qx, qy);
      return [Math.max(0, R - l), (sx * qx) / l, (sy * qy) / l];
    }
    return qx > qy ? [Math.max(0, R - qx), sx, 0] : [Math.max(0, R - qy), 0, sy];
  };
  const [w, h] = [W * 0.78, H * 0.64];
  return new Form({ frame: roundRect(w, h, Math.min(w, h) / 2, H / 2), label: { y: H * 0.48, h: 2.67, w: W * 0.6 }, ...rest },
    (inset) => roundRect(W - 2 * inset, H - 2 * inset, R - inset, H / 2), rim);
}

function ball({ R, sink, ...rest }) {
  const cy = R - sink;
  return new Form({ D: 2 * R, B: R, bands: 13, sink, ...rest },
    (inset) => (R - inset > 0.01 ? [circle(R - inset, 0, cy)] : []),
    (x, y) => {
      const l = Math.hypot(x, y - cy) || 1e-9;
      return [Math.max(0, R - l), x / l, (y - cy) / l];
    });
}

// Any other outline, given as rough paths: join them up, round the inner corners by
// `inner` and the points by `outer`, and set it on the board.
const CELL = 0.4;
const SOFT = 0.3; // edges this much further off still pull at the normal, easing ridges
function cutout({ rough, inner, outer, sink, ...rest }) {
  const fine = (paths, by) => trim(grow(paths, by, false, 0.003), 0.004);
  const smooth = fine(fine(fine(rough, inner), -inner - outer), outer);
  const xs = smooth[0].map((p) => p.X);
  const ys = smooth[0].map((p) => p.Y);
  const [dx, dy] = [Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.min(...ys) + Math.round(sink * K)];
  const edge = smooth[0].map((p) => ({ X: p.X - dx, Y: p.Y - dy }));

  const segs = edge.map((a, i) => {
    const b = edge[(i + 1) % edge.length];
    const [x, y, ex, ey] = [a.X / K, a.Y / K, (b.X - a.X) / K, (b.Y - a.Y) / K];
    const l = Math.hypot(ex, ey);
    return { x, y, ex, ey, ll: l * l, nx: ey / l, ny: -ex / l, w: Math.min(l, 0.5) };
  });
  const far = (s, x, y) => {
    const t = Math.min(1, Math.max(0, ((x - s.x) * s.ex + (y - s.y) * s.ey) / s.ll));
    return Math.hypot(x - s.x - s.ex * t, y - s.y - s.ey * t);
  };
  // Which edges can matter in each square of a grid; none where it is deep inside.
  const half = CELL * Math.SQRT1_2;
  const cells = new Map();
  const near = (x, y) => {
    const [i, j] = [Math.floor(x / CELL), Math.floor(y / CELL)];
    const key = i * 1000 + j;
    if (!cells.has(key)) {
      const [cx, cy] = [(i + 0.5) * CELL, (j + 0.5) * CELL];
      const all = segs.map((s) => far(s, cx, cy));
      const least = Math.min(...all);
      cells.set(key, least - half > rest.B ? null : segs.filter((_, k) => all[k] <= least + 2 * half + SOFT));
    }
    return cells.get(key);
  };
  const DEEP = [Infinity, 0, 0];
  const rim = (x, y) => {
    const list = near(x, y);
    if (!list) return DEEP;
    const ds = list.map((s) => far(s, x, y));
    const d = Math.min(...ds);
    let [nx, ny, sum] = [0, 0, 0];
    list.forEach((s, k) => {
      const w = Math.max(0, 1 - (ds[k] - d) / SOFT) ** 2 * s.w;
      nx += s.nx * w;
      ny += s.ny * w;
      sum += w;
    });
    // right on the outline it is a full-length direction; on a ridge the sides cancel out
    const l = d < 0.012 ? Math.hypot(nx, ny) || 1 : sum;
    return [d, nx / l, ny / l];
  };
  const form = new Form({ sink, frame: fine([edge], -rest.B - 0.4), ...rest }, (inset) => (inset ? fine([edge], -inset) : [edge]), rim);
  form.depth = (x, y) => {
    const list = near(x, y);
    if (!list) return Infinity;
    let d = Infinity;
    for (const s of list) d = Math.min(d, far(s, x, y));
    return d;
  };
  return form;
}

const spin = (n, f) => Array.from({ length: n }, (_, k) => f((k / n) * 2 * Math.PI, k));

export const FORMS = [
  bar({ id: 'wide', W: 13, H: 7.5, D: 4, R: 1.9, B: 0.85 }),
  bar({ id: 'tall', W: 7, H: 10, D: 4, R: 1.8, B: 0.85 }),
  ball({ id: 'ball', R: 4.1, sink: 0.55, front: 2, face: 1.2, frame: [circle(2.5, 0.3, 4.6)], label: { x: 0.3, y: 4.5, h: 1.9, w: 3.6 } }),
  cutout({
    id: 'star', D: 3.8, B: 0.9, sink: 0.4, inner: 0.7, outer: 0.75, grip: 1.8,
    rough: [path(spin(10, (a, k) => [Math.cos(a + Math.PI / 2) * (k % 2 ? 3.05 : 6), Math.sin(a + Math.PI / 2) * (k % 2 ? 3.05 : 6)]))],
    label: { y: 3.9, h: 1.5, w: 3.3 },
  }),
  cutout({
    id: 'heart', D: 4.4, B: 1.3, bands: 7, sink: 0.55, inner: 0.35, outer: 1.3, grip: 1.3,
    rough: [path(spin(120, (a) => [
      -0.33 * 16 * Math.sin(a) ** 3,
      0.33 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)),
    ]))],
    label: { y: 3.8, h: 1.8, w: 3.4 },
  }),
  cutout({
    id: 'flower', D: 4, B: 1.1, sink: 0.45, inner: 0.35, outer: 0.5, grip: 1.2,
    rough: [circle(2.6), ...spin(6, (a) => circle(1.95, 2.85 * Math.cos(a), 2.85 * Math.sin(a), 48))],
    label: { y: 4.2, h: 1.9, w: 4 },
  }),
];
export const form = (id) => FORMS.find((f) => f.id === id);
