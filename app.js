(() => {
"use strict";
const R = RideCore, OUTS = R.OUTS, HZ = R.HZ, clamp = R.clamp;
const $ = id => document.getElementById(id);
const err = $("errBanner");
window.addEventListener("error", e => { err.style.display = "block"; err.textContent = "Something broke: " + (e.message || "unknown") + ". Tell Claude what you tapped."; });
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const k in props || {}) { if (k === "style") e.style.cssText = props[k]; else if (k.startsWith("aria-") || k === "for" || k === "role") e.setAttribute(k, props[k]); else e[k] = props[k]; }
  e.append(...kids.flat().filter(x => x != null && x !== false)); return e;
}
let msgT = 0;
function say(t) { const m = $("msg"); m.textContent = t; m.style.display = "block"; clearTimeout(msgT); msgT = setTimeout(() => m.style.display = "none", 7000); }

// ---------- saving ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
const db = new Promise((ok, no) => { try { const q = indexedDB.open("typhoon-ride", 1); q.onupgradeneeded = () => q.result.createObjectStore("kv"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); } catch (e) { no(e); } });
db.catch(() => {});
const kv = async (mode, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction("kv", mode), q = f(t.objectStore("kv")); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };

// ---------- settings: every slider, with its randomness ----------
const pct = v => Math.round(v) + "%", ms = v => Math.round(v) + " ms";
const CTL = {
  "shock.thr": ["How hard a hit before it buzzes", 5, 100, 5, 25, pct, "light hits count", "only big hits"],
  "shock.len": ["Buzz length", 50, 800, 10, 350, ms, "quick tap", "long slam"],
  "shock.gap": ["Shortest time between hits", 30, 1000, 10, 80, ms, "rapid fire", "spread out"],
  "rumble.thr": ["How rough before it buzzes", 5, 100, 1, 20, pct, "buzzes more", "buzzes less"],
  "rumble.hang": ["How long it hangs on", 0, 60, 1, 8, pct, "stops right away", "keeps going"],
  "rumble.gap": ["Time between buzzes", 60, 600, 10, 160, ms, "fast", "slow"],
  "rumble.len": ["Buzz length on the roughest track", 30, 600, 10, 220, ms, "ticks", "solid rumble"],
  "wind.thr": ["How strong before wind starts", 0, 90, 1, 22, pct, "more wind", "less wind"],
  "wind.hang": ["How long wind hangs on", 0, 40, 1, 8, pct, "fades early", "fades late"],
  "wind.vol": ["Wind volume", 5, 80, 1, 35, pct, "quiet", "loud"],
  "strobe.thr": ["How strong before it flashes", 10, 100, 1, 47, pct, "more flashes", "fewer flashes"],
  "strobe.hold": ["Flash length", 50, 400, 10, 140, ms, "short", "long"],
  "strobe.op": ["Flash brightness", 8, 55, 1, 38, pct, "dim", "bright"],
  "music.vol": ["Music volume", 0, 100, 1, 80, pct, "off", "full"],
  "music.blend": ["How much the music changes the ride", 0, 100, 5, 50, pct, "ride only", "all music"],
  "pad.dead": ["Ignore small stick movements", 0, 40, 1, 12, pct, "touchy", "ignores more"],
  "pad.sens": ["Camera speed", 0.2, 2.5, 0.1, 1, v => v.toFixed(1) + "×", "slow", "fast"],
  "rec.thr": ["Smallest jolt that counts as a shock", 0.3, 4, 0.1, 1.6, v => v.toFixed(1) + "g", "light bumps", "big slams"]
};
const LOOK0 = RideScene.LOOK(), mergeLook = l => { l = l || {}; return { ...LOOK0, ...l, view: { ...LOOK0.view, ...l.view }, lens: { ...LOOK0.lens, ...l.lens }, obj: { ...l.obj }, spots: l.spots || [] }; };
const set = Object.assign({ v: {}, r: {}, haptics: true, shock: true, rumble: true, wind: false, strobe: false, vol: 100, mute: false, loop: true, rate: 1, view: "3rd", invert: false, cam: null, curves: [], look: null, looks: [], board: {}, sfx: true, react: true }, load("ride.settings.v2", {}));
if (!set.look && set.view === "1st") set.look = { cam: "seat" }; set.look = mergeLook(set.look);
if (load("ride.settings.v2", null) === null) { try { if (localStorage.getItem("ride.haptics") === "off") set.haptics = false; } catch (_) {} }
let setT = 0; const saveSet = () => { clearTimeout(setT); setT = setTimeout(() => store("ride.settings.v2", set), 250); };
const roll = {};       // the current random draw for each slider
const reroll = (...ks) => ks.forEach(k => roll[k] = Math.random() * 2 - 1);
const base = k => set.v[k] ?? CTL[k][4], rnd = k => set.r[k] || 0;
const val = k => clamp(base(k) + rnd(k) * (roll[k] ?? 0), CTL[k][1], CTL[k][2]);                     // new draw per event
const drift = k => clamp(base(k) + rnd(k) * R.noise(k.length * 97, performance.now() / 900), CTL[k][1], CTL[k][2]); // wanders smoothly
const sliderRefresh = [];
function slider(k) {
  const [name, lo, hi, step, , fmt, a, b] = CTL[k], id = "c-" + k.replace(".", "-"), rs = step >= 1 ? Math.max(step, Math.round((hi - lo) / 40 / step) * step) : step;
  const out = h("output"), inp = h("input", { type: "range", id, min: lo, max: hi, step }), rt = h("span"), box = h("div", { className: "rnd", role: "group", "aria-label": "Randomness for " + name });
  const show = () => { inp.value = base(k); out.textContent = fmt(base(k)); const r = rnd(k); rt.textContent = "±" + (step < 1 ? r.toFixed(1) : r); box.classList.toggle("live", r > 0); };
  inp.oninput = () => { set.v[k] = +inp.value; show(); saveSet(); };
  const bump = d => { set.r[k] = +clamp(rnd(k) + d * rs, 0, (hi - lo) / 2).toFixed(2); reroll(k); show(); saveSet(); };
  box.append(h("button", { textContent: "−", "aria-label": "Less randomness", onclick: () => bump(-1) }), rt, h("button", { textContent: "+", "aria-label": "More randomness", onclick: () => bump(1) }));
  sliderRefresh.push(show); show();
  return h("div", { className: "ctl" }, h("div", { className: "lab" }, h("label", { for: id, textContent: name }), out), h("div", { className: "line" }, inp, box), h("div", { className: "ends" }, h("span", { textContent: a }), h("span", { textContent: b })));
}
function resetBtn(keys) { return h("button", { className: "sm", textContent: "Reset", onclick: () => { keys.forEach(k => { delete set.v[k]; delete set.r[k]; }); sliderRefresh.forEach(f => f()); saveSet(); } }); }
function flag(k, label) { const b = h("button", { className: "sm" }); const show = () => { b.textContent = label + (set[k] ? ": on" : ": off"); b.classList.toggle("on", !!set[k]); }; b.onclick = () => { set[k] = !set[k]; show(); saveSet(); }; sliderRefresh.push(show); show(); return b; }
function feelCard(title, note, keys, extra) { return h("div", { className: "card" }, h("div", { className: "toggle" }, h("h2", { textContent: title }), h("div", { className: "row" }, extra, resetBtn(keys))), note && h("p", { className: "muted", textContent: note }), keys.map(slider)); }
$("feel").append(
  feelCard("Shock", "Sudden hits. Follows the Shock layers. Your phone has one motor, so a shock takes over from the rumble while it lasts.", ["shock.thr", "shock.len", "shock.gap"], flag("shock", "Shock")),
  feelCard("Rumble", "How the track feels. Follows the Rumble layers. Rougher track makes longer buzzes until they blend together.", ["rumble.thr", "rumble.hang", "rumble.gap", "rumble.len"], flag("rumble", "Rumble")),
  feelCard("Wind", "Follows the Wind layers. Turn wind on at the top of the page.", ["wind.thr", "wind.hang", "wind.vol"]),
  feelCard("Strobe", "Follows the Strobe layers. Turn strobe on at the top of the page.", ["strobe.thr", "strobe.hold", "strobe.op"]));
$("musicCtl").append(slider("music.vol"), slider("music.blend"));
$("padCtl").append(slider("pad.dead"), slider("pad.sens"));


// ---------- the ride, undo and autosave ----------
const pool = {};
let ride = R.toPieces(R.simulated(pool), pool), comp = { pic: {}, seat: {} }, rail = [], ver = 0, laneDirty = true, railVer = 0, roughVer = 0, compDur = 0;
const live = { rate: 1, add: {}, cut: 1, taken: new Set(), alt: [], altVer: 0, seat: 0, ghost: null, people: [], locked: false, guest: false, riding: false }, hooks = { frame: [], change: [], drive: [], play: [], sel: [], seek: [] };
const guard = () => { if (!live.locked) return false; say(live.guest ? "You're a rider here, so this ride can't be edited." : "This ride is view only. Unlock it on the Files tab to change it."); return true; };
let undo = [], redo = [], S = { sel: new Set(), multi: false, move: false, only: false }, clipboard = null;
let playing = false, scrubbing = false, t = 0;
const snap = () => JSON.stringify(ride);
function recompile(outs) {
  const r = live.taken.size ? R.takeForks(ride, live.taken) : ride; if (compDur !== ride.duration) { outs = null; compDur = ride.duration; }
  for (const o of outs || Object.keys(OUTS)) for (const s of ["pic", "seat"]) comp[s][o] = R.compile(r, pool, o, s);
  if (!outs || outs.includes("pitch") || outs.includes("roll")) { rail = R.buildRail(comp.pic.pitch, comp.pic.roll, ride.duration); railVer++; }
  if (!outs || outs.includes("rumble")) roughVer++;
  ver++; laneDirty = true; hooks.change.forEach(f => f(outs));
}
let saveT = 0;
function autosave() { if (live.guest) return; clearTimeout(saveT); saveT = setTimeout(() => kv("readwrite", s => s.put(JSON.stringify(R.pack(ride, pool)), "ride")).catch(() => { $("saveState").textContent = "This browser won't save rides by itself. Use Save ride file."; }), 600); }
function pushUndo(s) { undo.push(s); if (undo.length > 80) undo.shift(); redo = []; }
function edit(fn, outs) { if (guard()) return; const b = snap(); const r = fn(); if (snap() === b) return r; pushUndo(b); after(outs); return r; }
function after(outs) {
  const ids = new Set([...ride.layers.flatMap(l => l.clips.map(c => c.id)), ...segs().map(x => x.id)]); live.taken.forEach(i => ride.forks?.some(f => f.id === i) || live.taken.delete(i)); S.sel.forEach(i => ids.has(i) || S.sel.delete(i)); if (!S.sel.size) S.move = false;
  t = Math.min(t, ride.duration); recompile(outs); autosave(); refresh();
}
function restore(from, to) { if (!from.length || (live.guest && guard())) return; to.push(snap()); ride = JSON.parse(from.pop()); live.locked = live.guest || !!ride.editLock; after(); if (playing) syncMusic(true); }
function setRide(r) { if (live.guest && !live.loading) return guard(); pushUndo(snap()); ride = r; live.locked = live.guest || !!r.editLock; live.taken.clear(); S.sel.clear(); S.multi = S.move = S.only = false; t = 0; Object.assign(view, { t0: 0, pps: 26, fit: false, follow: true, zoomTo: null }); after(); }
$("btnUndo").onclick = () => restore(undo, redo); $("btnRedo").onclick = () => restore(redo, undo);

