import { mountPosterEditors, posterEditor } from './poster-editor.js';

const workspace = document.querySelector('#workspace');
const feedback = document.querySelector('#feedback');

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  };
  const response = await fetch(path, options);
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
}

function escape(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

const profileFields = [
  ['name', 'Restaurant name', 100, true],
  ['location', 'Location', 140, true],
  ['cuisine', 'Cuisine', 100, true],
  ['hours', 'Opening hours', 160, false, 'e.g. Mon–Sat, 12–10 pm'],
  ['contact', 'Public contact', 120, false, 'e.g. Business phone or email'],
  ['language', 'Preferred language', 60, false, 'e.g. Marathi and English'],
];

function restaurantProfile(restaurant, staff) {
  const details = staff ? `<dl>${profileFields.map(([key, label]) => `
    <dt>${label}</dt><dd>${escape(restaurant[key] || 'Not provided')}</dd>`).join('')}</dl>` : `
    <form id="profile" class="field-grid">
      ${profileFields.map(([key, label, limit, required, placeholder]) => `
        <div><label for="profile-${key}">${label}</label>
        <input id="profile-${key}" name="${key}" maxlength="${limit}" value="${escape(restaurant[key])}"
          ${required ? 'required' : ''} ${placeholder ? `placeholder="${placeholder}"` : ''}></div>`).join('')}
      <div><button>Save restaurant details</button></div>
    </form>`;
  return `<section class="card"><h2>Restaurant details</h2>${details}</section>`;
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 });

function menuForm(item) {
  const key = item?.id ?? 'new';
  return `<form data-menu-id="${key}" class="field-grid">
    <div><label for="dish-${key}">Dish name</label>
      <input id="dish-${key}" name="name" maxlength="100" required value="${escape(item?.name ?? '')}"></div>
    <div><label for="price-${key}">Price (₹)</label>
      <input id="price-${key}" name="price" inputmode="decimal" required maxlength="8"
        pattern="[0-9]{1,5}([.][0-9]{1,2})?" value="${item ? (item.price_paise / 100).toFixed(2) : ''}"></div>
    <label class="availability"><input type="checkbox" name="available" ${(item?.available ?? true) ? 'checked' : ''}> Available to promote</label>
    <div class="menu-actions">
      <button>${item ? 'Save dish' : 'Add dish'}</button>
      ${item ? '<button type="button" class="secondary" data-remove="' + key + '">Remove dish</button>' : ''}
    </div>
  </form>`;
}

function menuSection(menu, staff) {
  const items = menu.map(item => {
    const label = `<strong>${escape(item.name)}</strong> <span class="menu-meta">${rupees.format(item.price_paise / 100)} · ${item.available ? 'Available' : 'Unavailable'}</span>`;
    return staff ? `<li>${label}</li>` :
      `<li><details><summary>${label}</summary>${menuForm(item)}</details></li>`;
  }).join('');
  return `<section class="card"><h2>Menu</h2>
    ${items ? '<ul class="menu-list">' + items + '</ul>' : '<p class="muted">No dishes yet.</p>'}
    ${staff ? '' : '<details class="add-dish"><summary>Add a dish</summary>' + menuForm() + '</details>'}
  </section>`;
}

function briefFacts(brief) {
  return `<dl class="brief-facts">
    <dt>Goal</dt><dd>${escape(brief.goal)}</dd>
    ${brief.timing === null ? '' : `<dt>Timing</dt><dd>${escape(brief.timing)}</dd>`}
    ${brief.budget_rupees === null ? '' : `<dt>Budget</dt><dd>${brief.budget_rupees ? rupees.format(brief.budget_rupees) : 'No paid promotion'}</dd>`}
    ${brief.version < 3 ? '' : `<dt>Featured dish</dt><dd>${escape(brief.dish_name ?? 'No specific dish')}</dd>`}
  </dl>`;
}

function campaignAnswer(question) {
  if (question.field === 'timing') {
    return '<input id="campaign-answer" name="value" required maxlength="160" placeholder="e.g. Weekday lunch, 7–11 December">';
  }
  if (question.field === 'budget') {
    const hint = question.suggestedBudget === null ? 'Enter 0 for a promotion with no ad spend.' :
      'We found ' + rupees.format(question.suggestedBudget) + ' in your goal. Confirm or change it.';
    return `<input id="campaign-answer" name="value" type="text" inputmode="numeric" required pattern="[0-9]{1,7}"
      maxlength="7" value="${question.suggestedBudget ?? ''}" aria-describedby="campaign-budget-hint">
      <p id="campaign-budget-hint" class="muted">${hint}</p>`;
  }
  return `<select id="campaign-answer" name="value">
    <option value="">No specific dish</option>
    ${question.options.map(dish => `<option value="${dish.id}">${escape(dish.name)} · ${rupees.format(dish.price_paise / 100)}</option>`).join('')}
  </select>`;
}

