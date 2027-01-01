/**
 * Hush Studio's modules, as data, and the rules for what a patch means.
 *
 * A module has knobs and jacks. Cables carry musical ideas, not voltages:
 *
 *   key      the key and the mode           (from Key)
 *   chord    the chord sounding, in key     (from Harmony, which needs a key)
 *   phrase   the melody's phrases           (from Phrase, which needs a chord)
 *   weather  the slow weather and the air   (from Weather)
 *   tension  how far the form has climbed   (from Harmony)
 *   intensity what the game asks for        (from Game)
 *
 * The first four are musical: a sound module only plays what reaches it, and what reaches it
 * always comes from Hush, so every patch stays in key. The last three are control ideas: they
 * can turn a sound module's knob as the music moves.
 *
 * Nothing here touches audio or the page. compile() turns a map (called a rack in the code,
 * from Studio's first design) into a patch: plain create()
 * options for Hush Engine, plus the links that patch.mjs plays in a game.
 */

export const IDEAS = {
  key: { label: 'key', music: true },
  chord: { label: 'chord', music: true },
  phrase: { label: 'phrase', music: true },
  weather: { label: 'weather', music: true },
  tension: { label: 'tension', music: false },
  intensity: { label: 'intensity', music: false },
};
const CONTROL = ['tension', 'intensity', 'weather'];

