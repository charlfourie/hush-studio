// Writes local/: Studio with its own copies of Hush Engine and Hush Drone, for working offline
// and for hosts that can't load from jsDelivr. Run: node tools/local.mjs <hush-engine dir> <hush-drone dir>
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
const [engine = 'node_modules/hush-engine', droneDir = '../hush-drone'] = process.argv.slice(2);
mkdirSync('local/vendor', { recursive: true });
copyFileSync(join(engine, 'dist/hush.mjs'), 'local/vendor/hush.mjs');
for (const f of ['drone.mjs', 'guitar.js']) copyFileSync(join(droneDir, f), `local/vendor/${f}`);
for (const f of ['modules.mjs', 'patch.mjs', 'preview.mjs', 'draw.mjs', 'pick.mjs', 'studio.mjs']) copyFileSync(f, `local/${f}`);
cpSync('fonts', 'local/fonts', { recursive: true });
const html = readFileSync('index.html', 'utf8').replace(/<script type="importmap">[\s\S]*?<\/script>/,
  '<script type="importmap">{"imports":{"hush-engine":"./vendor/hush.mjs","hush-drone":"./vendor/drone.mjs"}}</script>');
writeFileSync('local/index.html', html);
console.log('local/ written');
