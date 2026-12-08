import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsertComment } from '../src/comment.mjs';

function fakeGitHub(comments) {
  const calls = [];
  const fetchImpl = async (url, { method, body }) => {
    calls.push({ method, path: new URL(url).pathname, body: body && JSON.parse(body) });
    if (method === 'GET') return { ok: true, json: async () => comments };
    return { ok: true, json: async () => ({}) };
  };
  return { calls, fetchImpl };
}
const args = { apiUrl: 'https://api.github.test', repository: 'o/r', token: 't', issueNumber: 7, marker: '<!-- m -->' };

test('creates a comment when none exists', async () => {
  const gh = fakeGitHub([{ id: 1, body: 'hello' }]);
  assert.equal(await upsertComment({ ...args, body: '<!-- m -->\nnew', fetchImpl: gh.fetchImpl }), 'created');
  assert.deepEqual(gh.calls[1], { method: 'POST', path: '/repos/o/r/issues/7/comments', body: { body: '<!-- m -->\nnew' } });
});

test('updates the existing marked comment instead of adding another', async () => {
  const gh = fakeGitHub([{ id: 1, body: 'hello' }, { id: 42, body: '<!-- m -->\nold' }]);
  assert.equal(await upsertComment({ ...args, body: 'b', fetchImpl: gh.fetchImpl }), 'updated');
  assert.equal(gh.calls[1].method, 'PATCH');
  assert.equal(gh.calls[1].path, '/repos/o/r/issues/comments/42');
});

test('does not create a comment when asked not to (nothing changed)', async () => {
  const gh = fakeGitHub([]);
  assert.match(await upsertComment({ ...args, body: 'b', createIfMissing: false, fetchImpl: gh.fetchImpl }), /skipped/);
  assert.equal(gh.calls.length, 1);
});

test('surfaces HTTP errors (e.g. read-only token on fork PRs)', async () => {
  const fetchImpl = async () => ({ ok: false, status: 403 });
  await assert.rejects(upsertComment({ ...args, body: 'b', fetchImpl }), /HTTP 403/);
});
