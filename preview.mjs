// The opening of a place, composed by the engine without sound, so the map shows real music before
// anyone presses Play. Same seed and settings, same notes as you then hear.
import { create } from 'hush-engine';
import { options } from './patch.mjs';

function silentContext(clock) {
  const param = { value: 0 };
  for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime', 'cancelScheduledValues']) param[k] = () => param;
  const node = { connect: (d) => d, disconnect() {}, start() {}, stop() {} };
  for (const k of ['gain', 'frequency', 'detune', 'Q', 'pan', 'delayTime', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release']) node[k] = param;
  const ctx = {
    sampleRate: 100, state: 'running', destination: node, resume: async () => {}, get currentTime() { return clock.t; },
    createBuffer: (n, length) => { const d = new Float32Array(length); return { length, numberOfChannels: n, duration: length / 100, getChannelData: () => d }; },
  };
  for (const k of ['Gain', 'BiquadFilter', 'DynamicsCompressor', 'Convolver', 'Delay', 'ChannelMerger', 'ChannelSplitter', 'Oscillator', 'BufferSource', 'StereoPanner']) ctx[`create${k}`] = () => ({ ...node });
  return ctx;
}

/** The first `seconds` of a patch's current place: { chords: [{ t, end, notes }], notes: [{ t, m, kind, level }], weather: [{ t, v }] }. */
export function preview(patch, seconds = 60) {
  const clock = { t: 0 }, out = { chords: [], notes: [], weather: [] };
  const hush = create({ ...options(patch), context: silentContext(clock), autoUpdate: false, samples: false });
  let zero = 0;
  hush.on('start', (e) => { zero = e.time; });
  hush.on('chord', (c) => out.chords.push({ t: c.time - zero, end: c.time - zero + c.duration, notes: c.notes }));
  hush.on('bell', (b) => out.notes.push({ t: b.time - zero, m: b.note, kind: b.instrument, level: b.level }));
  hush.setIntensity(patch.intensity ?? 0.3, { ramp: 0 });
  hush.start();
  while (clock.t < seconds) { hush.update(); clock.t += 0.25; if (clock.t % 1 === 0) out.weather.push({ t: clock.t, v: hush.state.weather }); }
  hush.dispose();
  return out;
}
