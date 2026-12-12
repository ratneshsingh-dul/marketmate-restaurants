const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

export function setupCampaignDrafts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_drafts (
      brief_id INTEGER PRIMARY KEY REFERENCES campaign_briefs(id),
      content TEXT NOT NULL
    );
  `);
}

export function saveCampaignDraft(db, restaurantId, briefId, restaurant, menu) {
  const brief = db.prepare(`
    SELECT goal, timing, budget_rupees, dish_id, dish_name
    FROM campaign_briefs WHERE id = ? AND restaurant_id = ? AND version = 3
  `).get(briefId, restaurantId);
  if (!brief) {
    throw Object.assign(new Error('Complete the campaign brief before making a draft.'), { status: 404 });
  }
  const dish = menu.find(item => item.id === brief.dish_id && item.available);
  const draft = makeCampaignDraft(brief, restaurant, dish);
  db.prepare(`
    INSERT INTO campaign_drafts (brief_id, content) VALUES (?, ?)
    ON CONFLICT(brief_id) DO UPDATE SET content = excluded.content
  `).run(briefId, JSON.stringify(draft));
  return draft;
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