// ---------- pop-up sheets ----------
const dlg = $("dlg");
function sheet(title, ...kids) {
  editing = null;
  dlg.replaceChildren(h("div", { className: "sheethead" }, h("h2", { textContent: title }), h("button", { className: "sm", textContent: "Close", onclick: () => dlg.close() })), h("div", { className: "sheet" }, ...kids));
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener("close", () => { editing = null; stopPreview(); const f = sheet.onclose; sheet.onclose = null; f?.(); });
function seg(opts, get, put) {
  const w = h("div", { className: "seg" }), show = () => [...w.children].forEach((b, i) => { b.classList.toggle("on", get() === opts[i][0]); b.setAttribute("aria-pressed", get() === opts[i][0]); });
  opts.forEach(([v, l]) => w.append(h("button", { className: "sm", textContent: l, onclick: () => { put(v); show(); } }))); show(); return w;
}

// ---------- the layer editor ----------
const lanes = $("lanes"), lx = lanes.getContext("2d"), cache = document.createElement("canvas");
const RULER = 26, MUSIC = 44, FILM = 30, view = { t0: 0, pps: 0, fit: false, follow: true };
let W = 300, dpr = 1, energy = [];
const rowH = l => l.fold ? 24 : document.body.classList.contains("big") ? 62 : 54;
const filmH = () => ride.video ? FILM : 0; let topH = RULER + MUSIC; const X = s => (s - view.t0) * view.pps, T = x => view.t0 + x / view.pps, MAXPPS = 3000;
const fmtT = (s, d = 1) => { s = Math.round(s * 10 ** d) / 10 ** d; const m = Math.floor(s / 60 + 1e-9); return m + ":" + (s - m * 60).toFixed(d).padStart(d ? 3 + d : 2, "0"); };
const fitPps = () => W / Math.max(1, ride.duration * 1.04);
function limitView() { if (!view.pps) view.pps = 26; view.pps = view.fit ? fitPps() : clamp(view.pps, fitPps(), MAXPPS); view.t0 = clamp(view.t0, 0, Math.max(0, ride.duration * 1.04 - W / view.pps)); }
function sizeLanes() {
  dpr = Math.min(2.5, devicePixelRatio || 1); topH = RULER + MUSIC + filmH(); if ($("corner")) $("corner").style.height = topH + "px"; const w = Math.max(120, lanes.parentElement.clientWidth - $("heads").offsetWidth), H = topH + ride.layers.reduce((s, l) => s + rowH(l), 0);
  W = w; lanes.style.height = H + "px";
  for (const c of [lanes, cache]) { const a = Math.round(w * dpr), b = Math.round(H * dpr); if (c.width !== a || c.height !== b) { c.width = a; c.height = b; } }
  laneDirty = true;
}
function rowAt(y) { let p = topH; for (const l of ride.layers) { const q = p + rowH(l); if (y >= p && y < q) return l; p = q; } return null; }
function rowTop(l) { let p = topH; for (const q of ride.layers) { if (q === l) return p; p += rowH(q); } return p; }
function rr(c, x, y, w, hh, r) { c.beginPath(); c.roundRect(x, y, Math.max(0, w), hh, Math.min(r, Math.max(0, w) / 2)); }

// What's selected: effect pieces, patterns and music pieces all live in one set of ids.
const songSegs = () => ride.music?.segs || [], filmSegs = () => ride.video?.segs || [], tracks = () => [ride.music, ride.video].filter(q => q?.segs), segs = () => ride.video ? [...songSegs(), ...filmSegs()] : songSegs();
function picked() {
  const clips = [], music = segs().filter(s => S.sel.has(s.id));
  for (const l of ride.layers) for (const c of l.clips) if (S.sel.has(c.id)) clips.push({ l, c });
  return { clips, music, n: clips.length + music.length };
}
function span(p = picked()) { const all = [...p.clips.map(x => x.c), ...p.music]; return all.length ? { a: Math.min(...all.map(c => c.start)), b: Math.max(...all.map(c => c.start + c.len)) } : null; }
// Patterns sitting on a piece travel with it.
function withRiders(p) {
  const out = p.clips.slice(), have = new Set(out.map(x => x.c));
  for (const l of new Set(out.map(x => x.l))) for (const [c, under] of R.hostsOf(l)) if (!have.has(c) && under.every(u => have.has(u))) out.push({ l, c });
  return out;
}
const outsOf = list => [...new Set(list.map(x => x.l.out))];
function choose(ids, add) { if (!add) S.sel.clear(); for (const i of ids) add && S.sel.has(i) ? S.sel.delete(i) : S.sel.add(i); if (!S.sel.size) S.move = false; refresh(); }
function deselect() { S.sel.clear(); S.multi = S.move = S.only = false; refresh(); }
function itemAt(x, y) {
  const near = (list, ok) => { let best = null, d = 13; for (const c of list) { const a = X(c.start), b = X(c.start + c.len), e = x < a ? a - x : x > b ? x - b : 0; if (ok(c) && (e < d || (e === 0 && d === 0))) { d = e; best = c; } } return best; };
  if (y >= RULER && y < topH) { const s = near(y < RULER + MUSIC ? songSegs() : filmSegs(), () => true); return s && { id: s.id, seg: s }; }
  const l = rowAt(y); if (!l) return null; const hosts = R.hostsOf(l), top = y < rowTop(l) + rowH(l) * 0.5;
  const c = (top || l.fold) && near(l.clips, c => hosts.has(c) && x >= X(c.start) - 3 && x <= X(c.start + c.len) + 3) || near(l.clips, c => !hosts.has(c));
  return c && { id: c.id, l, c };
}

function renderLanes() {
  limitView(); const c = cache.getContext("2d"), H = cache.height / dpr;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.font = "11px system-ui,sans-serif"; c.textBaseline = "middle";
  const step = [0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => s * view.pps > 58) || 900;
  c.fillStyle = "#121923"; c.fillRect(0, 0, W, RULER);
  for (let i = Math.floor(view.t0 / step); X(i * step) < W; i++) { const s = i * step, x = X(s); c.fillStyle = "#222c38"; c.fillRect(x, 0, 1, H); c.fillStyle = "#9aa7b6"; c.fillText(step < 1 ? (s < 60 ? s.toFixed(2) + "s" : fmtT(s, 2)) : s < 60 ? Math.round(s) + "s" : Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0"), x + 4, 10); }
  for (const m of ride.comments) { c.fillStyle = { shock: "#ff5c74", vib: "#3ddc97", audio: "#f5b83d" }[m.type] || "#00d2ff"; const x = X(m.t); c.beginPath(); c.moveTo(x - 4, RULER - 8); c.lineTo(x + 4, RULER - 8); c.lineTo(x, RULER - 1); c.fill(); }
  c.fillStyle = "#0e141d"; c.fillRect(0, RULER, W, MUSIC);
  for (const s of songSegs()) {
    const x0 = X(s.start), x1 = X(s.start + s.len), w = Math.max(2, x1 - x0 - 1), pick = S.sel.has(s.id); if (x1 < 0 || x0 > W) continue;
    rr(c, x0, RULER + 3, w, MUSIC - 6, 6); c.fillStyle = pick ? "#7f9dc04d" : "#5a6f8826"; c.fill();
    c.fillStyle = pick ? "#cfe0f5" : "#7f95ae"; for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 2) { const e = energy[Math.floor((s.src + T(x) - s.start) * 20)] || 0; c.fillRect(x, RULER + MUSIC / 2 - e * 16, 1.4, Math.max(1, e * 32)); }
    if (w > 5) { rr(c, x0 + 0.5, RULER + 3.5, w - 1, MUSIC - 7, 6); c.strokeStyle = pick ? "#fff" : "#7f95ae"; c.lineWidth = pick ? 2 : 1; c.stroke(); }
  }
  if (!songSegs().length) { c.fillStyle = "#73808f"; c.fillText("Music goes here (Create tab)", 8, RULER + MUSIC / 2); }
  if (ride.video) { const y0 = RULER + MUSIC; c.fillStyle = "#0b1119"; c.fillRect(0, y0, W, FILM); for (const s of filmSegs()) { const x0 = X(s.start), x1 = X(s.start + s.len), w = Math.max(2, x1 - x0 - 1), pick = S.sel.has(s.id); if (x1 < 0 || x0 > W) continue; rr(c, x0, y0 + 2, w, FILM - 4, 5); c.fillStyle = pick ? "#c58bff55" : "#c58bff26"; c.fill(); c.strokeStyle = pick ? "#fff" : "#c58bff"; c.lineWidth = pick ? 2 : 1; c.stroke(); if (w > 60) { c.save(); c.clip(); c.fillStyle = "#e6d3ff"; c.fillText("▶ " + (ride.video.name || "Video"), Math.max(0, x0) + 6, y0 + FILM / 2); c.restore(); } } }
  for (const f of ride.forks || []) { const a = X(f.a), b = X(f.b); c.fillStyle = "#ffe14d"; c.fillRect(a, RULER - 3, b - a, 3); c.fillText("split: " + f.names[0], Math.max(2, a), RULER - 9); }
  const solo = ride.layers.some(l => l.solo), single = S.sel.size === 1; let y = topH;
  for (const l of ride.layers) {
    const row = rowH(l), O = OUTS[l.out], off = l.mute || (solo && !l.solo), hosts = R.hostsOf(l);
    c.fillStyle = "#222c38"; c.fillRect(0, y, W, 1);
    for (const pass of [0, 1]) for (const k of l.clips) {
      const over = hosts.has(k); if (over !== !!pass) continue;
      const hh = over && row > 30 ? Math.round(row * 0.5) : row, x0 = X(k.start), x1 = X(k.start + k.len), w = Math.max(2, x1 - x0 - 1); if (x1 < 0 || x0 > W) continue;
      const pick = S.sel.has(k.id); c.globalAlpha = off ? 0.3 : 1;
      rr(c, x0, y + 3, w, hh - 6, 5); if (over) { c.fillStyle = "#0a0e14d9"; c.fill(); } c.fillStyle = O.color + (pick ? "55" : "24"); c.fill();
      c.save(); c.clip(); c.fillStyle = O.color; const mid = y + hh / 2, top = y + 5, bot = y + hh - 5, a = Math.max(0, Math.floor(x0)), b = Math.min(W, x1);
      c.beginPath();
      for (let x = a; x < b; x += 1.5) {
        let v = 0; for (let q = 0; q < 3; q++) { const u = R.rawAt(k, clamp((x + q / 2 - x0) / view.pps, 0, k.len), O.bi, pool) * k.str; if (Math.abs(u) > Math.abs(v)) v = u; }
        v = clamp(v, O.bi ? -1 : 0, 1);
        if (O.bi) { const e = v * (hh / 2 - 6); c.rect(x, Math.min(mid, mid - e), 1.5, Math.max(1, Math.abs(e))); } else { const e = v * (bot - top); c.rect(x, bot - e, 1.5, Math.max(1, e)); }
      }
      c.globalAlpha *= 0.75; c.fill(); c.globalAlpha = off ? 0.3 : 1;
      if (w > 20 && row > 30) {
        const tag = (k.pat === "cam" ? "🎥 " + camName(k.cam) : (k.link ? "🔗" : "") + (over ? "" : k.route === "pic" ? "👁 " : k.route === "seat" ? "💺 " : "") + (k.mode === "replace" ? "▣ " : "") + (k.data ? "" : k.pat === "draw" ? "My shape" : R.PATTERNS[k.pat].name)).trim(), tx = Math.max(x0, 0) + 6;
        if (tag) { const tw = c.measureText(tag).width, ty = over ? y + 14 : y + hh - 13; c.fillStyle = "#0a0e14c4"; rr(c, tx - 3, ty - 8, tw + 6, 15, 4); c.fill(); c.fillStyle = "#fff"; c.fillText(tag, tx, ty); }
      }
      c.restore(); if (w > 5 || pick) { rr(c, x0 + 0.5, y + 3.5, w - 1, hh - 7, 5); c.strokeStyle = pick ? "#fff" : O.color; c.lineWidth = pick ? 2.2 : 1; c.stroke(); }
      if (pick && single && S.move && !l.lock && row > 30 && w > 16) { c.fillStyle = "#fff"; for (const q of [x0 + 3, x1 - 7]) { rr(c, q, mid - 9, 4, 18, 2); c.fill(); } }
      c.globalAlpha = 1;
    }
    if (!off && row > 30) {      // white line: what you'll actually feel once everything is combined
      const q = comp.seat[l.out], end = Math.min(W, X(ride.duration)); c.strokeStyle = "#ffffffc0"; c.lineWidth = 1.1; c.beginPath();
      for (let x = Math.max(0, X(0)); x < end; x += 1) { let v = 0; for (let z = 0; z < 3; z++) { const u = R.at(q, T(x + z / 3)); if (Math.abs(u) > Math.abs(v)) v = u; } c.lineTo(x, O.bi ? y + row / 2 - v * (row / 2 - 6) : y + row - 5 - v * (row - 10)); }
      c.stroke();
    }
    y += row;
  }
  c.fillStyle = "#0008"; const end = X(ride.duration); if (end < W) c.fillRect(end, 0, W - end, H);
  laneDirty = false;
}
function paintLanes(dt) {
  if (!lanes.offsetParent) return;
  edgeScroll(dt);
  if (playing && view.follow && !G.mode && (X(t) > W * 0.92 || X(t) < 0)) { view.t0 = t - W * 0.1 / view.pps; laneDirty = true; }
  if (view.zoomTo) { const z = view.zoomTo, f = Math.min(1, dt * 12), at = T(z.x); view.pps += (z.pps - view.pps) * f; if (Math.abs(z.pps / view.pps - 1) < 0.01) { view.pps = z.pps; view.zoomTo = null; } view.t0 = at - z.x / view.pps; laneDirty = true; }
  if (laneDirty) renderLanes();
  lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, lanes.width, lanes.height); lx.drawImage(cache, 0, 0);
  lx.setTransform(dpr, 0, 0, dpr, 0, 0); const x = X(t); lx.fillStyle = "#fff"; lx.fillRect(x - 1, 0, 2, lanes.height / dpr); lx.beginPath(); lx.arc(x, 7, 6, 0, 7); lx.fill();
  if (G.mode === "drag" && G.moved && G.mark !== null) { const q = X(G.mark); lx.fillStyle = "#ffd60a"; lx.fillRect(q - 1.5, RULER, 3, lanes.height / dpr); }
  if (G.mode === "seek") {
    const s = fmtT(t, G.zooms ? 2 + (G.zooms > 1) : 1) + (G.zooms ? "   zoom ×" + 4 ** G.zooms : ""); lx.font = "600 13px system-ui,sans-serif"; lx.textBaseline = "middle"; const w = lx.measureText(s).width + 16, bx = clamp(x - w / 2, 2, W - w - 2);
    lx.fillStyle = "#c94c08"; rr(lx, bx, RULER + 2, w, 24, 6); lx.fill(); lx.fillStyle = "#fff"; lx.fillText(s, bx + 8, RULER + 14);
  }
  const lost = !view.follow || x < -1 || x > W + 1; if ($("btnFind") && $("btnFind").hidden === lost) $("btnFind").hidden = !lost;
}
function buildHeads() {
  const box = $("heads"); box.replaceChildren(h("div", { id: "corner" }, h("button", { id: "btnFind", className: "sm", hidden: true, textContent: "Go to cursor", onclick: () => { view.follow = true; view.t0 = t - W * 0.4 / view.pps; laneDirty = true; } })));
  for (const l of ride.layers) {
    const tog = (k, s, name) => h("button", { textContent: s, className: l[k] ? "on" : "", title: name, "aria-label": name + " " + l.name, "aria-pressed": l[k], onclick: () => edit(() => { l[k] = !l[k]; }, null) });
    const row = h("div", { className: "hrow" + (l.fold ? " fold" : "") }, h("button", { className: "hname", textContent: (l.lock ? "🔒 " : "") + l.name + " ▾", onclick: () => layerSheet(l.id) }), !l.fold && h("div", { className: "ms" }, tog("mute", "Mute", "Mute"), tog("solo", "Solo", "Solo")));
    row.style.setProperty("--c", OUTS[l.out].color); row.style.height = rowH(l) + "px"; box.append(row);
  }
}

// ---------- touch: tap, slide, long-press, two fingers ----------
const LONG = 380, HOLD = 2000, STILL = 8;
const G = { mode: null, zooms: 0 }, ptrs = new Map();     // G = the gesture going on right now
const pos = e => { const r = lanes.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top, e.clientY]; };
const middle = () => { const p = [...ptrs.values()]; return p.length > 1 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, (p[0][2] + p[1][2]) / 2] : p[0]; };
const spread = () => { const p = [...ptrs.values()]; return Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]); };
const tick = n => { if (set.haptics && !playing) buzz(n); };
// Magnets for moving and resizing. Neighbours in the same row pull hardest; the cursor and other rows pull a little.
const rowOf = id => { const f = R.findClip(ride, id); return f ? f.l.clips : filmSegs().some(s => s.id === id) ? filmSegs() : songSegs(); };
function snapTo(x, skip, row) {
  let best = x, d = 18 / view.pps; const go = s => { const e = Math.abs(s - x); if (e < d) { d = e; best = s; } };
  for (const c of row) if (!skip.has(c.id)) { go(c.start); go(c.start + c.len); }
  if (best === x) { d = 8 / view.pps; go(t); go(0); go(ride.duration); for (const list of [segs(), ...ride.layers.map(l => l.clips)]) for (const c of list) if (!skip.has(c.id)) { go(c.start); go(c.start + c.len); } }
  G.mark = best === x ? null : best; return best;
}
function snapMove(orig, d, skip) {     // how far the group should really move, given how far the finger went
  const a = Math.min(...orig.map(o => o.start)), b = Math.max(...orig.map(o => o.start + o.len)), P = view.pps, near = 22 / P;
  const list = orig.length > 40 ? [orig.find(o => o.start === a), orig.find(o => o.start + o.len === b)] : orig, rows = new Map();
  for (const o of list) { const row = rowOf(o.id); if (!rows.has(row)) rows.set(row, { stay: row.filter(c => !skip.has(c.id) && c.start < b + d + near + 1 && c.start + c.len > a + d - near - 1), mine: [] }); rows.get(row).mine.push(o); }
  const clash = e => { for (const { stay, mine } of rows.values()) for (const o of mine) if (!o.pat) for (const c of stay) if (!c.pat && Math.min(o.start + e + o.len, c.start + c.len) - Math.max(o.start + e, c.start) > 0.02) return true; return false; };
  let best = d, score = near, mark = null; const go = (e, at, reach) => { const q = Math.abs(e - d); if (q > reach || a + e < -1e-6) return; const v = q + (clash(e) ? near * 0.7 : 0); if (v < score) { score = v; best = e; mark = at; } };
  for (const { stay, mine } of rows.values()) for (const o of mine) for (const c of stay) for (const at of [c.start, c.start + c.len]) { go(at - o.start, at, near); go(at - o.start - o.len, at, near); }
  if (mark === null) for (const at of [t, 0, ride.duration, ...[segs(), ...ride.layers.map(l => l.clips)].flatMap(q => q.filter(c => !skip.has(c.id)).flatMap(c => [c.start, c.start + c.len]))]) { go(at - a, at, 8 / P); go(at - b, at, 8 / P); }
  if (mark !== null && mark !== G.mark) tick(12); G.mark = mark; return Math.max(-a, best);
}

