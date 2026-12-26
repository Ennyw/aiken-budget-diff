// End-to-end: build a real git repo containing the fixture Aiken project,
// change it in a second commit, and run the action's entry point against it
// with the real `aiken` binary. Skipped when aiken isn't installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const main = join(here, '..', 'src', 'main.mjs');
const aiken = process.env.AIKEN_BIN || 'aiken';
const hasAiken = spawnSync(aiken, ['--version']).status === 0;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function commitAll(dir, msg) {
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', msg);
}

/** origin repo with base + head commits, and a shallow clone of head (like actions/checkout). */
function makeRepo({ withBaseProject = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'abd-e2e-'));
  const origin = join(root, 'origin');
  git(root, 'init', '-q', '-b', 'main', origin);
  if (withBaseProject) {
    cpSync(join(here, 'fixtures', 'project'), join(origin, 'contracts'), { recursive: true });
  } else {
    cpSync(join(here, 'fixtures', 'project', '.gitignore'), join(origin, 'README'));
  }
  commitAll(origin, 'base');
  const baseSha = git(origin, 'rev-parse', 'HEAD');
  cpSync(join(here, 'fixtures', 'project'), join(origin, 'contracts'), { recursive: true });
  cpSync(join(here, 'fixtures', 'head-changes'), join(origin, 'contracts'), { recursive: true });
  commitAll(origin, 'head');

  const clone = join(root, 'clone');
  git(root, 'clone', '-q', '--depth=1', `file://${origin}`, clone);
  return { clone, baseSha };
}

function runMain(cwd, args) {
  const out = join(mkdtempSync(join(tmpdir(), 'abd-out-')), 'report.md');
  const r = spawnSync('node', [main, '--aiken', aiken, '--dir', 'contracts', '--out', out, '--no-comment', ...args], {
    cwd, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', GITHUB_EVENT_PATH: '' },
  });
  let md = '';
  try { md = readFileSync(out, 'utf8'); } catch {}
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, md };
}

const normalise = (md) => md.replace(/Comparing `\w+` → `\w+`/, 'Comparing `a1b2c3d` → `e4f5a6b`');

test('real aiken: shallow clone, fetches base, matches the snapshot, fails past threshold', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone, baseSha } = makeRepo();
  const r = runMain(clone, ['--base', baseSha, '--threshold', '10']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /grew by more than 10%: escrow\/math\.\{total_three\}/);
  assert.equal(normalise(r.md), readFileSync(join(here, 'fixtures', 'comment.snapshot.md'), 'utf8'));
  // The temporary worktree for the base commit is cleaned up.
  assert.equal(git(clone, 'worktree', 'list').split('\n').length, 1);
});

test('real aiken: passes when no threshold is set', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone, baseSha } = makeRepo();
  const r = runMain(clone, ['--base', baseSha]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.md, /3 tests changed/);
});

test('real aiken: base commit without the project lists every test as new', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone, baseSha } = makeRepo({ withBaseProject: false });
  const r = runMain(clone, ['--base', baseSha, '--threshold', '0']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.md, /every test is listed as new/);
  assert.match(r.md, /New tests \(5\)/);
});

test('real aiken: comparing a commit with itself reports no change', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone } = makeRepo();
  const r = runMain(clone, ['--base', 'HEAD']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.md, /No change in execution costs across 5 tests/);
});

test('real aiken: base given as a branch name that only exists on origin', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone, baseSha } = makeRepo();
  // Point a branch at the base commit in origin only; the shallow clone lacks it.
  const origin = join(clone, '..', 'origin');
  git(origin, 'branch', 'base-branch', baseSha);
  const r = runMain(clone, ['--base', 'base-branch']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.md, /3 tests changed/);
});

test('real aiken: a base that cannot be fetched fails with a clear message', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone } = makeRepo();
  const r = runMain(clone, ['--base', 'no-such-branch']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Could not fetch "no-such-branch" from origin/);
});

test('real aiken: traces are left out by default, and trace-level verbose puts them back', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone, baseSha } = makeRepo();
  const silent = runMain(clone, ['--base', baseSha]);
  const verbose = runMain(clone, ['--base', baseSha, '--trace-level', 'verbose']);
  // total_three runs a `fail @"negative amount"` branch check; its trace costs memory.
  assert.match(silent.md, /`escrow\/math\.\{total_three\}` \| 15,229 \|/);
  assert.match(verbose.md, /`escrow\/math\.\{total_three\}` \| 15,529 \|/);
});

test('real aiken: a base-ref that looks like a git option is refused', { skip: !hasAiken && 'aiken not installed' }, () => {
  const { clone } = makeRepo();
  const r = runMain(clone, ['--base=--upload-pack=touch /tmp/pwned']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Invalid base-ref/);
});

test('aiken does not see the token, and its output cannot issue workflow commands', () => {
  const { clone, baseSha } = makeRepo();
  const fake = join(mkdtempSync(join(tmpdir(), 'abd-fake-')), 'aiken');
  writeFileSync(fake, '#!/bin/sh\necho "::warning::token=[$INPUT_TOKEN]" >&2\necho \'{"modules": []}\'\n', { mode: 0o755 });
  const r = spawnSync('node', [main, '--aiken', fake, '--dir', 'contracts', '--base', baseSha, '--no-comment'], {
    cwd: clone, encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: '', GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', INPUT_TOKEN: 's3cret' },
  });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /s3cret/);
  assert.match(r.stdout, /::stop-commands::([\w-]+)\n::warning::token=\[\]\n+::\1::/);
});