function campaignReview(brief) {
  const { draft, id, draftRevision, approvals } = brief;
  const approved = approvals.some(entry => entry.revision === draftRevision);
  const exportUrl = '/api/campaigns/' + id + '/captions?revision=' + draftRevision;
  const fields = [
    ['timing', 'Promotion timing', draft.timing, 160],
    ['offer', 'Offer', draft.offer, 500],
    ['callToAction', 'Call to action', draft.callToAction, 400],
    ...draft.captions.map((caption, index) => ['caption-' + index, caption.label + ' caption', caption.text, 1200]),
  ];
  return `<section class="campaign-review" aria-label="Owner review">
    <h5>Owner review</h5>
    <p><strong>Version ${draftRevision} · ${approved ? 'Approved' : 'Needs approval'}</strong></p>
    <details class="campaign-edit">
      <summary>Edit campaign</summary>
      <form data-review-action="edit" data-saved-id="${id}" data-revision="${draftRevision}">
        ${fields.map(([name, label, value, limit]) => `<label for="edit-${id}-${name}">${escape(label)}</label>
          <textarea id="edit-${id}-${name}" name="${name}" required maxlength="${limit}" rows="${name.startsWith('caption-') ? 4 : 2}">${escape(value)}</textarea>`).join('')}
        <label for="edit-${id}-budget">Suggested spend (₹)</label>
        <input id="edit-${id}-budget" name="suggestedBudget" type="number" min="0" max="${draft.budget.max}" step="1"
          value="${draft.budget.suggested}" required>
        <button>Save campaign edits</button>
      </form>
    </details>
    ${approved ? `<div class="caption-actions">
      <button type="button" class="secondary" data-copy-captions="${exportUrl}">Copy captions</button>
      <a href="${exportUrl}" download>Download captions (.txt)</a>
    </div>` : `<form data-review-action="approve" data-saved-id="${id}" data-revision="${draftRevision}">
      <label class="availability"><input type="checkbox" name="confirmed" required> I reviewed this campaign’s offer, timing, captions and budget.</label>
      <button>Approve this version</button>
    </form>`}
    ${approvals.length ? `<details class="approval-history"><summary>Approval history</summary><ul>
      ${approvals.map(entry => `<li>Version ${entry.revision} · <time datetime="${escape(entry.approved_at)}">${escape(
        new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.approved_at))
      )}</time></li>`).join('')}</ul></details>` : ''}
  </section>`;
}

function draftView(brief) {
  const { draft, id } = brief;
  return `<div class="draft" tabindex="-1">
    <h4>Campaign draft</h4>
    <dl>
      <dt>Promotion timing</dt><dd>${escape(draft.timing)}</dd>
      <dt>Proposed offer</dt><dd>${escape(draft.offer)}</dd>
      <dt>Call to action</dt><dd>${escape(draft.callToAction)}</dd>
      <dt>Budget proposal</dt>
      <dd>${rupees.format(draft.budget.suggested)} suggested · ${rupees.format(draft.budget.reserve)} in reserve
        · ${rupees.format(draft.budget.max)} maximum
        <p>${escape(draft.budget.note)}</p>
      </dd>
    </dl>
    <h5>Captions</h5>
    ${draft.captions.map(caption => `<blockquote><strong>${escape(caption.label)}</strong><p>${escape(caption.text)}</p></blockquote>`).join('')}
    <h5>Suggested posting schedule</h5>
    <ol>${draft.schedule.map(step => `<li>${escape(step)}</li>`).join('')}</ol>
    <h5>Check before posting</h5>
    <ul>${draft.review.map(check => `<li>${escape(check)}</li>`).join('')}</ul>
    ${campaignReview(brief)}
    ${posterEditor(draft.poster, id, escape)}
  </div>`;
}

