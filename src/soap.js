// The soap seen from the front, as flat shapes. A cut carves a thin groove along
// the knife's path; whatever is no longer joined becomes a separate part. The
// third dimension only matters for drawing (shape.js) and falling (pieces.js).
import C from 'clipper-lib';

export const K = 10000; // whole-number units per soap unit, for exact clipping
export const KERF = 0.06; // width of the groove a knife leaves
const DUST = 0.03; // parts smaller than this crumble away
const TIPPY = 10; // free-standing parts this many times taller than wide fall over

const { ctDifference, ctIntersection } = C.ClipType;

// `strict` keeps outlines from touching themselves: worth its cost for real cuts only.
export function clip(type, subject, by, strict = false) {
  const c = new C.Clipper(strict ? C.Clipper.ioStrictlySimple : 0);
  c.AddPaths(subject, C.PolyType.ptSubject, true);
  c.AddPaths(by, C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  c.Execute(type, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return C.JS.PolyTreeToExPolygons(tree).map((e) => [e.outer, ...e.holes]);
}
export const minus = (a, b) => clip(ctDifference, a, b);
export const both = (a, b) => clip(ctIntersection, a, b);

export function grow(paths, by, open = false) {
  const o = new C.ClipperOffset(2, 0.004 * K);
  o.AddPaths(paths, C.JoinType.jtRound, open ? C.EndType.etOpenRound : C.EndType.etClosedPolygon);
  const out = new C.Paths();
  o.Execute(out, by * K);
  return out;
}

export const area = (rings) => rings.reduce((s, r) => s + C.Clipper.Area(r), 0) / K / K;

// Rounded rectangle, shrunk by `inset`.
export function outline({ W, H, R }, inset = 0, arc = 16) {
  const pts = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]])
    for (let k = 0; k <= arc; k++) {
      const a = ((from + k / arc) * Math.PI) / 2;
      pts.push({
        X: Math.round((sx * (W / 2 - R) + Math.cos(a) * (R - inset)) * K),
        Y: Math.round((H / 2 + sy * (H / 2 - R) + Math.sin(a) * (R - inset)) * K),
      });
    }
  return pts;
}

function inRings(rings, x, y) {
  let odd = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [a, b] = [r[i], r[j]];
      if (a.Y > y !== b.Y > y && x < ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y) + a.X) odd = !odd;
    }
  return odd;
}

export class Part {
  constructor(rings) {
    this.rings = rings; // [outer, ...holes]
    this.area = area(rings);
    const [xs, ys] = [rings[0].map((p) => p.X), rings[0].map((p) => p.Y)];
    this.box = [Math.min(...xs) / K, Math.min(...ys) / K, Math.max(...xs) / K, Math.max(...ys) / K];
    // the same shape with grooves filled in: what the hand and falling pieces feel
    this.solid = grow(grow(rings, KERF * 0.75), -KERF * 0.75);
  }

  // Is there soap here, not counting grooves?
  has(x, y) {
    return inRings(this.rings, x * K, y * K);
  }

  get centre() {
    let [x, y, s] = [0, 0, 0];
    for (const r of this.rings)
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const c = r[j].X * r[i].Y - r[i].X * r[j].Y;
        s += c;
        x += (r[i].X + r[j].X) * c;
        y += (r[i].Y + r[j].Y) * c;
      }
    return [x / (3 * s) / K, y / (3 * s) / K];
  }

  // Would it stay up on the board by itself?
  get stands() {
    const feet = this.rings[0].filter((p) => p.Y < 0.03 * K).map((p) => p.X / K);
    if (feet.length < 2) return false;
    const [a, b] = [Math.min(...feet), Math.max(...feet)];
    const [x] = this.centre;
    return x > a && x < b && this.box[3] < TIPPY * (b - a);
  }
}

export class Soap {
  constructor(size) {
    this.size = size;
    this.parts = [new Part([outline(size)])];
    this.whole = this.parts[0].area;
  }

  // Carve along points [[x, y], ...]. Returns the length really cut through soap,
  // the parts that came loose, and where slivers crumbled.
  cut(points) {
    const out = { length: 0, freed: [], dust: [], changed: false };
    if (points.length < 2 || !points.flat().every(Number.isFinite)) return out;
    const groove = grow([points.map(([x, y]) => ({ X: Math.round(x * K), Y: Math.round(y * K) }))], KERF / 2, true);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const [x0, y0, x1, y1] = [Math.min(...xs) - KERF, Math.min(...ys) - KERF, Math.max(...xs) + KERF, Math.max(...ys) + KERF];
    const next = [];
    for (const part of this.parts) {
      const [a, b, c, d] = part.box;
      if (x1 < a || x0 > c || y1 < b || y0 > d) {
        next.push(part);
        continue;
      }
      const shapes = clip(ctDifference, part.rings, groove, true);
      const lost = part.area - shapes.reduce((s, r) => s + area(r), 0);
      if (lost < 1e-5) {
        next.push(part);
        continue;
      }
      out.changed = true;
      out.length += lost / KERF;
      for (const rings of shapes) {
        const tidy = C.Clipper.CleanPolygons(rings, 0.0015 * K).filter((r) => r.length > 2);
        if (!tidy.length || area(tidy) < DUST) {
          out.dust.push([rings[0][0].X / K, rings[0][0].Y / K]);
          continue;
        }
        const p = new Part(tidy);
        (p.stands ? next : out.freed).push(p);
      }
    }
    this.parts = next;
    return out;
  }

  inside(x, y) {
    return this.parts.some((p) => x > p.box[0] && x < p.box[2] && y > p.box[1] && y < p.box[3] && inRings(p.solid, x * K, y * K));
  }

  // Height of the soap at x; 0 where there is none.
  topAt(x) {
    let top = 0;
    const X = x * K;
    for (const p of this.parts) {
      if (x < p.box[0] || x > p.box[2] || p.box[3] <= top) continue;
      for (const r of p.solid)
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [a, b] = [r[i], r[j]];
          if (a.X > X !== b.X > X) top = Math.max(top, (a.Y + ((X - a.X) / (b.X - a.X)) * (b.Y - a.Y)) / K);
        }
    }
    return top;
  }

  get high() {
    return Math.max(0, ...this.parts.map((p) => p.box[3]));
  }

  get left() {
    return this.parts.reduce((s, p) => s + p.area, 0) / this.whole;
  }
}
