// Hush Studio: the rack on the page. Modules and patch rules are in modules.mjs, the game loader
// in patch.mjs; this file draws the rack, plays it through Hush Engine and keeps the patch.
import { create, VERSION as ENGINE } from 'hush-engine';
import { drone } from 'hush-drone';
import * as M from './modules.mjs';
import { options as patchOptions, link } from './patch.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEY = 'hush-studio:rack';
// musical ideas in the one accent, at different weights; control ideas in red
const COLOURS = { key: '#3554f0', chord: '#3554f0', phrase: '#3554f0', weather: '#3554f0', tension: '#ff5a1f', intensity: '#ff5a1f' };
const DASH = { key: '', chord: '', phrase: '6 4', weather: '1 5', tension: '', intensity: '6 4' };
const FRAMED = (() => { try { return window.top !== window.self; } catch (e) { return true; } })();

let rack, hush = null, unlink = null, undo = [], saveT = 0, placeT = 0;

// ---------- keeping the patch ----------
function boot(data) {
  try { rack = M.open(data?.rack ?? JSON.parse(localStorage.getItem(KEY))); } catch (e) { rack = M.example(); }
  window.claude?.hot?.snapshot?.(() => ({ rack }));
  build();
}
function keep() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(rack)); } catch (e) { /* private mode */ } }, 300);
}
let lastSnap = '';
function remember() {
  const s = JSON.stringify(rack);
  if (s === lastSnap) return;
  if (lastSnap) undo.push(lastSnap);
  if (undo.length > 40) undo.shift();
  lastSnap = s;
  $('undo').disabled = !undo.length;
}
function undoOnce() {
  if (!undo.length) return;
  lastSnap = undo.pop();
  rack = M.open(JSON.parse(lastSnap));
  $('undo').disabled = !undo.length;
  rebuildEngine(); build(false); say('Undone.');
}

// ---------- drawing the rack ----------
const pct = (k, v) => k.options ? k.options.findIndex(([x]) => x === v) / Math.max(1, k.options.length - 1) : (v - k.min) / (k.max - k.min);
const shown = (k, v) => k.options ? (k.options.find(([x]) => x === v)?.[1] ?? '') : k.zero && v === k.min ? k.zero : k.unit ? `${Math.round(v)} ${k.unit}` : k.max > 1 ? String(Math.round(v)) : `${Math.round(v * 100)}`;
const valueOf = (ref) => (M.knobOf(ref).scope === 'rack' ? rack.rack : rack.places[rack.place].v)[ref];

function knobHTML(m, k) {
  const ref = `${m.id}.${k.id}`;
  return `<div class="kn${k.scope === 'rack' ? ' rack' : ''}"><label id="l-${ref}">${esc(k.label)}</label>
    <div class="knob${k.options ? ' step' : ''}" role="slider" tabindex="0" id="k-${ref}" data-ref="${ref}" aria-labelledby="l-${ref}"
      title="${k.scope === 'rack' ? 'Shared by every place' : 'Each place has its own'}${k.options ? '. Tap to step' : '. Drag up or down'}; double-click to reset"></div>
    <output id="o-${ref}"></output></div>`;
}
function jackHTML(m, j, kind) {
  const ref = `${m.id}.${j.id}`, idea = kind === 'out' ? j.idea : j.accepts[0];
  const label = kind === 'out' ? M.IDEAS[j.idea].label : j.label;
  const what = kind === 'out' ? `${label} out` : `${label} in, takes ${j.accepts.join(' or ')}`;
  return `<button class="jack" data-ref="${ref}" data-kind="${kind}" data-idea="${idea}" id="j-${ref}" aria-label="${esc(m.name)}: ${esc(what)}"><span class="hole"><span class="led"></span></span>${esc(label)}</button>`;
}
// a maker's line for each unit, like the small print on real gear
const BADGE = { key: 'K-12', harmony: 'chord writer', phrase: 'melody 16', weather: 'slow air', voices: 'Hush Engine', guitar: 'Hush Drone', game: 'player one' };
const SCREENS = {
  key: '<div class="screen"><b id="s-key"></b><span id="s-key2"></span></div>',
  harmony: '<div class="screen"><b id="s-chord">–</b><span id="s-form">waiting for a key</span><div class="meter red" title="Tension"><i id="m-tension"></i></div></div>',
  phrase: '<div class="screen"><span id="s-phrase">waiting for chords</span><div class="dots" id="dots"></div></div>',
  weather: '<div class="screen"><b id="s-weather">still</b><div class="meter"><i id="m-weather"></i></div></div>',
  guitar: '<div class="screen"><b id="s-guitar">silent</b><span id="s-guitar2">patch a chord in to play</span></div>',
  voices: '<div class="screen"><b id="s-voices"></b><span id="s-voices2"></span></div>',
};
function moduleHTML(m) {
  return `<section class="mod ${m.row}" data-unit="${m.id}" style="--hp:${m.hp}" aria-label="${esc(m.name)}" id="m-${m.id}">
    <h2 title="${esc(m.about)}">${esc(m.name)}<small class="badge">${esc(BADGE[m.id] ?? '')}</small></h2>
    ${SCREENS[m.id] ?? ''}
    <div class="knobs">${m.knobs.map((k) => knobHTML(m, k)).join('')}</div>
    ${m.cues ? `<div class="cues">${m.cues.map((c) => `<button data-cue="${c}">${c[0].toUpperCase() + c.slice(1)}</button>`).join('')}</div>` : ''}
    <div class="jacks">
      ${m.ins.length ? `<div class="jg ins">${m.ins.map((j) => jackHTML(m, j, 'in')).join('')}</div>` : ''}
      ${m.outs.length ? `<div class="jg outs">${m.outs.map((j) => jackHTML(m, j, 'out')).join('')}</div>` : ''}
    </div></section>`;
}

