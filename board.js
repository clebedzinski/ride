// Feel tab: the output board, the virtual ride, real devices, weather sounds and the safety stop.
(() => {
"use strict";
const { h, $, set, saveSet, say, sheet, hooks, live, R, OUTS, clamp, fmtT } = App, keys = Object.keys(OUTS).filter(o => !OUTS[o].cam), pct = v => Math.round(v) + "%";

// ---- safety stop: everything eases to nothing, then pauses ----
let stopping = 0;
App.panic = (why = "Stopped. Everything eased off.") => { if (stopping) return; stopping = performance.now(); live.wait = false; say(why); hooks.panic?.(); };
hooks.frame.push(dt => {
  if (stopping) { live.cut = Math.max(0, live.cut - dt / 1.2); if (App.song && !App.song.paused) App.song.volume = Math.min(App.song.volume, live.cut); if (!live.cut) { stopping = 0; App.play(false); App.quiet(); send(true); live.cut = 1; hooks.stopped?.(); } }
  const k = set.look.lens.slow / 100, hit = k && App.playing && App.now.pic.shock > 0.55; if (hit) live.slowT = 0.9; live.slowT = Math.max(0, (live.slowT || 0) - dt); live.lag = clamp((live.lag || 0) + (live.slowT > 0 ? dt * 0.75 * k : -dt * 0.9), 0, 0.8); if (!App.playing) live.lag = 0;
});

// ---- the virtual ride: a cutaway of the machine doing what the layers say ----
const cv = h("canvas", { id: "virt" }), sim = { spin: 0, l: 0, r: 0, drops: [], drop: 0, wheel: 0 };
$("virtCard").append(h("div", { className: "toggle" }, h("h2", { textContent: "Virtual ride" }), h("button", { className: "bad sm", textContent: "Stop everything", onclick: () => App.panic() })), cv, h("p", { className: "muted", textContent: "What a real machine would be doing right now, after the board below. Press Play to run it." }));
function drawVirt(dt, n) {
  const d = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W) return; if (cv.width !== Math.round(W * d)) { cv.width = Math.round(W * d); cv.height = Math.round(H * d); } const c = cv.getContext("2d"), s = n.seat, T = performance.now() / 1000; c.setTransform(d, 0, 0, d, 0, 0);
  const flash = n.on && s.strobe > 0.4 && set.strobe && T * 12 % 2 < 1; c.fillStyle = flash ? "#dfe6ee" : "#0a0e14"; c.fillRect(0, 0, W, H); const lamp = n.lightColor || "#ffd27a"; if (s.light > 0.02 || s.bolt > 0.1) { const g = c.createRadialGradient(W / 2, 0, 5, W / 2, 0, H * 1.2); g.addColorStop(0, s.bolt > 0.1 ? "#e8ecff" : lamp); g.addColorStop(1, "#0000"); c.globalAlpha = Math.max(s.light * 0.7, s.bolt); c.fillStyle = g; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  if (Math.abs(s.heat) > 0.02) { c.fillStyle = s.heat > 0 ? "#ff6b1a" : "#4aa8ff"; c.globalAlpha = Math.abs(s.heat) * 0.28; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
  const label = (t, x, y, on, col) => { c.font = "11px system-ui,sans-serif"; c.textAlign = "center"; c.fillStyle = on ? col || "#e9eff6" : "#5e6b7a"; c.fillText(t, x, y); };
  const fan = (x, y, v, a, name) => { c.save(); c.translate(x, y); c.strokeStyle = v > 0.03 ? "#00d2ff" : "#3a4654"; c.lineWidth = 2; c.beginPath(); c.arc(0, 0, 21, 0, 7); c.stroke(); c.rotate(a); c.fillStyle = v > 0.03 ? "#8fe6ff" : "#4a5766"; for (let i = 0; i < 4; i++) { c.rotate(Math.PI / 2); c.beginPath(); c.ellipse(9, 0, 9, 4, 0.5, 0, 7); c.fill(); } c.restore(); label(name + " " + pct(v * 100), x, y + 36, v > 0.03); };
  sim.spin += dt * (2 + 32 * s.wind) * (s.wind > 0.02); sim.l += dt * 34 * s.fanL; sim.r += dt * 34 * s.fanR; fan(W / 2, 30, s.wind, sim.spin, "Wind"); fan(34, H * 0.42, s.fanL, sim.l, "Left"); fan(W - 34, H * 0.42, s.fanR, sim.r, "Right");
  const jig = n.on ? s.rumble * 3 + s.shock * 9 : 0, x = W / 2 + (Math.random() - 0.5) * jig, y = H * 0.64 + s.drop * 22 + (Math.random() - 0.5) * jig; c.save(); c.translate(x, H - 26); c.fillStyle = "#39434f"; c.fillRect(-50, 0, 100, 8); c.strokeStyle = "#6b7785"; c.lineWidth = 6; for (const q of [-30, 30]) { c.beginPath(); c.moveTo(q, 0); c.lineTo(q * 0.6, y - H + 26 + 34 + q * Math.sin(s.roll) * 0.7); c.stroke(); } c.restore();
  c.save(); c.translate(x, y); c.rotate(s.roll * Math.PI / 3); const sw = Math.cos(s.yaw * Math.PI), tl = s.pitch * 26; c.scale(0.55 + 0.45 * Math.abs(sw), 1); c.fillStyle = "#c94c08"; c.beginPath(); c.roundRect(-34, -52 - tl * 0.4, 68, 66 + tl * 0.4, 12); c.fill(); c.fillStyle = "#23272e"; c.beginPath(); c.roundRect(-26, -46 - tl * 0.4, 52, 50, 8); c.fill(); c.fillStyle = "#3f7fd0"; c.beginPath(); c.roundRect(-14, -34, 28, 34, 8); c.fill(); c.fillStyle = "#f1c6a0"; c.beginPath(); c.arc(0, -46 - s.pitch * 6, 10, 0, 7); c.fill();
  c.fillStyle = "#8a4b2a"; c.fillRect(-38, 10, 76, 12); c.strokeStyle = s.belt > 0.05 ? "#ffd23f" : "#7a838d"; c.lineWidth = 4 + s.belt * 4; c.beginPath(); c.moveTo(-26, -4 + s.belt * 6); c.lineTo(26, -4 + s.belt * 6); c.stroke(); if (s.poke > 0.1) { c.fillStyle = "#e879f9"; c.beginPath(); c.arc(0, -18, 7 + s.poke * 7, 0, 7); c.fill(); } c.restore();
  if (s.feet > 0.02) { c.strokeStyle = "#8bd450"; c.lineWidth = 2; for (let i = 1; i < 4; i++) { c.globalAlpha = s.feet * (1 - i * 0.22); c.beginPath(); c.arc(W / 2, H - 12, 12 + i * 11 + T * 40 % 11, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); } c.globalAlpha = 1; }
  const spit = (k, n2, col, vx, vy, x0, y0, size) => { for (let i = 0; i < n2 * dt * 60; i++) if (Math.random() < s[k]) sim.drops.push({ x: x0 + (Math.random() - 0.5) * 30, y: y0 + (Math.random() - 0.5) * 12, vx: vx + (Math.random() - 0.5) * 60, vy: vy + (Math.random() - 0.5) * 40, life: 1, col, size }); }; if (n.on) { spit("mist", 2, "#9cc4ff", 0, 60, W * 0.3, 24, 1.6); spit("air", 3, "#d9fbff", -260, 0, W - 60, H * 0.62, 2); spit("scent", 0.6, "#c0ca33", 0, -30, W * 0.72, H - 34, 3); spit("rain", 2, "#5c9dff", -20, 280, Math.random() * W, 0, 1.4); spit("snow", 1, "#fff", 0, 50, Math.random() * W, 0, 2); spit("hail", 1.5, "#cfe0ea", 0, 330, Math.random() * W, 0, 2.4); spit("fog", 0.8, "#aab6c4", 30, -8, Math.random() * W, H - 24, 9); }
  sim.drops = sim.drops.filter(p => (p.life -= dt * 0.9) > 0).slice(-420); for (const p of sim.drops) { p.x += p.vx * dt; p.y += p.vy * dt; c.globalAlpha = p.life * (p.size > 5 ? 0.18 : 0.7); c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, p.size, 0, 7); c.fill(); } c.globalAlpha = 1;
  const deg = o => Math.round(s[o] * OUTS[o].full) + "°"; label("Tilt " + deg("pitch") + "   Lean " + deg("roll") + "   Swivel " + deg("yaw"), W / 2, H - 6, true, "#9aa7b6");
}

// ---- the board ----
const rows = {}, bd = o => (set.board[o] ||= {}), dots = {};
function tune(o) {
  const b = bd(o), O = OUTS[o], g = (k, d) => () => (b[k] ?? d) * 100, p = (k, q = 100) => v => { b[k] = v / q; paint(o); };
  sheet(O.name, h("div", { className: "minis" }, App.range("Strength", 0, 200, 5, g("gain", 1), p("gain"), pct), App.range(O.tilt ? "Never go past" : "Most it can ever do", 0, 100, 5, g("max", 1), p("max"), v => O.tilt ? Math.round(v / 100 * O.full) + "°" : pct(v)), App.range("Start early", 0, 200, 5, g("lead", 0), p("lead"), v => v ? (v / 100).toFixed(2) + "s" : "on time"), App.range("Smoothing", 0, 200, 5, g("smooth", 0), p("smooth"), v => v ? (v / 100).toFixed(2) + "s" : "instant"), App.range("Randomness", 0, 100, 5, g("rand", 0), p("rand"), pct)),
    h("p", { className: "muted", textContent: "This applies to every ride on this device. It only changes what you feel, not the picture." }), h("div", { className: "row" }, h("button", { className: "go", textContent: "Test it", onclick: () => App.preview(o, R.makeClip({ len: 2.5, pat: OUTS[o].sudden ? "heartbeat" : "spike", str: 1 })) }), h("button", { textContent: "Reset", onclick: () => { set.board[o] = {}; saveSet(); paint(o); tune(o); } })));
}
function paint(o) { const b = set.board[o] || {}, r = rows[o]; r.cb.checked = b.on !== false; r.g.value = (b.gain ?? 1) * 100; r.b.classList.toggle("on", Object.keys(b).some(k => k !== "on" && k !== "gain" && b[k] !== undefined && b[k] !== (k === "max" ? 1 : 0))); }
const list = h("div"); let grp = ""; for (const o of keys) {
  const O = OUTS[o]; if (O.group !== grp) list.append(h("p", { className: "muted", style: "margin-top:8px", textContent: grp = O.group })); const cb = h("input", { type: "checkbox", "aria-label": O.name + " on" }), g = h("input", { type: "range", min: 0, max: 200, step: 5, "aria-label": O.name + " strength" }), b = h("button", { className: "sm", textContent: "Tune", onclick: () => tune(o) }); rows[o] = { cb, g, b }; cb.onchange = () => { bd(o).on = cb.checked; saveSet(); }; g.oninput = () => { bd(o).gain = +g.value / 100; saveSet(); }; dots[o] = h("i"); const bar = h("div", { className: "bar" }, dots[o]); dots[o].style.background = O.color; list.append(h("div", { className: "brow" }, cb, h("div", {}, O.name, bar), g, b)); paint(o); }
const all = on => { for (const o of keys) { bd(o).on = on; paint(o); } saveSet(); };
$("boardCard").append(h("div", { className: "toggle" }, h("h2", { textContent: "Output board" }), h("div", { className: "row" }, h("button", { className: "sm", textContent: "All on", onclick: () => all(true) }), h("button", { className: "sm", textContent: "All off", onclick: () => all(false) }))), h("p", { className: "muted", textContent: "Every effect a ride can have. The slider is its strength. Tune sets its limit, early start, smoothing and randomness." }), h("details", {}, h("summary", { textContent: "Show all " + keys.length + " outputs" }), list));
let vT = 0; hooks.frame.push((dt, n) => { if (!cv.offsetParent) return; drawVirt(dt, n); if ((vT += dt) > 0.08) { vT = 0; for (const o of keys) { const v = n.seat[o]; if (OUTS[o].bi) { dots[o].style.left = (v < 0 ? 50 + v * 50 : 50) + "%"; dots[o].style.width = Math.abs(v) * 50 + "%"; } else dots[o].style.width = v * 100 + "%"; } } });

// ---- weather sounds ----
let noise = null, wet = null, wetF = null, wasBolt = 0;
function setup() { const a = App.ac; if (!a || noise) return; noise = a.createBuffer(1, a.sampleRate * 3, a.sampleRate); const q = noise.getChannelData(0); for (let i = 0; i < q.length; i++) q[i] = Math.random() * 2 - 1; const s = a.createBufferSource(); s.buffer = noise; s.loop = true; wetF = a.createBiquadFilter(); wetF.type = "highpass"; wetF.frequency.value = 1400; wet = a.createGain(); wet.gain.value = 0; s.connect(wetF).connect(wet).connect(App.out()); s.start(); }
App.out = () => { const a = App.ac; if (!App._out) { App._out = a.createGain(); App._out.connect(a.destination); } return App._out; };
function thunder(v) { const a = App.ac, at = a.currentTime + 0.35 + Math.random() * 1.6, s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = noise; s.loop = true; f.type = "lowpass"; f.frequency.setValueAtTime(420, at); f.frequency.exponentialRampToValueAtTime(60, at + 3.4); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(1.5 * v * App.loud(), at + 0.05); g.gain.setTargetAtTime(0.5 * v * App.loud(), at + 0.1, 0.2); g.gain.setTargetAtTime(0, at + 0.9, 0.8); s.connect(f).connect(g).connect(App.out()); s.start(at, Math.random() * 2); s.stop(at + 5); }
hooks.frame.push((dt, n) => { const go = set.sfx && n.on && App.playing, p = n.pic; if (go && !noise && (p.rain > 0.05 || p.hail > 0.05 || p.bolt > 0.3)) { App.ensureAudio(); setup(); } if (!noise) return; wet.gain.setTargetAtTime(go ? clamp(p.rain * 0.16 + p.hail * 0.22 + p.mist * 0.04, 0, 0.35) * App.loud() : 0, App.ac.currentTime, 0.12); if (go && p.bolt > 0.3 && wasBolt <= 0.3) thunder(p.bolt); wasBolt = p.bolt; });

// ---- real hardware: one short line of text, 25 times a second ----
let port = null, writer = null, ble = null, busy = false, sentAt = 0, last = ""; const enc = new TextEncoder(), stat = h("p", { className: "muted", textContent: "Nothing connected." });
const line = zero => keys.map(o => o + ":" + (zero || (o === "strobe" && live.noSharedFlash) ? 0 : (App.now.seat?.[o] || 0)).toFixed(2)).join(",") + (App.now.lightColor ? ",color:" + App.now.lightColor.slice(1) : "") + "\n";
async function send(zero) {
  if ((!writer && !ble) || busy) return; busy = true; const s = zero ? line(true) : App.now.on ? line() : line(true); try { if (zero || s !== last) { last = s; if (writer) await writer.write(enc.encode(s)); if (ble) { const b = enc.encode(s); for (let i = 0; i < b.length; i += 180) await ble.writeValueWithoutResponse(b.slice(i, i + 180)); } } } catch (_) { off("The device disconnected."); } busy = false;
}
function off(t) { try { writer?.releaseLock(); port?.close(); } catch (_) {} try { ble?.service.device.gatt.disconnect(); } catch (_) {} port = writer = ble = null; stat.textContent = t; }
hooks.frame.push(() => { const n = performance.now(); if ((writer || ble) && n - sentAt > (ble ? 80 : 40)) { sentAt = n; send(); } });
const usb = h("button", { textContent: "Connect by USB", onclick: async () => { if (!navigator.serial) return say("USB works in Chrome or Edge on a computer. On your phone, use Bluetooth."); try { port = await navigator.serial.requestPort(); await port.open({ baudRate: 115200 }); writer = port.writable.getWriter(); stat.textContent = "Connected by USB."; } catch (e) { if (e.name !== "NotFoundError") off("Couldn't open that device: " + e.message); } } });
const UART = "6e400001-b5a3-f393-e0a9-e50e24dcca9e", bt = h("button", { textContent: "Connect by Bluetooth", onclick: async () => { if (!navigator.bluetooth) return say("This browser has no Bluetooth. Use Chrome."); try { const d = await navigator.bluetooth.requestDevice({ filters: [{ services: [UART] }], optionalServices: [UART] }), g = await d.gatt.connect(), s = await g.getPrimaryService(UART); ble = await s.getCharacteristic("6e400002-b5a3-f393-e0a9-e50e24dcca9e"); d.addEventListener("gattserverdisconnected", () => { ble = null; stat.textContent = "Bluetooth device disconnected."; }); stat.textContent = "Connected to " + (d.name || "device") + "."; } catch (e) { if (e.name !== "NotFoundError") off("Couldn't connect: " + e.message); } } });
const SKETCH = `// Typhoon Ride Studio receiver for Arduino or ESP32 (USB, 115200).
// Each line looks like: pitch:0.33,roll:-0.10,shock:0.00,wind:0.80,...
// Tilts, swivel and heat run -1 to 1. Everything else runs 0 to 1.
// If nothing arrives for half a second, every output goes to zero.
struct Out { const char* name; int pin; };
Out outs[] = { {"wind", 5}, {"rumble", 6}, {"light", 9}, {"mist", 10} };   // change the pins to match your wiring
unsigned long heard = 0;
void allOff() { for (auto& o : outs) analogWrite(o.pin, 0); }
void setup() { Serial.begin(115200); for (auto& o : outs) pinMode(o.pin, OUTPUT); allOff(); }
void loop() {
  if (Serial.available()) {
    String s = "," + Serial.readStringUntil('\\n'); heard = millis();
    for (auto& o : outs) { int i = s.indexOf("," + String(o.name) + ":"); if (i >= 0) analogWrite(o.pin, constrain((int)(fabs(s.substring(i + strlen(o.name) + 2).toFloat()) * 255), 0, 255)); }
  }
  if (millis() - heard > 500) allOff();
}
`;
$("devCard").append(h("h2", { textContent: "Real devices" }), h("p", { className: "muted", textContent: "Sends every output to a control board you build, such as an Arduino or ESP32, that runs real fans, lights or motors. I couldn't test this with real hardware, so try it with nothing dangerous attached first." }), h("div", { className: "row" }, usb, bt, h("button", { textContent: "Disconnect", onclick: async () => { await send(true); off("Nothing connected."); } })), stat, h("div", { className: "row" }, h("button", { className: "sm", textContent: "Get starter code for the board", onclick: () => App.download(SKETCH, "ride_receiver.ino", "text/plain") })));
App.sendDevice = send; hooks.play.push(on => { if (!on) send(true); }); addEventListener("pagehide", () => send(true));
})();
