#!/usr/bin/env node
// Entry point used by action.yml. Also runnable locally:
//   node src/main.mjs --base origin/main [--dir path/to/project] [--threshold 5]
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { parseCheckOutput } from './parse.mjs';
import { diffResults } from './diff.mjs';
import { renderMarkdown, markerFor } from './render.mjs';
import { upsertComment } from './comment.mjs';
import { ensureCommit, git } from './git.mjs';

const log = {
  group: (t) => console.log(process.env.GITHUB_ACTIONS ? `::group::${t}` : `\n== ${t}`),
  endGroup: () => process.env.GITHUB_ACTIONS && console.log('::endgroup::'),
  warn: (m) => console.log(process.env.GITHUB_ACTIONS ? `::warning::${m}` : `warning: ${m}`),
  error: (m) => console.log(process.env.GITHUB_ACTIONS ? `::error::${m}` : `error: ${m}`),
};

export function readInputs(argv = process.argv.slice(2), env = process.env) {
  const { values } = parseArgs({
    args: argv,
    options: {
      base: { type: 'string' },
      dir: { type: 'string' },
      threshold: { type: 'string' },
      aiken: { type: 'string' },
      'base-aiken': { type: 'string' },
      title: { type: 'string' },
      'check-args': { type: 'string' },
      'trace-level': { type: 'string' },
      out: { type: 'string' },
      'no-comment': { type: 'boolean' },
    },
  });
  const input = (name) => (env[`INPUT_${name}`] ?? '').trim();
  const event = loadEvent(env);

  const thresholdRaw = values.threshold ?? input('FAIL_THRESHOLD');
  const threshold = thresholdRaw === '' ? null : Number(thresholdRaw);
  if (threshold !== null && !(threshold >= 0)) {
    throw new Error(`fail-threshold must be a non-negative number, got "${thresholdRaw}"`);
  }

  return {
    dir: resolve(values.dir ?? (input('WORKING_DIRECTORY') || '.')),
    base: values.base ?? (input('BASE_REF') || event?.pull_request?.base?.sha || ''),
    threshold,
    aiken: values.aiken ?? (input('AIKEN') || 'aiken'),
    baseAiken: values['base-aiken'] ?? (input('BASE_AIKEN') || ''),
    title: values.title ?? (input('TITLE') || undefined),
    checkArgs: splitArgs(values['check-args'] ?? input('CHECK_ARGS')),
    traceLevel: values['trace-level'] ?? (input('TRACE_LEVEL') || 'silent'),
    out: values.out,
    comment: !values['no-comment'] && input('COMMENT') !== 'false' && Boolean(event?.pull_request),
    token: input('TOKEN') || env.GITHUB_TOKEN || '',
    prNumber: event?.pull_request?.number,
    prHeadSha: event?.pull_request?.head?.sha,
    repository: env.GITHUB_REPOSITORY,
    apiUrl: env.GITHUB_API_URL || 'https://api.github.com',
  };
}

function loadEvent(env) {
  if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return null;
  return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
}

function splitArgs(s) {
  return s ? s.match(/"[^"]*"|'[^']*'|\S+/g).map((a) => a.replace(/^(["'])(.*)\1$/, '$2')) : [];
}

/** Run `aiken check` and return parsed results, or null with a reason. */
export function runCheck(aiken, dir, extraArgs = [], traceLevel = 'silent') {
  // stdout is a pipe, so aiken prints JSON. A non-zero exit just means some
  // test failed; we still want the numbers.
  // Property tests report no costs, so run each just once: on aiken-lang/stdlib
  // this cuts `aiken check` from ~62s to ~25s. Unit test costs don't change.
  const speedup = extraArgs.some((a) => a.startsWith('--max-success')) ? [] : ['--max-success', '1'];
  // `aiken build` strips traces by default (trace level "silent"), while
  // `aiken check` keeps them, so measure what actually gets deployed.
  const traces = extraArgs.some((a) => a === '-t' || a.startsWith('--trace-level')) ? [] : ['--trace-level', traceLevel];
  const r = spawnSync(aiken, ['check', ...speedup, ...traces, ...extraArgs], {
    cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
  });
  if (r.error) throw new Error(`Could not run "${aiken}": ${r.error.message}`);
  process.stderr.write(r.stderr);
  try {
    return { results: parseCheckOutput(r.stdout), reason: null };
  } catch {
    // Some errors (e.g. an invalid aiken.toml) are printed to stdout as text.
    process.stderr.write(r.stdout);
    // Aiken sometimes prints errors only to a terminal (seen with v1.1.17 and
    // v1.1.23 on dependency errors), so the log can be empty.
    const silent = !r.stdout.trim() && !/error/i.test(r.stderr);
    return {
      results: null,
      reason: `exit code ${r.status}, no test results` +
        (silent ? '; this Aiken version printed no error, run `aiken check` locally to see it' : ''),
    };
  }
}

