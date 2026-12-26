import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { biggestMoves, buildHistory, listCommits } from '../src/history.mjs';
import { renderHistoryPage } from '../src/history-page.mjs';

const unit = (mem, cpu = mem * 10) => ({ kind: 'unit', status: 'pass', mem, cpu });
const at = (sha, results, error) => ({ sha: sha.repeat(40), date: '2026-01-01', subject: `commit ${sha}`, ...(results ? { results: new Map(Object.entries(results)) } : { error }) });

test('blames the commit that moved a cost, not the ones after it', () => {
  const h = buildHistory([at('a', { t: unit(100) }), at('b', { t: unit(150) }), at('c', { t: unit(150) })]);
  assert.deepEqual(h.commits.map((c) => c.moved.length), [0, 1, 0]);
  assert.deepEqual(biggestMoves(h).map((m) => [m.sha[0], m.pct]), [['b', 50]]);
  assert.deepEqual(h.series, [{ test: 't', mem: [100, 150, 150], cpu: [1000, 1500, 1500] }]);
});

test('a commit that does not build is a gap, and the next one says what it was compared with', () => {
  const h = buildHistory([at('a', { t: unit(100) }), at('b', null, 'broken'), at('c', { t: unit(200) })]);
  assert.equal(h.commits[1].error, 'broken');
  assert.equal(h.commits[2].since, 'a'.repeat(40));
  assert.deepEqual(h.series[0].mem, [100, null, 200]);
});

test('starts at the first commit that builds', () => {
  const h = buildHistory([at('a', null, 'old'), at('b', { t: unit(1) }), at('c', { t: unit(1) })]);
  assert.deepEqual(h.commits.map((c) => c.sha[0]), ['b', 'c']);
});

test('cheaper commits are never listed as increases', () => {
  assert.deepEqual(biggestMoves(buildHistory([at('a', { t: unit(100) }), at('b', { t: unit(50) })])), []);
});

test('a commit message cannot break out of the page', () => {
  const evil = { ...at('b', { t: unit(2) }), subject: '</script><img src=x onerror=alert(1)>' };
  const html = renderHistoryPage({ ...buildHistory([at('a', { t: unit(1) }), evil]), repo: null, name: '<b>x</b>' });
  assert.equal(html.match(/<\/script>/g).length, 1);
  assert.doesNotMatch(html, /<img|<b>x/);
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new vm.Script(script)); // the page's code survives being stringified
});

test('a revision cannot be read as a git option', () => {
  assert.throws(() => listCommits('.', '', 5, '--output=x'), /Invalid revision/);
});

const aiken = process.env.AIKEN_BIN || 'aiken';
const hasAiken = spawnSync(aiken, ['--version']).status === 0;
test('real aiken: walks a repository and leaves no worktree behind', { skip: !hasAiken && 'aiken not installed' }, () => {
  const here = fileURLToPath(new URL('.', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'abd-history-'));
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  const commit = (m) => { git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', m); };
  git('init', '-q');
  cpSync(join(here, 'fixtures', 'project'), join(root, 'contracts'), { recursive: true });
  commit('start');
  writeFileSync(join(root, 'notes.txt'), 'x');
  commit('nothing to do with the contracts');
  cpSync(join(here, 'fixtures', 'head-changes'), join(root, 'contracts'), { recursive: true });
  commit('make it dearer');
  const out = join(root, 'h.html');
  const r = spawnSync('node', [join(here, '..', 'src', 'history.mjs'), '--aiken', aiken, '--dir', join(root, 'contracts'), '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\[2\/2\]/); // the unrelated commit isn't measured
  assert.match(r.stdout, /total_three.*make it dearer/);
  assert.match(readFileSync(out, 'utf8'), /make it dearer/);
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});
