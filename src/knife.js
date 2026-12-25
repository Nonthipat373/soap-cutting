// What the hand does to the soap. Where the button goes down settles it: on the
// soap the knife chops, beside it the knife slices. A chopping hand that goes out
// beside the soap slices from then on; a slicing hand never goes back to chopping
// until the button comes up. Either way the cut follows the hand.
// No pixels, drawing or sound here: positions are in soap units.
const LIFT = 0.35; // pulling back less than this is just an unsteady hand
const STEP = 0.09; // spacing of points along the path
const NEAR = 0.7; // let go this close to the far side and the rest snaps
const SCOOP = 0.15; // a slice this low goes along the board, under everything
const SLOPE = 0.7; // steepest a slice may climb or dive, so the blade stays level
const END = 0.5; // this near the end of the soap counts as beside it
const WALL = 2.5; // in the air this near taller soap counts as beside it

export class Knife {
  constructor(soap) {
    this.soap = soap;
    this.hand = { x: 0, y: 12 };
    this.edge = { x: 0, y: 12 };
    this.out = this.hand; // last place the hand was clear of the soap
    this.roll = 0; // 0 = edge down, -90° = edge to the left
    this.zone = 'top'; // 'top' = chop here, 'side' = slice from here
    this.down = false;
    this.stroke = null;
    this.peak = 0;
    this.going = 0; // which way the hand last moved: -1 left, 1 right
    this.facing = -1; // which way the blade faces while slicing
    this.owed = false; // a chop is still on its way out, and slicing comes next
  }

  place(x, y) {
    const { soap } = this;
    const top = soap.topAt(x);
    if (!top) return 'side';
    if (y > top + 0.25) {
      // in the air over a part already cut lower, facing the side of a taller one
      for (let d = 0.25; d <= WALL; d += 0.25) if (soap.inside(x - d, y) || soap.inside(x + d, y)) return 'side';
      return 'top';
    }
    if (y < top - 0.5 && (!soap.topAt(x - END) || !soap.topAt(x + END))) return 'side';
    return y >= top - 0.05 || soap.inside(x, y) ? 'top' : 'side';
  }

  press(x, y) {
    this.finish();
    this.hand = { x, y };
    this.zone = this.place(x, y);
    this.peak = y;
    this.down = true;
    this.owed = false;
    this.out = { x, y: Math.max(y, 0.02) };
    if (this.zone === 'side') {
      // Pressed just inside the end: start from outside it all the same.
      const way = this.soap.topAt(x + END) ? -0.1 : 0.1;
      while (this.soap.inside(this.out.x, this.out.y)) this.out.x += way;
    }
    if (this.zone === 'side') this.facing = this.out.x > 0 ? -1 : 1;
    this.edge = this.rest();
  }

  // The blade still catches up with the hand; then the cut is complete.
  release() {
    this.down = false;
    if (this.stroke) this.stroke.letGo = true;
  }

  // Where the knife is held when it is not cutting.
  rest() {
    const { x, y } = this.hand;
    if (this.zone === 'side') return this.down && this.soap.inside(x, y) ? { ...this.out } : { x, y: Math.max(y, 0.02) };
    return { x, y: Math.max(y, this.soap.topAt(x) + 0.12) };
  }

  // Returns { length, freed, dust, board, changed } for this frame.
  move(dt, x, y) {
    const out = { length: 0, freed: [], dust: [], board: false, changed: false };
    const from = this.hand;
    this.hand = { x, y };
    if (Math.abs(x - from.x) > 0.02) this.going = Math.sign(x - from.x);
    if (this.down) this.leave();
    if (!this.stroke) this.idle(from);
    if (this.stroke) {
      // Small steps along the hand's own path keep fast strokes curved.
      const n = Math.max(2, Math.min(8, Math.ceil(Math.hypot(x - from.x, y - from.y) / 0.3)));
      for (let k = 1; k <= n && this.stroke; k++) {
        const [hx, hy] = [from.x + ((x - from.x) * k) / n, from.y + ((y - from.y) * k) / n];
        const { kind, exit } = this.stroke;
        if (exit) this.chop(dt / n, exit.x, exit.y, out);
        else if (kind === 'chop') this.chop(dt / n, hx, hy, out);
        else this.slice(dt / n, hx, hy, out);
      }
      if (!this.stroke && this.owed) {
        // The hand may have been back through the soap already: do that slice too.
        this.owed = false;
        if (this.soap.inside(x, y) || this.crosses(this.out, this.hand)) {
          this.begin('slice', this.out, 0, Math.sign(x - this.out.x) || 1);
          this.stroke.letGo = !this.down;
        }
      }
    } else {
      const to = this.rest();
      const f = 1 - Math.exp(-dt * 30);
      this.edge = { x: this.edge.x + (to.x - this.edge.x) * f, y: this.edge.y + (to.y - this.edge.y) * f };
    }
    this.turn(dt);
    return out;
  }

