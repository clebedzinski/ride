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
const set = Object.assign({ v: {}, r: {}, haptics: true, shock: true, rumble: true, wind: false, strobe: false, loop: true, rate: 1, view: "3rd", invert: false, cam: null, curves: [] }, load("ride.settings.v2", {}));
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
$("musicCtl").append(h("h2", { textContent: "Levels" }), slider("music.vol"), slider("music.blend"));
$("padCtl").append(slider("pad.dead"), slider("pad.sens"));
$("recCtl").append(h("h2", { textContent: "Recording settings" }), slider("rec.thr"));

// ---------- the ride, undo and autosave ----------
const pool = {};
let ride = R.simulated(pool), comp = { pic: {}, seat: {} }, rail = [], ver = 0, laneDirty = true;
let undo = [], redo = [], S = { clip: null, sel: null, ticks: new Set(), only: false }, clipboard = null;
let playing = false, t = 0;
const snap = () => JSON.stringify(ride);
function recompile(outs) {
  for (const o of outs || Object.keys(OUTS)) for (const s of ["pic", "seat"]) comp[s][o] = R.compile(ride, pool, o, s);
  if (!outs || outs.includes("pitch") || outs.includes("roll")) rail = R.buildRail(comp.pic.pitch, comp.pic.roll, ride.duration);
  ver++; laneDirty = true;
}
let saveT = 0;
function autosave() { clearTimeout(saveT); saveT = setTimeout(() => kv("readwrite", s => s.put(JSON.stringify(R.pack(ride, pool)), "ride")).catch(() => { $("saveState").textContent = "This browser won't save rides by itself. Use Save ride file."; }), 600); }
function pushUndo(s) { undo.push(s); if (undo.length > 80) undo.shift(); redo = []; }
function edit(fn, outs) { const b = snap(); const r = fn(); if (snap() === b) return r; pushUndo(b); after(outs); return r; }
function after(outs) {
  const ids = new Set(ride.layers.map(l => l.id)); S.ticks.forEach(i => ids.has(i) || S.ticks.delete(i));
  if (S.clip && !R.findClip(ride, S.clip)) S.clip = null;
  if (S.sel) { S.sel.b = Math.min(S.sel.b, ride.duration); if (S.sel.b - S.sel.a < 0.05) S.sel = null; }
  t = Math.min(t, ride.duration); recompile(outs); autosave(); refresh();
}
function restore(from, to) { if (!from.length) return; to.push(snap()); ride = JSON.parse(from.pop()); after(); if (playing) syncMusic(true); }
function setRide(r) { pushUndo(snap()); ride = r; S.clip = S.sel = null; S.ticks.clear(); t = 0; view.fit = true; after(); }
$("btnUndo").onclick = () => restore(undo, redo); $("btnRedo").onclick = () => restore(redo, undo);
const active = () => ride.layers.filter(l => S.ticks.has(l.id) && !l.lock);

// ---------- pop-up sheets ----------
const dlg = $("dlg");
function sheet(title, ...kids) {
  dlg.replaceChildren(h("div", { className: "sheethead" }, h("h2", { textContent: title }), h("button", { className: "sm", textContent: "Close", onclick: () => dlg.close() })), h("div", { className: "sheet" }, ...kids));
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
}
dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener("close", () => stopPreview());
function seg(opts, get, put) {
  const w = h("div", { className: "seg" }), show = () => [...w.children].forEach((b, i) => { b.classList.toggle("on", get() === opts[i][0]); b.setAttribute("aria-pressed", get() === opts[i][0]); });
  opts.forEach(([v, l]) => w.append(h("button", { className: "sm", textContent: l, onclick: () => { put(v); show(); } }))); show(); return w;
}

