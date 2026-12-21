// Hush Studio: the map on the page. Modules and patch rules are in modules.mjs, the game loader
// in patch.mjs; this file draws the map, plays it through Hush Engine and keeps the patch.
import { create, VERSION as ENGINE, definePlace, modulationPath, NOTE_NAMES } from 'hush-engine';
import { drone } from 'hush-drone';
import * as M from './modules.mjs';
import { options as patchOptions, link } from './patch.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'hush-studio:rack';
const FRAMED = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();
const GRID = 20;

// how each node and idea looks
const IDEA = { key: '#818cf8', chord: '#e4e7ef', phrase: '#c084fc', weather: '#38bdf8', tension: '#f87171', intensity: '#fbbf24' };
const UNIT = {
  key: { c: 'var(--K)', tag: 'source' }, harmony: { c: 'var(--C)' }, phrase: { c: 'var(--P)' }, weather: { c: 'var(--W)', tag: 'source' },
  voices: { c: 'var(--V)' }, guitar: { c: 'var(--D)', tag: 'plug-in' }, game: { c: 'var(--I)' }, clock: { c: 'var(--ok)', tag: 'stopped' },
};
const icon = (id, size = 15) => `<svg class="ico" style="width:${size}px;height:${size}px" aria-hidden="true"><use href="#i-${id}"/></svg>`;

let rack, hush = null, unlink = null, undo = [], lastSnap = '', saveT = 0, placeT = 0;
let view = { x: 40, y: 40, k: 1 };
let sel = new Set(), selEdge = null;      // selected nodes, or one selected line (its input ref)
let act = null;                            // what the pointer is doing
let formSections = null;

// ---------- keeping the patch ----------
function boot(data) {
  try { rack = M.open(data?.rack ?? JSON.parse(localStorage.getItem(KEY))); } catch (e) { rack = M.example(); }
  if (data?.view) view = data.view;
  window.claude?.hot?.snapshot?.(() => ({ rack, view }));
  lastSnap = JSON.stringify(rack);
  $('ver').textContent = `Studio ${M.STUDIO_VERSION} · Hush Engine ${ENGINE}`;
  $('legend').innerHTML = Object.entries(IDEA).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join('');
  bind();
  build();
  if (!data?.view) requestAnimationFrame(fit);
}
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
function applyView() {
  $('world').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`;
  const g = GRID * view.k, m = $('map');
  m.style.backgroundImage = `radial-gradient(#ffffff17 ${Math.max(0.8, view.k)}px,transparent ${Math.max(1, view.k * 1.2)}px)`;
  m.style.backgroundSize = `${g}px ${g}px`;
  m.style.backgroundPosition = `${view.x}px ${view.y}px`;
}
function zoomAt(k, cx, cy) {
  k = Math.min(2, Math.max(0.35, k));
  view.x = cx - (cx - view.x) * (k / view.k); view.y = cy - (cy - view.y) * (k / view.k); view.k = k;
  applyView();
}
function fit() {
  const ids = Object.keys(rack.nodes); if (!ids.length) { view = { x: 40, y: 60, k: 1 }; applyView(); return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of ids) { const el = $(`n-${id}`), n = rack.nodes[id]; x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + el.offsetWidth); y1 = Math.max(y1, n.y + el.offsetHeight); }
  const r = $('map').getBoundingClientRect(), pad = 56;
  const k = Math.min(1.25, Math.max(0.35, Math.min((r.width - pad * 2) / (x1 - x0), (r.height - pad * 2 - 30) / (y1 - y0))));
  view = { k, x: (r.width - (x1 - x0) * k) / 2 - x0 * k, y: (r.height - (y1 - y0) * k) / 2 - y0 * k + 12 };
  applyView(); drawLines();
}
// a big change in the map's size (a phone turning, a window snapping) fits the map again
let lastW = 0;
new ResizeObserver(([e]) => { const w = e.contentRect.width; if (lastW && Math.abs(w - lastW) / lastW > 0.2) fit(); else drawLines(); lastW = w; }).observe($('map'));
const toWorld = (cx, cy) => { const r = $('map').getBoundingClientRect(); return [(cx - r.left - view.x) / view.k, (cy - r.top - view.y) / view.k]; };

