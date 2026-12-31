// Draws the ride: whole track, car, wind streaks and the little map.
const RideView = (() => {
  "use strict";
  const NEAR = 0.2, { cos, sin } = Math;
  const COL = { rail: "#00d2ff", rough: "#ff6b1a", tie: "#9fb3c8", car: "#ff6b1a" };

  function pose(rail, t) {        // smooth position between track points
    const x = Math.max(0, Math.min(rail.length - 1.001, t * RideCore.RAIL_HZ)), i = Math.floor(x), f = x - i, a = rail[i], b = rail[i + 1] || a, o = {};
    for (const k in a) o[k] = a[k] + (b[k] - a[k]) * f;
    return o;
  }
  function draw(ctx, w, h, S) {
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#12243a"); g.addColorStop(0.55, "#0a1019"); g.addColorStop(1, "#05070a");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    if (!S.rail.length) return;
    ctx.save();
    const k = S.shake * Math.min(w, h) * 0.022;
    ctx.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k);

    const cur = pose(S.rail, S.t), first = S.mode === "1st", cam = S.cam;
    const fov = first ? Math.max(w, h) * 0.62 : Math.min(w * 1.05, h * 1.25);
    const ry = cur.h + (first ? cam.yaw - 0.6 + S.yaw : cam.yaw);
    const rx = first ? S.pitch + (0.35 - cam.pitch) * 0.7 : -cam.pitch;
    const cy = cos(ry), sy = sin(ry), cx = cos(rx), sx = sin(rx), cr = first ? cos(S.roll) : 1, sr = first ? sin(S.roll) : 0;
    const up = first ? 1.25 : 0, back = first ? 0 : cam.dist;
    const view = (x, y, z) => {
      y -= up;
      const X = x * cy - z * sy, Z = x * sy + z * cy, Y = y * cx - Z * sx, D = y * sx + Z * cx + back;
      return [X * cr - Y * sr, X * sr + Y * cr, D];
    };
    const line = (path, a, b) => {      // trims lines at the camera instead of dropping them
      if (a[2] < NEAR && b[2] < NEAR) return;
      if (a[2] < NEAR || b[2] < NEAR) {
        const f = (NEAR - a[2]) / (b[2] - a[2]), m = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, NEAR];
        if (a[2] < NEAR) a = m; else b = m;
      }
      path.moveTo(w / 2 + a[0] * fov / a[2], h / 2 - a[1] * fov / a[2]);
      path.lineTo(w / 2 + b[0] * fov / b[2], h / 2 - b[1] * fov / b[2]);
    };

    const rails = {}, ties = [new Path2D(), new Path2D()], idx = S.t * RideCore.RAIL_HZ, n = S.rail.length;
    let prev = null;
    for (let i = 0; i < n;) {
      const p = S.rail[i], x = p.x - cur.x, y = p.y - cur.y - 0.35, z = p.z - cur.z;
      const c = cos(p.r) * 0.55, dy = -sin(p.r) * 0.55, rx2 = cos(p.h) * c, rz = -sin(p.h) * c;
      const L = view(x - rx2, y - dy, z - rz), R = view(x + rx2, y + dy, z + rz), d = Math.hypot(x, y, z);
      if (prev) {
        const b = d < 28 ? 0 : d < 80 ? 1 : 2, key = b + (S.rough(i / RideCore.RAIL_HZ) > 0.55 ? "r" : "s");
        const path = rails[key] || (rails[key] = new Path2D());
        line(path, prev[0], L); line(path, prev[1], R);
      }
      if (d < 80 && i % 4 === 0) line(ties[d < 28 ? 0 : 1], L, R);
      prev = [L, R];
      const far = Math.abs(i - idx), step = far < 400 ? 1 : far < 1600 ? 4 : 10;
      i = i === n - 1 ? n : Math.min(n - 1, i + step);
    }
    ctx.lineCap = "round";
    ties.forEach((p, b) => { ctx.globalAlpha = [0.4, 0.16][b]; ctx.strokeStyle = COL.tie; ctx.lineWidth = [2, 1][b]; ctx.stroke(p); });
    for (const b of [2, 1, 0]) for (const s of ["s", "r"]) if (rails[b + s]) {
      ctx.globalAlpha = [1, 0.55, 0.25][b]; ctx.lineWidth = [2.8, 1.8, 1.1][b]; ctx.strokeStyle = s === "r" ? COL.rough : COL.rail; ctx.stroke(rails[b + s]);
    }
    ctx.globalAlpha = 1;

    if (!first) {
      const cyw = cos(S.yaw), syw = sin(S.yaw), cR = cos(S.roll), sR = sin(S.roll), cP = cos(S.pitch), sP = sin(S.pitch), ch = cos(cur.h), sh = sin(cur.h);
      const car = (x, y, z) => {
        [x, z] = [x * cyw + z * syw, -x * syw + z * cyw];
        [x, y] = [x * cR + y * sR, -x * sR + y * cR];
        [y, z] = [y * cP + z * sP, z * cP - y * sP];
        return view(x * ch + z * sh, y, -x * sh + z * ch);
      };
      // floor, low nose at the front, tall seat back behind
      const v = [[-0.8, -0.2, -1.2], [0.8, -0.2, -1.2], [0.8, -0.2, 1.3], [-0.8, -0.2, 1.3], [-0.8, 1.15, -1.2], [0.8, 1.15, -1.2], [0.8, 0.3, 1.3], [-0.8, 0.3, 1.3], [-0.8, 0.4, -0.5], [0.8, 0.4, -0.5]].map(p => car(...p));
      const face = (ids, a) => { if (ids.some(i => v[i][2] < NEAR)) return; ctx.beginPath(); ids.forEach((i, n) => ctx[n ? "lineTo" : "moveTo"](w / 2 + v[i][0] * fov / v[i][2], h / 2 - v[i][1] * fov / v[i][2])); ctx.closePath(); ctx.globalAlpha = a; ctx.fillStyle = COL.car; ctx.fill(); };
      face([0, 1, 2, 3], 0.25); face([0, 1, 5, 4], 0.22); face([2, 3, 7, 6], 0.3);
      ctx.globalAlpha = 1; ctx.strokeStyle = COL.car; ctx.lineWidth = 2.6; ctx.lineJoin = "round";
      const p = new Path2D(); for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [0, 4], [1, 5], [2, 6], [3, 7], [6, 7], [4, 8], [5, 9], [8, 7], [9, 6], [8, 9]]) line(p, v[a], v[b]);
      ctx.stroke(p);
    } else {
      ctx.strokeStyle = "rgba(255,107,26,.75)"; ctx.lineWidth = Math.max(8, h * 0.028);
      ctx.beginPath(); ctx.moveTo(w * 0.14, h + 4); ctx.quadraticCurveTo(w * 0.5, h * 0.8, w * 0.86, h + 4); ctx.stroke();
    }
    if (S.wind > 0.05) {
      ctx.strokeStyle = "#dff6ff"; ctx.lineWidth = 1.2; ctx.globalAlpha = 0.12 + S.wind * 0.3; ctx.beginPath();
      for (let i = 0; i < S.wind * 34; i++) {
        const a = Math.random() * 6.283, r = 0.22 + Math.random() * 0.5, l = 0.04 + S.wind * 0.16 * Math.random(), m = Math.max(w, h);
        ctx.moveTo(w / 2 + cos(a) * r * m, h / 2 + sin(a) * r * m); ctx.lineTo(w / 2 + cos(a) * (r + l) * m, h / 2 + sin(a) * (r + l) * m);
      }
      ctx.stroke();
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }

  let mapCache = null;
  function map(ctx, w, h, S) {
    if (!mapCache || mapCache.rail !== S.rail || mapCache.ver !== S.ver) {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
      for (const p of S.rail) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); }
      const s = Math.min((w - 16) / Math.max(1, b - a), (h - 16) / Math.max(1, d - c)), ox = (w - (b - a) * s) / 2, oy = (h - (d - c) * s) / 2;
      const f = p => [ox + (p.x - a) * s, h - oy - (p.z - c) * s], paths = [new Path2D(), new Path2D()], step = Math.max(1, Math.floor(S.rail.length / 900));
      for (let i = step; i < S.rail.length; i += step) { const q = paths[S.rough(i / RideCore.RAIL_HZ) > 0.55 ? 1 : 0]; q.moveTo(...f(S.rail[i - step])); q.lineTo(...f(S.rail[i])); }
      mapCache = { rail: S.rail, ver: S.ver, paths, f };
    }
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.lineWidth = 1.6; ctx.strokeStyle = COL.rail; ctx.stroke(mapCache.paths[0]); ctx.strokeStyle = COL.rough; ctx.stroke(mapCache.paths[1]);
    const m = mapCache.f(pose(S.rail, S.t)); ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(m[0], m[1], 3.5, 0, 7); ctx.fill();
  }
  return { draw, map };
})();
