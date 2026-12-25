// Loose soap: rigid bodies for the pieces, fixed ones for the bar, board and table.
import RAPIER from '@dimforge/rapier3d-compat';
import { ShapeUtils, Vector2 } from 'three';
import C from 'clipper-lib';
import { K, Soap, both, minus } from './soap.js';

const STEP = 1 / 60;
const GRAVITY = 45;
const FASTEST = 34; // a fall from above the soap; pieces squeezed together must not shoot off
export const TABLE = -0.8; // the board's top is y = 0
export const BOARD = { x: 10.5, z: 5.2 }; // half sizes

export class Pieces {
  static async load(form) {
    await RAPIER.init();
    // The browser prepares physics code on first use, which stalls for a moment.
    // Get that over with here, not when the first piece falls.
    const trial = new Pieces(form);
    const soap = new Soap(form);
    trial.setBar(soap.parts);
    const mesh = { position: { set() {} }, quaternion: { set() {} } };
    for (let k = 0; k < 6; k++) trial.add(soap.parts[0], mesh, [0, 3 + k * 3, 6], [0, -9, k], [k, 1, 1], 1);
    for (let k = 0; k < 40; k++) trial.step(STEP, soap, () => {});
    trial.world.free();
    return new Pieces(form);
  }

  constructor(form) {
    this.form = form; // may be swapped for another once the table is clear
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = STEP;
    this.world.lengthUnit = GRAVITY / 9.81; // our units per metre
    const { ColliderDesc: C } = RAPIER;
    this.world.createCollider(C.cuboid(80, 5, 80).setTranslation(0, TABLE - 5, 0).setFriction(0.7));
    this.world.createCollider(C.cuboid(BOARD.x, 0.4, BOARD.z).setTranslation(0, -0.4, 0).setFriction(0.6));
    this.bar = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.list = [];
    this.debt = 0;
  }

  // A flat convex outline [[x, y], ...], this far forward and back.
  prism(points, half) {
    return RAPIER.ColliderDesc.convexHull(new Float32Array(points.flatMap(([x, y]) => [x, y, -half, x, y, half])));
  }

  // One convex chunk of a loose part, measured from o. Swollen shapes are narrower
  // toward the front and back, so they get a few outlines, one behind the other.
  chunk(points, o) {
    const { form } = this;
    const local = (list, max) => simpleHull(list, max).map(([x, y]) => [(x - o[0]) * 0.985, (y - o[1]) * 0.985]);
    if (form.B < 1) return this.prism(local(points, 7), form.D / 2 - 0.1);
    const flat = [points.map(([x, y]) => ({ X: Math.round(x * K), Y: Math.round(y * K) }))];
    let last = form.bands;
    while (last > 1 && !both(flat, form.rings[last]).length) last--;
    const corners = [];
    for (const k of new Set([0, last >> 1, last])) {
      const cut = k ? both(flat, form.rings[k]).flatMap((s) => s[0].map((p) => [p.X / K, p.Y / K])) : points;
      const z = Math.max(0.12, form.depths[k] * 0.985);
      if (cut.length) for (const [x, y] of local(cut, k ? 5 : 7)) corners.push(x, y, -z, x, y, z);
    }
    return RAPIER.ColliderDesc.convexHull(new Float32Array(corners));
  }

  setBar(parts) {
    while (this.bar.numColliders()) this.world.removeCollider(this.bar.collider(0), false);
    for (const part of parts)
      for (const shape of minus(C.Clipper.CleanPolygons(part.solid, 0.05 * K).filter((r) => r.length > 2), [])) {
        const loops = shape.map((r) => r.map((p) => new Vector2(p.X / K, p.Y / K)));
        const all = loops.flat();
        for (const t of ShapeUtils.triangulateShape(loops[0], loops.slice(1))) {
          const [a, b, c] = t.map((i) => [all[i].x, all[i].y]);
          if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 0.01) continue;
          const middle = this.form.thick((a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3);
          const d = this.prism([a, b, c], Math.max(0.2, middle - 0.1));
          if (d) this.world.createCollider(d.setFriction(0.12), this.bar);
        }
      }
    // The bar just changed shape: anything resting against it must look again.
    for (const p of this.list)
      if (Math.abs(p.body.translation().z) < 5) {
        p.calm = 0;
        p.was = null;
        p.body.wakeUp();
      }
  }