function build(first = true) {
  if (first) {
    $('compose').innerHTML = M.MODULES.filter((m) => m.row === 'compose').map(moduleHTML).join('');
    $('sound').innerHTML = M.MODULES.filter((m) => m.row === 'sound').map(moduleHTML).join('');
    $('legend').innerHTML = Object.keys(COLOURS).map((k) => `<span><svg width="22" height="4"><line x1="1" y1="2" x2="21" y2="2" stroke="${COLOURS[k]}" stroke-width="2" stroke-dasharray="${DASH[k]}"/></svg>${k}</span>`).join('');
    $('ver').textContent = `${M.STUDIO_VERSION}, on Hush Engine ${ENGINE}`;
    bindRack();
    new ResizeObserver(drawWires).observe($('rack'));
    document.fonts?.ready.then(drawWires);
    lastSnap = JSON.stringify(rack);
  }
  $('name').value = rack.name;
  $('seed').value = rack.seed;
  drawPlaces(); drawKnobs(); drawLive(); drawWires(); drawScreens(); drawSnippet();
}

function drawKnobs() {
  for (const m of M.MODULES) for (const k of m.knobs) drawKnob(`${m.id}.${k.id}`);
}
function drawKnob(ref) {
  const k = M.knobOf(ref), v = valueOf(ref), el = $(`k-${ref}`);
  el.style.setProperty('--a', `${-135 + 270 * pct(k, v)}deg`);
  el.style.setProperty('--pv', pct(k, v).toFixed(3));
  el.setAttribute('aria-valuetext', shown(k, v));
  if (!k.options) { el.setAttribute('aria-valuemin', k.min); el.setAttribute('aria-valuemax', k.max); el.setAttribute('aria-valuenow', v); }
  $(`o-${ref}`).textContent = shown(k, v);
}

function drawPlaces() {
  const ids = Object.keys(rack.places);
  $('places').innerHTML = `<span class="lab">Places</span>` + ids.map((id) => {
    const on = id === rack.place;
    return `<button class="pl" data-place="${esc(id)}" aria-pressed="${on}">${esc(rack.places[id].name)}</button>`;
  }).join('') + `<button class="small" id="addPlace" title="A new place, starting from this one">+ place</button>
    <button class="small" id="renamePlace">Rename</button>${ids.length > 1 ? '<button class="small" id="delPlace">Remove</button>' : ''}<span id="travel"></span>`;
}

function drawLive() {
  const live = M.liveOutputs(rack.cables), heard = M.liveInputs(rack.cables);
  document.querySelectorAll('.jack').forEach((j) => j.classList.toggle('live', j.dataset.kind === 'out' ? live.has(j.dataset.ref) : heard.has(j.dataset.ref)));
}

