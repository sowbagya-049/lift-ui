// Simulated lifts. Replace this file with a real lift-controller feed later.
export const ORDER = ['R', '5', '4', '3', '2', '1', 'G', 'P1']; // top to bottom
export const SEC_PER_FLOOR = 4, SEC_PER_STOP = 10, SEC_PER_STAIR = 20;
export const HOLD_FOR_YOU = 30;   // doors wait this long for you to get in
export const MY_KG = 68;
export const MAX_LIFTS = 6;
export const LETTERS = 'ABCDEF';
const START = [0, 6, 3, 7, 1, 5]; // parking floor for each lift at start-up
const UP = -1, DOWN = 1;          // direction as a step through ORDER

const clamp = (n, lo, hi, d) => Math.min(hi, Math.max(lo, Math.round(Number(n)) || d));
export const liftSettings = (p = {}) => ({
  lifts: clamp(p.lifts, 1, MAX_LIFTS, 2),
  maxPeople: clamp(p.maxPeople, 1, 30, 8),
  maxKg: clamp(p.maxKg, 150, 3000, 630)
});

export const loadOf = (l) => l.riders.reduce((sum, r) => sum + r.kg, 0);
export const hasRoom = (s, l, kg = MY_KG) => l.riders.length < s.maxPeople && loadOf(l) + kg <= s.maxKg;
export const floorOf = (l) => ORDER[l.pos];
export const dirOf = (p) => Math.sign(ORDER.indexOf(p.to) - ORDER.indexOf(p.from));

function random(s) { s.seed = (s.seed * 48271) % 2147483647; return s.seed / 2147483647; }

export function createSim(place, { traffic = true, seed = 7, mode = 'robin', waiting = true } = {}) {
  const set = liftSettings(place);
  const s = {
    t: 0, seed, traffic, busy: false, mode, next: 0, nextId: 1, me: null,
    maxPeople: set.maxPeople, maxKg: set.maxKg, waiting: [],
    lifts: Array.from({ length: set.lifts }, (_, i) => ({ id: LETTERS[i], pos: START[i], dir: 0, move: 0, dwell: 0, riders: [] }))
  };
  if (waiting) for (const [from, to] of [['4', 'G'], ['4', 'G'], ['2', 'G']]) addPerson(s, from, to);
  return s;
}

// Rough seconds until a lift could open its doors at a floor.
export function estimate(s, l, floor, dir) {
  const f = ORDER.indexOf(floor);
  const stops = [...l.riders.map((r) => ORDER.indexOf(r.to)), ...s.waiting.filter((w) => w.lift === l.id).map((w) => ORDER.indexOf(w.from))];
  const between = (a, b) => new Set(stops.filter((x) => (x - a) * (x - b) < 0)).size * SEC_PER_STOP;
  const used = l.dwell - l.move;
  if (!l.dir) return Math.abs(f - l.pos) * SEC_PER_FLOOR + used;
  if ((f - l.pos) * l.dir >= (l.move ? 1 : 0) && dir === l.dir) return Math.abs(f - l.pos) * SEC_PER_FLOOR + between(l.pos, f) + used;
  const turn = l.dir > 0 ? Math.max(l.pos, ...stops) : Math.min(l.pos, ...stops); // finish this direction first
  return (Math.abs(turn - l.pos) + Math.abs(turn - f)) * SEC_PER_FLOOR + between(l.pos, turn) + between(turn, f) + SEC_PER_STOP + used;
}

// Give a waiting person a lift. Full lifts are always skipped.
function assign(s, person, not) {
  const ok = (l) => l.id !== not && hasRoom(s, l, person.kg);
  const dir = dirOf(person);
  // Someone already waiting here for the same direction: share their lift.
  const mate = s.waiting.find((w) => w !== person && w.lift && w.from === person.from && dirOf(w) === dir);
  const shared = mate && s.lifts.find((l) => l.id === mate.lift && ok(l));
  let lift = shared, why = shared ? 'shared' : s.mode;
  if (!lift && s.mode === 'quick') {
    lift = s.lifts.filter(ok).sort((a, b) => estimate(s, a, person.from, dir) - estimate(s, b, person.from, dir))[0];
  } else if (!lift) {
    for (let k = 0; k < s.lifts.length && !lift; k++) {
      const i = (s.next + k) % s.lifts.length;
      if (ok(s.lifts[i])) { lift = s.lifts[i]; s.next = (i + 1) % s.lifts.length; }
    }
  }
  person.lift = lift?.id ?? null;
  person.why = why;
}

function addPerson(s, from, to, extra = {}) {
  const person = { id: s.nextId++, from, to, kg: extra.me ? MY_KG : 55 + Math.floor(random(s) * 36), lift: null, ...extra };
  s.waiting.push(person);
  assign(s, person);
  return person;
}

