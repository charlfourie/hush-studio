// Hush Studio: the map on the page. Modules and patch rules are in modules.mjs, the game loader
// in patch.mjs; this file draws the map, plays it through Hush Engine and keeps the patch.
import { create, VERSION as ENGINE, definePlace, modulationPath, NOTE_NAMES } from 'hush-engine';
import { drone } from 'hush-drone';
import * as M from './modules.mjs';
import { options as patchOptions, link } from './patch.mjs';
import { preview } from './preview.mjs';
import * as D from './draw.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'hush-studio:rack';
const FRAMED = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
const GRID = 20;

let rack, hush = null, unlink = null, undo = [], lastSnap = '', saveT = 0, placeT = 0;
let view = { x: 40, y: 40, k: 1 };
let sel = new Set(), selEdge = null;      // selected nodes, or one selected line (its input ref)
let act = null;                            // what the pointer is doing
let formSections = null;

// ---------- keeping the patch ----------
function boot(data) {
  try { rack = M.open(data?.rack ?? JSON.parse(localStorage.getItem(KEY))); } catch (e) { rack = settle(M.example()); }
  if (data?.view) view = data.view;
  window.claude?.hot?.snapshot?.(() => ({ rack, view }));
  lastSnap = JSON.stringify(rack);
  // a map still laid out the old way, untouched, gets the clearer layout
  if (M.sameSpots(rack.nodes, M.OLD_LAYOUT)) rack.nodes = M.defaultNodes();
  $('ver').textContent = `Studio ${M.STUDIO_VERSION}, Hush Engine ${ENGINE}`;
  bind();
  build();
  if (!data?.view) requestAnimationFrame(fit);
}
// a new map is laid out for the screen it starts on
function settle(r) { if ($('map').clientWidth < 700) r.nodes = structuredClone(M.NARROW); return r; }
function keep() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(rack)); } catch (e) { /* private mode */ } }, 300);
}
function remember() {
  const s = JSON.stringify(rack);
  if (s === lastSnap) return;
  undo.push(lastSnap); if (undo.length > 60) undo.shift();
  lastSnap = s; $('undo').disabled = false; keep();
}
function undoOnce() {
  if (!undo.length) return;
  lastSnap = undo.pop(); rack = M.open(JSON.parse(lastSnap));
  $('undo').disabled = !undo.length;
  sel = new Set([...sel].filter((id) => rack.nodes[id])); selEdge = null;
  keep(); syncEngine(true); build(); say('Undone.');
}

// ---------- the view: pan and zoom ----------
const MIN = 0.35, MAX = 2;
function extent() {
  const ids = Object.keys(rack.nodes).filter((id) => $(`n-${id}`)); if (!ids.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids) { const el = $(`n-${id}`), n = rack.nodes[id]; x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + el.offsetWidth); y1 = Math.max(y1, n.y + el.offsetHeight); }
  return { x0, y0, x1, y1 };
}
function applyView() {
  // the nodes can't be lost: some of them always stay in sight
  const b = extent(), r = $('map'), M0 = 60;
  if (b) {
    view.x = Math.min(r.clientWidth - M0 - b.x0 * view.k, Math.max(M0 - b.x1 * view.k, view.x));
    view.y = Math.min(r.clientHeight - M0 - b.y0 * view.k, Math.max(M0 - b.y1 * view.k, view.y));
  }
  const step = GRID * 2 * view.k;
  r.style.backgroundSize = `${step}px ${step}px`; r.style.backgroundPosition = `${view.x - step / 2}px ${view.y - step / 2}px`;
  $('zoomAt').textContent = `${Math.round(view.k * 100)}%`; $('zout').disabled = view.k <= MIN; $('zin').disabled = view.k >= MAX;
  $('cut').style.transform = `scale(${1 / view.k})`;
  $('world').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
  repaint();
}
function zoomAt(k, cx, cy) {
  k = Math.min(MAX, Math.max(MIN, k));
  view.x = cx - (cx - view.x) * (k / view.k); view.y = cy - (cy - view.y) * (k / view.k); view.k = k;
  applyView();
}
function fit() {
  const b = extent(); if (!b) { view = { x: 40, y: 60, k: 1 }; applyView(); return; }
  const { x0, y0, x1, y1 } = b, r = $('map').getBoundingClientRect(), pad = r.width < 700 ? 16 : 24;
  const k = Math.min(1.25, Math.max(MIN, Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad) / (y1 - y0))));
  view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: (r.height - (y1 - y0) * k) / 2 - y0 * k };
  applyView(); drawLines();
}
// a big change in the map's size (a phone turning, a window snapping) fits the map again
let lastW = 0;
new ResizeObserver(([e]) => { const w = e.contentRect.width; if (lastW && Math.abs(w - lastW) / lastW > 0.2) fit(); else drawLines(); lastW = w; }).observe($('map'));
const toWorld = (cx, cy) => { const r = $('map').getBoundingClientRect(); return [(cx - r.left - view.x) / view.k, (cy - r.top - view.y) / view.k]; };

// ---------- nodes ----------
const valueOf = (ref) => (M.knobOf(ref).scope === 'rack' ? rack.rack : rack.places[rack.place].v)[ref];
function portHTML(m, j, kind) {
  const ref = `${m.id}.${j.id}`, label = kind === 'out' ? j.idea : j.label;
  const takes = kind === 'in' ? `, takes ${j.accepts.join(' or ')}` : '';
  return `<button class="port ${kind}" id="p-${ref}" data-ref="${ref}" data-kind="${kind}" aria-label="${esc(m.name)} ${esc(label)} ${kind === 'in' ? 'input' : 'output'}${esc(takes)}"><span class="h"></span>${esc(label)}</button>`;
}
const art = (id) => `<canvas class="art" id="a-${id}" aria-hidden="true"></canvas>`;
const progress = (id, label) => `<div class="cl"><span>${label}</span><i id="c-${id}"></i><em id="c-${id}n"></em></div>`;
const BODY = {
  key: art('key'), harmony: art('harmony'), phrase: art('phrase'), weather: art('weather'), voices: '', guitar: '',
  clock: '<div class="clk"><b id="c-pos">–.–.–</b><span id="c-time">0:00</span></div><div class="leds" id="c-leds"></div>'
    + progress('ph', 'Phrase') + progress('ch', 'Chord') + progress('nt', 'Note')
    + '<canvas class="art" id="a-clock" role="img" aria-label="Each melody note as it rings, with what comes next on the right"></canvas>',
  game: '<div class="cues">' + ['discover', 'reward', 'danger', 'secret'].map((c) => `<button data-cue="${c}">${c}</button>`).join('') + '</div>',
};
function nodeHTML(m) {
  const n = rack.nodes[m.id];
  return `<div class="node${sel.has(m.id) ? ' sel' : ''}" id="n-${m.id}" data-node="${m.id}" style="left:${n.x}px;top:${n.y}px" tabindex="0" role="group" aria-label="${esc(m.name)}">
    <div class="top"><h3>${esc(m.name)}</h3><span>${m.does}</span><i class="grip" aria-hidden="true"></i></div><div class="s" id="s-${m.id}"></div>
    ${BODY[m.id]}
    <div class="ports"><div>${m.ins.map((j) => portHTML(m, j, 'in')).join('')}</div><div>${m.outs.map((j) => portHTML(m, j, 'out')).join('')}</div>${m.id === 'voices' || m.id === 'guitar' ? art(m.id) : ''}</div>
  </div>`;
}
function build() {
  $('nodes').innerHTML = M.MODULES.filter((m) => rack.nodes[m.id]).map(nodeHTML).join('');
  $('name').value = rack.name; $('seed').value = rack.seed;
  applyView(); drawTabs(); drawPorts(); drawLines(); drawScreens(); drawInspector(); drawPills(); drawStatus(); drawMenu(); if (!clockRAF) drawClock();
}
function drawPorts() {
  const live = M.liveOutputs(rack.cables), into = new Set(rack.cables.map((c) => c.to)), from = new Set(rack.cables.map((c) => c.from));
  document.querySelectorAll('.port').forEach((p) => {
    const r = p.dataset.ref;
    p.classList.toggle('on', p.dataset.kind === 'out' ? from.has(r) && live.has(r) : into.has(r));
  });
}