// While seeking, the cursor grabs the start or end of any piece in the row under your finger.
function stickyT(x) {
  const y = middle()?.[1] ?? 0, l = rowAt(y), list = l ? l.clips : y >= RULER + MUSIC && ride.video ? filmSegs() : songSegs(); let best = null, d = G.moved ? 9 : 18;
  for (const c of list) for (const e of [c.start, c.start + c.len]) { const q = Math.abs(X(e) - x); if (q < d) { d = q; best = e; } }
  if (best !== null && best !== G.stuck) tick(12); G.stuck = best; return best ?? T(x);
}
function startSeek(x) {
  clearTimeout(G.timer); Object.assign(G, { mode: "seek", zooms: 0, home: { pps: view.pps, fit: view.fit }, x, hold: x, stuck: null }); view.follow = true; scrubbing = true; song.pause(); seek(stickyT(x)); armZoom();
}
function armZoom() {        // finger resting for two seconds: zoom in for finer control, again and again
  clearTimeout(G.timer); G.hold = G.x;
  G.timer = setTimeout(() => { if (G.mode !== "seek") return; const pps = Math.min(MAXPPS, (view.zoomTo?.pps || view.pps) * 4); if (pps > view.pps * 1.05) { view.fit = false; view.zoomTo = { pps, x: X(t) }; G.zooms++; tick(25); } armZoom(); }, HOLD);
}
function edgeScroll(dt) {   // near the edge while seeking or moving: keep sliding along
  if (G.mode !== "seek" && G.mode !== "drag") return; const p = ptrs.size && middle(); if (!p) return; const x = p[0], m = 26, d = x < m ? (x - m) / m : x > W - m ? (x - W + m) / m : 0;
  if (!d || view.zoomTo || (G.mode === "seek" && !G.moved)) return; const was = view.t0; view.t0 += clamp(d, -1, 1) * dt * W * 0.6 / view.pps; limitView(); if (view.t0 === was) return; laneDirty = true;
  if (G.mode === "seek") { seek(stickyT(clamp(x, 0, W))); armZoom(); } else moveBy();
}
function startDrag(edge) {
  if (guard()) { G.mode = "wait"; return; }
  const p = picked(), list = withRiders(p).filter(x => !x.l.lock); clearTimeout(G.timer);
  Object.assign(G, { mode: "drag", edge, moved: false, mark: null, before: snap(), t0: T(middle()[0]), y: middle()[1], x: middle()[0], ids: new Set([...list.map(x => x.c.id), ...p.music.map(s => s.id)]), from: new Map([...list.map(x => x.c), ...p.music].map(c => [c.id, { ...c }])) });
  if (!G.from.size) { G.mode = "wait"; if (p.n) say("That layer is locked."); }
}
function moveBy() {
  const from = G.from, d = T(middle()[0]) - G.t0, orig = [...from.values()], outs = new Set();
  const live = id => R.findClip(ride, id) || { c: segs().find(s => s.id === id) };
  if (G.edge) {
    const o = orig[0], f = live(o.id), c = f.c, whole = R.isWhole(o), end = o.start + o.len, k = o.k || 1, src = o.src !== undefined ? "src" : "s0", max = o.src !== undefined ? (filmSegs().includes(c) ? ride.video.len || 1e6 : energy.length / 20) : o.data ? R.dataLen(pool[o.data]) : o.pl;
    if (G.edge > 0) { let len = Math.max(0.06, snapTo(end + d, G.ids, rowOf(o.id)) - o.start); if (!whole) len = Math.min(len, (max - o[src]) / k); c.len = len; }
    else { let s = clamp(snapTo(o.start + d, G.ids, rowOf(o.id)), 0, end - 0.06); if (!whole) s = Math.max(s, o.start - o[src] / k); c.start = s; c.len = end - s; if (!whole) c[src] = Math.max(0, o[src] + (s - o.start) * k); }
    if (whole) c.pl = c.len * k; if (f.l) { outs.add(f.l.out); R.syncLinks(ride, c).forEach(x => outs.add(x)); }
  } else {
    const e = snapMove(orig, d, G.ids);
    for (const o of orig) { const f = live(o.id); f.c.start = o.start + e; if (f.l) outs.add(f.l.out); }
    for (const o of orig) { const f = live(o.id); if (f.l && f.c.link) R.syncLinks(ride, f.c).forEach(x => outs.add(x)); }
  }
  G.outs = [...outs]; G.live = true; laneDirty = true;
}
function endGesture(cancel) {
  clearTimeout(G.timer); const m = G.mode;
  if (m === "drag" && G.moved) { if (cancel) { ride = JSON.parse(G.before); after(); } else if (snap() !== G.before) { growRide(); pushUndo(G.before); after(G.outs); if (playing) syncMusic(true); } }
  if (m === "seek") { scrubbing = false; if (G.zooms) { const x = X(t); view.zoomTo = { pps: G.home.pps, x: clamp(x, W * 0.1, W * 0.9) }; view.t0 = t - view.zoomTo.x / view.pps; view.fit = false; } if (playing) syncMusic(true); }
  G.zooms = 0; G.mode = ptrs.size ? "wait" : null; laneDirty = true;
}
lanes.addEventListener("contextmenu", e => e.preventDefault());
lanes.addEventListener("pointerdown", e => {
  lanes.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, pos(e)); const [x, y] = pos(e);
  if (ptrs.size === 1) {
    G.moved = false; if (y < RULER) return startSeek(x);
    const hit = itemAt(x, y); Object.assign(G, { mode: "tap", x, y, cy: e.clientY, sy: scrollY, v0: view.t0, hit });
    if (S.move && hit && S.sel.has(hit.id)) { const c = hit.c || hit.seg, w = c.len * view.pps, z = Math.min(16, w / 3); return startDrag(S.sel.size === 1 && !(hit.l?.lock) ? (x < X(c.start) + z ? -1 : x > X(c.start + c.len) - z ? 1 : 0) : 0); }
    G.timer = setTimeout(() => { if (G.mode === "tap") { tick(15); startSeek(ptrs.size ? middle()[0] : x); } }, LONG); return;
  }
  if (ptrs.size > 2 || (G.mode === "drag" && G.moved)) return;
  if (G.mode === "seek") endGesture(); clearTimeout(G.timer); const m = middle();
  Object.assign(G, { mode: "two", x: m[0], y: m[1], cy: m[2], sy: scrollY, v0: view.t0, d0: Math.max(30, spread()), pinch: 0, moved: false });
  G.timer = setTimeout(() => {       // two fingers resting on a piece: grab it
    if (G.mode !== "two" || G.moved) return; const m = middle(), hit = itemAt(m[0], m[1]) || [...ptrs.values()].map(p => itemAt(p[0], p[1])).find(Boolean); if (!hit) return;
    if (!S.sel.has(hit.id)) choose([hit.id], S.multi); S.move = true; tick(40); refresh(); startDrag(0);
  }, HOLD);
});
lanes.addEventListener("pointermove", e => {
  if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, pos(e)); const [x, y, cy] = middle(), dx = x - G.x, dy = cy - G.cy;
  if (G.mode === "tap") { if (Math.hypot(dx, dy) < STILL) return; clearTimeout(G.timer); G.mode = Math.abs(dx) > Math.abs(dy) ? "pan" : "scroll"; }
  if (G.mode === "pan") { view.fit = false; view.follow = false; view.t0 = G.v0 - dx / view.pps; laneDirty = true; }
  else if (G.mode === "scroll") scrollTo(0, G.sy - dy);
  else if (G.mode === "seek") { G.x = x; if (Math.abs(x - G.hold) > STILL) { G.moved = true; armZoom(); } if (!view.zoomTo && G.moved) seek(stickyT(clamp(x, 0, W))); }
  else if (G.mode === "two") {
    if (ptrs.size < 2) return; const d = spread(); if (!G.moved && Math.hypot(dx, dy) < 12 && Math.abs(d - G.d0) < 22) return; G.moved = true; clearTimeout(G.timer); view.fit = false; view.follow = false;
    if (!G.pinch && Math.abs(d - G.d0) > 40) { G.pinch = d; G.pps = view.pps; G.at = T(x); }
    if (G.pinch) { view.pps = clamp(G.pps * d / G.pinch, fitPps(), MAXPPS); view.t0 = G.at - x / view.pps; } else { view.t0 = G.v0 - dx / view.pps; if (Math.abs(dy) > 20) scrollTo(0, G.sy - dy); }
    laneDirty = true;
  } else if (G.mode === "drag") { if (!G.moved && Math.abs(dx) < 5) return; G.moved = true; moveBy(); }
});
function lift(e) {
  if (!ptrs.has(e.pointerId)) return; const cancel = e.type === "pointercancel", m = G.mode;
  if (m === "tap" && !cancel) {
    clearTimeout(G.timer); ptrs.delete(e.pointerId); G.mode = null; const f = G.hit;
    if (f?.l?.lock) return say(f.l.name + " is locked. Tap its name to unlock it.");
    if (f) S.multi ? choose([f.id], true) : choose([f.id]); else if (!S.multi) deselect(); return;
  }
  if (m === "drag" || ptrs.size === 1 || m === "two") endGesture(cancel);
  ptrs.delete(e.pointerId); G.mode = ptrs.size ? "wait" : null;
}
lanes.addEventListener("pointerup", lift); lanes.addEventListener("pointercancel", lift);
function zoom(f, x = X(t) > 0 && X(t) < W ? X(t) : W / 2) { const a = T(x); view.fit = false; view.zoomTo = null; view.pps *= f; limitView(); view.t0 = a - x / view.pps; laneDirty = true; }
lanes.addEventListener("wheel", e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.004), pos(e)[0]); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); view.fit = view.follow = false; view.t0 += (e.deltaX || e.deltaY) / view.pps; laneDirty = true; } }, { passive: false });
$("zoomIn").onclick = () => zoom(1.8); $("zoomOut").onclick = () => zoom(1 / 1.8); $("zoomFit").onclick = () => { view.fit = true; view.t0 = 0; view.zoomTo = null; laneDirty = true; };
$("btnBig").onclick = () => { const b = document.body.classList.toggle("big"); $("btnBig").textContent = b ? "Show the ride" : "Bigger editor"; refresh(); sizeAll(); };
$("btnTrim").onclick = () => { if (t < 1) return say("Move the cursor to where the ride should end first."); edit(() => { R.clearRange(ride.layers, t, ride.duration + 1); for (const q of tracks()) q.segs = q.segs.filter(s => s.start < t - 0.02).map(s => ({ ...s, len: Math.min(s.len, t - s.start) })); if (ride.forks) ride.forks = ride.forks.filter(f => f.b <= t); ride.comments = ride.comments.filter(c => c.t <= t); ride.duration = t; }); };