  // A chopping hand that has gone out beside the soap: slice from there. High over
  // the end does not count, nor does a gap no wider than a few cuts.
  leave() {
    const { x, y } = this.hand;
    const { soap, stroke } = this;
    if (stroke?.kind === 'slice' || (this.zone === 'side' && !stroke)) return;
    if (y >= soap.high || soap.topAt(x) || (soap.topAt(x - END) && soap.topAt(x + END))) return;
    // Already across on the other side: the way out stays where it was.
    if (stroke?.exit && (x - this.edge.x) * (stroke.exit.x - this.edge.x) < 0) return;
    if (this.zone === 'top') this.facing = stroke?.was && !stroke.done ? Math.sign(x - this.edge.x) || 1 : x > 0 ? -1 : 1;
    this.zone = 'side';
    this.out = { x, y: Math.max(y, 0.02) };
    if (stroke) {
      stroke.exit = { x, y }; // the chop under way still goes out to here
      this.owed = true;
    }
  }

  idle(from) {
    const { x } = this.hand;
    const y = Math.max(this.hand.y, 0.02); // the board is as low as a blade goes
    if (!this.down) {
      this.zone = this.place(x, y);
      return;
    }
    if (this.zone === 'side') {
      if (!this.soap.inside(x, y) && !this.crosses(this.out, { x, y })) this.out = { x, y };
      else if (Math.abs(x - this.out.x) > 0.05) this.begin('slice', this.out, 0, Math.sign(x - this.out.x));
      return;
    }
    const top = this.soap.topAt(x);
    if (!top) {
      this.peak = y; // beside the soap: only coming down on it again starts a chop
      return;
    }
    this.peak = Math.max(this.peak, y);
    if (y > Math.min(this.peak, top) - 0.1) return;
    // Pressed on the front of the soap: the knife starts at the top all the same.
    const before = this.soap.topAt(from.x);
    this.begin('chop', { x: before ? from.x : x, y: Math.max(before, top) + 0.1 }, Math.max(0, top - this.peak));
  }