// ---------- lines ----------
function handle(ref) {
  const h = $(`p-${ref}`)?.querySelector('.h'); if (!h) return null;
  const b = h.getBoundingClientRect();
  return toWorld(b.left + b.width / 2, b.top + b.height / 2);
}
// Each line's dots are worked out once, when something moves, and drawn on the canvas behind the nodes.
let lines = [], overEdge = null;
function drawLines() {
  const live = M.liveOutputs(rack.cables); let hits = '';
  lines = [];
  for (const c of rack.cables) {
    const a = handle(c.from), b = handle(c.to); if (!a || !b) continue;
    const idea = M.jackOf(c.from).out.idea, q = D.curve(a, b);
    lines.push({ to: c.to, pts: D.along(q), idea, live: live.has(c.from), control: !M.IDEAS[idea].music || !!M.jackOf(c.to).in.mod, chosen: (selEdge ?? overEdge) === c.to });
    hits += `<path class="hit" d="M${q[0]} ${q[1]}C${q.slice(2).join(' ')}" data-edge="${c.to}"/>`;
  }
  if (act?.type === 'wire') {
    const a = handle(act.anchor);
    if (a) lines.push({ pts: D.along(act.kind === 'out' ? D.curve(a, [act.x, act.y]) : D.curve([act.x, act.y], a)), idea: act.idea, live: true, chosen: true });
  }
  const cut = $('cut'), picked = selEdge && lines.find((l) => l.to === selEdge);
  cut.hidden = !picked || !!act;
  if (picked) { const [x, y] = inTheOpen(picked.pts); cut.style.left = `${x}px`; cut.style.top = `${y}px`; }
  if ($('lines').dataset.d !== hits) { $('lines').innerHTML = hits; $('lines').dataset.d = hits; }
  repaint();
}

// the point nearest a line's middle that no node covers
function inTheOpen(pts) {
  const boxes = Object.keys(rack.nodes).map((id) => { const el = $(`n-${id}`), n = rack.nodes[id]; return [n.x - 8, n.y - 8, n.x + el.offsetWidth + 8, n.y + el.offsetHeight + 8]; });
  const mid = pts.length >> 1, clear = ([x, y]) => !boxes.some((b) => x > b[0] && x < b[2] && y > b[1] && y < b[3]);
  for (let i = 0; i <= mid; i++) for (const p of [pts[mid - i], pts[mid + i]]) if (p && clear(p)) return p;
  return pts[mid];
}

// ---------- drawing: the music around now, in dots ----------
const STILL = matchMedia('(prefers-reduced-motion: reduce)');
let first = null, firstKey = '', sky = [], painting = 0, frameNo = 0;
// before Play, the map shows how this place will open
function opening() {
  const patch = M.compile(rack), key = JSON.stringify([patch.options, patch.intensity]);
  if (key !== firstKey) {
    firstKey = key;
    try { first = preview(patch); first.notes.forEach((n) => { n.env = envelope(n); }); } catch (e) { first = { chords: [], notes: [], weather: [] }; }
  }
  return first;
}
// what you hear now is a little behind what the engine has already handed over
const heardNow = () => { const c = hush?.context; return c ? c.currentTime - (c.outputLatency || 0) : 0; };
function music() {
  const v = rack.places[rack.place].v, heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables), on = !!hush?.playing;
  const from = on ? { ...clockMarks, weather: sky } : opening(), now = on ? heardNow() : 60, h = on ? latest(clockMarks.keys, now) : null;
  const place = definePlace('x', { root: v['key.root'], mode: v['key.mode'] }), s = on ? hush.state : null;
  const level = (c) => Math.max(0, Math.min(1, c));
  return {
    on, now, heard, chords: live.has('harmony.chord') ? from.chords : [], notes: live.has('phrase.phrase') ? from.notes : [], phrases: on ? clockMarks.phrases : [], weather: from.weather,
    root: h ? h.key.root : place.root, scale: new Set(h ? h.key.scale : place.scale.map((x) => (Math.round(x) + place.root) % 12)), tones: new Set(live.has('harmony.chord') && h ? h.chord.tones : []),
    strike: heard.has('guitar.chord') ? lastStrike : null,
    levels: s ? { weather: level((s.weather + 1) / 2), tension: level(s.tension ?? s.intensity), intensity: level(s.intensity) } : {},
  };
}
function paint(all = true) {
  const d = music();
  D.drawLines($('wires'), view, lines, STILL.matches ? { ...d, on: false } : d);
  if (!all) return;
  for (const id of Object.keys(D.PICTURES)) { const c = $(`a-${id}`); if (c) D.PICTURES[id](c, view.k, id === 'clock' && !d.on ? { ...d, notes: [], now: 0 } : d); }
}
function frame() { painting = 0; if (!rack) return; paint(!hush?.playing || STILL.matches || frameNo++ % 2 === 0); if (hush?.playing) painting = requestAnimationFrame(frame); }
function repaint() { if (!painting) painting = requestAnimationFrame(frame); }