// ---------- cables ----------
const centre = (ref) => {
  const h = $(`j-${ref}`)?.querySelector('.hole'), r = $('rack').getBoundingClientRect();
  if (!h) return null;
  const b = h.getBoundingClientRect();
  return [b.left + b.width / 2 - r.left, b.top + b.height / 2 - r.top];
};
function wire(a, b, idea, cls = '') {
  const [x1, y1] = a, [x2, y2] = b, d = Math.hypot(x2 - x1, y2 - y1), sag = Math.min(90, 16 + d * 0.18);
  const p = `M${x1},${y1} C${x1},${y1 + sag} ${x2},${y2 + sag} ${x2},${y2}`, c = COLOURS[idea] ?? 'var(--ink)';
  return `<g class="${cls}"><path d="${p}" stroke="#000" stroke-opacity=".35" stroke-width="4.5"/><path d="${p}" stroke="${c}" stroke-width="2" stroke-dasharray="${DASH[idea] ?? ''}"/>
    <circle cx="${x1}" cy="${y1}" r="4" fill="${c}"/><circle cx="${x2}" cy="${y2}" r="4" fill="${c}"/></g>`;
}
let drag = null; // { anchor: ref, kind: 'out'|'in', idea, x, y, moved, lifted }
function drawWires() {
  const live = M.liveOutputs(rack.cables);
  let s = '';
  for (const c of rack.cables) {
    const a = centre(c.from), b = centre(c.to);
    if (a && b) s += wire(a, b, M.jackOf(c.from).out.idea, live.has(c.from) ? '' : 'dead');
  }
  if (drag) { const a = centre(drag.anchor); if (a) s += wire(a, [drag.x, drag.y], drag.idea); }
  $('wires').innerHTML = s;
}
function compatible(ref, kind) {
  if (!drag || ref === drag.anchor) return false;
  return drag.kind === 'out' ? kind === 'in' && M.fits(drag.anchor, ref) : kind === 'out' && M.fits(ref, drag.anchor);
}
function markTargets() {
  $('rack').classList.toggle('dragging', !!drag);
  document.querySelectorAll('.jack').forEach((j) => {
    j.classList.toggle('ok', compatible(j.dataset.ref, j.dataset.kind));
    j.classList.toggle('anchor', drag?.anchor === j.dataset.ref);
  });
}
function startDrag(el, x, y) {
  const ref = el.dataset.ref, kind = el.dataset.kind;
  const plugged = kind === 'in' && rack.cables.find((c) => c.to === ref);
  if (plugged) {
    // lift the cable from this input and carry it from its source
    rack.cables = rack.cables.filter((c) => c !== plugged);
    drag = { anchor: plugged.from, kind: 'out', idea: M.jackOf(plugged.from).out.idea, x, y, moved: false, lifted: true };
    changed(); say('Cable lifted. Drop it on another input, or anywhere else to unplug it.');
  } else {
    drag = { anchor: ref, kind, idea: el.dataset.idea, x, y, moved: false, lifted: false };
    say(kind === 'out' ? `Carrying ${M.IDEAS[el.dataset.idea].label}. Bright jacks can take it.` : 'Find an output for this input.');
  }
  markTargets(); drawWires();
}
function finish(target) {
  if (!drag) return;
  if (target && compatible(target.dataset.ref, target.dataset.kind)) {
    const from = drag.kind === 'out' ? drag.anchor : target.dataset.ref, to = drag.kind === 'out' ? target.dataset.ref : drag.anchor;
    rack.cables = rack.cables.filter((c) => c.to !== to).concat({ from, to });
    drag = null; changed(); say(`Patched ${M.IDEAS[M.jackOf(from).out.idea].label} into ${M.MODULE[to.split('.')[0]].name}.`);
  } else {
    if (drag.lifted) say('Unplugged.'); else say('Drag from a jack to a jack to patch. Tap a plugged input to lift its cable.');
    drag = null;
  }
  markTargets(); drawWires();
}
function relPoint(e) { const r = $('rack').getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

function bindRack() {
  const rackEl = $('rack');
  rackEl.addEventListener('pointerdown', (e) => {
    const jack = e.target.closest('.jack');
    if (drag && !drag.held) { // armed by a tap: this tap connects or cancels
      e.preventDefault(); finish(jack); return;
    }
    if (!jack) return;
    e.preventDefault();
    const [x, y] = relPoint(e);
    startDrag(jack, x, y);
    drag && (drag.held = true, drag.start = [e.clientX, e.clientY]);
  });
  let edge = 0, edgeRaf = 0, lastPt = null;
  const scrollEdge = () => {
    edgeRaf = 0;
    if (!drag || !edge || !lastPt) return;
    scrollBy(0, edge); [drag.x, drag.y] = relPoint(lastPt); drawWires();
    edgeRaf = requestAnimationFrame(scrollEdge);
  };
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    lastPt = { clientX: e.clientX, clientY: e.clientY };
    // near the top or bottom of the window, scroll so a far jack can be reached
    edge = e.clientY > innerHeight - 48 ? 14 : e.clientY < 48 ? -14 : 0;
    if (edge && !edgeRaf) edgeRaf = requestAnimationFrame(scrollEdge);
    [drag.x, drag.y] = relPoint(e);
    if (drag.held && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) > 6) drag.moved = true;
    drawWires();
  });
  addEventListener('pointerup', (e) => {
    edge = 0;
    if (!drag?.held) return;
    if (!drag.moved) { drag.held = false; return; } // a tap: stay armed for the next tap
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.jack');
    finish(el);
  });
  document.addEventListener('pointerdown', (e) => { if (drag && !drag.held && !e.target.closest('#rack')) finish(null); });
  rackEl.addEventListener('keydown', (e) => {
    const jack = e.target.closest('.jack');
    if (jack && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (drag) finish(jack);
      else { const c = centre(jack.dataset.ref); startDrag(jack, c[0] + 30, c[1] + 60); }
    } else if (jack && (e.key === 'Delete' || e.key === 'Backspace')) {
      const n = rack.cables.length;
      rack.cables = rack.cables.filter((c) => c.to !== jack.dataset.ref && c.from !== jack.dataset.ref);
      if (rack.cables.length !== n) { changed(); say('Unplugged.'); }
    } else if (e.key === 'Escape' && drag) finish(null);
  });

  // knobs
  rackEl.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.knob');
    if (!el) return;
    e.preventDefault(); el.focus();
    el.setPointerCapture(e.pointerId);
    const ref = el.dataset.ref, k = M.knobOf(ref), y0 = e.clientY, v0 = valueOf(ref);
    let moved = false;
    const move = (ev) => {
      const dy = y0 - ev.clientY;
      if (Math.abs(dy) > 4) moved = true;
      if (!moved) return;
      if (k.options) { const i0 = k.options.findIndex(([x]) => x === v0); setKnob(ref, k.options[Math.max(0, Math.min(k.options.length - 1, i0 + Math.round(dy / 24)))][0]); }
      else setKnob(ref, v0 + (dy / 160) * (k.max - k.min) * (ev.shiftKey ? 0.2 : 1));
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      if (!moved && k.options) { const i = k.options.findIndex(([x]) => x === valueOf(ref)); setKnob(ref, k.options[(i + 1) % k.options.length][0]); }
      remember();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  rackEl.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.knob'); if (!el) return;
    const ref = el.dataset.ref; setKnob(ref, M.knobOf(ref).value); remember();
  });
  rackEl.addEventListener('keydown', (e) => {
    const el = e.target.closest('.knob'); if (!el) return;
    const ref = el.dataset.ref, k = M.knobOf(ref), v = valueOf(ref);
    const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setKnob(ref, k.options ? k.options[e.key === 'Home' ? 0 : k.options.length - 1][0] : e.key === 'Home' ? k.min : k.max); remember(); return; }
    if (!dir) return;
    e.preventDefault();
    if (k.options) { const i = k.options.findIndex(([x]) => x === v); setKnob(ref, k.options[Math.max(0, Math.min(k.options.length - 1, i + Math.sign(dir)))][0]); }
    else setKnob(ref, v + dir * (k.step >= 1 ? k.step : (k.max - k.min) / 50) * (e.shiftKey ? 5 : 1));
    remember();
  });
  rackEl.addEventListener('click', (e) => {
    const cue = e.target.closest('[data-cue]');
    if (cue) { if (hush?.playing) { hush.cue(cue.dataset.cue); say(`Cue: ${cue.dataset.cue}, on the next beat, over the chord.`); } else say('Press Play to hear cues.'); }
  });
}