// ---------- select, move, split, copy, cut, paste, delete ----------
$("bSelect").onclick = () => { if (S.sel.size || S.multi) deselect(); else { S.multi = true; refresh(); } };
$("bMore").onclick = () => $("selPanel").scrollIntoView({ block: "center", behavior: "smooth" });
$("btnFold").onclick = () => { const f = !ride.layers.every(l => l.fold); ride.layers.forEach(l => l.fold = f); autosave(); refresh(); };
$("bMove").onclick = () => { S.move = !S.move; refresh(); };
$("bSplit").onclick = () => split();
function split() {
  const x = Math.round(t * HZ) / HZ, p = picked(), on = c => c.start < x - 0.02 && c.start + c.len > x + 0.02, made = [];
  const cl = p.n ? p.clips : ride.layers.filter(l => !l.lock).flatMap(l => l.clips.map(c => ({ l, c }))), mu = p.n ? p.music : segs().slice();
  const go = cl.filter(q => on(q.c) && !q.l.lock), gm = mu.filter(on);
  if (!go.length && !gm.length) return say(p.n ? "The cursor isn't over what's selected. Deselect to split everything at the cursor." : "Nothing under the cursor to split.");
  edit(() => { for (const { l, c } of go) { const b = R.splitClip(l, c, x); if (b) made.push(b.id); } for (const s of gm) { const b = { id: R.newId("s"), start: x, len: s.start + s.len - x, src: s.src + x - s.start }; s.len = x - s.start; tracks().find(q => q.segs.includes(s)).segs.push(b); made.push(b.id); } if (p.n) { S.sel.clear(); made.forEach(i => S.sel.add(i)); } }, outsOf(go));
  say(p.n ? "Split at " + fmtT(x, 2) + "." : "Split " + made.length + (made.length === 1 ? " piece" : " pieces") + " at " + fmtT(x, 2) + ". To split just one, select it first.");
}
function copySel(quiet) {
  const p = picked(); if (!p.n) return; const list = withRiders(p), a = Math.min(span(p).a, ...list.map(x => x.c.start)), rows = [];
  for (const l of ride.layers) { const mine = l.clips.filter(c => list.some(x => x.c === c)); if (mine.length) rows.push({ layer: l.id, out: l.out, clips: mine.map(c => { const o = { ...c, start: c.start - a }; delete o.link; return o; }) }); }
  clipboard = { rows, music: p.music.map(s => ({ ...s, start: s.start - a, film: filmSegs().includes(s) })), song: ride.music?.name, film: ride.video?.name }; buttons(); if (!quiet) say("Copied. Move the cursor where you want it, then tap Paste.");
}
function removeSel(riders) {
  const p = picked(); if (!p.n) return 0; const list = (riders ? withRiders(p) : p.clips).filter(x => !x.l.lock), gone = new Set([...list.map(x => x.c.id), ...p.music.map(s => s.id)]);
  edit(() => { for (const l of ride.layers) l.clips = l.clips.filter(c => !gone.has(c.id)); for (const q of tracks()) q.segs = q.segs.filter(s => !gone.has(s.id)); if (ride.video && !ride.video.segs.length) { ride.video = null; hooks.video?.(); } }, outsOf(list));
  if (playing) syncMusic(true); if (!S.sel.size) { S.move = false; refresh(); } return gone.size;
}
function cutSel() { if (!S.sel.size) return; copySel(true); removeSel(true); say("Cut. Move the cursor where you want it, then tap Paste."); }
function delSel() { const n = removeSel(false); if (n) say("Deleted " + n + (n === 1 ? " piece" : " pieces") + ". Undo brings " + (n === 1 ? "it" : "them") + " back."); }
function paste() {
  if (!clipboard) return; const made = [];
  edit(() => { made.push(...R.pasteRange(ride, clipboard, t).map(c => c.id)); for (const s of clipboard.music) { const q = s.film ? ride.video : ride.music; if (!q || q.name !== (s.film ? clipboard.film : clipboard.song)) continue; const o = { ...s, id: R.newId("s"), start: t + s.start }; delete o.film; q.segs.push(o); made.push(o.id); } growRide(); S.sel.clear(); made.forEach(i => S.sel.add(i)); });
  if (playing) syncMusic(true); say(made.length ? "Pasted at " + fmtT(t) + "." : "Those layers are locked or gone.");
}
$("bCopy").onclick = () => copySel(); $("bCut").onclick = cutSel; $("bPaste").onclick = paste; $("bDel").onclick = delSel; $("bEdit").onclick = () => { const p = picked(); if (p.clips.length === 1) editSheet(p.clips[0].c.id); };
function growRide() { R.grow(ride); for (const s of segs()) ride.duration = Math.max(ride.duration, s.start + s.len); }

// ---------- layers ----------
function outButtons(pick, cams) {
  const by = {}; for (const o in OUTS) if (!OUTS[o].cam || cams) (by[OUTS[o].group] ||= []).push(o);
  return h("div", { style: "display:grid;gap:8px" }, Object.keys(by).map(g => h("div", {}, h("p", { className: "muted", textContent: g }), h("div", { className: "chips" }, by[g].map(o => { const b = h("button", { className: "sm", textContent: OUTS[o].name, onclick: () => pick(o) }); b.style.borderLeft = "5px solid " + OUTS[o].color; return b; })))));
}
$("btnAddLayer").onclick = () => sheet("Add a layer", h("p", { className: "muted", textContent: "What should this layer control?" }), outButtons(o => { edit(() => { ride.layers.push(R.makeLayer(o, { name: freshName(o), clips: o === "cam" ? [R.makeClip({ len: ride.duration, pat: "cam", cam: "chase" })] : [] })); }, [o]); dlg.close(); if (o === "cam") say("Camera layer added. Split it, then tap Edit on a piece to pick its camera."); }, true));
const freshName = o => { const n = ride.layers.filter(l => l.out === o).length; return OUTS[o].name + (n ? " " + (n + 1) : ""); };
function cloneTo(clips, from, to, link) { return clips.map(c => { const o = { ...c, id: R.newId("c") }; delete o.link; if (link) o.link = c.link || (c.link = R.newId("k")); return R.convert(o, from, to); }); }
function layerSheet(id) {
  const l = ride.layers.find(x => x.id === id); if (!l) return; let link = false, i = ride.layers.indexOf(l);
  const name = h("input", { type: "text", value: l.name, "aria-label": "Layer name", onchange: () => edit(() => { l.name = name.value.trim() || OUTS[l.out].name; }, []) });
  const flagB = (k, a, b) => h("button", { className: "sm" + (l[k] ? " on" : ""), textContent: l[k] ? b : a, onclick: () => { edit(() => { l[k] = !l[k]; }, k === "mute" || k === "solo" ? null : []); layerSheet(id); } });
  const move = d => { edit(() => { ride.layers.splice(i, 1); ride.layers.splice(i + d, 0, l); }); layerSheet(id); };
  sheet(l.name, name, h("div", { className: "row" }, flagB("mute", "Mute", "Muted"), flagB("solo", "Solo", "Solo on"), flagB("lock", "Lock", "Locked"), flagB("fold", "Fold small", "Unfold"), h("button", { className: "sm", textContent: "Move up", disabled: i === 0, onclick: () => move(-1) }), h("button", { className: "sm", textContent: "Move down", disabled: i === ride.layers.length - 1, onclick: () => move(1) })),
    l.clips.some(c => c.data && c.len > 4) && h("button", { textContent: "Break its long bars into small pieces", onclick: () => { edit(() => l.clips.slice().forEach(c => c.data && c.len > 4 && R.breakClip(l, c, pool)), [l.out]); dlg.close(); } }),
    OUTS[l.out].cam ? "" : h("h3", { textContent: "Duplicate this layer onto…" }), OUTS[l.out].cam ? "" : h("p", { className: "muted", textContent: "The copy lands at exactly the same times. Separate copies can be edited on their own. Linked copies follow each other until you unlink them." }),
    OUTS[l.out].cam ? "" : seg([[false, "Separate copy"], [true, "Linked copy"]], () => link, v => link = v),
    OUTS[l.out].cam ? "" : outButtons(o => { edit(() => { ride.layers.splice(ride.layers.indexOf(l) + 1, 0, R.makeLayer(o, { name: freshName(o), clips: cloneTo(l.clips, l.out, o, link) })); }); dlg.close(); say(l.name + " copied to a new " + OUTS[o].name + " layer."); }),
    OUTS[l.out].cam ? "" : h("h3", { textContent: "Change what this layer controls" }), OUTS[l.out].cam ? "" : outButtons(o => { edit(() => { if (l.name.startsWith(OUTS[l.out].name)) l.name = freshName(o); l.clips.forEach(c => R.convert(c, l.out, o)); l.out = o; }); dlg.close(); }),
    h("div", { className: "sheetfoot" }, h("button", { className: "bad", textContent: "Delete layer", onclick: () => { edit(() => { ride.layers.splice(ride.layers.indexOf(l), 1); }); dlg.close(); say("Layer deleted. Undo brings it back."); } })));
}

// ---------- editing one piece or pattern ----------
function mini(label, min, max, step, get, put, fmt, outs) {
  let b4 = null; const out = h("output"), id = "m" + R.newId(""), i = h("input", { type: "range", id, min, max, step, value: get() }); out.textContent = fmt(get());
  i.oninput = () => { if (live.locked) { i.value = get(); return guard(); } if (b4 === null) b4 = snap(); put(+i.value); out.textContent = fmt(+i.value); laneDirty = true; };
  i.onchange = () => { if (b4 === null) return; const s = b4; b4 = null; if (snap() !== s) { pushUndo(s); recompile(outs()); autosave(); buttons(); } };
  return h("div", { className: "mini" }, h("label", { for: id }, label, out), i);
}
const FACE = [["both", "👁💺 Both"], ["pic", "👁 Picture only"], ["seat", "💺 Ride only"]];
const titleOf = c => c.pat === "cam" ? camName(c.cam) + " camera" : c.data ? "Piece" : c.pat === "draw" ? "My shape" : R.PATTERNS[c.pat].name;
let editing = null;
function editSheet(id) {
  const f = R.findClip(ride, id); if (!f) { editing = null; if (dlg.open) dlg.close(); return; } const { l, c } = f, O = OUTS[l.out], keep = editing === id ? dlg.scrollTop : 0;
  const outs = () => [...new Set([l.out, ...R.syncLinks(ride, c)])], deg = c.pat && O.bi, P = c.pat && R.PATTERNS[c.pat], under = R.hostsOf(l).get(c);
  const m = (n, a, b, s, k, fmt, pre) => mini(n, a, b, s, () => pre ? pre[0](c[k]) : c[k], v => { c[k] = pre ? pre[1](v) : v; }, fmt, outs), x100 = [v => Math.round(v * 100), v => v / 100];
  if (O.cam) { sheet("Camera from " + fmtT(c.start) + " to " + fmtT(c.start + c.len), h("div", { className: "chips" }, camList().map(([k, n]) => h("button", { className: c.cam === k ? "on" : "", textContent: n, onclick: () => { edit(() => { c.cam = k; }, []); set.look.director = true; editSheet(id); } }))), h("p", { className: "muted", textContent: "Plays when Auto cameras is on." })); editing = id; return; }
  const pic = h("canvas", { style: "width:100%;height:64px;background:#0d1117;border-radius:8px" });
  sheet(titleOf(c) + " on " + l.name,
    h("div", {}, pic, h("p", { className: "muted", textContent: fmtT(c.start) + " to " + fmtT(c.start + c.len) + ", " + c.len.toFixed(2) + " seconds" })),
    h("div", { className: "row" }, h("button", { className: "go", textContent: "Feel it", onclick: () => preview(l.out, c) }), h("button", { textContent: c.data ? "Turn into a pattern" : "Swap the pattern", onclick: () => patternSheet(id) }), h("button", { textContent: "Redraw its shape", onclick: () => drawSheet(id) })),
    (l.out === "light" || l.out === "strobe") && h("label", { className: "toggle" }, "Color", h("input", { type: "color", value: c.color || (l.out === "strobe" ? "#ffffff" : "#ffd27a"), style: "width:80px;padding:4px", onchange: e => edit(() => { c.color = e.target.value; }, [l.out]) })),
    under ? h("div", { className: "row" }, h("span", { className: "muted", textContent: "Picture and ride follow the piece it sits on." }), h("button", { className: "sm", textContent: "Edit that piece", onclick: () => { choose([under[0].id]); editSheet(under[0].id); } }))
      : h("div", { className: "row" }, h("span", { className: "muted", textContent: "This piece drives:" }), seg(FACE, () => c.route, v => { edit(() => { c.route = v; }, [l.out]); })),
    h("div", { className: "minis" },
      m("Strength", 0, deg ? O.full : 200, 1, "str", v => deg ? v + "°" : v + "%", deg ? [v => Math.round(v * O.full), v => v / O.full] : x100),
      !under && c.route !== "seat" && m("👁 Amount in the picture", 0, 200, 5, "pic", v => v + "%", x100), !under && c.route !== "pic" && m("💺 Amount on the ride", 0, 200, 5, "seat", v => v + "%", x100),
      !under && c.route !== "pic" && m("💺 Feel it before you see it", -1, 1, 0.05, "lead", v => v === 0 ? "same time" : Math.abs(v).toFixed(2) + (v > 0 ? "s early" : "s late")),
      P && m("Speed", 0.25, 4, 0.05, "speed", v => v.toFixed(2) + "×"), m("Randomness", 0, 100, 5, "rand", v => v + "%", x100), m("Stutter cuts", 0, 16, 1, "chop", v => v ? v + " per second" : "none"), m("Smooth the edges", 0, 2, 0.1, "soft", v => v ? v.toFixed(1) + "s" : "off")),
    h("div", { className: "row" }, h("span", { className: "muted", textContent: "Where it overlaps others:" }), seg([["mix", "Mix"], ["replace", "Replace"]], () => c.mode, v => edit(() => { c.mode = v; if (v === "replace") { l.clips.splice(l.clips.indexOf(c), 1); l.clips.push(c); } }, [l.out]))),
    h("div", { className: "row" }, h("button", { textContent: "Flip", className: c.flip ? "on" : "", onclick: () => edit(() => { c.flip = !c.flip; }, [l.out]) }), P && h("button", { textContent: "Reshuffle", onclick: () => edit(() => { c.seed = Math.floor(Math.random() * 1e9); }, outs()) }), c.link && h("button", { textContent: "Unlink", onclick: () => edit(() => { delete c.link; }, []) })),
    c.link ? h("p", { className: "muted", textContent: "Linked: timing, pattern, speed, randomness and stutter changes also change its copies." }) : "");
  editing = id; dlg.scrollTop = keep; sketch(pic, u => { const v = clamp(R.rawAt(c, u * c.len, O.bi, pool) * c.str, -1, 1); return O.bi ? v / 2 + 0.5 : Math.max(0, v); }, O.color, 720, 128);
}

