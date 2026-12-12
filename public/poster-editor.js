import { drawPoster, posterPng } from './poster.js';

export function posterEditor(details, id, escape) {
  if (!details) return '<p>Refresh this draft from restaurant details to create its poster.</p>';
  return `<details class="poster-editor" data-poster="${id}">
    <summary>Design and download poster</summary>
    <div class="poster-controls">
      <div><label for="poster-headline-${id}">Poster headline</label>
        <input id="poster-headline-${id}" data-headline maxlength="100" value="${escape(details.headline)}"></div>
      <div><label for="poster-theme-${id}">Color palette</label>
        <select id="poster-theme-${id}" data-theme>
          <option value="forest">Forest green</option>
          <option value="spice">Spice red</option>
          <option value="indigo">Indigo</option>
        </select></div>
      <div><label for="poster-photo-${id}">Restaurant or food photo (optional)</label>
        <input id="poster-photo-${id}" data-photo type="file" accept="image/png,image/jpeg,image/webp"
          aria-describedby="poster-hint-${id}">
        <p id="poster-hint-${id}" class="muted">Use a photo you have permission to share. PNG, JPEG or WebP, up to 10 MB.</p>
        <button class="secondary" type="button" data-clear-photo hidden>Remove photo</button></div>
    </div>
    <canvas class="poster-canvas" width="1080" height="1350" role="img" aria-label="Campaign poster preview"></canvas>
    <button type="button" data-download-poster>Download poster PNG</button>
    <p class="muted">1080 × 1350 px · Poster edits stay in this preview.</p>
    <p role="status" data-poster-status></p>
  </details>`;
}

export function mountPosterEditors(workspace, completed) {
  for (const { id, draft } of completed) {
    const editor = workspace.querySelector('[data-poster="' + id + '"]');
    if (editor) mount(editor, draft.poster, id);
  }
}

function mount(editor, details, id) {
  const canvas = editor.querySelector('canvas');
  const headline = editor.querySelector('[data-headline]');
  const theme = editor.querySelector('[data-theme]');
  const upload = editor.querySelector('[data-photo]');
  const clear = editor.querySelector('[data-clear-photo]');
  const download = editor.querySelector('[data-download-poster]');
  const status = editor.querySelector('[data-poster-status]');
  let photo = null;
  let loading = false;
  let exporting = false;

  function render(message = '') {
    status.textContent = message;
    try {
      const name = headline.value.trim() || details.headline;
      drawPoster(canvas, { ...details, headline: name }, theme.value, photo);
      canvas.setAttribute('aria-label', details.brand + ' poster: ' + name + ', ' +
        [details.price, details.timing, details.location, details.contact].filter(Boolean).join(', '));
      download.disabled = loading || exporting;
    } catch (error) {
      status.textContent = error.message;
      download.disabled = true;
    }
  }

  editor.addEventListener('toggle', () => { if (editor.open) render(); });
  headline.addEventListener('input', () => render());
  theme.addEventListener('change', () => render());
  clear.addEventListener('click', () => {
    upload.value = '';
    photo = null;
    loading = false;
    clear.hidden = true;
    render('Photo removed.');
  });

  upload.addEventListener('change', async () => {
    const file = upload.files[0];
    if (!file) return;
    photo = null;
    clear.hidden = false;
    loading = true;
    render('Loading photo…');
    let url;
    let message = '';
    try {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10_000_000) {
        throw new Error('Choose a PNG, JPEG or WebP photo under 10 MB.');
      }
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode();
      if (upload.files[0] !== file) return;
      photo = image;
    } catch (error) {
      if (upload.files[0] !== file) return;
      message = url ? 'The photo could not be opened.' : error.message;
      upload.value = '';
      clear.hidden = true;
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
    loading = false;
    render(message);
  });

  download.addEventListener('click', async () => {
    exporting = true;
    download.disabled = true;
    try {
      const blob = await posterPng(canvas);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'marketmate-poster-' + id + '.png';
      document.body.append(link);
      link.click();
      link.remove();
      const url = link.href;
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      status.textContent = 'Poster PNG ready.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      exporting = false;
      download.disabled = loading;
    }
  });
}