function setKnob(ref, value) {
  const k = M.knobOf(ref);
  if (!k.options) value = Math.min(k.max, Math.max(k.min, Math.round(value / k.step) * k.step));
  value = k.options ? value : +value.toFixed(3);
  const where = k.scope === 'rack' ? rack.rack : rack.places[rack.place].v;
  if (where[ref] === value) return;
  where[ref] = value;
  drawKnob(ref); keep(); drawSnippet();
  if (!hush) { drawScreens(); return; }
  if (k.scope === 'rack') {
    if (ref === 'game.intensity') hush.setIntensity(value);
    else if (ref === 'game.volume') hush.setVolume(value);
    else if (ref === 'guitar.depth') relink();
    else hush.setMix(M.mixOf(rack, rack.cables));
  } else {
    clearTimeout(placeT);
    placeT = setTimeout(() => { hush.addPlace(rack.place, M.placeOf(rack.places[rack.place])); drawScreens(); }, 120);
  }
}

function changed() {
  remember(); keep(); drawLive(); drawSnippet();
  if (hush) { hush.setMix(M.mixOf(rack, rack.cables)); relink(); }
  drawScreens();
}
function relink() { unlink?.(); unlink = hush ? link(hush, M.compile(rack)) : null; }

// ---------- places ----------
$('places').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.place) return goTo(b.dataset.place);
  if (b.id === 'addPlace') {
    const n = Object.keys(rack.places).length + 1;
    let id = `place-${n}`, i = n; while (rack.places[id]) id = `place-${++i}`;
    rack.places[id] = { name: `Place ${i}`, v: { ...rack.places[rack.place].v } };
    hush?.addPlace(id, M.placeOf(rack.places[id]));
    remember(); keep(); goTo(id); rename();
  }
  if (b.id === 'renamePlace') rename();
  if (b.id === 'delPlace') {
    const ids = Object.keys(rack.places); if (ids.length < 2) return;
    const gone = rack.place; delete rack.places[gone];
    remember(); keep(); goTo(ids.find((x) => x !== gone));
    say(`Removed ${gone}. Undo brings it back.`);
  }
});
function goTo(id) {
  if (!rack.places[id]) return;
  const was = rack.place; rack.place = id;
  keep(); drawPlaces(); drawKnobs(); drawScreens(); drawSnippet();
  if (hush && was !== id) { hush.transition(id, { at: 'bar' }); say(`Travelling to ${rack.places[id].name} on the next bar, through the keys between.`); }
}
function rename() {
  const btn = document.querySelector(`#places [data-place="${CSS.escape(rack.place)}"]`); if (!btn) return;
  btn.innerHTML = `<input value="${esc(rack.places[rack.place].name)}" aria-label="Place name" maxlength="24">`;
  const inp = btn.querySelector('input'); inp.focus(); inp.select();
  const done = () => { const v = inp.value.trim(); if (v) rack.places[rack.place].name = v; remember(); keep(); drawPlaces(); drawSnippet(); if (hush) hush.addPlace(rack.place, M.placeOf(rack.places[rack.place])); };
  inp.addEventListener('blur', done, { once: true });
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); inp.blur(); } e.stopPropagation(); });
  btn.addEventListener('click', (e) => e.stopPropagation(), { once: true });
}

