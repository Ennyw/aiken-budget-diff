// Which commit a GitHub event is compared against.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { baseFromEvent } from '../src/git.mjs';

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim();

/** main moves on after the PR was opened; the clone holds only the merge commit, like actions/checkout. */
function mergeCheckout() {
  const root = mkdtempSync(join(tmpdir(), 'abd-base-'));
  const origin = join(root, 'origin');
  git(root, 'init', '-q', '-b', 'main', origin);
  const commit = (m) => { git(origin, 'commit', '-q', '--allow-empty', '-m', m); return git(origin, 'rev-parse', 'HEAD'); };
  const oldBase = commit('base');
  git(origin, 'checkout', '-q', '-b', 'pr');
  const head = commit('pr\n\nparent 0000000');
  git(origin, 'checkout', '-q', 'main');
  const newBase = commit('someone else');
  git(origin, 'checkout', '-q', '-b', 'merge');
  git(origin, 'merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  git(root, 'clone', '-q', '--depth=1', `file://${origin}`, 'clone');
  return { clone: join(root, 'clone'), origin, oldBase, newBase, head };
}

test('a PR merge commit is compared with the base it was merged into, not the older event base', () => {
  const { clone, origin, oldBase, newBase, head } = mergeCheckout();
  const event = { pull_request: { base: { sha: oldBase }, head: { sha: head } } };
  assert.equal(baseFromEvent(event, clone), newBase);
  // Checked out something else (e.g. `ref: head.sha`): use the event's base.
  git(origin, 'checkout', '-q', 'pr');
  assert.equal(baseFromEvent(event, origin), oldBase);
});

test('merge queues use the merge group base; other events have none', () => {
  assert.equal(baseFromEvent({ merge_group: { base_sha: 'abc' } }, '.'), 'abc');
  assert.equal(baseFromEvent({ ref: 'refs/heads/main' }, '.'), '');
  assert.equal(baseFromEvent(null, '.'), '');
});