export const NOTES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const MODES = ['lydian', 'ionian', 'mixolydian', 'dorian', 'aeolian', 'majpenta', 'minpenta'];
const MODE_LABELS = ['Lydian', 'Major', 'Mixolydian', 'Dorian', 'Minor', 'Pentatonic', 'Minor penta'];
export const STYLES = ['glass', 'felt', 'tape', 'choir', 'chime', 'deep', 'pulse', 'kalimba', 'harp', 'vibes', 'cathedral', 'crystal', 'nocturne', 'airports'];
export const ROOMS = ['chamber', 'hall', 'cathedral', 'cave', 'space'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// knob: { id, label, value, min, max, step } or { id, label, value, options: [[value, label]] }.
// scope 'place' (default): each place has its own. 'rack': one for the whole patch.
const pick = (values, labels = values.map((v) => cap(String(v)))) => values.map((v, i) => [v, labels[i]]);
const unit = (id, label, value, more = {}) => ({ id, label, value, min: 0, max: 1, step: 0.01, ...more });

export const MODULES = [
  {
    id: 'key', name: 'Key', does: 'idea', row: 'compose', hp: 8,
    about: 'Where the music lives: its key, mode, tempo and time.',
    knobs: [
      { id: 'root', label: 'Key', value: 2, options: NOTES.map((n, i) => [i, n]) },
      { id: 'mode', label: 'Mode', value: 'dorian', options: pick(MODES, MODE_LABELS) },
      { id: 'tempo', label: 'Tempo', value: 50, min: 30, max: 120, step: 1, unit: 'bpm' },
      { id: 'meter', label: 'Time', value: 4, options: [[3, '3/4'], [4, '4/4'], [5, '5/4']] },
    ],
    ins: [],
    outs: [{ id: 'key', idea: 'key' }],
  },
  {
    id: 'harmony', name: 'Harmony', does: 'idea', row: 'compose', hp: 8,
    about: 'Writes the chords in the key it is given, and the form they move through.',
    knobs: [
      { id: 'harmony', label: 'Chords', value: 'colour', options: [['plain', 'Plain'], ['colour', 'Colour']] },
      { id: 'form', label: 'Form', value: 'journey', options: [['journey', 'Journey'], ['moments', 'Moments']] },
      unit('arc', 'Arc', 0.3),
      { id: 'theme', label: 'Theme', value: 0, options: [[0, 'Off'], [1, 'On']] },
    ],
    ins: [{ id: 'key', label: 'key', accepts: ['key'] }],
    outs: [{ id: 'chord', idea: 'chord' }, { id: 'tension', idea: 'tension' }],
  },
  {
    id: 'phrase', name: 'Phrase', does: 'idea', row: 'compose', hp: 8,
    about: 'Melody over the chords it is given: how busy, how cyclic, how often it rests.',
    knobs: [
      unit('density', 'Busy', 0.25),
      { id: 'cycle', label: 'Cycle', value: 0, min: 0, max: 15, step: 1, zero: 'Off' },
      unit('breath', 'Rests', 0.15),
      { id: 'motif', label: 'Motif', value: 1, options: [[0, 'Off'], [1, 'On']] },
    ],
    ins: [{ id: 'chord', label: 'chord', accepts: ['chord'] }],
    outs: [{ id: 'phrase', idea: 'phrase' }],
  },
  {
    id: 'weather', name: 'Weather', does: 'idea', row: 'compose', hp: 8,
    about: 'Slow changes in the air: light, distance, wind and how much it all drifts.',
    knobs: [
      unit('weather', 'Drift', 0.5),
      unit('bright', 'Light', 0.45),
      unit('space', 'Distance', 0.85),
      unit('noise', 'Wind', 0.35),
    ],
    ins: [],
    outs: [{ id: 'weather', idea: 'weather' }],
  },
  {
    id: 'voices', name: 'Hush voices', does: 'sound', row: 'sound', hp: 12,
    about: 'Hush Engine’s own instruments. Each dot on its edge lets an idea be heard.',
    knobs: [
      { id: 'style', label: 'Instruments', value: 'glass', options: pick(STYLES) },
      { id: 'room', label: 'Room', value: 'hall', options: pick(ROOMS) },
      unit('gentle', 'Gentle', 0),
      unit('level', 'Level', 0.9, { scope: 'rack' }),
    ],
    ins: [
      { id: 'key', label: 'drone', accepts: ['key'], layers: ['drone'] },
      { id: 'chord', label: 'pad', accepts: ['chord'], layers: ['pad'] },
      { id: 'phrase', label: 'melody', accepts: ['phrase'], layers: ['bells', 'motion', 'blips', 'pulse', 'loops'] },
      { id: 'weather', label: 'air', accepts: ['weather'], layers: ['wind', 'texture'] },
    ],
    outs: [],
  },
  {
    id: 'guitar', name: 'Drone', does: 'sound', row: 'sound', hp: 12, plugin: 'guitar',
    about: 'Hush Drone: six modelled strings, two amps, tape echo. Plays every chord it is sent.',
    knobs: [
      unit('drive', 'Drive', 0.7), unit('howl', 'Howl', 0.22), unit('detune', 'Beating', 0.35),
      unit('dark', 'Dark', 0.55), unit('echo', 'Echo', 0.5), unit('room', 'Hold', 0.5),
      unit('level', 'Level', 0.7, { scope: 'rack' }),
      unit('depth', 'Mod depth', 0.35, { scope: 'rack' }),
    ],
    ins: [
      { id: 'chord', label: 'chord', accepts: ['chord'] },
      { id: 'drive', label: 'drive', accepts: CONTROL, mod: 'drive' },
      { id: 'howl', label: 'howl', accepts: CONTROL, mod: 'howl' },
      { id: 'echo', label: 'echo', accepts: CONTROL, mod: 'echo' },
    ],
    outs: [],
  },
  {
    id: 'game', name: 'Game', does: 'control', row: 'sound', hp: 8,
    about: 'Stands in for your game: how intense things are, and cues for its moments.',
    knobs: [
      unit('intensity', 'Intensity', 0.3, { scope: 'rack' }),
      unit('volume', 'Volume', 0.6, { scope: 'rack' }),
    ],
    ins: [],
    outs: [{ id: 'intensity', idea: 'intensity' }],
    cues: ['discover', 'reward', 'danger', 'secret'],
  },
  {
    id: 'clock', name: 'Clock', does: 'display', row: 'sound', hp: 6,
    about: 'Where the music is, like the transport on a synth: bar, beat and step, the phrase and the chord under way. It only watches; nothing goes in or out.',
    knobs: [], ins: [], outs: [],
  },
];
export const MODULE = Object.fromEntries(MODULES.map((m) => [m.id, m]));

export const jackOf = (ref) => {
  const [m, j] = ref.split('.');
  const mod = MODULE[m];
  return mod && (mod.outs.find((o) => o.id === j) ? { mod, out: mod.outs.find((o) => o.id === j) } : mod.ins.find((i) => i.id === j) ? { mod, in: mod.ins.find((i) => i.id === j) } : null);
};

/** Can a cable go from this output to this input? */
export function fits(from, to) {
  const a = jackOf(from), b = jackOf(to);
  return !!(a?.out && b?.in && a.mod !== b.mod && b.in.accepts.includes(a.out.idea));
}

/** Where each node sits on the map when nothing says otherwise (top-left corner, map units). */
export const LAYOUT = {
  key: { x: 40, y: 140 }, harmony: { x: 320, y: 60 }, weather: { x: 320, y: 300 }, phrase: { x: 600, y: 20 },
  voices: { x: 900, y: 100 }, guitar: { x: 900, y: 320 },
  game: { x: 40, y: 360 }, clock: { x: 1200, y: 120 },
};
/** Studio's first layout, where lines ran behind nodes. Kept so an untouched one can be recognised. */
export const OLD_LAYOUT = {
  key: { x: 40, y: 40 }, weather: { x: 40, y: 260 },
  harmony: { x: 320, y: 40 }, phrase: { x: 600, y: 220 },
  guitar: { x: 900, y: 40 }, voices: { x: 900, y: 260 },
  game: { x: 1180, y: 40 }, clock: { x: 1180, y: 220 },
};
export const sameSpots = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((id) => b[id] && a[id].x === b[id].x && a[id].y === b[id].y);
/** The same nodes in two columns, for a phone held upright. */
export const NARROW = {
  key: { x: 20, y: 20 }, weather: { x: 20, y: 400 }, harmony: { x: 300, y: 20 }, phrase: { x: 20, y: 200 },
  voices: { x: 300, y: 240 }, guitar: { x: 300, y: 460 }, game: { x: 20, y: 600 }, clock: { x: 300, y: 680 },
};
export const defaultNodes = () => JSON.parse(JSON.stringify(LAYOUT));

/** A new map: one place with every knob at its default, every node, and no lines. */
export function blank(name = 'Untitled') {
  return { name, seed: 1, place: 'one', places: { one: { name: 'One', v: placeDefaults() } }, rack: rackDefaults(), nodes: defaultNodes(), cables: [] };
}
export function placeDefaults() {
  const v = {};
  for (const m of MODULES) for (const k of m.knobs) if (k.scope !== 'rack') v[`${m.id}.${k.id}`] = k.value;
  return v;
}
export function rackDefaults() {
  const v = {};
  for (const m of MODULES) for (const k of m.knobs) if (k.scope === 'rack') v[`${m.id}.${k.id}`] = k.value;
  return v;
}
export const knobOf = (ref) => { const [m, k] = ref.split('.'); return MODULE[m]?.knobs.find((x) => x.id === k); };

/**
 * Which outputs carry something. Key, Weather and Game always do; Harmony's need a key coming
 * in, and Phrase needs a chord. Returns a Set of live output refs ('harmony.chord', …).
 */
export function liveOutputs(cables) {
  const into = Object.fromEntries(cables.map((c) => [c.to, c.from]));
  const live = new Set(['key.key', 'weather.weather', 'game.intensity']);
  const needs = { 'harmony.chord': 'harmony.key', 'harmony.tension': 'harmony.key', 'phrase.phrase': 'phrase.chord' };
  for (let changed = true; changed;) {
    changed = false;
    for (const [out, input] of Object.entries(needs)) if (!live.has(out) && live.has(into[input])) { live.add(out); changed = true; }
  }
  return live;
}

/** The inputs that are hearing something live. */
export function liveInputs(cables) {
  const live = liveOutputs(cables);
  return new Set(cables.filter((c) => live.has(c.from)).map((c) => c.to));
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';

/** One place in Hush Engine's terms, from its knob values. */
export function placeOf(p, hasGuitar = true) {
  const v = { ...placeDefaults(), ...p.v };
  const out = {
    name: p.name,
    root: v['key.root'], mode: v['key.mode'], tempo: v['key.tempo'], meter: v['key.meter'],
    harmony: v['harmony.harmony'], form: v['harmony.form'], arc: v['harmony.arc'], theme: !!v['harmony.theme'],
    density: v['phrase.density'], cycle: v['phrase.cycle'] >= 5 ? v['phrase.cycle'] : 0, breath: v['phrase.breath'],
    weather: v['weather.weather'], bright: v['weather.bright'], space: v['weather.space'], noise: v['weather.noise'],
    style: v['voices.style'], room: v['voices.room'], gentle: v['voices.gentle'],
  };
  if (v['phrase.motif']) out.motif = true;
  if (hasGuitar) out.plugins = { guitar: Object.fromEntries(MODULE.guitar.knobs.filter((k) => k.scope !== 'rack').map((k) => [k.id, v[`guitar.${k.id}`]])) };
  return out;
}

/** The engine's mix for a set of cables: a layer sounds only when the idea it plays reaches it. */
export function mixOf(rack, cables) {
  const heard = liveInputs(cables), mix = {};
  const lv = rack.rack['voices.level'] ?? 0.9;
  for (const j of MODULE.voices.ins) for (const layer of j.layers) mix[layer] = heard.has(`voices.${j.id}`) ? lv : 0;
  mix.guitar = heard.has('guitar.chord') ? rack.rack['guitar.level'] ?? 0.7 : 0;
  return mix;
}

/** Control links: an idea turning a plug-in's knob as the music moves. */
export function linksOf(rack, cables) {
  const heard = liveInputs(cables), depth = rack.rack['guitar.depth'] ?? 0.35, out = [];
  for (const c of cables) {
    const j = jackOf(c.to);
    if (!j?.in?.mod || !heard.has(c.to)) continue;
    out.push({ from: jackOf(c.from).out.idea, to: `${j.mod.plugin}.${j.in.mod}`, amount: Math.round(depth * 100) / 100 });
  }
  return out;
}

export const PATCH_FORMAT = 'hush-studio-patch';
export const STUDIO_VERSION = '0.1.0';

/**
 * A rack as a patch: plain Hush Engine create() options under `options`, the plug-ins it uses,
 * the control links, and the rack itself so Studio can open it again.
 */
export function compile(rack) {
  const ids = {}, places = {};
  const guitar = !rack.nodes || !!rack.nodes.guitar;
  for (const [id, p] of Object.entries(rack.places)) places[ids[id] = slug(id)] = placeOf(p, guitar);
  const options = {
    seed: rack.seed, composer: 'deep',
    place: ids[rack.place] || Object.values(ids)[0],
    places, mix: mixOf(rack, rack.cables),
    volume: clamp(rack.rack['game.volume'] ?? 0.6, 0, 1),
  };
  return {
    format: PATCH_FORMAT, version: 1, name: rack.name, studio: STUDIO_VERSION, engine: '>=1.3',
    options,
    intensity: rack.rack['game.intensity'] ?? 0.3,
    plugins: guitar ? { guitar: { from: 'hush-drone', url: 'https://github.com/charlfourie/hush-drone' } } : {},
    links: linksOf(rack, rack.cables),
    rack: JSON.parse(JSON.stringify(rack)),
  };
}

/** Open a patch (or an older rack) for editing, filling in anything missing. */
export function open(patch) {
  if (!patch || typeof patch !== 'object') throw new TypeError('Not a Hush Studio patch.');
  const r = patch.format === PATCH_FORMAT || !patch.places ? patch.rack ?? patch : patch; // a patch, or the editor's own state
  if (!r.places || typeof r.places !== 'object' || !Object.keys(r.places).length) throw new TypeError('This patch has no places.');
  const rack = blank(String(r.name ?? patch.name ?? 'Untitled'));
  rack.seed = Number.isFinite(+r.seed) ? +r.seed >>> 0 : 1;
  rack.places = {};
  for (const [id, p] of Object.entries(r.places)) {
    const v = placeDefaults();
    for (const [k, x] of Object.entries(p?.v ?? {})) if (k in v && valid(k, x)) v[k] = x;
    rack.places[slug(id)] = { name: String(p?.name ?? id).slice(0, 40), v };
  }
  rack.place = rack.places[slug(r.place ?? '')] ? slug(r.place) : Object.keys(rack.places)[0];
  for (const [k, x] of Object.entries(r.rack ?? {})) if (k in rack.rack && valid(k, x)) rack.rack[k] = x;
  // node positions; a patch from before the map has none, so every node goes where it usually sits
  if (r.nodes && typeof r.nodes === 'object') {
    rack.nodes = {};
    for (const [id, n] of Object.entries(r.nodes)) if (MODULE[id] && Number.isFinite(n?.x) && Number.isFinite(n?.y)) rack.nodes[id] = { x: Math.round(n.x), y: Math.round(n.y) };
  }
  const seen = new Set(), on = (ref) => !!rack.nodes[ref.split('.')[0]];
  rack.cables = (Array.isArray(r.cables) ? r.cables : []).filter((c) => c && fits(c.from, c.to) && on(c.from) && on(c.to) && !seen.has(c.to) && seen.add(c.to)).map((c) => ({ from: c.from, to: c.to }));
  return rack;
}
function valid(ref, x) {
  const k = knobOf(ref);
  if (!k) return false;
  return k.options ? k.options.some(([v]) => v === x) : typeof x === 'number' && x >= k.min && x <= k.max;
}

/** A first patch to open with: a ship, with a hold and a deck. */
export function example() {
  const rack = blank('Ship');
  rack.seed = 7;
  rack.places = {
    hold: { name: 'Hold', v: { ...placeDefaults(), 'key.root': 9, 'key.mode': 'aeolian', 'key.tempo': 36, 'harmony.form': 'journey', 'harmony.arc': 0.45, 'phrase.density': 0.18, 'phrase.breath': 0.3, 'weather.bright': 0.3, 'weather.space': 0.9, 'weather.noise': 0.45, 'voices.style': 'cathedral', 'voices.room': 'cave', 'guitar.drive': 0.8, 'guitar.howl': 0.35, 'guitar.room': 0.75 } },
    deck: { name: 'Deck', v: { ...placeDefaults(), 'key.root': 2, 'key.mode': 'dorian', 'key.tempo': 52, 'phrase.density': 0.32, 'phrase.cycle': 7, 'weather.bright': 0.55, 'weather.noise': 0.6, 'voices.style': 'glass', 'voices.room': 'hall', 'guitar.drive': 0.45, 'guitar.howl': 0.1, 'guitar.dark': 0.7, 'guitar.echo': 0.7 } },
  };
  rack.place = 'hold';
  rack.nodes = defaultNodes();
  rack.cables = [
    { from: 'key.key', to: 'harmony.key' },
    { from: 'key.key', to: 'voices.key' },
    { from: 'harmony.chord', to: 'phrase.chord' },
    { from: 'harmony.chord', to: 'voices.chord' },
    { from: 'harmony.chord', to: 'guitar.chord' },
    { from: 'phrase.phrase', to: 'voices.phrase' },
    { from: 'weather.weather', to: 'voices.weather' },
    { from: 'harmony.tension', to: 'guitar.drive' },
  ];
  return rack;
}