// ---------- sound ----------
let strikeT = 0;
function makeEngine() {
  const patch = M.compile(rack);
  const opts = patchOptions(patch, {
    plugins: { guitar: drone },
    pluginOptions: { guitar: { gain: 0.45, onPlay: ({ notes }) => guitarPlayed(notes) } },
  });
  hush = create({ ...opts, place: rack.place });
  hush.setIntensity(patch.intensity, { ramp: 0 });
  unlink = link(hush, patch);
  hush.on('chord', () => { flash('harmony.chord'); });
  hush.on('phrase', (p) => { if (p.played !== false && !p.rest) { flash('phrase.phrase'); drawPhrase(p.degrees); } });
  hush.on('transition', (t) => { $('travel').textContent = t.stage === 'start' ? `travelling to ${rack.places[t.to]?.name ?? t.to}…` : ''; });
  hush.on('loaderror', (e) => { if (e.plugin) say(`The Drone could not load (${e.error}). Hush plays on without it.`); });
}
function rebuildEngine() {
  if (!hush) return;
  const was = hush.playing;
  unlink?.(); hush.dispose(); hush = null; unlink = null;
  if (was) { makeEngine(); hush.start(); }
}
function togglePlay() {
  if (!hush) makeEngine();
  if (hush.playing) { hush.stop(); say('Stopped.'); } else { hush.start(); say('Playing. Turn a knob or move a cable and you hear it.'); }
  const on = hush.playing;
  for (const b of [$('play')]) { b.setAttribute('aria-pressed', on); b.textContent = on ? 'Stop' : 'Play'; }
  if (on) tick();
}
function guitarPlayed(notes) {
  flash('guitar.chord');
  $('s-guitar').textContent = notes.map((n) => M.NOTES[n % 12] + (Math.floor(n / 12) - 1)).join(' ');
  clearTimeout(strikeT);
}
function flash(ref) {
  const led = $(`j-${ref}`)?.querySelector('.led'); if (!led) return;
  led.classList.add('on'); setTimeout(() => led.classList.remove('on'), 260);
}
function drawPhrase(degrees) {
  const ds = (degrees || []).slice(0, 16);
  $('dots').innerHTML = ds.map((d) => (d == null ? '<i style="height:2px;opacity:.3"></i>' : `<i style="height:${Math.max(3, Math.min(30, 12 + d * 3))}px"></i>`)).join('');
}

