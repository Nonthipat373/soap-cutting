// Turns a flat part into a solid: as thick as its form says at every point, and cut
// straight through from front to back along the part's outline.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import { K, area, both, grow, minus } from './soap.js';

const flat = (shapes) => shapes.flat();

const SKIN = 0;
const CUT = 1;
const DARK = 2; // the shadowed bottom of a groove

// The triangulator is happy with long slivers along one side of a bevel band, which
// would leave the band flat there. Swap shared edges until every triangle joins its
// nearest corners (Delaunay), so bands slope evenly from ring to ring.
function evenOut(tris, p) {
  const n = p.length;
  const turn = (a, b, c) => (p[b].x - p[a].x) * (p[c].y - p[a].y) - (p[b].y - p[a].y) * (p[c].x - p[a].x);
  const at = new Map(); // directed edge → its triangle
  const own = (t) => t.forEach((a, i) => at.set(a * n + t[(i + 1) % 3], t));
  for (const t of tris) {
    if (turn(...t) < 0) t.reverse();
    own(t);
  }
  const todo = [...at.keys()];
  for (let left = todo.length * 8; todo.length && left > 0; left--) {
    const e = todo.pop();
    const [a, b] = [Math.floor(e / n), e % n];
    const [t, u] = [at.get(e), at.get(b * n + a)];
    if (!t || !u) continue;
    const c = t.find((v) => v !== a && v !== b);
    const d = u.find((v) => v !== a && v !== b);
    const [ax, ay, bx, by, cx, cy] = [p[a].x - p[d].x, p[a].y - p[d].y, p[b].x - p[d].x, p[b].y - p[d].y, p[c].x - p[d].x, p[c].y - p[d].y];
    const inside = (ax * ax + ay * ay) * (bx * cy - cx * by) - (bx * bx + by * by) * (ax * cy - cx * ay) + (cx * cx + cy * cy) * (ax * by - bx * ay);
    if (inside < 1e-9 || turn(c, a, d) < 1e-9 || turn(d, b, c) < 1e-9) continue;
    at.delete(e);
    at.delete(b * n + a);
    [t[0], t[1], t[2]] = [c, a, d];
    [u[0], u[1], u[2]] = [d, b, c];
    own(t);
    own(u);
    todo.push(a * n + d, d * n + b, b * n + c, c * n + a);
  }
  return tris;
}

// The same outline with a corner at least every 0.4.
const divide = (ring) => ring.flatMap((a, i) => {
  const b = ring[(i + 1) % ring.length];
  const n = Math.ceil(Math.hypot(b.X - a.X, b.Y - a.Y) / K / 0.4);
  return Array.from({ length: n }, (_, k) => ({ X: Math.round(a.X + ((b.X - a.X) * k) / n), Y: Math.round(a.Y + ((b.Y - a.Y) * k) / n) }));
});

