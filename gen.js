// Listens to a song (or anything with sound) and designs a ride from it. No screen code in here.
const RideGen = (() => {
  "use strict";
  const R = typeof RideCore !== "undefined" ? RideCore : require("./core.js"), HZ = R.HZ, clamp = R.clamp, blur = (a, s) => R.boxBlur(a, Math.round(s * HZ / 2));
  const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const top = (a, p) => { const b = Float32Array.from(a).sort(); return b[Math.floor((b.length - 1) * p)] || 0; };
  const norm = (a, p = 0.98) => { const m = Math.max(1e-6, top(a, p)); return a.map(x => clamp(x / m, 0, 1)); };

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1; for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const p = i + k, q = p + h, xr = re[q] * cr - im[q] * ci, xi = re[q] * ci + im[q] * cr; re[q] = re[p] - xr; im[q] = im[p] - xi; re[p] += xr; im[p] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
  }
  // Splits the sound into bass / mid / high, finds beats, hits, build-ups, drops and quiet parts.
  function analyze(chans, sr) {
    const f = Math.max(1, Math.floor(sr / 11025)), sd = sr / f, N = Math.floor(chans[0].length / f), n = Math.max(2, Math.floor(N / sd * HZ)), F = 512;
    const down = c => { const o = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let j = 0; j < f; j++) s += c[i * f + j]; o[i] = s / f; } return o; };
    const L = down(chans[0]), Q = chans[1] ? down(chans[1]) : null, col = () => new Float32Array(n), bass = col(), mid = col(), high = col(), flux = col(), bal = col();
    const re = new Float32Array(F), im = new Float32Array(F), win = Float32Array.from({ length: F }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / F)), hz = sd / F, b1 = Math.round(160 / hz), b2 = Math.round(1800 / hz); let prev = new Float32Array(F / 2);
    for (let i = 0; i < n; i++) {
      const at = Math.round(i * sd / HZ) - F / 2; let l = 0, r = 0;
      for (let j = 0; j < F; j++) { const k = at + j, a = k >= 0 && k < N ? L[k] : 0, b = Q && k >= 0 && k < N ? Q[k] : a; re[j] = (a + b) / 2 * win[j]; im[j] = 0; l += a * a; r += b * b; }
      fft(re, im); const now = new Float32Array(F / 2); let sb = 0, sm = 0, sh = 0, fl = 0;
      for (let k = 1; k < F / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; if (k <= b1) sb += p; else if (k <= b2) sm += p; else sh += p; now[k] = Math.log1p(Math.sqrt(p) * 4); fl += Math.max(0, now[k] - prev[k]); }
      prev = now; bass[i] = Math.sqrt(sb); mid[i] = Math.sqrt(sm); high[i] = Math.sqrt(sh); flux[i] = i ? fl : 0; bal[i] = l + r > 1e-7 ? (Math.sqrt(r) - Math.sqrt(l)) / (Math.sqrt(l) + Math.sqrt(r)) : 0;
    }
    const an = { n, dur: n / HZ, bass: norm(bass), mid: norm(mid), high: norm(high), flux: norm(flux, 0.99), bal: blur(bal, 0.6) };
    return finish(an);
  }
  function finish(an) {
    const n = an.n, e = an.e = new Float32Array(n); for (let i = 0; i < n; i++) e[i] = 0.45 * an.bass[i] + 0.35 * an.mid[i] + 0.2 * an.high[i];
    const slow = blur(blur(e, 1.6), 1.6), lo = top(slow, 0.04), hi = Math.max(lo + 0.06, top(slow, 0.97)); an.slow = slow.map(x => clamp((x - lo) / (hi - lo), 0, 1));
    // tempo: which spacing do the hits repeat at?
    let best = 0, lag = 25; const fl = an.flux; for (let g = 15; g <= 50; g++) { let s = 0; for (let i = g; i < n; i++) s += fl[i] * fl[i - g] + 0.5 * (i >= 2 * g ? fl[i] * fl[i - 2 * g] : 0); s *= Math.exp(-(((g - 25) / 18) ** 2)); if (s > best) { best = s; lag = g; } }
    let phase = 0, ps = -1; for (let p = 0; p < lag; p++) { let s = 0; for (let i = p; i < n; i += lag) s += fl[i] + an.bass[i] * 0.3; if (s > ps) { ps = s; phase = p; } }
    an.beat = lag / HZ; an.beats = []; for (let i = phase, step; i < n; i += lag) { let m = i, v = -1; for (let j = Math.max(0, i - 3); j <= Math.min(n - 1, i + 3); j++) if (fl[j] > v) { v = fl[j]; m = j; } an.beats.push(m / HZ); if (v > 0.35) i = m; }
    an.bpm = Math.round(60 / an.beat);
    const pre = new Float64Array(n + 1); for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + e[i]; const avg = (a, b) => { a = clamp(a, 0, n); b = clamp(b, 0, n); return b > a ? (pre[b] - pre[a]) / (b - a) : 0; };
    const jump = []; for (let i = 4 * HZ; i < n - 2 * HZ; i += 5) jump.push([avg(i, i + 3 * HZ) - avg(i - 3 * HZ, i), i / HZ]); jump.sort((a, b) => b[0] - a[0]);
    an.drops = []; for (const [s, t] of jump) { if (s < 0.09 || an.drops.length > an.dur / 18) break; if (an.drops.every(d => Math.abs(d.t - t) > 11)) an.drops.push({ t: near(an.beats, t, 0.35), s: clamp(s / 0.3, 0.35, 1) }); } an.drops.sort((a, b) => a.t - b.t);
    an.hits = []; for (let i = 2; i < n - 2; i++) if (fl[i] > 0.3 && fl[i] >= fl[i - 1] && fl[i] > fl[i + 1] && fl[i] >= fl[i - 2] && fl[i] >= fl[i + 2]) an.hits.push({ t: i / HZ, s: fl[i] * (0.6 + 0.4 * an.bass[i]) });
    return an;
  }
  const near = (list, t, max) => { let b = t, d = max; for (const x of list) if (Math.abs(x - t) < d) { d = Math.abs(x - t); b = x; } return b; };

  const T = (name, o) => ({ name, rough: 0.3, turny: 1, hilly: 1, shocky: 1, wind: 1, mist: 0, fog: 0.2, heat: 0, spin: 0, dark: 0.2, ...o });
  const TYPES = {
    wood: T("Wooden coaster", { rough: 0.6, shocky: 1.3, hilly: 1.1, place: "boardwalk" }), steel: T("Steel coaster", { rough: 0.15, turny: 1.3, hilly: 1.3, wind: 1.2, place: "park" }), mine: T("Mine train", { rough: 0.5, turny: 1.4, hilly: 0.8, fog: 0.4, dark: 0.7, place: "mine" }),
    river: T("River rapids", { rough: 0.35, turny: 0.8, hilly: 0.6, mist: 0.9, heat: -0.3, shocky: 0.7, place: "canyon" }), haunt: T("Haunted house", { rough: 0.2, hilly: 0.4, turny: 1.1, fog: 0.9, dark: 1, heat: -0.5, shocky: 0.8, spin: 0.4, place: "mansion" }),
    space: T("Spaceship", { rough: 0.25, turny: 1.4, spin: 1, wind: 0.4, heat: -0.2, place: "asteroids" }), dragon: T("Dragon flight", { rough: 0.2, turny: 1.3, hilly: 1.2, wind: 1.4, heat: 0.6, spin: 0.3, place: "dragon" })
  };
  const STORIES = { song: "Follow the song", calm: "Calm start", false: "False ending", finale: "Grand finale", never: "Never lets up" };
  const PINS = { drop: "Biggest drop", quiet: "Dead silence", spin: "Spin", hit: "Huge hit", storm: "Lightning storm" };
  const EXTRAS = { fake: "Fake-outs", stall: "Stalls and breakdowns", chase: "Light chases", blast: "Air blasts and pokes", twist: "Surprise spins", stutter: "Stutters before drops" };
  const DRIVERS = { bass: "Bass", mid: "Vocals and melody", high: "Cymbals and highs", flux: "Drums and hits", none: "Nothing" };
  const NEVER = { "strobe+fog": "Strobe during fog", "shock+poke": "Shock and back poke", "mist+heat": "Mist while warm", "strobe+bolt": "Strobe and lightning" }, ALWAYS = { "wind+drop": "Wind with every drop", "light+shock": "Lights flash with shocks", "rumble+bolt": "Thunder shakes the seat" };
  const DEF = { type: "steel", story: "song", obey: 70, create: 50, wild: 70, repeat: "bigger", real: true, budget: 0, rest: 0, surprises: 2, weather: 30, curve: null, pins: [], limits: {}, never: { "strobe+fog": true }, always: { "wind+drop": true, "rumble+bolt": true }, drive: { rumble: "bass", feet: "bass", shock: "flux", strobe: "flux", light: "mid", rain: "high" }, extras: { fake: 50, stall: 30, chase: 60, blast: 50, twist: 40, stutter: 50 }, off: {}, dna: 40 };

  function generate(an, opt, seed, pool, base) {
    const o = { ...DEF, ...opt, drive: { ...DEF.drive, ...opt.drive }, extras: { ...DEF.extras, ...opt.extras } }, K = TYPES[o.type] || TYPES.steel, rand = rng(seed), n = an.n, dur = an.dur, C = {}, creat = o.create / 50, wild = 0.35 + o.wild / 100 * 0.95, obey = o.obey / 100;
    for (const k in R.OUTS) C[k] = new Float32Array(n);
    const src = k => an[o.drive[k]] || new Float32Array(n), idx = t => clamp(Math.round(t * HZ), 0, n - 1), each = (a, b, f) => { const i0 = idx(a), i1 = idx(b); for (let i = i0; i < i1; i++) f(i, (i - i0) / Math.max(1, i1 - i0), (i - i0) / HZ); };
    const max = (out, i, v) => { if (v > C[out][i]) C[out][i] = v; }, pulse = (out, t, s, len = 0.14) => each(t, t + len, (i, u) => max(out, i, s * (1 - 0.5 * u)));
    // 1. how thrilling should each moment be?
    const th = new Float32Array(n); for (let i = 0; i < n; i++) {
      const u = i / n; let v = an.slow[i]; if (o.curve) { const c = o.curve, x = u * (c.length - 1), q = Math.floor(x); v = v * obey * 0.5 + (c[q] + ((c[q + 1] ?? c[q]) - c[q]) * (x - q)) * (1 - obey * 0.5); } else v = v * (0.45 + 0.55 * obey) + (0.5 + 0.35 * Math.sin(u * 19 + seed)) * (0.55 - 0.55 * obey);
      if (o.story === "calm") v *= clamp(u / 0.3, 0.2, 1); if (o.story === "finale") v *= u < 0.72 ? 0.7 : 1.35; if (o.story === "never") v = Math.max(v, 0.62); if (o.story === "false") v *= u > 0.8 && u < 0.8 + 3.5 / dur ? 0 : u >= 0.8 ? 1.3 : 1; th[i] = clamp(v, 0, 1); }
    // 2. pick the big drops
    let drops = an.drops.filter(d => rand() < 0.5 + obey * 0.6).map(d => ({ ...d })); const bar = an.beat * 4, want = Math.max(1, Math.round(dur / 32 * K.hilly));
    for (let q = 0; drops.length < want && q < 60; q++) { const t = near(an.beats, 6 + rand() * Math.max(1, dur - 12), an.beat); if (t < dur - 5 && drops.every(d => Math.abs(d.t - t) > 12) && th[idx(t + 1)] > rand() * 0.8) drops.push({ t, s: 0.4 + 0.5 * th[idx(t + 1)] }); }
    for (const p of o.pins) if (p.kind === "drop") { drops = drops.filter(d => Math.abs(d.t - p.t) > 9); drops.push({ t: p.t, s: 1.15 }); }
    drops.sort((a, b) => a.t - b.t); if (o.repeat === "bigger") drops.forEach((d, i) => d.s *= 0.75 + 0.45 * i / Math.max(1, drops.length - 1)); if (o.story === "finale" && drops.length) drops[drops.length - 1].s = 1.2;
    // 3. the track: rolling hills and turns, then climbs and plunges on top
    const ph = rand() * 6.28, w1 = 6.283 / Math.max(3.2, bar * 2), w2 = 6.283 / Math.max(5, bar * 4); const busy = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / HZ, m = th[i]; C.pitch[i] = Math.sin(t * w1 + ph) * (3 + 13 * m) * K.hilly / 60; C.roll[i] = ((Math.sin(t * w2 + ph) + 0.4 * Math.sin(t * w2 * 2.3 + ph * 2)) * (4 + 20 * m) * K.turny + an.bal[i] * 18 * obey) / 60; }
    let last = 0, high = 0; for (const d of drops) {
      const climb = clamp(4 + rand() * 5, 2.5, Math.max(2.5, d.t - last - 1.2)), a = d.t - climb - 0.7, len = 2 + 1.5 * d.s, ang = clamp((30 + 24 * d.s) * wild * (K.hilly * 0.4 + 0.6), 8, 60); let up = clamp(ang * len * 0.8 / climb, 8, 34); d.a = Math.max(0, a); d.len = len;
      let dn = ang; if (o.real) { high += Math.sin(up / 57.3) * climb * 8; const depth = Math.sin(ang / 57.3) * len * 9; if (high < depth) dn = ang * clamp(high / depth, 0.45, 1); high = Math.max(0, high - Math.sin(dn / 57.3) * len * 9); }
      const over = (i, v, k) => { C.pitch[i] = C.pitch[i] * (1 - k) + v / 60 * k; busy[i] = Math.max(busy[i], k); };
      each(d.a, d.t - 0.7, (i, u, s) => { const k = clamp(s / 0.8, 0, 1); over(i, up * R.smooth(u * 5), k); C.roll[i] *= 1 - 0.8 * k; const chain = (s * 5) % 1 < 0.28 ? 0.75 : 0.25; max("rumble", i, chain * (0.35 + 0.3 * K.rough)); });
      each(d.t - 0.7, d.t, (i, u) => { over(i, up * (1 - R.smooth(u)) - 4 * u, 1); C.rumble[i] *= 0.15; C.wind[i] = 0; });
      each(d.t, d.t + len, (i, u) => over(i, -dn * Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7, 1)); each(d.t + len, d.t + len + 1.1, (i, u) => over(i, 20 * wild * Math.sin(Math.PI * u), 1 - u * 0.4));
      each(d.a + climb * 0.6, d.t - 0.6, (i, u) => max("belt", i, u)); each(d.t, d.t + len + 0.4, (i, u) => max("belt", i, 0.9 * (1 - u * 0.5))); each(d.t - 0.1, d.t + 0.9, (i, u) => max("drop", i, Math.min(1, d.s) * Math.sin(Math.PI * Math.sqrt(u))));
      each(d.a, d.t - 0.4, (i, u) => max("fog", i, K.fog * u)); each(d.t + len * 0.7, d.t + len + 1.6, (i, u) => max("mist", i, K.mist * (1 - u))); each(d.t - 0.4, d.t + 1.4, (i, u) => max("scent", i, 0.7 * (1 - u)));
      if (o.always["wind+drop"]) each(d.t, d.t + len + 0.5, (i, u) => max("wind", i, clamp(0.55 + 0.5 * d.s, 0, 1) * Math.sin(Math.PI * Math.min(1, 0.15 + u)))); d.end = d.t + len + 1; last = d.end;
    }
    // 4. feel, air and light follow the parts of the music they're wired to
    let v = 7; const s1 = src("rumble"), s2 = src("feet"), s3 = src("light"), s4 = src("rain"); const wetA = o.weather / 100;
    for (let i = 0; i < n; i++) {
      const p = C.pitch[i] * Math.PI / 3; v = clamp(v + (-Math.sin(p) * 14 - (v - 9) * 0.25) / HZ, 3.5, 26); const m = th[i], rush = clamp((v - 7) / 15, 0, 1), climbing = busy[i] > 0.5 && p > 0.1;
      if (!climbing) max("rumble", i, clamp(K.rough * (0.25 + 0.6 * rush) + s1[i] * (0.25 + 0.75 * m) * (0.35 + 0.6 * obey), 0, 1)); C.feet[i] = clamp(s2[i] ** 1.6 * (0.3 + 0.7 * m) * 1.05, 0, 1);
      max("wind", i, clamp(rush * K.wind * 0.9 + an.high[i] * 0.2 * m, 0, 1)); const r = C.roll[i] * 1.6; C.fanL[i] = clamp(C.wind[i] * (0.55 + r), 0, 1); C.fanR[i] = clamp(C.wind[i] * (0.55 - r), 0, 1);
      C.light[i] = clamp((s3[i] * 0.75 + 0.2 * m) * (1 - 0.6 * K.dark * (1 - m)), 0, 1); max("fog", i, m < 0.22 ? K.fog * 1.1 * (1 - m * 3) : 0); max("mist", i, K.mist * 0.35 * m); C.heat[i] = K.heat * (0.35 + 0.65 * m); C.rain[i] = clamp((an.slow[i] * 0.6 + s4[i] * 0.5) * wetA * 1.5 - 0.25, 0, 1);
      if (K.spin) C.yaw[i] = Math.sin(i / HZ * w2 * 0.7 + ph) * K.spin * 0.16 * m;
    }
    C.rain = blur(C.rain, 1); C.light = blur(C.light, 0.08);
    // 5. shocks: the strongest hits win, up to the budget, spaced by the rest rule
    const gap = Math.max(0.16, o.rest || 0), auto = Math.round(dur / 2.2 * K.shocky * (0.4 + o.wild / 100)), count = o.budget || auto, spots = [], pool1 = an.hits.map(q => ({ t: q.t, s: q.s * (0.5 + 0.5 * th[idx(q.t)]) })); for (const d of drops) pool1.push({ t: d.t + d.len, s: 1.3 });
    for (const p of o.pins) if (p.kind === "hit") pool1.push({ t: p.t, s: 9 }); pool1.sort((a, b) => b.s - a.s); if (o.drive.shock !== "none") for (const q of pool1) { if (spots.length >= count) break; if (q.s > 0.22 && spots.every(z => Math.abs(z.t - q.t) >= gap)) spots.push(q); }
    for (const q of spots) { const s = clamp(q.s * 1.1 * wild, 0.35, 1); pulse("shock", q.t, s); if (o.always["light+shock"]) pulse("light", q.t, 1, 0.2); if (o.rest) each(q.t + 0.3, q.t + o.rest, i => { for (const k of ["rumble", "feet", "wind", "light"]) C[k][i] *= 0.3; }); }
    if (o.drive.strobe !== "none") for (const q of an.hits) if (q.s > 0.62 && th[idx(q.t)] > 0.62) pulse("strobe", q.t, clamp(q.s, 0.5, 1), 0.1);
    // 6. weather
    if (wetA > 0) { const storm = an.hits.filter(q => th[idx(q.t)] > 0.5).sort((a, b) => b.s - a.s), got = []; for (const q of storm) { if (got.length >= dur / 14 * wetA) break; if (got.every(g => Math.abs(g - q.t) > 4)) { got.push(q.t); bolt(q.t, 0.4 + rand() * 0.6); } } for (let t = 2; t < dur; t += 1.2 + rand() * 2.5) if (th[idx(t)] < 0.35 && rand() < 0.35 + wetA * 0.4) pulse("stars", t, 0.6 + 0.4 * rand(), 0.7); }
    function bolt(t, s) { pulse("bolt", t, s, 0.3); if (o.always["rumble+bolt"]) { const far = (1 - s) * 1.6; each(t + far, t + far + 2.4, (i, u) => max("rumble", i, s * Math.exp(-u * 3) * (0.6 + 0.4 * R.noise(seed, i * 0.25)))); } }
    // 7. creative extras, all scaled by the Creativity slider
    const amt = k => o.extras[k] / 100 * creat, near2 = drops.slice(); for (const d of near2) {
      if (rand() < amt("stutter")) each(d.t - 0.7 - bar, d.t - 0.7, (i, u, s) => { if ((s * 7) % 1 > 0.5) { C.rumble[i] *= 0.1; C.light[i] = 0; } });
      if (rand() < amt("fake") * 0.8) { each(d.t - 1.5, d.t - 0.05, i => { for (const k of ["rumble", "feet", "wind", "light", "fanL", "fanR", "shock"]) C[k][i] = 0; }); pulse("shock", d.t - 1.55, 0.6); pulse("poke", d.t - 0.25, 0.8); }
      if (rand() < amt("stall") * 0.5 && d.t - d.a > 4) { const a = d.a + (d.t - d.a) * 0.45; each(a, a + 1.8, (i, u, s) => { C.rumble[i] = 0; C.light[i] = R.hash(seed, Math.floor(s * 12)) > 0.5 ? 0.5 : 0; C.pitch[i] = C.pitch[idx(a)] - 3 / 60 * Math.sin(Math.PI * u); }); pulse("shock", a, 0.7); pulse("shock", a + 1.8, 0.8); }
    }
    const ch = amt("chase"); an.beats.forEach((b, q) => { const m = th[idx(b)]; if (rand() < ch && m > 0.4) pulse("light", b, 1, 0.12); if (rand() < amt("blast") * 0.25 && m > 0.55 && q % 2) pulse(rand() < 0.65 ? "air" : "poke", b, 0.7 + 0.3 * rand(), 0.16); });
    const spin = (t, len, a) => each(t, t + len, (i, u) => { C.yaw[i] = clamp(C.yaw[i] + a * Math.sin(Math.PI * u), -1, 1); });
    for (let q = 0; q < Math.round(amt("twist") * dur / 45); q++) spin(near(an.beats, 4 + rand() * (dur - 9), an.beat), 2 + rand() * 2.5, (rand() < 0.5 ? -1 : 1) * (0.2 + 0.4 * rand()) * wild);
    for (let q = 0; q < o.surprises; q++) { const t = 5 + rand() * Math.max(1, dur - 9), k = Math.floor(rand() * 4); if (k === 0) { pulse("poke", t, 1); pulse("shock", t, 1); } else if (k === 1) each(t, t + 1.4, i => { C.light[i] = 0; C.strobe[i] = 0; C.fog[i] = 0.8; }); else if (k === 2) spin(t, 1.6, 0.35); else { each(t, t + 0.8, (i, u) => { max("drop", i, Math.sin(Math.PI * u)); C.pitch[i] -= 0.3 * Math.sin(Math.PI * u); }); pulse("air", t, 1); } }
    for (const p of o.pins) { if (p.kind === "quiet") each(p.t - 0.1, p.t + 3, i => { for (const k in C) if (!R.OUTS[k].tilt) C[k][i] = 0; }); if (p.kind === "spin") spin(p.t, 3, 0.8); if (p.kind === "storm") { each(p.t, p.t + 8, (i, u) => max("rain", i, Math.sin(Math.PI * u))); for (const d of [0, 1.7, 4.1]) bolt(p.t + d, 0.9); } }
    // 8. something recorded or filmed can steer the motion
    const mo = opt.motion; if (mo) for (const k in mo.cols) { const a = mo.cols[k], w = clamp(mo.mix, 0, 1); for (let i = 0; i < n; i++) { const x = a[Math.min(a.length - 1, Math.floor(i * a.length / n))]; C[k][i] = R.OUTS[k].sudden ? Math.max(C[k][i] * (1 - w), x * (w > 0.05 ? 1 : 0)) : C[k][i] * (1 - w) + x * w * (mo.pump ? 0.45 + 0.8 * th[i] : 1); } }
    // 9. the rules get the last word
    for (const r in NEVER) if (o.never[r]) { const [a, b] = r.split("+"); for (let i = 0; i < n; i++) if (Math.abs(C[b][i]) > 0.15) C[a][i] = 0; }
    const lid = 0.3 + 0.7 * Math.min(1, o.wild / 70); for (const k in C) { const O = R.OUTS[k], m = Math.min(lid, (o.limits[k] ?? O.full) / O.full), gain = O.tilt || k === "heat" ? 1 : Math.min(1.1, 0.5 + 0.7 * wild); if (O.tilt) C[k] = blur(blur(C[k], 0.3), 0.3); for (let i = 0; i < n; i++) C[k][i] = clamp(C[k][i] * gain, O.bi ? -m : 0, m); if (o.off[k]) delete C[k]; }
    const ride = R.toPieces(R.fromColumns(C, dur, pool, base), pool), hue = rand();
    const paint = ride.layers.find(l => l.out === "light"); if (paint) for (const c of paint.clips) { const m = th[idx(c.start + c.len / 2)], sect = Math.floor(c.start / (bar * 4)); c.color = hsl((hue + sect * 0.17 + (m > 0.7 ? 0.5 : 0)) % 1, 0.9, 0.58); }
    for (const l of ride.layers) l.fold = ride.layers.length > 9 && !["pitch", "roll", "shock", "rumble", "wind", "light"].includes(l.out); if (!o.off.cam) ride.layers.push(direct(ride, th, drops, bar, rand)); ride.comments = drops.map((d, i) => ({ t: +d.t.toFixed(2), text: "Drop " + (i + 1), type: "shock" })); ride.drops = drops.map(d => +d.t.toFixed(2)); return ride;
  }
  // Auto director: cuts on the bar, with the right kind of shot for what's happening.
  function direct(ride, th, drops, bar, rand) {
    const l = R.makeLayer("cam"), dur = ride.duration; let t = 0, was = "";
    while (t < dur - 0.5) { const d = drops.find(d => t < d.t - 0.2 && t + bar * 2 > d.t - 0.2), inDrop = drops.some(d => t >= d.t - 0.3 && t < d.t + d.len), m = th[Math.min(th.length - 1, Math.floor(t * HZ))], opts = inDrop ? ["seat", "nose", "faces"] : m > 0.6 ? ["chase", "seat", "track", "wheel", "nose", "side"] : m > 0.3 ? ["drone", "chase", "side", "track", "under"] : ["heli", "drone", "ground", "front"]; let k = opts[Math.floor(rand() * opts.length)]; if (k === was) k = opts[(opts.indexOf(k) + 1) % opts.length]; was = k;
      let len = d ? d.t - 0.2 - t : inDrop ? 2.6 : bar * (m > 0.6 ? 2 : 4); len = Math.max(1, Math.min(len, 9, dur - t)); l.clips.push(R.makeClip({ start: t, len, pat: "cam", cam: k })); t += len; }
    return l;
  }
  function hsl(h, s, l) { const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); }; return "#" + f(0) + f(8) + f(4); }

  // Heights along a path (a drawing, a skyline, a real road) into a ride.
  function fromPath(hs, opt = {}, pool, base) {
    const m = hs.length, dur = opt.dur || 60, n = Math.round(dur * HZ), C = {}, steep = opt.steep || 42; for (const k of ["pitch", "roll", "rumble", "wind", "shock", "drop", "fanL", "fanR", "belt"]) C[k] = new Float32Array(n);
    let lo = Math.min(...hs), hi = Math.max(...hs); const H = blur(Float32Array.from({ length: n }, (_, i) => { const x = i / (n - 1) * (m - 1), q = Math.floor(x); return (hs[q] + ((hs[q + 1] ?? hs[q]) - hs[q]) * (x - q) - lo) / (hi - lo || 1); }), 0.7);
    const sl = new Float32Array(n); for (let i = 1; i < n; i++) sl[i] = (H[i] - H[i - 1]) * HZ; const big = Math.max(1e-6, top(sl.map(Math.abs), 0.97)), bend = opt.turns; let v = 8;
    for (let i = 0; i < n; i++) { C.pitch[i] = clamp(sl[i] / big, -1, 1) * steep / 60; const p = C.pitch[i] * Math.PI / 3; v = clamp(v + (-Math.sin(p) * 14 - (v - 9) * 0.25) / HZ, 3.5, 26); const rush = clamp((v - 6) / 16, 0, 1); C.roll[i] = bend ? clamp(bend[Math.floor(i / n * bend.length)] || 0, -1, 1) * 0.55 : Math.sin(i / HZ * 0.55) * 0.18 * rush; C.wind[i] = rush; C.fanL[i] = clamp(rush * (0.55 + C.roll[i]), 0, 1); C.fanR[i] = clamp(rush * (0.55 - C.roll[i]), 0, 1); C.rumble[i] = p > 0.12 ? ((i / HZ * 5) % 1 < 0.28 ? 0.55 : 0.18) : 0.12 + 0.75 * rush; }
    C.roll = blur(C.roll, 0.8); for (let i = 8; i < n - 8; i++) { const a = C.pitch[i - 8], b = C.pitch[i + 8]; if (b - a > 0.32 && C.pitch[i - 1] < 0 && C.pitch[i] >= 0) for (let j = 0; j < 7; j++) C.shock[i + j] = clamp((b - a) * 1.1, 0.4, 1); if (a > 0.05 && b < -0.12 && C.pitch[i - 1] > 0 && C.pitch[i] <= 0) for (let j = 0; j < 40 && i + j < n; j++) C.drop[i + j] = Math.sin(Math.PI * j / 40) * clamp((a - b) * 1.6, 0.3, 1); }
    return R.toPieces(R.fromColumns(C, dur, pool, base), pool);
  }

  // "A haunted mine train that loses its brakes": looks for words it knows and builds scenes in that order.
  const WORDS = [[/\b(?:wood)/, { type: "wood" }], [/\b(?:steel|metal)/, { type: "steel" }], [/\b(?:mine|cave|tunnel)/, { type: "mine" }], [/\b(?:river|rapid|water|flume|splash)/, { type: "river" }], [/\b(?:haunt|ghost|scar|horror|creep|zombie)/, { type: "haunt" }], [/\b(?:space|star|alien|rocket|planet)/, { type: "space" }], [/\b(?:dragon|fly|flight)/, { type: "dragon" }]];
  const STEPS = [[/\b(?:brake|out of control|runaway|lose)/, "runaway"], [/\b(?:storm|lightning|thunder)/, "strike"], [/\b(?:tornado|twister|hurricane)/, "twister"], [/\b(?:earthquake|quake|collapse)/, "quake"], [/\b(?:stuck|stall|break ?down|power)/, "stall"], [/\b(?:haunt|ghost|creep|dark)/, "haunt"], [/\b(?:spin|swirl|whirl)/, "spin"], [/\b(?:calm|gentle|slow|peace|float)/, "calm"], [/\b(?:loop|flip)/, "loop"], [/\b(?:splash|water|rain)/, "splash"], [/\b(?:drop|fall|plunge|cliff|dive|steep)/, "drop"], [/\b(?:climb|hill|lift|mountain|peak)/, "climb"], [/\b(?:fast|speed|race)/, "fast"], [/\b(?:explo|crash|smash|boom)/, "crash"], [/\b(?:fire|lava|volcano|hot)/, "fire"], [/\b(?:snow|ice|cold|freez)/, "ice"]];
  function describe(text, pool) {
    const s = text.toLowerCase(), found = []; for (const [re, k] of STEPS) { const g = new RegExp(re.source, "g"); let m; while ((m = g.exec(s)) && found.length < 24) found.push([m.index, k]); } found.sort((a, b) => a[0] - b[0]);
    let list = found.map(f => f[1]).filter((k, i, a) => k !== a[i - 1]); if (!list.length) return null; if (list[0] !== "climb" && list[0] !== "calm") list.unshift("climb"); if (!/runaway|crash|drop/.test(list[list.length - 1])) list.push("drop");
    const sec = +(/(\d+)\s*(?:s\b|sec)/.exec(s) || [])[1] || (+(/(\d+)\s*min/.exec(s) || [])[1] || 0) * 60; const type = (WORDS.find(w => w[0].test(s)) || [0, { type: "steel" }])[1].type, L = {}, clips = [];
    const p = (out, at, len, pat, str, x) => clips.push([out, { start: at, len, pat, str, ...x }]), LEN = { climb: 7, calm: 7, drop: 6, runaway: 12, strike: 6, twister: 10, quake: 7, stall: 6, haunt: 14, spin: 6, loop: 5, splash: 5, fast: 8, crash: 3, fire: 7, ice: 7 }, f = sec ? clamp(sec / list.reduce((a, k) => a + LEN[k], 0), 0.5, 3) : 1; let t = 0;
    const scene = (k, l) => { const Q = R.SCENES[k]; for (const c of Q.clips) p(c.out, t + c.at * l / Q.len, c.len * l / Q.len, c.pat, c.str, { flip: !!c.flip, rand: c.rand || 0 }); };
    for (const k of list) { const l = LEN[k] * f; if (R.SCENES[k] && k !== "drop") scene(k, l);
      else if (k === "climb") { p("pitch", t, l, "float", 24 / 60); p("rumble", t, l, "chain", 0.5); p("fog", t, l, "ramp", 0.4); p("belt", t + l * 0.6, l * 0.4, "ramp", 0.9); } else if (k === "calm") { p("wind", t, l, "ocean", 0.3); p("roll", t, l, "ocean", 10 / 60); p("light", t, l, "steady", 0.4, { color: "#7ec8ff" }); p("stars", t + 1, l - 1, "bolt", 0.8); }
      else if (k === "drop") { p("pitch", t, l * 0.7, "spike", 52 / 60, { flip: true }); p("wind", t, l * 0.8, "spike", 1); p("drop", t + l * 0.15, 0.9, "spike", 1); p("rumble", t + 0.5, l * 0.6, "steady", 0.75, { rand: 0.3 }); p("shock", t + l * 0.62, 0.2, "steady", 1); p("pitch", t + l * 0.7, l * 0.3, "spike", 18 / 60); }
      else if (k === "runaway") { p("pitch", t, l, "quake", 0.3, { speed: 0.3 }); p("pitch", t, l, "steady", -16 / 60 * -1, { flip: true }); p("roll", t, l, "quake", 0.55, { speed: 0.35 }); p("rumble", t, l, "ramp", 1, { rand: 0.3 }); p("wind", t, l, "ramp", 1); p("shock", t + l * 0.3, l * 0.7, "gun", 0.9, { speed: 0.2, rand: 0.5 }); p("strobe", t + l * 0.6, l * 0.4, "stutter", 0.8, { rand: 0.4 }); p("light", t, l, "alarm", 1, { color: "#ff2a2a" }); }
      else if (k === "stall") { p("rumble", t, 0.6, "ease", 0.7); p("shock", t + 0.5, 0.2, "steady", 0.9); p("light", t, l, "power", 0.9, { color: "#ffd9a0" }); p("rumble", t + 2, l - 2, "breath", 0.8); p("fog", t + 1, l - 1, "ramp", 0.7); } else if (k === "spin") { p("yaw", t, l, "tornado", 0.8); p("roll", t, l, "ocean", 14 / 60, { speed: 2 }); p("wind", t, l, "tornado", 0.7); }
      else if (k === "loop") { p("pitch", t, l, "spike", 1); p("wind", t, l, "steady", 0.9); p("rumble", t, l, "steady", 0.6, { rand: 0.3 }); p("drop", t + l * 0.45, 0.8, "spike", 1); } else if (k === "splash") { p("pitch", t, l * 0.4, "spike", 30 / 60, { flip: true }); p("mist", t + l * 0.35, l * 0.6, "ease", 1); p("shock", t + l * 0.38, 0.2, "steady", 0.8); p("wind", t, l * 0.6, "spike", 0.7); p("rain", t, l, "spike", 0.7); }
      else if (k === "fast") { p("wind", t, l, "steady", 0.95); p("rumble", t, l, "train", 0.9, { speed: 2 }); p("roll", t, l, "ocean", 30 / 60, { speed: 1.6 }); p("light", t, l, "stutter", 0.8, { color: "#ffffff" }); } else if (k === "crash") { p("shock", t, 0.3, "steady", 1); p("shock", t + 0.7, 0.2, "steady", 0.8); p("rumble", t, l, "thunder", 1); p("strobe", t, 0.6, "bolt", 1); p("poke", t, 0.2, "steady", 1); p("air", t + 0.1, 0.3, "steady", 1); }
      else if (k === "fire") { p("heat", t, l, "rise", 1); p("heat", t, l, "steady", 0.7); p("light", t, l, "quake", 1, { color: "#ff5a1f" }); p("rumble", t, l, "quake", 0.7); p("scent", t, l, "ease", 0.7); } else if (k === "ice") { p("heat", t, l, "steady", 0.8, { flip: true }); p("snow", t, l, "rise", 0.9); p("wind", t, l, "ocean", 0.5); p("light", t, l, "steady", 0.5, { color: "#a8e4ff" }); }
      t += l; }
    const ride = R.newRide({ name: text.trim().slice(0, 48), duration: t, notes: text.trim(), pieces: true }); for (const [out, c] of clips) { (L[out] ||= (() => { const l = R.makeLayer(out); return l; })()).clips.push(R.makeClip({ ...c, len: Math.max(0.1, c.len), start: Math.max(0, c.start) })); } for (const k in R.OUTS) if (L[k]) ride.layers.push(L[k]); return { ride, type, steps: list };
  }
  return { analyze, finish, generate, direct, fromPath, describe, hsl, TYPES, STORIES, PINS, EXTRAS, DRIVERS, NEVER, ALWAYS, DEF, rng, norm };
})();
if (typeof module !== "undefined") module.exports = RideGen;
