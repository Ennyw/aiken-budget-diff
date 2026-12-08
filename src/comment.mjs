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
  let existing;
  for (let page = 1; !existing; page++) {
    const batch = await call('GET', `${base}/${issueNumber}/comments?per_page=100&page=${page}`);
    existing = batch.find((c) => typeof c.body === 'string' && c.body.includes(marker));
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
