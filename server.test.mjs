import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createMarketMate } from './server.mjs';

test('owner and Niro can hand off a request and read the reply after restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'marketmate-'));
  const database = join(directory, 'test.sqlite');
  let server;
  let base;
  async function start() {
    server = createMarketMate(database);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + server.address().port;
  }
  const stop = () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  async function call(path, body, cookie) {
    return fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(cookie && { Cookie: cookie }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }
  async function login(role) {
    const response = await call('/api/session', { role });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  try {
    await start();
    for (const path of ['/', '/styles.css', '/app.js']) assert.equal((await call(path)).status, 200);
    const owner = await login('owner');
    const staff = await login('staff');
    const message = 'Please help with weekday lunch.';
    const reply = 'Let’s start with a weekday thali offer.';
    assert.equal((await call('/api/requests', { message })).status, 403);
    assert.equal((await call('/api/requests', { message }, staff)).status, 403);
    assert.equal((await call('/api/requests', { message: ' ' }, owner)).status, 400);
    assert.equal((await call('/api/requests', { message }, owner)).status, 201);
    const { restaurant, requests } = await (await call('/api/workspace', undefined, staff)).json();
    assert.equal(restaurant.name, 'The Tiffin Table');
    assert.equal(requests[0].message, message);
    const path = '/api/requests/' + requests[0].id + '/reply';
    assert.equal((await call(path, { reply }, owner)).status, 403);
    assert.equal((await call(path, { reply }, staff)).status, 200);
    assert.equal((await call(path, { reply: 'Duplicate' }, staff)).status, 409);
    await stop();
    await start();
    const ownerAfterRestart = await login('owner');
    const workspace = await (await call('/api/workspace', undefined, ownerAfterRestart)).json();
    assert.equal(workspace.requests[0].reply, reply);
  } finally {
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true });
  }
});
