import { execFileSync } from 'node:child_process';

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Make sure `rev` exists locally. actions/checkout makes a shallow clone, so
 *  fetch just that one commit if needed. */
export function ensureCommit(repoRoot, rev) {
  try {
    git(repoRoot, 'cat-file', '-e', `${rev}^{commit}`);
  } catch {
    git(repoRoot, 'fetch', '--no-tags', '--depth=1', 'origin', rev);
  }
}

/** Contents of `path` at `rev`, or null if it doesn't exist there. */
export function showFile(repoRoot, rev, path) {
  try {
    return git(repoRoot, 'show', `${rev}:${path}`);
  } catch {
    return null;
  }
}
