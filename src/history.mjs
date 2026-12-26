#!/usr/bin/env node
// Time machine: measure every unit test at each of the last commits, find the
// commits that moved a cost, and draw it all as one self-contained web page.
//   node src/history.mjs --dir path/to/project [--last 20] [--out budget-history.html]
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { diffResults } from './diff.mjs';
import { git } from './git.mjs';
import { runCheck } from './main.mjs';
import { renderHistoryPage } from './history-page.mjs';

/** The last `count` first-parent commits that touched the project, oldest first. */
export function listCommits(repoRoot, projectPath, count, rev = 'HEAD') {
  if (rev.startsWith('-')) throw new Error(`Invalid revision "${rev}"`); // never let it read as a git option
  const out = git(repoRoot, 'log', '--first-parent', `-n${count}`, '--format=%H%x1f%cs%x1f%s', rev, '--', projectPath || '.');
  return out.split('\n').filter(Boolean).map((line) => {
    const [sha, date, subject] = line.split('\x1f');
    return { sha, date, subject };
  }).reverse();
}

/**
 * Turn measured commits into the page's data. A commit that doesn't build keeps
 * its place with `error` set, and the next one that does is compared with the
 * last one that did.
 * @param {{ sha: string, date: string, subject: string, error?: string,
 *           results?: Map<string, import('./parse.mjs').TestResult> }[]} measured
 */
export function buildHistory(measured) {
  // Commits before the first one that builds have nothing to show.
  measured = measured.slice(Math.max(0, measured.findIndex((c) => c.results)));
  const keys = new Set();
  let last = null;
  const commits = measured.map((c, index) => {
    const row = { sha: c.sha, date: c.date, subject: c.subject };
    if (!c.results) return { ...row, error: c.error ?? 'no results' };
    for (const [key, t] of c.results) if (t.mem !== undefined) keys.add(key);
    const diff = last && diffResults(last.results, c.results);
    row.moved = diff ? diff.changed.map((d) => ({ test: d.key, mem: d.mem, cpu: d.cpu })) : [];
    row.added = diff ? diff.added.length : 0;
    row.removed = diff ? diff.removed.length : 0;
    if (last && last.index !== index - 1) row.since = last.sha;
    last = { results: c.results, sha: c.sha, index };
    return row;
  });
  const series = [...keys].sort().map((test) => {
    const at = (field) => measured.map((c) => c.results?.get(test)?.[field] ?? null);
    return { test, mem: at('mem'), cpu: at('cpu') };
  });
  return { commits, series };
}

/** The biggest single moves, most expensive first: which commit did what to which test. */
export function biggestMoves(history, metric = 'mem', limit = 5) {
  return history.commits
    .flatMap((c) => (c.moved ?? []).map((m) => ({ sha: c.sha, subject: c.subject, test: m.test, ...m[metric] })))
    .filter((m) => m.abs > 0)
    .sort((a, b) => (b.pct ?? Infinity) - (a.pct ?? Infinity) || b.abs - a.abs)
    .slice(0, limit);
}

export function measureHistory({ dir, last, rev, aiken, checkArgs = [], onStep = () => {} }) {
  const repoRoot = git(dir, 'rev-parse', '--show-toplevel');
  const projectPath = relative(repoRoot, dir);
  const commits = listCommits(repoRoot, projectPath, last, rev);
  if (!commits.length) throw new Error(`No commits touch ${projectPath || 'this project'}.`);

  const wt = join(mkdtempSync(join(tmpdir(), 'aiken-history-')), 'src');
  git(repoRoot, 'worktree', 'add', '--detach', wt, commits[0].sha);
  try {
    return commits.map((c, i) => {
      git(wt, 'checkout', '--quiet', '--detach', '--force', c.sha);
      const at = join(wt, projectPath);
      const { results, reason } = existsSync(join(at, 'aiken.toml'))
        ? runCheck(aiken, at, checkArgs, 'silent', { quiet: true })
        : { results: null, reason: 'no aiken.toml yet' };
      onStep(i + 1, commits.length, c, reason);
      return results ? { ...c, results } : { ...c, error: reason };
    });
  } finally {
    git(repoRoot, 'worktree', 'remove', '--force', wt);
  }
}

function main() {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string', default: '.' },
      last: { type: 'string', default: '20' },
      rev: { type: 'string', default: 'HEAD' },
      aiken: { type: 'string', default: 'aiken' },
      out: { type: 'string', default: 'budget-history.html' },
    },
  });
  const last = Number(values.last);
  if (!Number.isInteger(last) || last < 2) throw new Error(`--last must be a whole number, 2 or more, got "${values.last}"`);
  const dir = resolve(values.dir);
  const measured = measureHistory({
    dir, last, rev: values.rev, aiken: values.aiken,
    onStep: (i, n, c, reason) => console.log(`[${i}/${n}] ${c.sha.slice(0, 7)} ${c.subject.slice(0, 60)}${reason ? `  (skipped: ${reason})` : ''}`),
  });
  const history = buildHistory(measured);
  if (!history.series.length) throw new Error('None of these commits has a unit test Aiken could measure.');

  const url = git(dir, 'remote').split('\n').includes('origin') ? git(dir, 'remote', 'get-url', 'origin') : '';
  const repo = url.match(/github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? null;
  writeFileSync(values.out, renderHistoryPage({ ...history, repo, name: repo ?? dir.split(/[\\/]/).pop() }));

  const moves = biggestMoves(history);
  console.log(moves.length ? '\nBiggest increases in mem:' : '\nNo test got more expensive.');
  for (const m of moves) console.log(`  ${m.pct === null ? 'new cost' : `+${m.pct.toFixed(1)}%`}  ${m.test}  ${m.sha.slice(0, 7)} ${m.subject}`);
  console.log(`\nWrote ${values.out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`error: ${err.message}`);
    process.exitCode = 1;
  }
}