function campaignSection({ current, completed, provider }) {
  return `<section class="card campaign" aria-labelledby="campaign-title">
    <div class="card-top"><h2 id="campaign-title">Plan a promotion</h2>${provider === 'demo' ? '<span class="label muted">Demo assistant</span>' : ''}</div>
    ${current ? `
      ${briefFacts(current)}
      <form data-brief-id="${current.id}" data-version="${current.version}" data-field="${current.question.field}">
        <label for="campaign-answer">${escape(current.question.prompt)}</label>
        ${campaignAnswer(current.question)}
        <button>${current.question.field === 'dishId' ? 'Save campaign brief' : 'Continue'}</button>
      </form>` : `
      <form id="start-campaign">
        <label for="campaign-goal">What do you want to promote?</label>
        <textarea id="campaign-goal" name="goal" required maxlength="500" rows="3"
          placeholder="e.g. Bring in more people for weekday lunch. My budget is ₹3,000."></textarea>
        <button>Start campaign brief</button>
      </form>`}
    ${completed.length ? `<section class="campaign-history" aria-label="Saved campaign briefs"><h3>Saved campaign briefs</h3>
      ${completed.map((brief, index) => `<details data-saved-brief="${brief.id}" ${index === 0 ? 'open' : ''}>
        <summary>${escape(brief.goal)}</summary>${briefFacts(brief)}
        ${brief.draft ? draftView(brief) : ''}
        <button type="button" class="${brief.draft ? 'secondary' : ''}" data-draft="${brief.id}" data-revision="${brief.draftRevision ?? ''}">
          ${brief.draft ? 'Refresh draft from restaurant details' : 'Create campaign draft'}
        </button>
      </details>`).join('')}
    </section>` : ''}
  </section>`;
}

function requestList(requests, staff) {
  if (!requests.length) return '<p class="muted">No requests yet.</p>';
  return requests.map(request => `
    <article class="request">
      <p class="label">${request.reply ? 'Answered' : 'Awaiting reply'}</p>
      <p class="message">${escape(request.message)}</p>
      ${request.reply ? `<blockquote><strong>Niro team</strong><p class="message">${escape(request.reply)}</p></blockquote>` : ''}
      ${staff && !request.reply ? `
        <form data-reply="${request.id}">
          <label for="reply-${request.id}">Reply to the owner</label>
          <textarea id="reply-${request.id}" name="reply" required maxlength="1000" rows="3"></textarea>
          <button>Send reply</button>
        </form>` : ''}
    </article>`).join('');
}

async function render() {
  const { role, restaurant, requests, menu, campaigns } = await api('/api/workspace');
  if (!role) {
    workspace.innerHTML = `
      <section class="hero">
        <p class="label">Restaurant marketing</p>
        <h1>Make your next<br> promotion happen.</h1>
        <p>Try MarketMate as a restaurant owner or as the team member helping them.</p>
      </section>
      <div class="grid">
        <section class="card"><h2>Restaurant owner</h2><p>Plan a promotion or ask Niro for help.</p><button data-role="owner">Open owner demo</button></section>
        <section class="card"><h2>MarketMate team</h2><p>See what the restaurant needs and reply to open support requests.</p><button data-role="staff">Open team demo</button></section>
      </div>`;
  } else {
    const staff = role === 'staff';
    const openCount = requests.filter(request => !request.reply).length;
    workspace.innerHTML = `
      <section class="hero">
        <div class="hero-top"><p class="label">${staff ? 'Team workspace' : 'Owner workspace'}</p><button class="secondary" data-role="">Switch demo role</button></div>
        <h1>${staff ? 'Niro support queue' : escape(restaurant.name)}</h1>
        <p>${staff ? escape(restaurant.name) + ' · ' + openCount + ' awaiting reply' : escape(restaurant.location) + ' · ' + escape(restaurant.cuisine)}</p>
      </section>
      <div class="grid">
        ${staff ? '' : campaignSection(campaigns)}
        ${staff ? '' : `<section class="card support"><h2>Get human help</h2>
          <p>Tell the Niro team what you need. A team member can reply here.</p>
          <form id="ask"><label for="message">What would you like help with?</label>
            <textarea id="message" name="message" required maxlength="1000" rows="4" placeholder="I need help planning a weekday lunch offer."></textarea>
            <button>Ask Niro</button>
          </form></section>`}
        <section class="card"><div class="card-top"><h2>${staff ? 'Restaurant requests' : 'Your requests'}</h2><button class="secondary" data-refresh>Refresh</button></div>
          ${requestList(requests, staff)}</section>
        ${restaurantProfile(restaurant, staff)}
        ${menuSection(menu, staff)}
      </div>`;
  }
  mountPosterEditors(workspace, campaigns?.completed ?? []);
  workspace.setAttribute('aria-busy', 'false');
}