// ---------- what you can do with the selection ----------
function selPanel() {
  const box = $("selPanel"), p = picked(); box.hidden = !p.n; if (!p.n) return; const s = span(p), cl = p.clips.filter(x => !x.l.lock), one = p.n === 1 && p.clips[0], outs = outsOf(cl);
  const each = fn => edit(() => { for (const x of cl) fn(x.c, x.l); }, outs), ask = (title, node, go, act = "Apply") => sheet(title, node, h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: act, onclick: () => { go(); dlg.close(); } })));
  const more = f => () => { ride.layers.forEach(l => { if (!l.lock) for (const c of l.clips) if (f(c, l)) S.sel.add(c.id); }); S.multi = true; refresh(); };
  const mine = new Set(p.clips.map(x => x.l)), big = cl.filter(x => x.c.data && x.c.len > 1.5), pieces = cl.filter(x => !R.hostsOf(x.l).has(x.c));
  box.replaceChildren(...[h("h2", { textContent: (one ? titleOf(one.c) + " on " + one.l.name : p.n === 1 ? (filmSegs().includes(p.music[0]) ? "Video piece" : "Music piece") : p.n + " pieces selected") + ", " + fmtT(s.a) + " to " + fmtT(s.b) }),
    h("div", { className: "row" }, h("button", { className: "go", textContent: "+ Add pattern this size", onclick: () => patternSheet() }), h("button", { className: S.only ? "on" : "", textContent: S.only ? "Playing only this part" : "Play only this part", onclick: () => { S.only = !S.only; if (S.only) { seek(s.a); play(true); } refresh(); } })),
    pieces.length > 0 && !pieces.every(x => OUTS[x.l.out].cam) && h("div", { className: "row" }, h("span", { className: "muted", textContent: "Drives:" }), FACE.map(([v, n]) => h("button", { className: "sm" + (pieces.every(x => x.c.route === v) ? " on" : ""), textContent: n, onclick: () => edit(() => pieces.forEach(x => x.c.route = v), outs) }))),
    cl.length > 0 && h("div", { className: "row" },
      h("button", { className: "sm", textContent: "Intensity", onclick: () => { let v = 1; ask("Intensity", h("div", {}, mini("Make it", 0, 300, 5, () => 100, x => v = x / 100, x => x + "%", () => []), h("p", { className: "muted", textContent: "100% leaves it as it is." })), () => each(c => { c.str *= v; })); } }),
      h("button", { className: "sm", textContent: "Stretch", onclick: () => stretchSheet(cl, s) }),
      h("button", { className: "sm", textContent: "Stutter cuts", onclick: () => { let v = 6; ask("Stutter cuts", h("div", {}, mini("How fast", 0, 16, 1, () => 6, x => v = x, x => x ? x + " per second" : "none", () => [])), () => each(c => { c.chop = v; })); } }),
      h("button", { className: "sm", textContent: "Vary it", onclick: () => { let a = 0.4; ask("Vary it", h("div", {}, h("p", { className: "muted", textContent: "Keeps the timing but adds small stutters, gaps and strength changes." }), mini("How different", 5, 100, 5, () => 40, v => a = v / 100, v => v + "%", () => [])), () => each(c => { delete c.link; R.vary(c, a); })); } }),
      h("button", { className: "sm", textContent: "Copy to another layer", onclick: () => copyToSheet(cl) }),
      big.length > 0 && h("button", { className: "sm", textContent: "Break into small pieces", onclick: () => { edit(() => big.forEach(x => R.breakClip(x.l, x.c, pool)), outs); deselect(); } })),
    h("div", { className: "row" }, h("span", { className: "muted", textContent: "Also select:" }), h("button", { className: "sm", textContent: "Same time, all layers", onclick: more(c => c.start < s.b - 0.03 && c.start + c.len > s.a + 0.03) }), mine.size > 0 && h("button", { className: "sm", textContent: "The rest of the layer", onclick: more((c, l) => mine.has(l)) }), h("button", { className: "sm", textContent: "Everything after it", onclick: more(c => c.start >= s.b - 0.03) })), ...hooks.sel.map(f => f(s, p, cl))].filter(Boolean));
}
function stretchSheet(cl, s) {
  const was = s.b - s.a; let len = was, push = false; const box = h("input", { type: "number", min: 0.1, step: 0.1, value: was.toFixed(1), "aria-label": "New length in seconds", oninput: () => len = +box.value }), list = withRiders({ clips: cl }).filter(x => !x.l.lock);
  const q = f => h("button", { className: "sm", textContent: f + "×", onclick: () => { len = was * f; box.value = len.toFixed(1); } });
  sheet("Stretch", h("p", { className: "muted", textContent: "It's " + was.toFixed(1) + " seconds now. Longer plays slower, shorter plays faster. Music doesn't stretch." }), h("div", { className: "row" }, q(0.5), q(1.5), q(2), q(3)), h("label", {}, "New length in seconds", box), h("h3", { textContent: "What about everything after it?" }), seg([[false, "Leave it"], [true, "Move it over"]], () => push, v => push = v),
    h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Stretch", onclick: () => { if (!(len >= 0.1 && len <= 3600)) return; const f = len / was, d = len - was, me = new Set(list.map(x => x.c)); edit(() => { if (push) { for (const l of ride.layers) if (!l.lock) for (const c of l.clips) if (!me.has(c) && c.start >= s.b - 0.02) { c.start += d; delete c.link; } for (const m of segs()) if (m.start >= s.b - 0.02) m.start += d; } for (const { c } of list) { c.start = s.a + (c.start - s.a) * f; c.len *= f; c.k /= f; delete c.link; } growRide(); }); dlg.close(); } })));
}
function copyToSheet(cl) {
  let link = false; const put = (o, L) => { edit(() => { if (!L) { L = R.makeLayer(o, { name: freshName(o) }); ride.layers.splice(ride.layers.indexOf(cl[0].l) + 1, 0, L); } for (const x of cl) if (x.l !== L) L.clips.push(...cloneTo([x.c], x.l.out, L.out, link)); }); dlg.close(); say("Copied to " + L.name + ", at the same time."); };
  sheet("Copy to another layer", seg([[false, "Separate copy"], [true, "Linked copy"]], () => link, v => link = v), h("p", { className: "muted", textContent: "Copies land at exactly the same time. Onto a tilt or swivel they start gentle and smoothed, so turn up Strength for more." }),
    h("h3", { textContent: "Onto a layer you have" }), h("div", { className: "chips" }, ride.layers.filter(x => !x.lock && !OUTS[x.out].cam && !(cl.every(q => q.l === x))).map(x => { const b = h("button", { className: "sm", textContent: x.name, onclick: () => put(null, x) }); b.style.borderLeft = "5px solid " + OUTS[x.out].color; return b; })),
    h("h3", { textContent: "Onto a new layer" }), outButtons(o => put(o)));
}

// ---------- patterns ----------
function sketch(cv, fn, color, w = 180, hh = 76) { cv.width = w; cv.height = hh; const c = cv.getContext("2d"); c.strokeStyle = color || "#ffb48a"; c.lineWidth = 3; c.lineJoin = "round"; c.beginPath(); for (let x = 0; x <= w - 4; x += 1) c.lineTo(x + 2, hh - 6 - fn(x / (w - 4)) * (hh - 12)); c.stroke(); }
function patternSheet(swapId) {
  swapId = typeof swapId === "string" ? swapId : null; const swap = swapId && R.findClip(ride, swapId), p = picked(), s = span(p);
  // One spot per selected piece, so the pattern comes out exactly that size. Otherwise it goes in at the cursor.
  const spots = swap ? [{ a: swap.c.start, len: swap.c.len, l: swap.l }] : [...p.clips.map(x => ({ a: x.c.start, len: x.c.len, l: x.l })), ...p.music.map(m => ({ a: m.start, len: m.len }))];
  const fixed = spots.length > 0, own = spots.some(q => q.l && !q.l.lock && !OUTS[q.l.out].cam); if (!fixed) spots.push({ a: t, len: 0 });
  const rumble = ride.layers.find(l => l.out === "rumble" && !l.lock) || ride.layers.find(l => !l.lock); let mode = "mix", dest = own ? "own" : rumble ? rumble.id : "new:rumble", pick = null, pts = null;
  const lenBox = h("input", { type: "number", min: 0.1, step: 0.1, placeholder: "auto", "aria-label": "Length in seconds" });
  const sel = h("select", { "aria-label": "Layer", onchange: () => dest = sel.value }, own && h("option", { value: "own", textContent: "Same layer as what's selected" }), ride.layers.filter(l => !l.lock && !OUTS[l.out].cam).map(l => h("option", { value: l.id, textContent: l.name })), Object.keys(OUTS).filter(o => !OUTS[o].cam).map(o => h("option", { value: "new:" + o, textContent: "New layer: " + OUTS[o].name }))); sel.value = dest;
  const layerFor = q => dest === "own" ? (q.l && !q.l.lock && !OUTS[q.l.out].cam ? q.l : null) : ride.layers.find(l => l.id === dest) || null, outFor = q => dest.startsWith("new:") ? dest.slice(4) : layerFor(q)?.out || "rumble";
  const make = q => { const o = outFor(q), P = pts ? null : R.PATTERNS[pick], L = fixed ? q.len : +lenBox.value > 0 ? +lenBox.value : P ? P.len : 4; return R.makeClip({ start: q.a, len: L, pat: pts ? "draw" : pick, ...(pts ? { pts } : {}), str: OUTS[o].start, mode }); };
  const go = () => {
    const made = [];
    if (swap) { const { l, c } = swap; edit(() => { const wasData = !!c.data; delete c.data; delete c.pts; delete c.mid; delete c.link; Object.assign(c, { pat: pts ? "draw" : pick, s0: 0, k: 1, pl: c.len, chop: 0, flip: false }); if (pts) c.pts = pts; if (wasData) c.str = OUTS[l.out].start; }, [l.out]); dlg.close(); return editSheet(swapId); }
    edit(() => { let fresh = null; const seen = new Set(); for (const q of spots) { let l = layerFor(q); if (!l && dest.startsWith("new:")) { if (!fresh) ride.layers.push(fresh = R.makeLayer(dest.slice(4), { name: freshName(dest.slice(4)) })); l = fresh; } if (!l) continue; const c = make(q), key = l.id + "|" + c.start.toFixed(2) + "|" + c.len.toFixed(2); if (seen.has(key)) continue; seen.add(key); R.carve(l, c.start, c.start + c.len); l.clips.push(c); made.push(c.id); } growRide(); S.sel.clear(); made.forEach(i => S.sel.add(i)); });
    dlg.close(); say(made.length === 1 ? "Added. Tap Edit to tune it." : "Added to " + made.length + " spots.");
  };
  const add = h("button", { className: "go", textContent: swap ? "Use it" : spots.length > 1 ? "Add to all " + spots.length : "Add it", disabled: true, onclick: go });
  const again = h("button", { textContent: "Feel it", disabled: true, onclick: () => preview(outFor(spots[0]), make(spots[0])) }), cards = [];
  const card = (label, draw, on, note) => { const cv = h("canvas"), b = h("button", { className: "pat" }, cv, label, note && h("small", { textContent: note })); draw(cv); b.onclick = () => on(b); cards.push(b); return b; };
  const pickIt = (b, k, q) => { cards.forEach(x => x.classList.toggle("on", x === b)); pick = k; pts = q; add.disabled = again.disabled = false; preview(outFor(spots[0]), make(spots[0])); };
  const groups = {}; for (const k in R.PATTERNS) if (!R.PATTERNS[k].hidden) (groups[R.PATTERNS[k].group] ||= []).push(k);
  const scene = k => { const Q = R.SCENES[k], a = s ? s.a : t, f = s ? (s.b - s.a) / Q.len : 1; edit(() => { for (const c of Q.clips) { let l = ride.layers.find(x => x.out === c.out && !x.lock); if (!l) { l = R.makeLayer(c.out, { name: freshName(c.out) }); ride.layers.push(l); } l.clips.push(R.makeClip({ start: a + c.at * f, len: Math.max(0.1, c.len * f), pat: c.pat, str: c.str, flip: !!c.flip, rand: c.rand || 0, mode })); } growRide(); }); dlg.close(); say(Q.name + " added at " + fmtT(a) + ". Undo takes it off."); };
  const mine = set.curves.map(c => card(c.name, cv => sketch(cv, u => c.pts[Math.round(u * (c.pts.length - 1))], "#9befff"), b => pickIt(b, null, c.pts)));
  sheet(swap ? "Swap for…" : "Add a pattern", h("p", { className: "muted", textContent: (swap ? "Keeps the same place and length." : !fixed ? "Goes in at " + fmtT(t) + ", where the cursor is. Select a piece first to match its size." : spots.length > 1 ? "Goes on each of the " + spots.length + " selected pieces, sized to match." : "Goes in at " + fmtT(spots[0].a) + ", exactly " + spots[0].len.toFixed(2) + " seconds, to match what's selected.") + " Tap one to feel it." }),
    !swap && h("div", { className: "row", style: "flex-wrap:nowrap" }, h("label", { style: "flex:2" }, "Layer", sel), !fixed && h("label", { style: "flex:1" }, "Seconds", lenBox)),
    !swap && h("div", { className: "row" }, h("span", { className: "muted", textContent: "If something's already there:" }), seg([["mix", "Mix"], ["replace", "Replace"]], () => mode, v => mode = v)),
    !swap && h("h3", { textContent: "Big moments (several layers at once)" }), !swap && h("div", { className: "pats" }, Object.keys(R.SCENES).map(k => h("button", { className: "pat", style: "min-height:58px", onclick: () => scene(k) }, R.SCENES[k].name, h("small", { textContent: R.SCENES[k].note })))),
    h("div", { className: "toggle" }, h("h3", { textContent: "My curves" }), !swap && h("button", { className: "sm", textContent: "Draw one", onclick: () => drawSheet() })), mine.length ? h("div", { className: "pats" }, mine) : h("p", { className: "muted", textContent: "Shapes you draw and save show up here." }),
    ...Object.keys(groups).flatMap(g => [h("h3", { textContent: g }), h("div", { className: "pats" }, groups[g].map(k => { const P = R.PATTERNS[k]; return card(P.name, cv => sketch(cv, u => P.f(u, u * P.len, { L: P.len, seed: 7, bi: false })), b => pickIt(b, k, null)); }))]),
    h("div", { className: "sheetfoot" }, add, again));
}
$("btnAddPat").onclick = () => patternSheet();
// Draws a new curve, or reshapes the piece you give it.
function drawSheet(id) {
  const f = typeof id === "string" && R.findClip(ride, id), bi = f && OUTS[f.l.out].bi, N = f ? clamp(Math.round(f.c.len * 30), 60, 900) + 1 : 97;
  const pts = Array.from({ length: N }, (_, i) => { if (!f) return 0.5; const v = R.rawAt(f.c, i / (N - 1) * f.c.len, bi, pool); return clamp(bi ? v / 2 + 0.5 : v, 0, 1); });
  const pad = h("canvas", { id: "pad" }), name = h("input", { type: "text", placeholder: "Name it", "aria-label": "Curve name" }); let last = null;
  const paint = () => { const w = pad.clientWidth, H = pad.clientHeight; pad.width = w * dpr; pad.height = H * dpr; const c = pad.getContext("2d"); c.scale(dpr, dpr); for (const y of [0.25, 0.5, 0.75]) { c.strokeStyle = bi && y === 0.5 ? "#8a97a6" : "#323c49"; c.beginPath(); c.moveTo(0, H * y); c.lineTo(w, H * y); c.stroke(); } c.strokeStyle = "#00d2ff"; c.lineWidth = 2.5; c.lineJoin = "round"; c.beginPath(); pts.forEach((p, i) => c.lineTo(i / (N - 1) * w, H - 3 - p * (H - 6))); c.stroke(); };
  const put = e => { const r = pad.getBoundingClientRect(), i = clamp(Math.round((e.clientX - r.left) / r.width * (N - 1)), 0, N - 1), v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1), a = last || [i, v], n = Math.max(1, Math.abs(i - a[0])); for (let q = 0; q <= n; q++) pts[Math.round(a[0] + (i - a[0]) * q / n)] = a[1] + (v - a[1]) * q / n; last = [i, v]; paint(); };
  pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); last = null; put(e); }; pad.onpointermove = e => { if (last) put(e); }; pad.onpointerup = pad.onpointercancel = () => last = null;
  const round = () => pts.map(p => +p.toFixed(3)), shaped = c => { const o = { ...c, pat: "draw", pts: round(), s0: 0, k: 1, pl: c.len, speed: 1, rand: 0, chop: 0, flip: false }; delete o.data; delete o.link; if (bi) o.mid = true; else delete o.mid; return o; };
  const save = n => { set.curves.push({ name: n, pts: round() }); saveSet(); };
  sheet(f ? "Redraw its shape" : "Draw a curve", h("p", { className: "muted", textContent: f ? (bi ? "Draw over any part of it. The middle line is level." : "Draw over any part of it. Higher is stronger.") : "Left to right is time. Higher is stronger." }), pad, !f && name,
    h("div", { className: "sheetfoot" }, f ? h("button", { className: "go", textContent: "Use this shape", onclick: () => { edit(() => { const o = shaped(f.c), i = f.l.clips.indexOf(f.c); f.l.clips[i] = o; }, [f.l.out]); editSheet(id); } }) : h("button", { className: "go", textContent: "Save curve", onclick: () => { save(name.value.trim() || "Curve " + (set.curves.length + 1)); patternSheet(); } }),
      h("button", { textContent: "Feel it", onclick: () => f ? preview(f.l.out, shaped(f.c)) : preview("rumble", R.makeClip({ len: 4, pat: "draw", pts: round(), str: 1 })) }),
      f && !bi && h("button", { textContent: "Save to My curves", onclick: () => { save("Curve " + (set.curves.length + 1)); say("Saved to My curves."); } }),
      !f && set.curves.length > 0 && h("button", { textContent: "Delete last saved curve", onclick: () => { set.curves.pop(); saveSet(); patternSheet(); } })));
  paint();
}
let pv = null;
function preview(out, clip) { play(false); ensureAudio(); const c = { ...clip, start: 0, lead: 0, route: "both", mode: "mix", id: "pv" }, len = Math.min(c.len, 12), tmp = R.newRide({ duration: c.len, layers: [R.makeLayer(out, { clips: [c] })] }); pv = { out, pic: R.compile(tmp, pool, out, "pic"), seat: R.compile(tmp, pool, out, "seat"), t: 0, len }; if (out === "shock" || out === "rumble") { if (!set.haptics || !set[out]) say("Vibration is turned off, so you'll only see this one."); } }
function stopPreview() { if (pv) { pv = null; quiet(); } }

