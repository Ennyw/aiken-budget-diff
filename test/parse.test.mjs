import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCheckOutput } from '../src/parse.mjs';

const fixture = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

test('parses real aiken check output into module.{test} keys', () => {
  const r = parseCheckOutput(fixture('check-base.json'));
  assert.deepEqual(r.get('escrow/math.{pow_ten}'), {
    module: 'escrow/math', title: 'pow_ten', kind: 'unit', status: 'pass', expectsFailure: false, mem: 28063, cpu: 7850245,
  });
  assert.equal(r.size, 6);
});

test('property tests are kept but carry no units', () => {
  const r = parseCheckOutput(fixture('check-base.json'));
  const p = r.get('escrow/math.{prop_total_pair}');
  assert.equal(p.kind, 'property');
  assert.equal(p.mem, undefined);
});

test('accepts the schema spelling "test" and explicit "kind"', () => {
  const r = parseCheckOutput({
    modules: [{ name: 'm', test: [{ kind: 'unit', title: 't', status: 'fail', execution_units: { mem: 1, cpu: 2 } }] }],
  });
  assert.equal(r.get('m.{t}').status, 'fail');
});

test('rejects output without modules', () => {
  assert.throws(() => parseCheckOutput('{"oops": 1}'), /modules/);
  // Seen on pragma-org/amaru-treasury: config errors go to stdout as text,
  // and contain braces.
  assert.throws(() => parseCheckOutput('  × I could not load the project config file.\n 55 │ x = {\n'), SyntaxError);
});

test('marks tests declared with `fail`', () => {
  const r = parseCheckOutput({ modules: [{ name: 'm', tests: [
    { title: 'ok', status: 'pass', on_failure: 'fail_immediately', execution_units: { mem: 1, cpu: 1 } },
    { title: 'bad', status: 'pass', on_failure: 'succeed_eventually', execution_units: { mem: 1, cpu: 1 } },
  ] }] });
  assert.equal(r.get('m.{ok}').expectsFailure, false);
  assert.equal(r.get('m.{bad}').expectsFailure, true);
});