async function act(control, action) {
  control.disabled = true;
  feedback.textContent = '';
  try {
    await action();
  } catch (error) {
    feedback.textContent = error.message || 'Could not load the workspace.';
  } finally {
    control.disabled = false;
  }
}

async function showSavedDraft(id, message) {
  await render();
  const brief = workspace.querySelector('[data-saved-brief="' + id + '"]');
  brief.open = true;
  brief.querySelector('.draft').focus();
  feedback.textContent = message;
}

workspace.addEventListener('click', event => {
  const control = event.target.closest('[data-role], [data-refresh], [data-remove], [data-draft], [data-copy-captions]');
  if (!control) return;
  if ('copyCaptions' in control.dataset) {
    act(control, async () => {
      const response = await fetch(control.dataset.copyCaptions);
      if (!response.ok) throw new Error((await response.json()).error);
      const captions = await response.text();
      try {
        await navigator.clipboard.writeText(captions);
      } catch {
        throw new Error('Clipboard access is unavailable. Use Download captions.');
      }
      feedback.textContent = 'Captions copied.';
    });
    return;
  }
  if ('draft' in control.dataset) {
    const id = control.dataset.draft;
    act(control, async () => {
      const revision = control.dataset.revision ? Number(control.dataset.revision) : null;
      await api('/api/campaigns/' + id + '/draft', { revision });
      await showSavedDraft(id, 'Campaign draft saved for review.');
    });
    return;
  }
  if ('remove' in control.dataset) {
    if (!window.confirm('Remove this dish from the menu?')) return;
    act(control, async () => {
      await api('/api/menu/' + control.dataset.remove + '/remove', {});
      await render();
      feedback.textContent = 'Dish removed.';
    });
    return;
  }
  act(control, async () => {
    if ('role' in control.dataset) {
      await api('/api/session', { role: control.dataset.role || null });
    }
    await render();
    workspace.querySelector('h1').setAttribute('tabindex', '-1');
    workspace.querySelector('h1').focus();
  });
});

workspace.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  act(event.submitter, async () => {
    if ('reviewAction' in form.dataset) {
      const { reviewAction, savedId, revision } = form.dataset;
      const body = reviewAction === 'approve' ? { confirmed: data.has('confirmed') } : {
        timing: data.get('timing'),
        offer: data.get('offer'),
        callToAction: data.get('callToAction'),
        suggestedBudget: Number(data.get('suggestedBudget')),
        captions: [...data.entries()].filter(([name]) => name.startsWith('caption-')).map(([, value]) => value),
      };
      await api('/api/campaigns/' + savedId + '/' + reviewAction, { ...body, revision: Number(revision) });
      await showSavedDraft(savedId, reviewAction === 'approve' ? 'Campaign version approved.' : 'Campaign edits saved.');
      return;
    }
    if (form.id === 'start-campaign') {
      await api('/api/campaigns', { goal: data.get('goal') });
      await render();
      workspace.querySelector('#campaign-answer')?.focus();
      return;
    }
    if ('briefId' in form.dataset) {
      const { briefId, version, field } = form.dataset;
      const input = data.get('value');
      const value = field === 'dishId' ? (input ? Number(input) : null) : input.trim();
      const result = await api('/api/campaigns/' + briefId + '/answer', { version: Number(version), field, value });
      await render();
      if (result.current) {
        workspace.querySelector('#campaign-answer')?.focus();
      } else {
        feedback.textContent = 'Campaign brief saved.';
        workspace.querySelector('.campaign-history summary')?.focus();
      }
      return;
    }
    if (form.id === 'profile') {
      await api('/api/restaurant', Object.fromEntries(data));
      feedback.textContent = 'Restaurant details saved.';
    } else if ('menuId' in form.dataset) {
      const isNew = form.dataset.menuId === 'new';
      await api(isNew ? '/api/menu' : '/api/menu/' + form.dataset.menuId, {
        name: data.get('name'), price: data.get('price').trim(), available: data.has('available'),
      });
      feedback.textContent = isNew ? 'Dish added to the menu.' : 'Dish changes saved.';
    } else if (form.id === 'ask') {
      await api('/api/requests', { message: data.get('message') });
      feedback.textContent = 'Your request was sent to the Niro team.';
    } else {
      await api('/api/requests/' + form.dataset.reply + '/reply', { reply: data.get('reply') });
      feedback.textContent = 'Your reply is visible to the restaurant owner.';
    }
    await render();
  });
});

render().catch(() => {
  workspace.setAttribute('aria-busy', 'false');
  workspace.innerHTML = '<p>Could not load the workspace. Refresh this page to try again.</p>';
});
