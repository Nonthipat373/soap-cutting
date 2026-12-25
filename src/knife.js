// What the hand does to the soap. Where the button goes down settles it: on the
// soap the knife chops, beside it the knife slices. A chopping hand that goes well out
// beside the soap slices from then on; once it has sliced it never goes back to
// chopping until the button comes up. A slice follows the hand; a chop goes down with
// it and only turns a little toward it.
//
// `edge` is where the blade cuts. `shown` is where to draw it: the same, except that
// when the knife has to be somewhere else at once it glides there.
// No pixels, drawing or sound here: positions are in soap units.
const LIFT = 0.35; // pulling back less than this is just an unsteady hand
const STEP = 0.09; // spacing of points along the path
const NEAR = 0.7; // let go this close to the far side and the rest snaps
const SCOOP = 0.15; // a slice this low goes along the board, under everything
const SLOPE = 0.7; // steepest a slice may climb or dive, so the blade stays level
const END = 0.5; // this near the end of the soap counts as beside it
const OUT = 0.8; // a chopping hand this far from the soap has left it
const APART = 1.2; // a hand this far to the side of the groove, and lifted by RAISED, wants another
const RAISED = 2;
const TURN = 0.24; // how far sideways a chop may go for each step down: about 14 degrees
const WALL = 2.5; // in the air this near taller soap counts as beside it

