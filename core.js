// Ride engine: layers, clips, patterns and mixing. No screen code in here.
const RideCore = (() => {
  "use strict";
  const HZ = 50;          // how finely every effect is worked out (steps per second)
  const EPS = 1e-4;

  // Every effect a layer can drive. "full" is what 100% strength means.
  // sudden = short hits. shape = patterns mold what's under them instead of adding on top.
  const u = (name, group, color, o) => ({ name, group, color, bi: false, full: 100, unit: "%", start: 0.8, shape: true, ...o });
  const tilt = (name, full, color, start) => ({ name, group: "Seat movement", color, bi: true, tilt: true, full, unit: "°", start });
  const hit = (name, group, color) => u(name, group, color, { sudden: true, shape: false, start: 0.9 });
  const OUTS = {
    pitch: tilt("Tilt F/B", 60, "#ff6b1a", 20 / 60), roll: tilt("Lean L/R", 60, "#f5b83d", 20 / 60), yaw: tilt("Swivel", 180, "#c58bff", 45 / 180),
    drop: u("Seat drop", "Seat movement", "#ff9e80", { shape: false }),
    shock: hit("Shock", "Feel", "#ff5c74"), rumble: u("Rumble", "Feel", "#3ddc97"), feet: u("Foot shaker", "Feel", "#8bd450"), poke: hit("Back poke", "Feel", "#e879f9"), belt: u("Lap bar", "Feel", "#b8a07e"),
    wind: u("Wind", "Air and water", "#00d2ff"), fanL: u("Left fan", "Air and water", "#56b4e9"), fanR: u("Right fan", "Air and water", "#7fd1f5"), air: hit("Air blast", "Air and water", "#a5f3fc"), mist: u("Mist", "Air and water", "#6fa8ff"),
    heat: u("Warm / cold", "Air and water", "#ff8a5c", { bi: true, start: 0.6 }), scent: u("Scent", "Air and water", "#c0ca33"),
    strobe: { ...hit("Strobe", "Light and fog", "#f4f7ff"), start: 1 }, light: u("Room lights", "Light and fog", "#ffe066"), fog: u("Fog", "Light and fog", "#aab6c4"),
    bolt: hit("Lightning", "Weather", "#fff59d"), rain: u("Rain", "Weather", "#5c9dff"), snow: u("Snow", "Weather", "#e3f2fd"), hail: hit("Hail", "Weather", "#b3c7d6"), stars: { ...hit("Shooting stars", "Weather", "#ffd1f7") },
    cam: u("Cameras", "Picture", "#ff7ac6", { shape: false, start: 1, cam: true })
  };
  const CAMS = { free: "Orbit", chase: "Chase", side: "Side by side", front: "In front", top: "Top down", seat: "Front row", back: "Back row", faces: "Riders' faces", nose: "Nose of the car", wheel: "Wheel", under: "Under the track", drone: "Drone", heli: "Helicopter", ground: "Person in line", track: "Trackside" };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const frac = x => x - Math.floor(x);
  const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const bump = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));
  let idN = 0;
  const newId = p => p + Date.now().toString(36) + (idN++).toString(36) + Math.floor(Math.random() * 1296).toString(36);
  // Same seed + same step = same number, so a ride plays back identically every time.
  function hash(seed, i) {
    let h = (seed | 0) ^ Math.imul((i | 0) + 0x9e3779b9, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function noise(seed, x) { const i = Math.floor(x), f = smooth(x - i); return (hash(seed, i) * (1 - f) + hash(seed, i + 1) * f) * 2 - 1; }
  function keys(list, u) {
    if (u <= list[0][0]) return list[0][1];
    for (let i = 1; i < list.length; i++) if (u <= list[i][0]) {
      const [a, x] = list[i - 1], [b, y] = list[i];
      return x + (y - x) * smooth((u - a) / (b - a || 1));
    }
    return list[list.length - 1][1];
  }

  // Patterns: u = progress 0..1, t = seconds, p = { L: length, seed, bi: on a tilt layer? }
  // "mid" patterns swing around the middle; on tilt layers they go both ways.
  const curve = (name, list, mid) => ({ name, group: "Curves", len: 4, mid, f: u => keys(list, u) });
  const PATTERNS = {
    cam:     { name: "Camera", group: "", hidden: true, len: 4, f: () => 1 },
    steady:  { name: "Steady", group: "Curves", len: 3, f: () => 1 },
    ramp:    curve("Ramp Up", [[0, 0], [0.25, 0], [0.7, 1], [1, 1]]),
    ease:    curve("Ease Off", [[0, 1], [0.3, 1], [0.75, 0], [1, 0]]),
    spike:   curve("Spike", [[0, 0], [0.22, 0], [0.5, 1], [0.78, 0], [1, 0]]),
    float:   curve("Float", [[0, 1], [0.18, 1], [0.5, 0], [0.82, 1], [1, 1]]),
    rise:    curve("Rise and Dip", [[0, 0.5], [0.2, 1], [0.62, 0], [1, 0.5]], true),
    double:  curve("Double Peak", [[0, 0.5], [0.27, 1], [0.5, 0], [0.73, 1], [1, 0.5]], true),

    heartbeat: { name: "Heartbeat", group: "Rhythm", len: 6, f: (u, t) => { const x = frac(t * 1.15); return Math.min(1, bump(x, 0.1, 0.065) + 0.7 * bump(x, 0.38, 0.065)); } },
    stutter:   { name: "Stutter", group: "Rhythm", len: 2, f: (u, t) => frac(t * 7) < 0.5 ? 1 : 0 },
    step:      { name: "Stutter Step", group: "Rhythm", len: 4, f: (u, t) => [1, 0, 1, 1, 0, 1, 0, 0][Math.floor(t * 7) % 8] },
    alarm:     { name: "Alarm Clock", group: "Rhythm", len: 5, f: (u, t) => { const x = frac(t); return x < 0.56 && frac(x / 0.14) < 0.55 ? 1 : 0; } },
    wobble:    { name: "Dubstep Wobble", group: "Rhythm", len: 6, f: (u, t) => { const b = Math.floor(t * 2), r = [2, 4, 3, 8, 6, 2, 12, 4][b % 8]; return 0.5 - 0.5 * Math.cos(Math.PI * r * frac(t * 2)); } },
    chain:     { name: "Chain Lift", group: "Rhythm", len: 6, f: (u, t) => 0.22 + (frac(t * 5) < 0.28 ? 0.78 : 0) },
    train:     { name: "Train Tracks", group: "Rhythm", len: 6, f: (u, t) => { const x = frac(t * 1.5); return Math.min(1, bump(x, 0.1, 0.05) + 0.8 * bump(x, 0.28, 0.05)); } },
    gun:       { name: "Machine Gun", group: "Rhythm", len: 2, f: (u, t) => frac(t * 11) < 0.5 ? 1 : 0 },

    quake:   { name: "Earthquake", group: "Nature", len: 6, signed: true, f: (u, t, p) => { const e = keys([[0, 0], [0.15, 1], [0.6, 0.9], [1, 0]], u), n = noise(p.seed, t * 13); return e * (p.bi ? n : 0.35 + 0.65 * Math.abs(n)); } },
    bolt:    { name: "Lightning", group: "Nature", len: 2.5, f: (u, t, p) => { const c = Math.floor(t / 2.5), x = t - c * 2.5 - (c ? hash(p.seed, c) * 0.8 : 0); return x < 0 ? 0 : x < 0.07 ? 1 : x < 0.13 ? 0 : x < 0.18 ? 0.7 : x < 0.25 ? 0 : x < 0.5 ? 1 - (x - 0.25) * 3 : 0; } },
    tornado: { name: "Tornado", group: "Nature", len: 8, signed: true, f: (u, t, p) => { const e = keys([[0, 0.1], [0.6, 1], [0.8, 1], [1, 0]], u), s = Math.sin(Math.PI * 2 * (0.4 * t + 0.6 * t * u)); return e * (p.bi ? s : 0.6 + 0.25 * s + 0.15 * noise(p.seed, t * 9)); } },
    ocean:   { name: "Ocean Swell", group: "Nature", len: 12, signed: true, f: (u, t, p) => p.bi ? Math.sin(Math.PI * t / 2) : 0.5 - 0.5 * Math.cos(Math.PI * t / 2) },
    thunder: { name: "Rolling Thunder", group: "Nature", len: 5, f: (u, t, p) => { let v = 0; for (let i = 0; i < 8; i++) { const s = i * 0.9 + hash(p.seed, i) * 0.6, x = t - s; if (x > 0 && x < 3) v += (1 - i * 0.09) * Math.exp(-x * 1.8) * (0.55 + 0.45 * noise(p.seed + 5, t * 11)); } return Math.min(1, v) * (1 - smooth((u - 0.75) * 4)); } },

    build:   { name: "Buildup", group: "Suspense", len: 8, f: (u, t, p) => { const T = p.T || p.L; return (0.2 + 0.8 * u) * (frac(2 * t + 6 * t * t / Math.max(T, 0.1)) < 0.5 ? 1 : 0.15); } },
    dread:   { name: "Creeping Dread", group: "Suspense", len: 12, f: (u, t, p) => { const c = Math.floor(t / 1.7), jolt = hash(p.seed, c) > 0.72 - u * 0.35 ? bump(t - c * 1.7, 0.6, 0.07) : 0; return Math.min(1, (0.12 + 0.6 * u * u) * (0.65 + 0.35 * Math.sin(t * 2.4)) + jolt * (0.4 + 0.6 * u)); } },
    fake:    { name: "Fake-Out", group: "Suspense", len: 8, f: u => u < 0.52 ? 0.85 * smooth(u / 0.52) : u < 0.84 ? 0 : u < 0.9 ? 1 : 1 - (u - 0.9) * 8 },
    power:   { name: "Power Failure", group: "Suspense", len: 5, f: (u, t, p) => u > 0.82 ? 0 : hash(p.seed, Math.floor(t * 12)) < u * 0.9 ? 0.05 : 1 - u * 0.35 },
    breath:  { name: "Last Breath", group: "Suspense", len: 14, f: (u, t, p) => { if (u > 0.88) return 0; const x = frac(1.4 * t - 0.6 * t * t / Math.max(p.T || p.L, 0.1)); return (1 - u * 0.6) * Math.min(1, bump(x, 0.1, 0.065) + 0.7 * bump(x, 0.38, 0.065)); } }
  };

  // One tap adds several matching clips on several layers.
  const SCENES = {
    drop:   { name: "Big Drop", len: 11, note: "climb, hang, plunge", clips: [
      { out: "pitch", at: 0, len: 5, pat: "ramp", str: 25 / 60 }, { out: "rumble", at: 0, len: 5, pat: "chain", str: 0.45 },
      { out: "pitch", at: 5.9, len: 3.6, pat: "spike", str: 50 / 60, flip: true }, { out: "wind", at: 6, len: 4.5, pat: "spike", str: 1 },
      { out: "rumble", at: 6.8, len: 3, pat: "steady", str: 0.8, rand: 0.4 }, { out: "shock", at: 8.9, len: 0.2, pat: "steady", str: 1 }] },
    strike: { name: "Lightning Strike", len: 6, note: "flash, wait, thunder, gust", clips: [
      { out: "strobe", at: 0, len: 0.55, pat: "bolt", str: 1 }, { out: "shock", at: 0.9, len: 0.2, pat: "steady", str: 0.8 },
      { out: "rumble", at: 0.9, len: 4.5, pat: "thunder", str: 0.95 }, { out: "wind", at: 0.8, len: 4, pat: "ease", str: 0.7 }] },
    quake:  { name: "Big Quake", len: 7, note: "everything shakes", clips: [
      { out: "rumble", at: 0, len: 7, pat: "quake", str: 1 }, { out: "pitch", at: 0.3, len: 6, pat: "quake", str: 8 / 60 },
      { out: "roll", at: 0.3, len: 6, pat: "quake", str: 10 / 60 }, { out: "shock", at: 1.6, len: 0.2, pat: "steady", str: 0.9 }, { out: "shock", at: 3.4, len: 0.2, pat: "steady", str: 0.7 }] },
    twister:{ name: "Twister", len: 10, note: "spinning and howling", clips: [
      { out: "wind", at: 0, len: 10, pat: "tornado", str: 1 }, { out: "yaw", at: 0.5, len: 9, pat: "tornado", str: 0.6 },
      { out: "roll", at: 1, len: 8, pat: "tornado", str: 14 / 60 }, { out: "rumble", at: 1, len: 8.5, pat: "tornado", str: 0.7 }] },
    haunt:  { name: "Haunted Hallway", len: 14, note: "dread, blackout, heartbeat", clips: [
      { out: "rumble", at: 0, len: 6, pat: "dread", str: 0.8 }, { out: "strobe", at: 4.5, len: 2, pat: "power", str: 0.8 },
      { out: "shock", at: 6.5, len: 0.2, pat: "steady", str: 1 }, { out: "rumble", at: 7.2, len: 6.8, pat: "breath", str: 0.9 }] }
  };

  // ---------- clips and layers ----------
  // A clip shows a window onto its source: source time = s0 + local time * k.
  function makeClip(o) {
    const c = Object.assign({ id: newId("c"), start: 0, len: 2, s0: 0, k: 1, str: 1, pic: 1, seat: 1, route: "both", lead: 0,
      speed: 1, rand: 0, chop: 0, soft: 0, flip: false, mode: "mix", seed: Math.floor(Math.random() * 1e9) }, o);
    if (c.pat && c.pl == null) c.pl = c.len * c.k;
    return c;
  }
  const isWhole = c => c.pat && c.s0 < EPS && Math.abs(c.len * c.k - c.pl) < 0.01;
  function makeLayer(out, o) { return Object.assign({ id: newId("l"), out, name: OUTS[out].name, mute: false, solo: false, lock: false, fold: false, clips: [] }, o); }
  function newRide(o) { return Object.assign({ v: 2, name: "My ride", notes: "", duration: 30, layers: [], comments: [], music: null }, o); }

  // Recorded values live in a shared pool so copies and undo steps stay small.
  function addData(pool, values, hz, bi) {
    const id = newId("d");
    pool[id] = { hz, bi: !!bi, v: Array.from(values, x => Math.round(clamp(x, -1, 1) * 1000)) };
    return id;
  }
  const dataLen = d => d.v.length / d.hz;

  function rawAt(c, tl, bi, pool) {
    let ts = c.s0 + tl * c.k, v;
    if (c.rand) ts += c.rand * 0.12 * noise(c.seed + 77, tl * 3);
    if (c.data) {
      const d = pool[c.data]; if (!d) return 0;
      const x = clamp(ts * d.hz, 0, d.v.length - 1), i = Math.floor(x), j = Math.min(d.v.length - 1, i + 1);
      v = (d.v[i] + (d.v[j] - d.v[i]) * (x - i)) / 1000;
      if (d.bi && !bi) v = Math.abs(v);
    } else if (c.pat === "draw") {
      const p = c.pts, x = clamp(ts / c.pl, 0, 1) * (p.length - 1), i = Math.floor(x);
      v = p[i] + ((p[i + 1] ?? p[i]) - p[i]) * (x - i);
      if (c.mid) { v = v * 2 - 1; if (!bi) v = Math.abs(v); }
    } else {
      const P = PATTERNS[c.pat] || PATTERNS.steady; ts = clamp(ts, 0, c.pl);
      v = P.f(clamp(ts / c.pl, 0, 1), ts * c.speed, { L: c.pl, T: c.pl * c.speed, seed: c.seed, bi });
      if (P.mid && bi) v = v * 2 - 1;
    }
    if (c.rand) v *= 1 - c.rand * 0.75 * hash(c.seed + 13, Math.floor(tl * 8));
    if (c.flip) v = bi ? -v : 1 - v;
    if (c.chop) {
      const n = Math.floor(tl * c.chop);
      if (frac(tl * c.chop) >= 0.55 || (c.rand && hash(c.seed + 31, n) < c.rand * 0.45)) v = 0;
    }
    return v;
  }
  function boxBlur(a, r) {
    if (r < 1) return a;
    const n = a.length, o = new Float32Array(n); let s = 0;
    for (let i = -r; i < n; i++) {
      if (i + r < n) s += a[i + r];
      if (i - r - 1 >= 0) s -= a[i - r - 1];
      if (i >= 0) o[i] = s / (2 * r + 1);
    }
    return o;
  }
  // A pattern laid over an earlier piece in the same layer belongs to that piece: it follows the piece's
  // picture/ride switch and amounts. Returns pattern -> the pieces under it.
  function hostsOf(l) {
    const map = new Map(), pieces = [];
    for (const c of l.clips) {
      const under = c.pat ? pieces.filter(o => Math.min(o.start + o.len, c.start + c.len) - Math.max(o.start, c.start) > 0.03) : [];
      if (under.length) map.set(c, under); else pieces.push(c);
    }
    return map;
  }
  // side: "pic" = what you see, "seat" = what you feel
  const ZERO = new Float32Array(1);
  function compile(ride, pool, out, side) {
    const O = OUTS[out], n = Math.max(1, Math.ceil(ride.duration * HZ) + 1), buf = new Float32Array(n);
    if (!ride.layers.some(l => l.out === out && l.clips.length)) return ZERO;
    const solo = ride.layers.some(l => l.solo), tiltPic = (O.tilt || O.cam) && side === "pic", jobs = [];
    // On steady effects a pattern shapes what's under it. Sudden ones (shock, strobe) just add hits.
    const shapes = !!O.shape;
    for (const l of ride.layers) {
      if (l.out !== out || l.mute || (solo && !l.solo && !tiltPic)) continue;
      const hosts = hostsOf(l);
      for (const c of l.clips) {
        const add = (own, a, b) => { if (own.route === "both" || own.route === side) jobs.push({ c, a, b, amt: c.str * (side === "pic" ? own.pic : own.seat), lead: side === "seat" ? own.lead : 0, late: !!c.pat && c.mode === "mix" && shapes }); };
        const end = c.start + c.len, under = (hosts.get(c) || []).slice().sort((x, y) => x.start - y.start);
        let from = c.start;
        for (const o of under) {
          const a = Math.max(from, o.start), b = Math.min(end, o.start + o.len); if (b <= a) continue;
          if (a - from > 0.03) add(c, from, a);
          add(o, a, b); from = b;
        }
        if (!under.length || end - from > 0.03) add(c, from, end);
      }
    }
    for (const late of [false, true]) for (const j of jobs) {
      if (j.late !== late) continue;
      const { c, amt } = j, st = c.start - j.lead, i0 = Math.max(0, Math.round(st * HZ)), i1 = Math.min(n, Math.max(i0 + 1, Math.round((st + c.len) * HZ)));
      if (i1 <= i0) continue;
      const w0 = Math.round((j.a - j.lead) * HZ), w1 = Math.max(w0 + 1, Math.round((j.b - j.lead) * HZ)), first = j.a <= c.start + 0.001, last = j.b >= c.start + c.len - 0.001;
      const r = Math.round(c.soft * HZ / 2), pad = r * 2, m = i1 - i0;
      let tmp = new Float32Array(m + pad * 2);
      for (let i = 0; i < m; i++) tmp[i + pad] = rawAt(c, Math.max(0, (i + i0) / HZ - st), O.bi, pool);
      if (r) tmp = boxBlur(boxBlur(tmp, r), r);
      for (let i = 0; i < tmp.length; i++) {
        const at = i0 - pad + i; if (at < 0 || at >= n || (at < w0 && !first) || (at >= w1 && !last)) continue;
        const v = tmp[i] * amt, inside = i >= pad && i < pad + m;
        if (c.mode === "replace") { if (inside) buf[at] = v; }
        else if (O.bi) buf[at] += v;
        else if (late) { const b = clamp(buf[at], 0, 1); buf[at] = Math.max(clamp(v, 0, 1), inside ? b * (1 - 0.92 * Math.min(1, amt * 1.3) * (1 - clamp(tmp[i], 0, 1))) : b); }
        else { const a = clamp(buf[at], 0, 1), b = clamp(v, 0, 1); buf[at] = a + b - a * b; }
      }
    }
    // Tilts get slightly rounded corners so a cut never snaps the seat.
    const res = O.bi ? boxBlur(buf, Math.round(HZ * 0.1)) : buf;
    for (let i = 0; i < n; i++) res[i] = clamp(res[i], O.bi ? -1 : 0, 1);
    return res;
  }
  // How long a buzz should last (ms) so it ends when the effect drops away, and how strong it gets.
  function buzzSpan(arr, t, maxMs, rate) {
    const i = Math.max(0, Math.floor(t * HZ)), e = Math.min(arr.length, i + Math.ceil(maxMs / 1000 * rate * HZ)); let peak = arr[i] || 0;
    for (let j = i; j < e; j++) { if (arr[j] > peak) peak = arr[j]; else if (arr[j] < peak * 0.5) return { ms: (j - i) / HZ * 1000 / rate, peak, drops: true }; }
    return { ms: maxMs, peak, drops: false };
  }
  const at = (arr, t) => arr && arr.length ? arr[clamp(Math.floor(t * HZ + 1e-6), 0, arr.length - 1)] : 0;

  // ---------- editing ----------
  const findClip = (ride, id) => { for (const l of ride.layers) { const c = l.clips.find(c => c.id === id); if (c) return { l, c }; } return null; };
  function splitClip(l, c, x) {
    const d = x - c.start; if (d < 0.02 || d > c.len - 0.02) return null;
    const b = Object.assign({}, c, { id: newId("c"), start: x, len: c.len - d, s0: c.s0 + d * c.k });
    c.len = d; delete c.link; delete b.link;
    l.clips.splice(l.clips.indexOf(c) + 1, 0, b);
    return b;
  }
  function carve(l, a, b) {     // cut the layer at both edges, return the clips in between
    for (const x of [a, b]) for (const c of l.clips.slice()) if (c.start < x - 0.02 && c.start + c.len > x + 0.02) splitClip(l, c, x);
    return l.clips.filter(c => c.start >= a - 0.021 && c.start + c.len <= b + 0.021);
  }
  function clearRange(layers, a, b) { for (const l of layers) { const gone = new Set(carve(l, a, b)); l.clips = l.clips.filter(c => !gone.has(c)); } }
  function convert(c, from, to) {     // retune a clip that moves to a different kind of effect
    if (from === to || OUTS[from].bi === OUTS[to].bi) return c;
    if (OUTS[to].bi) { c.str = c.str * 15 / OUTS[to].full; c.soft = Math.max(c.soft, 0.3); }
    else { c.str = c.data ? 1.5 : Math.min(1, c.str * 2.5); }
    return c;
  }
  function pasteRange(ride, clip, t, only) {
    const made = [];
    for (const r of clip.rows) {
      let l = only || ride.layers.find(x => x.id === r.layer) || ride.layers.find(x => x.out === r.out && !x.lock);
      if (l && l.lock) continue;
      if (!l) { l = makeLayer(r.out); ride.layers.push(l); }
      for (const c of r.clips) { const o = convert({ ...c, id: newId("c"), start: t + c.start }, r.out, l.out); l.clips.push(o); made.push(o); }
    }
    grow(ride); return made;
  }
  function grow(ride) { for (const l of ride.layers) for (const c of l.clips) ride.duration = Math.max(ride.duration, c.start + c.len); }
  const LINKED = ["start", "len", "s0", "k", "pl", "pat", "pts", "mid", "data", "speed", "rand", "seed", "chop"];
  function syncLinks(ride, c) {
    if (!c.link) return [];
    const outs = [];
    for (const l of ride.layers) for (const o of l.clips) if (o !== c && o.link === c.link) { for (const k of LINKED) if (c[k] === undefined) delete o[k]; else o[k] = c[k]; outs.push(l.out); }
    return outs;
  }
  function vary(c, amount) {
    c.seed = Math.floor(Math.random() * 1e9);
    c.rand = clamp(0.15 + amount * 0.6, 0, 1);
    c.chop = amount > 0.25 ? Math.round(3 + amount * 6 + Math.random() * 3) : c.chop;
    c.str *= 1 - amount * 0.2 * Math.random();
  }

  // Cuts one long recorded bar into natural pieces: around each hit for sudden effects, at calm spots
  // or changes for steady ones. Silent stretches are left empty. What you feel stays the same.
  function breakClip(l, c, pool) {
    const n = Math.floor(c.len * HZ + 1e-6), at = l.clips.indexOf(c); if (!c.data || n < 10 || at < 0) return;
    const bi = OUTS[l.out].bi, sudden = OUTS[l.out].sudden, v = new Float32Array(n), sum = new Float64Array(n + 1), cuts = []; let top = 0.001;
    for (let i = 0; i < n; i++) { v[i] = Math.abs(rawAt(c, i / HZ, bi, pool)); top = Math.max(top, v[i]); }
    for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + v[i] / top;
    const avg = (a, b) => { a = Math.max(0, a); b = Math.min(n, b); return b > a ? (sum[b] - sum[a]) / (b - a) : 0; };
    if (sudden) {
      let s = -1, quiet = 0;
      for (let i = 0; i < n; i++) { if (v[i] > 0.015) { if (s < 0) s = Math.max(0, i - 1); quiet = 0; } else if (s >= 0 && ++quiet > 8) { cuts.push([s, i - quiet + 2]); s = -1; } }
      if (s >= 0) cuts.push([s, n]);
    } else {
      const min = Math.round(HZ * (bi ? 0.8 : 0.6)), max = HZ * (bi ? 5 : 3.5); let s = 0;
      while (n - s > max) {
        let best = s + min, score = -1e9;
        for (let i = s + min; i <= Math.min(s + max, n - min); i++) { const x = (bi ? -3 * avg(i - 2, i + 3) : 0) + Math.abs(avg(i, i + 14) - avg(i - 14, i)) * (bi ? 0.3 : 2) - (bi ? 0 : 0.5 * avg(i - 2, i + 3)) - Math.abs(i - s - max * 0.5) / max * 0.25; if (x > score) { score = x; best = i; } }
        cuts.push([s, best]); s = best;
      }
      cuts.push([s, n]);
    }
    const out = [];
    for (const [a, b] of cuts) {
      let m = 0; for (let i = a; i < Math.min(b, n); i++) m = Math.max(m, v[i]); if (m < 0.012) continue;
      const o = { ...c, id: newId("c"), start: c.start + a / HZ, len: (b >= n ? c.len : b / HZ) - a / HZ, s0: c.s0 + a / HZ * c.k }; delete o.link; out.push(o);
    }
    l.clips.splice(at, 1, ...out);
  }
  function toPieces(ride, pool, over = 0) { for (const l of ride.layers) for (const c of l.clips.slice()) if (c.data && c.len > over) breakClip(l, c, pool); ride.pieces = true; return ride; }

  // ---------- getting older rides and recordings into layers ----------
  function fromSamples(s, pool, base) {
    const dur = s.length ? Math.max(0.1, s[s.length - 1].t) : 1, n = Math.max(2, Math.round(dur * HZ) + 1), cols = {};
    const num = x => Number.isFinite(+x) ? +x : 0;
    for (const k of ["pitch", "roll", "yaw", "shock", "vib"]) cols[k] = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const t = i / HZ; while (j < s.length - 2 && s[j + 1].t <= t) j++;
      const a = s[j], b = s[j + 1] || a, f = clamp((t - a.t) / ((b.t - a.t) || 1), 0, 1);
      for (const k in cols) cols[k][i] = k === "shock" ? num(a[k]) : num(a[k]) + (num(b[k]) - num(a[k])) * f;
    }
    const ride = newRide({ ...base, duration: dur });
    const put = (out, arr, full) => {
      const v = arr.map(x => x / full); if (!v.some(x => Math.abs(x) > 0.004)) return;
      ride.layers.push(makeLayer(out, { clips: [makeClip({ len: dur, data: addData(pool, v, HZ, OUTS[out].bi) })] }));
    };
    put("pitch", cols.pitch, 60); put("roll", cols.roll, 60); put("yaw", cols.yaw, 180);
    put("shock", cols.shock, 3); put("rumble", cols.vib, 1); put("wind", cols.vib, 1); put("strobe", cols.shock, 3);
    return ride;
  }
  function pack(ride, pool) {
    const used = {}, keep = l => { for (const c of l.clips) if (c.data && pool[c.data]) used[c.data] = pool[c.data]; };
    ride.layers.forEach(keep); (ride.forks || []).forEach(f => f.alt.forEach(keep));
    return { ...ride, data: used };
  }
  function unpack(obj, pool) {
    if (!obj || typeof obj !== "object") throw new Error("That isn't a ride file.");
    const text = x => typeof x === "string" ? x : "";
    const comments = (Array.isArray(obj.comments) ? obj.comments : []).filter(c => c && Number.isFinite(c.t)).map(c => ({ t: Math.max(0, c.t), text: String(c.text ?? ""), type: /^(note|shock|vib|audio)$/.test(c.type) ? c.type : "note" }));
    const base = { name: text(obj.name) || "My ride", notes: text(obj.notes), comments };
    if (Array.isArray(obj.samples)) {
      const s = obj.samples.filter(x => x && Number.isFinite(x.t)); if (!s.length) throw new Error("That ride is empty.");
      return fromSamples(s, pool, base);
    }
    if (!Array.isArray(obj.layers) || !(obj.duration > 0)) throw new Error("That isn't a ride file.");
    for (const id in obj.data || {}) { const d = obj.data[id]; if (d && d.hz > 0 && Array.isArray(d.v) && d.v.length) pool[id] = { hz: d.hz, bi: !!d.bi, v: d.v.map(x => Number.isFinite(x) ? x : 0) }; }
    const ride = newRide({ ...base, duration: Math.min(obj.duration, 7200), pieces: !!obj.pieces, music: obj.music && typeof obj.music === "object" ? { name: text(obj.music.name), offset: +obj.music.offset || 0 } : null });
    if (ride.music && Array.isArray(obj.music.segs)) ride.music.segs = obj.music.segs.filter(s => s && s.start >= 0 && s.len > 0 && s.src >= 0).map(s => ({ id: newId("s"), start: s.start, len: s.len, src: s.src }));
    const readClips = (L, list) => {
      for (const c of Array.isArray(list) ? list : []) {
        const ok = c && c.len > 0 && c.start >= 0 && (c.data ? pool[c.data] : c.pat === "draw" ? Array.isArray(c.pts) && c.pts.length > 1 : PATTERNS[c.pat]);
        if (!ok) continue;
        const o = makeClip({}); for (const k in o) if (typeof c[k] === typeof o[k]) o[k] = c[k];
        o.id = newId("c"); if (c.data) o.data = c.data; else { o.pat = c.pat; o.pl = c.pl > 0 ? c.pl : c.len * o.k; if (c.pts) o.pts = c.pts.map(x => clamp(+x || 0, 0, 1)); if (c.mid) o.mid = true; }
        if (typeof c.link === "string") o.link = c.link; if (CAMS[c.cam]) o.cam = c.cam; if (/^#[0-9a-f]{6}$/i.test(c.color)) o.color = c.color;
        L.clips.push(o);
      }
      return L;
    };
    const ids = {};
    for (const l of obj.layers) { if (!l || !OUTS[l.out]) continue; const L = readClips(makeLayer(l.out, { name: text(l.name) || OUTS[l.out].name, mute: !!l.mute, solo: !!l.solo, lock: !!l.lock, fold: !!l.fold }), l.clips); ids[l.id] = L.id; ride.layers.push(L); }
    if (obj.video && typeof obj.video === "object") { ride.video = { name: text(obj.video.name), segs: (Array.isArray(obj.video.segs) ? obj.video.segs : []).filter(s => s && s.start >= 0 && s.len > 0 && s.src >= 0).map(s => ({ id: newId("s"), start: s.start, len: s.len, src: s.src })) }; if (/^[\w-]{11}$/.test(obj.video.yt)) ride.video.yt = obj.video.yt; }
    if (Array.isArray(obj.forks)) ride.forks = obj.forks.filter(f => f && f.b > f.a && f.a >= 0 && Array.isArray(f.alt)).map(f => ({ id: newId("f"), a: f.a, b: f.b, names: [text(f.names?.[0]) || "Left", text(f.names?.[1]) || "Right"], def: f.def ? 1 : 0, alt: f.alt.filter(r => r && OUTS[r.out]).map(r => ({ layer: ids[r.layer] || null, out: r.out, clips: readClips({ clips: [] }, r.clips).clips })) }));
    if (typeof obj.lib === "string") ride.lib = obj.lib; if (obj.editLock && typeof obj.editLock.hash === "string" && typeof obj.editLock.salt === "string") ride.editLock = { salt: obj.editLock.salt, hash: obj.editLock.hash };
    if (Array.isArray(obj.keep)) ride.keep = obj.keep.filter(k => k && k.b > k.a && k.a >= 0).map(k => ({ a: k.a, b: k.b }));
    if (obj.video?.len > 0 && ride.video) ride.video.len = +obj.video.len;
    if (obj.play && typeof obj.play === "object") ride.play = JSON.parse(JSON.stringify(obj.play));
    return ride;
  }

  // Columns of values (HZ per second, -1..1) straight into layers.
  function fromColumns(cols, dur, pool, base) {
    const ride = newRide({ ...base, duration: dur });
    for (const out in OUTS) { const v = cols[out]; if (!v || !v.some(x => Math.abs(x) > 0.012)) continue; ride.layers.push(makeLayer(out, { clips: [makeClip({ len: Math.min(dur, v.length / HZ), data: addData(pool, v, HZ, OUTS[out].bi) })] })); }
    return ride;
  }
  // A split in the track: between a and b the other side has its own set of pieces.
  function swapFork(ride, f) {
    const old = [];
    for (const l of ride.layers) { const mine = carve(l, f.a, f.b), gone = new Set(mine); if (mine.length) old.push({ layer: l.id, out: l.out, clips: mine }); l.clips = l.clips.filter(c => !gone.has(c)); }
    for (const r of f.alt) { let l = ride.layers.find(x => x.id === r.layer) || ride.layers.find(x => x.out === r.out); if (!l) { l = makeLayer(r.out); ride.layers.push(l); } l.clips.push(...r.clips); }
    f.alt = old; f.names.reverse(); f.flipped = !f.flipped;
  }
  function takeForks(ride, ids) { const r = JSON.parse(JSON.stringify(ride)); for (const f of r.forks || []) if (ids.has(f.id)) swapFork(r, f); return r; }

  // The track follows the tilt you SEE. Climbs slow the car down, drops speed it up.
  const RAIL_HZ = 20;
  function buildRail(pitch, roll, duration) {
    const n = Math.max(2, Math.ceil(duration * RAIL_HZ) + 1), dt = 1 / RAIL_HZ, pts = new Array(n);
    let x = 0, y = 0, z = 0, h = 0, v = 7;
    for (let i = 0; i < n; i++) {
      const t = i * dt, p = at(pitch, t) * Math.PI / 3, r = at(roll, t) * Math.PI / 3;
      pts[i] = { x, y, z, h, p, r };
      h += r * 1.6 * dt;
      v = clamp(v + (-Math.sin(p) * 14 - (v - 9) * 0.25) * dt, 3.5, 26);
      const ds = v * dt;
      x += Math.sin(h) * Math.cos(p) * ds; z += Math.cos(h) * Math.cos(p) * ds; y += Math.sin(p) * ds;
    }
    return pts;
  }
  function simulated(pool) {
    const s = [];
    for (let i = 0; i <= 30 * HZ; i++) {
      const t = i / HZ; let pitch = 0, roll = 0, shock = 0, vib;
      if (t < 5) { pitch = 18 * Math.min(1, t / 3); vib = 0.2 + 0.05 * Math.sin(t * 25); }
      else if (t < 7.2) { pitch = 2 * Math.cos(t * 2); vib = 0.04; }
      else if (t < 11.5) { pitch = -32 * Math.sin((t - 7.2) / 4.3 * Math.PI); roll = 18 * Math.sin((t - 7.2) * 2.1); vib = 0.65 + 0.3 * Math.abs(Math.sin(t * 32)); if (Math.abs(t - 9.2) < 0.12) shock = 2.4; }
      else if (t < 18) { pitch = 10 * Math.sin(t * 1.4); roll = 28 * Math.sin((t - 11.5) * 1.3); vib = 0.35 + 0.25 * Math.abs(Math.sin(t * 18)); }
      else if (t < 24) { pitch = -18 * Math.sin((t - 18) * 1.1); roll = -22 * Math.cos((t - 18) * 1.8); vib = 0.85; if (Math.abs(t - 20.4) < 0.12) shock = 2.8; if (Math.abs(t - 22.1) < 0.12) shock = 2.1; }
      else { const f = Math.max(0, 1 - (t - 24) / 6); pitch = -6 * f; roll = 5 * f * Math.sin(t * 3); vib = 0.25 * f; }
      s.push({ t, pitch, roll, yaw: 0, shock, vib });
    }
    return fromSamples(s, pool, { name: "Simulated coaster", comments: [
      { t: 1, text: "Lift hill climb: steady rumble", type: "vib" }, { t: 5.4, text: "Crest stall: weightless moment", type: "note" },
      { t: 9.2, text: "Big dive: hard hit", type: "shock" }, { t: 14, text: "Banked canyon sweep", type: "note" }, { t: 20.4, text: "Rough rail: heavy shaking", type: "shock" }] });
  }
  // Music energy (0..1, 20 per second) into simple layers.
  function fromMusic(energy, off, rnd, pool, name) {
    const e = energy.slice(Math.floor(off * 20)), s = []; let slow = 0, avg = 0;
    e.forEach((v, i) => {
      const t = i / 20; slow += (v - slow) * 0.06; avg += (v - avg) * 0.02;
      const hit = v > 0.55 && v > slow * 1.35;
      s.push({ t, pitch: clamp((avg - slow) * 160 * rnd(), -45, 35), roll: Math.sin(t * 0.9) * slow * 34 * rnd(), yaw: 0, shock: hit ? 1.2 + v * 1.8 : 0, vib: v });
    });
    return s.length > 1 ? fromSamples(s, pool, { name }) : null;
  }

  return { HZ, RAIL_HZ, OUTS, CAMS, PATTERNS, hash, keys, smooth, boxBlur, fromColumns, swapFork, takeForks, SCENES, clamp, noise, newId, makeClip, makeLayer, newRide, addData, dataLen, rawAt, compile, at, isWhole, findClip,
    splitClip, clearRange, carve, convert, pasteRange, grow, breakClip, toPieces, syncLinks, vary, fromSamples, pack, unpack, buildRail, simulated, fromMusic, hostsOf, buzzSpan };
})();
if (typeof module !== "undefined") module.exports = RideCore;