// ---------- pointer: drag nodes, pan, marquee, connect ----------
const pointers = new Map();
function bind() {
  const map = $('map');
  map.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.cut')) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { if (act?.type === 'wire') finishWire(null, null); act?.el?.remove(); act = { type: 'pinch', d: dist(), k: view.k }; return; }
    const port = e.target.closest('.port') ?? (e.pointerType === 'touch' ? nearPort(e.clientX, e.clientY) : null), node = e.target.closest('.node'), edge = e.target.closest('.hit');
    if (e.target.closest('[data-cue]')) return;
    e.preventDefault(); closeMenu();
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (act?.type === 'wire' && act.armed) { finishWire(port, node); return; }
    if (port) return startWire(port, wx, wy, e);
    if (edge) { sel.clear(); selEdge = edge.dataset.edge; refreshSel(); drawLines(); drawInspector(); return; }
    if (node) {
      const id = node.dataset.node;
      if (e.shiftKey || e.metaKey || e.ctrlKey) { sel.has(id) ? sel.delete(id) : sel.add(id); }
      else if (!sel.has(id)) { sel = new Set([id]); }
      selEdge = null; refreshSel(); drawInspector(); drawLines();
      const ids = sel.has(id) ? [...sel] : [id];
      act = { type: 'drag', ids, x0: wx, y0: wy, start: Object.fromEntries(ids.map((i) => [i, { ...rack.nodes[i] }])), moved: false };
      map.setPointerCapture(e.pointerId);
      return;
    }
    if (e.shiftKey) { act = { type: 'box', x0: wx, y0: wy, el: Object.assign(document.createElement('div'), { className: 'marquee' }) }; $('world').append(act.el); }
    else { act = { type: 'pan', cx: e.clientX, cy: e.clientY, vx: view.x, vy: view.y, moved: false }; map.classList.add('panning'); }
    map.setPointerCapture(e.pointerId);
  });
  map.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (!act) return;
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    if (act.type === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()], r = map.getBoundingClientRect();
      zoomAt(act.k * dist() / act.d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); learn('zoom'); return;
    }
    if (act.type === 'pan') { view.x = act.vx + e.clientX - act.cx; view.y = act.vy + e.clientY - act.cy; if (Math.hypot(e.clientX - act.cx, e.clientY - act.cy) > 3) { act.moved = true; learn('look'); } applyView(); return; }
    if (act.type === 'drag') {
      const dx = wx - act.x0, dy = wy - act.y0; if (Math.hypot(dx, dy) > 3) act.moved = true;
      if (!act.moved) return;
      for (const id of act.ids) {
        const s = act.start[id], n = rack.nodes[id];
        n.x = Math.round((s.x + dx) / GRID) * GRID; n.y = Math.round((s.y + dy) / GRID) * GRID;
        const el = $(`n-${id}`); el.style.left = `${n.x}px`; el.style.top = `${n.y}px`; el.classList.add('dragging');
      }
      drawLines(); return;
    }
    if (act.type === 'box') {
      const x = Math.min(wx, act.x0), y = Math.min(wy, act.y0), w = Math.abs(wx - act.x0), h = Math.abs(wy - act.y0);
      Object.assign(act.el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
      sel = new Set(Object.keys(rack.nodes).filter((id) => { const n = rack.nodes[id], el = $(`n-${id}`); return n.x < x + w && n.x + el.offsetWidth > x && n.y < y + h && n.y + el.offsetHeight > y; }));
      refreshSel(); return;
    }
    if (act.type === 'wire') {
      act.x = wx; act.y = wy; if (!act.armed && Math.hypot(e.clientX - act.cx, e.clientY - act.cy) > 5) act.moved = true;
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.node');
      document.querySelectorAll('.node.target').forEach((n) => n.classList.remove('target'));
      if (over && targetIn(over)) over.classList.add('target');
      drawLines();
    }
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (!act) return;
    if (act.type === 'pinch') { if (pointers.size < 2) act = null; return; }
    if (act.type === 'pan') { $('map').classList.remove('panning'); if (!act.moved && (sel.size || selEdge)) { sel.clear(); selEdge = null; refreshSel(); drawLines(); drawInspector(); } act = null; return; }
    if (act.type === 'drag') { document.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging')); if (act.moved) { remember(); learn('move'); } act = null; drawLines(); return; }
    if (act.type === 'box') { act.el.remove(); act = null; drawInspector(); return; }
    if (act.type === 'wire') {
      if (!act.moved) { act.armed = true; say('Now press a lit node, or anywhere else to stop.'); return; }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      finishWire(el?.closest('.port'), el?.closest('.node'));
    }
  };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
  map.addEventListener('wheel', (e) => {
    // one rule for every mouse and trackpad: scrolling zooms where you point, dragging moves
    e.preventDefault(); const r = map.getBoundingClientRect();
    const d = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1)));
    if (d) { zoomAt(view.k * Math.exp(-d * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top); learn('zoom'); }
  }, { passive: false });
  map.addEventListener('click', (e) => {
    const cue = e.target.closest('[data-cue]');
    if (cue) { if (hush?.playing) { hush.cue(cue.dataset.cue); cue.classList.add('flash'); setTimeout(() => cue.classList.remove('flash'), 900); say(`Cue: ${cue.dataset.cue}, on the next beat, over the chord.`); } else say('Press Play to hear cues.'); }
  });
  map.addEventListener('dblclick', (e) => { if (!e.target.closest('.node,.cut,.hit')) fit(); });
  $('zin').onclick = () => { const r = $('map').getBoundingClientRect(); zoomAt(view.k * 1.2, r.width / 2, r.height / 2); learn('zoom'); };
  $('zout').onclick = () => { const r = $('map').getBoundingClientRect(); zoomAt(view.k / 1.2, r.width / 2, r.height / 2); learn('zoom'); };
  $('zfit').onclick = fit;
  $('tidy').onclick = tidy;
  $('cut').onclick = () => { if (selEdge) removeEdge(selEdge); };
  // pointing at something says what it is, and a dot shows where it can go
  map.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch' && !act) point(e.target); });
  map.addEventListener('pointerleave', () => { if (!act) point(null); });
  $('tipsOff').onclick = () => { TIPS.forEach(([id]) => learnt.add(id)); saveTips(); };
  $('tipsOn').onclick = () => { learnt.clear(); saveTips(); };
  drawTips();
  addEventListener('pointerdown', (e) => { if (!e.target.closest('.addwrap')) closeMenu(); });
  $('addBtn').onclick = () => { const m = $('menu'); m.hidden = !m.hidden; $('addBtn').setAttribute('aria-expanded', !m.hidden); };
  $('menu').onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) addNode(b.dataset.add); };
  addEventListener('keydown', keys);
  bindChrome();
}
// a fingertip is bigger than a dot: take the nearest one under it
function nearPort(x, y) {
  let best = null, d = 20;
  document.querySelectorAll('.port').forEach((p) => { const b = p.querySelector('.h').getBoundingClientRect(), q = Math.hypot(b.left + b.width / 2 - x, b.top + b.height / 2 - y); if (q < d) { d = q; best = p; } });
  return best;
}
function tidy() {
  const at = $('map').clientWidth < 700 ? M.NARROW : M.LAYOUT;
  for (const id of Object.keys(rack.nodes)) rack.nodes[id] = { ...at[id] };
  remember(); build(); fit(); say('Tidied. Undo puts the nodes back where they were.');
}