// One frame of settling to 0 without overshoot, starting and ending gently.
function settle(o, rate, dt) {
  const pull = o.v + rate * o.x;
  const fade = Math.exp(-rate * dt);
  return { x: (o.x + pull * dt) * fade, v: (o.v - rate * pull * dt) * fade };
}
const still = () => ({ x: 0, v: 0 });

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
    this.owed = false; // a chop is still finishing, and slicing comes next
    this.chopping = false; // this hold began on the soap and has not sliced yet
    this.base = null; // where the hand was when a chop last made something fall
    this.stay = null; // where a chop was let go: no need to turn over right there
    this.doubt = 0; // how long the hand has been hovering where the other stroke belongs
    this.slip = [still(), still()]; // how far the drawn knife still is from the edge
    this.spin = 0; // how fast it is rolling
    this.back = null; // on its way out of a cut: { path, way, t from 0 to 1, for seconds }
  }

  get shown() {
    if (!this.back) return { x: this.edge.x + this.slip[0].x, y: this.edge.y + this.slip[1].x };
    const { path, way, t } = this.back;
    let left = way.at(-1) * (1 - t * t * (3 - 2 * t)); // measured along the path from its start
    const k = Math.max(1, way.findIndex((w) => w >= left));
    left = (left - way[k - 1]) / (way[k] - way[k - 1] || 1);
    const [a, b] = [path[k - 1], path[k]];
    return { x: a[0] + (b[0] - a[0]) * left, y: a[1] + (b[1] - a[1]) * left };
  }

  // Put the edge somewhere else at once; the drawn knife glides after it.
  hop(to) {
    const from = this.shown;
    if (this.back) this.slip = [still(), still()];
    this.back = null;
    this.slip[0].x = from.x - to.x;
    this.slip[1].x = from.y - to.y;
    this.edge = { x: to.x, y: to.y };
  }

  // A stroke has ended with soap in the way of where the hand is: the drawn knife
  // comes out along its own cut.
  withdraw(s) {
    if (!this.crosses(this.edge, this.rest())) return;
    const path = [...s.path];
    if (s.kind === 'chop') while (path.length > 1 && path.at(-1)[1] < this.edge.y) path.pop(); // already part-way up
    path.push([this.edge.x, this.edge.y]);
    const way = [0];
    for (let k = 1; k < path.length; k++) way.push(way[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
    if (way.at(-1) > 0.2) this.back = { path, way, t: 0, for: Math.min(0.16, Math.max(0.06, way.at(-1) / 50)) };
  }

  // The edge moved by this much. Where that was toward the drawn knife, the knife
  // waits for it instead of being carried past.
  meet(...by) {
    by.forEach((d, i) => {
      const o = this.slip[i];
      if (d * o.x > 0) o.x -= Math.sign(d) * Math.min(Math.abs(d), Math.abs(o.x));
    });
  }

  // The knife appears here: nothing to glide from. For a finger, which does not hover.
  appear() {
    this.slip = [still(), still()];
    this.back = null;
    this.spin = 0;
    this.roll = this.zone === 'side' ? (this.facing * Math.PI) / 2 : 0;
  }

  place(x, y) {
    const { soap } = this;
    const top = soap.roofAt(x);
    if (!top) return 'side';
    if (y > top + 0.25) {
      // In the air over a part already cut lower, facing the cut side of a taller one.
      // The soap's own shoulders, like the head of a star, do not count.
      for (const way of [-1, 1])
        for (let d = 0.25; d <= WALL; d += 0.25) {
          if (!soap.inside(x + way * d, y)) continue;
          if (soap.form.depth(x + way * d, y) > 0.3) return 'side';
          break;
        }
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
    this.chopping = this.zone === 'top';
    this.base = this.stay = null;
    this.doubt = 0;
    this.out = { x, y: Math.max(y, 0.02) };
    if (this.zone === 'side') {
      // Pressed just inside the end: start from outside it all the same.
      const way = this.soap.topAt(x + END) ? -0.1 : 0.1;
      while (this.soap.inside(this.out.x, this.out.y)) this.out.x += way;
    }
    if (this.zone === 'side') this.facing = this.out.x > 0 ? -1 : 1;
    this.hop(this.rest());
  }

  // The blade still catches up with the hand; then the cut is complete.
  release() {
    this.down = false;
    this.stay = this.zone === 'top' ? { ...this.hand } : null;
    if (this.stroke) this.stroke.letGo = true;
  }

  // Where the knife is held when it is not cutting.
  rest() {
    const { x, y } = this.hand;
    if (this.zone === 'side') return this.down && this.soap.inside(x, y) ? { ...this.out } : { x, y: Math.max(y, 0.02) };
    // on top, and not down into every nick it passes over
    const { soap } = this;
    const top = soap.roofAt(x) && Math.max(soap.roofAt(x), Math.min(soap.roofAt(x - 0.2), soap.roofAt(x + 0.2)));
    return { x, y: Math.max(y, top + 0.12) };
  }

  // Returns { length, freed, dust, board, changed } for this frame, and the kind of
  // stroke it was: a quick one can begin and end within the frame.
  move(dt, x, y) {
    const out = { length: 0, freed: [], dust: [], board: false, changed: false };
    const from = this.hand;
    this.hand = { x, y };
    if (Math.abs(x - from.x) > 0.02) this.going = Math.sign(x - from.x);
    if (this.down) this.leave();
    if (!this.stroke) this.idle(from, dt);
    const cutting = this.stroke;
    if (cutting) {
      // Small steps along the hand's own path keep fast strokes curved.
      const n = Math.max(2, Math.min(8, Math.ceil(Math.hypot(x - from.x, y - from.y) / 0.3)));
      const start = this.edge;
      for (let k = 1; k <= n && this.stroke; k++) {
        const [hx, hy] = [from.x + ((x - from.x) * k) / n, from.y + ((y - from.y) * k) / n];
        const { kind, exit } = this.stroke;
        out.kind = kind;
        if (exit) this.chop(dt / n, exit.x, exit.y, out);
        else if (kind === 'chop') this.chop(dt / n, hx, hy, out);
        else this.slice(dt / n, hx, hy, out);
      }
      this.meet(this.edge.x - start.x, this.edge.y - start.y);
      if (!this.stroke) this.withdraw(cutting);
      if (!this.stroke && this.owed) {
        // The hand may have been back through the soap already: do that slice too.
        this.owed = false;
        if (this.soap.inside(x, y) || this.crosses(this.out, this.hand)) {
          this.begin('slice', this.out, 0, Math.sign(x - this.out.x) || 1);
          this.stroke.letGo = !this.down;
        }
      }
    } else {
      // Held clear of the soap it keeps right up with the hand.
      const to = this.rest();
      const jump = Math.hypot(to.x - this.edge.x, to.y - this.edge.y) > Math.hypot(x - from.x, y - from.y) + 0.1;
      if (this.back) this.edge = to;
      else if (jump) this.hop(to);
      else {
        this.meet(to.x - this.edge.x, to.y - this.edge.y);
        this.edge = to;
      }
    }
    if (out.freed.length) this.base = x;
    if (this.back && (this.back.t += dt / this.back.for) >= 1) {
      this.back.t = 1;
      this.hop(this.edge);
    }
    // Quicker when it is wanted for a cut, or the cut would open up ahead of it.
    this.slip = this.slip.map((o) => settle(o, this.stroke ? 45 : 26, dt));
    this.turn(dt);
    return out;
  }

  // A chopping hand that has gone out beside the soap: slice from there. High over
  // the end does not count, nor does a gap a few cuts have left.
  leave() {
    const { x, y } = this.hand;
    const { soap, stroke } = this;
    if (stroke?.kind === 'slice' || (this.zone === 'side' && !stroke)) return;
    if (y >= soap.high) return;
    // It has to go there itself: not stand where the soap has just fallen away.
    if (this.base !== null && Math.abs(x - this.base) < OUT) return;
    for (const d of [0, OUT / 2, OUT]) if (soap.topAt(x - d) || soap.topAt(x + d)) return;
    // Already across on the other side: the way back in is from where it was.
    if (stroke?.exit && this.crosses(this.out, this.hand)) return;
    if (this.zone === 'top') this.facing = x > 0 ? -1 : 1;
    this.zone = 'side';
    this.out = { x, y: Math.max(y, 0.02) };
    if (stroke && !stroke.exit) {
      stroke.exit = { x: stroke.far.x, y: stroke.far.y - stroke.lift }; // it still gets as deep as the hand did
      this.owed = true;
    }
  }

  idle(from, dt) {
    const { x } = this.hand;
    const y = Math.max(this.hand.y, 0.02); // the board is as low as a blade goes
    if (!this.down) {
      const zone = this.place(x, y);
      if (this.stay && Math.hypot(x - this.stay.x, y - this.stay.y) > APART) this.stay = null;
      if (zone === this.zone) this.doubt = 0;
      else if ((this.doubt += dt) > 0.06 && !(this.stay && zone === 'side')) this.zone = zone;
      return;
    }
    if (this.zone === 'side' && this.chopping && this.soap.topAt(x) && y > this.soap.topAt(x) + 0.1) {
      this.zone = 'top'; // out and back over the top without slicing: still chopping
      this.peak = y;
    }
    if (this.zone === 'side') {
      if (!this.soap.inside(x, y) && !this.crosses(this.out, { x, y })) this.out = { x, y };
      else if (Math.abs(x - this.out.x) > 0.05) this.begin('slice', this.out, 0, Math.sign(x - this.out.x));
      return;
    }
    const top = this.soap.roofAt(x);
    if (!top) {
      this.peak = y; // beside the soap: only coming down on it again starts a chop
      return;
    }
    // Come up against something taller from the side: it goes on top, and it takes
    // another push down to chop that.
    if (from.y < top - 0.1 && this.soap.roofAt(from.x) < top - 0.3) this.peak = y;
    this.peak = Math.max(this.peak, y);
    if (y > Math.min(this.peak, top) - 0.1) return;
    // Pressed on the front of the soap: the knife starts at the top all the same.
    const before = this.soap.roofAt(from.x);
    this.begin('chop', { x: before ? from.x : x, y: Math.max(before, top) + 0.1 }, Math.max(0, top - this.peak));
  }

  crosses(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.25);
    for (let k = 1; k < n; k++) if (this.soap.inside(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)) return true;
    return false;
  }

  begin(kind, at, lift, dir = 0) {
    if (dir) this.facing = dir;
    if (kind === 'slice') this.chopping = false;
    this.hop(at);
    // Leaving is judged by the soap as it was when this stroke began.
    const before = Object.assign(Object.create(Object.getPrototypeOf(this.soap)), this.soap);
    this.stroke = { kind, lift, dir, before, path: [[at.x, at.y]], far: { ...at }, peak: at.y, cut: 0, lean: 0, done: false, letGo: false };
  }

  ease(dt, to, quick) {
    const f = 1 - Math.exp(-dt * (quick || !this.stroke.before.inside(this.edge.x, this.edge.y) ? 48 : 30));
    return { x: this.edge.x + (to.x - this.edge.x) * f, y: this.edge.y + (to.y - this.edge.y) * f };
  }

  // The point on the path so far at a given x or y, for a blade riding back along it.
  along(axis, v) {
    const { path } = this.stroke;
    const o = 1 - axis;
    for (let k = path.length - 1; k > 0; k--) {
      const [a, b] = [path[k - 1], path[k]];
      const t = (v - a[axis]) / (b[axis] - a[axis]);
      if (t >= 0 && t <= 1) return a[o] + (b[o] - a[o]) * t;
    }
    return Math.abs(path[0][axis] - v) < Math.abs(path.at(-1)[axis] - v) ? path[0][o] : path.at(-1)[o];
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
      if (!s.done && last[1] - s.far.y > 0.12) to = s.far;
      else {
        if (s.letGo || s.exit || to.y > s.path[0][1] || (to.y - s.far.y > RAISED && Math.abs(x - this.edge.x) > APART)) {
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
      else {
        const { y: down } = this.ease(dt, { x, y: 0 }, true); // resting on the board
        this.edge = { x: this.along(1, down), y: down };
      }
      return;
    }
    const e = this.ease(dt, to, to === s.far && s.peak > y);
    if (e.y > last[1] + LIFT) {
      this.edge = { x: this.along(1, e.y), y: e.y }; // on the way back down the groove
      return;
    }
    // Never upward, and sideways only while going down, easing into the turn.
    const at = this.edge.y < last[1] ? this.edge : { x: last[0], y: last[1] };
    e.y = Math.min(e.y, at.y);
    const down = at.y - e.y;
    const want = Math.min(TURN, Math.max(-TURN, (to.x - at.x) * 0.4));
    s.lean += (want - s.lean) * (1 - Math.exp(-down * 1.5));
    e.x = at.x + s.lean * down;
    this.edge = e;
    if ((s.was || s.cut) && e.y <= 0.02) {
      this.carve([last, [e.x, e.y], this.beyond(last, [e.x, e.y], 0.12)], out);
      out.board = true;
      s.done = true; // resting on the board until the hand lifts
      this.edge.y = 0;
      s.path.push([e.x, 0]);
      return;
    }
    if (this.advance(e, last, out, () => s.before.roofAt(e.x) > 0)) return;
    // It stays as deep as it got, so a hand a little higher has been reached too.
    if ((s.letGo || s.exit) && e.y - to.y < 0.02) this.finish(out);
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
    if (this.advance(e, last, out, () => this.crosses(e, to))) return;
    if (s.letGo && ahead(to.x, e.x) < 0.02) this.finish(out); // a hand a little behind counts as reached
  }

  // Cut on to e. True if that brought the blade out of the soap, ending the stroke,
  // unless there is `more` soap to come: under the arm of a star, across a gap.
  advance(e, last, out, more) {
    const s = this.stroke;
    const here = s.before.inside(e.x, e.y);
    if (s.was && !here) {
      this.carve([last, [e.x, e.y], this.beyond(last, [e.x, e.y], 0.12)], out);
      if (more()) {
        s.was = false;
        return false;
      }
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

  // Chopping, the blade leans as little as the cut does; slicing, it lies along it.
  turn(dt) {
    const { x } = this.hand;
    const s = this.stroke;
    let want = 0;
    if (s?.kind === 'chop') want = Math.atan(s.lean);
    else if (s) {
      const [a, b] = [s.path.at(-Math.min(6, s.path.length)), s.path.at(-1)];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      want = Math.hypot(dx, dy) > 0.12 ? Math.atan2(dx, -dy) : (s.dir * Math.PI) / 2;
    } else if (this.zone === 'side') {
      // Face the soap. While held, turn round only once the hand is on its way back.
      const beside = !this.soap.topAt(x);
      if (!this.down) this.facing = x > 0 ? -1 : 1;
      else if (beside && this.going === (x > 0 ? -1 : 1)) this.facing = this.going;
      want = (this.facing * Math.PI) / 2;
    }
    const o = settle({ x: this.roll - want, v: this.spin }, s?.kind === 'slice' || (this.down && this.zone === 'side' && !this.chopping) ? 34 : 18, dt);
    this.roll = want + o.x;
    this.spin = o.v;
  }
}
