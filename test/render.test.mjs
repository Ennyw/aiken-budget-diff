import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCheckOutput } from '../src/parse.mjs';
import { diffResults } from '../src/diff.mjs';
import { renderMarkdown, markerFor, MARKER } from '../src/render.mjs';

const fixture = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const base = parseCheckOutput(fixture('check-base.json'));
const head = parseCheckOutput(fixture('check-head.json'));

// Snapshot of the comment for the fixture project. Regenerate with
// UPDATE_SNAPSHOTS=1 npm test, then review the diff.
test('renders the fixture diff (snapshot)', () => {
  const md = renderMarkdown(diffResults(base, head, { threshold: 10 }), {
    baseLabel: 'a1b2c3d', headLabel: 'e4f5a6b',
  });
  const snap = new URL('./fixtures/comment.snapshot.md', import.meta.url);
  if (process.env.UPDATE_SNAPSHOTS) writeFileSync(snap, md);
  assert.equal(md, readFileSync(snap, 'utf8'));
});

test('starts with the hidden marker used to find the sticky comment', () => {
  assert.ok(renderMarkdown(diffResults(base, head)).startsWith(MARKER));
});

test('says so plainly when nothing changed', () => {
  const md = renderMarkdown(diffResults(base, base));
  assert.match(md, /No change in execution costs across 5 tests/);
  assert.doesNotMatch(md, /\| Test \|/);
});

test('explains a missing base', () => {
  const md = renderMarkdown(diffResults(new Map(), head), { baseMissing: true });
  assert.match(md, /every test is listed as new/);
  assert.match(md, /New tests \(5\)/);
});

test('no caution block without a threshold', () => {
  assert.doesNotMatch(renderMarkdown(diffResults(base, head)), /CAUTION/);
});

test('a custom title gets its own marker, so projects keep separate comments', () => {
  const md = renderMarkdown(diffResults(base, head), { title: 'Escrow budget' });
  assert.ok(md.startsWith('<!-- aiken-budget-diff: Escrow budget -->\n### Escrow budget'));
  assert.notEqual(markerFor('Escrow budget'), markerFor('Treasury budget'));
  assert.equal(markerFor(), MARKER);
});

test('a base that does not compile gets a clear note, not a list of "new" tests', () => {
  const md = renderMarkdown(diffResults(new Map(), head), { baseError: 'exit code 1, no test results' });
  assert.match(md, /failed on the base commit/);
  assert.doesNotMatch(md, /New tests|\| Test \|/);
});

test('huge diffs stay under GitHub\'s 65,536 character comment limit', () => {
  // Shaped like aiken-lang/stdlib: ~1,000 tests, all changed at once.
  const unit = (mem, cpu) => ({ kind: 'unit', status: 'pass', mem, cpu });
  const b = new Map(); const h = new Map();
  for (let i = 0; i < 1200; i++) {
    const key = `aiken/collection/dict.some_long_module_name.{test_number_${i}_with_a_fairly_long_name}`;
    b.set(key, unit(1000 + i, 100000 + i));
    h.set(key, unit(1100 + i, 90000 + i));
    b.set(`gone.{t${i}}`, unit(1, 1));
    h.set(`new.{t${i}}`, unit(1, 1));
  }
  const md = renderMarkdown(diffResults(b, h, { threshold: 1 }));
  assert.ok(md.length < 65536, `length ${md.length}`);
  assert.match(md, /…and 1150 more changed tests with smaller changes, 1150 of them over the limit/);
  assert.match(md, /- …and 1150 more/);
});

test('only added or removed tests: no "0 tests changed"', () => {
  const unit = (mem, cpu) => ({ kind: 'unit', status: 'pass', mem, cpu });
  const b = new Map([['a.{x}', unit(1, 1)]]);
  const h = new Map([['a.{x}', unit(1, 1)], ['a.{y}', unit(2, 2)]]);
  const md = renderMarkdown(diffResults(b, h));
  assert.match(md, /No existing test changed cost \(1 test compared\)\. Tests 1 added\./);
  assert.doesNotMatch(md, /0 tests changed/);
});

test('a project without unit tests says so instead of "0 tests"', () => {
  const md = renderMarkdown(diffResults(new Map(), new Map()));
  assert.match(md, /No unit tests found/);
});

test('labels failing tests, whose cost may be partial', () => {
  const t = (status, mem) => ({ kind: 'unit', status, mem, cpu: mem });
  const b = new Map([['a.{broke}', t('pass', 100)], ['a.{fixed}', t('fail', 10)]]);
  const h = new Map([['a.{broke}', t('fail', 50)], ['a.{fixed}', t('pass', 20)]]);
  const md = renderMarkdown(diffResults(b, h));
  assert.match(md, /1 unit test fails on this PR/);
  assert.match(md, /`a\.\{broke\}` <sub>\(failing\)<\/sub>/);
  assert.match(md, /`a\.\{fixed\}` <sub>\(was failing\)<\/sub>/);
});
