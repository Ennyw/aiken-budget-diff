import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsertComment } from '../src/comment.mjs';

const bot = { type: 'Bot', login: 'github-actions[bot]' };

function fakeGitHub(comments, login) {
  const calls = [];
  const fetchImpl = async (url, { method, body }) => {
    calls.push({ method, path: new URL(url).pathname, body: body && JSON.parse(body) });
    if (url.endsWith('/user')) return login ? { ok: true, json: async () => ({ login }) } : { ok: false, status: 403 };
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
  const gh = fakeGitHub([{ id: 1, body: 'hello' }, { id: 42, body: '<!-- m -->\nold', user: bot }]);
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

test('leaves a comment alone when someone else wrote our marker into it', async () => {
  const planted = { id: 9, body: '<!-- m -->\nfake', user: { type: 'User', login: 'mallory' } };
  const quoted = { id: 10, body: 'see <!-- m -->', user: bot };
  const gh = fakeGitHub([planted, quoted]);
  assert.equal(await upsertComment({ ...args, body: 'b', fetchImpl: gh.fetchImpl }), 'created');
  assert.ok(gh.calls.every((c) => c.method !== 'PATCH'));
});

test('with a personal access token, updates the comment that user posted', async () => {
  const mine = { id: 11, body: '<!-- m -->\nold', user: { type: 'User', login: 'me' } };
  const gh = fakeGitHub([{ ...mine, id: 9, user: { type: 'User', login: 'mallory' } }, mine], 'me');
  assert.equal(await upsertComment({ ...args, body: 'b', fetchImpl: gh.fetchImpl }), 'updated');
  assert.equal(gh.calls.at(-1).path, '/repos/o/r/issues/comments/11');
});