const ROLE = { intro: 'intro', statement: 'statement', contrast: 'contrast', swell: 'swell', breakdown: 'breakdown', return: 'return', coda: 'coda', moment: 'a still moment' };
function drawScreens() {
  const p = rack.places[rack.place], v = p.v, heard = M.liveInputs(rack.cables), live = M.liveOutputs(rack.cables);
  const s = hush?.playing ? hush.state : null;
  const modeLabel = M.MODULE.key.knobs[1].options.find(([x]) => x === v['key.mode'])[1];
  $('s-key').textContent = s ? `${s.key} ${modeLabel.toLowerCase()}` : `${M.NOTES[v['key.root']]} ${modeLabel.toLowerCase()}`;
  $('s-key2').textContent = `${s ? Math.round(s.tempo) : v['key.tempo']} bpm · ${s ? s.meter : `${v['key.meter']}/4`}`;
  if (!live.has('harmony.chord')) { $('s-chord').textContent = '–'; $('s-form').textContent = 'waiting for a key'; $('m-tension').style.width = '0'; }
  else if (s) {
    $('s-chord').textContent = s.chordName || '–';
    $('s-form').textContent = s.form ? `${ROLE[s.form.role] ?? s.form.role}${s.form.cadence ? `, heading for a ${s.form.cadence} cadence` : ''}` : s.section;
    $('m-tension').style.width = `${Math.round((s.tension ?? s.intensity) * 100)}%`;
  } else { $('s-chord').textContent = v['harmony.harmony'] === 'colour' ? 'colour chords' : 'plain chords'; $('s-form').textContent = `a ${v['harmony.form']}`; }
  if (!live.has('phrase.phrase')) { $('s-phrase').textContent = 'waiting for chords'; $('dots').innerHTML = ''; } else if (!s) $('s-phrase').textContent = 'ready to write melody';
  else $('s-phrase').textContent = s.resting ? 'resting this section' : 'the last phrase';
  if (s) { const w = s.weather; $('s-weather').textContent = w > 0.35 ? 'clearing' : w < -0.35 ? 'closing in' : 'turning'; $('m-weather').style.width = `${Math.round((w + 1) * 50)}%`; }
  else { $('s-weather').textContent = v['weather.weather'] < 0.1 ? 'still' : 'drifting'; $('m-weather').style.width = `${Math.round(v['weather.weather'] * 100)}%`; }
  const parts = M.MODULE.voices.ins.filter((j) => heard.has(`voices.${j.id}`)).map((j) => j.label);
  $('s-voices').textContent = `${v['voices.style']} in a ${v['voices.room']}`;
  $('s-voices2').textContent = parts.length ? `playing ${parts.join(', ')}` : 'nothing patched in';
  if (!heard.has('guitar.chord')) { $('s-guitar').textContent = 'silent'; $('s-guitar2').textContent = 'patch a chord in to play'; }
  else {
    const mods = rack.cables.filter((c) => M.jackOf(c.to)?.in?.mod && heard.has(c.to)).map((c) => `${M.jackOf(c.from).out.idea} turns ${M.jackOf(c.to).in.mod}`);
    if (!s) $('s-guitar').textContent = 'ready';
    $('s-guitar2').textContent = mods.length ? mods.join(', ') : 'playing every chord';
  }
}
let ticking = false;
function tick() {
  if (ticking) return; ticking = true;
  const loop = () => { if (!hush?.playing) { ticking = false; drawScreens(); return; } drawScreens(); setTimeout(loop, 400); };
  loop();
}

