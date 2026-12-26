// Koerier tussen de privé repo (brievenbus) en Souplesse. Bevat geen persoonlijke gegevens.
// node courier.js <souplesse index.html> <app-state.json> <map van de data-repo> <vandaag JJJJ-MM-DD>
// Leest ritten/*.json, voegt nieuwe of gewijzigde ritten toe met de rekenregels van Souplesse zelf,
// schrijft trainingen.json als de trainingen veranderden, en zet in de werkmap:
//   merge.json   (velden voor app/state: acts en rijLib; enkel als er iets veranderde)
//   summary.json (wat er gebeurde)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const [html, stateFile, repo, today] = process.argv.slice(2);
if (!html || !stateFile || !repo || !/^\d{4}-\d{2}-\d{2}$/.test(today || '')) { console.error('gebruik: node courier.js index.html state.json repo-map JJJJ-MM-DD'); process.exit(2); }
const src = /<script id="core">([\s\S]*?)<\/script>/.exec(fs.readFileSync(html, 'utf8'));
if (!src) { console.error('geen core-script gevonden'); process.exit(2); }
const box = { module: { exports: {} }, console };
vm.runInNewContext(src[1], box, { filename: 'core.js' });
const CORE = box.module.exports.CORE;
if (!CORE || !CORE.parseRit || !CORE.addRit || !CORE.rideLib) { console.error('core mist rideLib/parseRit/addRit'); process.exit(2); }
const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const doneFile = path.join(repo, 'verwerkt.json');
const done = fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
const dir = path.join(repo, 'ritten'), out = { rides: [], lib: null, changed: false, errors: [] };
const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^rij-[\d-]+\.json$/.test(f)).sort() : [];
const cut = CORE.archiveCut ? CORE.archiveCut(today) : null;
for (const f of files) {
  const t = fs.readFileSync(path.join(dir, f), 'utf8'), h = hash(t), id = f.slice(0, -5);
  if (done[id] === h) continue;
  const a = CORE.parseRit('SOUPLESSE-RIT1:' + t);
  if (!a) { out.errors.push(f + ': onleesbaar'); continue; }
  if (cut && a.d < cut) { done[id] = h; out.rides.push({ id, res: 'te oud, overgeslagen' }); continue; }
  const before = JSON.stringify(st.acts);
  const res = CORE.addRit(st, a);
  done[id] = h; out.rides.push({ id, d: a.d, wkt: a.wkt, min: a.min, rpe: a.rpe || null, res });
  if (JSON.stringify(st.acts) !== before) out.changed = true;
}
// Trainingen naar Rijden: bij een andere handtekening of een andere aanrader.
const lib = CORE.rideLib(st, today), sig = CORE.rideLibSig(st);
const libFile = path.join(repo, 'trainingen.json');
let prev = null; try { prev = JSON.parse(fs.readFileSync(libFile, 'utf8').replace(/^SOUPLESSE1:/, '')); } catch (e) {}
const prevSig = prev ? CORE.fnv(JSON.stringify([prev.ftp, prev.lthr, prev.w])) : null;
const curSig = CORE.fnv(JSON.stringify([lib.ftp, lib.lthr, lib.w]));
if (!prev || prevSig !== curSig || prev.next !== lib.next) {
  fs.writeFileSync(libFile, 'SOUPLESSE1:' + JSON.stringify(lib));
  out.lib = { sig, next: lib.next, n: lib.w.length, why: !prev ? 'eerste keer' : prevSig !== curSig ? 'trainingen gewijzigd' : 'andere aanrader' };
}
if (out.lib || !st.rijLib || st.rijLib.sig !== sig) {
  if (!st.rijLib || st.rijLib.sig !== sig || st.rijLib.via !== 'github') { st.rijLib = { sig, at: new Date().toISOString(), via: 'github' }; out.changed = true; }
}
fs.writeFileSync(doneFile, JSON.stringify(done, null, 1));
if (out.changed) fs.writeFileSync('merge.json', JSON.stringify({ acts: st.acts, rijLib: st.rijLib }));
else if (fs.existsSync('merge.json')) fs.unlinkSync('merge.json');
fs.writeFileSync('summary.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