export function shaper(form) {
  const { B, insets, rings, bands } = form;
  const rim = (x, y) => form.rim(x, y);
  const zAt = (d) => form.zAt(d);

  function solid(part, o) {
    const out = { pos: [], nor: [], home: [], cap: [], run: [] };
    const put = (x, y, z, nx, ny, nz, cap, run) => {
      out.pos.push(x - o[0], y - o[1], z - o[2]);
      out.nor.push(nx, ny, nz);
      out.home.push(x, y, z);
      out.cap.push(cap);
      out.run.push(run);
    };

    // Front and back faces of one flat shape [outer, ...holes].
    function face(shape, cap, sink) {
      const loops = shape.map((r) => r.map((p) => new Vector2(p.X / K, p.Y / K)));
      const all = loops.flat();
      const v = all.map(({ x, y }) => {
        const [d, gx, gy] = rim(x, y);
        const c = cap === DARK ? 0 : 1 - Math.min(1, d / B);
        return [x, y, zAt(d) - sink, gx * c, gy * c, Math.sqrt(1 - c * c)];
      });
      for (const [i, j, k] of evenOut(ShapeUtils.triangulateShape(loops[0], loops.slice(1)), all)) {
        const [a, b, c] = [v[i], v[j], v[k]];
        const turn = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (Math.abs(turn) < 1e-9) continue;
        const front = turn > 0 ? [a, b, c] : [a, c, b];
        for (const q of front) put(q[0], q[1], q[2], q[3], q[4], q[5], cap, 0);
        for (const q of [front[0], front[2], front[1]]) put(q[0], q[1], -q[2], q[3], q[4], -q[5], cap, 0);
      }
    }

    // The surface between front and back along one closed outline.
    function wall(ring, dark, sink) {
      const n = ring.length;
      const p = ring.map((q) => [q.X / K, q.Y / K]);
      const normal = p.map((a, i) => {
        const b = p[(i + 1) % n];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(b[1] - a[1]) / l, (a[0] - b[0]) / l];
      });
      const blend = (m, q) => {
        if (m[0] * q[0] + m[1] * q[1] < 0.75) return m;
        const l = Math.hypot(m[0] + q[0], m[1] + q[1]);
        return [(m[0] + q[0]) / l, (m[1] + q[1]) / l];
      };
      let run = 0;
      for (let i = 0; i < n; i++) {
        const [a, b] = [p[i], p[(i + 1) % n]];
        const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const depth = (t) => form.depth(...at(t));
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const skin = !dark && depth(0) < 0.012 && depth(1) < 0.012 && depth(0.5) < 0.012;
        let [na, nb] = [normal[i], normal[i]];
        const stops = [0];
        if (skin) [na, nb] = [rim(...a).slice(1), rim(...b).slice(1)];
        else {
          na = blend(normal[i], normal[(i + n - 1) % n]);
          nb = blend(normal[i], normal[(i + 1) % n]);
          // Break the edge wherever it crosses a bevel ring, to meet the face exactly.
          const parts = Math.max(1, Math.ceil(len / 0.25));
          const marks = [0];
          for (let s = 0; s < parts; s++) {
            // An edge that only just dips over a ring crosses it twice in one go, so
            // also break where the depth turns round: the top of a curve through 3 points.
            const [d0, dm, d1] = [depth(s / parts), depth((s + 0.5) / parts), depth((s + 1) / parts)];
            const turn = (3 * d0 - 4 * dm + d1) / (4 * (d0 + d1 - 2 * dm));
            if (turn > 0.001 && turn < 0.999) marks.push((s + turn) / parts);
            marks.push((s + 1) / parts);
          }
          for (let s = 0; s + 1 < marks.length; s++) {
            const [t0, t1] = [marks[s], marks[s + 1]];
            const [d0, d1] = [depth(t0), depth(t1)];
            const hits = [];
            for (const inset of insets) {
              if (d0 > inset === d1 > inset) continue;
              let [lo, hi] = [t0, t1];
              for (let k = 0; k < 14; k++) {
                const mid = (lo + hi) / 2;
                if (depth(mid) > inset === d0 > inset) lo = mid;
                else hi = mid;
              }
              hits.push((lo + hi) / 2);
            }
            stops.push(...hits.sort((x, y) => x - y));
          }
        }
        stops.push(1);
        const cap = dark ? DARK : skin ? SKIN : CUT;
        for (let s = 0; s + 1 < stops.length; s++) {
          const [t0, t1] = [stops[s], stops[s + 1]];
          if (t1 - t0 < 1e-6) continue;
          const [u, w] = [at(t0), at(t1)];
          const [zu, zw] = [zAt(depth(t0)) - sink, zAt(depth(t1)) - sink];
          const nu = [na[0] + (nb[0] - na[0]) * t0, na[1] + (nb[1] - na[1]) * t0];
          const nw = [na[0] + (nb[0] - na[0]) * t1, na[1] + (nb[1] - na[1]) * t1];
          const [ru, rw] = [run + len * t0, run + len * t1];
          const [A, E, F, G] = [
            [u[0], u[1], -zu, ...nu, 0, cap, ru], [w[0], w[1], -zw, ...nw, 0, cap, rw],
            [w[0], w[1], zw, ...nw, 0, cap, rw], [u[0], u[1], zu, ...nu, 0, cap, ru]];
          for (const q of [A, E, F, A, F, G]) put(...q);
        }
        run += len;
      }
    }

    // Where the shape is round all over, a straight cut still has a curved edge.
    const own = form.B > 1.2 ? part.rings.map(divide) : part.rings;
    // The flat middle in one go, then the bevel ring by ring, from what is left.
    for (const shape of both(own, rings[bands])) face(shape, SKIN, 0);
    let rest = flat(minus(own, rings[bands]));
    for (let k = bands - 1; k > 0 && rest.length; k--) {
      for (const shape of both(rest, rings[k])) face(shape, SKIN, 0);
      rest = flat(minus(rest, rings[k]));
    }
    if (rest.length) for (const shape of minus(rest, [])) face(shape, SKIN, 0);
    for (const ring of own) wall(ring, false, 0);

    // Fill grooves with something dark, just below the surface.
    for (const shape of minus(grow(part.solid, -0.045), grow(part.rings, -0.02))) {
      if (area(shape) < 0.004) continue;
      face(shape, DARK, 0.05);
      for (const ring of shape) wall(ring, true, 0.05);
    }
    return out;
  }

  return (part, o = [0, 0, 0]) => {
    const s = solid(part, o);
    const geo = new BufferGeometry();
    for (const [name, data, n] of [['position', s.pos, 3], ['normal', s.nor, 3], ['home', s.home, 3], ['cap', s.cap, 1], ['run', s.run, 1]])
      geo.setAttribute(name, new BufferAttribute(new Float32Array(data), n));
    return geo;
  };
}