// Unload, load and choose a direction for a lift standing at a floor.
function visit(s, l) {
  const f = l.pos, floor = ORDER[f];
  const before = l.riders.length;
  if (l.riders.some((r) => r.me && r.to === floor)) Object.assign(s.me, { status: 'done', doneAt: s.t });
  l.riders = l.riders.filter((r) => r.to !== floor);
  let stop = l.riders.length !== before;

  const mine = s.waiting.filter((w) => w.lift === l.id);
  const here = mine.filter((w) => w.from === floor).sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0));
  const stops = [...l.riders.map((r) => ORDER.indexOf(r.to)), ...mine.map((w) => ORDER.indexOf(w.from))];
  const ahead = (d) => stops.some((x) => (x - f) * d > 0);
  if (l.riders.length) l.dir = dirOf({ from: floor, to: l.riders[0].to });
  else if (!(l.dir && (ahead(l.dir) || here.some((w) => dirOf(w) === l.dir)))) l.dir = here.length ? dirOf(here[0]) : ahead(DOWN) ? DOWN : ahead(UP) ? UP : 0;

  // Demo: other people get in just before you, so you see what happens.
  if (s.rush === l.id && here.some((w) => w.me && dirOf(w) === l.dir)) { pack(s, l, l.dir); s.rush = null; stop = true; }

  let held = 0, heldKg = 0; // the space kept for you while the doors wait
  for (const w of here.filter((x) => dirOf(x) === l.dir)) {
    stop = true;
    const fits = l.riders.length + held < s.maxPeople && loadOf(l) + heldKg + w.kg <= s.maxKg;
    if (!fits) {
      if (w.me) s.me.skipped.push({ lift: l.id, why: l.riders.length + held >= s.maxPeople ? 'people' : 'weight' });
      assign(s, w, l.id);
    } else if (w.me) {
      Object.assign(s.me, { status: 'arrived', arrivedAt: s.t }); held = 1; heldKg = w.kg;
    } else {
      l.riders.push(w); s.waiting.splice(s.waiting.indexOf(w), 1);
    }
  }
  if (stop) l.dwell = SEC_PER_STOP;
}

const holding = (s, l) => s.me?.status === 'arrived' && s.waiting.some((w) => w.me && w.lift === l.id);

// Move everything forward by one second.
export function step(prev) {
  const s = structuredClone(prev);
  s.t++;
  if (s.traffic && s.waiting.length < 12 && random(s) < (s.busy ? 0.3 : 0.07)) {
    const other = ORDER[Math.floor(random(s) * ORDER.length)];
    if (other !== 'G') random(s) < 0.5 ? addPerson(s, 'G', other) : addPerson(s, other, 'G');
  }
  for (const w of s.waiting) if (!w.lift) assign(s, w);
  for (const l of s.lifts) {
    if (holding(s, l)) {
      if (s.t - s.me.arrivedAt < HOLD_FOR_YOU) continue;
      s.me.status = 'missed';
      s.waiting = s.waiting.filter((w) => !w.me);
    }
    if (l.dwell > 0) { l.dwell--; continue; }
    if (!l.move) {
      visit(s, l);
      if (!l.dwell && l.dir) l.move = 1;
    } else if (++l.move >= SEC_PER_FLOOR) {
      l.pos += l.dir; l.move = 0; visit(s, l);
    }
  }
  return s;
}

export function callLift(prev, from, to) {
  if (from === to || prev.me?.status === 'riding') return prev;
  const s = cancelCall(prev);
  s.me = { from, to, status: 'waiting', calledAt: s.t, skipped: [] };
  addPerson(s, from, to, { me: true });
  return s;
}

export function cancelCall(prev) {
  const s = structuredClone(prev);
  s.waiting = s.waiting.filter((w) => !w.me);
  if (s.me?.status !== 'riding') s.me = null;
  return s;
}

export function board(prev) {
  if (prev.me?.status !== 'arrived') return prev;
  const s = structuredClone(prev);
  const me = s.waiting.find((w) => w.me);
  const l = s.lifts.find((x) => x.id === me.lift);
  l.riders.push(me);
  s.waiting.splice(s.waiting.indexOf(me), 1);
  Object.assign(s.me, { status: 'riding', boardedAt: s.t, lift: l.id });
  l.dwell = 2;
  return s;
}

// The lift that is coming for you, or carrying you.
export const myLift = (s) => s.waiting.find((w) => w.me)?.lift ?? s.me?.lift ?? null;

// Seconds until your lift arrives (waiting) or you reach your floor (riding).
export function secondsLeft(sim) {
  const status = sim.me?.status;
  if (status !== 'waiting' && status !== 'riding') return 0;
  let s = { ...sim, traffic: false, rush: null };
  for (let n = 1; n <= 600; n++) {
    s = step(s);
    if (s.me.status !== status) return n;
  }
  return null;
}

// Demo helper: pack a lift so you can see what "full" looks like.
export function fillLift(prev, id) {
  const s = structuredClone(prev);
  const l = s.lifts.find((x) => x.id === id);
  if (!l.dir) l.dir = l.pos === ORDER.length - 1 ? UP : DOWN;
  if (l.pos === (l.dir > 0 ? ORDER.length - 1 : 0) && !l.move) return prev;
  pack(s, l, l.dir);
  return s;
}
function pack(s, l, dir) {
  const to = dir > 0 ? ORDER[ORDER.length - 1] : ORDER[0];
  while (hasRoom(s, l)) l.riders.push({ id: s.nextId++, to, kg: 55 + Math.floor(random(s) * 36) });
}

export function compare(floors, wait = 44) {
  return { lift: wait + floors * SEC_PER_FLOOR, stairs: floors * SEC_PER_STAIR };
}
