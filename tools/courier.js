// Koerier tussen de privé repo (brievenbus) en Souplesse. Bevat geen persoonlijke gegevens.
// node courier.js <souplesse index.html> <app-state.json> <map van de data-repo> <vandaag JJJJ-MM-DD>
// Leest ritten/*.json, voegt nieuwe of gewijzigde ritten toe met de rekenregels van Souplesse zelf,
// schrijft trainingen.json als de trainingen veranderden, en zet in de werkmap:
//   merge.json   (enkel de velden van app/state die veranderden: acts, rijLib, health, importAt, archive; enkel als er iets veranderde)
// Sinds 26/12/2026 ook wellness/<wie>.json (rusthartslag, slaap, HRV uit intervals.icu, geschreven door de GitHub-taak).
//   reeksen-uit/*.json (verloop per rit, één document per rit; paden in summary.json, series)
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
const orig = JSON.parse(JSON.stringify(st));
const doneFile = path.join(repo, 'verwerkt.json');
const done = fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
const dir = path.join(repo, 'ritten'), out = { rides: [], lib: null, wellness: null, changed: false, errors: [] };
const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^rij-[\d-]+\.json$/.test(f)).sort() : [];
// Reeksen gaan als aparte documenten naar de database: <map>/reeks-<rit-id>, als bestand in de werkmap reeksen/.
const root = (!st.who || st.who === 'app') ? 'app' : st.who, series = [];
fs.rmSync('reeksen-uit', { recursive: true, force: true });
function addSeries(act, raw) {
  const doc = act && CORE.attachSeries(st, act, raw); if (!doc) return;
  fs.mkdirSync('reeksen-uit', { recursive: true });
  const f = path.resolve('reeksen-uit', CORE.seriesId(act) + '.json'); fs.writeFileSync(f, JSON.stringify(doc));
  if (!series.some((x) => x.file === f)) series.push({ path: root + '/' + CORE.seriesId(act), file: f });
  out.changed = true;
}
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
  // Verloop voor de grafiek: bij deze rit, of bij de Edge-rit die ze vervangt.
  if (a.ts && CORE.attachSeries) {
    const near = (x) => x.d === a.d && x.kind === 'indoor' && CORE.matchSeries({ acts: [x] }, { start: a.start });
    addSeries(st.acts.indexOf(a) >= 0 ? a : st.acts.find((x) => !x.gr && near(x)), a.ts);
  }
  if (JSON.stringify(st.acts) !== before) out.changed = true;
}
// Wellness uit intervals.icu: enkel het profiel van dit document, enkel de laatste 14 dagen, met de rekenregels van Souplesse.
(function wellness() {
  const who = (!st.who || st.who === 'app') ? 'jeroen' : st.who, f = path.join(repo, 'wellness', who + '.json'), key = 'wellness-' + who;
  if (!fs.existsSync(f)) return;
  const t = fs.readFileSync(f, 'utf8'), h = hash(t);
  if (done[key] === h) return;
  let d = null; try { d = JSON.parse(t); } catch (e) {}
  if (!d || d.v !== 1 || d.wie !== who || !Array.isArray(d.wellness)) { out.errors.push('wellness/' + who + '.json: onleesbaar'); return; }
  if (!CORE.importIntervals || !CORE.addDays) { out.errors.push('core mist importIntervals'); return; }
  const from = CORE.addDays(today, -14), wl = d.wellness.filter((w) => w && String(w.id || '') >= from && String(w.id || '') <= today);
  const keep = (x) => JSON.stringify([((x.health || {}).days) || [], ((x.archive || {}).health) || []]);
  const before = keep(st), acts = st.acts, rides = st.rides, icu = st.icu, hsrc = st.health && st.health.src, hdate = st.health && st.health.date;
  const r = CORE.importIntervals(st, { wellness: wl, activities: [] }, new Date().toISOString());
  // Zonder activiteiten mag aan ritten niets veranderen (de studiomodule herschikt anders de lijst).
  st.acts = acts; st.rides = rides; if (icu === undefined) delete st.icu; else st.icu = icu;
  done[key] = h;
  if (keep(st) === before) { if (st.health) { st.health.src = hsrc; st.health.date = hdate; } out.wellness = { who, days: wl.length, res: 'niets nieuw' }; return; }
  const iso = new Date().toISOString();
  st.health.src = 'intervals.icu (automatisch)'; st.health.date = iso; st.importAt = iso;
  const last = wl.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).pop();
  out.wellness = { who, days: wl.length, w: r.w, s: r.s || 0, last: last ? last.id : null, res: 'bijgewerkt' };
  out.changed = true;
})();
// Verloop uit intervals.icu (reeksen/*.json, geschreven door de GitHub-taak) bij ritten die er nog geen hebben.
if (CORE.attachSeries && root === 'app' && fs.existsSync(path.join(repo, 'reeksen'))) {
  const open = st.acts.filter((a) => !a.gr);
  if (open.length) fs.readdirSync(path.join(repo, 'reeksen')).filter((f) => /^[\w-]+\.json$/.test(f)).forEach((f) => {
    let r = null; try { r = JSON.parse(fs.readFileSync(path.join(repo, 'reeksen', f), 'utf8')); } catch (e) { out.errors.push('reeksen/' + f + ': onleesbaar'); return; }
    const a = CORE.matchSeries({ acts: open.filter((x) => !x.gr) }, r); if (a) addSeries(a, r);
  });
}
out.series = series;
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
const delta = {};
Object.keys(st).forEach((k) => { if (JSON.stringify(st[k]) !== JSON.stringify(orig[k])) delta[k] = st[k]; });
if (out.changed && Object.keys(delta).length) fs.writeFileSync('merge.json', JSON.stringify(delta));
else if (fs.existsSync('merge.json')) fs.unlinkSync('merge.json');
fs.writeFileSync('summary.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
