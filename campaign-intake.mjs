const menuQuestion = { field: 'dishId', prompt: 'Which available dish should the promotion feature?' };
const timingQuestion = { field: 'timing', prompt: 'When should the promotion run?' };
const budgetQuestion = { field: 'budget', prompt: 'What is your maximum promotion budget?' };

function problem(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function requiredText(value, label, limit) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) {
    throw problem(label + ' must be between 1 and ' + limit + ' characters.');
  }
  return value.trim();
}

export function setupCampaignIntake(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_briefs (
      id INTEGER PRIMARY KEY,
      restaurant_id INTEGER NOT NULL REFERENCES restaurants(id),
      goal TEXT NOT NULL,
      timing TEXT,
      budget_rupees INTEGER CHECK(budget_rupees BETWEEN 0 AND 1000000),
      suggested_budget INTEGER CHECK(suggested_budget BETWEEN 0 AND 1000000),
      dish_id INTEGER,
      dish_name TEXT,
      version INTEGER NOT NULL DEFAULT 0
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_open_brief
      ON campaign_briefs(restaurant_id) WHERE version < 3;
  `);
}

function questionFor(brief, menu) {
  if (brief.version === 0) return timingQuestion;
  if (brief.version === 1) return { ...budgetQuestion, suggestedBudget: brief.suggested_budget };
  if (brief.version === 2) return { ...menuQuestion, options: menu.filter(item => item.available) };
  return null;
}

export function campaignWorkspace(db, restaurantId, menu, provider) {
  const briefs = db.prepare(`
    SELECT b.*, d.content AS draft_content, d.revision AS draftRevision
    FROM campaign_briefs b LEFT JOIN campaign_drafts d ON d.brief_id = b.id
    WHERE b.restaurant_id = ? ORDER BY b.id DESC
  `).all(restaurantId).map(({ draft_content, restaurant_id, ...brief }) => ({
    ...brief, draft: draft_content ? JSON.parse(draft_content) : null,
  }));
  const approvals = db.prepare(`
    SELECT a.brief_id, a.revision, a.approved_at FROM campaign_approvals a
    JOIN campaign_briefs b ON b.id = a.brief_id
    WHERE b.restaurant_id = ? ORDER BY a.revision DESC
  `).all(restaurantId);
  const open = briefs.find(brief => brief.version < 3);
  return {
    provider: provider.name,
    current: open ? { ...open, question: questionFor(open, menu) } : null,
    completed: briefs.filter(brief => brief.version === 3).map(brief => ({
      ...brief, approvals: approvals.filter(approval => approval.brief_id === brief.id),
    })),
  };
}

export async function startBrief(db, restaurantId, goalValue, provider) {
  const goal = requiredText(goalValue, 'Promotion goal', 500);
  const candidate = await provider.suggestBudget(goal);
  const budget = Number.isInteger(candidate) && candidate >= 0 && candidate <= 1_000_000 ? candidate : null;
  const result = db.prepare(`
    INSERT INTO campaign_briefs (restaurant_id, goal, suggested_budget)
    VALUES (?, ?, ?) ON CONFLICT DO NOTHING
  `).run(restaurantId, goal, budget);
  if (!result.changes) throw problem('Finish the current brief before starting another one.', 409);
}

export function answerBrief(db, restaurantId, id, body, menu) {
  const brief = db.prepare('SELECT * FROM campaign_briefs WHERE restaurant_id = ? AND id = ?').get(restaurantId, id);
  if (!brief) throw problem('Campaign brief could not be found.', 404);

  const question = questionFor(brief, menu);
  if (!question || body?.version !== brief.version || body?.field !== question.field) {
    throw problem('This brief has changed. Refresh the workspace and try again.', 409);
  }

  // Every update is scoped to this restaurant and the question the owner saw.
  const bindings = [restaurantId, id, brief.version];
  if (question.field === 'timing') {
    const timing = requiredText(body.value, 'Promotion timing', 160);
    db.prepare(`
      UPDATE campaign_briefs SET timing = ?, version = version + 1
      WHERE restaurant_id = ? AND id = ? AND version = ?
    `).run(timing, ...bindings);
  } else if (question.field === 'budget') {
    if (typeof body.value !== 'string' || !/^\d{1,7}$/.test(body.value) || Number(body.value) > 1_000_000) {
      throw problem('Enter a whole-rupee budget between ₹0 and ₹10,00,000.');
    }
    db.prepare(`
      UPDATE campaign_briefs SET budget_rupees = ?, version = version + 1
      WHERE restaurant_id = ? AND id = ? AND version = ?
    `).run(Number(body.value), ...bindings);
  } else {
    const dish = question.options.find(item => item.id === body.value);
    if (body.value !== null && !dish) throw problem('Choose an available dish or select no specific dish.');
    db.prepare(`
      UPDATE campaign_briefs SET dish_id = ?, dish_name = ?, version = version + 1
      WHERE restaurant_id = ? AND id = ? AND version = ?
    `).run(dish?.id ?? null, dish?.name ?? null, ...bindings);
  }
}