// ---------- what you're pointing at, and the first few things to try ----------
let pointed = '';
const CARRIES = { key: 'the key', chord: 'the chords', phrase: 'the melody', weather: 'the weather', tension: 'the tension', intensity: 'the intensity' };
function point(el) {
  const port = el?.closest('.port'), node = el?.closest('.node'), edge = el?.closest('.hit')?.dataset.edge ?? null;
  document.querySelectorAll('.port.ok').forEach((p) => p.classList.remove('ok'));
  pointed = '';
  if (port) {
    const { ref, kind } = port.dataset, used = rack.cables.some((c) => c.to === ref), j = M.jackOf(ref);
    if (kind === 'out' || !used) document.querySelectorAll('.port').forEach((p) => p.classList.toggle('ok', joins(ref, kind, p.dataset.ref, p.dataset.kind)));
    pointed = kind === 'out' ? `Drag to a lit dot to send ${CARRIES[j.out.idea]} there` : used ? 'Drag away to unplug this line' : `Drag to a lit dot to plug in ${j.in.accepts.join(' or ')}`;
  } else if (node) pointed = `${M.MODULE[node.dataset.node].name}. ${M.MODULE[node.dataset.node].about.split('. ')[0].replace(/\.$/, '')}.`;
  else if (edge) pointed = 'Click to choose this line';
  if (edge !== overEdge) { overEdge = edge; drawLines(); }
  drawPills();
}
const TOUCH = matchMedia('(pointer: coarse)').matches;
const TIPS = [['move', 'Drag a node to move it'], ['connect', 'Drag from dot to dot to connect'], ['zoom', TOUCH ? 'Pinch to zoom' : 'Scroll or pinch to zoom'], ['look', 'Drag empty space to look around']];
const TIPS_KEY = 'hush-studio:tips';
const learnt = new Set((() => { try { return JSON.parse(localStorage.getItem(TIPS_KEY)) ?? []; } catch (e) { return []; } })());
function learn(id) { if (!learnt.has(id)) { learnt.add(id); saveTips(); } }
function saveTips() { try { localStorage.setItem(TIPS_KEY, JSON.stringify([...learnt])); } catch (e) { /* private mode */ } drawTips(); drawPills(); }
function drawTips() {
  $('tips').hidden = TIPS.every(([id]) => learnt.has(id));
  $('tipList').innerHTML = TIPS.map(([id, t]) => `<li class="${learnt.has(id) ? 'done' : ''}">${t}</li>`).join('');
}
const dist = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
function refreshSel() { document.querySelectorAll('.node').forEach((n) => n.classList.toggle('sel', sel.has(n.dataset.node))); }