// ---------- sound, vibration, strobe ----------
let ac = null, windG = null, windF = null; const song = new Audio(); song.preload = "auto"; let songURL = null;
function ensureAudio() {
  if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (A) ac = new A(); }
  if (ac?.state === "suspended") ac.resume().catch(() => {});
  if (ac && set.wind && !windG) {
    const b = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = ac.createBufferSource(); n.buffer = b; n.loop = true; windF = ac.createBiquadFilter(); windF.type = "bandpass"; windF.frequency.value = 320; windF.Q.value = 1.1; windG = ac.createGain(); windG.gain.value = 0; n.connect(windF).connect(windG).connect(App.out()); n.start();
  }
}
const buzz = m => { if (typeof navigator.vibrate !== "function") return null; try { return navigator.vibrate(m); } catch (_) { return false; } };
const H = { lvl: 0, beat: 0, rest: 0, shockOn: false, peak: 0, lastShock: -1e9, busy: 0, rum: false, lastRum: -1e9, wind: false, flashOn: 0, flashEnd: 0, flashStart: 0, flashK: 1 };
function quiet() { H.shockOn = H.rum = H.wind = false; H.busy = H.beat = H.rest = H.lvl = 0; H.flashEnd = 0; buzz(0); if (windG) windG.gain.setTargetAtTime(0, ac.currentTime, 0.04); $("strobeOverlay").style.opacity = 0; }
function drive(seat, pic, arr, at, now, rate) {      // seat = what you feel, pic = what you see
  // Shock: one long hit, cut short if another is coming so fast patterns stay crisp
  if (set.haptics) {
    const thr = val("shock.thr") / 100, sh = seat.shock;
    if (set.shock && sh >= thr && (!H.shockOn || sh > H.peak * 1.35) && now - H.lastShock >= val("shock.gap")) {
      let len = val("shock.len") * (0.5 + 0.5 * sh); const a = arr("shock"); let low = false;
      for (let i = Math.floor(at * HZ), e = Math.min(a.length, i + Math.ceil(len / 1000 * rate * HZ)), j = i; j < e; j++) { if (a[j] < thr * 0.7) low = true; else if (low && a[j] >= thr) { len = Math.max(25, (j / HZ - at) * 1000 / rate - 25); break; } }
      buzz(Math.round(len)); H.lastShock = now; H.busy = now + len; H.peak = sh; reroll("shock.thr", "shock.len", "shock.gap");
    }
    H.shockOn = sh >= thr * 0.7; if (!H.shockOn) H.peak = 0;
    // Rumble: a stream of buzzes
    const rt = val("rumble.thr") / 100, ru = seat.rumble, was = H.rum;
    H.rum = set.rumble && (was ? ru > Math.max(0.01, rt - val("rumble.hang") / 100) : ru >= rt);
    H.lvl = Math.min(H.lvl, ru);
    if (now >= H.busy) {
      const beat = H.rum && now >= H.beat && (!was || ru > H.lvl + 0.22);   // a new beat gets its own buzz right away
      if (H.rum && (beat || (now >= H.rest && now - H.lastRum >= val("rumble.gap")))) {
        const s = R.buzzSpan(arr("rumble"), at, Math.max(val("rumble.len"), 260), rate), full = val("rumble.len") * (0.1 + 0.9 * (beat ? s.peak : ru));
        const len = Math.max(28, beat && s.drops ? s.ms : Math.min(full, s.ms));
        buzz(Math.round(len)); H.lastRum = now; H.beat = beat && s.drops ? now + len : 0; H.rest = H.beat && H.beat + 130; H.lvl = beat ? s.peak : ru; reroll("rumble.thr", "rumble.hang", "rumble.gap", "rumble.len"); }
      else if (was && !H.rum) buzz(0);
    }
  }
  if (set.wind && windG) {
    const w = seat.wind, th = drift("wind.thr") / 100; H.wind = H.wind ? w > Math.max(0.01, th - drift("wind.hang") / 100) : w >= th;
    windG.gain.setTargetAtTime(H.wind ? w * drift("wind.vol") / 100 * loud() : 0, ac.currentTime, 0.06); windF.frequency.setTargetAtTime(230 + w * 950, ac.currentTime, 0.06);
  }
  if (set.strobe) {
    if (pic.strobe >= val("strobe.thr") / 100 && now - H.flashStart >= val("strobe.hold") * 1.2) { H.flashStart = now; H.hold = val("strobe.hold"); H.flashEnd = now + H.hold; H.flashK = val("strobe.op") / 100 * (0.5 + 0.5 * pic.strobe); reroll("strobe.thr", "strobe.hold", "strobe.op"); }
    $("strobeOverlay").style.background = pic.strobeColor || "#fff"; $("strobeOverlay").style.opacity = now < H.flashEnd ? H.flashK * (H.flashEnd - now) / H.hold : 0;
  }
}
function pills() {
  const p = (id, k, n) => { $(id).textContent = n + (set[k] ? ": on" : ": off"); $(id).classList.toggle("on", !!set[k]); $(id).setAttribute("aria-pressed", !!set[k]); };
  p("pillHaptics", "haptics", "Vibration"); p("pillWind", "wind", "Wind"); p("pillStrobe", "strobe", "Strobe");
}
$("pillHaptics").onclick = () => { set.haptics = !set.haptics; pills(); saveSet(); set.haptics ? buzz(300) : buzz(0); };
$("pillWind").onclick = () => { set.wind = !set.wind; pills(); saveSet(); ensureAudio(); if (!set.wind && windG) windG.gain.setTargetAtTime(0, ac.currentTime, 0.04); };
$("pillStrobe").onclick = () => { if (!set.strobe && !confirm("Turn on Strobe? The screen will flash. Leave it off if flashing lights bother you or anyone watching.")) return; set.strobe = !set.strobe; pills(); saveSet(); $("strobeOverlay").style.opacity = 0; };
$("btnTest").onclick = () => { const r = buzz([400, 150, 400, 150, 600]); $("hapMsg").textContent = r ? "Your browser accepted the buzz. If you didn't feel it, a phone setting is blocking it." : "This browser can't vibrate. Open the page in Chrome on your Android phone."; };

