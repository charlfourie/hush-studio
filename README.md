# Hush Studio

A free visual rack for designing [Hush Engine](https://github.com/charlfourie/hush-engine) places and styles by ear.

Cables carry musical ideas, not voltages: a **key**, a **chord**, a **phrase**, the **weather**, and control ideas such as the form's **tension**. Every note still comes from Hush, so whatever you patch stays in key. Patches export as JSON that loads straight into a game.

Studio is its own app. The engine knows nothing about it, and a game needs only one small file from it (`patch.mjs`).

**Play it:** open `index.html` from a local server (for example `npx serve`), or run `node tools/local.mjs` to write `local/`, a copy with the engine and the Drone beside it that works offline.

## The rack

The top row writes music; the bottom row plays it.

| Module | Knobs | Jacks |
|---|---|---|
| **Key** | key, mode, tempo, time | key out |
| **Harmony** | plain or colour chords, journey or moments form, arc, theme | key in; chord and tension out |
| **Phrase** | how busy, cycle, rests, motif | chord in; phrase out |
| **Weather** | drift, light, distance, wind | weather out |
| **Hush voices** | instruments, room, gentle, level | drone ← key, pad ← chord, melody ← phrase, air ← weather |
| **Drone** ([Hush Drone](https://github.com/charlfourie/hush-drone)) | drive, howl, beating, dark, echo, hold, level, mod depth | chord in; drive, howl and echo take control ideas |
| **Game** | intensity, volume, four cues | intensity out |

Ideas need their sources: Harmony writes chords only once a key reaches it, and Phrase writes melody only once chords do. A sound module plays only what reaches it.

**Places** are a game's areas. Each place keeps its own settings for the knobs; cables, levels and the seed belong to the whole patch. Choosing a place travels there the way a game would, through the keys between.

Drag from a jack to a jack to patch, or tap one and then the other. Tap a plugged input to lift its cable, then drop it elsewhere or anywhere empty to unplug. Knobs turn by dragging up and down, step knobs by tapping; arrow keys work on both, and a double-click resets. Undo with the button or Ctrl/⌘-Z. The patch is kept in your browser.

## Patches in a game

```js
import { create } from 'hush-engine';            // 1.2 or later
import { drone } from 'hush-drone';              // only if the patch uses the Drone
import { load } from 'hush-studio';              // patch.mjs

const patch = await (await fetch('ship.hush.json')).json();
const hush = load(create, patch, { plugins: { guitar: drone } });
button.onclick = () => hush.start();
hush.transition('deck');
```

A patch looks like this:

```jsonc
{
  "format": "hush-studio-patch", "version": 1, "name": "Ship",
  "options": { "seed": 7, "composer": "deep", "place": "hold", "places": { "hold": { … }, "deck": { … } }, "mix": { … }, "volume": 0.6 },
  "intensity": 0.3,
  "plugins": { "guitar": { "from": "hush-drone" } },
  "links": [{ "from": "tension", "to": "guitar.drive", "amount": 0.35 }],
  "rack": { … }      // the rack itself, so Studio can open it again
}
```

`options` are plain `create()` options, so `create({ ...patch.options, plugins: [drone()] })` works too. `load()` also leaves out plug-ins you don't pass and plays the `links`: each moves a plug-in parameter up to `amount` either side of the place's own setting as its idea rises and falls. `options(patch, …)` and `link(engine, patch)` are there on their own if you build the engine yourself.

## Development

`npm install`, then `npm test`. The tests load patches into the real engine (pinned in `package.json`).

`index.html` loads the engine and the Drone from jsDelivr, pinned to commits. Plug-ins are on Hush Engine's main branch and will be in 1.3; move the pins to the 1.3 tag once it is released.

Part of the Hush family, with [Hush Engine](https://github.com/charlfourie/hush-engine), [Hush Drone](https://github.com/charlfourie/hush-drone) and Ongoing. Free and MIT licensed.