// ---------- the layer editor ----------
const lanes = $("lanes"), lx = lanes.getContext("2d"), cache = document.createElement("canvas");
const RULER = 26, MUSIC = 32, view = { t0: 0, pps: 20, fit: true };
let W = 300, dpr = 1, tool = "move", drag = null, energy = [];
const rowH = l => l.fold ? 24 : document.body.classList.contains("big") ? 62 : 54;
const topH = RULER + MUSIC, X = s => (s - view.t0) * view.pps, T = x => view.t0 + x / view.pps;
const fmtT = s => { const m = Math.floor(s / 60); return m + ":" + (s - m * 60).toFixed(1).padStart(4, "0"); };
function limitView() { const min = W / Math.max(1, ride.duration * 1.04); view.pps = clamp(view.pps, min, 400); if (view.fit) view.pps = min; view.t0 = clamp(view.t0, 0, Math.max(0, ride.duration * 1.04 - W / view.pps)); }
function sizeLanes() {
  dpr = Math.min(2.5, devicePixelRatio || 1); const w = Math.max(120, lanes.parentElement.clientWidth - $("heads").offsetWidth), H = topH + ride.layers.reduce((s, l) => s + rowH(l), 0);
  W = w; lanes.style.height = H + "px";
  for (const c of [lanes, cache]) { const a = Math.round(w * dpr), b = Math.round(H * dpr); if (c.width !== a || c.height !== b) { c.width = a; c.height = b; } }
  laneDirty = true;
}
function rowAt(y) { let p = topH; for (const l of ride.layers) { const q = p + rowH(l); if (y >= p && y < q) return l; p = q; } return null; }
function rowTop(l) { let p = topH; for (const q of ride.layers) { if (q === l) return p; p += rowH(q); } return p; }
function rr(c, x, y, w, hh, r) { c.beginPath(); c.roundRect(x, y, w, hh, Math.min(r, w / 2)); }
function renderLanes() {
  limitView(); const c = cache.getContext("2d"), H = cache.height / dpr;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.font = "11px system-ui,sans-serif"; c.textBaseline = "middle";
  const step = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(s => s * view.pps > 58) || 900;
  c.fillStyle = "#121923"; c.fillRect(0, 0, W, RULER);
  for (let s = Math.floor(view.t0 / step) * step; X(s) < W; s += step) { const x = X(s); c.fillStyle = "#222c38"; c.fillRect(x, 0, 1, H); c.fillStyle = "#9aa7b6"; c.fillText(step < 1 ? s.toFixed(2) + "s" : s < 60 ? Math.round(s) + "s" : Math.floor(s / 60) + ":" + String(Math.round(s % 60)).padStart(2, "0"), x + 4, 10); }
  for (const m of ride.comments) { c.fillStyle = { shock: "#ff5c74", vib: "#3ddc97", audio: "#f5b83d" }[m.type] || "#00d2ff"; const x = X(m.t); c.beginPath(); c.moveTo(x - 4, RULER - 8); c.lineTo(x + 4, RULER - 8); c.lineTo(x, RULER - 1); c.fill(); }
  c.fillStyle = "#0e141d"; c.fillRect(0, RULER, W, MUSIC);
  if (energy.length && ride.music) { c.fillStyle = "#5a6f88"; const off = ride.music?.offset || 0; for (let x = 0; x < W; x += 2) { const e = energy[Math.floor((T(x) + off) * 20)] || 0; if (T(x) <= ride.duration) c.fillRect(x, RULER + MUSIC / 2 - e * 14, 1.4, Math.max(1, e * 28)); } }
  else { c.fillStyle = "#73808f"; c.fillText("Music goes here (Music tab)", 8, RULER + MUSIC / 2); }
  const solo = ride.layers.some(l => l.solo); let y = topH;
  for (const l of ride.layers) {
    const hh = rowH(l), O = OUTS[l.out], off = l.mute || (solo && !l.solo);
    c.fillStyle = "#222c38"; c.fillRect(0, y, W, 1);
    const hosts = R.hostsOf(l), row = hh;
    for (const k of l.clips) {
      const over = hosts.has(k), hh = over && row > 30 ? Math.round(row * 0.5) : row;
      const x0 = X(k.start), x1 = X(k.start + k.len), w = Math.max(3, x1 - x0 - 1); if (x1 < 0 || x0 > W) continue;
      const pick = S.clip === k.id; c.globalAlpha = off ? 0.3 : 1;
      rr(c, x0, y + 3, w, hh - 6, 6); if (over) { c.fillStyle = "#0a0e14d9"; c.fill(); } c.fillStyle = O.color + (pick ? "3d" : "24"); c.fill();
      c.save(); c.clip(); c.fillStyle = O.color; const mid = y + hh / 2, top = y + 5, bot = y + hh - 5, a = Math.max(0, Math.floor(x0)), b = Math.min(W, x1);
      c.beginPath();
      for (let x = a; x < b; x += 1.5) {
        let v = 0; for (let q = 0; q < 3; q++) { const u = R.rawAt(k, clamp((x + q / 2 - x0) / view.pps, 0, k.len), O.bi, pool) * k.str; if (Math.abs(u) > Math.abs(v)) v = u; }
        v = clamp(v, O.bi ? -1 : 0, 1);
        if (O.bi) { const e = v * (hh / 2 - 6); c.rect(x, Math.min(mid, mid - e), 1.5, Math.max(1, Math.abs(e))); } else { const e = v * (bot - top); c.rect(x, bot - e, 1.5, Math.max(1, e)); }
      }
      c.globalAlpha *= 0.75; c.fill(); c.globalAlpha = off ? 0.3 : 1;
      if (w > 30 && row > 30) {
        const tag = (k.link ? "🔗" : "") + (over ? "" : k.route === "pic" ? "👁 " : k.route === "seat" ? "💺 " : "👁💺 ") + (k.mode === "replace" ? "▣ " : "") + (k.data ? "" : k.pat === "draw" ? "My curve" : R.PATTERNS[k.pat].name), tx = Math.max(x0, 0) + 6;
        if (tag.trim()) { const tw = c.measureText(tag).width, ty = over ? y + 14 : y + hh - 13; c.fillStyle = "#0a0e14c4"; rr(c, tx - 3, ty - 8, tw + 6, 15, 4); c.fill(); c.fillStyle = "#fff"; c.fillText(tag, tx, ty); }
      }
      c.restore(); rr(c, x0 + 0.5, y + 3.5, w - 1, hh - 7, 6); c.strokeStyle = pick ? "#fff" : O.color; c.lineWidth = pick ? 2 : 1; c.stroke();
      if (pick && !l.lock && row > 30) { c.fillStyle = "#fff"; for (const q of [x0 + 3, x1 - 7]) { rr(c, q, mid - 9, 4, 18, 2); c.fill(); } }
      c.globalAlpha = 1;
    }
    if (!off && hh > 30) {      // white line: what you'll actually feel once everything is combined
      const q = comp.seat[l.out], end = Math.min(W, X(ride.duration)); c.strokeStyle = "#ffffffd0"; c.lineWidth = 1.2; c.beginPath();
      for (let x = Math.max(0, X(0)); x < end; x += 1) { let v = 0; for (let z = 0; z < 3; z++) { const u = R.at(q, T(x + z / 3)); if (Math.abs(u) > Math.abs(v)) v = u; } c.lineTo(x, O.bi ? y + hh / 2 - v * (hh / 2 - 6) : y + hh - 5 - v * (hh - 10)); }
      c.stroke();
    }
    if (S.sel && S.ticks.has(l.id)) { c.fillStyle = "#00d2ff2b"; c.fillRect(X(S.sel.a), y, (S.sel.b - S.sel.a) * view.pps, hh); }
    y += hh;
  }
  if (S.sel) { c.fillStyle = "#00d2ff"; c.fillRect(X(S.sel.a), RULER - 5, (S.sel.b - S.sel.a) * view.pps, 5); for (const e of [S.sel.a, S.sel.b]) c.fillRect(X(e) - 1, 0, 2, H); }
  c.fillStyle = "#0008"; const end = X(ride.duration); if (end < W) c.fillRect(end, 0, W - end, H);
  laneDirty = false;
}
function paintLanes() {
  if (!lanes.offsetParent) return;
  if (playing && !drag && W / view.pps < ride.duration && (X(t) > W * 0.92 || X(t) < 0)) { view.t0 = t - W * 0.1 / view.pps; laneDirty = true; }
  if (laneDirty) renderLanes();
  lx.setTransform(1, 0, 0, 1, 0, 0); lx.clearRect(0, 0, lanes.width, lanes.height); lx.drawImage(cache, 0, 0);
  lx.setTransform(dpr, 0, 0, dpr, 0, 0); const x = X(t); lx.fillStyle = "#fff"; lx.fillRect(x - 1, 0, 2, lanes.height / dpr); lx.beginPath(); lx.arc(x, 7, 6, 0, 7); lx.fill();
}
function buildHeads() {
  const box = $("heads"); box.replaceChildren(h("div", { id: "corner", textContent: "Drag the ruler to move" }));
  for (const l of ride.layers) {
    const tog = (k, s, name) => h("button", { textContent: s, className: l[k] ? "on" : "", title: name, "aria-label": name + " " + l.name, "aria-pressed": l[k], onclick: () => edit(() => { l[k] = !l[k]; }, k === "lock" ? [] : null) });
    const row = h("div", { className: "hrow" + (l.fold ? " fold" : "") }, h("button", { className: "hname", textContent: (l.lock ? "🔒 " : "") + l.name + " ▾", onclick: () => layerSheet(l.id) }), !l.fold && h("div", { className: "ms" }, tog("mute", "Mute", "Mute"), tog("solo", "Solo", "Solo")));
    if (!l.fold) row.lastChild.style.gridTemplateColumns = "1fr 1fr";
    row.style.setProperty("--c", OUTS[l.out].color); row.style.height = rowH(l) + "px"; box.append(row);
  }
}
const snapTo = (x, skip) => { let best = x, d = 9 / view.pps; const go = s => { const e = Math.abs(s - x); if (e < d) { d = e; best = s; } }; go(t); go(0); go(ride.duration); for (const l of ride.layers) for (const c of l.clips) if (c !== skip) { go(c.start); go(c.start + c.len); } return best; };
const ptrs = new Map();
const pos = e => { const r = lanes.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
lanes.addEventListener("pointerdown", e => {
  lanes.setPointerCapture(e.pointerId); const [x, y] = pos(e); ptrs.set(e.pointerId, [x, y]);
  if (ptrs.size === 2) { finishDrag(true); const [a, b] = [...ptrs.values()]; drag = { k: "pinch", d: Math.max(20, Math.abs(a[0] - b[0])), pps: view.pps, at: T((a[0] + b[0]) / 2) }; return; }
  if (ptrs.size > 2) return;
  if (y < topH) { drag = { k: "seek" }; seek(T(x)); return; }
  const l = rowAt(y);
  if (tool === "sel") { const s = snapTo(T(x)); drag = { k: "sel", a: s, y, was: S.sel, ticks: new Set(S.ticks), x }; return; }
  let hit = null, edge = 0;
  if (l) {
    const cur = l.clips.find(c => c.id === S.clip);
    const hosts = R.hostsOf(l), topHalf = y < rowTop(l) + rowH(l) * 0.5;
    const inside = c => x >= X(c.start) - 2 && x <= X(c.start + c.len) + 2 && (l.fold || topHalf || !hosts.has(c));
    if (cur && (l.fold || !hosts.has(cur) || topHalf) && (hosts.has(cur) || !topHalf || !l.clips.some(c => hosts.has(c) && inside(c))) && x >= X(cur.start) - 14 && x <= X(cur.start + cur.len) + 14) { hit = cur; const w = cur.len * view.pps, g = Math.min(18, w / 4); edge = x < X(cur.start) + g ? -1 : x > X(cur.start + cur.len) - g ? 1 : 0; }
    else hit = l.clips.slice().reverse().find(inside);
  }
  drag = { k: hit && hit.id === S.clip && !l.lock ? "clip" : "pan", id: hit?.id, l, edge, x, y, sx: scrollY, cy: e.clientY, t0: view.t0, before: snap(), orig: hit && { ...hit }, moved: false };
});
lanes.addEventListener("pointermove", e => {
  if (!ptrs.has(e.pointerId)) return; const [x, y] = pos(e); ptrs.set(e.pointerId, [x, y]); if (!drag) return;
  if (drag.k === "pinch") { if (ptrs.size < 2) return; const [a, b] = [...ptrs.values()]; view.fit = false; view.pps = drag.pps * Math.max(20, Math.abs(a[0] - b[0])) / drag.d; limitView(); view.t0 = drag.at - (a[0] + b[0]) / 2 / view.pps; laneDirty = true; return; }
  if (drag.k === "seek") return seek(T(x));
  if (drag.k === "sel") {
    if (Math.abs(x - drag.x) < 5 && !drag.moved) return; drag.moved = true;
    const b = clamp(snapTo(T(x)), 0, ride.duration), a = clamp(drag.a, 0, ride.duration); S.sel = { a: Math.min(a, b), b: Math.max(a, b) };
    S.ticks.clear(); let p = topH; const y0 = Math.min(drag.y, y), y1 = Math.max(drag.y, y); for (const l of ride.layers) { const q = p + rowH(l); if (q > y0 && p <= y1) S.ticks.add(l.id); p = q; }
    laneDirty = true; return;
  }
  if (!drag.moved && Math.hypot(x - drag.x, e.clientY - drag.cy) < 6) return; drag.moved = true;
  if (drag.k === "pan") { view.fit = false; view.t0 = drag.t0 - (x - drag.x) / view.pps; laneDirty = true; if (e.pointerType !== "mouse") scrollTo(0, drag.sx - (e.clientY - drag.cy)); return; }
  const f = R.findClip(ride, drag.id); if (!f) return; const c = f.c, o = drag.orig, d = (x - drag.x) / view.pps, whole = R.isWhole(o);
  if (drag.edge === 0) { let s = snapTo(o.start + d, c); const e2 = snapTo(o.start + d + o.len, c); if (s === o.start + d && e2 !== s + o.len) s = e2 - o.len; c.start = Math.max(0, s); }
  else if (drag.edge > 0) {
    let len = Math.max(0.06, snapTo(o.start + o.len + d, c) - o.start); if (!whole) len = Math.min(len, ((c.data ? R.dataLen(pool[c.data]) : o.pl) - o.s0) / o.k + 0.02); c.len = len; if (whole) c.pl = len * o.k;
  } else {
    let s = clamp(snapTo(o.start + d, c), 0, o.start + o.len - 0.06); if (!whole) s = Math.max(s, o.start - o.s0 / o.k); c.start = s; c.len = o.start + o.len - s; if (whole) c.pl = c.len * o.k; else c.s0 = Math.max(0, o.s0 + (s - o.start) * o.k);
  }
  drag.outs = [f.l.out, ...R.syncLinks(ride, c)]; drag.live = true; laneDirty = true;
});
function finishDrag(cancel) {
  const d = drag; drag = null; if (!d) return;
  if (d.k === "clip") { if (cancel && d.moved) { ride = JSON.parse(d.before); after(); } else if (d.moved && snap() !== d.before) { R.grow(ride); pushUndo(d.before); after(ride.duration * HZ + 1 > comp.pic.pitch.length ? null : [...new Set(d.outs)]); } }
  else if (d.k === "pan" && !d.moved && !cancel) { S.clip = d.id || null; refresh(); }
  else if (d.k === "sel") { if (cancel) { S.sel = d.was; S.ticks = d.ticks; } else if (!d.moved) { S.sel = null; S.ticks.clear(); } else if (S.sel && S.sel.b - S.sel.a < 0.05) S.sel = null; S.clip = null; refresh(); }
}
const up = e => { ptrs.delete(e.pointerId); if (drag?.k === "pinch") { if (!ptrs.size) drag = null; } else finishDrag(e.type === "pointercancel"); };
lanes.addEventListener("pointerup", up); lanes.addEventListener("pointercancel", up);
function zoom(f, x = W / 2) { const a = T(x); view.fit = false; view.pps *= f; limitView(); view.t0 = a - x / view.pps; laneDirty = true; }
lanes.addEventListener("wheel", e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.004), pos(e)[0]); } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) { e.preventDefault(); view.fit = false; view.t0 += (e.deltaX || e.deltaY) / view.pps; laneDirty = true; } }, { passive: false });
$("zoomIn").onclick = () => zoom(1.6); $("zoomOut").onclick = () => zoom(1 / 1.6); $("zoomFit").onclick = () => { view.fit = true; view.t0 = 0; laneDirty = true; };
$("tool").onclick = e => { const v = e.target.dataset.tool; if (v) { tool = v; if (v === "sel") S.clip = null; refresh(); } };
$("btnBig").onclick = () => { const b = document.body.classList.toggle("big"); $("btnBig").textContent = b ? "Show the ride" : "Bigger editor"; refresh(); sizeAll(); };
$("btnTrim").onclick = () => { if (t < 1) return say("Move the playhead to where the ride should end first."); edit(() => { R.clearRange(ride.layers, t, ride.duration + 1); ride.comments = ride.comments.filter(c => c.t <= t); ride.duration = t; }); };