function compatible(ref, kind) {
  if (!act || act.type !== 'wire' || ref === act.anchor) return false;
  return joins(act.anchor, act.kind, ref, kind);
}
const joins = (a, aKind, b, bKind) => aKind !== bKind && (aKind === 'out' ? M.fits(a, b) : M.fits(b, a));
function targetIn(nodeEl) {
  // dropping on a node picks its first input that fits, free ones first
  const ports = [...nodeEl.querySelectorAll('.port')].filter((p) => compatible(p.dataset.ref, p.dataset.kind));
  return ports.find((p) => !rack.cables.some((c) => c.to === p.dataset.ref)) ?? ports[0] ?? null;
}
function startWire(port, wx, wy, e) {
  const ref = port.dataset.ref, kind = port.dataset.kind;
  const plugged = kind === 'in' && rack.cables.find((c) => c.to === ref);
  if (plugged) {
    rack.cables = rack.cables.filter((c) => c !== plugged);
    act = { type: 'wire', anchor: plugged.from, kind: 'out', idea: M.jackOf(plugged.from).out.idea, x: wx, y: wy, cx: e.clientX, cy: e.clientY, lifted: true };
    changed(false); say('Line lifted. Drop it on another node, or anywhere else to remove it.');
  } else {
    const j = M.jackOf(ref);
    act = { type: 'wire', anchor: ref, kind, idea: kind === 'out' ? j.out.idea : j.in.accepts[0], x: wx, y: wy, cx: e.clientX, cy: e.clientY };
    say(kind === 'out' ? 'Drop it on any lit node.' : 'Drop it on a lit node to plug it in.');
  }
  pointed = ''; overEdge = null; $('map').classList.add('connecting');
  document.querySelectorAll('.port').forEach((p) => { p.classList.toggle('ok', compatible(p.dataset.ref, p.dataset.kind)); p.classList.toggle('anchor', p.dataset.ref === act.anchor); });
  document.querySelectorAll('.node').forEach((n) => { n.classList.toggle('takes', !!n.querySelector('.port.ok')); n.classList.toggle('from', !!n.querySelector('.port.anchor')); });
  $('map').setPointerCapture(e.pointerId);
  drawLines();
}
function finishWire(port, node) {
  const target = port && compatible(port.dataset.ref, port.dataset.kind) ? port : node ? targetIn(node) : null;
  const was = act; act = null;
  $('map').classList.remove('connecting');
  document.querySelectorAll('.port.ok,.port.anchor,.node').forEach((p) => p.classList.remove('ok', 'anchor', 'target', 'takes', 'from'));
  if (target) {
    const from = was.kind === 'out' ? was.anchor : target.dataset.ref, to = was.kind === 'out' ? target.dataset.ref : was.anchor;
    rack.cables = rack.cables.filter((c) => c.to !== to).concat({ from, to });
    learn('connect'); changed(); say(`${M.MODULE[to.split('.')[0]].name} now hears ${M.jackOf(from).out.idea}.`);
  } else {
    if (was.lifted) { changed(); say('Line removed.'); } else { say(''); drawLines(); }
  }
}
function keys(e) {
  if (e.target.closest('input,textarea,select')) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undoOnce(); return; }
  if (e.key === 'Escape') { if (act?.type === 'wire') finishWire(null, null); sel.clear(); selEdge = null; refreshSel(); drawLines(); drawInspector(); closeMenu(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (selEdge) { removeEdge(selEdge); e.preventDefault(); }
    else if (sel.size) { removeNodes([...sel]); e.preventDefault(); }
    return;
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (arrows && sel.size) {
    e.preventDefault();
    for (const id of sel) { rack.nodes[id].x += arrows[0] * GRID; rack.nodes[id].y += arrows[1] * GRID; const el = $(`n-${id}`); el.style.left = `${rack.nodes[id].x}px`; el.style.top = `${rack.nodes[id].y}px`; }
    drawLines(); remember();
  }
  if (e.key === 'Enter' && document.activeElement?.classList.contains('node')) { sel = new Set([document.activeElement.dataset.node]); refreshSel(); drawInspector(); }
}

// ---------- adding and removing ----------
function drawMenu() {
  const missing = M.MODULES.filter((m) => !rack.nodes[m.id]);
  $('menu').innerHTML = missing.length
    ? missing.map((m) => `<button data-add="${m.id}">${esc(m.name)}<small>${esc(m.about)}</small></button>`).join('')
    : '<p>Every node is on the map. Each idea has one source, so a node appears once.</p>';
}
function closeMenu() { $('menu').hidden = true; $('addBtn').setAttribute('aria-expanded', 'false'); }
function addNode(id) {
  const r = $('map').getBoundingClientRect(), [wx, wy] = toWorld(r.left + r.width / 2 - 114 * view.k, r.top + r.height / 2 - 60 * view.k);
  rack.nodes[id] = { x: Math.round(wx / GRID) * GRID, y: Math.round(wy / GRID) * GRID };
  sel = new Set([id]); selEdge = null; closeMenu();
  remember(); syncEngine(true); build(); say(`${M.MODULE[id].name} added. ${M.MODULE[id].ins.length || M.MODULE[id].outs.length ? 'Drag from a dot on its edge to connect it.' : 'It works by itself.'}`);
}
function removeNodes(ids) {
  for (const id of ids) delete rack.nodes[id];
  rack.cables = rack.cables.filter((c) => !ids.includes(c.from.split('.')[0]) && !ids.includes(c.to.split('.')[0]));
  sel.clear(); selEdge = null;
  remember(); syncEngine(true); build();
  say(`${ids.length > 1 ? `${ids.length} nodes` : M.MODULE[ids[0]].name} removed. Undo brings ${ids.length > 1 ? 'them' : 'it'} back.`);
}
function removeEdge(to) {
  rack.cables = rack.cables.filter((c) => c.to !== to); selEdge = null; changed(); say('Line removed.');
}

// ---------- changes reach the music ----------
function changed(commit = true) {
  if (commit) remember();
  drawPorts(); drawLines(); drawScreens(); drawInspector(); drawPills();
  if (hush) { hush.setMix(M.mixOf(rack, rack.cables)); relink(); }
}
function relink() { unlink?.(); unlink = hush ? link(hush, M.compile(rack)) : null; }
// The Drone is a plug-in: adding or removing it needs a new engine.
function syncEngine(structural) {
  if (!hush) return;
  const want = !!rack.nodes.guitar, has = hush.plugins.some((p) => p.id === 'guitar');
  if (structural && want !== has) { rebuildEngine(); return; }
  hush.setMix(M.mixOf(rack, rack.cables)); relink();
}
function setKnob(ref, value, commit) {
  const k = M.knobOf(ref);
  if (!k.options) value = +(Math.min(k.max, Math.max(k.min, Math.round(value / k.step) * k.step))).toFixed(3);
  const where = k.scope === 'rack' ? rack.rack : rack.places[rack.place].v;
  if (where[ref] !== value) {
    where[ref] = value; keep();
    if (hush) {
      if (k.scope === 'rack') {
        if (ref === 'game.intensity') hush.setIntensity(value);
        else if (ref === 'game.volume') hush.setVolume(value);
        else if (ref === 'guitar.depth') relink();
        else hush.setMix(M.mixOf(rack, rack.cables));
      } else {
        clearTimeout(placeT);
        placeT = setTimeout(() => hush?.addPlace(rack.place, M.placeOf(rack.places[rack.place], !!rack.nodes.guitar)), 120);
      }
    }
    drawScreens(); drawStatus();
  }
  if (commit) remember();
}

// ---------- the inspector ----------
const placeName = () => rack.places[rack.place].name;
// a slider, as a row of dots; choices from a list go in the sentence instead
function dial(ref) {
  const m = M.MODULE[ref.split('.')[0]], k = M.knobOf(ref), v = valueOf(ref);
  return `<label class="ctl"><span>${esc(k.label)}</span><b id="o-${ref}">${shown(k, v)}</b><input type="range" data-set="${ref}" min="${k.min}" max="${k.max}" step="${k.step}" value="${v}" style="--p:${((v - k.min) / (k.max - k.min)) * 100}%" aria-label="${esc(m.name)} ${esc(k.label)}"></label>`;
}
const shown = (k, v) => (k.zero && v === k.min ? k.zero : k.max > 1 ? `${Math.round(v)}${k.unit ? ` ${k.unit}` : ''}` : `${Math.round(v * 100)}%`);
const WORDS = {
  'harmony.form': { journey: 'go on a journey', moments: 'stay in the moment' }, 'harmony.theme': { 0: 'no returning theme', 1: 'a returning theme' },
  'phrase.motif': { 0: 'freely', 1: 'from one small motif' }, 'key.mode': { majpenta: 'major pentatonic', minpenta: 'minor pentatonic' }, 'voices.style': { chime: 'gamelan', felt: 'felt piano', vibes: 'vibraphone' },
};
function choose(ref) {
  const k = M.knobOf(ref), now = valueOf(ref), word = (x, l) => WORDS[ref]?.[x] ?? (ref === 'key.root' ? l : l.toLowerCase());
  return `<select data-set="${ref}" aria-label="${esc(k.label)}">${k.options.map(([x, l]) => `<option value='${esc(JSON.stringify(x))}'${x === now ? ' selected' : ''}>${esc(word(x, l))}</option>`).join('')}</select>`;
}
const SAY = {
  key: () => `Play in ${choose('key.root')} ${choose('key.mode')}, in ${choose('key.meter')} time`,
  harmony: () => `Write ${choose('harmony.harmony')} chords that ${choose('harmony.form')}, with ${choose('harmony.theme')}`,
  phrase: () => `Write melodies ${choose('phrase.motif')}`,
  weather: () => 'Light, distance and wind slowly drift',
  voices: () => `Play ${choose('voices.style')} in a ${choose('voices.room')}`,
  guitar: () => 'Six loud strings play every chord',
  game: () => 'Stand in for your game, and hear it follow',
  clock: () => 'The clock shows where the music is',
};
// with nothing chosen: the few settings that change a place the most
function wholePatch() {
  const has = (id) => !!rack.nodes[id], play = has('voices') ? ` plays ${choose('voices.style')} in a ${choose('voices.room')}` : ' plays', dials = ['key.tempo', 'phrase.density', 'weather.bright', 'game.volume'].filter((r) => has(r.split('.')[0]));
  return [`${esc(placeName())}${play}${has('key') ? `, in ${choose('key.root')} ${choose('key.mode')}` : ''}${has('harmony') ? `, with ${choose('harmony.harmony')} chords` : ''}`, dials];
}
function inspect(sentence, dials = [], links = '', about = '') {
  const ins = $('insp');
  ins.classList.toggle('solo', !links);
  ins.innerHTML = `<div><p class="say">${sentence}</p>${about ? `<p class="about">${esc(about)}</p>` : ''}${dials.length ? `<div class="dials">${dials.map(dial).join('')}</div>` : ''}</div>${links ? `<div class="links">${links}</div>` : ''}`;
  fitPicks();
}
// browsers that can't size a list to its choice get it measured
const SIZES = CSS.supports('field-sizing', 'content');
function fitPicks() {
  if (SIZES) return;
  document.querySelectorAll('.say select').forEach((x) => { const t = Object.assign(document.createElement('span'), { textContent: x.selectedOptions[0]?.textContent ?? '' }); t.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'; x.parentElement.append(t); x.style.width = `${t.offsetWidth + 16}px`; t.remove(); });
}
function drawInspector() {
  if (selEdge) {
    const c = rack.cables.find((x) => x.to === selEdge);
    if (!c) { selEdge = null; return drawInspector(); }
    const idea = M.jackOf(c.from).out.idea, a = M.MODULE[c.from.split('.')[0]], b = M.MODULE[c.to.split('.')[0]], mod = M.jackOf(c.to).in.mod, live = M.liveOutputs(rack.cables).has(c.from);
    const carries = { key: 'the key', chord: 'chords', phrase: 'melodies', weather: 'the weather', tension: 'tension', intensity: 'intensity' }[idea];
    return inspect(live ? `This line carries ${carries} from ${esc(a.name)} to ${esc(b.name)}${mod ? `, turning its ${esc(mod)}` : ''}` : `This line is waiting: ${esc(a.name)} needs its own input first`, [], `<button class="btn" data-del-edge="${c.to}">Remove line</button>`);
  }
  if (sel.size > 1) return inspect(`${sel.size} nodes chosen. Drag one and they all move`, [], `<button class="btn" data-del-nodes>Remove all ${sel.size}</button>`);
  if (sel.size === 1) {
    const id = [...sel][0], m = M.MODULE[id], heard = M.liveInputs(rack.cables);
    const ins = m.ins.map((j) => {
      const c = rack.cables.find((x) => x.to === `${id}.${j.id}`);
      if (!c) return '';
      const what = M.jackOf(c.from).out.idea;
      return `<div class="row"><span><b>${esc(cap(j.label))}</b> ${heard.has(c.to) ? `hears ${esc(j.mod ? what : M.MODULE[c.from.split('.')[0]].name)}` : 'is waiting'}</span><button class="x" data-del-edge="${c.to}" aria-label="Remove the ${esc(what)} line">×</button></div>`;
    }).join('');
    const free = m.ins.filter((j) => !rack.cables.some((x) => x.to === `${id}.${j.id}`)).map((j) => esc(j.label));
    const open = free.length ? `<div class="row"><span>${cap(free.join(', ').replace(/, ([^,]*)$/, ' and $1'))} ${free.length > 1 ? 'are' : 'is'} free</span></div>` : '';
    const outs = m.outs.map((j) => {
      const to = rack.cables.filter((x) => x.from === `${id}.${j.id}`);
      return `<div class="row"><span><b>${esc(cap(j.idea))}</b> ${to.length ? `goes to ${[...new Set(to.map((c) => esc(M.MODULE[c.to.split('.')[0]].name)))].join(', ').replace(/, ([^,]*)$/, ' and $1')}` : 'isn’t heard yet'}</span></div>`;
    }).join('');
    return inspect(SAY[id](), m.knobs.filter((k) => !k.options).map((k) => `${id}.${k.id}`), `${ins}${open}${outs}<button class="btn" data-del-nodes>Remove ${esc(m.name)}</button>`, m.about);
  }
  inspect(...wholePatch());
}
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const gameCode = () => `import { create } from 'hush-engine';
import { drone } from 'hush-drone';
import { load } from 'hush-studio';

const patch = await (await fetch('${fileName()}')).json();
const hush = load(create, patch, { plugins: { guitar: drone } });
button.onclick = () => hush.start();
hush.transition('${Object.keys(rack.places).find((x) => x !== rack.place) ?? rack.place}');`;
function bindChrome() {
  const ins = $('insp');
  ins.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range][data-set]'); if (!r) return;
    const k = M.knobOf(r.dataset.set), v = +r.value;
    r.style.setProperty('--p', `${((v - k.min) / (k.max - k.min)) * 100}%`);
    const o = $(`o-${r.dataset.set}`); if (o) o.textContent = shown(k, v);
    setKnob(r.dataset.set, v, false);
  });
  ins.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('input[type=range][data-set]')) remember();
    if (t.matches('select[data-set]')) { setKnob(t.dataset.set, JSON.parse(t.value), true); fitPicks(); }
  });
  ins.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.delEdge) removeEdge(b.dataset.delEdge);
    if ('delNodes' in b.dataset) removeNodes([...sel]);
  });

  $('helpBtn').onclick = () => { $('gameCode').textContent = gameCode(); $('helpDlg').showModal(); };
  $('play').onclick = togglePlay;
  $('undo').onclick = undoOnce;
  $('name').addEventListener('input', () => { rack.name = $('name').value.slice(0, 40) || 'Untitled'; keep(); });
  $('name').addEventListener('change', () => { remember(); drawInspector(); });
  $('seed').addEventListener('change', () => { const n = Math.floor(+$('seed').value); if (!Number.isFinite(n) || n < 0) { $('seed').value = rack.seed; return; } setSeed(n); });
  $('dice').onclick = (e) => { e.preventDefault(); setSeed(Math.floor(Math.random() * 99999)); };

  $('tabs').addEventListener('click', (e) => {
    const x = e.target.closest('.x'), t = e.target.closest('.tab');
    if (x) { e.stopPropagation(); removePlace(x.dataset.del); return; }
    if (!t || t.querySelector('input')) return;
    if (t.classList.contains('add')) return addPlace();
    goTo(t.dataset.place);
  });
  $('tabs').addEventListener('dblclick', (e) => { const t = e.target.closest('.tab[data-place]'); if (t) rename(t.dataset.place); });

  $('exportBtn').onclick = () => { $('exportText').value = JSON.stringify(M.compile(rack), null, 2); $('copied').textContent = ''; $('save').hidden = FRAMED; $('exportDlg').showModal(); };
  $('copy').onclick = async () => { try { await navigator.clipboard.writeText($('exportText').value); $('copied').textContent = 'Copied.'; } catch (e) { $('exportText').select(); $('copied').textContent = 'Select all and copy.'; } };
  $('save').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([$('exportText').value], { type: 'application/json' })); a.download = fileName(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  $('openBtn').onclick = () => { $('openErr').textContent = ''; $('openDlg').showModal(); };
  $('openGo').onclick = () => { try { openRack(M.open(JSON.parse($('openText').value)), 'Patch opened.'); } catch (e) { $('openErr').textContent = e instanceof SyntaxError ? 'That isn’t valid JSON.' : e.message; } };
  $('file').onchange = async () => { const f = $('file').files[0]; if (!f) return; try { openRack(M.open(JSON.parse(await f.text())), `Opened ${f.name}.`); } catch (e) { $('openErr').textContent = `Couldn’t open ${f.name}: ${e.message}`; } $('file').value = ''; };
  $('example').onclick = () => openRack(settle(M.example()), 'The ship example: a hold and a deck.');
  $('blank').onclick = () => { const r = settle(M.blank()); openRack(r, 'An empty map. Start by dragging Key’s output onto Harmony.'); };
  addEventListener('resize', () => drawLines());
  document.fonts?.ready.then(() => drawLines());
}
function openRack(r, how) { rack = r; sel.clear(); selEdge = null; remember(); rebuildEngine(); build(); $('openDlg').close(); fit(); say(how); }
function setSeed(n) { rack.seed = n >>> 0; $('seed').value = rack.seed; remember(); rebuildEngine(); say(`Seed ${rack.seed}: the same patch, played by a different composer.`); }
const fileName = () => `${(rack.name || 'patch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'patch'}.hush.json`;

