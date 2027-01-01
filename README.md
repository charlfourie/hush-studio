# Hush Studio

A free map of musical ideas for designing [Hush Engine](https://github.com/charlfourie/hush-engine) places and styles by ear.

Lines carry musical ideas, not voltages: a **key**, a **chord**, a **phrase**, the **weather**, and control ideas such as the form's **tension**. Every note still comes from Hush, so whatever you connect stays in key. Patches export as JSON that loads straight into a game.

Studio is its own app. The engine knows nothing about it, and a game needs only one small file from it (`patch.mjs`).

**Play it:** open `index.html` from a local server (for example `npx serve`), or run `node tools/local.mjs` to write `local/`, a copy with the engine and the Drone beside it that works offline.

## The map

Nodes on the left write music; nodes on the right play it. Each line is a row of dots carrying one idea. While the music plays, every note and chord travels along its line and arrives as you hear it; slow ideas, like the weather, swell gently instead. Every node draws what it is doing from the music itself, and yellow always means you are hearing it now (or, in the sentence below the map, a choice you can change). Before you press Play, the map shows how the place will open.

| Node | Settings | Ports |
|---|---|---|
| **Key** | key, mode, tempo, time | key out |
| **Harmony** | plain or colour chords, journey or moments form, arc, theme | key in; chord and tension out |
| **Phrase** | how busy, cycle, rests, motif | chord in; phrase out |
| **Weather** | drift, light, distance, wind | weather out |
| **Hush voices** | instruments, room, gentle, level | drone ← key, pad ← chord, melody ← phrase, air ← weather |
| **Drone** ([Hush Drone](https://github.com/charlfourie/hush-drone)) | drive, howl, beating, dark, echo, hold, level, mod depth | chord in; drive, howl and echo take control ideas |
| **Game** | intensity, volume, four cues | intensity out |
| **Clock** | none | none: it shows where the music is, like a synth's transport (bar.beat.step, beats, phrase, chord and note progress, section) and each melody note as it rings, in dots, with the next ones faint on the right |

Ideas need their sources: Harmony writes chords only once a key reaches it, and Phrase writes melody only once chords do. A sound module plays only what reaches it.

**Places** are a game's areas, named beside the play controls. Each place keeps its own settings; lines, levels and the seed belong to the whole patch. Choosing a place travels there the way a game would, through the keys between.

The map sits in its own darker workspace, with its tools along the top: add a node, undo, tidy the nodes back into order, and zoom. Scroll or pinch to zoom, drag the empty space to look around (the grid moves with you), and press Fit, or double-click the space, to see everything. A short row of tips along the bottom ticks itself off as you try each thing; **How it works** brings it back.

Each node says what it does: *idea*, *sound*, *control* or *display*. Point at one for a sentence about it. Drag it anywhere to move it (it snaps to the grid); shift-click or shift-drag to pick several, arrow keys nudge, Delete removes. Choose a node and its settings appear below as a sentence, with sliders under it and its lines beside it.

To connect, drag from a dot on a node's edge and drop it on any node that lights up (it finds the first input that fits), or tap one dot and then the other. Click a line to choose it, then press its ×, or Delete. Undo with the button or Ctrl/⌘-Z. The patch, positions included, is kept in your browser.

## Patches in a game

```js
import { create } from 'hush-engine';            // 1.3 or later (plug-ins)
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
  "rack": { … }      // the map itself (nodes, positions, lines), so Studio can open it again
}
```

`plugins` is empty when the map has no Drone node. `options` are plain `create()` options, so `create({ ...patch.options, plugins: [drone()] })` works too. `load()` also leaves out plug-ins you don't pass and plays the `links`: each moves a plug-in parameter up to `amount` either side of the place's own setting as its idea rises and falls. `options(patch, …)` and `link(engine, patch)` are there on their own if you build the engine yourself.

## Development

`npm install`, then `npm test`. The tests load patches into the real engine (pinned in `package.json`).

`studio.mjs` is the page, `draw.mjs` draws the dots, `pick.mjs` is the small menu behind each yellow word (the same file as `site/pick.mjs` in Hush Engine), `preview.mjs` composes a place's opening silently, and `modules.mjs` and `patch.mjs` hold the modules and the patch rules. The look is the Hush family's: lichen greens, [Jost](fonts/LICENSE.txt), and pictures made only of dots.

`index.html` loads Hush Engine v1.4.0 and the Drone from jsDelivr, each pinned. To move to a new engine release, change the tag there and in `package.json`.

Part of the Hush family, with [Hush Engine](https://github.com/charlfourie/hush-engine), [Hush Drone](https://github.com/charlfourie/hush-drone) and Ongoing. Free and MIT licensed.
