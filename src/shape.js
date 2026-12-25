// Turns a flat part into a solid: a bar with softened edges front and back, cut
// straight through from front to back along the part's outline.
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2 } from 'three';
import { K, area, both, grow, minus, outline } from './soap.js';

const flat = (shapes) => shapes.flat();

const SKIN = 0;
const CUT = 1;
const DARK = 2; // the shadowed bottom of a groove
const BANDS = 5;

export function shaper(size) {
  const { W, H, D, R, B } = size;
  const step = (k) => (k / BANDS) * (Math.PI / 2);
  const insets = Array.from({ length: BANDS + 1 }, (_, k) => B * (1 - Math.cos(step(k))));
  const depths = insets.map((_, k) => D / 2 - B + B * Math.sin(step(k)));
  const rings = insets.map((i) => outline(size, i));

  // Distance in from the bar's silhouette, and the direction out of it.
  function rim(x, y) {
    const [cx, cy] = [x, y - H / 2];
    const [qx, qy] = [Math.abs(cx) - (W / 2 - R), Math.abs(cy) - (H / 2 - R)];
    const [sx, sy] = [Math.sign(cx) || 1, Math.sign(cy) || 1];
    if (qx > 0 && qy > 0) {
      const l = Math.hypot(qx, qy);
      return [Math.max(0, R - l), (sx * qx) / l, (sy * qy) / l];
    }
    return qx > qy ? [Math.max(0, R - qx), sx, 0] : [Math.max(0, R - qy), 0, sy];
  }
  function zAt(d) {
    if (d >= B) return D / 2;
    let k = 1;
    while (d > insets[k]) k++;
    return depths[k - 1] + ((d - insets[k - 1]) / (insets[k] - insets[k - 1])) * (depths[k] - depths[k - 1]);
  }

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
      for (const [i, j, k] of ShapeUtils.triangulateShape(loops[0], loops.slice(1))) {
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
        const depth = (t) => rim(...at(t))[0];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const skin = !dark && depth(0) < 0.012 && depth(1) < 0.012 && depth(0.5) < 0.012;
        let [na, nb] = [normal[i], normal[i]];
        const stops = [0];
        if (skin) [na, nb] = [rim(...a).slice(1), rim(...b).slice(1)];
        else {
          na = blend(normal[i], normal[(i + n - 1) % n]);
          nb = blend(normal[i], normal[(i + 1) % n]);
          // Break the edge wherever it crosses a bevel ring, to meet the face exactly.
          // Depth has no dip along a straight line, so deep ends mean a deep edge.
          const deep = depth(0) >= B && depth(1) >= B;
          const parts = deep ? 0 : Math.max(1, Math.ceil(len / 0.25));
          for (let s = 0; s < parts; s++) {
            const [t0, t1] = [s / parts, (s + 1) / parts];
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

    // The flat middle in one go, then the bevel ring by ring, from what is left.
    const [x0, y0, x1, y1] = part.box;
    if (x0 >= B - W / 2 && x1 <= W / 2 - B && y0 >= B && y1 <= H - B) for (const shape of minus(part.rings, [])) face(shape, SKIN, 0);
    else {
      for (const shape of both(part.rings, [rings[BANDS]])) face(shape, SKIN, 0);
      let rest = flat(minus(part.rings, [rings[BANDS]]));
      for (let k = BANDS - 1; k > 0 && rest.length; k--) {
        for (const shape of both(rest, [rings[k]])) face(shape, SKIN, 0);
        rest = flat(minus(rest, [rings[k]]));
      }
      if (rest.length) for (const shape of minus(rest, [])) face(shape, SKIN, 0);
    }
    for (const ring of part.rings) wall(ring, false, 0);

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