// ---------- player ----------
let wake = null;
async function keepAwake(on) { try { if (on && !wake) { wake = await navigator.wakeLock?.request("screen") || null; wake?.addEventListener("release", () => wake = null); if (!playing && !recording) wake?.release(); } else if (!on) wake?.release(); } catch (_) {} }
const range = () => { const q = S.only && span(); return q ? [q.a, Math.min(q.b, ride.duration)] : [0, ride.duration]; };
const segNow = () => songSegs().find(s => t >= s.start && t < s.start + s.len) || null, songT = s => s.src + t - s.start + (live.slip || 0);
let segOn = null;
function syncMusic(jump) {       // plays whichever piece of the song is under the cursor
  const s = playing && !scrubbing && songURL ? segNow() : null; segOn = s?.id || null; if (!s) { song.pause(); return; }
  const want = songT(s); if (want >= (song.duration || Infinity)) { song.pause(); return; }
  if ((jump && Math.abs(song.currentTime - want) > 0.02) || Math.abs(song.currentTime - want) > 0.09) song.currentTime = want;
  song.playbackRate = clamp(set.rate * (live.musicFollows ? live.rate : 1), 0.25, 4); if (song.paused) song.play().catch(() => {});
}
const hearSong = () => { hooks.play.forEach(f => f(playing)); };
function play(on) {
  if (on && recording) return say("Stop recording first."); if (on === playing) return; stopPreview(); playing = on;
  if (on) { const [a, b] = range(); if (t < a || t >= b - 0.02) { t = a; live.slip = 0; } ensureAudio(); syncMusic(true); } else { song.pause(); quiet(); }
  hearSong(); keepAwake(on); $("btnPlay").classList.toggle("playing", on); $("btnPlay").setAttribute("aria-label", on ? "Pause" : "Play");
}
function seek(x) { t = clamp(x, 0, ride.duration); H.shockOn = false; live.slip = 0; if (playing) syncMusic(true); hooks.seek.forEach(f => f()); }
const jumpTo = x => { view.follow = true; seek(x); if (X(t) < 0 || X(t) > W) { view.t0 = t - W * 0.3 / view.pps; laneDirty = true; } };
$("btnPlay").onclick = () => play(!playing); // Skip buttons stop at every start and end of every piece, on every row including music.
function skip(dir) {
  const gap = dir < 0 && playing ? 0.45 * set.rate : clamp(4 / view.pps, 0.012, 0.08);   // nearly-touching edges count as one stop unless zoomed in
  let best = dir < 0 ? 0 : ride.duration;
  for (const list of [segs(), ...ride.layers.map(l => l.clips)]) for (const c of list) for (const e of [c.start, c.start + c.len]) if (dir < 0 ? e < t - gap && e > best : e > t + gap && e < best) best = e;
  jumpTo(best);
}
$("btnStart").onclick = () => jumpTo(0); $("btnPrev").onclick = () => skip(-1); $("btnNext").onclick = () => skip(1);
const loud = () => set.mute ? 0 : (set.vol / 100) ** 1.5;
function showVol() { $("vol").value = set.mute ? 0 : set.vol; const off = set.mute || !set.vol; $("btnMute").classList.toggle("off", off); $("btnMute").setAttribute("aria-label", off ? "Unmute" : "Mute"); }
$("vol").oninput = e => { set.vol = +e.target.value; set.mute = false; showVol(); saveSet(); };
$("btnMute").onclick = () => { if (set.mute || !set.vol) { set.mute = false; if (!set.vol) set.vol = 60; } else set.mute = true; showVol(); saveSet(); }; showVol();
$("seek").oninput = e => jumpTo(+e.target.value);
$("btnLoop").onclick = () => { set.loop = !set.loop; saveSet(); buttons(); };
$("rate").value = String(set.rate); $("rate").onchange = e => { set.rate = +e.target.value; saveSet(); song.playbackRate = set.rate; };
document.addEventListener("visibilitychange", () => { if (document.hidden) { play(false); stopPreview(); store("ride.settings.v2", set); } });

// ---------- notes ----------
function addNote(at, text, type = "note") { if (text.trim()) ride.comments.push({ t: +at.toFixed(2), text: text.trim(), type }); ride.comments.sort((a, b) => a.t - b.t); }
$("btnNote").onclick = () => { edit(() => addNote(t, $("noteText").value), []); $("noteText").value = ""; };
$("noteText").onkeydown = e => { if (e.key === "Enter") $("btnNote").click(); };
function notes() { $("notes").replaceChildren(...(ride.comments.length ? ride.comments.map(c => h("div", { className: "note" }, h("span", { textContent: fmtT(c.t) + "  " + c.text }), h("button", { className: "sm", textContent: "Go", onclick: () => jumpTo(c.t) }), h("button", { className: "sm", textContent: "✕", "aria-label": "Delete note", onclick: () => edit(() => { ride.comments = ride.comments.filter(x => x !== c); }, []) }))) : [h("p", { className: "muted", textContent: "No notes yet." })])); }

// ---------- camera ----------
const HOME = { yaw: 0.6, pitch: 0.35, dist: 9.5 }; let cam = { ...HOME, ...(set.cam || {}) }, orbit = false, ori = { a: 0, b: 0, g: 0 }, oBase = null;
const saveCam = () => { set.cam = { ...cam }; saveSet(); }, vz = $("viz"), vp = new Map(); let pinch = 0;
const camName = k => R.CAMS[k] || (k?.startsWith("spot") && set.look.spots[+k.slice(4)]?.name) || "Chase", camList = () => [...Object.entries(R.CAMS), ...set.look.spots.map((q, i) => ["spot" + i, q.name])];
const shotNow = () => { let f = null; for (const l of ride.layers) if (l.out === "cam" && !l.mute) for (const c of l.clips) if (t >= c.start && t < c.start + c.len) f = c; return f; };
const camNow = () => live.cam || (set.look.director && playing && shotNow()?.cam) || set.look.cam;
function setCam(k) { set.look.cam = k; live.cam = null; if (k === "free" || k === "seat") cam = { ...HOME, dist: cam.dist }; if (ride.layers.some(l => l.out === "cam" && l.clips.length)) set.look.director = false; saveCam(); camButtons(); }
function camButtons() {
  const sel = $("camPick"); sel.replaceChildren(...camList().map(([k, n]) => h("option", { value: k, textContent: n }))); sel.value = set.look.cam; const has = ride.layers.some(l => l.out === "cam" && l.clips.length); $("btnDirector").hidden = !has; $("btnDirector").classList.toggle("on", set.look.director); $("btnDirector").textContent = "Auto cameras: " + (set.look.director ? "on" : "off");
  $("btnOrbit").classList.toggle("on", orbit); $("btnRecenter").hidden = $("btnInvert").hidden = !orbit; $("btnInvert").textContent = "Reverse direction: " + (set.invert ? "on" : "off");
}
$("camPick").onchange = e => setCam(e.target.value); $("btnDirector").onclick = () => { set.look.director = !set.look.director; saveSet(); camButtons(); };
vz.addEventListener("pointerdown", e => { vz.setPointerCapture(e.pointerId); vp.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
vz.addEventListener("pointermove", e => {
  const o = vp.get(e.pointerId); if (!o) return; vp.set(e.pointerId, [e.clientX, e.clientY]);
  if (vp.size > 1) { const [a, b] = [...vp.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.dist = clamp(cam.dist * pinch / d, 3.5, 90); pinch = d; return; }
  cam.yaw -= (e.clientX - o[0]) * 0.008; cam.pitch = clamp(cam.pitch + (e.clientY - o[1]) * 0.008, -1.2, 1.5);
});
const vup = e => { vp.delete(e.pointerId); pinch = 0; saveCam(); }; vz.addEventListener("pointerup", vup); vz.addEventListener("pointercancel", vup);
vz.addEventListener("wheel", e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.001), 3.5, 90); saveCam(); }, { passive: false });
const angDiff = (a, b) => ((a - b + 540) % 360) - 180;
let yawSum = 0, lastA = null;
window.addEventListener("deviceorientation", e => {
  ori = { a: e.alpha || 0, b: e.beta || 0, g: e.gamma || 0 }; live.ori = ori; if (!orbit) return;
  if (!oBase) { oBase = { ...ori }; lastA = ori.a; yawSum = 0; } yawSum += angDiff(ori.a, lastA); lastA = ori.a;
  cam.yaw = 0.6 + (set.invert ? 1 : -1) * yawSum * Math.PI / 180 * 0.9; cam.pitch = clamp(0.35 + (ori.b - oBase.b) * Math.PI / 180 * 0.6, -1.2, 1.5);
});
async function askMotion() { for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (E && typeof E.requestPermission === "function") { try { await E.requestPermission(); } catch (_) {} } }
$("btnOrbit").onclick = async () => { if (!orbit) await askMotion(); orbit = !orbit; oBase = null; camButtons(); }; $("btnRecenter").onclick = () => oBase = null; $("btnInvert").onclick = () => { set.invert = !set.invert; oBase = null; saveSet(); camButtons(); };
window.addEventListener("keydown", e => {
  if (dlg.open || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return; const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { const f = { z: () => e.shiftKey ? restore(redo, undo) : restore(undo, redo), y: () => restore(redo, undo), c: S.sel.size && copySel, x: S.sel.size && cutSel, v: clipboard && paste }[k]; if (f) { e.preventDefault(); f(); } return; }
  if (k === "s") split(); if (k === "home") { e.preventDefault(); jumpTo(0); } if (k === ",") skip(-1); if (k === ".") skip(1); if (k === "escape") deselect();
  if (e.code === "Space") { e.preventDefault(); play(!playing); } else if ((k === "delete" || k === "backspace") && S.sel.size) delSel();
  else if (k === "arrowleft") cam.yaw -= 0.08; else if (k === "arrowright") cam.yaw += 0.08; else if (k === "arrowup") { e.preventDefault(); cam.pitch = Math.min(1.5, cam.pitch + 0.08); } else if (k === "arrowdown") { e.preventDefault(); cam.pitch = Math.max(-1.2, cam.pitch - 0.08); }
});
let padSeen = "";
function gamepad(dt) {
  const g = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean); if (!g) return; if (padSeen !== g.id) { padSeen = g.id; $("gpStatus").textContent = "Connected: " + g.id; }
  const d = drift("pad.dead") / 100, s = drift("pad.sens") * dt * 60, x = Math.abs(g.axes[0]) > d ? g.axes[0] : 0, y = Math.abs(g.axes[1]) > d ? g.axes[1] : 0; cam.yaw -= x * 0.04 * s; cam.pitch = clamp(cam.pitch + y * 0.03 * s, -1.2, 1.5);
}

// ---------- music ----------
let recording = false;
function measure(buf) { const a = buf.getChannelData(0), n = Math.floor(buf.sampleRate / 20), o = []; for (let i = 0; i < a.length; i += n) { let s = 0; const e = Math.min(a.length, i + n); for (let j = i; j < e; j++) s += a[j] * a[j]; o.push(+Math.min(1, Math.sqrt(s / (e - i)) * 2.8).toFixed(3)); } return o; }
let songName = "", songBlob = null, songAn = null;
function useSong(blob, name, en) { if (songURL) URL.revokeObjectURL(songURL); songURL = URL.createObjectURL(blob); song.src = songURL; energy = en; songName = name; songBlob = blob; songAn = null; $("audioStatus").textContent = "Loaded: " + name + " (" + fmtT(en.length / 20) + ")"; laneDirty = true; }
// Reads a sound, measures it and puts it on the music row. Returns the decoded sound.
async function loadSong(blob, name, keep = true) {
  ensureAudio(); if (!ac) throw new Error("This browser can't read sound files."); const buf = await ac.decodeAudioData(await blob.arrayBuffer()), en = measure(buf); useSong(blob, name, en); songAn = RideGen.analyze(Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i)), buf.sampleRate);
  if (keep && !live.guest) kv("readwrite", s => s.put({ blob, name, energy: en }, "song")).catch(() => {}); return buf;
}
async function analysis() { if (songAn) return songAn; if (!songBlob) return null; ensureAudio(); const b = await ac.decodeAudioData(await songBlob.arrayBuffer()); return songAn = RideGen.analyze(Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i)), b.sampleRate); }
const offs = () => Math.max(0, +$("audioOffset").value || 0);
// The song starts as one piece; splitting it makes more.
const wholeSong = (off, dur) => ({ name: songName, offset: off, segs: energy.length / 20 - off > 0.1 ? [{ id: R.newId("s"), start: 0, len: Math.min(dur, energy.length / 20 - off), src: off }] : [] });
function fixSong() { if (ride.music && !Array.isArray(ride.music.segs)) { const n = ride.music.name, len = (energy.length ? energy.length / 20 : 1e9) - ride.music.offset; ride.music.segs = len > 0.1 ? [{ id: R.newId("s"), start: 0, len: Math.min(ride.duration, len), src: ride.music.offset }] : []; ride.music.name = n; } }
$("audioOffset").onchange = () => edit(() => { if (!ride.music) return; const d = offs() - ride.music.offset; ride.music.offset = offs(); for (const s of songSegs()) s.src = Math.max(0, s.src + d); }, []);

