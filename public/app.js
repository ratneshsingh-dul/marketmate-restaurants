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
  const { role, restaurant, requests } = await api('/api/workspace');
  if (!role) {
    workspace.innerHTML = `
      <section class="hero">
        <p class="label">Restaurant marketing</p>
        <h1>Make your next<br> promotion happen.</h1>
        <p>Try MarketMate as a restaurant owner or as the team member helping them.</p>
      </section>
      <div class="grid">
        <section class="card"><h2>Restaurant owner</h2><p>Open your restaurant workspace and ask Niro for help with a promotion.</p><button data-role="owner">Open owner demo</button></section>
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
        ${staff ? '' : `<section class="card support"><h2>Get human help</h2>
          <p>Tell the Niro team what you need. A team member can reply here.</p>
          <form id="ask"><label for="message">What would you like help with?</label>
            <textarea id="message" name="message" required maxlength="1000" rows="4" placeholder="I need help planning a weekday lunch offer."></textarea>
            <button>Ask Niro</button>
          </form></section>`}
        <section class="card"><div class="card-top"><h2>${staff ? 'Restaurant requests' : 'Your requests'}</h2><button class="secondary" data-refresh>Refresh</button></div>
          ${requestList(requests, staff)}</section>
        ${restaurantProfile(restaurant, staff)}
      </div>`;
  }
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

workspace.addEventListener('click', event => {
  const control = event.target.closest('[data-role], [data-refresh]');
  if (!control) return;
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
    if (form.id === 'profile') {
      await api('/api/restaurant', Object.fromEntries(data));
      feedback.textContent = 'Restaurant details saved.';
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
