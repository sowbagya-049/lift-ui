import test from 'node:test';
import assert from 'node:assert';
import { createSim, step, callLift, board, fillLift, myLift, secondsLeft, compare, loadOf, liftSettings } from '../src/lift.js';

const quiet = (cfg, opts) => createSim(cfg, { traffic: false, waiting: false, ...opts });
const until = (s, done, max = 600) => { for (let i = 0; i < max && !done(s); i++) s = step(s); assert.ok(done(s), 'did not happen in time'); return s; };

test('round robin gives each new call to the next lift', () => {
  let s = quiet({ lifts: 3 });
  const used = [];
  for (const [from, to] of [['5', 'G'], ['4', 'G'], ['3', 'G'], ['2', 'G']]) { s = callLift(s, from, to); used.push(myLift(s)); }
  assert.deepEqual(used, ['A', 'B', 'C', 'A']);
});
test('quickest picks the nearest lift, round robin takes its turn', () => {
  assert.equal(myLift(callLift(quiet({ lifts: 2 }, { mode: 'quick' }), '1', 'R')), 'B');
  assert.equal(myLift(callLift(quiet({ lifts: 2 }), '1', 'R')), 'A');
});
test('a full trip: call, board, arrive', () => {
  let s = callLift(quiet({ lifts: 1 }), 'G', '5');
  const eta = secondsLeft(s);
  const start = s.t;
  s = until(s, (x) => x.me.status === 'arrived');
  assert.equal(s.t - start, eta);
  s = until(board(s), (x) => x.me.status === 'done');
  assert.equal(s.lifts[0].pos, 1);
});
test('full lifts are skipped when assigning', () => {
  const s = callLift(fillLift(quiet({ lifts: 2 }), 'A'), '3', 'G');
  assert.equal(myLift(s), 'B');
});
test('if your lift fills up on the way, another one is sent', () => {
  let s = callLift(quiet({ lifts: 2 }), '3', 'G');
  assert.equal(myLift(s), 'A');
  s = fillLift(s, 'A');
  s = until(s, (x) => x.me.status === 'arrived');
  assert.equal(myLift(s), 'B');
  assert.equal(s.me.skipped[0].lift, 'A');
});
test('demo: a lift that arrives full is skipped with a reason', () => {
  let s = { ...callLift(quiet({ lifts: 2 }), 'G', '3'), rush: 'A' };
  s = until(s, (x) => x.me.skipped.length > 0);
  assert.equal(myLift(s), 'B');
  until(s, (x) => x.me.status === 'arrived');
});
test('with one full lift you wait until it has room', () => {
  let s = fillLift(quiet({ lifts: 1 }), 'A');
  s = callLift(s, '3', 'G');
  assert.equal(myLift(s), null);
  s = until(s, (x) => x.me.status === 'arrived');
});
test('limits are never exceeded in busy traffic', () => {
  let s = createSim({ lifts: 3, maxPeople: 4, maxKg: 300 });
  s.busy = true;
  for (let i = 0; i < 3000; i++) {
    s = step(s);
    for (const l of s.lifts) { assert.ok(l.riders.length <= 4); assert.ok(loadOf(l) <= 300); assert.ok(l.pos >= 0 && l.pos <= 7); }
  }
  const early = s.waiting.map((w) => w.id);
  s.traffic = false;
  s = until(s, (x) => !x.waiting.length, 900);
  assert.ok(early.length > 0);
});
test('doors do not wait forever', () => {
  let s = until(callLift(quiet({ lifts: 1 }), 'R', 'G'), (x) => x.me.status === 'arrived');
  s = until(s, (x) => x.me.status === 'missed', 31);
});
test('lift settings stay in range', () => assert.deepEqual(liftSettings({ lifts: 99, maxPeople: 0, maxKg: 10 }), { lifts: 6, maxPeople: 8, maxKg: 150 }));
test('stairs win for one floor, lift for five', () => {
  assert.ok(compare(1).stairs < compare(1).lift);
  assert.ok(compare(5).lift < compare(5).stairs);
});