// ---------- files ----------
function download(text, name, type) { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const fileName = () => (ride.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "ride");
$("rideName").onchange = e => edit(() => { ride.name = e.target.value.trim() || "My ride"; }, []); $("rideNotes").onchange = e => edit(() => { ride.notes = e.target.value; }, []);

// ---------- screen ----------
function showTab(n) { document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === n)); document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "tab-" + n)); sizeAll(); }
document.querySelectorAll(".tab").forEach(b => b.onclick = () => showTab(b.dataset.tab));
function buttons() {
  const n = S.sel.size, one = picked().clips.length === 1 && n === 1, on = (id, v) => { $(id).classList.toggle("on", !!v); $(id).setAttribute("aria-pressed", !!v); };
  $("btnUndo").disabled = !undo.length; $("btnRedo").disabled = !redo.length; on("btnLoop", set.loop); $("btnLoop").setAttribute("aria-label", S.only && n ? "Loop this part" : "Loop");
  $("bSelect").textContent = n ? "Deselect" : S.multi ? "Cancel" : "Select"; on("bSelect", S.multi || n);
  for (const b of ["bMove", "bCopy", "bCut", "bDel"]) $(b).disabled = !n; $("bEdit").disabled = !one; $("bMore").disabled = !n; $("btnFold").textContent = ride.layers.length && ride.layers.every(l => l.fold) ? "Unfold all" : "Fold all"; $("bPaste").disabled = !clipboard; on("bMove", S.move);
  $("tlHint").textContent = S.move ? "Drag the selection to move it" + (n === 1 ? ", or its ends to resize it." : ".") : S.multi ? "Tap pieces to add them or take them off." : n ? "Tap Select first if you want to pick several." : "Tap a piece to select it. Hold and drag to move the cursor, and keep holding still to zoom in. Two fingers slide the view. White line: what you'll feel.";
}
function refresh() { if (S.only && !S.sel.size) S.only = false; buildHeads(); sizeLanes(); selPanel(); notes(); buttons(); if (editing && dlg.open) editSheet(editing); $("rideName").value = ride.name; $("rideNotes").value = ride.notes; hooks.refresh?.(); $("seek").max = ride.duration; if (ride.music) $("audioOffset").value = ride.music.offset; }
const has3D = RideScene.init(vz), vctx = has3D ? null : vz.getContext("2d"), mapEl = $("map"), mctx = mapEl.getContext("2d");
function sizeAll() { const d = Math.min(2.5, devicePixelRatio || 1); for (const c of has3D ? [mapEl] : [vz, mapEl]) { c.width = Math.max(1, Math.round(c.clientWidth * d)); c.height = Math.max(1, Math.round(c.clientHeight * d)); } sizeLanes(); }
addEventListener("resize", () => { buildHeads(); sizeAll(); });
const meters = {}; let meterKey = "";
function buildMeters() {
  const used = Object.keys(OUTS).filter(o => !OUTS[o].cam && ride.layers.some(l => l.out === o && l.clips.length)), k = used.join(); if (k === meterKey) return; meterKey = k; for (const o in meters) delete meters[o];
  $("outs").replaceChildren(...used.map(o => { const b = h("b"), i = h("i"); i.style.background = OUTS[o].color; meters[o] = [b, i]; return h("div", { className: "out" }, b, OUTS[o].name, h("div", { className: "bar" }, i)); }));
}
hooks.change.push(buildMeters);
// Each output's own knobs: on/off, strength, cap, early start, smoothing and randomness.
const board = o => set.board[o], slew = {};
function felt(o, arr, at, dt) {
  const b = board(o); let v = R.at(arr, at + (b?.lead || 0)) + (live.add[o] || 0); if (b) { if (b.on === false) v = 0; v *= b.gain ?? 1; if (b.rand) v *= 1 - b.rand * 0.6 * (0.5 + 0.5 * R.noise(o.length * 31, performance.now() / 700)); const m = b.max ?? 1; v = clamp(v, -m, m); if (b.smooth) v = slew[o] = (slew[o] ?? v) + (v - (slew[o] ?? v)) * Math.min(1, dt / b.smooth); }
  return clamp(v * live.cut * (OUTS[o].tilt ? 1 : live.gain ?? 1), OUTS[o].bi ? -1 : 0, 1);
}
const colorNow = o => { let q = null; for (const l of ride.layers) if (l.out === o && !l.mute) for (const c of l.clips) if (c.color && t >= c.start && t < c.start + c.len) q = c.color; return q; };
let last = performance.now(), hudT = 0, soft = 0, now3 = {};
function music3() {   // what the scenery dances to
  const s = segNow(), e = s && playing ? energy[Math.floor(songT(s) * 20)] || 0 : 0; soft += (e - soft) * 0.05; const i = s ? Math.floor(songT(s) * HZ) : 0, a = songAn; return { beat: clamp(a && playing ? a.flux[i] || 0 : (e - soft) * 3, 0, 1), bands: a && playing ? [a.bass[i] || 0, a.mid[i] || 0, a.high[i] || 0] : [e, e * 0.8, e * 0.6] };
}
function frame(now) {
  requestAnimationFrame(frame); const real = (now - last) / 1000, dt = Math.min(0.1, real); last = now; gamepad(dt);
  if (G.live) { G.live = false; if (G.mode === "drag") { if (ride.duration < 900) recompile(G.outs); laneDirty = true; } }
  if (playing && !scrubbing && !live.wait) {
    t += dt * set.rate * live.rate; const [a, b] = range();
    const sg = songURL && segNow(); if ((sg?.id || null) !== segOn) syncMusic();
    if (sg && !song.paused && !song.seeking) { const d = song.currentTime - songT(sg); if (live.rate !== 1 && !live.musicFollows) { live.slip = (live.slip || 0) + d; } else if (Math.abs(d) > 0.25) t = clamp(t + d, 0, ride.duration); else t += d * 0.08; }
    if (t >= b || t < a - 0.3) { if (set.loop && !live.riding) { t = a; quiet(); syncMusic(true); hooks.seek.forEach(f => f()); } else { t = Math.min(b, ride.duration); play(false); hooks.end?.(); } }
    if (playing) { const v = drift("music.vol") / 100 * loud(); if (Math.abs(song.volume - v) > 0.01) song.volume = v; }
  }
  if (pv) { pv.t += dt; if (pv.t >= pv.len) { pv = null; quiet(); } }
  const seat = {}, pic = {}; for (const o in OUTS) { seat[o] = pv ? (pv.out === o ? R.at(pv.seat, pv.t) : 0) : felt(o, comp.seat[o], t, dt); pic[o] = pv ? (pv.out === o ? R.at(pv.pic, pv.t) : 0) : clamp(R.at(comp.pic[o], t) + (live.add[o] || 0), OUTS[o].bi ? -1 : 0, 1); }
  pic.strobeColor = colorNow("strobe"); const lightColor = colorNow("light");
  if ((playing && !scrubbing) || pv) drive(seat, pic, o => pv ? (pv.out === o ? pv.seat : []) : comp.seat[o], pv ? pv.t : t, now, pv ? 1 : set.rate * live.rate);
  const on = playing || !!pv; now3 = { seat, pic, on, lightColor }; hooks.frame.forEach(f => f(dt, now3));
  if ((vz.offsetParent && !hooks.film?.()) || live.size) {
    const d = live.size ? 1 : Math.min(2, devicePixelRatio || 1), [w, H2] = live.size || [vz.clientWidth, vz.clientHeight], m = music3(), st = { now, dt: Math.min(real, 0.5), dpr: d, w, h: H2, rail, ver, railVer, roughVer, t: Math.max(0, t - (live.lag || 0)), cam, orbit: cam, camId: camNow(), look: set.look, mode: set.look.cam === "seat" ? "1st" : "3rd", pic, pitch: pic.pitch * Math.PI / 3, roll: pic.roll * Math.PI / 3, yaw: pic.yaw * Math.PI, tip: pv && (pv.out === "pitch" || pv.out === "roll") ? [pic.pitch * Math.PI / 3, pic.roll * Math.PI / 3] : null, live: on, shake: on ? Math.max(pic.rumble * 0.35, pic.shock) : 0, wind: on ? pic.wind : 0, rough: s => R.at(comp.pic.rumble, s), lightColor, flash: 0, ...m, seat: live.seat, people: live.people, ghost: live.ghost, alt: live.alt, altVer: live.altVer, busy: G.mode === "drag", pano: live.pano };
    if (has3D) RideScene.draw(st); else RideView.draw(vctx, vz.width / d, vz.height / d, st); if (mapEl.offsetParent) RideView.map(mctx, mapEl.width / Math.min(2.5, devicePixelRatio || 1), mapEl.height / Math.min(2.5, devicePixelRatio || 1), st);
  }
  paintLanes(dt);
  if (now - hudT > 70) {
    hudT = now; $("time").textContent = fmtT(t) + " / " + fmtT(ride.duration); if (document.activeElement !== $("seek") || playing) $("seek").value = t;
    $("hud").textContent = pv ? "Trying a pattern" : ride.name;
    for (const o in meters) { const [b, i] = meters[o], O = OUTS[o], v = seat[o]; b.textContent = Math.round(v * O.full) + O.unit; if (O.bi) { i.style.left = (v < 0 ? 50 + v * 50 : 50) + "%"; i.style.width = Math.abs(v) * 50 + "%"; } else i.style.width = v * 100 + "%"; }
  }
}
// One finished picture of the ride at any moment and size.
function shot(w, H2, camId, at, best) {
  if (!has3D) return null; const pic = {}; for (const o in OUTS) pic[o] = R.at(comp.pic[o], at); return RideScene.still(w, H2, camId, { now: performance.now(), rail, ver, railVer, roughVer, t: at, cam, orbit: HOME, camId, look: { ...set.look, ...(best ? { detail: Math.max(8, set.look.detail), auto: false } : {}), view: { ...set.look.view, shake: 0, extra: "none" } }, settle: best, pic, pitch: pic.pitch * Math.PI / 3, roll: 0, yaw: pic.yaw * Math.PI, tip: null, shake: 0, rough: s => R.at(comp.pic.rumble, s), lightColor: null, flash: 0, beat: 0.4, bands: [0.5, 0.5, 0.5], seat: live.seat, people: live.people, ghost: null, alt: live.alt, altVer: live.altVer });
}
// What the other tabs build on.
window.App = { R, OUTS, HZ, $, h, say, set, saveSet, load, store, kv, pool, live, hooks, guard, edit, setRide, recompile, refresh, sheet, dlg, seg, mini, slider, flag, feelCard, resetBtn, clamp, fmtT, buzz, base, val, preview, play, seek, jumpTo, ensureAudio, loud, askMotion, download, fileName, showTab, loadSong, useSong, analysis, wholeSong, fixSong, offs, song, picked, span, snap, choose, mergeLook, camButtons, camList, camName, setCam, camNow, shot, freshName, outButtons, keepAwake, quiet, sizeAll, autosave, angDiff, sketch, growRide, topH: () => topH, has3D,
  get ride() { return ride; }, get comp() { return comp; }, get rail() { return rail; }, get t() { return t; }, set t(v) { t = v; }, get playing() { return playing; }, get ac() { return ac; }, get cam() { return cam; }, get energy() { return energy; }, get songBlob() { return songBlob; }, get songName() { return songName; }, get songAn() { return songAn; }, get now() { return now3; }, get recording() { return recording; }, set recording(v) { recording = v; }, set segsSeen(v) { segOn = v; } };

// ---------- install ----------
let ask = null; const inst = $("btnInstall"); inst.hidden = matchMedia("(display-mode: standalone)").matches;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; inst.hidden = false; }); addEventListener("appinstalled", () => { ask = null; inst.hidden = true; });
inst.onclick = async () => { if (ask) { const p = ask; ask = null; await p.prompt(); } else say("In Chrome, tap the three dots at the top right, tap “Add to Home screen”, then tap “Install”."); };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

pills(); recompile(); camButtons(); refresh(); sizeAll(); requestAnimationFrame(frame);
App.boot = () => (async () => {
  const b4 = snap();
  try { const r = await kv("readonly", s => s.get("ride")); if (r && !undo.length && snap() === b4) { const o = JSON.parse(r); ride = R.unpack(o, pool); live.locked = !!ride.editLock; after();
      if (!ride.pieces && !live.locked && ride.layers.some(l => l.clips.some(c => c.data && c.len > 8))) { edit(() => R.toPieces(ride, pool, 8)); say("Your ride's long bars are now small pieces. Undo puts them back."); } } } catch (_) {}
  try { const s = await kv("readonly", s => s.get("song")); if (s?.blob && !songURL) { useSong(s.blob, s.name, s.energy); } } catch (_) {}
  fixSong(); refresh(); camButtons(); hooks.ready?.();
})();
})();
