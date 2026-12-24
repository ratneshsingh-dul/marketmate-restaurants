const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

export function setupCampaignDrafts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_drafts (
      brief_id INTEGER PRIMARY KEY REFERENCES campaign_briefs(id),
      content TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS campaign_approvals (
      brief_id INTEGER NOT NULL REFERENCES campaign_drafts(brief_id),
      revision INTEGER NOT NULL,
      content TEXT NOT NULL,
      approved_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (brief_id, revision)
    );
  `);
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns = db.prepare('PRAGMA table_info(campaign_drafts)').all();
    if (!columns.some(column => column.name === 'revision')) {
      db.exec('ALTER TABLE campaign_drafts ADD COLUMN revision INTEGER NOT NULL DEFAULT 1');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function saveCampaignDraft(db, restaurantId, briefId, restaurant, menu, expectedRevision = null) {
  const brief = db.prepare(`
    SELECT goal, timing, budget_rupees, dish_id, dish_name
    FROM campaign_briefs WHERE id = ? AND restaurant_id = ? AND version = 3
  `).get(briefId, restaurantId);
  if (!brief) {
    throw Object.assign(new Error('Complete the campaign brief before making a draft.'), { status: 404 });
  }
  const dish = menu.find(item => item.id === brief.dish_id && item.available);
  const draft = makeCampaignDraft(brief, restaurant, dish);
  if (expectedRevision === null) {
    const result = db.prepare(`
      INSERT INTO campaign_drafts (brief_id, content) VALUES (?, ?) ON CONFLICT DO NOTHING
    `).run(briefId, JSON.stringify(draft));
    if (!result.changes) throw changed();
  } else {
    updateDraft(db, briefId, draft, expectedRevision);
  }
  return draft;
}

function failure(message, status) {
  return Object.assign(new Error(message), { status });
}

function changed() {
  return failure('This campaign changed. Refresh the workspace before continuing.', 409);
}

function loadDraft(db, restaurantId, briefId) {
  const row = db.prepare(`
    SELECT d.content, d.revision FROM campaign_drafts d
    JOIN campaign_briefs b ON b.id = d.brief_id
    WHERE d.brief_id = ? AND b.restaurant_id = ?
  `).get(briefId, restaurantId);
  if (!row) throw failure('Campaign draft could not be found.', 404);
  return row;
}

function updateDraft(db, briefId, content, revision) {
  const result = db.prepare(`
    UPDATE campaign_drafts SET content = ?, revision = revision + 1 WHERE brief_id = ? AND revision = ?
  `).run(JSON.stringify(content), briefId, revision);
  if (!result.changes) throw changed();
}

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw failure(label + ' must be between 1 and ' + max + ' characters.', 400);
  }
  return value.trim();
}

export function editCampaignDraft(db, restaurantId, briefId, revision, body) {
  const row = loadDraft(db, restaurantId, briefId);
  if (row.revision !== revision) throw changed();
  const draft = JSON.parse(row.content);
  const timing = text(body.timing, 'Timing', 160);
  const suggested = body.suggestedBudget;
  if (!Number.isInteger(suggested) || suggested < 0 || suggested > draft.budget.max) {
    throw failure('Enter a whole-rupee proposal within the campaign budget.', 400);
  }
  const edited = {
    ...draft,
    timing,
    ...(draft.poster && { poster: { ...draft.poster, timing } }),
    offer: text(body.offer, 'Offer', 500),
    callToAction: text(body.callToAction, 'Call to action', 400),
    captions: draft.captions.map((caption, index) => ({
      ...caption, text: text(body.captions?.[index], caption.label, 1200),
    })),
    budget: { ...draft.budget, suggested, reserve: draft.budget.max - suggested },
  };
  if (JSON.stringify(edited) !== row.content) updateDraft(db, briefId, edited, revision);
}

export function approveCampaignDraft(db, restaurantId, briefId, revision) {
  const row = loadDraft(db, restaurantId, briefId);
  if (row.revision !== revision) throw changed();
  const saved = db.prepare(`
    INSERT INTO campaign_approvals (brief_id, revision, content)
    SELECT brief_id, revision, content FROM campaign_drafts WHERE brief_id = ? AND revision = ?
    ON CONFLICT DO NOTHING
  `).run(briefId, revision);
  if (!saved.changes && !db.prepare(`
    SELECT 1 FROM campaign_drafts d JOIN campaign_approvals a
    ON a.brief_id = d.brief_id AND a.revision = d.revision
    WHERE d.brief_id = ? AND d.revision = ?
  `).get(briefId, revision)) throw changed();
}

export function approvedCaptions(db, restaurantId, briefId, revision) {
  const row = loadDraft(db, restaurantId, briefId);
  if (row.revision !== revision) throw changed();
  const approved = db.prepare(`
    SELECT content FROM campaign_approvals WHERE brief_id = ? AND revision = ?
  `).get(briefId, revision);
  if (!approved) throw failure('Approve this version before exporting its captions.', 409);
  return JSON.parse(approved.content).captions.map(caption => caption.label + '\n' + caption.text).join('\n\n') + '\n';
}

export function makeCampaignDraft(brief, restaurant, dish) {
  const max = brief.budget_rupees;
  const suggested = Math.round(max * 0.6);
  const restaurantName = restaurant.name;
  const visit = 'Visit ' + restaurantName + ' in ' + restaurant.location + '.';
  const callToAction = restaurant.contact
    ? 'Contact ' + restaurantName + ' at ' + restaurant.contact + ' to plan your visit.'
    : visit;
  const featured = dish ? dish.name + ' (' + money.format(dish.price_paise / 100) + ')' : null;
  const review = [
    'Confirm the exact dates and opening hours before posting.',
    'Confirm where this applies, such as dine-in, takeaway, or delivery.',
  ];
  if (dish) review.push('Check the listed price and that the dish will be available throughout the promotion.');
  if (brief.dish_id !== null && !dish) {
    review.push('The dish selected in the brief is now unavailable. This draft promotes the restaurant without featuring that dish.');
  }
  if (dish && dish.name !== brief.dish_name) review.push('The featured dish has been renamed. Check the current name.');
  if (restaurant.language && !/^english$/i.test(restaurant.language)) {
    review.push('Preferred language is ' + restaurant.language + '. Review or translate these English captions before posting.');
  }
  return {
    objective: brief.goal,
    timing: brief.timing,
    poster: {
      brand: restaurantName,
      headline: dish?.name ?? 'Come hungry',
      price: dish ? money.format(dish.price_paise / 100) : '',
      timing: brief.timing,
      location: restaurant.location,
      contact: restaurant.contact,
    },
    offer: featured ? 'Feature ' + featured + ' at its listed menu price.' : 'Invite customers to visit and explore the menu.',
    callToAction,
    captions: [
      { label: 'Launch post', text: (featured ? 'Try our ' + featured + ' at ' + restaurantName + '.' :
        'Come explore the menu at ' + restaurantName + '.') + ' Planned timing: ' + brief.timing + '. ' + callToAction },
      { label: 'Reminder', text: (dish ? 'Make time for ' + dish.name + ' at ' + restaurantName + '.' :
        'Looking for a place to eat? Come by ' + restaurantName + '.') + ' ' + visit },
    ],
    schedule: [
      'Before the promotion begins, publish the launch post on your restaurant’s main social channel.',
      'Partway through the promotion, post the reminder if the offer and details are still current.',
    ],
    budget: {
      max,
      suggested,
      reserve: max - suggested,
      note: max ? 'Try organic posts first. If you choose to test a paid boost, use the suggested amount as a cap and keep the rest in reserve.' :
        'Use your existing social channels with no paid boost.',
    },
    review,
  };
}
