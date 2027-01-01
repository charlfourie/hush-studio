// Draws the map in dots: what each node is doing, and the ideas travelling along the lines.
// Every picture comes from the music itself. Yellow is only ever what you hear right now.
const TAU = Math.PI * 2, clamp = (x) => Math.max(0, Math.min(1, x));
const hash = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
export const INK = '#97a593', LIT = '#eef05a', FG = '#dce2d7';

/** Match a canvas to its size on screen and clear it. `zoom` keeps it sharp on a magnified map. */
export function size(c, zoom = 1) {
  const w = c.clientWidth, h = c.clientHeight, d = Math.min(3, (globalThis.devicePixelRatio || 1) * Math.max(1, zoom));
  if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  const g = c.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  return [g, w, h];
}
const pen = () => { const p = new Path2D(); return { p, dot(x, y, r) { p.moveTo(x + r, y); p.arc(x, y, r, 0, TAU); } }; };
const fill = (g, ink, a, b) => { g.fillStyle = ink; g.fill(a.p); g.fillStyle = LIT; g.fill(b.p); };

/** A grid of dots that grow where something happens. put(column, row, size 0–1, lit). */
function grid(c, zoom, paint, P = 6) {
  const [g, w, h] = size(c, zoom), cols = Math.floor(w / P), rows = Math.floor(h / P), x0 = (w - (cols - 1) * P) / 2, y0 = (h - (rows - 1) * P) / 2;
  const v = new Float32Array(cols * rows), lit = new Uint8Array(cols * rows), a = pen(), b = pen();
  paint(cols, rows, (i, j, z, on) => { if (i < 0 || i >= cols || j < 0 || j >= rows) return; const q = j * cols + i; if (z > v[q]) { v[q] = z; lit[q] = on ? 1 : 0; } });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const q = j * cols + i; (lit[q] && v[q] > 0.2 ? b : a).dot(x0 + i * P, y0 + j * P, P * 0.5 * (0.15 + 0.8 * v[q])); }
  fill(g, INK, a, b);
}
const bounds = (list, pad = 12) => { let lo = Infinity, hi = -Infinity; for (const m of list) { lo = Math.min(lo, m); hi = Math.max(hi, m); } if (lo > hi) return [60, 72]; if (hi - lo < pad) { const c = (lo + hi) / 2; return [c - pad / 2, c + pad / 2]; } return [lo, hi]; };

/**
 * What each node shows. `d` is the music around now: { on, now, chords, notes, weather, scale, tones,
 * strike, heard }, in seconds. `now` is the right edge, except on the clock, which looks a little ahead.
 */
