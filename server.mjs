import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { listMenu, readRestaurant, saveMenuItem, removeMenuItem, saveRestaurant, setupRestaurantDetails } from './restaurant.mjs';
import { answerBrief, campaignWorkspace, setupCampaignIntake, startBrief } from './campaign-intake.mjs';
import { approveCampaignDraft, approvedCaptions, editCampaignDraft, saveCampaignDraft, setupCampaignDrafts } from './campaign-draft.mjs';
import { demoCampaignProvider } from './campaign-provider.mjs';

const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/poster.js', ['poster.js', 'text/javascript; charset=utf-8']],
  ['/poster-editor.js', ['poster-editor.js', 'text/javascript; charset=utf-8']],
]);

function json(response, status, body, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  if (request.headers['content-type'] !== 'application/json') {
    throw Object.assign(new Error('Send JSON.'), { status: 415 });
  }
  let body = '';
  for await (const chunk of request.setEncoding('utf8')) {
    body += chunk;
    if (body.length > 8192) {
      throw Object.assign(new Error('Request is too long.'), { status: 413 });
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    throw Object.assign(new Error('Invalid JSON.'), { status: 400 });
  }
}

export function createMarketMate(databasePath, { campaignProvider = demoCampaignProvider } = {}) {
  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS restaurants (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, location TEXT NOT NULL, cuisine TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY, restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
      message TEXT NOT NULL, reply TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT OR IGNORE INTO restaurants (id, name, location, cuisine) VALUES (1, 'The Tiffin Table', 'Pune, Maharashtra', 'Indian comfort food');
  `);

  setupRestaurantDetails(db);
  setupCampaignIntake(db);
  setupCampaignDrafts(db);

  // Both demo roles belong to the same fictional restaurant. Sessions last until server restart.
  const sessions = new Map();
  const restaurantId = 1;
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const asset = assets.get(path);
      if (request.method === 'GET' && asset) {
        const [file, type] = asset;
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
        return response.end(content);
      }

      const sessionId = request.headers.cookie?.match(/(?:^|; *)marketmate=([^;]+)/)?.[1];
      const role = sessions.get(sessionId);
      if (request.method === 'POST' && path === '/api/session') {
        const body = await readJson(request);
        if (body?.role !== 'owner' && body?.role !== 'staff' && body?.role !== null) {
          return json(response, 400, { error: 'Choose a demo role.' });
        }
        sessions.delete(sessionId);
        let cookie = 'marketmate=; Max-Age=0';
        if (body.role) {
          const id = randomUUID();
          sessions.set(id, body.role);
          cookie = 'marketmate=' + id;
        }
        return json(response, 200, { role: body.role }, {
          'Set-Cookie': cookie + '; Path=/; HttpOnly; SameSite=Strict',
        });
      }

      if (request.method === 'GET' && path === '/api/workspace') {
        if (!role) return json(response, 200, { role: null });
        const restaurant = readRestaurant(db, restaurantId);
        const requests = db.prepare('SELECT id, message, reply, created_at FROM requests WHERE restaurant_id = ? ORDER BY id DESC').all(restaurantId);
        const menu = listMenu(db, restaurantId);
        const campaigns = role === 'owner' ? campaignWorkspace(db, restaurantId, menu, campaignProvider) : null;
        return json(response, 200, { role, restaurant, requests, menu, campaigns });
      }

      const answerPath = path.match(/^\/api\/campaigns\/(\d+)\/answer$/);
      if (request.method === 'POST' && (path === '/api/campaigns' || answerPath)) {
        if (role !== 'owner') return json(response, 403, { error: 'Only the owner can prepare a campaign brief.' });
        const body = await readJson(request);
        if (!answerPath) {
          await startBrief(db, restaurantId, body?.goal, campaignProvider);
        } else {
          answerBrief(db, restaurantId, Number(answerPath[1]), body, listMenu(db, restaurantId));
        }
        return json(response, answerPath ? 200 : 201, campaignWorkspace(db, restaurantId, listMenu(db, restaurantId), campaignProvider));
      }

      const draftPath = path.match(/^\/api\/campaigns\/(\d+)\/(draft|edit|approve|captions)$/);
      if (draftPath) {
        const id = Number(draftPath[1]);
        const action = draftPath[2];
        if (role !== 'owner') return json(response, 403, { error: 'Only the owner can manage campaign drafts.' });
        if (action === 'captions' && request.method === 'GET') {
          const revision = Number(new URL(request.url, 'http://localhost').searchParams.get('revision'));
          const captions = approvedCaptions(db, restaurantId, id, revision);
          response.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': 'attachment; filename="marketmate-captions-' + id + '-v' + revision + '.txt"',
            'Cache-Control': 'no-store',
          });
          return response.end(captions);
        }
        if (request.method === 'POST' && action !== 'captions') {
          const body = await readJson(request);
          const revision = body?.revision ?? null;
          if (action === 'draft') {
            const restaurant = readRestaurant(db, restaurantId);
            const menu = listMenu(db, restaurantId);
            const draft = saveCampaignDraft(db, restaurantId, id, restaurant, menu, revision);
            return json(response, 200, { draft });
          }
          if (action === 'edit') {
            editCampaignDraft(db, restaurantId, id, revision, body);
          } else {
            if (body?.confirmed !== true) {
              return json(response, 400, { error: 'Confirm that you reviewed the draft before approving.' });
            }
            approveCampaignDraft(db, restaurantId, id, revision);
          }
          return json(response, 200, { saved: true });
        }
      }

      if (request.method === 'POST' && path === '/api/restaurant') {
        if (role !== 'owner') return json(response, 403, { error: 'Only the owner can edit restaurant details.' });
        saveRestaurant(db, restaurantId, await readJson(request));
        return json(response, 200, { saved: true });
      }

      const menuPath = path.match(/^\/api\/menu(?:\/(\d+)(\/remove)?)?$/);
      if (request.method === 'POST' && menuPath) {
        if (role !== 'owner') return json(response, 403, { error: 'Only the owner can edit the menu.' });
        const id = menuPath[1] ? Number(menuPath[1]) : null;
        const body = await readJson(request);
        if (menuPath[2]) {
          removeMenuItem(db, restaurantId, id);
          return json(response, 200, { saved: true });
        }
        const itemId = saveMenuItem(db, restaurantId, id, body);
        return json(response, id === null ? 201 : 200, { id: itemId });
      }

      if (request.method === 'POST' && path === '/api/requests') {
        if (role !== 'owner') return json(response, 403, { error: 'Open the owner workspace first.' });
        const body = await readJson(request);
        const message = typeof body?.message === 'string' ? body.message.trim() : '';
        if (!message || message.length > 1000) {
          return json(response, 400, { error: 'Enter a message between 1 and 1,000 characters.' });
        }
        db.prepare('INSERT INTO requests (restaurant_id, message) VALUES (?, ?)').run(restaurantId, message);
        return json(response, 201, { saved: true });
      }

      const replyPath = path.match(/^\/api\/requests\/(\d+)\/reply$/);
      if (request.method === 'POST' && replyPath) {
        if (role !== 'staff') return json(response, 403, { error: 'Open the team workspace first.' });
        const body = await readJson(request);
        const reply = typeof body?.reply === 'string' ? body.reply.trim() : '';
        if (!reply || reply.length > 1000) {
          return json(response, 400, { error: 'Enter a reply between 1 and 1,000 characters.' });
        }
        const result = db.prepare('UPDATE requests SET reply = ? WHERE id = ? AND restaurant_id = ? AND reply IS NULL')
          .run(reply, Number(replyPath[1]), restaurantId);
        if (!result.changes) return json(response, 409, { error: 'This request is no longer open. Refresh the workspace.' });
        return json(response, 200, { saved: true });
      }
      return json(response, 404, { error: 'Page not found.' });
    } catch (error) {
      if (!error.status) console.error(error);
      return json(response, error.status ?? 500, { error: error.status ? error.message : 'Something went wrong. Try again.' });
    }
  });
  server.on('close', () => db.close());
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dataDir = new URL('./data/', import.meta.url);
  mkdirSync(dataDir, { recursive: true });
  const port = Number(process.env.PORT ?? 3000);
  const server = createMarketMate(new URL('marketmate.sqlite', dataDir));
  server.listen(port, '127.0.0.1', () => console.log('MarketMate is running at http://127.0.0.1:' + server.address().port));
}
