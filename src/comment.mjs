// Create or update a single "sticky" PR comment identified by a hidden marker.

export async function upsertComment({
  apiUrl, repository, token, issueNumber, marker, body, createIfMissing = true,
  fetchImpl = fetch,
}) {
  if (!token) throw new Error('no token');
  const headers = {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'aiken-budget-diff',
  };
  const call = async (method, path, payload) => {
    const res = await fetchImpl(`${apiUrl}${path}`, {
      method, headers, body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status}`);
    return res.json();
  };

  const base = `/repos/${repository}/issues`;
  // Anyone can write our marker into a comment of their own. Overwriting that
  // comment would let its author edit the report afterwards, so only take over
  // comments by a bot (what GITHUB_TOKEN posts as) or by the token's own user.
  let login;
  const isOurs = async (c) => {
    if (typeof c.body !== 'string' || !c.body.startsWith(marker)) return false;
    if (c.user?.type === 'Bot') return true;
    login ??= await call('GET', '/user').then((u) => u.login, () => ''); // GITHUB_TOKEN gets a 403 here
    return login !== '' && c.user?.login === login;
  };
  let existing;
  for (let page = 1; !existing; page++) {
    const batch = await call('GET', `${base}/${issueNumber}/comments?per_page=100&page=${page}`);
    for (const c of batch) {
      if (await isOurs(c)) { existing = c; break; }
    }
    if (batch.length < 100) break;
  }

  if (existing) {
    await call('PATCH', `${base}/comments/${existing.id}`, { body });
    return 'updated';
  }
  if (!createIfMissing) return 'skipped (no changes)';
  await call('POST', `${base}/${issueNumber}/comments`, { body });
  return 'created';
}