function checkoutBase(repoRoot, rev) {
  const base = ensureCommit(repoRoot, rev);
  const wt = join(mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'aiken-base-')), 'src');
  git(repoRoot, 'worktree', 'add', '--detach', wt, base);
  return wt;
}

export async function run(inputs) {
  if (!inputs.base) {
    throw new Error('No base commit to compare against. Run this on pull_request events, or set the base-ref input.');
  }
  const repoRoot = git(inputs.dir, 'rev-parse', '--show-toplevel');
  const projectPath = relative(repoRoot, inputs.dir);
  // On pull_request events the checkout is a merge commit nobody recognises;
  // label the report with the PR's own head commit instead.
  const headLabel = inputs.prHeadSha ? inputs.prHeadSha.slice(0, 7) : git(repoRoot, 'rev-parse', '--short', 'HEAD');

  log.group('aiken check (head)');
  const head = runCheck(inputs.aiken, inputs.dir, inputs.checkArgs, inputs.traceLevel);
  log.endGroup();
  if (!head.results) {
    throw new Error(`aiken check failed on this commit (${head.reason}), so there is no report. See the log above.`);
  }

  log.group(`aiken check (base ${inputs.base})`);
  const wt = checkoutBase(repoRoot, inputs.base);
  const baseLabel = git(wt, 'rev-parse', '--short', 'HEAD');
  let baseResults = new Map();
  let baseMissing = false;
  let baseError = null;
  try {
    const baseDir = join(wt, projectPath);
    if (existsSync(join(baseDir, 'aiken.toml'))) {
      const base = runCheck(inputs.baseAiken || inputs.aiken, baseDir, inputs.checkArgs, inputs.traceLevel);
      if (base.results) {
        baseResults = base.results;
      } else {
        baseError = base.reason;
        log.warn(`Base: ${base.reason}. There is nothing to compare against.`);
      }
    } else {
      baseMissing = true;
    }
  } finally {
    git(repoRoot, 'worktree', 'remove', '--force', wt);
    log.endGroup();
  }

  const diff = diffResults(baseResults, head.results, { threshold: inputs.threshold });
  const markdown = renderMarkdown(diff, {
    title: inputs.title, baseLabel, headLabel, baseMissing, baseError,
    compilers: inputs.baseAiken ? { base: aikenVersion(inputs.baseAiken), head: aikenVersion(inputs.aiken) } : null,
  });

  console.log('\n' + markdown);
  if (inputs.out) writeFileSync(inputs.out, markdown);
  writeOutputs(markdown, diff);

  if (inputs.comment) {
    const hasNews = Boolean(baseError) || diff.changed.length + diff.added.length + diff.removed.length > 0;
    try {
      const action = await upsertComment({
        apiUrl: inputs.apiUrl, repository: inputs.repository, token: inputs.token,
        issueNumber: inputs.prNumber, marker: markerFor(inputs.title), body: markdown,
        createIfMissing: hasNews,
      });
      console.log(`PR comment: ${action}`);
    } catch (err) {
      // Typical cause: pull requests from forks get a read-only token.
      log.warn(`Could not post the PR comment (${err.message}). The report is in the job summary. ` +
        'If this is a fork PR, see the README section on forks.');
    }
  }

  if (diff.regressions.length) {
    log.error(`${diff.regressions.length} test(s) grew by more than ${inputs.threshold}%: ` +
      diff.regressions.map((r) => r.key).join(', '));
    return 1;
  }
  return 0;
}

function aikenVersion(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
  return (r.stdout || '').match(/v[\d.]+/)?.[0] ?? bin;
}

function writeOutputs(markdown, diff) {
  const { GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: out } = process.env;
  if (summary) appendFileSync(summary, markdown);
  if (out) {
    const eof = `EOF_${Math.random().toString(36).slice(2)}`;
    appendFileSync(out, [
      `markdown<<${eof}`, markdown, eof,
      `changed=${diff.changed.length}`,
      `regressions=${diff.regressions.length}`,
      '',
    ].join('\n'));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await run(readInputs());
  } catch (err) {
    log.error(err.message);
    process.exitCode = 1;
  }
}