export const PICTURES = {
  // the twelve notes: big ones are in the key, yellow ones in the chord you hear
  key(c, z, d) {
    const [g, w, h] = size(c, z), P = w / 12, a = pen(), b = pen();
    for (let i = 0; i < 12; i++) { const n = (d.root + i) % 12; (d.on && d.tones.has(n) ? b : a).dot((i + 0.5) * P, h / 2, P * (d.scale.has(n) ? 0.42 : 0.12)); }
    fill(g, INK, a, b);
  },
  harmony(c, z, d) {
    grid(c, z, (cols, rows, put) => {
      const SPAN = 60, from = d.now - SPAN, list = d.chords.filter((x) => x.end > from && x.t <= d.now), [lo, hi] = bounds(list.flatMap((x) => x.notes));
      for (const x of list) {
        const i0 = Math.max(0, Math.round((x.t - from) / SPAN * cols)), i1 = Math.min(cols, Math.round((Math.min(x.end, d.now) - from) / SPAN * cols) - (x.end < d.now ? 1 : 0)), live = d.on && x.end > d.now;
        for (const m of x.notes) for (let i = i0; i < Math.max(i0 + 1, i1); i++) put(i, Math.round((1 - (m - lo) / (hi - lo)) * (rows - 1)), 0.9, live);
      }
    });
  },
  phrase: (c, z, d) => melody(c, z, d, 16, 0),
  clock: (c, z, d) => melody(c, z, d, 6, 1.4),
  // thicker when the weather closes in
  weather(c, z, d) {
    grid(c, z, (cols, rows, put) => {
      const SPAN = 40, last = d.weather.length - 1;
      for (let i = 0; i < cols; i++) {
        const t = d.now - SPAN * (1 - (i + 0.5) / cols), k = d.weather.findLastIndex((x) => x.t <= t); if (k < 0) continue;
        const l = 0.3 + 0.35 * (1 - d.weather[Math.min(k, last)].v), step = Math.floor(t / SPAN * cols);
        for (let j = 0; j < rows; j++) put(i, j, clamp(l * 1.2 - (1 - j / rows) * 0.8) * (0.45 + 0.55 * hash(step * 31 + j * 7)), false);
      }
    });
  },
  // one row beside each input: how much of it you hear
  voices(c, z, d) {
    const [g, w, h] = size(c, z), P = 7, cols = Math.floor(w / P), a = pen(), b = pen();
    const chord = d.chords.findLast((x) => x.t <= d.now), air = d.weather.at(-1)?.v ?? 0;
    const level = d.on ? [0.75, chord ? clamp((d.now - chord.t) / 2) * 0.8 : 0, Math.max(0, ...d.notes.filter((n) => n.kind !== 'pulse').map((n) => loud(n, d.now))), 0.35 - air * 0.2] : [0, 0, 0, 0];
    ['key', 'chord', 'phrase', 'weather'].forEach((id, k) => { for (let i = 0; i < cols; i++) { const on = d.heard.has(`voices.${id}`) && i / cols < level[k]; (on ? b : a).dot((i + 0.5) * P, (k + 0.5) / 4 * h, on ? 2.7 : 0.8); } });
    fill(g, INK, a, b);
  },
  // six strings, ringing down after each chord
  guitar(c, z, d) {
    const [g, w, h] = size(c, z), P = 9, cols = Math.floor(w / P), a = pen(), b = pen(), age = d.strike && d.on ? d.now - d.strike.t : Infinity;
    for (let j = 0; j < 6; j++) {
      const ring = age >= 0 && age < 40 ? Math.exp(-age / (7 + j * 1.5)) : 0;
      for (let i = 0; i < cols; i++) { const sway = Math.sin(Math.PI * (i + 0.5) / cols), r = 1.6 + 2.5 * ring * sway * (0.7 + 0.3 * Math.sin(d.now * (3 + j) + i * 0.9)); (ring > 0.12 ? b : a).dot((i + 0.5) * P, (j + 0.5) / 6 * h, r); }
    }
    fill(g, INK, a, b);
  },
};
const loud = (n, t) => { if (!n.env || t < n.t || t > n.t + n.env.len) return 0; return clamp(1 + Math.log10(Math.max(1e-6, n.env.at(t - n.t))) / 3) * Math.min(1, 0.6 + n.level * 4); };
function melody(c, z, d, past, ahead) {
  grid(c, z, (cols, rows, put) => {
    const span = past + ahead, from = d.now - past, list = d.notes.filter((n) => n.kind !== 'pulse' && n.t + (n.env?.len ?? 2) > from && n.t < d.now + ahead), [lo, hi] = bounds(list.map((n) => n.m));
    for (const n of list) {
      const j = Math.round((1 - (n.m - lo) / (hi - lo)) * (rows - 1)), i0 = Math.round((n.t - from) / span * cols), long = ahead ? cols : Math.max(2, Math.round(1.4 / span * cols));
      for (let i = i0; i < i0 + long; i++) {
        const t = from + (i / cols) * span; if (!ahead && t > d.now) break;
        const l = n.env ? loud(n, Math.max(t, n.t + 0.02)) : 1 - (i - i0) / long;
        put(i, j, n.t > d.now ? 0.3 * l : Math.max(i === i0 ? 1 : 0.15, l), d.on && n.t <= d.now && loud(n, d.now) > 0.25);
      }
    }
    if (ahead && d.on) { const i = Math.round(past / span * cols); for (let j = 0; j < rows; j++) put(i, j, 0.28, false); }
  });
}