  add(part, mesh, o, vel, spin, out) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(...o).setLinvel(...vel).setAngvel({ x: spin[0], y: spin[1], z: spin[2] })
        .setLinearDamping(0.15).setAngularDamping(0.7));
    const chunks = convexChunks(part.rings[0].map((p) => [p.X / K, p.Y / K])).map((c) => this.chunk(c, o)).filter(Boolean);
    if (!chunks.length) {
      this.world.removeRigidBody(body);
      return null;
    }
    // Weight grows with length, not volume: a crumb pinched under a piece hundreds
    // of times heavier would keep popping.
    const size = Math.cbrt(part.area * (this.form.D - 0.2));
    for (const d of chunks) this.world.createCollider(d.setDensity(1 / size ** 2).setFriction(0.42).setRestitution(0.12), body);
    const piece = { body, mesh, out, vy: vel[1], size, age: 0, thick: 0.15, calm: 0, was: null };
    this.list.push(piece);
    return piece;
  }

  remove(piece) {
    this.world.removeRigidBody(piece.body);
    this.list.splice(this.list.indexOf(piece), 1);
  }

  clear() {
    for (const p of [...this.list]) this.remove(p);
    this.debt = 0;
  }

  // Judged by movement: the engine can keep a pile "awake" long after it has stopped.
  get awake() {
    return this.list.some((p) => !p.body.isSleeping() && p.calm < 1);
  }

  // onHit(piece, speed) fires on impacts.
  step(dt, soap, onHit) {
    this.debt = Math.min(this.debt + dt, STEP * 3);
    while (this.debt >= STEP) {
      this.debt -= STEP;
      for (const p of this.list) {
        p.age += STEP;
        if (p.body.isSleeping()) continue;
        const v = p.body.linvel();
        const rush = Math.hypot(v.x, v.y, v.z) / FASTEST;
        if (rush > 1) p.body.setLinvel({ x: (v.x /= rush), y: (v.y /= rush), z: (v.z /= rush) }, true);
        p.vy = v.y;
        const at = p.body.translation();
        // Keep the work clear: fresh pieces slide off the bar and away from it. Only
        // for a while, or a piece boxed in by the pile would shove at it for ever.
        const reach = soap.form.D / 2 + 3;
        const onBar = Math.abs(at.z) < soap.form.D / 2 && Math.max(soap.topAt(at.x - 0.4), soap.topAt(at.x + 0.4)) > 0;
        if (p.age < (onBar ? 5 : 2) && Math.abs(at.z) < reach && Math.abs(v.z) < 7) {
          const away = onBar ? p.out : Math.sign(at.z);
          p.body.setLinvel({ x: v.x, y: v.y, z: v.z + away * 60 * STEP }, true);
        }
        // Leaning pieces can tremble for ever: thicken the air once they are slow.
        const w = p.body.angvel();
        const pace = Math.max(Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z));
        if (p.age < 5) p.calm = pace < 0.15 ? p.calm + STEP : 0;
        else if (!p.was || p.age - p.was.age >= 1) {
          // By now what counts is whether it got anywhere in the last second. The longer
          // it has been lying there, the more of a slow creep is let go.
          const far = Math.min(0.3, 0.05 * (p.age - 3));
          const q = p.body.rotation();
          const w = p.was;
          const still = w && Math.hypot(at.x - w.at.x, at.y - w.at.y, at.z - w.at.z) < far
            && Math.abs(q.x * w.q.x + q.y * w.q.y + q.z * w.q.z + q.w * w.q.w) > 0.998; // under 7 degrees
          p.calm = still ? 1 : 0;
          p.was = { at, q, age: p.age };
        }
        const slow = p.age > 1 && pace < 1.5;
        const thick = slow ? (p.age > 5 ? 40 : 5) : 0.15;
        if (thick !== p.thick) {
          p.thick = thick;
          p.body.setLinearDamping(thick);
          p.body.setAngularDamping(Math.max(0.7, thick));
        }
      }
      this.world.step();
      for (const p of this.list) {
        if (p.body.isSleeping()) continue;
        const jolt = p.body.linvel().y - (p.vy - GRAVITY * STEP);
        if (jolt > 3) onHit(p, jolt);
      }
    }
    for (const p of this.list) {
      const t = p.body.translation();
      const r = p.body.rotation();
      p.mesh.position.set(t.x, t.y, t.z);
      p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }
}

const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const size2 = (p) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;

// An outline as a few convex ones. One is enough unless it is clearly hollow somewhere:
// the leg of a star with its arm, the notch of a heart.
export function convexChunks(points) {
  if (size2(simpleHull(points)) < size2(points) * 1.1) return [points];
  const p = [...points];
  while (p.length > 3) {
    const loss = p.map((q, i) => Math.abs(cross(p.at(i - 1), q, p[(i + 1) % p.length])));
    const least = Math.min(...loss);
    if (p.length <= 15 && least > 0.04) break;
    p.splice(loss.indexOf(least), 1);
  }
  const chunks = ShapeUtils.triangulateShape(p.map(([x, y]) => new Vector2(x, y)), [])
    .map(([a, b, c]) => (cross(p[a], p[b], p[c]) > 0 ? [a, b, c] : [a, c, b]));
  // Join neighbours while the result stays convex.
  for (let i = 0; i < chunks.length; i++)
    for (let j = i + 1; j < chunks.length; j++) {
      const [s, t] = [chunks[i], chunks[j]];
      const k = s.findIndex((v, n) => t.some((w, m) => w === s[(n + 1) % s.length] && t[(m + 1) % t.length] === v));
      if (k < 0) continue;
      const from = t.indexOf(s[k]);
      const joined = [...s.slice(0, k + 1), ...Array.from({ length: t.length - 2 }, (_, n) => t[(from + 1 + n) % t.length]), ...s.slice(k + 1)];
      if (!joined.every((v, n) => cross(p[joined.at(n - 1)], p[v], p[joined[(n + 1) % joined.length]]) > -1e-6)) continue;
      chunks[i] = joined;
      chunks.splice(j, 1);
      j = i;
    }
  return chunks.map((c) => c.map((v) => p[v]));
}

// Convex outline with at most `max` corners. Few flat sides let a pile settle:
// detailed rounded shapes keep trembling.
export function simpleHull(points, max = 7) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length > 1 && turn(h.at(-2), h.at(-1), q) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(p), ...half(p.reverse())];
  while (hull.length > 3) {
    let [best, least] = [0, Infinity];
    hull.forEach((q, i) => {
      const lost = Math.abs(turn(hull.at(i - 1), q, hull[(i + 1) % hull.length]));
      if (lost < least) [best, least] = [i, lost];
    });
    if (hull.length <= max && least > 0.04) break;
    hull.splice(best, 1);
  }
  return hull;
}
