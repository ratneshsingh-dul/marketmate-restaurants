export const palettes = {
  forest: { background: '#122e24', ink: '#fff3dc', accent: '#eeb96c', paper: '#f9e8ca', dark: '#172b22' },
  spice: { background: '#61271f', ink: '#fff4da', accent: '#ffd194', paper: '#fae4c1', dark: '#44221e' },
  indigo: { background: '#252746', ink: '#fff5e4', accent: '#eac48b', paper: '#f7ead6', dark: '#272845' },
};

export const posterWidth = 1080;
export const posterHeight = 1350;
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function wrap(ctx, value, width) {
  const lines = [];
  let line = '';
  for (const word of value.trim().split(/\s+/u)) {
    const combined = line ? line + ' ' + word : word;
    if (ctx.measureText(combined).width <= width) {
      line = combined;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // Break a long unspaced word without splitting a grapheme.
    for (const { segment } of graphemes.segment(word)) {
      if (line && ctx.measureText(line + segment).width > width) {
        lines.push(line);
        line = '';
      }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function text(ctx, value, { top, width, height, size, color, serif = false }) {
  if (!value) return;
  const family = serif ? 'Georgia, serif' : 'system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let fontSize = size; fontSize >= 16; fontSize -= 2) {
    ctx.font = (serif ? 'normal ' : '600 ') + fontSize + 'px ' + family;
    const lines = wrap(ctx, value, width);
    const advance = fontSize * 1.22;
    if (lines.length * advance > height) continue;
    const first = top + (height - (lines.length - 1) * advance) / 2;
    lines.forEach((line, index) => ctx.fillText(line, posterWidth / 2, first + index * advance));
    return;
  }
  throw new Error('Some poster text is too long. Shorten the headline or restaurant details.');
}

function coverPhoto(ctx, photo, x, y, w, h) {
  const scale = Math.max(w / photo.width, h / photo.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, x, y, w, h);
}

function illustration(ctx, theme) {
  const glow = ctx.createRadialGradient(540, 397, 35, 540, 397, 520);
  glow.addColorStop(0, theme.accent);
  glow.addColorStop(1, theme.background);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 180, posterWidth, 454);
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 2;
  for (const radius of [106, 133, 169]) {
    ctx.beginPath();
    ctx.arc(540, 405, radius, 0, 2 * Math.PI);
    ctx.stroke();
  }
  ctx.fillStyle = theme.ink;
  ctx.beginPath();
  ctx.moveTo(540, 310);
  ctx.quadraticCurveTo(555, 388, 635, 405);
  ctx.quadraticCurveTo(555, 422, 540, 500);
  ctx.quadraticCurveTo(525, 422, 445, 405);
  ctx.quadraticCurveTo(525, 388, 540, 310);
  ctx.fill();
}

export function drawPoster(canvas, details, themeName, photo = null) {
  const theme = palettes[themeName] ?? palettes.forest;
  canvas.width = posterWidth;
  canvas.height = posterHeight;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, posterWidth, posterHeight);
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, posterWidth - 52, posterHeight - 52);
  text(ctx, details.brand, { top: 43, width: 916, height: 116, size: 52, color: theme.ink });
  if (photo) coverPhoto(ctx, photo, 52, 180, 976, 454);
  else illustration(ctx, theme);
  ctx.strokeStyle = theme.accent;
  ctx.strokeRect(52, 180, 976, 454);

  text(ctx, details.headline, { top: 675, width: 932, height: 236, size: 112, color: theme.ink, serif: true });
  text(ctx, details.price || 'Explore the menu', { top: 914, width: 860, height: 87, size: 48, color: theme.accent });
  ctx.fillStyle = theme.paper;
  ctx.fillRect(29, 1035, posterWidth - 58, 286);
  text(ctx, details.timing, { top: 1050, width: 916, height: 118, size: 42, color: theme.dark });
  const location = details.contact ? details.location + ' · ' + details.contact : details.location;
  text(ctx, location, { top: 1172, width: 922, height: 120, size: 34, color: theme.dark });
}

export function posterPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not export the poster. Try again.')), 'image/png');
  });
}
