import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api/client.js';
import { session } from '../src/state/session.js';

test('map ETags and late authentication errors stay in their original session', async () => {
  const original = globalThis.fetch;
  try {
    let output, sent;
    globalThis.fetch = (_, { headers }) => {
      sent = headers;
      return typeof output === 'function' ? output() : Promise.resolve(output);
    };
    const path = '/fixture/session-cache';
    const ok = (account) => Response.json({ account }, { headers: { ETag: account } });
    session.set('first-fixture');
    output = ok('first-data');
    assert.equal((await api.get(path, { etag: true })).account, 'first-data');
    output = new Response(null, { status: 304 });
    assert.equal((await api.get(path, { etag: true })).account, 'first-data');
    assert.equal(sent['If-None-Match'], 'first-data');
    let complete;
    output = () => new Promise((resolve) => { complete = resolve; });
    const old = api.get(path, { etag: true });
    session.set('second-fixture');
    output = ok('second-data');
    assert.equal((await api.get(path, { etag: true })).account, 'second-data');
    assert.equal(sent['If-None-Match'], undefined);
    complete(new Response(null, { status: 304 }));
    await assert.rejects(old, { name: 'AbortError' });

    output = () => new Promise((resolve) => { complete = resolve; });
    const oldUnauthorized = api.get(path, { etag: false });
    session.set('third-fixture');
    complete(new Response(null, { status: 401 }));
    await assert.rejects(oldUnauthorized, { name: 'AbortError' });
    assert.equal(session.token, 'third-fixture');
  } finally {
    globalThis.fetch = original;
    session.clear();
  }
});
