import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createMarketMate } from './server.mjs';

test('Day 1 records survive migration and owner edits and Niro replies persist after restart', async () => {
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
    const legacy = new DatabaseSync(database);
    legacy.exec(`
      CREATE TABLE restaurants (id INTEGER PRIMARY KEY, name TEXT NOT NULL, location TEXT NOT NULL, cuisine TEXT NOT NULL);
      CREATE TABLE requests (
        id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
        message TEXT NOT NULL, reply TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO restaurants VALUES (1, 'The Tiffin Table', 'Pune, Maharashtra', 'Indian comfort food');
      INSERT INTO requests (restaurant_id, message) VALUES (1, 'Saved before Day 2');
    `);
    legacy.close();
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
    const { restaurant, requests, menu } = await (await call('/api/workspace', undefined, staff)).json();
    assert.equal(restaurant.name, 'The Tiffin Table');
    assert.equal(requests[0].message, message);
    assert.equal(requests[1].message, 'Saved before Day 2');
    assert.equal(menu.length, 3);
    const profile = { ...restaurant, name: 'Tiffin Table Pune', hours: '12–10 pm', language: 'Marathi' };
    assert.equal((await call('/api/restaurant', profile)).status, 403);
    assert.equal((await call('/api/restaurant', profile, staff)).status, 403);
    assert.equal((await call('/api/restaurant', { ...profile, name: ' ' }, owner)).status, 400);
    assert.equal((await call('/api/restaurant', profile, owner)).status, 200);
    const dish = { name: 'Weekend thali', price: '279.50', available: true };
    assert.equal((await call('/api/menu', dish, staff)).status, 403);
    assert.equal((await call('/api/menu', { ...dish, price: '1.001' }, owner)).status, 400);
    const added = await call('/api/menu', dish, owner);
    assert.equal(added.status, 201);
    const { id } = await added.json();
    assert.equal((await call('/api/menu/' + id, { ...dish, available: false }, owner)).status, 200);
    const removePath = '/api/menu/' + menu[0].id + '/remove';
    assert.equal((await call(removePath, {}, staff)).status, 403);
    assert.equal((await call(removePath, {}, owner)).status, 200);
    const path = '/api/requests/' + requests[0].id + '/reply';
    assert.equal((await call(path, { reply }, owner)).status, 403);
    assert.equal((await call(path, { reply }, staff)).status, 200);
    assert.equal((await call(path, { reply: 'Duplicate' }, staff)).status, 409);
    await stop();
    await start();
    const ownerAfterRestart = await login('owner');
    const workspace = await (await call('/api/workspace', undefined, ownerAfterRestart)).json();
    assert.equal(workspace.requests[0].reply, reply);
    assert.deepEqual(workspace.restaurant, profile);
    assert.equal(workspace.menu.length, 3);
    assert.ok(!workspace.menu.some(item => item.id === menu[0].id));
    assert.deepEqual(workspace.menu.find(item => item.id === id),
      { id, name: dish.name, price_paise: 27950, available: false });
  } finally {
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 4 });
  }
});