// ---------- places ----------
function drawTabs() {
  const ids = Object.keys(rack.places);
  $('tabs').innerHTML = ids.map((id) => `<button class="tab" role="tab" data-place="${esc(id)}" aria-selected="${id === rack.place}" title="Double-click to rename">${esc(rack.places[id].name)}${id === rack.place && ids.length > 1 ? `<span class="x" data-del="${esc(id)}" aria-label="Remove place">×</span>` : ''}</button>`).join('')
    + '<button class="tab add" title="A new place, starting from this one" aria-label="Add a place">Add a place</button>';
}
function goTo(id) {
  if (!rack.places[id] || id === rack.place) return;
  rack.place = id; keep(); drawTabs(); drawInspector(); drawScreens(); drawStatus();
  if (hush) { hush.transition(id, { at: 'bar' }); say(`Travelling to ${rack.places[id].name} on the next bar, through the keys between.`); }
}
function addPlace() {
  let i = Object.keys(rack.places).length + 1, id = `place-${i}`; while (rack.places[id]) id = `place-${++i}`;
  rack.places[id] = { name: `Place ${i}`, v: { ...rack.places[rack.place].v } };
  hush?.addPlace(id, M.placeOf(rack.places[id], !!rack.nodes.guitar));
  remember(); goTo(id); rename(id);
}
function removePlace(id) {
  const ids = Object.keys(rack.places); if (ids.length < 2) return;
  const name = rack.places[id].name; delete rack.places[id];
  if (rack.place === id) { rack.place = ids.find((x) => x !== id); hush?.transition(rack.place, { at: 'bar' }); }
  remember(); drawTabs(); drawInspector(); drawScreens(); drawStatus(); say(`Removed ${name}. Undo brings it back.`);
}
function rename(id) {
  const t = document.querySelector(`.tab[data-place="${CSS.escape(id)}"]`); if (!t) return;
  t.innerHTML = `<input value="${esc(rack.places[id].name)}" aria-label="Place name" maxlength="24">`;
  const inp = t.querySelector('input'); inp.focus(); inp.select();
  const done = () => { const v = inp.value.trim(); if (v) rack.places[id].name = v; remember(); drawTabs(); drawStatus(); hush?.addPlace(id, M.placeOf(rack.places[id], !!rack.nodes.guitar)); };
  inp.addEventListener('blur', done, { once: true });
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); inp.blur(); } });
}