/** The curve a line follows, out of one port and into another: [x1, y1, cx1, cy1, cx2, cy2, x2, y2]. */
export function curve([x1, y1], [x2, y2]) {
  const k = x2 > x1 ? Math.max(40, (x2 - x1) * 0.5) : Math.min(150, 70 + (x1 - x2) * 0.25);
  return [x1, y1, x1 + k, y1, x2 - k, y2, x2, y2];
}
/** Evenly spaced dots along a curve. */
export function along([x1, y1, a, b, c, d, x2, y2], gap = 9) {
  const pts = [], N = 80; let px = x1, py = y1, len = 0; const marks = [[0, x1, y1]];
  for (let i = 1; i <= N; i++) { const u = i / N, q = 1 - u, x = q ** 3 * x1 + 3 * q * q * u * a + 3 * q * u * u * c + u ** 3 * x2, y = q ** 3 * y1 + 3 * q * q * u * b + 3 * q * u * u * d + u ** 3 * y2; len += Math.hypot(x - px, y - py); marks.push([len, x, y]); px = x; py = y; }
  const n = Math.max(2, Math.round(len / gap));
  for (let i = 0, k = 0; i <= n; i++) { const at = len * i / n; while (k < N - 1 && marks[k + 1][0] < at) k++; const [l0, ax, ay] = marks[k], [l1, bx, by] = marks[k + 1], f = l1 > l0 ? (at - l0) / (l1 - l0) : 0; pts.push([ax + (bx - ax) * f, ay + (by - ay) * f]); }
  return pts;
}

/** How long an idea takes to travel a line, in seconds. It sets off early, so it arrives as you hear it. */
export const TRIP = 1;
const WIDTH = { phrase: 1.3, chord: 9, key: 4 };
/**
 * The lines. Notes and chords run along them in yellow; slow ideas (weather, tension, intensity)
 * swell in the line's own colour. Each line: { pts, idea, live, control, chosen }.
 */
export function drawLines(c, view, lines, d) {
  const [g] = size(c); g.translate(view.x, view.y); g.scale(view.k, view.k);
  const a = pen(), b = pen(), far = pen(), hot = pen();
  const when = { phrase: d.notes.filter((n) => n.kind !== 'pulse').map((n) => n.t), chord: d.chords.map((x) => x.t), key: d.phrases.map((p) => p.t) };
  for (const l of lines) {
    const n = l.pts.length - 1, r = l.control ? 1.1 : 1.6, trips = d.on && l.live ? (when[l.idea] ?? []).map((t) => 1 - (t - d.now) / TRIP).filter((p) => p > -0.15 && p < 1.3) : [];
    const slow = d.on && l.live && !when[l.idea] ? 0.25 + 0.75 * (d.levels[l.idea] ?? 0) : 0;
    l.pts.forEach(([x, y], i) => {
      let z = 0; for (const p of trips) z = Math.max(z, Math.exp(-((i - p * n) ** 2) / WIDTH[l.idea]));
      if (z > 0.2) { b.dot(x, y, r + 2.7 * z); return; }
      const s = slow * Math.max(0, Math.sin(i * 0.42 - d.now * 2.4)) ** 2;
      (l.chosen ? hot : l.live ? a : far).dot(x, y, l.chosen ? 2.4 : (l.live ? r : 1) + 1.7 * s);
    });
  }
  g.fillStyle = '#56635a'; g.fill(far.p); g.fillStyle = FG; g.fill(hot.p); fill(g, INK, a, b);
}
