import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffResults } from '../src/diff.mjs';

const unit = (mem, cpu) => ({ kind: 'unit', status: 'pass', mem, cpu });
const map = (o) => new Map(Object.entries(o));

test('classifies changed, unchanged, added, removed and skipped tests', () => {
  const base = map({ a: unit(100, 1000), b: unit(50, 500), gone: unit(1, 1), p: { kind: 'property' } });
  const head = map({ a: unit(110, 1000), b: unit(50, 500), fresh: unit(7, 70), p: { kind: 'property' } });
  const d = diffResults(base, head);
  assert.deepEqual(d.changed.map((c) => c.key), ['a']);
  assert.deepEqual(d.changed[0].mem, { abs: 10, pct: 10 });
  assert.deepEqual(d.changed[0].cpu, { abs: 0, pct: 0 });
  assert.deepEqual(d.unchanged, ['b']);
  assert.deepEqual(d.added.map((x) => x.key), ['fresh']);
  assert.deepEqual(d.removed.map((x) => x.key), ['gone']);
  assert.equal(d.skipped, 1);
  assert.equal(d.increased, 1);
  assert.equal(d.decreased, 0);
});

test('sorts by largest relative change', () => {
  const base = map({ small: unit(100, 100), big: unit(100, 100), down: unit(100, 100) });
  const head = map({ small: unit(101, 100), big: unit(150, 100), down: unit(80, 100) });
  assert.deepEqual(diffResults(base, head).changed.map((c) => c.key), ['big', 'down', 'small']);
});

test('threshold flags only increases above the limit', () => {
  const base = map({ up5: unit(100, 100), up6: unit(100, 100), down: unit(100, 100), cpuUp: unit(100, 100) });
  const head = map({ up5: unit(105, 100), up6: unit(106, 100), down: unit(50, 100), cpuUp: unit(100, 120) });
  const d = diffResults(base, head, { threshold: 5 });
  assert.deepEqual(d.regressions.map((c) => c.key).sort(), ['cpuUp', 'up6']);
});

test('threshold 0 fails on any increase; no threshold never fails', () => {
  const base = map({ a: unit(100, 100) });
  const head = map({ a: unit(101, 100) });
  assert.equal(diffResults(base, head, { threshold: 0 }).regressions.length, 1);
  assert.equal(diffResults(base, head).regressions.length, 0);
});

test('growth from zero has no percentage but still counts', () => {
  const d = diffResults(map({ a: unit(0, 0) }), map({ a: unit(5, 0) }), { threshold: 50 });
  assert.equal(d.changed[0].mem.pct, null);
  assert.equal(d.regressions.length, 1);
});

test('a test that turns into a property test is treated as removed', () => {
  const d = diffResults(map({ a: unit(1, 1) }), map({ a: { kind: 'property' } }));
  assert.equal(d.removed.length, 1);
  assert.equal(d.skipped, 1);
});
