import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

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

/** Default commit to compare against for a GitHub event payload, or ''.
 *
 *  On pull_request events actions/checkout checks out a merge of the PR into
 *  the current tip of the base branch, while `base.sha` in the event can be
 *  older. Comparing with `base.sha` would then blame the PR for commits that
 *  others merged in between, so use the merge commit's own base parent. */
export function baseFromEvent(event, dir) {
  const pr = event?.pull_request;
  if (!pr) return event?.merge_group?.base_sha ?? '';
  try {
    // Read the raw commit: in a shallow clone `HEAD^1` doesn't resolve.
    const headers = git(dir, 'cat-file', 'commit', 'HEAD').split('\n\n')[0];
    const parents = [...headers.matchAll(/^parent (\w+)$/gm)].map((m) => m[1]);
    if (parents.length === 2 && parents[1] === pr.head?.sha) return parents[0];
  } catch { /* not a git checkout; the caller reports that */ }
  return pr.base?.sha ?? '';
}

/** The event payload GitHub Actions provides, or null outside Actions. */
export function loadEvent(env) {
  if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return null;
  return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
}
