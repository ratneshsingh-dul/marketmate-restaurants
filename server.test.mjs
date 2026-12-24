import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createMarketMate } from './server.mjs';

test('campaign editing, approval, and export survive migration and restart', async () => {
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
    legacy.exec(`
      CREATE TABLE campaign_drafts (brief_id INTEGER PRIMARY KEY REFERENCES campaign_briefs(id), content TEXT NOT NULL);
    `);
    legacy.close();
    await start();
    for (const path of ['/', '/styles.css', '/app.js', '/poster.js', '/poster-editor.js']) assert.equal((await call(path)).status, 200);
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

    const goal = 'Bring in more weekday lunch customers. My budget is ₹3,000.';
    const staffAfterRestart = await login('staff');
    assert.equal((await call('/api/campaigns', { goal }, staffAfterRestart)).status, 403);
    assert.equal((await call('/api/campaigns', { goal: ' ' }, ownerAfterRestart)).status, 400);
    const started = await call('/api/campaigns', { goal }, ownerAfterRestart);
    assert.equal(started.status, 201);
    const draft = await started.json();
    assert.equal(draft.provider, 'demo');
    assert.equal(draft.current.question.field, 'timing');
    assert.equal((await call('/api/campaigns', { goal }, ownerAfterRestart)).status, 409);
    const answerPath = '/api/campaigns/' + draft.current.id + '/answer';
    const timing = { version: 0, field: 'timing', value: 'Weekday lunches, 7–11 December' };
    const afterTiming = await call(answerPath, timing, ownerAfterRestart);
    assert.equal(afterTiming.status, 200);
    assert.equal((await afterTiming.json()).current.question.suggestedBudget, 3000);
    assert.equal((await call(answerPath, timing, ownerAfterRestart)).status, 409);
    await stop();
    await start();
    const ownerResumed = await login('owner');
    const resumed = await (await call('/api/workspace', undefined, ownerResumed)).json();
    assert.equal(resumed.campaigns.current.timing, timing.value);
    assert.equal(resumed.campaigns.current.question.field, 'budget');
    const budget = { version: 1, field: 'budget', value: '0' };
    const afterBudget = await call(answerPath, budget, ownerResumed);
    assert.equal(afterBudget.status, 200);
    const { current } = await afterBudget.json();
    assert.equal(current.budget_rupees, 0);
    assert.ok(current.question.options.length > 0);
    assert.ok(!current.question.options.some(item => item.id === id));

    const chooseDish = { version: 2, field: 'dishId', value: id };
    assert.equal((await call(answerPath, chooseDish, ownerResumed)).status, 400);
    const selectedDish = current.question.options[0];
    const saved = await call(answerPath, { ...chooseDish, value: selectedDish.id }, ownerResumed);
    assert.equal(saved.status, 200);
    const final = await saved.json();
    assert.equal(final.current, null);
    assert.equal(final.completed[0].dish_name, selectedDish.name);
    const another = await call('/api/campaigns', { goal: 'Promote the weekend menu.' }, ownerResumed);
    assert.equal(another.status, 201);
    const next = (await another.json()).current;
    assert.equal(next.suggested_budget, null);
    const draftPath = '/api/campaigns/' + draft.current.id + '/draft';
    assert.equal((await call(draftPath, {})).status, 403);
    assert.equal((await call(draftPath, {}, await login('staff'))).status, 403);
    assert.equal((await call('/api/campaigns/' + next.id + '/draft', {}, ownerResumed)).status, 404);
    const generated = await call(draftPath, {}, ownerResumed);
    assert.equal(generated.status, 200);
    const { draft: campaign } = await generated.json();
    assert.equal(campaign.objective, goal);
    assert.equal(campaign.timing, timing.value);
    assert.ok(campaign.offer.includes(selectedDish.name));
    assert.match(campaign.offer, /listed menu price/);
    assert.deepEqual(campaign.poster, {
      brand: profile.name, headline: selectedDish.name,
      price: new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 })
        .format(selectedDish.price_paise / 100),
      timing: timing.value, location: profile.location, contact: profile.contact,
    });
    assert.equal(campaign.captions.length, 2);
    assert.equal(campaign.schedule.length, 2);
    assert.deepEqual([campaign.budget.max, campaign.budget.suggested, campaign.budget.reserve], [0, 0, 0]);

    const nextAnswer = '/api/campaigns/' + next.id + '/answer';
    assert.equal((await call(nextAnswer, timing, ownerResumed)).status, 200);
    assert.equal((await call(nextAnswer, { ...budget, value: '3000' }, ownerResumed)).status, 200);
    assert.equal((await call(nextAnswer, { ...chooseDish, value: null }, ownerResumed)).status, 200);
    const paid = await call('/api/campaigns/' + next.id + '/draft', {}, ownerResumed);
    assert.equal(paid.status, 200);
    const { draft: planned } = await paid.json();
    assert.deepEqual([planned.budget.max, planned.budget.suggested, planned.budget.reserve], [3000, 1800, 1200]);
    await stop();
    await start();
    const finalOwner = await login('owner');
    const reopened = await (await call('/api/workspace', undefined, finalOwner)).json();
    assert.deepEqual(reopened.campaigns.completed.find(item => item.id === draft.current.id).draft, campaign);

    const updated = await call('/api/menu/' + selectedDish.id, {
      name: selectedDish.name, price: String(selectedDish.price_paise / 100), available: false,
    }, finalOwner);
    assert.equal(updated.status, 200);
    const refreshed = await call(draftPath, { revision: 1 }, finalOwner);
    assert.equal(refreshed.status, 200);
    const { draft: fallback } = await refreshed.json();
    assert.ok(!fallback.offer.includes(selectedDish.name));
    assert.equal(fallback.poster.price, '');
    assert.notEqual(fallback.poster.headline, selectedDish.name);
    assert.ok(fallback.review.some(check => check.includes('now unavailable')));

    const campaignPath = '/api/campaigns/' + next.id;
    const approval = { revision: 1, confirmed: true };
    const edits = {
      revision: 1, timing: 'Saturday lunch', offer: 'Come try the weekend menu.',
      callToAction: 'Visit Tiffin Table Pune.',
      captions: ['Saturday lunch at Tiffin Table Pune.', 'Join us for lunch this Saturday.'],
      suggestedBudget: 700,
    };
    const exportPath = revision => campaignPath + '/captions?revision=' + revision;
    const staffFinal = await login('staff');
    assert.equal((await call(campaignPath + '/edit', edits, staffFinal)).status, 403);
    assert.equal((await call(campaignPath + '/approve', approval, staffFinal)).status, 403);
    assert.equal((await call(campaignPath + '/approve', { revision: 1 }, finalOwner)).status, 400);
    assert.equal((await call(exportPath(1), undefined, finalOwner)).status, 409);
    assert.equal((await call(campaignPath + '/approve', approval, finalOwner)).status, 200);
    assert.equal((await call(campaignPath + '/approve', approval, finalOwner)).status, 200);
    assert.equal((await call(campaignPath + '/edit', { ...edits, suggestedBudget: 3001 }, finalOwner)).status, 400);
    assert.equal((await call(campaignPath + '/edit', edits, finalOwner)).status, 200);
    assert.equal((await call(campaignPath + '/edit', edits, finalOwner)).status, 409);
    assert.equal((await call(campaignPath + '/draft', { revision: 1 }, finalOwner)).status, 409);
    assert.equal((await call(campaignPath + '/approve', approval, finalOwner)).status, 409);
    assert.equal((await call(exportPath(1), undefined, finalOwner)).status, 409);
    assert.equal((await call(exportPath(2), undefined, finalOwner)).status, 409);
    assert.equal((await call(campaignPath + '/approve', { ...approval, revision: 2 }, finalOwner)).status, 200);
    await stop();
    await start();
    const exportOwner = await login('owner');
    const exported = await call(exportPath(2), undefined, exportOwner);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-disposition'), /attachment.*-v2\.txt/);
    assert.match(await exported.text(), /Saturday lunch at Tiffin Table Pune/);
    const approvedWorkspace = await (await call('/api/workspace', undefined, exportOwner)).json();
    const approvedBrief = approvedWorkspace.campaigns.completed.find(item => item.id === next.id);
    assert.equal(approvedBrief.draftRevision, 2);
    assert.deepEqual(approvedBrief.approvals.map(item => item.revision), [2, 1]);
    assert.equal(approvedBrief.draft.poster.timing, edits.timing);
    assert.equal(approvedBrief.draft.budget.reserve, 2300);
  } finally {
    if (server?.listening) await stop();
    await rm(directory, { recursive: true, force: true, maxRetries: 4 });
  }
});
