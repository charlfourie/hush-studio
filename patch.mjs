/**
 * Load a Hush Studio patch into a game. This file is all a game needs from Studio: it has no
 * page code, no audio code and no copy of the engine.
 *
 *   import { create } from 'hush-engine';            // 1.3 or later (plug-ins)
 *   import { drone } from 'hush-drone';              // only if the patch uses the Drone
 *   import { load } from './patch.mjs';
 *
 *   const patch = await (await fetch('ship.hush.json')).json();
 *   const hush = load(create, patch, { plugins: { guitar: drone } });
 *   button.onclick = () => hush.start();
 *   hush.transition('deck');                         // the patch's places are ordinary Hush places
 *
 * A patch's `options` are plain create() options, so you can also skip this file:
 * create({ ...patch.options, plugins: [drone()] }). load() adds two things: it leaves out any
 * plug-in you didn't pass, and it plays the patch's control links (an idea, such as the form's
 * tension, turning a plug-in's knob as the music moves).
 */

export const FORMAT = 'hush-studio-patch';

/** Is this a patch Studio wrote? */
export function isPatch(p) {
  return !!p && typeof p === 'object' && p.format === FORMAT && p.options && typeof p.options === 'object';
}

/**
 * create() options from a patch. `plugins` maps a plug-in id to its factory (called with
 * `pluginOptions[id]`) or to a ready plug-in object. Plug-ins the patch uses but you don't pass
 * are left out, with their place settings and level.
 */
export function options(patch, { plugins = {}, pluginOptions = {}, ...more } = {}) {
  if (!isPatch(patch)) throw new TypeError('Hush Studio: not a patch (expected format "hush-studio-patch").');
  const want = Object.keys(patch.plugins || {});
  const have = want.filter((id) => plugins[id]);
  const places = {};
  for (const [id, p] of Object.entries(patch.options.places || {})) {
    const q = { ...p };
    if (q.plugins) {
      q.plugins = Object.fromEntries(Object.entries(q.plugins).filter(([k]) => have.includes(k)));
      if (!Object.keys(q.plugins).length) delete q.plugins;
    }
    places[id] = q;
  }
  const mix = Object.fromEntries(Object.entries(patch.options.mix || {}).filter(([k]) => !want.includes(k) || have.includes(k)));
  const made = have.map((id) => {
    const p = plugins[id];
    const pl = typeof p === 'function' ? p(pluginOptions[id]) : p;
    return pl.id === id ? pl : { ...pl, id };
  });
  return { ...patch.options, places, mix, ...(made.length ? { plugins: made } : {}), ...more };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const SOURCES = {
  // each 0–1
  tension: (s) => s.tension ?? s.intensity,
  intensity: (s) => s.intensity,
  weather: (s) => (s.weather + 1) / 2,
  arc: (s) => s.arc?.value ?? 0,
};

/**
 * Play a patch's control links on an engine: each one moves a plug-in parameter around the
 * place's own setting, up to `amount` either way, as its idea rises and falls. It listens to the
 * engine's events, so it moves with the music, not with the frame rate. Returns a function that
 * stops it and hands the parameters back to the places.
 */
export function link(engine, patch) {
  const links = (patch?.links || []).filter((l) => SOURCES[l.from] && /^[a-z0-9-]+\.[a-zA-Z0-9]+$/.test(l.to || ''));
  if (!links.length) return () => {};
  const touched = {};
  const apply = () => {
    const s = engine.state, place = engine.places[engine.scene.place], want = {};
    for (const l of links) {
      const [id, param] = l.to.split('.');
      const info = engine.plugins.find((p) => p.id === id);
      const range = info?.ranges?.[param];
      if (!range) continue;
      const base = want[id]?.[param] ?? (place?.plugins?.[id]?.[param] ?? range.value);
      const sig = clamp(+SOURCES[l.from](s) || 0, 0, 1);
      (want[id] ??= {})[param] = clamp(base + (sig - 0.5) * 2 * (+l.amount || 0), range.min, range.max);
    }
    for (const [id, values] of Object.entries(want)) {
      for (const k of Object.keys(values)) values[k] = Math.round(values[k] * 1000) / 1000;
      (touched[id] ??= new Set()); for (const k of Object.keys(values)) touched[id].add(k);
      engine.setParams(id, values);
    }
  };
  const offs = ['start', 'chord', 'section', 'weather', 'intensity', 'arc', 'change', 'load'].map((e) => engine.on(e, apply));
  apply();
  return () => {
    offs.forEach((off) => off());
    for (const [id, keys] of Object.entries(touched)) {
      try { engine.setParams(id, Object.fromEntries([...keys].map((k) => [k, null]))); } catch (e) { /* plug-in gone */ }
    }
  };
}

/** create() the engine from a patch, set its intensity, and play its links. */
export function load(create, patch, opts = {}) {
  const engine = create(options(patch, opts));
  if (typeof patch.intensity === 'number') engine.setIntensity(patch.intensity, { ramp: 0 });
  link(engine, patch);
  return engine;
}

export default { load, options, link, isPatch, FORMAT };
