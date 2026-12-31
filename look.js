// Look tab: place, backdrop, detail, colors, cameras, lens, saved looks. Plus saving the ride as a video lives in files.js.
(() => {
"use strict";
const { h, set, saveSet, say, sheet, seg, hooks, R, camButtons, mergeLook } = App, P = RidePlaces, L = () => set.look, box = App.$("look"), pct = v => Math.round(v) + "%";
const save = () => { saveSet(); hooks.look?.(); }, shows = []; const redo = () => shows.forEach(f => f());
function range(name, lo, hi, step, get, put, fmt) { const out = h("output"), i = h("input", { type: "range", min: lo, max: hi, step, "aria-label": name }), show = () => { i.value = get(); out.textContent = fmt(get()); }; i.oninput = () => { put(+i.value); out.textContent = fmt(+i.value); save(); }; shows.push(show); show(); return h("div", { className: "mini" }, h("label", {}, name, out), i); }
function check(name, get, put) { const i = h("input", { type: "checkbox" }); i.onchange = () => { put(i.checked); save(); }; const show = () => i.checked = !!get(); shows.push(show); show(); return h("label", {}, i, name); }
App.range = range; App.check = check;

// ---- place ----
const places = h("div", { style: "display:grid;gap:10px" }), drops = h("div", { className: "chips" }), now = h("b");
const swatch = p => p.kind === "none" ? `linear-gradient(${p.sky[0]},${p.sky[1]},${p.sky[2]})` : `linear-gradient(${p.sky[0]},${p.sky[1]} 45%,${p.sky[2]} 62%,${p.ground} 63%,${p.ground2})`;
function paintPlaces() {
  now.textContent = P.L[L().place]?.name || "";
  places.replaceChildren(...Object.keys(P.G).map(g => h("div", {}, h("p", { className: "muted", textContent: g }), h("div", { className: "places" }, P.G[g].map(k => h("button", { className: "place" + (L().place === k ? " on" : ""), onclick: () => { L().place = k; save(); paintPlaces(); say(P.L[k].name + ". See it on the Ride tab."); } }, h("i", { style: "background:" + swatch(P.L[k]) }), P.L[k].name))))));
  drops.replaceChildren(...Object.entries(P.DROPS).map(([k, n]) => h("button", { className: "sm" + (L().drop === k ? " on" : ""), textContent: n, onclick: () => { L().drop = k; save(); paintPlaces(); } })));
}
shows.push(paintPlaces);
const wx = { rain: ["Rain", { rain: ["steady", 0.7] }], storm: ["Thunderstorm", { rain: ["steady", 0.9], bolt: ["bolt", 1], wind: ["tornado", 0.6] }], snow: ["Snow", { snow: ["steady", 0.7] }], hail: ["Hail", { hail: ["gun", 0.8] }], fog: ["Fog", { fog: ["steady", 0.6] }], tornado: ["Tornado", { wind: ["tornado", 1], roll: ["tornado", 0.25], yaw: ["tornado", 0.4], fog: ["ramp", 0.4] }], stars: ["Shooting stars", { stars: ["heartbeat", 1] }] };
function weather(k) {
  const s = App.span(), a = s ? s.a : App.t, len = s ? s.b - s.a : Math.min(12, App.ride.duration - a), [name, on] = wx[k]; if (len < 0.5) return say("Move the cursor earlier first.");
  App.edit(() => { for (const o in on) { let l = App.ride.layers.find(x => x.out === o && !x.lock); if (!l) App.ride.layers.push(l = R.makeLayer(o, { name: App.freshName(o) })); if (k === "stars") for (let t = a + 0.4; t < a + len; t += 1.4 + Math.random() * 2) l.clips.push(R.makeClip({ start: t, len: 0.2, pat: "steady", str: 1 })); else l.clips.push(R.makeClip({ start: a, len, pat: on[o][0], str: on[o][1], soft: k === "hail" || o === "bolt" ? 0 : 1 })); } }); say(name + " added at " + App.fmtT(a) + ". Each piece can drive the picture, the ride or both.");
}
box.append(h("div", { className: "card" }, h("div", { className: "toggle" }, h("h2", { textContent: "Place" }), now), h("details", { open: true }, h("summary", { textContent: "Pick a place" }), places), h("h3", { textContent: "Backdrop" }), drops,
  h("h3", { textContent: "Add weather" }), h("p", { className: "muted", textContent: "Goes in at the cursor, or over whatever you've selected, as pieces you can move and edit." }), h("div", { className: "chips" }, Object.keys(wx).map(k => h("button", { className: "sm", textContent: wx[k][0], onclick: () => weather(k) }))),
  h("div", { className: "sw" }, check("Weather sounds", () => set.sfx, v => set.sfx = v))));

// ---- detail and objects ----
const lv = RideScene.LEVELS, detNow = h("p", { className: "muted" }), objs = h("div");
function objRow(k) {
  const o = () => (L().obj[k] ||= {}), def = { on: true, fill: true, op: 1, thick: 1, detail: 0 }, g = x => o()[x] ?? def[x], put = (x, v) => { o()[x] = v; };
  const col = h("input", { type: "color", style: "width:64px;padding:3px;min-height:36px", "aria-label": RideScene.OBJ[k] + " color" }), own = h("button", { className: "sm", textContent: "Default color", onclick: () => { delete o().color; save(); show(); } }); col.oninput = () => { put("color", col.value); save(); show(); };
  const sel = h("select", { "aria-label": "Detail for " + RideScene.OBJ[k] }, lv.map((n, i) => h("option", { value: i, textContent: i ? n : "Same as main" }))); sel.onchange = () => { put("detail", +sel.value); save(); };
  const show = () => { col.value = o().color || "#888888"; own.disabled = !o().color; sel.value = g("detail"); }; shows.push(show); show();
  return h("details", {}, h("summary", { textContent: RideScene.OBJ[k] }), h("div", { className: "sw" }, check("Show it", () => g("on"), v => put("on", v)), check("Filled in", () => g("fill"), v => put("fill", v))), h("div", { className: "row" }, col, own), h("label", {}, "Detail", sel),
    range("See-through", 0, 95, 5, () => Math.round((1 - g("op")) * 100), v => put("op", 1 - v / 100), pct), ["rails", "ties", "supports", "car", "riders"].includes(k) ? range("Thickness", 30, 400, 10, () => Math.round(g("thick") * 100), v => put("thick", v / 100), pct) : "");
}
objs.append(...Object.keys(RideScene.OBJ).map(objRow));
const presets = [["Blueprint", { detail: 1, obj: { ground: { color: "#1f4a86" }, rails: { color: "#8fd3ff" }, supports: { color: "#4d8fd6" }, ties: { color: "#4d8fd6" } } }], ["Cartoon", { detail: 3, obj: {} }], ["X-ray", { detail: 7, obj: { car: { op: 0.35 }, ground: { fill: false, op: 0.6 }, supports: { op: 0.4 }, back: { op: 0.4 } } }], ["Old film", { detail: 7, lens: { film: 85, vig: 60 } }], ["Night vision", { detail: 7, lens: { night: 90, vig: 55 }, drop: "night" }], ["Best looking", { detail: 9, obj: {}, lens: { film: 0, night: 0, vig: 25 } }]];
const looks = h("div", { className: "chips" });
const apply = q => { const cur = L(); set.look = mergeLook({ ...cur, ...q, lens: { ...cur.lens, ...q.lens }, view: { ...cur.view, ...q.view } }); save(); redo(); camButtons(); };
function paintLooks() { looks.replaceChildren(...presets.map(([n, q]) => h("button", { className: "sm", textContent: n, onclick: () => { apply({ drop: "place", ...q, lens: { film: 0, night: 0, vig: 25, ...q.lens }, obj: q.obj || {} }); say(n + " look on."); } })), ...set.looks.map((q, i) => h("button", { className: "sm on", textContent: q.name, onclick: () => { set.look = mergeLook(q.look); save(); redo(); camButtons(); say(q.name + " look on."); } })));
  delLook.hidden = !set.looks.length; }
const nameLook = h("input", { type: "text", placeholder: "Name this look", "aria-label": "Look name" }), delLook = h("button", { className: "sm", textContent: "Delete a saved look", onclick: () => sheet("Delete a saved look", h("div", { className: "chips" }, set.looks.map((q, i) => h("button", { textContent: q.name, onclick: () => { set.looks.splice(i, 1); save(); paintLooks(); App.dlg.close(); } })))) });
shows.push(paintLooks);
box.append(h("div", { className: "card" }, h("h2", { textContent: "Detail" }), range("Everything", 1, 9, 1, () => L().detail, v => L().detail = v, v => v + ". " + lv[v]), detNow, h("div", { className: "sw" }, check("Auto: lower it when the phone slows down", () => L().auto, v => L().auto = v)), h("h3", { textContent: "Change one thing" }), objs),
  h("div", { className: "card" }, h("h2", { textContent: "Looks" }), h("p", { className: "muted", textContent: "A look is everything on this tab. Tap one to switch." }), looks, h("div", { className: "row", style: "flex-wrap:nowrap" }, nameLook, h("button", { textContent: "Save", onclick: () => { const n = nameLook.value.trim() || "Look " + (set.looks.length + 1); set.looks.push({ name: n, look: JSON.parse(JSON.stringify(L())) }); nameLook.value = ""; save(); paintLooks(); say("Saved " + n + "."); } })), delLook,
    range("Rust and wear", 0, 100, 5, () => L().age, v => L().age = v, v => v ? pct(v) : "brand new"), range("Scenery reacts to the ride", 0, 100, 5, () => L().react, v => L().react = v, pct)));

// ---- cameras and lens ----
const v = k => [() => L().view[k], x => L().view[k] = x], z = k => [() => L().lens[k], x => L().lens[k] = x], spots = h("div", { className: "chips" });
function paintSpots() { spots.replaceChildren(...L().spots.map((q, i) => h("button", { className: "sm", textContent: q.name + " ✕", "aria-label": "Delete " + q.name, onclick: () => { L().spots.splice(i, 1); if (L().cam === "spot" + i) L().cam = "free"; save(); paintSpots(); camButtons(); } }))); }
shows.push(paintSpots);
const addSpot = follow => { const e = RideScene.eye; if (!e) return say("Open the Ride tab first and line up the view."); L().spots.push({ name: (follow ? "Follow spot " : "Fixed spot ") + (L().spots.length + 1), e: e.e, t: e.t, follow }); save(); paintSpots(); camButtons(); say("Saved. It's in the camera list now."); };
const extra = [["none", "One view"], ["pip", "Small second view"], ["split", "Split screen"], ["vr", "VR headset"]];
box.append(h("div", { className: "card" }, h("h2", { textContent: "Camera" }), h("p", { className: "muted", textContent: "Pick the camera under the picture on the Ride tab. For cuts, add a Cameras layer there and choose one per piece." }), h("div", { className: "row" }, seg(extra, () => L().view.extra, x => { L().view.extra = x; save(); if (x === "vr") say("Put the phone in a viewer, turn on “Look by moving phone” and pick Front row."); })),
    h("div", { className: "minis" }, range("Zoom", 25, 110, 1, ...v("fov"), x => x < 50 ? "close " + x + "°" : x > 80 ? "wide " + x + "°" : x + "°"), range("Distance", 30, 400, 5, () => L().view.dist * 100, x => L().view.dist = x / 100, pct), range("Height", -3, 12, 0.5, ...v("height"), x => (x > 0 ? "+" : "") + x + " m"), range("Smoothness", 0, 100, 5, ...v("smooth"), pct), range("Looks ahead on turns", 0, 100, 5, ...v("ahead"), pct), range("Camera shake", 0, 100, 5, ...v("shake"), pct), range("Rider's head movement", 0, 100, 5, ...v("neck"), pct)),
    h("div", { className: "sw" }, check("Keep the horizon level", ...v("level")), check("Motion comfort (less shake, zoom and tilt)", ...v("comfort"))), h("h3", { textContent: "Saved spots" }), h("p", { className: "muted", textContent: "Line up any view, then save the spot. A fixed spot stares where you aimed it. A follow spot turns to watch the car." }), spots, h("div", { className: "row" }, h("button", { className: "sm", textContent: "Save fixed spot", onclick: () => addSpot(false) }), h("button", { className: "sm", textContent: "Save follow spot", onclick: () => addSpot(true) }))),
  h("div", { className: "card" }, h("h2", { textContent: "Lens" }), h("div", { className: "minis" }, range("Speed zoom", 0, 100, 5, ...z("speed"), pct), range("Speed blur", 0, 100, 5, ...z("blur"), pct), range("Sun flare", 0, 100, 5, ...z("flare"), pct), range("Rain and mist on the lens", 0, 100, 5, ...z("drops"), pct), range("Dark corners", 0, 100, 5, ...z("vig"), pct), range("Fisheye", 0, 100, 5, ...z("fish"), pct), range("Old film", 0, 100, 5, ...z("film"), pct), range("Night vision", 0, 100, 5, ...z("night"), pct), range("Slow motion on hits (picture only)", 0, 100, 5, ...z("slow"), pct))));
redo(); setInterval(() => { if (!box.offsetParent) return; const n = RideScene.now; detNow.textContent = !App.has3D ? "This device can't draw 3D, so you're seeing the simple view." : n.level < L().detail ? "Auto has it at " + n.level + " right now to keep it smooth." : ""; }, 800);
App.lookChanged = redo;
})();
