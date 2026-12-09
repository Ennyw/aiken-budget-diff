// Decide which Aiken versions to install. Each side is built with the compiler
// its own aiken.toml asks for, so a pull request that upgrades the compiler
// still gets a report (the old code may not compile with the new compiler).
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureCommit, git, showFile } from './git.mjs';

export function compilerOf(toml) {
  const m = toml?.match(/^\s*compiler\s*=\s*"([^"]+)"/m);
  return m ? normalise(m[1]) : null;
}

const normalise = (v) => (v.startsWith('v') ? v : `v${v}`);

/** Version for the PR side: the input if given, else aiken.toml, else null. */
export function resolveVersion(input, projectDir) {
  if (input) return normalise(input);
  const path = join(projectDir, 'aiken.toml');
  if (!existsSync(path)) {
    throw new Error(`No aiken.toml in "${projectDir}". Set working-directory or aiken-version.`);
  }
  return compilerOf(readFileSync(path, 'utf8'));
}

/** Version for the base side, or null when it's the same as the head's. */
export function resolveBaseVersion({ input, projectDir, base, headVersion }) {
  // An explicit version applies to both sides. Without a head version we use
  // whatever aiken is on PATH, and installing another would shadow it.
  if (input || !base || !headVersion) return null;
  const dir = resolve(projectDir);
  const root = git(dir, 'rev-parse', '--show-toplevel');
  const sha = ensureCommit(root, base);
  const v = compilerOf(showFile(root, sha, join(relative(root, dir), 'aiken.toml').split('\\').join('/')));
  return v && v !== headVersion ? v : null;
}

function baseFromEvent(env) {
  if (env.INPUT_BASE_REF) return env.INPUT_BASE_REF.trim();
  if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return '';
  return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))?.pull_request?.base?.sha ?? '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const out = (k, v) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
  try {
    const input = env.INPUT_AIKEN_VERSION?.trim();
    const projectDir = env.INPUT_WORKING_DIRECTORY || '.';
    const head = resolveVersion(input, projectDir);
    if (head) {
      console.log(`Installing Aiken ${head}`);
      out('head', head);
    } else if (spawnSync('aiken', ['--version']).status === 0) {
      console.log('aiken.toml has no `compiler` field; using the aiken already on PATH.');
    } else {
      throw new Error('aiken.toml has no `compiler` field and aiken is not installed. Set the aiken-version input.');
    }
    const baseVersion = resolveBaseVersion({ input, projectDir, base: baseFromEvent(env), headVersion: head });
    if (baseVersion) {
      console.log(`The base commit asks for Aiken ${baseVersion}; installing it too.`);
      out('base', baseVersion);
    }
  } catch (err) {
    console.log(`::error::${err.message}`);
    process.exitCode = 1;
  }
}
