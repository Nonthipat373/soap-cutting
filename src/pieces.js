// Loose soap: rigid bodies for the pieces, fixed ones for the bar, board and table.
import RAPIER from '@dimforge/rapier3d-compat';
import { ShapeUtils, Vector2 } from 'three';
import C from 'clipper-lib';
import { K, Soap, minus } from './soap.js';

const STEP = 1 / 60;
const GRAVITY = 45;
export const TABLE = -0.8; // the board's top is y = 0
export const BOARD = { x: 10.5, z: 5.2 }; // half sizes

export class Pieces {
  static async load(size) {
    await RAPIER.init();
    // The browser prepares physics code on first use, which stalls for a moment.
    // Get that over with here, not when the first piece falls.
    const trial = new Pieces(size);
    const soap = new Soap(size);
    trial.setBar(soap.parts);
    const mesh = { position: { set() {} }, quaternion: { set() {} } };
    for (let k = 0; k < 6; k++) trial.add(soap.parts[0], mesh, [0, 3 + k * 3, 6], [0, -9, k], [k, 1, 1], 1);
    for (let k = 0; k < 40; k++) trial.step(STEP, soap, () => {});
    trial.world.free();
    return new Pieces(size);
  }

  constructor(size) {
    this.half = size.D / 2 - 0.1;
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

  // A flat convex outline [[x, y], ...] as deep as the bar.
  prism(points) {
    return RAPIER.ColliderDesc.convexHull(new Float32Array(points.flatMap(([x, y]) => [x, y, -this.half, x, y, this.half])));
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
          const d = this.prism([a, b, c]);
          if (d) this.world.createCollider(d.setFriction(0.12), this.bar);
        }
      }
    // The bar just changed shape: anything resting against it must look again.
    for (const p of this.list)
      if (Math.abs(p.body.translation().z) < 5) {
        p.calm = 0;
        p.body.wakeUp();
      }
  }

  add(part, mesh, o, vel, spin, out) {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(...o).setLinvel(...vel).setAngvel({ x: spin[0], y: spin[1], z: spin[2] })
        .setLinearDamping(0.15).setAngularDamping(0.7));
    const d = this.prism(simpleHull(part.rings[0].map((p) => [p.X / K, p.Y / K])).map(([x, y]) => [(x - o[0]) * 0.985, (y - o[1]) * 0.985]));
    if (!d) {
      this.world.removeRigidBody(body);
      return null;
    }
    // Weight grows with length, not volume: a crumb pinched under a piece hundreds
    // of times heavier would keep popping.
    const size = Math.cbrt(part.area * this.half * 2);
    this.world.createCollider(d.setDensity(1 / size ** 2).setFriction(0.42).setRestitution(0.12), body);
    const piece = { body, mesh, out, vy: vel[1], size, age: 0, thick: 0.15, calm: 0 };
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
        p.vy = v.y;
        const at = p.body.translation();
        // Keep the work clear: fresh pieces slide off the bar and away from it. Only
        // for a while, or a piece boxed in by the pile would shove at it for ever.
        const reach = soap.size.D / 2 + 3;
        const onBar = Math.abs(at.z) < soap.size.D / 2 && Math.max(soap.topAt(at.x - 0.4), soap.topAt(at.x + 0.4)) > 0;
        if (p.age < (onBar ? 5 : 2) && Math.abs(at.z) < reach && Math.abs(v.z) < 7) {
          const away = onBar ? p.out : Math.sign(at.z);
          p.body.setLinvel({ x: v.x, y: v.y, z: v.z + away * 60 * STEP }, true);
        }
        // Leaning pieces can tremble for ever: thicken the air once they are slow.
        const w = p.body.angvel();
        const pace = Math.max(Math.hypot(v.x, v.y, v.z), Math.hypot(w.x, w.y, w.z));
        p.calm = pace < (p.age > 5 ? 0.6 : 0.15) ? p.calm + STEP : 0;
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