// ---------- layers ----------
function outButtons(pick) { return h("div", { className: "chips" }, Object.keys(OUTS).map(o => { const b = h("button", { className: "sm", textContent: OUTS[o].name, onclick: () => pick(o) }); b.style.borderLeft = "5px solid " + OUTS[o].color; return b; })); }
$("btnAddLayer").onclick = () => sheet("Add a layer", h("p", { className: "muted", textContent: "What should this layer control?" }), outButtons(o => { edit(() => { ride.layers.push(R.makeLayer(o, { name: freshName(o) })); }, [o]); dlg.close(); }));
const freshName = o => { const n = ride.layers.filter(l => l.out === o).length; return OUTS[o].name + (n ? " " + (n + 1) : ""); };
function cloneTo(clips, from, to, link) { return clips.map(c => { const o = { ...c, id: R.newId("c") }; delete o.link; if (link) o.link = c.link || (c.link = R.newId("k")); return R.convert(o, from, to); }); }
function layerSheet(id) {
  const l = ride.layers.find(x => x.id === id); if (!l) return; let link = false, i = ride.layers.indexOf(l);
  const name = h("input", { type: "text", value: l.name, "aria-label": "Layer name", onchange: () => edit(() => { l.name = name.value.trim() || OUTS[l.out].name; }, []) });
  const flagB = (k, a, b) => h("button", { className: "sm" + (l[k] ? " on" : ""), textContent: l[k] ? b : a, onclick: () => { edit(() => { l[k] = !l[k]; }, k === "mute" || k === "solo" ? null : []); layerSheet(id); } });
  const move = d => { edit(() => { ride.layers.splice(i, 1); ride.layers.splice(i + d, 0, l); }); layerSheet(id); };
  sheet(l.name, name, h("div", { className: "row" }, flagB("mute", "Mute", "Muted"), flagB("solo", "Solo", "Solo on"), flagB("lock", "Lock", "Locked"), flagB("fold", "Fold small", "Unfold"), h("button", { className: "sm", textContent: "Move up", disabled: i === 0, onclick: () => move(-1) }), h("button", { className: "sm", textContent: "Move down", disabled: i === ride.layers.length - 1, onclick: () => move(1) })),
    h("h3", { textContent: "Duplicate this layer onto…" }), h("p", { className: "muted", textContent: "The copy lands at exactly the same times. Separate copies can be edited on their own. Linked copies follow each other until you unlink them." }),
    seg([[false, "Separate copy"], [true, "Linked copy"]], () => link, v => link = v),
    outButtons(o => { edit(() => { ride.layers.splice(ride.layers.indexOf(l) + 1, 0, R.makeLayer(o, { name: freshName(o), clips: cloneTo(l.clips, l.out, o, link) })); }); dlg.close(); say(l.name + " copied to a new " + OUTS[o].name + " layer."); }),
    h("h3", { textContent: "Change what this layer controls" }), outButtons(o => { edit(() => { if (l.name.startsWith(OUTS[l.out].name)) l.name = freshName(o); l.clips.forEach(c => R.convert(c, l.out, o)); l.out = o; }); dlg.close(); }),
    h("div", { className: "sheetfoot" }, h("button", { className: "bad", textContent: "Delete layer", onclick: () => { edit(() => { ride.layers.splice(ride.layers.indexOf(l), 1); }); dlg.close(); say("Layer deleted. Undo brings it back."); } })));
}

