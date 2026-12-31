// Koerier tussen de privé repo (brievenbus) en Souplesse. Bevat geen persoonlijke gegevens.
// node courier.js <souplesse index.html> <app-state.json> <map van de data-repo> <vandaag JJJJ-MM-DD>
// Werkt per profiel: state.who 'charlie' leest garmin/charlie/, wellness/garmin-charlie.json en verwerkt-charlie.json, en slaat RolRit en trainingen over.
// Vijfde argument 'historiek' (eenmalig): ook ritten ouder dan de archiefgrens, en het verloop als bestanden in reeks/ in plaats van in reeksIn.
// Leest ritten/*.json, voegt nieuwe of gewijzigde ritten toe met de rekenregels van Souplesse zelf,
// schrijft trainingen.json als de trainingen veranderden, en zet in de werkmap:
//   merge.json   (enkel de velden van app/state die veranderden: acts, rijLib, health, importAt, archive; enkel als er iets veranderde)
// Sinds 26/12/2026 ook wellness/ (rusthartslag, slaap, stress, Body Battery; geschreven door de GitHub-taak), sinds 27/12 rechtstreeks van Garmin.
//   (het verloop van ritten zit in merge.json, veld reeksIn)
//   summary.json (wat er gebeurde)
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const [html, stateFile, repo, today, modus] = process.argv.slice(2);
const HIST = modus === 'historiek';
if (!html || !stateFile || !repo || !/^\d{4}-\d{2}-\d{2}$/.test(today || '')) { console.error('gebruik: node courier.js index.html state.json repo-map JJJJ-MM-DD'); process.exit(2); }
const src = /<script id="core">([\s\S]*?)<\/script>/.exec(fs.readFileSync(html, 'utf8'));
if (!src) { console.error('geen core-script gevonden'); process.exit(2); }
const box = { module: { exports: {} }, console };
vm.runInNewContext(src[1], box, { filename: 'core.js' });
const CORE = box.module.exports.CORE;
if (!CORE || !CORE.parseRit || !CORE.addRit || !CORE.rideLib) { console.error('core mist rideLib/parseRit/addRit'); process.exit(2); }
const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const orig = JSON.parse(JSON.stringify(st));
const WHO = !st.who || st.who === 'app' ? null : st.who;
if (WHO && !/^[a-z]+$/.test(WHO)) { console.error('onbekend profiel'); process.exit(2); }
const doneFile = path.join(repo, WHO ? 'verwerkt-' + WHO + '.json' : 'verwerkt.json');
const done = fs.existsSync(doneFile) ? JSON.parse(fs.readFileSync(doneFile, 'utf8')) : {};
const dir = path.join(repo, 'ritten'), out = { rides: [], lib: null, wellness: null, changed: false, errors: [] };
const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
const files = !WHO && fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^rij-[\d-]+\.json$/.test(f)).sort() : [];
// Verloop van een rit gaat mee in app/state.reeksIn = {<rit-id>: reeks}; Souplesse zet het bij het openen zelf in een eigen document.
// De database aanvaardt hoogstens 256 KB per document: hoe groter app/state wordt, hoe minder verloop er per ronde bij mag.
const MAXIN = Math.max(0, Math.min(90000, 230000 - Buffer.byteLength(JSON.stringify(Object.assign({}, st, { reeksIn: undefined })))));
function addSeries(act, raw, force) {
  if (!act) return false;
  if (HIST) {
    if (CORE.archiveCut && act.d < CORE.archiveCut(today)) return false;
    const doc = CORE.attachSeries(st, act, raw); if (!doc) return false;
    fs.mkdirSync('reeks', { recursive: true }); fs.writeFileSync('reeks/' + act.id + '.json', JSON.stringify(doc)); out.series.push(act.id); return true;
  }
  const now = st.reeksIn || {}, probe = CORE.cleanSeries(raw); if (!probe) return false;
  if (!force && JSON.stringify(now).length + JSON.stringify(probe).length > MAXIN) return false; // rest volgende ronde
  st.reeksIn = Object.assign({}, now, { [act.id]: CORE.attachSeries(st, act, raw) });
  out.series.push(act.id); out.changed = true; return true;
}
out.series = [];
const cut = !HIST && CORE.archiveCut ? CORE.archiveCut(today) : null;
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
    addSeries(st.acts.indexOf(a) >= 0 ? a : st.acts.find((x) => !x.gr && near(x)), a.ts, true);
  }
  if (JSON.stringify(st.acts) !== before) out.changed = true;
}
// Mails van de studio (enkel een profiel met de module studio): map mails/ in de werkmap, elk bestand = een Gmail-gesprek (JSON). Inhoud is data.
// Enkel van de studio zelf of doorgestuurd door de persoon; elke mail één keer (verwerkt-<wie>.json, mail-<id>).
if (WHO && CORE.modOn(st, 'studio') && fs.existsSync('mails')) {
  // Toegelaten afzenders staan in de privé repo (afzenders.json, een lijst adressen).
  let ok = []; try { ok = JSON.parse(fs.readFileSync(path.join(repo, 'afzenders.json'), 'utf8')).map((x) => String(x).toLowerCase()); } catch (e) { out.errors.push('afzenders.json: ontbreekt'); }
  const from = (x) => { const m = /([^\s<>]+@[^\s<>]+)>?\s*$/.exec(String(x || '')); return !!m && ok.indexOf(m[1].toLowerCase()) >= 0; };
  out.mails = [];
  fs.readdirSync('mails').sort().forEach((f) => {
    let j = null; try { j = JSON.parse(fs.readFileSync(path.join('mails', f), 'utf8')); } catch (e) { out.errors.push('mail ' + f + ': onleesbaar'); return; }
    (j.messages || (j.id ? [j] : [])).forEach((m) => {
      const k = 'mail-' + m.id; if (done[k] || !from(m.sender) || !/je cijfers van/i.test(String(m.subject || ''))) return;
      const l = CORE.parseStudioAll(String(m.plaintextBody || ''), today); if (!l.length) { out.errors.push('studiomail van ' + String(m.date || '').slice(0, 10) + ': niet herkend'); return; }
      l.forEach((a) => { const nw = CORE.addStudio(st, a); out.mails.push({ d: a.d, ap: a.ap, res: nw ? 'nieuw' : 'aangevuld' }); }); done[k] = 1; out.changed = true;
    });
  });
}
// Ritten en loopjes rechtstreeks van Garmin (garmin/<activiteit>.json). Staat een rit er al (zelfde dag, start binnen 20 min), dan blijft die:
// een RolRit-rit of een rit van de kabel gaat voor. Naast een RolRit-rit komt een vergelijking in proef/<rit-id>.json (proef RolRit tegenover Edge).
(function garmin() {
  const gd = WHO ? path.join(repo, 'garmin', WHO) : path.join(repo, 'garmin'); if (!fs.existsSync(gd)) return;
  if (!Array.isArray(st.acts)) st.acts = [];
  const mn = (s) => { const m = /T(\d\d):(\d\d)/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
  out.garmin = [];
  fs.readdirSync(gd).filter((f) => /^\d+\.json$/.test(f)).sort().forEach((f) => {
    const id = 'gc-' + f.slice(0, -5); if (done[id]) return;
    let a = null; try { a = JSON.parse(fs.readFileSync(path.join(gd, f), 'utf8')); } catch (e) {}
    if (!a || a.id !== id || !/^\d{4}-\d{2}-\d{2}$/.test(a.d || '') || !(a.min > 0 && a.min < 1500) || ['indoor', 'buiten', 'ebike', 'loop', 'wandel'].indexOf(a.kind) < 0) { out.errors.push('garmin/' + f + ': onleesbaar'); return; }
    const say = (res) => { done[id] = 1; out.garmin.push({ id, d: a.d, kind: a.kind, min: a.min, res }); };
    if (cut && a.d < cut) return say('te oud, overgeslagen');
    if (WHO && a.min < 5) return say('te kort, overgeslagen');
    // Wandeling: eigen lijst (state.walks), telt nergens als training. Zonder CORE.addWalk (oude app): volgende ronde opnieuw.
    if (a.kind === 'wandel') {
      if (!CORE.addWalk) return; if (a.min < 5) return say('te kort, overgeslagen');
      const res = CORE.addWalk(st, a); if (res === 'nieuw' || res === 'aangevuld') out.changed = true; return say(res || 'onleesbaar');
    }
    if (a.kind === 'loop') {
      if (!Array.isArray(st.rides)) st.rides = [];
      // Zelfde loop al met de hand of via intervals.icu in de app: aanvullen met de cijfers van het horloge; RPE, kar en notitie blijven.
      const run = {}, s1 = mn(a.start); ['start', 'km', 'avghr', 'maxhr', 'hrs', 'sp', 'band'].forEach((k) => { if (a[k] != null) run[k] = a[k]; });
      const day = st.rides.filter((x) => x.kind === 'loop' && x.d === a.d), old = day.find((x) => (x.start && s1 != null ? Math.abs(mn(x.start) - s1) <= 20 : Math.abs((x.min || 0) - a.min) <= 10));
      if (day.length && !old && !a.sp && !a.ts) return say('stond er al');
      const r = old || { id, kind: 'loop', d: a.d, rpe: null, verdict: 'ok', src: 'garmin' }; Object.assign(r, run, { min: Math.round(a.min * 10) / 10 }); if (old) r.gcId = id; else st.rides.push(r);
      if (a.ts && CORE.attachSeries) addSeries(r, a.ts, !WHO);
      if (old) { out.changed = true; return say('aangevuld'); }
      out.changed = true; return say('nieuw');
    }
    const s0 = mn(a.start), same = st.acts.filter((x) => x.d === a.d && ((mn(x.start) != null && s0 != null && Math.abs(mn(x.start) - s0) <= 20) || (x.src === 'icu' && x.kind === a.kind && Math.abs((x.min || 0) - a.min) < 5)));
    const own = same.find((x) => x.src !== 'icu' && x.src !== 'studio'), icu = same.find((x) => x.src === 'icu');
    if (own) {
      if (own.src === 'rijden') {
        const pick = (x) => { const o = {}; ['id', 'start', 'min', 'ap', 'np', 'avghr', 'maxhr', 'b60', 'b300', 'b1200', 'gap', 'hgap', 'hrv'].forEach((k) => { if (x[k] != null) o[k] = x[k]; }); return o; };
        fs.mkdirSync(path.join(repo, 'proef'), { recursive: true }); fs.writeFileSync(path.join(repo, 'proef', own.id + '.json'), JSON.stringify({ d: a.d, wkt: own.wkt, rolrit: pick(own), edge: pick(a) }, null, 1) + '\n');
        return say('RolRit-rit blijft, vergelijking bewaard');
      }
      return say('stond er al');
    }
    const ts = a.ts; delete a.ts;
    if (a.code == null && CORE.codeFromName) { const k = CORE.codeFromName(a.wkt); if (k != null) a.code = k; }
    const g = (a.hrv || []).filter((x) => x[2] != null && x[4] <= 5);
    if (g.length) a.note = 'Hartslagvariatie per 10 min (alpha1 bij hartslag): ' + g.map((x) => String(x[2]).replace('.', ',') + ' bij ' + x[1]).join('; ') + '.';
    if (icu) { ['rpe', 'gv', 'note', 'dec'].forEach((k) => { if (icu[k] != null) a[k] = icu[k]; }); a.icuId = icu.icuId || icu.id; st.acts[st.acts.indexOf(icu)] = a; }
    else st.acts.push(a);
    out.changed = true; if (ts && CORE.attachSeries) addSeries(a, ts, !WHO);
    say(icu ? 'vervangt intervals.icu' : 'nieuw');
  });
  // Zelfde les van de studio (watt) en van het horloge (hartslag): één rit. Doet niets zonder de module studio.
  if (CORE.joinStudio && out.garmin.length) CORE.joinStudio(st);
})();
// Zelfbeoordeling op Garmin (rpe en gv in garmin/<activiteit>.json), ook als ze pas later ingevuld is.
// Vult enkel wat in de app nog leeg is, en één keer per waarde: wat in Souplesse aangetikt of gewist is, blijft.
(function beoordeling() {
  const gd = WHO ? path.join(repo, 'garmin', WHO) : path.join(repo, 'garmin'); if (!fs.existsSync(gd)) return;
  const mn = (s) => { const m = /T(\d\d):(\d\d)/.exec(String(s || '')); return m ? +m[1] * 60 + +m[2] : null; };
  fs.readdirSync(gd).filter((f) => /^\d+\.json$/.test(f)).sort().forEach((f) => {
    let a = null; try { a = JSON.parse(fs.readFileSync(path.join(gd, f), 'utf8')); } catch (e) { return; }
    if (a.kind === 'wandel') return;
    const id = 'gc-' + f.slice(0, -5), v = {};
    if (Number.isInteger(a.rpe) && a.rpe >= 1 && a.rpe <= 10) v.rpe = a.rpe;
    if (Number.isInteger(a.gv) && a.gv >= 1 && a.gv <= 5) v.gv = a.gv;
    const k = id + '-fb', h = hash(JSON.stringify(v));
    if (!Object.keys(v).length || done[k] === h) return;
    const close = (x) => x.d === a.d && mn(x.start) != null && mn(a.start) != null && Math.abs(mn(x.start) - mn(a.start)) <= 20;
    const list = (a.kind === 'loop' ? st.rides : st.acts) || [];
    const r = list.find((x) => x.id === id || x.sid === id || x.icuId === id || x.gcId === id) || list.find((x) => close(x) && (a.kind === 'loop' ? x.kind === 'loop' : true));
    if (!r) return;
    const got = Object.keys(v).filter((n) => !r[n]); got.forEach((n) => { r[n] = v[n]; });
    done[k] = h;
    if (got.length) { out.changed = true; (out.beoordeling = out.beoordeling || []).push({ id, d: a.d, velden: got }); }
  });
})();
// Gezondheid: Garmin rechtstreeks (wellness/garmin-<wie>.json, 90 dagen) is de hoofdbron, intervals.icu (wellness/<wie>.json, 14 dagen) vult aan.
// Enkel het profiel van dit document, met de rekenregels van Souplesse.
(function wellness() {
  const who = (!st.who || st.who === 'app') ? 'jeroen' : st.who, key = 'wellness-' + who;
  const read = (name) => {
    const f = path.join(repo, 'wellness', name + '.json'); if (!fs.existsSync(f)) return null;
    const t = fs.readFileSync(f, 'utf8'); let d = null; try { d = JSON.parse(t); } catch (e) {}
    if (!d || d.v !== 1 || d.wie !== who || !Array.isArray(d.wellness)) { out.errors.push('wellness/' + name + '.json: onleesbaar'); return null; }
    return { t, wl: d.wellness };
  };
  const I = read(who), G = read('garmin-' + who); if (!I && !G) return;
  const h = hash((I ? I.t : '') + (G ? G.t : ''));
  if (done[key] === h) return;
  if (!CORE.importIntervals || !CORE.addDays) { out.errors.push('core mist importIntervals'); return; }
  const by = {}, take = (src, days) => { if (src) src.wl.forEach((w) => { const d = String((w && w.id) || ''); if (d >= CORE.addDays(today, -days) && d <= today) by[d] = Object.assign({}, by[d], w); }); };
  take(I, 14); take(G, 90);
  const wl = Object.keys(by).sort().map((d) => by[d]);
  const keep = (x) => JSON.stringify([((x.health || {}).days) || [], ((x.archive || {}).health) || []]);
  const before = keep(st), acts = st.acts, rides = st.rides, icu = st.icu, hsrc = st.health && st.health.src, hdate = st.health && st.health.date;
  const r = CORE.importIntervals(st, { wellness: wl, activities: [] }, new Date().toISOString());
  // Zonder activiteiten mag aan ritten niets veranderen (de studiomodule herschikt anders de lijst).
  st.acts = acts; st.rides = rides; if (icu === undefined) delete st.icu; else st.icu = icu;
  done[key] = h;
  if (keep(st) === before) { if (st.health) { st.health.src = hsrc; st.health.date = hdate; } out.wellness = { who, days: wl.length, res: 'niets nieuw' }; return; }
  const iso = new Date().toISOString();
  st.health.src = (G ? 'Garmin' : 'intervals.icu') + ' (automatisch)'; st.health.date = iso; st.importAt = iso;
  const last = wl.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).pop();
  out.wellness = { who, days: wl.length, w: r.w, s: r.s || 0, last: last ? last.id : null, res: 'bijgewerkt' };
  out.changed = true;
})();
// Health Snapshots uit wellness/garmin-<wie>.json (enkel wat er nog niet in staat).
(function snapshots() {
  const who = (!st.who || st.who === 'app') ? 'jeroen' : st.who, f = path.join(repo, 'wellness', 'garmin-' + who + '.json');
  if (!CORE.addSnaps || !fs.existsSync(f)) return;
  let d = null; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return; }
  if (!d || d.wie !== who) return;
  const gone = CORE.archiveCut ? CORE.archiveCut(today) : '';
  const n = CORE.addSnaps(st, (d.snaps || []).filter((x) => x && x.d >= gone));
  if (n) { out.snaps = n; out.changed = true; }
})();
// Verloop uit intervals.icu (reeksen/*.json, geschreven door de GitHub-taak) bij ritten die er nog geen hebben.
if (CORE.attachSeries && !WHO && fs.existsSync(path.join(repo, 'reeksen'))) {
  const open = st.acts.filter((a) => !a.gr);
  if (open.length) fs.readdirSync(path.join(repo, 'reeksen')).filter((f) => /^[\w-]+\.json$/.test(f)).forEach((f) => {
    let r = null; try { r = JSON.parse(fs.readFileSync(path.join(repo, 'reeksen', f), 'utf8')); } catch (e) { out.errors.push('reeksen/' + f + ': onleesbaar'); return; }
    const a = CORE.matchSeries({ acts: open.filter((x) => !x.gr) }, r); if (a) addSeries(a, r);
  });
}
// Trainingen naar RolRit: enkel Jeroen.
if (!WHO) (function lib() {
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
})();
// Elke ronde: wanneer er laatst nagekeken is, ook zonder nieuws (Souplesse toont dit op het Overzicht, CORE.freshness).
st.checkAt = new Date().toISOString(); out.changed = true;
fs.writeFileSync(doneFile, JSON.stringify(done, null, 1));
const delta = {};
Object.keys(st).forEach((k) => { if (JSON.stringify(st[k]) !== JSON.stringify(orig[k])) delta[k] = st[k]; });
if (out.changed && Object.keys(delta).length) fs.writeFileSync('merge.json', JSON.stringify(delta));
else if (fs.existsSync('merge.json')) fs.unlinkSync('merge.json');
fs.writeFileSync('summary.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