// ---------- nodes ----------
const valueOf = (ref) => (M.knobOf(ref).scope === 'rack' ? rack.rack : rack.places[rack.place].v)[ref];
function portHTML(m, j, kind) {
  const ref = `${m.id}.${j.id}`, idea = kind === 'out' ? j.idea : j.accepts[0];
  const label = kind === 'out' ? j.idea : j.label;
  const takes = kind === 'in' ? `, takes ${j.accepts.join(' or ')}` : '';
  return `<button class="port ${kind}" id="p-${ref}" data-ref="${ref}" data-kind="${kind}" style="--pc:${IDEA[idea]}" aria-label="${esc(m.name)} ${esc(label)} ${kind === 'in' ? 'input' : 'output'}${esc(takes)}"><span class="h"></span>${esc(label)}</button>`;
}
const BODY = {
  key: '<div class="v" id="v-key"></div><div class="s mono" id="s-key"></div>',
  harmony: '<div class="v" id="v-harmony"></div><div class="s" id="s-harmony"></div><div class="bar2"><i id="m-tension" style="background:var(--T)"></i></div>',
  phrase: '<div class="s" id="s-phrase" style="margin:0"></div><div class="roll" id="roll"></div>',
  weather: '<div class="v" id="v-weather"></div><div class="bar2"><i id="m-weather" style="background:var(--W)"></i></div>',
  voices: '<div class="v" id="v-voices"></div><div class="lay" id="lay"></div>',
  guitar: '<div class="v mono" id="v-guitar"></div><div class="s" id="s-guitar"></div>',
  clock: '<div class="clk"><b class="mono" id="c-pos">–.–.–</b><span class="mono" id="c-time">0:00</span></div><div class="leds" id="c-leds"></div>'
    + '<div class="cl"><span>phrase</span><div class="bar2"><i id="c-ph"></i></div><em class="mono" id="c-phn"></em></div>'
    + '<div class="cl"><span>chord</span><div class="bar2"><i id="c-ch"></i></div><em class="mono" id="c-chn"></em></div>'
    + '<div class="cl"><span>note</span><div class="bar2"><i id="c-nt"></i></div><em class="mono" id="c-ntn"></em></div>'
    + '<canvas class="scope" id="c-scope" width="240" height="72" aria-label="Each melody note as it rings: height is pitch, thickness is loudness, the line is now"></canvas>'
    + '<div class="s mono" id="c-sub"></div>',
  game: '<div class="cues">' + ['discover', 'reward', 'danger', 'secret'].map((c) => `<button data-cue="${c}">${c}</button>`).join('') + '</div>',
};
function nodeHTML(m) {
  const n = rack.nodes[m.id], u = UNIT[m.id];
  return `<div class="node${sel.has(m.id) ? ' sel' : ''}" id="n-${m.id}" data-node="${m.id}" style="left:${n.x}px;top:${n.y}px;--c:${u.c}" tabindex="0" role="group" aria-label="${esc(m.name)}">
    <div class="nh">${icon(m.id, 14)}<b>${esc(m.name)}</b><span class="tag" id="t-${m.id}">${u.tag ?? ''}</span></div>
    <div class="nb">${BODY[m.id]}</div>
    <div class="ports"><div>${m.ins.map((j) => portHTML(m, j, 'in')).join('')}</div><div>${m.outs.map((j) => portHTML(m, j, 'out')).join('')}</div></div>
  </div>`;
}
function build() {
  $('nodes').innerHTML = M.MODULES.filter((m) => rack.nodes[m.id]).map(nodeHTML).join('');
  $('name').value = rack.name; $('seed').value = rack.seed;
  applyView(); drawTabs(); drawPorts(); drawLines(); drawScreens(); drawInspector(); drawPills(); drawStatus(); drawMenu();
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
// a polyline with its corners cut at 45°, like a transit map
function chamfer(pts, r = 14) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y);
    const k = Math.min(r, l1 / 2, l2 / 2);
    if (k < 1) { d += ` L${x} ${y}`; continue; }
    d += ` L${x - (x - px) / l1 * k} ${y - (y - py) / l1 * k} L${x + (nx - x) / l2 * k} ${y + (ny - y) / l2 * k}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return d + ` L${lx} ${ly}`;
}
// a transit-map route: out to the right, then one 45° run or one straight run, then in
function route([x1, y1], [x2, y2]) {
  const dx = x2 - x1, dy = y2 - y1, ady = Math.abs(dy);
  if (ady < 1) return `M${x1} ${y1} H${x2}`;
  if (dx >= ady + 36) {
    const a = x1 + Math.max(18, (dx - ady) / 2);
    return `M${x1} ${y1} H${a} L${a + ady} ${y2} H${x2}`;
  }
  if (dx >= 40) { const a = x1 + dx / 2; return chamfer([[x1, y1], [a, y1], [a, y2], [x2, y2]]); }
  // going backwards: out, round, and in from the left
  const out = x1 + 22, back = x2 - 22, mid = ady < 120 ? Math.max(y1, y2) + 70 : (y1 + y2) / 2;
  return chamfer([[x1, y1], [out, y1], [out, mid], [back, mid], [back, y2], [x2, y2]]);
}
function drawLines() {
  const live = M.liveOutputs(rack.cables), playing = !!hush?.playing;
  let cas = '', body = '', hits = '', dots = '';
  for (const c of rack.cables) {
    const a = handle(c.from), b = handle(c.to); if (!a || !b) continue;
    const idea = M.jackOf(c.from).out.idea, d = route(a, b), on = live.has(c.from), ctl = !M.IDEAS[idea].music;
    cas += `<path class="casing" d="${d}"/>`;
    body += `<path d="${d}" stroke="${IDEA[idea]}" stroke-width="${ctl ? 3.5 : 5}" class="${on ? '' : 'dead'}${selEdge === c.to ? ' chosen' : ''}"/>`;
    hits += `<path class="hit" d="${d}" data-edge="${c.to}"/>`;
    if (on && playing) dots += `<circle r="${ctl ? 3.5 : 4}" class="pulse" stroke="${IDEA[idea]}"><animateMotion dur="${{ key: 7, chord: 4, phrase: 3, weather: 11, tension: 6, intensity: 6 }[idea]}s" repeatCount="indefinite" path="${d}"/></circle>`;
  }
  if (act?.type === 'wire') {
    const a = handle(act.anchor);
    if (a) { const d = act.kind === 'out' ? route(a, [act.x, act.y]) : route([act.x, act.y], a); body += `<path class="ghost" d="${d}" stroke="${IDEA[act.idea]}"/>`; }
  }
  $('lines').innerHTML = cas + body + dots + hits;
}

// ---------- pointer: drag nodes, pan, marquee, connect ----------
const pointers = new Map();
function bind() {
  const map = $('map');
  map.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('.addwrap,.zoom,.legend')) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { act = { type: 'pinch', d: dist(), k: view.k }; return; }
    const port = e.target.closest('.port'), node = e.target.closest('.node'), edge = e.target.closest('.hit');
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
      zoomAt(act.k * dist() / act.d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); return;
    }
    if (act.type === 'pan') { view.x = act.vx + e.clientX - act.cx; view.y = act.vy + e.clientY - act.cy; if (Math.hypot(e.clientX - act.cx, e.clientY - act.cy) > 3) act.moved = true; applyView(); return; }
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
    if (act.type === 'drag') { document.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging')); if (act.moved) remember(); act = null; return; }
    if (act.type === 'box') { act.el.remove(); act = null; drawInspector(); return; }
    if (act.type === 'wire') {
      if (!act.moved) { act.armed = true; say('Now tap where it should go, or anywhere else to stop.'); return; }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      finishWire(el?.closest('.port'), el?.closest('.node'));
    }
  };
  map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
  map.addEventListener('wheel', (e) => {
    e.preventDefault(); const r = map.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey || Math.abs(e.deltaX) < 1 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50) zoomAt(view.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
  }, { passive: false });
  map.addEventListener('click', (e) => {
    const cue = e.target.closest('[data-cue]');
    if (cue) { if (hush?.playing) { hush.cue(cue.dataset.cue); say(`Cue: ${cue.dataset.cue}, on the next beat, over the chord.`); } else say('Press Play to hear cues.'); }
  });
  map.addEventListener('dblclick', (e) => { if (!e.target.closest('.node,.addwrap,.zoom')) fit(); });
  $('zin').onclick = () => { const r = $('map').getBoundingClientRect(); zoomAt(view.k * 1.2, r.width / 2, r.height / 2); };
  $('zout').onclick = () => { const r = $('map').getBoundingClientRect(); zoomAt(view.k / 1.2, r.width / 2, r.height / 2); };
  $('zfit').onclick = fit;
  $('addBtn').onclick = () => { const m = $('menu'); m.hidden = !m.hidden; $('addBtn').setAttribute('aria-expanded', !m.hidden); };
  $('menu').onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) addNode(b.dataset.add); };
  addEventListener('keydown', keys);
  bindChrome();
}
const dist = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
function refreshSel() { document.querySelectorAll('.node').forEach((n) => n.classList.toggle('sel', sel.has(n.dataset.node))); }

function compatible(ref, kind) {
  if (!act || act.type !== 'wire' || ref === act.anchor) return false;
  return act.kind === 'out' ? kind === 'in' && M.fits(act.anchor, ref) : kind === 'out' && M.fits(ref, act.anchor);
}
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
    say(kind === 'out' ? `Drop on a node that takes ${act.idea}.` : 'Drop on a node with a matching output.');
  }
  $('map').classList.add('connecting');
  document.querySelectorAll('.port').forEach((p) => { p.classList.toggle('ok', compatible(p.dataset.ref, p.dataset.kind)); p.classList.toggle('anchor', p.dataset.ref === act.anchor); });
  $('map').setPointerCapture(e.pointerId);
  drawLines();
}
function finishWire(port, node) {
  const target = port && compatible(port.dataset.ref, port.dataset.kind) ? port : node ? targetIn(node) : null;
  const was = act; act = null;
  $('map').classList.remove('connecting');
  document.querySelectorAll('.port.ok,.port.anchor,.node.target').forEach((p) => p.classList.remove('ok', 'anchor', 'target'));
  if (target) {
    const from = was.kind === 'out' ? was.anchor : target.dataset.ref, to = was.kind === 'out' ? target.dataset.ref : was.anchor;
    rack.cables = rack.cables.filter((c) => c.to !== to).concat({ from, to });
    changed(); say(`${M.MODULE[to.split('.')[0]].name} now hears ${M.jackOf(from).out.idea}.`);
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
    ? missing.map((m) => `<button data-add="${m.id}" style="--c:${UNIT[m.id].c}"><span class="mi">${icon(m.id, 14)}</span><span>${esc(m.name)}<small>${esc(m.about)}</small></span></button>`).join('')
    : '<p>Every node is on the map. Each idea has one source, so a node appears once.</p>';
}
function closeMenu() { $('menu').hidden = true; $('addBtn').setAttribute('aria-expanded', 'false'); }
function addNode(id) {
  const r = $('map').getBoundingClientRect(), [wx, wy] = toWorld(r.left + r.width / 2 - 114 * view.k, r.top + r.height / 2 - 60 * view.k);
  rack.nodes[id] = { x: Math.round(wx / GRID) * GRID, y: Math.round(wy / GRID) * GRID };
  sel = new Set([id]); selEdge = null; closeMenu();
  remember(); syncEngine(true); build(); say(`${M.MODULE[id].name} added. Connect it by dragging from a port.`);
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
function control(m, k) {
  const ref = `${m.id}.${k.id}`, v = valueOf(ref);
  if (k.options) {
    if (k.options.length <= 4) return `<div class="ctl wide"><span>${esc(k.label)}</span><div class="seg" role="group" aria-label="${esc(k.label)}">${k.options.map(([x, l]) => `<button data-set="${ref}" data-val='${esc(JSON.stringify(x))}' aria-pressed="${x === v}">${esc(l)}</button>`).join('')}</div></div>`;
    return `<div class="ctl wide"><span>${esc(k.label)}</span><select data-set="${ref}" aria-label="${esc(k.label)}">${k.options.map(([x, l]) => `<option value='${esc(JSON.stringify(x))}'${x === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  }
  const p = ((v - k.min) / (k.max - k.min)) * 100;
  const shown = k.zero && v === k.min ? k.zero : k.unit ? `${Math.round(v)}` : k.max > 1 ? `${Math.round(v)}` : `${Math.round(v * 100)}`;
  const modded = m.id === 'guitar' && rack.cables.some((c) => c.to === ref && M.liveInputs(rack.cables).has(c.to));
  return `<label class="ctl"><span>${esc(k.label)}</span><input type="range" data-set="${ref}" min="${k.min}" max="${k.max}" step="${k.step}" value="${v}" style="--p:${p}%" aria-label="${esc(k.label)}"><b id="o-${ref}">${shown}${k.unit ? ` ${k.unit}` : ''}</b>${modded ? `<small>${esc(M.jackOf(rack.cables.find((c) => c.to === ref).from).out.idea)} moves it as the music plays</small>` : ''}</label>`;
}
function drawInspector() {
  const ins = $('insp');
  if (selEdge) {
    const c = rack.cables.find((x) => x.to === selEdge);
    if (!c) { selEdge = null; return drawInspector(); }
    const idea = M.jackOf(c.from).out.idea, a = M.MODULE[c.from.split('.')[0]], b = M.MODULE[c.to.split('.')[0]], live = M.liveOutputs(rack.cables).has(c.from);
    ins.innerHTML = `<div class="ih">Inspector<span>Line</span></div>
      <div class="who" style="--c:${IDEA[idea]}"><div class="av">${icon('phrase', 17)}</div><div><b>${esc(idea[0].toUpperCase() + idea.slice(1))} line</b><small>From ${esc(a.name)} to ${esc(b.name)}${M.jackOf(c.to).in.mod ? `, turning its ${esc(M.jackOf(c.to).in.mod)}` : ''}.</small></div></div>
      <div class="sec"><p>${live ? 'This idea is flowing.' : `Nothing flows yet: ${esc(a.name)} needs its own input first.`}</p><button class="btn danger" data-del-edge="${c.to}">Remove line</button></div>`;
    return;
  }
  if (sel.size > 1) {
    ins.innerHTML = `<div class="ih">Inspector<span>${sel.size} nodes</span></div><div class="sec"><p>${[...sel].map((id) => esc(M.MODULE[id].name)).join(', ')}</p><p>Drag any of them to move them together, or use the arrow keys.</p><button class="btn danger" data-del-nodes>Remove ${sel.size} nodes</button></div>`;
    return;
  }
  if (sel.size === 1) {
    const id = [...sel][0], m = M.MODULE[id], heard = M.liveInputs(rack.cables);
    const placeKnobs = m.knobs.filter((k) => k.scope !== 'rack'), rackKnobs = m.knobs.filter((k) => k.scope === 'rack');
    const inRows = m.ins.map((j) => {
      const c = rack.cables.find((x) => x.to === `${id}.${j.id}`);
      if (!c) return `<div class="row free"><span class="ln" style="--lc:${IDEA[j.accepts[0]]}">${esc(j.label)}</span>takes ${esc(j.accepts.join(' or '))}</div>`;
      const idea = M.jackOf(c.from).out.idea;
      return `<div class="row"><span class="ln" style="--lc:${IDEA[idea]}">${esc(idea)}</span>${j.mod ? `→ ${esc(j.mod)}` : `→ ${esc(j.label)}`} <em>${heard.has(c.to) ? `from ${esc(M.MODULE[c.from.split('.')[0]].name)}` : 'waiting'}</em><button class="x" data-del-edge="${c.to}" aria-label="Remove line">×</button></div>`;
    }).join('');
    const outRows = m.outs.map((j) => {
      const to = rack.cables.filter((x) => x.from === `${id}.${j.id}`);
      return `<div class="row${to.length ? '' : ' free'}"><span class="ln" style="--lc:${IDEA[j.idea]}">${esc(j.idea)}</span>${to.length ? `to ${to.map((c) => esc(M.MODULE[c.to.split('.')[0]].name)).join(', ')}` : 'not heard yet'}</div>`;
    }).join('');
    ins.innerHTML = `<div class="ih">Inspector<span>Node</span></div>
      <div class="who" style="--c:${UNIT[id].c}"><div class="av">${icon(id, 17)}</div><div><b>${esc(m.name)}</b><small>${esc(m.about)}</small></div></div>
      ${m.ins.length ? `<div class="sec"><h6>Lines in</h6>${inRows}</div>` : ''}
      ${m.outs.length ? `<div class="sec"><h6>Lines out</h6>${outRows}</div>` : ''}
      ${placeKnobs.length ? `<div class="sec" style="--c:${UNIT[id].c}"><h6>Settings <span>in ${esc(placeName())}</span></h6>${placeKnobs.map((k) => control(m, k)).join('')}</div>` : ''}
      ${rackKnobs.length ? `<div class="sec" style="--c:${UNIT[id].c}"><h6>${id === 'game' ? 'The game' : 'Level'} <span>every place</span></h6>${rackKnobs.map((k) => control(m, k)).join('')}</div>` : ''}
      <div class="sec"><button class="btn danger" data-del-nodes>Remove ${esc(m.name)}</button></div>`;
    return;
  }
  const ids = Object.keys(rack.places), other = ids.find((x) => x !== rack.place) ?? rack.place;
  ins.innerHTML = `<div class="ih">Inspector<span>Patch</span></div>
    <div class="sec" style="border:0"><h6>How it works</h6>
      <p>Each line carries one <b>idea</b>: a key, chords, a melody's phrases, the weather, or the form's tension. Every note still comes from Hush, so whatever you connect stays in key.</p>
      <p>Ideas need their sources. Harmony writes chords once a key reaches it, and Phrase writes melody once chords do. A sound plays only the ideas that reach it. Thin lines turn a knob as the music moves.</p></div>
    <div class="sec"><h6>On the map</h6><div class="keys">
      <kbd>drag</kbd><span>a node to move it, or the background to pan</span>
      <kbd>port → node</kbd><span>drag from a port and drop on a node to connect</span>
      <kbd>shift</kbd><span>click to add to the selection, or drag a box</span>
      <kbd>⌫</kbd><span>remove what's selected</span>
      <kbd>scroll</kbd><span>pan; pinch or ⌘/Ctrl to zoom; double-click to fit</span>
      <kbd>⌘Z</kbd><span>undo</span></div></div>
    <div class="sec"><h6>Places</h6><p>Each place, like a game's rooms, keeps its own settings. The lines belong to the whole patch. Choosing a place moves the music there through the keys in between.</p></div>
    <div class="sec"><h6>In a game</h6><pre>import { create } from 'hush-engine';
import { drone } from 'hush-drone';
import { load } from 'hush-studio';

const patch = await (await fetch('${esc(fileName())}')).json();
const hush = load(create, patch, { plugins: { guitar: drone } });
button.onclick = () => hush.start();
hush.transition('${esc(other)}');</pre></div>`;
}
function bindChrome() {
  const ins = $('insp');
  ins.addEventListener('input', (e) => {
    const r = e.target.closest('input[type=range][data-set]'); if (!r) return;
    const k = M.knobOf(r.dataset.set), v = +r.value;
    r.style.setProperty('--p', `${((v - k.min) / (k.max - k.min)) * 100}%`);
    const o = $(`o-${r.dataset.set}`); if (o) o.textContent = k.zero && v === k.min ? k.zero : k.max > 1 ? `${Math.round(v)}${k.unit ? ` ${k.unit}` : ''}` : `${Math.round(v * 100)}`;
    setKnob(r.dataset.set, v, false);
  });
  ins.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('input[type=range][data-set]')) remember();
    if (t.matches('select[data-set]')) { setKnob(t.dataset.set, JSON.parse(t.value), true); }
  });
  ins.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.set) { setKnob(b.dataset.set, JSON.parse(b.dataset.val), true); b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); }
    if (b.dataset.delEdge) removeEdge(b.dataset.delEdge);
    if ('delNodes' in b.dataset) removeNodes([...sel]);
  });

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
  $('example').onclick = () => openRack(M.example(), 'The ship example: a hold and a deck.');
  $('blank').onclick = () => { const r = M.blank(); openRack(r, 'An empty map. Start by dragging Key’s output onto Harmony.'); };
  addEventListener('resize', () => drawLines());
  document.fonts?.ready.then(() => drawLines());
}
function openRack(r, how) { rack = r; sel.clear(); selEdge = null; remember(); rebuildEngine(); build(); $('openDlg').close(); fit(); say(how); }
function setSeed(n) { rack.seed = n >>> 0; $('seed').value = rack.seed; remember(); rebuildEngine(); say(`Seed ${rack.seed}: the same patch, played by a different composer.`); }
const fileName = () => `${(rack.name || 'patch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'patch'}.hush.json`;

// ---------- places ----------
function drawTabs() {
  const ids = Object.keys(rack.places);
  $('tabs').innerHTML = ids.map((id) => `<button class="tab" role="tab" data-place="${esc(id)}" aria-selected="${id === rack.place}" title="Double-click to rename"><span class="dot"></span>${esc(rack.places[id].name)}${id === rack.place && ids.length > 1 ? `<span class="x" data-del="${esc(id)}" aria-label="Remove place">×</span>` : ''}</button>`).join('')
    + '<button class="tab add" title="A new place, starting from this one" aria-label="Add a place">+</button>';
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
  const opts = patchOptions(patch, { plugins: rack.nodes.guitar ? { guitar: drone } : {}, pluginOptions: { guitar: { gain: 0.45, onPlay: ({ notes }) => guitarPlayed(notes) } } });
  hush = create({ ...opts, place: rack.place });
  hush.setIntensity(patch.intensity, { ramp: 0 });
  unlink = link(hush, patch);
  clockMarks = { phrases: [], chords: [], notes: [], start: null };
  hush.on('start', (e) => { clockMarks.start = e.time; clockMarks.phrases = clockMarks.phrases.filter((m) => m.t >= e.time); clockMarks.chords = clockMarks.chords.filter((m) => m.t >= e.time); clockMarks.notes = clockMarks.notes.filter((m) => m.t >= e.time); });
  hush.on('phrase', (p) => { const st = hush.state; markClock(clockMarks.phrases, { t: p.time, n: p.phrase, step: 30 / Math.max(1, st.tempo), beats: +String(st.meter).split('/')[0] || 4, form: st.form, rest: !!p.rest }); });
  hush.on('chord', (c) => markClock(clockMarks.chords, { t: c.time, end: c.time + c.duration, name: c.name ?? '' }));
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
  $('play').querySelector('span').textContent = on ? 'Playing' : 'Play';
  $('play').querySelector('svg').innerHTML = on ? '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>' : '<path d="M7 5v14l12-7z" fill="currentColor"/>';
  drawLines(); drawScreens(); if (on) tick();
  if (!clockRAF) drawClock();
}
let lastStrike = null;
function guitarPlayed(notes) { lastStrike = { notes, t: performance.now() }; drawScreens(); }
function drawPhrase(degrees, p) {
  const el = $('roll'); if (!el) return;
  el.innerHTML = (degrees || []).slice(0, 16).map((d) => (d == null ? '<i class="r" style="height:20%"></i>' : `<i style="height:${Math.max(12, Math.min(100, 45 + d * 9))}%"></i>`)).join('');
  const s = $('s-phrase'); if (s) s.textContent = p.recall ? `recalling the motif, ${p.recall}` : p.answer ? 'an answer' : p.theme ? `the theme, ${p.theme}` : 'a phrase';
}
// ---------- the clock: the engine schedules ahead, so events are kept and read against the audio clock ----------
let clockMarks = { phrases: [], chords: [], notes: [], start: null }, clockRAF = 0;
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
  while (list.length > 80 || (list.length && list[0].t + list[0].env.len < now - 8)) list.shift();
}
const noteName = (m) => M.NOTES[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
const dbOf = (a) => Math.max(0, 1 + Math.log10(Math.max(1e-6, a)) / 3); // 60 dB shown, as the ear hears a ring
function drawScope(now, on) {
  const cv = $('c-scope'); if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth || 240, h = cv.clientHeight || 72;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const past = 6, ahead = 1.4, pps = w / (past + ahead), nowX = past * pps, X = (t) => nowX + (t - now) * pps;
  const notes = on ? clockMarks.notes.filter((n) => n.t < now + ahead && n.t + n.env.len > now - past) : [];
  const mel = notes.filter((n) => n.kind !== 'pulse');
  let lo = Infinity, hi = -Infinity; for (const n of mel) { lo = Math.min(lo, n.m); hi = Math.max(hi, n.m); }
  if (!mel.length) { lo = 60; hi = 72; } if (hi - lo < 12) { const c = (hi + lo) / 2; lo = c - 6; hi = c + 6; }
  const Y = (m) => 8 + (1 - (m - lo) / (hi - lo)) * (h - 22);
  g.fillStyle = '#ffffff08'; g.fillRect(nowX, 0, w - nowX, h);
  for (const n of mel) {
    const x0 = X(n.t), x1 = Math.min(w, X(n.t + n.env.len)), y = Y(n.m), col = n.kind === 'swell' ? '#e4e7ef' : '#c084fc', top = [], bot = [];
    for (let x = Math.max(0, x0); x <= x1; x += 2) {
      const d = (x - x0) / pps, r = 1 + 7 * dbOf(n.env.at(d)) * Math.min(1, 0.5 + n.level * 12);
      top.push([x, y - r]); bot.push([x, y + r]);
    }
    if (!top.length) continue;
    g.beginPath(); top.forEach(([x, yy], i) => (i ? g.lineTo(x, yy) : g.moveTo(x, yy))); bot.reverse().forEach(([x, yy]) => g.lineTo(x, yy)); g.closePath();
    g.globalAlpha = n.t > now ? 0.35 : 0.85; g.fillStyle = col; g.fill(); g.globalAlpha = 1;
    if (x0 >= 0 && x0 < w - 20) { g.fillStyle = n.t > now ? '#5a6174' : '#9097aa'; g.font = '9px "JetBrains Mono", monospace'; g.fillText(noteName(n.m), x0 + 2, y - 8 > 8 ? y - 8 : y + 15); }
  }
  g.fillStyle = '#fbbf24';
  for (const n of notes) if (n.kind === 'pulse') { const x = X(n.t); g.globalAlpha = n.t > now ? 0.3 : Math.max(0.15, 1 - (now - n.t) / past); g.fillRect(x, h - 5, 1.5, 4); }
  g.globalAlpha = 1; g.fillStyle = '#34d399'; g.fillRect(nowX - 0.5, 0, 1, h);
}
function markClock(list, m) { list.push(m); if (list.length > 8) list.shift(); }
const latest = (list, now) => { let a = null; for (const m of list) if (m.t <= now) a = m; return a; };
function drawClock() {
  clockRAF = 0;
  if (!rack.nodes.clock || !$('c-pos')) return;
  const ctx = hush?.context, on = !!hush?.playing && ctx;
  const now = on ? ctx.currentTime : 0, ph = on ? latest(clockMarks.phrases, now) : null;
  const tag = $('t-clock');
  if (!ph) {
    set('c-pos', on ? '0.0.0' : '–.–.–'); set('c-time', on && clockMarks.start != null ? fmtTime(now - clockMarks.start) : '0:00');
    $('c-leds').innerHTML = '<i></i>'.repeat(4); $('c-ph').style.width = '0'; $('c-ch').style.width = '0'; $('c-nt').style.width = '0'; set('c-phn', ''); set('c-chn', ''); set('c-ntn', '');
    drawScope(now, on);
    set('c-sub', on ? 'counting in…' : 'press Play to start the clock');
    if (tag) { tag.textContent = on ? 'count-in' : 'stopped'; tag.className = 'tag'; }
    if (on) clockRAF = requestAnimationFrame(drawClock);
    return;
  }
  // the grid is eighth notes; a phrase is two bars
  const steps = Math.max(0, (now - ph.t) / ph.step), per = 4 * ph.beats, inPh = Math.min(per - 0.001, steps);
  const bar = ph.n * 2 + Math.floor(inPh / (2 * ph.beats)) + 1, beat = Math.floor(inPh / 2) % ph.beats + 1, half = Math.floor(inPh) % 2 + 1;
  set('c-pos', `${String(bar).padStart(3, '0')}.${beat}.${half}`);
  set('c-time', fmtTime(now - (clockMarks.start ?? now)));
  const frac = inPh / 2 % 1;
  $('c-leds').innerHTML = Array.from({ length: ph.beats }, (_, i) => `<i class="${i + 1 === beat ? (frac < 0.35 ? 'hit' : 'on') : ''}${i === 0 ? ' one' : ''}"></i>`).join('');
  $('c-ph').style.width = `${(inPh / per) * 100}%`;
  const f = ph.form;
  set('c-phn', f ? `${f.phrase}/${f.phrases}` : `#${ph.n + 1}`);
  const ch = latest(clockMarks.chords, now);
  if (ch) { $('c-ch').style.width = `${Math.min(100, ((now - ch.t) / Math.max(0.01, ch.end - ch.t)) * 100)}%`; set('c-chn', ch.name || ''); }
  let nt = null; for (const n of clockMarks.notes) if (n.kind !== 'pulse' && n.t <= now && n.t + n.env.len > now) nt = n;
  $('c-nt').style.width = nt ? `${Math.min(100, ((now - nt.t) / nt.env.len) * 100)}%` : '0';
  set('c-ntn', nt ? `${noteName(nt.m)}${nt.kind === 'swell' ? '↗' : ''}` : '');
  drawScope(now, true);
  set('c-sub', f ? `${ROLE[f.role] ?? f.role} · section ${f.section} of ${f.of}${ph.rest ? ' · melody resting' : ''}` : `${ph.beats}/4${ph.rest ? ' · melody resting' : ''}`);
  if (tag) { tag.textContent = '▶ running'; tag.className = 'tag live'; }
  clockRAF = requestAnimationFrame(drawClock);
}
const fmtTime = (s) => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
let ticking = false;
function tick() {
  if (ticking) return; ticking = true;
  const loop = () => { if (!hush?.playing) { ticking = false; drawScreens(); return; } drawScreens(); drawStatus(); setTimeout(loop, 500); };
  loop();
}

// ---------- what each node shows ----------
const set = (id, t) => { const el = $(id); if (el) el.textContent = t; };
const ROLE = { intro: 'intro', statement: 'statement', contrast: 'contrast', swell: 'swell', breakdown: 'breakdown', return: 'return', coda: 'coda', moment: 'a still moment' };
const modeName = (m) => M.MODULE.key.knobs[1].options.find(([x]) => x === m)?.[1].toLowerCase() ?? m;
function drawScreens() {
  const v = rack.places[rack.place].v, heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables);
  const s = hush?.playing ? hush.state : null;
  set('v-key', s ? `${s.key} ${modeName(v['key.mode'])}` : `${M.NOTES[v['key.root']]} ${modeName(v['key.mode'])}`);
  set('s-key', `${s ? Math.round(s.tempo) : v['key.tempo']} bpm · ${s ? s.meter : `${v['key.meter']}/4`}`);
  const tag = (id, text, cls = '') => { const t = $(`t-${id}`); if (t) { t.textContent = text; t.className = `tag ${cls}`; } };
  if (!live.has('harmony.chord')) { set('v-harmony', '–'); set('s-harmony', 'waiting for a key'); tag('harmony', 'no key', 'warn'); }
  else {
    tag('harmony', v['harmony.harmony']);
    if (s) { set('v-harmony', s.chordName || '–'); set('s-harmony', s.form ? `${ROLE[s.form.role] ?? s.form.role}${s.form.cadence ? `, heading for a ${s.form.cadence} cadence` : ''}` : s.section); }
    else { set('v-harmony', v['harmony.harmony'] === 'colour' ? 'colour chords' : 'plain chords'); set('s-harmony', `a ${v['harmony.form']}`); }
  }
  const mt = $('m-tension'); if (mt) mt.style.width = s && live.has('harmony.chord') ? `${Math.round((s.tension ?? s.intensity) * 100)}%` : '0';
  if (!live.has('phrase.phrase')) { set('s-phrase', 'waiting for chords'); if ($('roll')) $('roll').innerHTML = ''; tag('phrase', 'no chords', 'warn'); }
  else { tag('phrase', v['phrase.motif'] ? 'motif' : ''); if (!s) set('s-phrase', 'ready to write melody'); else if (s.resting) set('s-phrase', 'resting this section'); }
  if (s) { const w = s.weather; set('v-weather', w > 0.35 ? 'clearing' : w < -0.35 ? 'closing in' : 'turning'); const m = $('m-weather'); if (m) m.style.width = `${Math.round((w + 1) * 50)}%`; }
  else { set('v-weather', v['weather.weather'] < 0.1 ? 'still' : 'drifting'); const m = $('m-weather'); if (m) m.style.width = `${Math.round(v['weather.weather'] * 100)}%`; }
  set('v-voices', `${v['voices.style']} in a ${v['voices.room']}`);
  const lay = $('lay');
  if (lay) {
    const on = new Set(M.MODULE.voices.ins.filter((j) => heard.has(`voices.${j.id}`)).flatMap((j) => j.layers));
    const back = new Set(s?.layers?.back ?? []);
    lay.innerHTML = ['drone', 'pad', 'bells', 'loops', 'motion', 'wind', 'texture'].map((l) => `<span class="${on.has(l) && !back.has(l) ? '' : 'off'}">${l}</span>`).join('');
  }
  const anyVoice = M.MODULE.voices.ins.some((j) => heard.has(`voices.${j.id}`));
  tag('voices', anyVoice ? (s ? '▶ playing' : 'ready') : 'silent', anyVoice && s ? 'live' : anyVoice ? '' : 'warn');
  if (!heard.has('guitar.chord')) { set('v-guitar', 'silent'); set('s-guitar', 'needs a chord line'); tag('guitar', 'plug-in', 'warn'); }
  else {
    tag('guitar', s ? '▶ playing' : 'plug-in', s ? 'live' : '');
    if (lastStrike && s) { set('v-guitar', lastStrike.notes.map((n) => M.NOTES[n % 12] + (Math.floor(n / 12) - 1)).join(' ')); set('s-guitar', `struck on the chord, ${Math.max(0, Math.round((performance.now() - lastStrike.t) / 1000))} s ago`); }
    else { set('v-guitar', 'ready'); set('s-guitar', 'plays every chord it is sent'); }
  }
  tag('game', `intensity ${Math.round((rack.rack['game.intensity'] ?? 0.3) * 100)}`);
  drawPills();
}
function drawPills() {
  const heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables);
  const sounding = [...heard].some((r) => r.startsWith('voices.') || r === 'guitar.chord');
  const unheard = ['key.key', 'harmony.chord', 'phrase.phrase', 'weather.weather'].filter((o) => rack.nodes[o.split('.')[0]] && live.has(o) && !rack.cables.some((c) => c.from === o));
  const pills = [];
  if (!sounding) pills.push('<span class="pill warn">Nothing reaches a sound yet</span>');
  else if (!unheard.length) pills.push('<span class="pill ok">● every idea reaches a sound</span>');
  else pills.push(`<span class="pill warn">${unheard.map((o) => M.jackOf(o).out.idea).join(', ')} not heard</span>`);
  const free = Object.keys(rack.nodes).flatMap((id) => M.MODULE[id].ins.map((j) => `${id}.${j.id}`)).filter((r) => !rack.cables.some((c) => c.to === r)).length;
  if (free) pills.push(`<span class="pill">${free} free input${free > 1 ? 's' : ''}</span>`);
  $('pills').innerHTML = pills.join('');
}
function drawStatus() {
  const p = rack.places[rack.place], v = p.v, s = hush?.playing ? hush.state : null;
  $('here').textContent = `● ${p.name} · ${s ? s.key : M.NOTES[v['key.root']]} ${modeName(v['key.mode'])}`;
  const roles = formSections ?? (v['harmony.form'] === 'moments' ? ['moment'] : ['intro', 'statement', 'contrast', 'swell', 'return', 'coda']);
  const now = s?.form?.role, at = s?.form ? s.form.section - 1 : -1; // section is counted from 1;
  $('form').innerHTML = roles.map((r, i) => `<span class="${(at >= 0 ? i === at : r === now) ? 'on' : ''}">${esc(ROLE[r] ?? r)}</span>`).join('');
  const ids = Object.keys(rack.places), i = ids.indexOf(rack.place), next = ids[(i + 1) % ids.length];
  if (next === rack.place) { $('journey').innerHTML = ''; return; }
  try {
    const step = (pl) => { const d = definePlace('x', { root: pl.v['key.root'], mode: pl.v['key.mode'] }); return { root: d.root, mode: d.mode, scale: d.scale }; };
    const path = [step(p), ...modulationPath(step(p), step(rack.places[next]))];
    const name = (x) => `${NOTE_NAMES[x.root]} ${modeName(x.mode)}`;
    $('journey').innerHTML = `to ${esc(rack.places[next].name)}: ` + path.map((x, j) => `${j ? '<s></s>' : ''}<i class="${j === path.length - 1 ? 'end' : ''}"></i>${esc(name(x))}`).join('');
  } catch (e) { $('journey').textContent = ''; }
}
function say(t) { $('say').textContent = t; }

// open where the viewer left off
window.claude?.hot?.ready ? window.claude.hot.ready((d) => boot(d)) : boot(window.claude?.hot?.data ?? {});
