// node --test: a rack compiles to a patch that Hush Engine accepts, and links move plug-in knobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { create } from 'hush-engine';
import { example, compile, open, blank, fits, liveOutputs, mixOf } from '../modules.mjs';
import { load, options, link, isPatch } from '../patch.mjs';

const fakeGuitar = () => ({ id: 'guitar', name: 'Fake', params: { drive: { value: 0.7 }, howl: { value: 0.2 }, echo: { value: 0.5 }, detune: { value: 0.3 }, dark: { value: 0.5 }, room: { value: 0.5 } }, setup() { return {}; } });

test('the example patch loads into the engine with and without the Drone', () => {
  const patch = compile(example());
  assert.ok(isPatch(patch));
  const a = load(create, patch, { plugins: { guitar: fakeGuitar } });
  assert.deepEqual(Object.keys(a.places), ['hold', 'deck']);
  assert.equal(a.scene.place, 'hold');
  assert.equal(a.plugins[0].id, 'guitar');
  a.dispose();
  const b = create(options(patch));
  assert.equal(b.plugins.length, 0);
  assert.equal(b.places.hold.plugins?.guitar, undefined);
  b.dispose();
});

test('patches survive JSON and open again unchanged', () => {
  const rack = example();
  const back = open(JSON.parse(JSON.stringify(compile(rack))));
  assert.deepEqual(back, rack);
});

test('cables only join ideas that fit, and a chord needs a key', () => {
  assert.ok(fits('key.key', 'harmony.key'));
  assert.ok(!fits('key.key', 'phrase.chord'));
  assert.ok(fits('harmony.tension', 'guitar.drive'));
  assert.ok(!fits('harmony.tension', 'voices.chord'));
  const cables = [{ from: 'harmony.chord', to: 'voices.chord' }];
  assert.ok(!liveOutputs(cables).has('harmony.chord'));
  const r = blank(); r.cables = cables;
  assert.equal(mixOf(r, cables).pad, 0);
  r.cables = [...cables, { from: 'key.key', to: 'harmony.key' }];
  assert.ok(mixOf(r, r.cables).pad > 0);
  assert.equal(mixOf(r, r.cables).bells, 0);
});

test('a patch from before the map opens with every node in its usual place', () => {
  const old = compile(example()); delete old.rack.nodes;
  const r = open(old);
  assert.deepEqual(Object.keys(r.nodes).sort(), ['clock', 'game', 'guitar', 'harmony', 'key', 'phrase', 'voices', 'weather']);
  assert.equal(r.cables.length, 8);
});

test('without the Drone node the patch has no plug-in and no guitar settings', () => {
  const r = example(); delete r.nodes.guitar;
  const p = compile(open(compile(r)));
  assert.deepEqual(p.plugins, {});
  assert.equal(p.options.places.hold.plugins, undefined);
  assert.ok(!p.rack.cables.some((c) => c.to.startsWith('guitar.')));
});

test('a bad patch is refused, and open() drops cables that do not fit', () => {
  assert.throws(() => open({}));
  const r = open({ rack: { places: { a: { name: 'A', v: { 'key.root': 99 } } }, cables: [{ from: 'key.key', to: 'phrase.chord' }, { from: 'key.key', to: 'harmony.key' }] } });
  assert.equal(r.places.a.v['key.root'], 2);
  assert.equal(r.cables.length, 1);
});

test('links move a plug-in parameter around the place setting', () => {
  const patch = compile(example());
  assert.deepEqual(patch.links, [{ from: 'tension', to: 'guitar.drive', amount: 0.35 }]);
  const e = create(options(patch, { plugins: { guitar: fakeGuitar } }));
  e.setIntensity(1, { ramp: 0 });
  const stop = link(e, { ...patch, links: [{ from: 'intensity', to: 'guitar.drive', amount: 0.35 }] });
  const hi = e.plugins[0].params.drive;
  assert.equal(hi, 1);  // 0.8 + 0.35, clamped
  stop();
  assert.equal(e.plugins[0].params.drive, 0.8);
  e.dispose();
});

test("the editor's own state reopens as it was (undo, saved work)", () => {
  const r = example(); r.nodes.key = { x: 100, y: 120 };
  const back = open(JSON.parse(JSON.stringify(r)));
  assert.equal(back.name, r.name);
  assert.deepEqual(back.nodes.key, { x: 100, y: 120 });
  assert.deepEqual(Object.keys(back.places), Object.keys(r.places));
  assert.equal(back.cables.length, r.cables.length);
});