// ---------- sound ----------
function makeEngine() {
  const patch = M.compile(rack);
  const opts = patchOptions(patch, { plugins: rack.nodes.guitar ? { guitar: drone } : {}, pluginOptions: { guitar: { gain: 0.45, onPlay: ({ notes, time }) => guitarPlayed(notes, time) } } });
  hush = create({ ...opts, place: rack.place });
  hush.setIntensity(patch.intensity, { ramp: 0 });
  unlink = link(hush, patch);
  clockMarks = { phrases: [], chords: [], notes: [], keys: [], start: null }; sky = []; lastStrike = null;
  hush.on('start', (e) => { clockMarks.start = e.time; clockMarks.phrases = clockMarks.phrases.filter((m) => m.t >= e.time); clockMarks.chords = clockMarks.chords.filter((m) => m.t >= e.time); clockMarks.notes = clockMarks.notes.filter((m) => m.t >= e.time); });
  hush.on('phrase', (p) => { const st = hush.state; markClock(clockMarks.phrases, { t: p.time, n: p.phrase, step: 30 / Math.max(1, st.tempo), beats: +String(st.meter).split('/')[0] || 4, form: st.form, rest: !!p.rest }); });
  hush.on('chord', (c) => markClock(clockMarks.chords, { t: c.time, end: c.time + c.duration, name: c.name ?? '', notes: c.notes }));
  hush.on('harmony', (h) => markClock(clockMarks.keys, { t: h.time, key: h.key, chord: h.chord }));
  hush.on('bell', (b) => markNote({ t: b.time, m: b.note, kind: b.instrument, level: b.level }));
  hush.on('swell', (w) => markNote({ t: w.time, m: w.note, kind: 'swell', level: 0.5 }));
  hush.on('pulse', (p) => markNote({ t: p.time, m: p.note, kind: 'pulse', level: 0.3 }));
  hush.on('phrase', (p) => { if (p.played !== false && !p.rest) drawPhrase(p.degrees, p); });
  hush.on('form', (f) => { formSections = f.sections.map((s) => s.role); drawStatus(); });
  hush.on('transition', (t) => { if (t.stage === 'arrive') { say(`Arrived in ${rack.places[t.to]?.name ?? t.to}.`); drawStatus(); } });
  hush.on('loaderror', (e) => { if (e.plugin) say(`The Drone could not load (${e.error}). Hush plays on without it.`); });
}
function rebuildEngine() {
  if (!hush) return;
  const was = hush.playing;
  unlink?.(); hush.dispose(); hush = null; unlink = null; formSections = null;
  if (was) { makeEngine(); hush.start(); }
  playingUI();
}
function togglePlay() {
  if (!hush) makeEngine();
  if (hush.playing) { hush.stop(); say('Stopped.'); } else { hush.start(); say('Playing. Change anything and you hear it.'); }
  playingUI();
}
function playingUI() {
  const on = !!hush?.playing;
  $('app').classList.toggle('playing', on);
  $('play').setAttribute('aria-pressed', on);
  $('play').setAttribute('aria-label', on ? 'Stop' : 'Play');
  $('play').querySelector('svg').innerHTML = on ? '<path d="M4.5 4.5h11v11h-11z"/>' : '<path d="M6 3.5v13l11-6.5z"/>';
  drawLines(); drawScreens(); if (on) tick();
  if (!clockRAF) drawClock();
}
let lastStrike = null;
function guitarPlayed(notes, time) { lastStrike = { notes, t: time ?? heardNow() }; drawScreens(); }
let phraseSays = '';
function drawPhrase(degrees, p) { phraseSays = p.recall ? `recalling the motif, ${p.recall}` : p.answer ? 'an answer' : p.theme ? `the theme, ${p.theme}` : 'a new phrase'; }
// ---------- the clock: the engine schedules ahead, so events are kept and read against the audio clock ----------
let clockMarks = { phrases: [], chords: [], notes: [], keys: [], start: null }, clockRAF = 0;
// Each note's loudness over time, the way the engine shapes it (attack, then the ring or the swell), 0–1.
function envelope(n) {
  const k = n.kind, m = n.m;
  if (k === 'swell') return { len: 3.26, at: (d) => (d < 3.2 ? 1e-4 ** (1 - d / 3.2) : 0) };
  if (k === 'pulse') return { len: 0.7, at: (d) => (d < 0.005 ? d / 0.005 : 1e-4 ** (d / 0.7)) };
  if (k === 'whistle') return { len: 6, at: (d) => (d < 0.35 ? d / 0.35 : d < 1.4 ? 1 : Math.exp(-(d - 1.4) / 0.9)) };
  const decay = k === 'piano' ? Math.min(6, Math.max(2.5, 5 - (m - 60) * 0.06)) : k === 'gamelan' ? 4.5 : k === 'bell' ? 5 : 4; // recorded instruments: about 4 s
  return { len: decay + 0.2, at: (d) => (d < 0.012 ? d / 0.012 : 1e-4 ** (d / decay)) };
}
function markNote(n) {
  n.env = envelope(n);
  const list = clockMarks.notes; list.push(n);
  const now = hush?.context?.currentTime ?? 0;
  while (list.length > 80 || (list.length && list[0].t + list[0].env.len < now - 18)) list.shift();
}
const noteName = (m) => M.NOTES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
function markClock(list, m) { list.push(m); if (list.length > 24) list.shift(); }
const latest = (list, now) => { let a = null; for (const m of list) if (m.t <= now) a = m; return a; };
function drawClock() {
  clockRAF = 0;
  if (!rack.nodes.clock || !$('c-pos')) return;
  const ctx = hush?.context, on = !!hush?.playing && ctx;
  const now = on ? heardNow() : 0, ph = on ? latest(clockMarks.phrases, now) : null;
  const bar = (id, f) => $(id).style.setProperty('--v', `${Math.min(100, f * 100)}%`);
  if (!ph) {
    set('c-pos', on ? '0.0.0' : '–.–.–'); set('c-time', on && clockMarks.start != null ? fmtTime(now - clockMarks.start) : '0:00');
    $('c-leds').innerHTML = '<i></i>'.repeat(4); ['c-ph', 'c-ch', 'c-nt'].forEach((id) => bar(id, 0)); set('c-phn', ''); set('c-chn', ''); set('c-ntn', '');
    set('s-clock', on ? 'counting in' : 'waiting for Play');
    if (on) clockRAF = requestAnimationFrame(drawClock);
    return;
  }
  // the grid is eighth notes; a phrase is two bars
  const steps = Math.max(0, (now - ph.t) / ph.step), per = 4 * ph.beats, inPh = Math.min(per - 0.001, steps);
  const barNo = ph.n * 2 + Math.floor(inPh / (2 * ph.beats)) + 1, beat = Math.floor(inPh / 2) % ph.beats + 1, half = Math.floor(inPh) % 2 + 1;
  set('c-pos', `${String(barNo).padStart(3, '0')}.${beat}.${half}`);
  set('c-time', fmtTime(now - (clockMarks.start ?? now)));
  const frac = inPh / 2 % 1;
  $('c-leds').innerHTML = Array.from({ length: ph.beats }, (_, i) => `<i class="${i + 1 === beat ? (frac < 0.35 ? 'hit' : 'on') : ''}"></i>`).join('');
  bar('c-ph', inPh / per);
  const f = ph.form;
  set('c-phn', f ? `${f.phrase}/${f.phrases}` : `#${ph.n + 1}`);
  const ch = latest(clockMarks.chords, now);
  if (ch) { bar('c-ch', (now - ch.t) / Math.max(0.01, ch.end - ch.t)); set('c-chn', ch.name || ''); }
  let nt = null; for (const n of clockMarks.notes) if (n.kind !== 'pulse' && n.t <= now && n.t + n.env.len > now) nt = n;
  bar('c-nt', nt ? (now - nt.t) / nt.env.len : 0);
  set('c-ntn', nt ? `${noteName(nt.m)}${nt.kind === 'swell' ? '↗' : ''}` : '');
  set('s-clock', f ? `${ROLE[f.role] ?? f.role}, section ${f.section} of ${f.of}` : `${ph.beats}/4`);
  clockRAF = requestAnimationFrame(drawClock);
}
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let ticking = false;
function tick() {
  if (ticking) return; ticking = true;
  const loop = () => { if (!hush?.playing) { ticking = false; drawScreens(); return; } sky.push({ t: heardNow(), v: hush.state.weather }); if (sky.length > 100) sky.shift(); drawScreens(); drawStatus(); setTimeout(loop, 500); };
  loop();
}

