import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readInputs } from '../src/main.mjs';
import { resolveVersion } from '../src/resolve-version.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'abd-'));

test('reads the base commit and PR number from the pull_request event', () => {
  const dir = tmp();
  const ev = join(dir, 'event.json');
  writeFileSync(ev, JSON.stringify({ pull_request: { number: 12, base: { sha: 'abc123' }, head: { sha: 'def4567890' } } }));
  const i = readInputs([], { GITHUB_EVENT_PATH: ev, INPUT_FAIL_THRESHOLD: '5', INPUT_COMMENT: 'true', INPUT_TOKEN: 'x' });
  assert.equal(i.base, 'abc123');
  assert.equal(i.prNumber, 12);
  assert.equal(i.prHeadSha, 'def4567890');
  assert.equal(i.threshold, 5);
  assert.equal(i.comment, true);
});

test('never comments outside pull requests, or when comment is "false"', () => {
  assert.equal(readInputs([], { INPUT_BASE_REF: 'main' }).comment, false);
  const dir = tmp();
  const ev = join(dir, 'event.json');
  writeFileSync(ev, JSON.stringify({ pull_request: { number: 1, base: { sha: 's' } } }));
  assert.equal(readInputs([], { GITHUB_EVENT_PATH: ev, INPUT_COMMENT: 'false' }).comment, false);
});

test('rejects a nonsense threshold', () => {
  assert.throws(() => readInputs([], { INPUT_FAIL_THRESHOLD: 'lots' }), /non-negative number/);
  assert.equal(readInputs([], {}).threshold, null);
});

test('splits check-args, keeping quoted parts together', () => {
  assert.deepEqual(readInputs([], { INPUT_CHECK_ARGS: '-m "escrow/math.{pow_ten}" -e' }).checkArgs,
    ['-m', 'escrow/math.{pow_ten}', '-e']);
});

test('aiken version comes from the input, else aiken.toml', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'aiken.toml'), 'name = "x/y"\ncompiler = "v1.1.24"\n');
  assert.equal(resolveVersion('', dir), 'v1.1.24');
  assert.equal(resolveVersion('1.1.20', dir), 'v1.1.20');
  assert.throws(() => resolveVersion('', tmp()), /No aiken.toml/);
  // Real projects (e.g. aiken-lang/merkle-patricia-forestry) omit `compiler`.
  const bare = tmp();
  writeFileSync(join(bare, 'aiken.toml'), 'name = "x/y"\n');
  assert.equal(resolveVersion('', bare), null);
});

test('the base side gets its own compiler only when its aiken.toml asks for a different one', async () => {
  const { resolveBaseVersion } = await import('../src/resolve-version.mjs');
  const { execFileSync } = await import('node:child_process');
  const repo = tmp();
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
  g('init', '-q');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(repo, 'contracts'));
  writeFileSync(join(repo, 'contracts', 'aiken.toml'), 'compiler = "v1.1.21"\n');
  g('add', '-A'); g('-c', 'user.name=t', '-c', 'user.email=t@e', 'commit', '-qm', 'base');
  const base = g('rev-parse', 'HEAD');
  const projectDir = join(repo, 'contracts');
  assert.equal(resolveBaseVersion({ projectDir, base, headVersion: 'v1.1.24' }), 'v1.1.21');
  assert.equal(resolveBaseVersion({ projectDir, base, headVersion: 'v1.1.21' }), null);
  assert.equal(resolveBaseVersion({ projectDir, base, headVersion: null }), null);
  assert.equal(resolveBaseVersion({ input: 'v1.1.24', projectDir, base, headVersion: 'v1.1.24' }), null);
});

test('a compiler value that is not a plain version is refused', () => {
  const withCompiler = (v) => {
    const dir = tmp();
    writeFileSync(join(dir, 'aiken.toml'), `compiler = ${v}\n`);
    return dir;
  };
  // Would make setup-aiken download a binary from another repository.
  assert.throws(() => resolveVersion('', withCompiler('"v1.1.24/../../../../../evil/x/releases/download/v1"')), /not an Aiken version/);
  assert.throws(() => resolveVersion('v1.1.24\nbase=v1', tmp()), /not an Aiken version/);
  assert.equal(resolveVersion('', withCompiler("'1.1.24'")), 'v1.1.24');
  assert.equal(resolveVersion('v1.1.24+bacbeb3', tmp()), 'v1.1.24'); // as `aiken --version` prints it
  assert.equal(resolveVersion('v1.0.29-alpha', tmp()), 'v1.0.29-alpha');
});

test('escapes line breaks in workflow commands', async () => {
  const { escapeData } = await import('../src/log.mjs');
  assert.equal(escapeData('100%\n::warning::x'), '100%25%0A::warning::x');
});