  crosses(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25);
    for (let k = 1; k < n; k++) if (this.soap.inside(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)) return true;
    return false;
  }

  begin(kind, at, lift, dir = 0) {
    if (dir) this.facing = dir;
    this.edge = { ...at };
    // Leaving is judged by the soap as it was when this stroke began.
    const before = Object.assign(Object.create(Object.getPrototypeOf(this.soap)), this.soap);
    this.stroke = { kind, lift, dir, before, path: [[at.x, at.y]], far: { ...at }, peak: at.y, cut: 0, done: false, letGo: false };
  }

  ease(dt, to, quick) {
    const f = 1 - Math.exp(-dt * (quick || !this.stroke.before.inside(this.edge.x, this.edge.y) ? 48 : 24));
    return { x: this.edge.x + (to.x - this.edge.x) * f, y: this.edge.y + (to.y - this.edge.y) * f };
  }

  // The point on the path so far at a given x or y, for a blade riding back along it.
  along(axis, v) {
    const { path } = this.stroke;
    let best = path[0];
    for (const p of path) if (Math.abs(p[axis] - v) < Math.abs(best[axis] - v)) best = p;
    return best[1 - axis];
  }

  chop(dt, x, y, out) {
    const s = this.stroke;
    const last = s.path.at(-1);
    let to = { x, y: Math.max(-0.1, y + s.lift) };
    if (to.y <= s.far.y) {
      s.far = to;
      s.peak = y;
    }
    s.peak = Math.max(s.peak, y);
    if (to.y - s.far.y > LIFT) {
      // Lifting. The blade first gets as deep as the hand did: a quick chop must
      // not stop short. Then it rides up its groove, and may go on down again.
      if (!s.done && Math.hypot(s.far.x - last[0], s.far.y - last[1]) > 0.12) to = s.far;
      else {
        if (s.done || s.letGo || s.exit || to.y > s.path[0][1] || Math.abs(x - last[0]) > 0.6) {
          this.stroke = null;
          this.peak = s.peak;
          return;
        }
        const e = this.ease(dt, to, true);
        this.edge = { x: this.along(1, e.y), y: e.y };
        return;
      }
    }
    if (s.done) {
      if (s.letGo || s.exit) this.stroke = null;
      return;
    }
    const e = this.ease(dt, to, to === s.far && s.peak > y);
    if (e.y > last[1] + LIFT) {
      this.edge = { x: this.along(1, e.y), y: e.y }; // on the way back down the groove
      return;
    }
    e.y = Math.min(e.y, last[1]); // a chop never cuts upward
    this.edge = e;
    if (s.was && e.y <= 0.02) {
      this.carve([last, [e.x, e.y], this.beyond(last, [e.x, e.y], 0.12)], out);
      out.board = true;
      s.done = true; // resting on the board until the hand lifts
      this.edge.y = 0;
      s.path.push([e.x, 0]);
      return;
    }
    if (this.advance(e, last, out)) return;
    // It stays as deep as it got, so a hand a little higher has been reached too.
    if ((s.letGo || s.exit) && Math.hypot(to.x - e.x, Math.min(to.y, last[1]) - e.y) < 0.02) this.finish(out);
  }

  slice(dt, x, y, out) {
    const s = this.stroke;
    const last = s.path.at(-1);
    const ahead = (a, b) => (a - b) * s.dir; // how far a is past b, going forward
    let to = { x, y: y < SCOOP ? 0.02 : y };
    if (ahead(to.x, s.far.x) >= 0) s.far = to;
    if (ahead(s.far.x, to.x) > LIFT) {
      if (ahead(s.far.x, last[0]) > 0.12) to = s.far; // first get as far as the hand did
      else if (s.letGo) return void this.finish(out);
      else if (ahead(to.x, s.path[0][0]) < 0) {
        this.stroke = null; // back out the way it came in
        this.out = { x, y: Math.max(y, 0.02) };
        return;
      } else {
        // Backing up inside the slit; it goes on from its end when the hand does.
        const e = this.ease(dt, to, true);
        this.edge = { x: e.x, y: this.along(0, e.x) };
        return;
      }
    }
    const e = this.ease(dt, to);
    const gone = ahead(e.x, last[0]);
    if (gone < -LIFT) {
      this.edge = { x: e.x, y: this.along(0, e.x) };
      return;
    }
    // Forward only, and never steeper than SLOPE: the height follows as it goes.
    e.x = last[0] + Math.max(0, gone) * s.dir;
    const most = Math.max(0, gone) * SLOPE;
    e.y = Math.min(last[1] + most, Math.max(last[1] - most, e.y));
    this.edge = e;
    if (this.advance(e, last, out)) return;
    if (s.letGo && ahead(to.x, e.x) < 0.02) this.finish(out); // a hand a little behind counts as reached
  }

  // Cut on to e. True if that brought the blade out of the soap, ending the stroke.
  advance(e, last, out) {
    const s = this.stroke;
    const here = s.before.inside(e.x, e.y);
    if (s.was && !here) {
      this.carve([last, [e.x, e.y], this.beyond(last, [e.x, e.y], 0.12)], out);
      this.stroke = null;
      this.peak = this.hand.y;
      this.out = { x: s.path.at(-1)[0], y: s.path.at(-1)[1] };
      return true;
    }
    s.was = here;
    if (Math.hypot(e.x - last[0], e.y - last[1]) >= STEP) this.carve([last, [e.x, e.y]], out);
    return false;
  }

  carve(points, out) {
    const s = this.stroke;
    s.path.push(points[1]);
    const r = this.soap.cut(points);
    s.cut += r.length;
    out.length += r.length;
    out.freed.push(...r.freed);
    out.dust.push(...r.dust);
    out.changed ||= r.changed;
  }

  beyond(a, b, by) {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [b[0] + ((b[0] - a[0]) / d) * by, b[1] + ((b[1] - a[1]) / d) * by];
  }

  // End the stroke where it is, or snap the last bit if it was nearly through.
  finish(out = { length: 0, freed: [], dust: [], changed: false }) {
    const s = this.stroke;
    if (!s) return out;
    if (s.was && !s.done) {
      const tip = s.path.at(-1);
      const tail = s.path.at(-Math.min(5, s.path.length));
      for (let far = 0.1; tip !== tail && far <= NEAR; far += 0.1) {
        if (s.before.inside(...this.beyond(tail, tip, far))) continue;
        this.carve([tip, this.beyond(tail, tip, far + 0.1)], out);
        break;
      }
    }
    this.stroke = null;
    return out;
  }

  // The blade leans into the direction it is travelling.
  turn(dt) {
    const { x } = this.hand;
    const s = this.stroke;
    let want = 0;
    if (s) {
      const [a, b] = [s.path.at(-Math.min(6, s.path.length)), s.path.at(-1)];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      if (s.done) want = this.roll;
      else if (Math.hypot(dx, dy) > 0.12) want = Math.atan2(dx, -dy);
      else want = (s.dir * Math.PI) / 2;
    } else if (this.zone === 'side') {
      // Face the soap. While held, turn round only once the hand is on its way back.
      const beside = !this.soap.topAt(x);
      if (!this.down) this.facing = x > 0 ? -1 : 1;
      else if (beside && this.going === (x > 0 ? -1 : 1)) this.facing = this.going;
      want = (this.facing * Math.PI) / 2;
    }
    this.roll += (want - this.roll) * (1 - Math.exp(-dt * 22));
  }
}