// ---------- what each node shows ----------
const set = (id, t) => { const el = $(id); if (el) el.textContent = t; };
const ROLE = { intro: 'intro', statement: 'statement', contrast: 'contrast', swell: 'swell', breakdown: 'breakdown', return: 'return', coda: 'coda', moment: 'a still moment' };
const modeName = (m) => M.MODULE.key.knobs[1].options.find(([x]) => x === m)?.[1].toLowerCase() ?? m;
function drawScreens() {
  const v = rack.places[rack.place].v, heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables);
  const s = hush?.playing ? hush.state : null;
  const meter = s ? s.meter : `${v['key.meter']}/4`;
  set('s-key', `${s ? s.key : M.NOTES[v['key.root']]} ${modeName(v['key.mode'])}, ${s ? Math.round(s.tempo) : v['key.tempo']} bpm${meter === '4/4' ? '' : `, ${meter}`}`);
  if (!live.has('harmony.chord')) set('s-harmony', 'needs a key');
  else if (s) set('s-harmony', `${s.chordName || 'listening'}${s.form ? `, ${ROLE[s.form.role] ?? s.form.role}` : ''}`);
  else set('s-harmony', v['harmony.harmony'] === 'colour' ? 'colour chords' : 'plain chords');
  if (!live.has('phrase.phrase')) set('s-phrase', 'needs chords');
  else set('s-phrase', !s ? (v['phrase.motif'] ? 'from one small motif' : 'freely') : s.resting ? 'resting this section' : phraseSays || 'listening');
  set('s-weather', s ? (s.weather > 0.35 ? 'clearing' : s.weather < -0.35 ? 'closing in' : 'turning') : v['weather.weather'] < 0.1 ? 'still' : 'drifting');
  const name = (ref) => WORDS[ref]?.[v[ref]] ?? v[ref];
  set('s-voices', M.MODULE.voices.ins.some((j) => heard.has(`voices.${j.id}`)) ? `${name('voices.style')} in a ${v['voices.room']}` : 'silent, needs an idea');
  set('s-guitar', !heard.has('guitar.chord') ? 'silent, needs chords' : lastStrike && s ? lastStrike.notes.map((n) => M.NOTES[n % 12]).join(', ') : 'plays every chord');
  set('s-game', `intensity ${Math.round((rack.rack['game.intensity'] ?? 0.3) * 100)}%`);
  drawPills(); repaint();
}
function drawPills() {
  const heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables);
  const sounding = [...heard].some((r) => r.startsWith('voices.') || r === 'guitar.chord');
  const unheard = ['key.key', 'harmony.chord', 'phrase.phrase', 'weather.weather'].filter((o) => rack.nodes[o.split('.')[0]] && live.has(o) && !rack.cables.some((c) => c.from === o));
  // what you're pointing at, then what needs doing, then (while you're new) what all this is
  $('pills').textContent = pointed || (!sounding ? 'Nothing reaches a sound yet' : unheard.length ? `${unheard.map((o) => cap(M.jackOf(o).out.idea)).join(' and ')} ${unheard.length > 1 ? 'aren’t' : 'isn’t'} heard yet` : $('tips').hidden ? '' : 'Nodes write and play the music. Lines carry ideas between them.');
}
function drawStatus() {
  const p = rack.places[rack.place], v = p.v, s = hush?.playing ? hush.state : null;
  const roles = formSections ?? (v['harmony.form'] === 'moments' ? ['moment'] : ['intro', 'statement', 'contrast', 'swell', 'return', 'coda']);
  const now = s?.form?.role, at = s?.form ? s.form.section - 1 : -1; // section is counted from 1;
  $('form').innerHTML = roles.map((r, i) => `<span class="${(at >= 0 ? i === at : r === now) ? 'on' : ''}">${esc(ROLE[r] ?? r)}</span>`).join('');
  const ids = Object.keys(rack.places), i = ids.indexOf(rack.place), next = ids[(i + 1) % ids.length];
  if (next === rack.place) { $('journey').innerHTML = ''; return; }
  try {
    const step = (pl) => { const d = definePlace('x', { root: pl.v['key.root'], mode: pl.v['key.mode'] }); return { root: d.root, mode: d.mode, scale: d.scale }; };
    const path = [step(p), ...modulationPath(step(p), step(rack.places[next]))];
    const name = (x) => `${NOTE_NAMES[x.root]} ${modeName(x.mode)}`;
    $('journey').innerHTML = `The way to ${esc(rack.places[next].name)}: ${path.map((x) => esc(name(x))).join(', ')}`;
  } catch (e) { $('journey').textContent = ''; }
}
let sayT = 0;
function say(t) { $('say').textContent = t; clearTimeout(sayT); sayT = setTimeout(() => { $('say').textContent = ''; }, 7000); }

// open where the viewer left off
window.claude?.hot?.ready ? window.claude.hot.ready((d) => boot(d)) : boot(window.claude?.hot?.data ?? {});
