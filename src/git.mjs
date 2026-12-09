import { execFileSync } from 'node:child_process';

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Make sure `rev` (a commit SHA, branch or tag) exists locally and return its
 *  full SHA. actions/checkout makes a shallow clone, so fetch just that commit
 *  if needed. */
export function ensureCommit(repoRoot, rev) {
  if (!rev || rev.startsWith('-')) throw new Error(`Invalid base-ref "${rev}"`); // never let it read as a git option
  try {
    return git(repoRoot, 'rev-parse', '--verify', '--quiet', `${rev}^{commit}`);
  } catch {
    try {
      git(repoRoot, 'fetch', '--no-tags', '--depth=1', 'origin', rev);
    } catch (err) {
      throw new Error(`Could not fetch "${rev}" from origin. Use a full commit SHA, a branch or a tag. (${err.message.trim()})`);
    }
    return git(repoRoot, 'rev-parse', 'FETCH_HEAD^{commit}');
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