// ---------- the chosen clip ----------
function mini(label, min, max, step, get, put, fmt, outs) {
  let b4 = null; const out = h("output"), id = "m" + R.newId(""), i = h("input", { type: "range", id, min, max, step, value: get() }); out.textContent = fmt(get());
  i.oninput = () => { if (b4 === null) b4 = snap(); put(+i.value); out.textContent = fmt(+i.value); laneDirty = true; };
  i.onchange = () => { if (b4 === null) return; const s = b4; b4 = null; if (snap() !== s) { pushUndo(s); recompile(outs()); autosave(); buttons(); } };
  return h("div", { className: "mini" }, h("label", { for: id }, label, out), i);
}
const FACE = [["both", "👁💺 Both"], ["pic", "👁 Picture only"], ["seat", "💺 Ride only"]];
function clipPanel() {
  const p = $("clipPanel"), f = S.clip && R.findClip(ride, S.clip); p.hidden = !f; if (!f) return; const { l, c } = f, O = OUTS[l.out];
  if (l.lock) { p.replaceChildren(h("h2", { textContent: l.name + " is locked" }), h("button", { textContent: "Unlock", onclick: () => edit(() => { l.lock = false; }, []) })); return; }
  const outs = () => [...new Set([l.out, ...R.syncLinks(ride, c)])], deg = c.pat && O.bi, P = c.pat && R.PATTERNS[c.pat], under = R.hostsOf(l).get(c);
  const m = (n, a, b, s, k, fmt, pre) => mini(n, a, b, s, () => pre ? pre[0](c[k]) : c[k], v => { c[k] = pre ? pre[1](v) : v; }, fmt, outs), x100 = [v => Math.round(v * 100), v => v / 100];
  p.replaceChildren(h("div", { className: "toggle" }, h("h2", { textContent: (c.data ? "Piece" : c.pat === "draw" ? "My curve" : P.name) + " on " + l.name }), h("button", { className: "sm", textContent: "Done", onclick: () => { S.clip = null; refresh(); } })),
    under ? h("div", { className: "row" }, h("span", { className: "muted", textContent: "This pattern follows the piece it sits on for picture and ride." }), h("button", { className: "sm", textContent: "Choose that piece", onclick: () => { S.clip = under[0].id; refresh(); } }))
      : h("div", { className: "row" }, h("span", { className: "muted", textContent: "This piece drives:" }), seg(FACE, () => c.route, v => { edit(() => { c.route = v; }, [l.out]); })),
    h("div", { className: "minis" },
      m("Strength", 0, deg ? O.full : 200, 1, "str", v => deg ? v + "°" : v + "%", deg ? [v => Math.round(v * O.full), v => v / O.full] : x100),
      !under && c.route !== "seat" && m("👁 Amount in the picture", 0, 200, 5, "pic", v => v + "%", x100), !under && c.route !== "pic" && m("💺 Amount on the ride", 0, 200, 5, "seat", v => v + "%", x100),
      !under && c.route !== "pic" && m("💺 Feel it before you see it", -1, 1, 0.05, "lead", v => v === 0 ? "same time" : Math.abs(v).toFixed(2) + (v > 0 ? "s early" : "s late")),
      P && m("Speed", 0.25, 4, 0.05, "speed", v => v.toFixed(2) + "×"), m("Randomness", 0, 100, 5, "rand", v => v + "%", x100), m("Stutter cuts", 0, 16, 1, "chop", v => v ? v + " per second" : "none"), m("Smooth the edges", 0, 2, 0.1, "soft", v => v ? v.toFixed(1) + "s" : "off")),
    h("div", { className: "row" }, h("span", { className: "muted", textContent: "Where clips overlap:" }), seg([["mix", "Mix"], ["replace", "Replace"]], () => c.mode, v => edit(() => { c.mode = v; if (v === "replace") { l.clips.splice(l.clips.indexOf(c), 1); l.clips.push(c); } }, [l.out]))),
    h("div", { className: "row" },
      h("button", { className: "go", textContent: "Feel it", onclick: () => preview(l.out, c) }),
      h("button", { textContent: "Copy to another layer", onclick: () => copyClipSheet(l, c) }),
      h("button", { textContent: "Vary it", onclick: () => varySheet([[l, c]]) }),
      h("button", { textContent: "Duplicate", onclick: () => edit(() => { const [n] = cloneTo([c], l.out, l.out); n.start = c.start + c.len; l.clips.push(n); R.grow(ride); S.clip = n.id; }) }),
      h("button", { textContent: "Split at playhead", onclick: () => { if (!edit(() => R.splitClip(l, c, t), [l.out])) say("Move the playhead over this clip first."); } }),
      h("button", { textContent: "Flip", className: c.flip ? "on" : "", onclick: () => edit(() => { c.flip = !c.flip; }, [l.out]) }),
      P && h("button", { textContent: "Reshuffle", onclick: () => edit(() => { c.seed = Math.floor(Math.random() * 1e9); }, outs()) }),
      c.link && h("button", { textContent: "Unlink", onclick: () => edit(() => { delete c.link; }, []) }),
      h("button", { className: "bad", textContent: "Delete", onclick: delClip })),
    c.link ? h("p", { className: "muted", textContent: "Linked: timing, pattern, speed, randomness and stutter changes also change its copies." }) : "");
}
function delClip() { const f = R.findClip(ride, S.clip); if (f && !f.l.lock) edit(() => { f.l.clips.splice(f.l.clips.indexOf(f.c), 1); }, [f.l.out]); }
function copyClipSheet(l, c) {
  let link = false; const put = (o, L) => { edit(() => { if (!L) { L = R.makeLayer(o, { name: freshName(o) }); ride.layers.splice(ride.layers.indexOf(l) + 1, 0, L); } L.clips.push(...cloneTo([c], l.out, L.out, link)); }); dlg.close(); say("Copied to " + L.name + ", at the same time."); };
  sheet("Copy to another layer", seg([[false, "Separate copy"], [true, "Linked copy"]], () => link, v => link = v), h("p", { className: "muted", textContent: "Copies onto a tilt or swivel start gentle and smoothed. Turn up Strength for more." }),
    h("h3", { textContent: "Onto a layer you have" }), h("div", { className: "chips" }, ride.layers.filter(x => x !== l && !x.lock).map(x => { const b = h("button", { className: "sm", textContent: x.name, onclick: () => put(null, x) }); b.style.borderLeft = "5px solid " + OUTS[x.out].color; return b; })),
    h("h3", { textContent: "Onto a new layer" }), outButtons(o => put(o)));
}
function varySheet(list) {
  let a = 0.4; sheet("Vary it", h("p", { className: "muted", textContent: "Keeps the timing but adds small stutters, gaps and strength changes, so copies don't feel identical." }), mini("How different", 5, 100, 5, () => 40, v => a = v / 100, v => v + "%", () => []),
    h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Vary", onclick: () => { edit(() => { for (const [, c] of list) { delete c.link; R.vary(c, a); } }, [...new Set(list.map(x => x[0].out))]); dlg.close(); } })));
}

// ---------- the highlighted section ----------
function selPanel() {
  const p = $("selPanel"), s = S.sel; p.hidden = !s || !!S.clip; if (p.hidden) return; const ls = active(), n = ls.length;
  const each = fn => edit(() => { const got = []; for (const l of ls) for (const c of R.carve(l, s.a, s.b)) { fn(c, l); got.push(c); } return got.length; }, [...new Set(ls.map(l => l.out))]);
  const need = f => () => n ? f() : say("Pick at least one layer below first.");
  p.replaceChildren(h("div", { className: "toggle" }, h("h2", { textContent: "Highlighted " + fmtT(s.a) + " to " + fmtT(s.b) + " (" + (s.b - s.a).toFixed(1) + "s)" }), h("button", { className: "sm", textContent: "Clear", onclick: () => { S.sel = null; S.only = false; S.ticks.clear(); refresh(); } })),
    h("div", { className: "chips" }, ride.layers.map(l => { const b = h("button", { className: "sm" + (S.ticks.has(l.id) ? " on" : ""), textContent: (S.ticks.has(l.id) ? "✓ " : "") + l.name + (l.lock ? " 🔒" : ""), onclick: () => { S.ticks.has(l.id) ? S.ticks.delete(l.id) : S.ticks.add(l.id); refresh(); } }); b.style.borderLeft = "5px solid " + OUTS[l.out].color; return b; }),
      h("button", { className: "sm", textContent: n === ride.layers.length ? "None" : "All", onclick: () => { n === ride.layers.length ? S.ticks.clear() : ride.layers.forEach(l => S.ticks.add(l.id)); refresh(); } })),
    h("div", { className: "row" }, h("button", { className: S.only ? "on" : "", textContent: S.only ? "Playing only this part" : "Play only this part", onclick: () => { S.only = !S.only; if (S.only) { seek(s.a); play(true); } refresh(); } }),
      h("button", { textContent: "Cut into its own piece", onclick: need(() => { edit(() => { for (const l of ls) R.carve(l, s.a, s.b); }, [...new Set(ls.map(l => l.out))]); S.sel = null; S.only = false; tool = "move"; if (ls.length === 1) { const c = ls[0].clips.find(c => Math.abs(c.start - s.a) < 0.03 && !R.hostsOf(ls[0]).has(c)); if (c) S.clip = c.id; } refresh(); say("Now it's its own piece. Tap a piece to set what it drives."); }) }),
      h("button", { textContent: "Copy", onclick: need(copySel) }), h("button", { textContent: "Cut", onclick: need(cutSel) }),
      h("button", { className: "go", textContent: "+ Add pattern here", onclick: () => patternSheet() }),
      h("button", { textContent: "Stretch", onclick: need(() => stretchSheet(ls, s)) }), h("button", { textContent: "Intensity", onclick: need(() => { let v = 1; sheet("Intensity", mini("Make this part", 0, 300, 5, () => 100, x => v = x / 100, x => x + "%", () => []), h("p", { className: "muted", textContent: "100% leaves it as it is." }), h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Apply", onclick: () => { each(c => { c.str *= v; }); dlg.close(); } }))); }) }),
      h("button", { textContent: "Smooth out (calm)", onclick: need(() => { edit(() => R.clearRange(ls, s.a, s.b), [...new Set(ls.map(l => l.out))]); say("Flat calm from " + fmtT(s.a) + " to " + fmtT(s.b) + "."); }) }),
      h("button", { textContent: "Add stutter cuts", onclick: need(() => { let v = 6; sheet("Stutter cuts", mini("How fast", 1, 16, 1, () => 6, x => v = x, x => x + " per second", () => []), h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Apply", onclick: () => { each(c => { c.chop = v; }); dlg.close(); } }), h("button", { textContent: "Remove stutters", onclick: () => { each(c => { c.chop = 0; }); dlg.close(); } }))); }) }),
      h("button", { textContent: "Vary it", onclick: need(() => { let a = 0.4; sheet("Vary it", mini("How different", 5, 100, 5, () => 40, v => a = v / 100, v => v + "%", () => []), h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Vary", onclick: () => { each(c => R.vary(c, a)); dlg.close(); } }))); }) }),
      h("button", { textContent: "Copy to another layer", onclick: need(() => sheet("Copy this part onto…", h("p", { className: "muted", textContent: "Everything highlighted lands on one layer, at the same times." }), h("div", { className: "chips" }, ride.layers.filter(l => !l.lock).map(l => h("button", { className: "sm", textContent: l.name, onclick: () => { const c = R.copyRange(ls.filter(x => x !== l), s.a, s.b); edit(() => R.pasteRange(ride, c, s.a, l)); dlg.close(); } }))), h("h3", { textContent: "Or a new layer" }), outButtons(o => { const c = R.copyRange(ls, s.a, s.b); edit(() => { const l = R.makeLayer(o, { name: freshName(o) }); ride.layers.push(l); R.pasteRange(ride, c, s.a, l); }); dlg.close(); }))) })),
    h("div", { className: "row" }, h("span", { className: "muted", textContent: "Make this part drive:" }), FACE.map(([v, l]) => h("button", { className: "sm", textContent: l, onclick: need(() => { each((c, l) => { if (!R.hostsOf(l).has(c)) c.route = v; }); say("That part is now its own piece, set to " + l.replace(/^\S+ /, "").toLowerCase() + "."); }) }))));
}
function copySel() { if (!S.sel || !active().length) return; clipboard = R.copyRange(active(), S.sel.a, S.sel.b); $("btnPaste").disabled = false; say("Copied. Move the playhead and tap Paste at playhead."); }
function cutSel() { if (!S.sel || !active().length) return; copySel(); const ls = active(); edit(() => R.clearRange(ls, S.sel.a, S.sel.b), [...new Set(ls.map(l => l.out))]); }
function paste() { if (!clipboard) return; edit(() => { ride.duration = Math.max(ride.duration, t + clipboard.len); R.pasteRange(ride, clipboard, t); }); say("Pasted at " + fmtT(t) + "."); }
$("btnPaste").onclick = paste;
function stretchSheet(ls, s) {
  const was = s.b - s.a; let len = was, push = ls.length === ride.layers.length; const box = h("input", { type: "number", min: 0.2, step: 0.1, value: was.toFixed(1), "aria-label": "New length in seconds", oninput: () => len = +box.value });
  const q = f => h("button", { className: "sm", textContent: f + "×", onclick: () => { len = was * f; box.value = len.toFixed(1); } });
  sheet("Stretch this part", h("p", { className: "muted", textContent: "It's " + was.toFixed(1) + " seconds now. Longer makes it play slower, shorter makes it faster. The song doesn't stretch." }), h("div", { className: "row" }, q(0.5), q(1.5), q(2), q(3)), h("label", {}, "New length in seconds", box), h("h3", { textContent: "What about the effects after it?" }), seg([[true, "Move them over"], [false, "Leave them, cover if needed"]], () => push, v => push = v),
    h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Stretch", onclick: () => { if (!(len >= 0.2 && len <= 3600)) return; edit(() => { R.stretchRange(ride, ls, s.a, s.b, len, push); S.sel = { a: s.a, b: s.a + len }; }); dlg.close(); } })));
}

// ---------- patterns ----------
function sketch(cv, fn, color) { cv.width = 180; cv.height = 76; const c = cv.getContext("2d"); c.strokeStyle = color || "#ffb48a"; c.lineWidth = 3; c.lineJoin = "round"; c.beginPath(); for (let x = 0; x <= 176; x += 1) c.lineTo(x + 2, 70 - fn(x / 176) * 64); c.stroke(); }
function patternSheet() {
  const s = S.sel, where = s ? s.a : t; let mode = "mix", target = active()[0] || (S.clip && R.findClip(ride, S.clip)?.l) || ride.layers.find(l => l.out === "rumble" && !l.lock) || ride.layers.find(l => !l.lock), newOut = target ? null : "rumble", pick = null, pts = null, len = s ? s.b - s.a : null;
  const lenBox = h("input", { type: "number", min: 0.1, step: 0.1, value: s ? len.toFixed(1) : "", placeholder: "auto", "aria-label": "Length in seconds" });
  const sel = h("select", { "aria-label": "Layer", onchange: () => { const v = sel.value; if (v.startsWith("new:")) { newOut = v.slice(4); target = null; } else { target = ride.layers.find(l => l.id === v); newOut = null; } } }, ride.layers.filter(l => !l.lock).map(l => h("option", { value: l.id, textContent: l.name })), Object.keys(OUTS).map(o => h("option", { value: "new:" + o, textContent: "New layer: " + OUTS[o].name })));
  sel.value = target ? target.id : "new:rumble";
  const outNow = () => target ? target.out : newOut, make = () => { const O = OUTS[outNow()], P = pts ? null : R.PATTERNS[pick], L = +lenBox.value > 0 ? +lenBox.value : P ? P.len : 4; return R.makeClip({ start: where, len: L, pat: pts ? "draw" : pick, ...(pts ? { pts } : {}), str: O.start, mode }); };
  const add = h("button", { className: "go", textContent: "Add it", disabled: true, onclick: () => { const c = make(); edit(() => { let l = target; if (!l) { l = R.makeLayer(newOut, { name: freshName(newOut) }); ride.layers.push(l); } R.carve(l, c.start, c.start + c.len); l.clips.push(c); R.grow(ride); S.clip = c.id; }); tool = "move"; dlg.close(); refresh(); } });
  const again = h("button", { textContent: "Feel it", disabled: true, onclick: () => preview(outNow(), make()) }), cards = [];
  const card = (label, draw, on, note) => { const cv = h("canvas"), b = h("button", { className: "pat" }, cv, label, note && h("small", { textContent: note })); draw(cv); b.onclick = () => on(b); cards.push(b); return b; };
  const choose = (b, k, p) => { cards.forEach(x => x.classList.toggle("on", x === b)); pick = k; pts = p; add.disabled = again.disabled = false; preview(outNow(), make()); };
  const groups = {}; for (const k in R.PATTERNS) (groups[R.PATTERNS[k].group] ||= []).push(k);
  const scene = k => { const Q = R.SCENES[k], f = s && len > 0 ? len / Q.len : 1; edit(() => { for (const c of Q.clips) { let l = ride.layers.find(x => x.out === c.out && !x.lock); if (!l) { l = R.makeLayer(c.out, { name: freshName(c.out) }); ride.layers.push(l); } l.clips.push(R.makeClip({ start: where + c.at * f, len: Math.max(0.1, c.len * f), pat: c.pat, str: c.str, flip: !!c.flip, rand: c.rand || 0, mode })); } R.grow(ride); }); dlg.close(); say(Q.name + " added at " + fmtT(where) + ". Undo takes it off."); };
  const mine = set.curves.map((c, i) => card(c.name, cv => sketch(cv, u => c.pts[Math.round(u * (c.pts.length - 1))], "#9befff"), b => choose(b, null, c.pts)));
  sheet("Add a pattern", h("p", { className: "muted", textContent: "Goes in at " + fmtT(where) + (s ? ", filling your highlight." : ", where the playhead is.") + " Tap one to feel it." }),
    h("div", { className: "row", style: "flex-wrap:nowrap" }, h("label", { style: "flex:2" }, "Layer", sel), h("label", { style: "flex:1" }, "Seconds", lenBox)),
    h("div", { className: "row" }, h("span", { className: "muted", textContent: "If something's already there:" }), seg([["mix", "Mix"], ["replace", "Replace"]], () => mode, v => mode = v)),
    h("h3", { textContent: "Big moments (several layers at once)" }), h("div", { className: "pats" }, Object.keys(R.SCENES).map(k => h("button", { className: "pat", style: "min-height:58px", onclick: () => scene(k) }, R.SCENES[k].name, h("small", { textContent: R.SCENES[k].note })))),
    h("div", { className: "toggle" }, h("h3", { textContent: "My curves" }), h("button", { className: "sm", textContent: "Draw one", onclick: drawSheet })), mine.length ? h("div", { className: "pats" }, mine) : h("p", { className: "muted", textContent: "Draw your own shape with your finger and it shows up here." }),
    ...Object.keys(groups).flatMap(g => [h("h3", { textContent: g }), h("div", { className: "pats" }, groups[g].map(k => { const P = R.PATTERNS[k]; return card(P.name, cv => sketch(cv, u => P.f(u, u * P.len, { L: P.len, seed: 7, bi: false })), b => choose(b, k, null)); }))]),
    h("div", { className: "sheetfoot" }, add, again));
}
$("btnAddPat").onclick = patternSheet;
function drawSheet() {
  const N = 97, pts = Array(N).fill(0.5), pad = h("canvas", { id: "pad" }), name = h("input", { type: "text", placeholder: "Name it", "aria-label": "Curve name" }); let last = null;
  const paint = () => { const w = pad.clientWidth, H = pad.clientHeight; pad.width = w * dpr; pad.height = H * dpr; const c = pad.getContext("2d"); c.scale(dpr, dpr); c.strokeStyle = "#323c49"; for (const y of [0.25, 0.5, 0.75]) { c.beginPath(); c.moveTo(0, H * y); c.lineTo(w, H * y); c.stroke(); } c.strokeStyle = "#00d2ff"; c.lineWidth = 3; c.lineJoin = "round"; c.beginPath(); pts.forEach((p, i) => c.lineTo(i / (N - 1) * w, H - 3 - p * (H - 6))); c.stroke(); };
  const put = e => { const r = pad.getBoundingClientRect(), i = clamp(Math.round((e.clientX - r.left) / r.width * (N - 1)), 0, N - 1), v = clamp(1 - (e.clientY - r.top) / r.height, 0, 1), a = last || [i, v], n = Math.max(1, Math.abs(i - a[0])); for (let q = 0; q <= n; q++) pts[Math.round(a[0] + (i - a[0]) * q / n)] = a[1] + (v - a[1]) * q / n; last = [i, v]; paint(); };
  pad.onpointerdown = e => { pad.setPointerCapture(e.pointerId); last = null; put(e); }; pad.onpointermove = e => { if (last) put(e); }; pad.onpointerup = pad.onpointercancel = () => last = null;
  sheet("Draw a curve", h("p", { className: "muted", textContent: "Left to right is time. Higher is stronger." }), pad, name, h("div", { className: "sheetfoot" }, h("button", { className: "go", textContent: "Save curve", onclick: () => { set.curves.push({ name: name.value.trim() || "Curve " + (set.curves.length + 1), pts: pts.map(p => +p.toFixed(3)) }); saveSet(); patternSheet(); } }), h("button", { textContent: "Feel it", onclick: () => preview("rumble", R.makeClip({ len: 4, pat: "draw", pts: pts.slice(), str: 1 })) }), set.curves.length > 0 && h("button", { textContent: "Delete last saved curve", onclick: () => { set.curves.pop(); saveSet(); patternSheet(); } })));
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
    const n = ac.createBufferSource(); n.buffer = b; n.loop = true; windF = ac.createBiquadFilter(); windF.type = "bandpass"; windF.frequency.value = 320; windF.Q.value = 1.1; windG = ac.createGain(); windG.gain.value = 0; n.connect(windF).connect(windG).connect(ac.destination); n.start();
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
    windG.gain.setTargetAtTime(H.wind ? w * drift("wind.vol") / 100 : 0, ac.currentTime, 0.06); windF.frequency.setTargetAtTime(230 + w * 950, ac.currentTime, 0.06);
  }
  if (set.strobe) {
    if (pic.strobe >= val("strobe.thr") / 100 && now - H.flashStart >= val("strobe.hold") * 1.2) { H.flashStart = now; H.hold = val("strobe.hold"); H.flashEnd = now + H.hold; H.flashK = val("strobe.op") / 100 * (0.5 + 0.5 * pic.strobe); reroll("strobe.thr", "strobe.hold", "strobe.op"); }
    $("strobeOverlay").style.opacity = now < H.flashEnd ? H.flashK * (H.flashEnd - now) / H.hold : 0;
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
const range = () => S.only && S.sel ? [S.sel.a, S.sel.b] : [0, ride.duration];
const songT = () => (ride.music?.offset || 0) + t;
function syncMusic(jump) {
  if (!playing || !songURL || !ride.music) { song.pause(); return; }
  const want = songT(); if (want >= (song.duration || Infinity)) { song.pause(); return; }
  if (jump || Math.abs(song.currentTime - want) > 0.3) song.currentTime = want;
  song.playbackRate = set.rate; if (song.paused) song.play().catch(() => {});
}
function play(on) {
  if (on && recording) return say("Stop recording first."); if (on === playing) return; stopPreview(); playing = on;
  if (on) { const [a, b] = range(); if (t < a || t >= b - 0.02) t = a; ensureAudio(); syncMusic(true); } else { song.pause(); quiet(); }
  keepAwake(on); $("btnPlay").textContent = on ? "Pause" : "Play";
}
function seek(x) { t = clamp(x, 0, ride.duration); H.shockOn = false; if (playing) syncMusic(true); }
$("btnPlay").onclick = () => play(!playing); $("btnBack").onclick = () => seek(t - 5); $("btnFwd").onclick = () => seek(t + 5);
$("seek").oninput = e => seek(+e.target.value);
$("btnLoop").onclick = () => { set.loop = !set.loop; saveSet(); buttons(); };
$("rate").value = String(set.rate); $("rate").onchange = e => { set.rate = +e.target.value; saveSet(); song.playbackRate = set.rate; };
document.addEventListener("visibilitychange", () => { if (document.hidden) { play(false); stopPreview(); store("ride.settings.v2", set); } });

// ---------- notes ----------
function addNote(at, text, type = "note") { if (text.trim()) ride.comments.push({ t: +at.toFixed(2), text: text.trim(), type }); ride.comments.sort((a, b) => a.t - b.t); }
$("btnNote").onclick = () => { edit(() => addNote(t, $("noteText").value), []); $("noteText").value = ""; };
$("noteText").onkeydown = e => { if (e.key === "Enter") $("btnNote").click(); };
function notes() { $("notes").replaceChildren(...(ride.comments.length ? ride.comments.map(c => h("div", { className: "note" }, h("span", { textContent: fmtT(c.t) + "  " + c.text }), h("button", { className: "sm", textContent: "Go", onclick: () => seek(c.t) }), h("button", { className: "sm", textContent: "✕", "aria-label": "Delete note", onclick: () => edit(() => { ride.comments = ride.comments.filter(x => x !== c); }, []) }))) : [h("p", { className: "muted", textContent: "No notes yet." })])); }

// ---------- camera ----------
const HOME = { yaw: 0.6, pitch: 0.35, dist: 9.5 }; let cam = { ...HOME, ...(set.cam || {}) }, orbit = false, ori = { a: 0, b: 0, g: 0 }, oBase = null;
const saveCam = () => { set.cam = { ...cam }; saveSet(); }, vz = $("viz"), vp = new Map(); let pinch = 0;
document.querySelectorAll("[data-cam]").forEach(b => b.onclick = () => { const [y, p, d] = b.dataset.cam.split(",").map(Number); cam = { yaw: y, pitch: p, dist: d }; set.view = "3rd"; saveCam(); camButtons(); });
$("btnView").onclick = () => { set.view = set.view === "3rd" ? "1st" : "3rd"; if (set.view === "1st") cam = { ...HOME, dist: cam.dist }; saveCam(); camButtons(); };
function camButtons() { $("btnView").textContent = set.view === "3rd" ? "Ride in the seat" : "Watch from outside"; $("btnOrbit").classList.toggle("on", orbit); $("btnRecenter").hidden = $("btnInvert").hidden = !orbit; $("btnInvert").textContent = "Reverse direction: " + (set.invert ? "on" : "off"); }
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
  ori = { a: e.alpha || 0, b: e.beta || 0, g: e.gamma || 0 }; if (!orbit) return;
  if (!oBase) { oBase = { ...ori }; lastA = ori.a; yawSum = 0; } yawSum += angDiff(ori.a, lastA); lastA = ori.a;
  cam.yaw = 0.6 + (set.invert ? 1 : -1) * yawSum * Math.PI / 180 * 0.9; cam.pitch = clamp(0.35 + (ori.b - oBase.b) * Math.PI / 180 * 0.6, -1.2, 1.5);
});
async function askMotion() { for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (E && typeof E.requestPermission === "function") { try { await E.requestPermission(); } catch (_) {} } }
$("btnOrbit").onclick = async () => { if (!orbit) await askMotion(); orbit = !orbit; oBase = null; camButtons(); }; $("btnRecenter").onclick = () => oBase = null; $("btnInvert").onclick = () => { set.invert = !set.invert; oBase = null; saveSet(); camButtons(); };
window.addEventListener("keydown", e => {
  if (dlg.open || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return; const k = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) { const f = { z: () => e.shiftKey ? restore(redo, undo) : restore(undo, redo), y: () => restore(redo, undo), c: S.sel && copySel, x: S.sel && cutSel, v: clipboard && paste }[k]; if (f) { e.preventDefault(); f(); } return; }
  if (e.code === "Space") { e.preventDefault(); play(!playing); } else if ((k === "delete" || k === "backspace") && S.clip) delClip();
  else if (k === "arrowleft") cam.yaw -= 0.08; else if (k === "arrowright") cam.yaw += 0.08; else if (k === "arrowup") { e.preventDefault(); cam.pitch = Math.min(1.5, cam.pitch + 0.08); } else if (k === "arrowdown") { e.preventDefault(); cam.pitch = Math.max(-1.2, cam.pitch - 0.08); }
});
let padSeen = "";
function gamepad(dt) {
  const g = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean); if (!g) return; if (padSeen !== g.id) { padSeen = g.id; $("gpStatus").textContent = "Connected: " + g.id; }
  const d = drift("pad.dead") / 100, s = drift("pad.sens") * dt * 60, x = Math.abs(g.axes[0]) > d ? g.axes[0] : 0, y = Math.abs(g.axes[1]) > d ? g.axes[1] : 0; cam.yaw -= x * 0.04 * s; cam.pitch = clamp(cam.pitch + y * 0.03 * s, -1.2, 1.5);
}

// ---------- recording ----------
let recording = false, rec = [], recNotes = [], recT = 0, rec0 = 0, recBase = null, recPeak = 0, recVib = 0;
window.addEventListener("devicemotion", e => {
  if (!recording) return; const own = e.acceleration && e.acceleration.x != null, a = own ? e.acceleration : e.accelerationIncludingGravity || {}, raw = Math.hypot(a.x || 0, a.y || 0, a.z || 0) / 9.81, g = own ? raw : Math.abs(raw - 1);
  recT = (performance.now() - rec0) / 1000; if (!recBase) recBase = { ...ori }; const hit = g > val("rec.thr") ? g : 0; if (hit) reroll("rec.thr");
  if (hit && (!recNotes.length || recT - recNotes[recNotes.length - 1].t > 1.2)) recNotes.push({ t: +recT.toFixed(2), text: "Hit: " + hit.toFixed(1) + "g", type: "shock" });
  const vib = clamp((g - 0.1) * 0.7, 0, 1); recPeak = Math.max(recPeak, hit); recVib = Math.max(recVib, vib);
  rec.push({ t: recT, pitch: angDiff(ori.b, recBase.b), roll: clamp(ori.g - recBase.g, -90, 90), yaw: 0, shock: hit, vib });
});
function recStats() { $("stN").textContent = rec.length; $("stT").textContent = recT.toFixed(1) + "s"; $("stG").textContent = recPeak.toFixed(2) + "g"; $("stV").textContent = Math.round(recVib * 100) + "%"; }
$("btnRec").onclick = async () => {
  if (!recording) { await askMotion(); play(false); stopPreview(); rec = []; recNotes = []; recBase = null; recT = recPeak = recVib = 0; rec0 = performance.now(); recording = true; keepAwake(true); $("btnRec").textContent = "Stop recording"; $("btnRec").className = "bad"; setTimeout(() => { if (recording && !rec.length) say("No motion readings yet. This needs a phone or tablet with motion sensors."); }, 2500); return; }
  recording = false; keepAwake(false); $("btnRec").textContent = "Start recording"; $("btnRec").className = "go"; recStats();
  if (rec.length < 5) return say("Nothing was recorded, so your ride is unchanged.");
  setRide(R.fromSamples(rec, pool, { name: "Recorded " + new Date().toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), comments: recNotes })); say("Recorded " + recT.toFixed(1) + " seconds. It's open on the Ride tab.");
};
$("btnLive").onclick = () => { if (!recording) return say("Start recording first."); const v = $("liveNote").value.trim(); if (v) recNotes.push({ t: +recT.toFixed(2), text: v, type: "note" }); $("liveNote").value = ""; };
$("btnSim").onclick = () => { setRide(R.simulated(pool)); say("Sample ride loaded. Undo brings your last ride back."); };

// ---------- music ----------
function measure(buf) { const a = buf.getChannelData(0), n = Math.floor(buf.sampleRate / 20), o = []; for (let i = 0; i < a.length; i += n) { let s = 0; const e = Math.min(a.length, i + n); for (let j = i; j < e; j++) s += a[j] * a[j]; o.push(+Math.min(1, Math.sqrt(s / (e - i)) * 2.8).toFixed(3)); } return o; }
function useSong(blob, name, en) { if (songURL) URL.revokeObjectURL(songURL); songURL = URL.createObjectURL(blob); song.src = songURL; energy = en; $("audioStatus").textContent = "Loaded: " + name + " (" + fmtT(en.length / 20) + ")"; laneDirty = true; }
let songName = "";
$("audioFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return; ensureAudio(); if (!ac) return say("This browser can't read sound files."); $("audioStatus").textContent = "Listening to it…";
  try { const en = measure(await ac.decodeAudioData(await f.arrayBuffer())); songName = f.name; useSong(f, f.name, en); edit(() => { ride.music = { name: f.name, offset: offs() }; }, []); kv("readwrite", s => s.put({ blob: f, name: f.name, energy: en }, "song")).catch(() => {}); }
  catch (_) { $("audioStatus").textContent = "Couldn't read that file. Try an MP3 or WAV."; }
};
const offs = () => Math.max(0, +$("audioOffset").value || 0), needSong = f => () => energy.length ? f() : say("Pick a song first.");
$("audioOffset").onchange = () => edit(() => { if (ride.music) ride.music.offset = offs(); }, []);
$("btnFromMusic").onclick = needSong(() => { const r = R.fromMusic(energy, offs(), () => 1, pool, songName.replace(/\.[^.]+$/, "")); if (!r) return say("The song is shorter than that start time."); r.music = { name: songName, offset: offs() }; setRide(r); say("New ride made. Press Play."); });
$("btnOverlay").onclick = needSong(() => {
  const r = R.fromMusic(energy, offs(), () => 1, pool, ""); if (!r) return say("The song is shorter than that start time.");
  edit(() => { for (const l of r.layers) { for (const c of l.clips) { reroll("music.blend"); c.str = val("music.blend") / 100; c.len = Math.min(c.len, ride.duration); } l.name = "Music " + l.name.toLowerCase(); ride.layers.push(l); } ride.music = { name: songName, offset: offs() }; }); say("Music layers added under your ride's own layers.");
});
$("btnPeaks").onclick = needSong(() => { let last = -9, n = 0; edit(() => energy.forEach((v, i) => { const s = i / 20 - offs(); if (v > 0.82 && s >= 0 && s <= ride.duration && s - last > 2.5) { addNote(s, "Loud peak", "audio"); last = s; n++; } }), []); say(n ? n + " peaks noted." : "No loud peaks found in this part."); });

// ---------- files ----------
function download(text, name, type) { const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const fileName = () => (ride.name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "ride");
$("btnSave").onclick = () => download(JSON.stringify(R.pack(ride, pool)), fileName() + ".json", "application/json");
$("btnCSV").onclick = () => { const o = Object.keys(OUTS), L = [["seconds", ...o.map(k => OUTS[k].name + " (" + OUTS[k].unit + ")")].join(",")]; for (let s = 0; s <= ride.duration; s += 0.05) L.push([s.toFixed(2), ...o.map(k => (R.at(comp.seat[k], s) * OUTS[k].full).toFixed(1))].join(",")); download(L.join("\n"), fileName() + ".csv", "text/csv"); };
$("rideFile").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; try { setRide(R.unpack(JSON.parse(await f.text()), pool)); say("Opened " + ride.name + "."); } catch (x) { say(x instanceof SyntaxError ? "That isn't a ride file." : x.message); } };
$("btnBlank").onclick = () => { setRide(R.newRide({ name: "New ride", duration: clamp(+$("blankLen").value || 60, 5, 3600), layers: ["pitch", "roll", "shock", "rumble", "wind", "strobe"].map(o => R.makeLayer(o)) })); showTab("ride"); say("Blank ride ready. Tap + Add pattern to start."); };
$("rideName").onchange = e => edit(() => { ride.name = e.target.value.trim() || "My ride"; }, []); $("rideNotes").onchange = e => edit(() => { ride.notes = e.target.value; }, []);

// ---------- screen ----------
function showTab(n) { document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.tab === n)); document.querySelectorAll(".view").forEach(v => v.classList.toggle("active", v.id === "tab-" + n)); sizeAll(); }
document.querySelectorAll(".tab").forEach(b => b.onclick = () => showTab(b.dataset.tab));
function buttons() { $("btnUndo").disabled = !undo.length; $("btnRedo").disabled = !redo.length; $("btnLoop").classList.toggle("on", set.loop); $("btnLoop").setAttribute("aria-pressed", set.loop); $("btnLoop").textContent = S.only && S.sel ? "Loop part" : "Loop"; $("tool").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.tool === tool)); $("tlHint").textContent = tool === "sel" ? "Drag across the layers to highlight a part." : S.clip ? "Drag to move it, or drag its ends to resize it." : "Tap a piece to choose it. Patterns sit in the top half of the row, the effect under them in the bottom half. White line: what you'll feel."; }
function refresh() { if (S.only && !S.sel) S.only = false; buildHeads(); sizeLanes(); clipPanel(); selPanel(); notes(); buttons(); $("rideName").value = ride.name; $("rideNotes").value = ride.notes; $("seek").max = ride.duration; if (ride.music) $("audioOffset").value = ride.music.offset; }
const vctx = vz.getContext("2d"), mapEl = $("map"), mctx = mapEl.getContext("2d");
function sizeAll() { for (const c of [vz, mapEl]) { const d = Math.min(2.5, devicePixelRatio || 1); c.width = Math.max(1, Math.round(c.clientWidth * d)); c.height = Math.max(1, Math.round(c.clientHeight * d)); } sizeLanes(); }
addEventListener("resize", () => { buildHeads(); sizeAll(); });
const meters = {}; for (const o in OUTS) { const b = h("b"), i = h("i"); i.style.background = OUTS[o].color; $("outs").append(h("div", { className: "out" }, b, OUTS[o].name, h("div", { className: "bar" }, i))); meters[o] = [b, i]; }
let last = performance.now(), hudT = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; gamepad(dt);
  if (drag?.live) { drag.live = false; recompile([...new Set(drag.outs)].filter(o => ride.duration < 400)); }
  if (playing) {
    t += dt * set.rate; const [a, b] = range();
    if (songURL && ride.music && !song.paused && !song.seeking) { const d = song.currentTime - songT(); if (Math.abs(d) > 0.25) t = clamp(t + d, 0, ride.duration); else t += d * 0.08; }
    if (t >= b || t < a - 0.3) { if (set.loop) { t = a; quiet(); syncMusic(true); } else { t = Math.min(b, ride.duration); play(false); } }
    if (playing) { const v = drift("music.vol") / 100; if (Math.abs(song.volume - v) > 0.01) song.volume = v; }
  }
  if (pv) { pv.t += dt; if (pv.t >= pv.len) { pv = null; quiet(); } }
  const seat = {}, pic = {}; for (const o in OUTS) { seat[o] = pv ? (pv.out === o ? R.at(pv.seat, pv.t) : 0) : R.at(comp.seat[o], t); pic[o] = pv ? (pv.out === o ? R.at(pv.pic, pv.t) : 0) : R.at(comp.pic[o], t); }
  if (playing || pv) drive(seat, pic, o => pv ? (pv.out === o ? pv.seat : []) : comp.seat[o], pv ? pv.t : t, now, pv ? 1 : set.rate);
  const live = playing || !!pv;
  if (vz.offsetParent) {
    const d = Math.min(2.5, devicePixelRatio || 1), st = { dpr: d, rail, ver, t, cam, mode: set.view, pitch: pic.pitch * Math.PI / 3, roll: pic.roll * Math.PI / 3, yaw: pic.yaw * Math.PI, shake: live ? Math.max(pic.rumble * 0.35, pic.shock) : 0, wind: live ? pic.wind : 0, rough: s => R.at(comp.pic.rumble, s) };
    RideView.draw(vctx, vz.width / d, vz.height / d, st); RideView.map(mctx, mapEl.width / d, mapEl.height / d, st);
  }
  paintLanes();
  if (now - hudT > 70) {
    hudT = now; $("time").textContent = fmtT(t) + " / " + fmtT(ride.duration); if (document.activeElement !== $("seek") || playing) $("seek").value = t;
    $("hud").textContent = pv ? "Trying a pattern" : ride.name;
    for (const o in OUTS) { const [b, i] = meters[o], O = OUTS[o], v = seat[o]; b.textContent = Math.round(v * O.full) + O.unit; if (O.bi) { i.style.left = (v < 0 ? 50 + v * 50 : 50) + "%"; i.style.width = Math.abs(v) * 50 + "%"; } else i.style.width = v * 100 + "%"; }
    if (recording) recStats();
  }
}

// ---------- install ----------
let ask = null; const inst = $("btnInstall"); inst.hidden = matchMedia("(display-mode: standalone)").matches;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); ask = e; inst.hidden = false; }); addEventListener("appinstalled", () => { ask = null; inst.hidden = true; });
inst.onclick = async () => { if (ask) { const p = ask; ask = null; await p.prompt(); } else say("In Chrome, tap the three dots at the top right, tap “Add to Home screen”, then tap “Install”."); };
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

pills(); camButtons(); recompile(); refresh(); sizeAll(); requestAnimationFrame(frame);
(async () => {
  const b4 = snap();
  try { const r = await kv("readonly", s => s.get("ride")); if (r && !undo.length && snap() === b4) { ride = R.unpack(JSON.parse(r), pool); after(); } } catch (_) {}
  try { const s = await kv("readonly", s => s.get("song")); if (s?.blob && !songURL) { songName = s.name; useSong(s.blob, s.name, s.energy); } } catch (_) {}
})();
})();