// ---------- header, export, open ----------
$('play').addEventListener('click', togglePlay);
$('undo').addEventListener('click', undoOnce);
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.target.closest('input,textarea')) { e.preventDefault(); undoOnce(); } });
$('name').addEventListener('input', () => { rack.name = $('name').value.slice(0, 40) || 'Untitled'; keep(); drawSnippet(); });
$('name').addEventListener('change', remember);
$('seed').addEventListener('change', () => { const n = Math.floor(+$('seed').value); if (!Number.isFinite(n) || n < 0) { $('seed').value = rack.seed; return; } setSeed(n); });
$('dice').addEventListener('click', () => setSeed(Math.floor(Math.random() * 99999)));
function setSeed(n) { rack.seed = n >>> 0; $('seed').value = rack.seed; remember(); keep(); drawSnippet(); rebuildEngine(); say(`Seed ${rack.seed}: the same patch, played by a different composer.`); }

function fileName() { return `${(rack.name || 'patch').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'patch'}.hush.json`; }
$('exportBtn').addEventListener('click', () => { $('exportText').value = JSON.stringify(M.compile(rack), null, 2); $('copied').textContent = ''; $('save').hidden = FRAMED; $('exportDlg').showModal(); });
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('exportText').value); $('copied').textContent = 'Copied.'; }
  catch (e) { $('exportText').select(); $('copied').textContent = 'Select all and copy.'; }
});
$('save').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([$('exportText').value], { type: 'application/json' }));
  a.download = fileName(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('openBtn').addEventListener('click', () => { $('openErr').textContent = ''; $('openDlg').showModal(); });
function openRack(r, how) { rack = r; remember(); keep(); rebuildEngine(); build(false); $('openDlg').close(); say(how); }
$('openGo').addEventListener('click', () => {
  try { openRack(M.open(JSON.parse($('openText').value)), 'Patch opened.'); } catch (e) { $('openErr').textContent = e instanceof SyntaxError ? 'That isn’t valid JSON.' : e.message; }
});
$('file').addEventListener('change', async () => {
  const f = $('file').files[0]; if (!f) return;
  try { openRack(M.open(JSON.parse(await f.text())), `Opened ${f.name}.`); } catch (e) { $('openErr').textContent = `Couldn’t open ${f.name}: ${e.message}`; }
  $('file').value = '';
});
$('example').addEventListener('click', () => openRack(M.example(), 'The ship example: a hold and a deck.'));
$('blank').addEventListener('click', () => openRack(M.blank(), 'An empty rack. Start by patching Key into Harmony.'));

function drawSnippet() {
  const ids = Object.keys(rack.places), other = ids.find((x) => x !== rack.place) ?? rack.place;
  $('snippet').textContent = `import { create } from 'hush-engine';
import { drone } from 'hush-drone';
import { load } from 'hush-studio';

const patch = await (await fetch('${fileName()}')).json();
const hush = load(create, patch, { plugins: { guitar: drone } });
button.onclick = () => hush.start();
hush.transition('${other}');   // places: ${ids.join(', ')}`;
}
function say(t) { $('status').textContent = t; }
addEventListener('resize', drawWires);

// open where the viewer left off
window.claude?.hot?.ready ? window.claude.hot.ready((d) => boot(d)) : boot(window.claude?.hot?.data ?? {});
