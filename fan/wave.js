// Waveforms, for the fan app and the Vault (which loads this file from /fan/wave.js).
// A detailed outline of the loudest moments with a solid body of the average loudness, mirrored
// around a center line, colored with a left-to-right gradient of the fan app's colors.
//
// Data: the detailed waveform from the Vault (wave.bin: N peak values, then N loudness values,
// 0-255 each), or the older 200-value summary (item.peaks, base64) until that has loaded.

// wave.bin (an ArrayBuffer) -> { peak, rms }
export function parseWave(buf) {
  const b = new Uint8Array(buf);
  const n = b.length >> 1;
  return n ? { peak: b.subarray(0, n), rms: b.subarray(n, n * 2) } : null;
}

// item.peaks (base64) -> { peak, rms: null }
export function fromPeaks(b64) {
  if (!b64) return null;
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.length ? { peak: out, rms: null } : null;
  } catch { return null; }
}

// Detailed waveforms, fetched once per recording and kept for the visit.
const cache = new Map();
export function loadWave(url, onReady) {
  let e = cache.get(url);
  if (!e) {
    e = { wave: null, waiting: [] };
    cache.set(url, e);
    fetch(url, { credentials: 'same-origin' })
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(buf => { e.wave = buf ? parseWave(buf) : null; })
      .catch(() => {})
      .finally(() => { e.done = true; for (const f of e.waiting.splice(0)) f(e.wave); });
  }
  if (e.done) return e.wave;
  if (onReady) e.waiting.push(onReady);
  return null;
}

// One value per column: the loudest point for the peak line, the average for the body. When there are
// fewer values than columns, it blends between neighbours so the outline stays smooth.
function columns(data, cols, mode) {
  const n = data.length, out = new Float32Array(cols);
  if (n >= cols) {
    for (let x = 0; x < cols; x++) {
      const a = Math.floor((x * n) / cols), z = Math.max(a + 1, Math.floor(((x + 1) * n) / cols));
      let v = 0;
      if (mode === 'max') { for (let i = a; i < z; i++) if (data[i] > v) v = data[i]; }
      else { for (let i = a; i < z; i++) v += data[i]; v /= z - a; }
      out[x] = v / 255;
    }
  } else {
    for (let x = 0; x < cols; x++) {
      const f = ((x + 0.5) * n) / cols - 0.5;
      const i = Math.max(0, Math.min(n - 1, Math.floor(f))), j = Math.min(n - 1, i + 1), t = Math.max(0, Math.min(1, f - i));
      const s = t * t * (3 - 2 * t); // smoothstep: no corners between the values
      out[x] = (data[i] * (1 - s) + data[j] * s) / 255;
    }
  }
  return out;
}

// The 200-value summary only has peaks: a softened copy of them stands in for the body.
function softBody(peak) {
  const out = new Float32Array(peak.length);
  for (let i = 0; i < peak.length; i++) {
    let s = 0, k = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(peak.length - 1, i + 2); j++) { s += peak[j]; k++; }
    out[i] = (s / k) * 0.62;
  }
  return out;
}

function shape(ctx, vals, mid, half, min) {
  const cols = vals.length;
  ctx.beginPath();
  ctx.moveTo(0, mid);
  for (let x = 0; x < cols; x++) ctx.lineTo(x + 0.5, mid - Math.max(min, vals[x] * half));
  ctx.lineTo(cols, mid);
  for (let x = cols - 1; x >= 0; x--) ctx.lineTo(x + 0.5, mid + Math.max(min, vals[x] * half));
  ctx.closePath();
}

// progress: 0..1 while this recording is playing (left of it is bright, right of it dim), or null when
// it isn't (all of it in full color). previewEnd: 0..1, past it is greyed out (fans hear a preview).
// colors: gradient stops, left to right. rest: the color past previewEnd.
export function drawWave(canvas, wave, { progress = null, previewEnd = 1, colors = ['#ff4fb4', '#d4ff4a'], rest = '#8a8496', head = true } = {}) {
  if (!canvas) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!wave?.peak?.length) {
    ctx.fillStyle = rest; ctx.globalAlpha = 0.35;
    ctx.fillRect(0, Math.floor(H / 2), W, Math.max(1, Math.round(dpr)));
    ctx.globalAlpha = 1;
    return;
  }
  const mid = H / 2, half = H / 2 - dpr, min = 0.6 * dpr;
  const cols = W;
  const peak = columns(wave.peak, cols, 'max');
  const body = columns(wave.rms || softBody(wave.peak), cols, 'avg');

  const grad = ctx.createLinearGradient(0, 0, W, 0);
  colors.forEach((c, i) => grad.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, c));

  const playing = progress != null;
  const px = playing ? Math.max(0, Math.min(1, progress)) * W : W;
  const pe = Math.max(0, Math.min(1, previewEnd)) * W;

  // Draws both layers inside [x0, x1) with one paint and strength.
  const layer = (x0, x1, paint, alpha) => {
    if (x1 <= x0) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, H); ctx.clip();
    ctx.fillStyle = paint;
    ctx.globalAlpha = alpha * 0.42; shape(ctx, peak, mid, half, min); ctx.fill();
    ctx.globalAlpha = alpha; shape(ctx, body, mid, half, min); ctx.fill();
    ctx.restore();
  };
  layer(0, Math.min(px, pe), grad, 1);              // played (or all of it, when not playing)
  layer(Math.min(px, pe), pe, grad, 0.38);          // still to come
  layer(pe, W, rest, 0.22);                         // past the free preview

  if (playing && head && progress > 0 && progress < 1) {
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.9;
    ctx.fillRect(Math.round(px - dpr / 2), 0, Math.max(1, Math.round(dpr * 1.5)), H);
    ctx.globalAlpha = 1;
  }
}
