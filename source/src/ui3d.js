/* FEM Sketch 3D: the ready-made floater. Turn it by touch, add supports and loads, solve, and see the deformed shape over the original.
   Needs FEM3 (core3d.js) and the page of the 2D app around it. It adds its own canvas and controls and leaves the 2D app as it is. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || typeof FEM3 === 'undefined') return;
  var PI = Math.PI, KEY = 'femsketch3d.v1', NMODES = 20, GEO = FEM3.GEO, MAXPIX = 760000, AZ0 = -0.62, EL0 = 0.44, YIELD = 355e6;
  function $(id) { return document.getElementById(id); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function trim(v, d) { return (+v.toFixed(d)).toString(); }
  function z3(v) { return Math.abs(v) < 5e-4 ? '0' : f3(v); }   // for the result tables: below half a thousandth of the unit is shown as 0
  function f3(v) { var a = Math.abs(v); if (a < 1e-9) return '0'; return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a >= 0.01 ? v.toFixed(3) : v.toExponential(1); }
  function grp(v) { return Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  var SUP = {
    pin: { name: 'Fixed (pin)', fix: [1, 1, 1, 0, 0, 0] },
    clamp: { name: 'Clamp', fix: [1, 1, 1, 1, 1, 1] },
    roller: { name: 'Roller', fix: [0, 0, 1, 0, 0, 0] },
    hold: { name: 'Sideways hold', fix: [1, 1, 0, 0, 0, 1] },
    water: { name: 'Water spring' }
  };
  var AX = ['X', 'Y', 'Z'], UNIT = { F: 'MN', M: 'MN·m', q: 'kN/m' }, KIND = { F: 'Force', M: 'Moment', q: 'Line load' };
  var TOWER = 'c0:6', THRUST = 2.5, ARM = 135;
  var CASES = {
    thrust: { name: 'Thrust, afloat', supports: [['c0:0', 'water'], ['c1:0', 'water'], ['c2:0', 'water'], ['c3:0', 'water'], ['c1:2', 'hold']],
      loads: [{ key: TOWER, kind: 'F', axis: 0, val: THRUST }, { key: TOWER, kind: 'M', axis: 1, val: Math.round(THRUST * ARM) }], gravity: false },
    blocks: { name: 'Dry, on keel blocks', supports: [['c1:0', 'roller'], ['c2:0', 'roller'], ['c3:0', 'roller'], ['c1:0', 'hold']], loads: [], gravity: true },
    empty: { name: 'No supports or loads', supports: [], loads: [], gravity: false }
  };
  var STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];
  var AMPS = [0.25, 0.5, 1, 2, 4];
  var RAMP = [[44, 123, 182], [0, 166, 202], [72, 190, 120], [245, 200, 70], [215, 25, 28]], LUT = new Uint8Array(768);
  (function () {
    for (var i = 0; i < 256; i++) { var x = i / 255 * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(x)), f = x - k; for (var c = 0; c < 3; c++) LUT[3 * i + c] = Math.round(RAMP[k][c] + (RAMP[k + 1][c] - RAMP[k][c]) * f); }
  })();
  function rampCss(t) { var i = Math.round(clamp(t, 0, 1) * 255); return 'rgb(' + LUT[3 * i] + ',' + LUT[3 * i + 1] + ',' + LUT[3 * i + 2] + ')'; }

  function defaults() {
    var s = { v: 1, open: false, opts: { tHull: 50, tStrut: 25, E: 200, G: 79.3, rho: 7850, struts: true, rigid: true }, supports: [], loads: [], dloads: [], gravity: false, az: AZ0, el: EL0, mesh: false };
    setCase(s, 'thrust'); return s;
  }
  function setCase(s, id) {
    var c = CASES[id];
    s.supports = c.supports.map(function (q) { return { key: q[0], type: q[1] }; });
    s.loads = c.loads.map(function (q) { return { key: q.key, kind: q.kind, axis: q.axis, val: q.val }; });
    s.dloads = []; s.gravity = c.gravity;
  }
  var S = defaults();
  var ui = { on: false, mode: 'view', sup: 'pin', kind: 'F', axis: 0, sign: 1, val: { F: 2.5, M: 100, q: 50 }, result: null, fit: null, elastic: false, scale: 1, anim: 1,
    modes: null, modeIx: 0, amp: 1, maxShown: 0, maxNode: -1, maxNodeDisp: 0, lastAdd: null };
  var cam = { az: S.az, el: S.el, s: 4, ox: 0, oy: 0, fitted: false, auto: true };
  var cv, ov, rctx, ctx, stage, cw = 0, ch = 0, rs = 1, os = 1, bw = 0, bh = 0, img = null, zb = null, idb = null, em = null, pal, brand0 = '', rx0 = 0, ry0 = 0, rx1 = -1, ry1 = -1;
  var M = null, SK = null, keyIx = Object.create(null), memIx = Object.create(null), nV = 0, W0 = null, W1 = null, D = null, T = null, X0 = null, Y0 = null, Z0 = null, X1 = null, Y1 = null, Z1 = null, XS = null, YS = null;
  var toastTimer = null, raf = 0, animT0 = 0, saveTimer = null, ptrs = {}, gest = null, paused = false, calm = false, busy = false, glyphCol = null;
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clock() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  /* a real material has G between E/3 and E/2 (Poisson's ratio 0.5 to 0) */
  function gOk(E, G) { return G >= E / 3 - 1e-9 && G <= E / 2 + 1e-9; }
  function gFor(E) { return +(E * 79.3 / 200).toFixed(2); }

  /* ---------- saved state ---------- */
  function save() { try { S.az = cam.az; S.el = cam.el; localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage may be off */ } }
  function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }
  function num(v, lo, hi, dflt) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : dflt; }
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!d || d.v !== 1) return;
      var o = d.opts || {}, df = S.opts;
      S.opts = { tHull: num(o.tHull, 5, 500, df.tHull), tStrut: num(o.tStrut, 3, 400, df.tStrut), E: num(o.E, 1, 1000, df.E), G: num(o.G, 0.3, 500, df.G), rho: num(o.rho, 100, 20000, df.rho), struts: o.struts !== false, rigid: o.rigid !== false };
      if (!gOk(S.opts.E, S.opts.G)) S.opts.G = gFor(S.opts.E);
      if (Array.isArray(d.supports)) S.supports = d.supports.filter(function (q) { return q && typeof q.key === 'string' && typeof q.type === 'string' && has(SUP, q.type) && (q.type !== 'water' || q.key.charAt(0) === 'c'); }).map(function (q) { return { key: q.type === 'water' ? q.key.split(':')[0] + ':0' : q.key, type: q.type }; });
      if (Array.isArray(d.loads)) S.loads = d.loads.filter(function (q) { return q && typeof q.key === 'string' && (q.kind === 'F' || q.kind === 'M') && q.axis >= 0 && q.axis <= 2 && isFinite(+q.val) && Math.abs(+q.val) <= 1e6; }).map(function (q) { return { key: q.key, kind: q.kind, axis: q.axis | 0, val: +q.val }; });
      if (Array.isArray(d.dloads)) S.dloads = d.dloads.filter(function (q) { return q && typeof q.member === 'string' && q.axis >= 0 && q.axis <= 2 && isFinite(+q.val) && Math.abs(+q.val) <= 1e6; }).map(function (q) { return { member: q.member, axis: q.axis | 0, val: +q.val }; });
      S.gravity = !!d.gravity; S.open = !!d.open; S.mesh = !!d.mesh; S.az = num(d.az, -1e3, 1e3, S.az); S.el = num(d.el, -1.5, 1.5, S.el);
      cam.az = S.az; cam.el = S.el;
    } catch (e) { /* start fresh */ }
  }

  /* ---------- the model and its drawing surface ---------- */
  var MODE_STRUT = 2;   // for vibration modes every strut piece is cut in this many, so that the struts' second bending shapes are right to about a part in a thousand
  function floaterOpts(nStrut) { var o = S.opts; return { tHull: o.tHull / 1000, tStrut: o.tStrut / 1000, E: o.E * 1e9, G: o.G * 1e9, rho: o.rho, struts: o.struts, rigid: o.rigid, nStrut: nStrut }; }
  function remodel() {
    var o = S.opts, i, n0 = S.supports.length + S.loads.length + S.dloads.length;
    M = FEM3.floater(floaterOpts());
    SK = FEM3.skin(M); keyIx = Object.create(null); memIx = Object.create(null);
    M.nodes.forEach(function (n, k) { keyIx[n.key] = k; });
    M.members.forEach(function (m) { memIx[m.key] = m.id; });
    S.supports = S.supports.filter(function (q) { return keyIx[q.key] !== undefined; });
    S.loads = S.loads.filter(function (q) { return keyIx[q.key] !== undefined; });
    S.dloads = S.dloads.filter(function (q) { return memIx[q.member] !== undefined; });
    nV = SK.V.length; W0 = new Float64Array(3 * nV); W1 = new Float64Array(3 * nV); T = new Float32Array(nV);
    X0 = new Float32Array(nV); Y0 = new Float32Array(nV); Z0 = new Float32Array(nV); X1 = new Float32Array(nV); Y1 = new Float32Array(nV); Z1 = new Float32Array(nV);
    for (i = 0; i < nV; i++) { W0[3 * i] = SK.V[i][0]; W0[3 * i + 1] = SK.V[i][1]; W0[3 * i + 2] = SK.V[i][2]; }
    SK.faces.forEach(function (f) {
      var z = 0; f.v.forEach(function (v) { z += SK.V[v][2]; }); z /= f.v.length; f.wet = z < -0.01;
      f.oid = f.kind === 'deck' ? 1000 : f.kind === 'keel' ? 1001 : f.kind === 'side' ? 1010 + f.member : f.kind === 'cap' ? 200 + 2 * f.member + (z > 0 ? 1 : 0) : 100 + f.member;
    });
    ui.result = null; ui.modes = null; D = null;
    return n0 - (S.supports.length + S.loads.length + S.dloads.length);
  }
  function applyCase() {
    M.supports = S.supports.map(function (q) {
      var n = keyIx[q.key];
      if (q.type === 'water') return { n: n, type: 'water', k: [0, 0, FEM3.waterSpring(+q.key.charAt(1)), 0, 0, 0] };
      return { n: n, type: q.type, fix: SUP[q.type].fix };
    });
    M.loads = S.loads.map(function (q) { var f = [0, 0, 0, 0, 0, 0]; f[(q.kind === 'M' ? 3 : 0) + q.axis] = q.val * 1e6; return { n: keyIx[q.key], f: f }; });
    M.dloads = S.dloads.map(function (q) { var w = [0, 0, 0]; w[q.axis] = q.val * 1e3; return { member: memIx[q.member], w: w }; });
    M.gravity = S.gravity ? 9.81 : 0;
  }
  /* supports or loads changed: the result goes, the vibration modes of the free hull stay */
  function changed() { ui.result = null; D = null; if (ui.mode === 'result' || ui.mode === 'modes') ui.mode = 'view'; save(); sync(); draw(); }

  /* ---------- camera ---------- */
  function basis() {
    var ca = Math.cos(cam.az), sa = Math.sin(cam.az), ce = Math.cos(cam.el), se = Math.sin(cam.el);
    return { r: [-sa, ca, 0], u: [-se * ca, -se * sa, ce], d: [ce * ca, ce * sa, se] };
  }
  function fitView() {
    if (!cw || !nV) return;
    var B = basis(), x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, i;
    for (i = 0; i < nV; i++) {
      var x = W0[3 * i] * B.r[0] + W0[3 * i + 1] * B.r[1], y = W0[3 * i] * B.u[0] + W0[3 * i + 1] * B.u[1] + W0[3 * i + 2] * B.u[2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    cam.s = Math.max(0.2, Math.min((cw - 40) / (x1 - x0), (ch - 64) / (y1 - y0)));
    cam.ox = cw / 2 - cam.s * (x0 + x1) / 2; cam.oy = ch / 2 + cam.s * (y0 + y1) / 2; cam.fitted = true; cam.auto = true;
  }
  function zoomAt(x, y, k) {
    var s = clamp(cam.s * k, 0.3, 400); k = s / cam.s; cam.s = s; cam.auto = false;
    cam.ox = x - (x - cam.ox) * k; cam.oy = y - (y - cam.oy) * k;
  }
  function project(W, B, X, Y, Z) {
    var s = cam.s * rs, ox = cam.ox * rs, oy = cam.oy * rs, r = B.r, u = B.u, d = B.d;
    for (var i = 0, j = 0; i < nV; i++, j += 3) {
      var x = W[j], y = W[j + 1], z = W[j + 2];
      X[i] = ox + s * (x * r[0] + y * r[1]); Y[i] = oy - s * (x * u[0] + y * u[1] + z * u[2]); Z[i] = x * d[0] + y * d[1] + z * d[2];
    }
  }

  /* ---------- drawing: a small depth-buffer renderer, then labels and symbols on top ---------- */
  function palette() {
    var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    pal = dark ? { dry: [168, 175, 188], wet: [58, 128, 212], ghost: [64, 72, 88], text: '#9aa3b2', strong: '#e6e8ec', accent: '#5b8dff', sup: '#2dd4bf', load: '#f87171', halo: '#0e1116', node: '#e6e8ec' }
      : { dry: [205, 210, 218], wet: [66, 142, 224], ghost: [208, 213, 221], text: '#6b7280', strong: '#111827', accent: '#2563eb', sup: '#0f766e', load: '#dc2626', halo: '#f6f7f9', node: '#ffffff' };
  }
  function tri(ax, ay, az, at, bx, by, bz, bt, cx, cy, cz, ct, r, g, b, a, id, useT, shade) {
    var area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!(area > 1e-9 || area < -1e-9)) return;
    var minx = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxx = Math.min(bw - 1, Math.ceil(Math.max(ax, bx, cx)));
    var miny = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxy = Math.min(bh - 1, Math.ceil(Math.max(ay, by, cy)));
    if (minx > maxx || miny > maxy) return;
    if (minx < rx0) rx0 = minx; if (maxx > rx1) rx1 = maxx; if (miny < ry0) ry0 = miny; if (maxy > ry1) ry1 = maxy;
    var inv = 1 / area, d0 = -(cy - by) * inv, d1 = -(ay - cy) * inv, d2 = -d0 - d1, data = img.data, px = minx + 0.5, E = -1e-5;
    for (var y = miny; y <= maxy; y++) {
      var py = y + 0.5, w0 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * inv, w1 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * inv, w2 = 1 - w0 - w1, o = y * bw + minx;
      for (var x = minx; x <= maxx; x++, o++, w0 += d0, w1 += d1, w2 += d2) {
        if (w0 < E || w1 < E || w2 < E) continue;
        var z = w0 * az + w1 * bz + w2 * cz;
        if (z <= zb[o]) continue;
        zb[o] = z; idb[o] = id;
        var q = o << 2;
        if (useT) { var t = w0 * at + w1 * bt + w2 * ct, k = 3 * (t <= 0 ? 0 : t >= 1 ? 255 : (t * 255) | 0); data[q] = LUT[k] * shade; data[q + 1] = LUT[k + 1] * shade; data[q + 2] = LUT[k + 2] * shade; }
        else { data[q] = r; data[q + 1] = g; data[q + 2] = b; }
        data[q + 3] = a;
      }
    }
  }
  /* style: 0 plain (blue under water, grey above), 1 ghost of the original shape, 2 coloured by movement */
  function raster(W, X, Y, Z, B, style) {
    var d = B.d, lx = 0.3 * B.r[0] + 0.6 * B.u[0] + 0.74 * d[0], ly = 0.3 * B.r[1] + 0.6 * B.u[1] + 0.74 * d[1], lz = 0.3 * B.r[2] + 0.6 * B.u[2] + 0.74 * d[2];
    var alpha = S.mesh ? (style === 1 ? 46 : 92) : 255, faces = SK.faces, i, q, n;
    for (i = 0; i < faces.length; i++) {
      var f = faces[i], v = f.v, nx = 0, ny = 0, nz = 0; n = v.length;
      for (q = 0; q < n; q++) { var a = 3 * v[q], b = 3 * v[(q + 1) % n]; nx += (W[a + 1] - W[b + 1]) * (W[a + 2] + W[b + 2]); ny += (W[a + 2] - W[b + 2]) * (W[a] + W[b]); nz += (W[a] - W[b]) * (W[a + 1] + W[b + 1]); }
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz); if (!(nl > 0)) continue;
      if (nx * d[0] + ny * d[1] + nz * d[2] <= 0) continue;
      var sh = 0.56 + 0.44 * Math.max(0, (nx * lx + ny * ly + nz * lz) / nl), c = style === 1 ? pal.ghost : f.wet ? pal.wet : pal.dry, v0 = v[0];
      if (style === 1) sh = 0.86 + 0.14 * sh;
      for (q = 1; q < n - 1; q++) { var v1 = v[q], v2 = v[q + 1]; tri(X[v0], Y[v0], Z[v0], T[v0], X[v1], Y[v1], Z[v1], T[v1], X[v2], Y[v2], Z[v2], T[v2], c[0] * sh, c[1] * sh, c[2] * sh, alpha, f.oid, style === 2, sh); }
    }
    var hw = Math.max(0.8 * rs, GEO.ds / 2 * cam.s * rs), L = SK.lines, cs = style === 1 ? pal.ghost : pal.dry;
    for (i = 0; i < L.length; i++) {
      var p = L[i].v[0], p2 = L[i].v[1], dx = X[p2] - X[p], dy = Y[p2] - Y[p], dl = Math.sqrt(dx * dx + dy * dy); if (!(dl > 1e-6)) continue;
      var ox = -dy / dl * hw, oy = dx / dl * hw, id = 300 + L[i].member, zo = 0.5;
      tri(X[p] + ox, Y[p] + oy, Z[p] + zo, T[p], X[p] - ox, Y[p] - oy, Z[p] + zo, T[p], X[p2] + ox, Y[p2] + oy, Z[p2] + zo, T[p2], cs[0] * 0.9, cs[1] * 0.9, cs[2] * 0.9, alpha, id, style === 2, 0.92);
      tri(X[p2] + ox, Y[p2] + oy, Z[p2] + zo, T[p2], X[p] - ox, Y[p] - oy, Z[p] + zo, T[p], X[p2] - ox, Y[p2] - oy, Z[p2] + zo, T[p2], cs[0] * 0.9, cs[1] * 0.9, cs[2] * 0.9, alpha, id, style === 2, 0.92);
    }
  }
  function outline(k) {
    var data = img.data, x, y, o, id, xa = Math.max(1, rx0), xb = Math.min(bw - 1, rx1 + 1), ya = Math.max(1, ry0), yb = Math.min(bh - 1, ry1 + 1);
    if (xa > xb || ya > yb) return;
    for (y = ya; y <= yb; y++) {
      o = y * bw + xa;
      for (x = xa; x <= xb; x++, o++) { id = idb[o]; if (id !== idb[o - 1]) em[id ? o : o - 1] = 1; if (id !== idb[o - bw]) em[id ? o : o - bw] = 1; }
    }
    for (y = ya - 1; y <= yb; y++) {
      o = y * bw + xa - 1;
      for (x = xa - 1; x <= xb; x++, o++) if (em[o]) { em[o] = 0; var q = o << 2; data[q] *= k; data[q + 1] *= k; data[q + 2] *= k; if (data[q + 3] < 200) data[q + 3] = 200; }
    }
  }
  function box0() { rx0 = bw; ry0 = bh; rx1 = -1; ry1 = -1; }
  function showing() { return (ui.mode === 'result' && ui.result && D) || (ui.mode === 'modes' && ui.modes && D); }
  function draw() { if (raf || !ui.on) return; if (window.requestAnimationFrame) raf = window.requestAnimationFrame(frame); else raf = setTimeout(frame, 16); }
  function drawNow() { if (raf) { if (window.cancelAnimationFrame) window.cancelAnimationFrame(raf); else clearTimeout(raf); raf = 0; } frame(clock()); }
  function frame(now) {
    raf = 0; if (!ui.on || !img) return;
    now = now || clock();
    var B = basis(), def = showing(), i, f = 1, more = false;
    if (def) {
      if (ui.mode === 'modes') { if (!calm) { f = Math.sin(2 * PI * (now - animT0) / 1700); more = true; } }
      else if (ui.anim < 1) { ui.anim = calm ? 1 : clamp((now - animT0) / 900, 0, 1); f = 1 - Math.pow(1 - ui.anim, 3); more = ui.anim < 1; }
    }
    img.data.fill(0); zb.fill(-Infinity); idb.fill(0); box0();
    project(W0, B, X0, Y0, Z0);
    if (def) {
      raster(W0, X0, Y0, Z0, B, 1); outline(0.8);
      zb.fill(-Infinity); idb.fill(0); box0();
      var k = f * (ui.mode === 'modes' ? ui.modes.size * 0.045 * ui.amp : ui.scale);
      for (i = 0; i < 3 * nV; i++) W1[i] = W0[i] + k * D[i];
      project(W1, B, X1, Y1, Z1);
      raster(W1, X1, Y1, Z1, B, 2); outline(0.55);
      XS = X1; YS = Y1;
    } else { raster(W0, X0, Y0, Z0, B, 0); outline(0.55); XS = X0; YS = Y0; }
    rctx.putImageData(img, 0, 0);
    /* labels and symbols go on their own canvas at the full sharpness of the screen */
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ov.width, ov.height);
    ctx.setTransform(os, 0, 0, os, 0, 0);
    glyphCol = def ? pal.strong : pal.sup;
    overlays(B, def);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (more && !paused) draw();
  }
  function sx(v) { return XS[v] / rs; }
  function sy(v) { return YS[v] / rs; }
  function font(px, bold) { ctx.font = (bold ? '600 ' : '') + px + 'px -apple-system, system-ui, "Segoe UI", Roboto, sans-serif'; }
  function label(txt, x, y, col, align) {
    font(12, true); ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = 3.5; ctx.strokeText(txt, x, y); ctx.fillStyle = col; ctx.fillText(txt, x, y);
  }
  function arrow(x0, y0, x1, y1, col, dbl, w) {
    var dx = x1 - x0, dy = y1 - y0, l = Math.sqrt(dx * dx + dy * dy); if (!(l > 0.5)) return; dx /= l; dy /= l;
    function head(x, y, sz) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * sz - dy * sz * 0.5, y - dy * sz + dx * sz * 0.5); ctx.lineTo(x - dx * sz + dy * sz * 0.5, y - dy * sz - dx * sz * 0.5); ctx.closePath(); ctx.fill(); }
    var hs = Math.min(10, l * 0.6);
    ctx.lineCap = 'round';
    ctx.strokeStyle = pal.halo; ctx.lineWidth = (w || 2.4) + 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w || 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1 - dx * hs * 0.6, y1 - dy * hs * 0.6); ctx.stroke();
    head(x1, y1, hs); if (dbl) head(x1 - dx * hs * 0.8, y1 - dy * hs * 0.8, hs);
  }
  function sdir(B, axis, sign) { var e = [0, 0, 0]; e[axis] = sign; return [e[0] * B.r[0] + e[1] * B.r[1] + e[2] * B.r[2], -(e[0] * B.u[0] + e[1] * B.u[1] + e[2] * B.u[2]), e[0] * B.d[0] + e[1] * B.d[1] + e[2] * B.d[2]]; }
  function glyph(type, x, y) {
    var c = glyphCol || pal.sup;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    function both(path, fill) { ctx.strokeStyle = pal.halo; ctx.lineWidth = 4.6; path(); ctx.stroke(); ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = 2.2; path(); if (fill) ctx.fill(); ctx.stroke(); }
    if (type === 'pin') both(function () { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 8, y + 13); ctx.lineTo(x + 8, y + 13); ctx.closePath(); }, true);
    else if (type === 'clamp') both(function () { ctx.beginPath(); ctx.rect(x - 7, y - 7, 14, 14); }, true);
    else if (type === 'roller') { both(function () { ctx.beginPath(); ctx.arc(x, y + 7, 6, 0, 2 * PI); }, false); both(function () { ctx.beginPath(); ctx.moveTo(x - 10, y + 16); ctx.lineTo(x + 10, y + 16); }, false); }
    else if (type === 'hold') both(function () { ctx.beginPath(); ctx.moveTo(x - 15, y); ctx.lineTo(x + 15, y); ctx.moveTo(x - 10, y - 5); ctx.lineTo(x - 15, y); ctx.lineTo(x - 10, y + 5); ctx.moveTo(x + 10, y - 5); ctx.lineTo(x + 15, y); ctx.lineTo(x + 10, y + 5); }, false);
    else if (type === 'water') both(function () { ctx.beginPath(); for (var k = 0; k < 2; k++) { var yy = y + 6 + 6 * k; ctx.moveTo(x - 11, yy); ctx.quadraticCurveTo(x - 7, yy - 5, x - 3.5, yy); ctx.quadraticCurveTo(x, yy + 5, x + 3.5, yy); ctx.quadraticCurveTo(x + 7, yy - 5, x + 11, yy); } }, false);
  }
  function overlays(B, def) {
    var i, modes = ui.mode === 'modes', pick = ui.mode === 'support' || ui.mode === 'load' || ui.mode === 'erase';
    /* the beam model: axes, rigid links, nodes */
    if (S.mesh || (ui.mode === 'load' && ui.kind === 'q')) {
      ctx.lineCap = 'round'; ctx.setLineDash([]);
      ctx.strokeStyle = pal.accent; ctx.lineWidth = S.mesh ? 2.2 : 3; ctx.globalAlpha = S.mesh ? 1 : 0.55;
      SK.axes.forEach(function (a) { ctx.beginPath(); ctx.moveTo(sx(a.v[0]), sy(a.v[0])); ctx.lineTo(sx(a.v[1]), sy(a.v[1])); ctx.lineTo(sx(a.v[2]), sy(a.v[2])); ctx.stroke(); });
      ctx.globalAlpha = 1;
      if (S.mesh) {
        ctx.strokeStyle = pal.text; ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
        SK.links.forEach(function (l) { ctx.beginPath(); ctx.moveTo(sx(l.v[0]), sy(l.v[0])); ctx.lineTo(sx(l.v[1]), sy(l.v[1])); ctx.stroke(); });
        ctx.setLineDash([]);
      }
    }
    if (S.mesh || (pick && !(ui.mode === 'load' && ui.kind === 'q'))) {
      ctx.fillStyle = pal.node; ctx.strokeStyle = S.mesh ? pal.accent : pal.text; ctx.lineWidth = 1.4;
      for (i = 0; i < SK.nodeV.length; i++) { ctx.beginPath(); ctx.arc(sx(SK.nodeV[i]), sy(SK.nodeV[i]), 3.2, 0, 2 * PI); ctx.fill(); ctx.stroke(); }
    }
    if (!modes) {
      /* supports */
      S.supports.forEach(function (q) { var v = SK.nodeV[keyIx[q.key]]; glyph(q.type, sx(v), sy(v)); });
      /* line loads */
      S.dloads.forEach(function (q) {
        var id = memIx[q.member], sd = sdir(B, q.axis, q.val < 0 ? -1 : 1), l = Math.hypot(sd[0], sd[1]), pts = [], mid;
        SK.axes.forEach(function (a) { if (a.member === id) { if (!pts.length) pts.push(a.v[0]); pts.push(a.v[1], a.v[2]); } });
        if (!pts.length) return; mid = pts[pts.length >> 1];
        if (l > 0.18) {
          var ux = sd[0] / l * 20, uy = sd[1] / l * 20;
          ctx.strokeStyle = pal.load; ctx.lineWidth = 1.6; ctx.beginPath(); pts.forEach(function (v, k) { if (k) ctx.lineTo(sx(v) - ux, sy(v) - uy); else ctx.moveTo(sx(v) - ux, sy(v) - uy); }); ctx.stroke();
          pts.forEach(function (v) { arrow(sx(v) - ux, sy(v) - uy, sx(v), sy(v), pal.load, false, 1.8); });
          label(f3(Math.abs(q.val)) + ' kN/m', sx(mid) - ux * 1.7, sy(mid) - uy * 1.7, pal.load);
        } else { pts.forEach(function (v) { ctx.fillStyle = pal.load; ctx.beginPath(); ctx.arc(sx(v), sy(v), 3, 0, 2 * PI); ctx.fill(); }); label(f3(Math.abs(q.val)) + ' kN/m ' + (q.val < 0 ? '−' : '+') + AX[q.axis], sx(mid), sy(mid) - 14, pal.load); }
      });
      /* point loads */
      S.loads.forEach(function (q) {
        var v = SK.nodeV[keyIx[q.key]], x = sx(v), y = sy(v), sd = sdir(B, q.axis, q.val < 0 ? -1 : 1), l = Math.hypot(sd[0], sd[1]), txt = f3(Math.abs(q.val)) + ' ' + UNIT[q.kind];
        if (l < 0.18) {
          ctx.strokeStyle = pal.halo; ctx.lineWidth = 4.6; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * PI); ctx.stroke();
          ctx.strokeStyle = pal.load; ctx.fillStyle = pal.load; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(x, y, 8, 0, 2 * PI); ctx.stroke();
          if (sd[2] > 0) { ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 2 * PI); ctx.fill(); } else { ctx.beginPath(); ctx.moveTo(x - 5, y - 5); ctx.lineTo(x + 5, y + 5); ctx.moveTo(x + 5, y - 5); ctx.lineTo(x - 5, y + 5); ctx.stroke(); }
          label(txt + ' ' + (q.val < 0 ? '−' : '+') + AX[q.axis], x, y - 18, pal.load); return;
        }
        var len = q.kind === 'M' ? 40 : 50, ux = sd[0] / l, uy = sd[1] / l;
        if (q.kind === 'M') { arrow(x, y, x + ux * len, y + uy * len, pal.load, true); label(txt, x + ux * (len + 8) + (ux < -0.3 ? -22 : ux > 0.3 ? 22 : 0), y + uy * (len + 10), pal.load); }
        else { arrow(x - ux * len, y - uy * len, x, y, pal.load, false); label(txt, x - ux * (len + 8) + (ux < -0.3 ? 20 : ux > 0.3 ? -20 : 0), y - uy * (len + 10), pal.load); }
      });
      if (S.gravity) { arrow(18, 14, 18, 36, pal.load, false, 2); label('Steel weight', 30, 25, pal.load, 'left'); }
    }
    /* axes in the corner */
    var cx = 30, cy = ch - 30, cols = ['#dc2626', '#16a34a', '#2563eb'];
    for (i = 0; i < 3; i++) { var a = sdir(B, i, 1); ctx.strokeStyle = cols[i]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + a[0] * 20, cy + a[1] * 20); ctx.stroke(); label(AX[i], cx + a[0] * 28, cy + a[1] * 28, cols[i]); }
    /* colour scale */
    if (def) {
      var w = 112, x0 = cw - w - 12, y0 = ch - 22, gr = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      for (i = 0; i <= 4; i++) gr.addColorStop(i / 4, rampCss(i / 4));
      ctx.fillStyle = gr; ctx.fillRect(x0, y0, w, 8);
      label('0', x0, y0 - 9, pal.text, 'left');
      label(modes ? fPk(ui.modes.list[ui.modeIx].peak) + ' /\u221akg' : f3(ui.maxShown * 1e3) + ' mm', x0 + w, y0 - 9, pal.text, 'right');   // for a mode: the largest movement of the shape at unit modal mass
    }
  }

  /* ---------- solving and results ---------- */
  function nice(v) { for (var i = STEPS.length - 1; i >= 0; i--) if (STEPS[i] <= v) return STEPS[i]; return STEPS[0]; }
  function modelSize() { return 2 * GEO.R + 2 * GEO.ro; }
  function setField(rescale) {
    var r = ui.result; if (!r) return;
    ui.fit = FEM3.rigidFit(M.nodes, r.U);
    var U = ui.elastic ? ui.fit.U : r.U, i, mx = 0, vx = 0, mn = 0, at = 0, bd = Infinity;
    D = FEM3.skinMotion(SK, U);
    for (i = 0; i < nV; i++) { var m = Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]); T[i] = m; if (m > mx) { mx = m; vx = i; } }
    for (i = 0; i < M.nodes.length; i++) {
      var q = Math.hypot(U[6 * i], U[6 * i + 1], U[6 * i + 2]), nd = M.nodes[i], d = Math.hypot(nd.x - SK.V[vx][0], nd.y - SK.V[vx][1], nd.z - SK.V[vx][2]);
      if (q > mn) mn = q; if (d < bd) { bd = d; at = i; }
    }
    if (mx > 0) for (i = 0; i < nV; i++) T[i] /= mx;
    ui.maxShown = mx; ui.maxNodeDisp = mn; ui.maxNode = at;
    var fu = ui.fit.U, me = 0; for (i = 0; i < M.nodes.length; i++) me = Math.max(me, Math.hypot(fu[6 * i], fu[6 * i + 1], fu[6 * i + 2]));
    ui.maxBend = me;
    if (rescale) ui.scale = mx > 0 ? nice(0.07 * modelSize() / mx) : 1;
  }
  function replay() { ui.anim = 0; animT0 = clock(); draw(); }
  function hasWater() { return S.supports.some(function (q) { return q.type === 'water'; }); }
  function eulerLen() { return S.opts.rigid ? GEO.R - GEO.rc - GEO.ro : GEO.R; }
  function eulerLoad() { var L = eulerLen(); return PI * PI * M.E * M.secs[3].Iy / (L * L); }
  /* signs that the answer is outside what a small-movement, elastic calculation can give */
  function warnings() {
    var r = ui.result, out = [], by = r.memberForces, worst = null;
    M.members.forEach(function (m) { var q = by[m.id]; if (q && q.sig > YIELD && (!worst || q.sig > by[worst.id].sig)) worst = m; });
    if (worst) out.push('The stress in ' + lower(worst.name) + ' reaches ' + grp(by[worst.id].sig / 1e6) + ' MPa, above the 355 MPa yield of ordinary structural steel. The elastic answer no longer holds there.');
    var st = M.members.filter(function (m) { return m.type === 'strut' && by[m.id] && -by[m.id].N > eulerLoad(); });
    if (st.length) out.push(st[0].name + ' carries more than its Euler buckling load, so it would buckle. This calculation does not show that.');
    if (ui.maxBend > modelSize() / 100 || Math.hypot(ui.fit.r[0], ui.fit.r[1], ui.fit.r[2]) > 0.17) out.push('These movements are large for a small-movement calculation. Take the numbers as rough.');
    return out;
  }
  function solve() {
    blurLoad();
    var r;
    try { applyCase(); r = FEM3.solve(M); }
    catch (err) { if (window.console) console.error(err); toast('The calculation stopped on an unexpected error. Nothing was changed.', 'warn', 6000); return false; }
    if (!r.ok) {
      var msg = r.msg;
      if (r.error === 'unstable' && hasWater()) msg = 'Water springs only hold it up. Add a Sideways hold on one point so it cannot drift or turn.';
      toast(msg, 'warn', 6000); return false;
    }
    ui.result = r;
    ui.elastic = hasWater();
    setField(true); ui.mode = 'result'; sync(); resizeSoon(); replay();
    var w = warnings(); if (w.length) toast(w[0] + ' See Details.', 'warn', 7000); else hideToast();
    return true;
  }
  function resizeSoon() { if (window.requestAnimationFrame) window.requestAnimationFrame(resize); else resize(); }
  function setMode(m) {
    if ((m === 'result' && !ui.result) || (m === 'modes' && !ui.modes)) m = 'view';
    if (m === 'modes') { ui.result = null; setModeShape(); }
    ui.mode = m; sync(); draw(); resizeSoon();
  }
  /* share of the motion (weighted by steel mass) that is in the thin struts: near 1 when only the struts swing */
  function strutShare(shape) {
    var w = new Float64Array(M.nodes.length), i, a = 0, b = 0;
    M.elems.forEach(function (el) { var p = M.nodes[el.a], q = M.nodes[el.b], m = M.secs[el.sec].A * Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) / 2; w[el.a] += m; w[el.b] += m; });
    for (i = 0; i < M.nodes.length; i++) { var e = w[i] * (shape[6 * i] * shape[6 * i] + shape[6 * i + 1] * shape[6 * i + 1] + shape[6 * i + 2] * shape[6 * i + 2]); if (M.nodes[i].key.charAt(0) === 's') a += e; b += e; }
    return b > 0 ? a / b : 0;
  }
  function runModes() {
    if (busy) return;
    busy = true; toast('Working out the vibration modes...', '', 20000);
    setTimeout(function () {
      var r;
      try {
        /* the same hull with finer struts; every node on screen is one of its nodes, and the shapes are read off at those */
        var nS0 = 0; M.members.forEach(function (m) { if (m.type === 'strut') nS0 = m.elems.length; });
        var Mf = nS0 ? FEM3.floater(floaterOpts(MODE_STRUT * nS0)) : M, fix = Object.create(null), from = [];
        Mf.nodes.forEach(function (n, k) { fix[n.key] = k; });
        M.nodes.forEach(function (n) { var m = Mf !== M && /^s(\d+):(\d+)$/.exec(n.key); from.push(fix[m ? 's' + m[1] + ':' + MODE_STRUT * m[2] : n.key]); });
        r = FEM3.modes({ nodes: Mf.nodes, elems: Mf.elems, secs: Mf.secs, E: Mf.E, G: Mf.G, rho: Mf.rho, supports: [] }, NMODES + 6);   // the six free-body motions come first
        var SKf = r.ok && Mf !== M ? FEM3.skin(Mf) : SK;
        if (r.ok) r.modes.forEach(function (q) {
          var sh = new Float64Array(6 * M.nodes.length), i, d;
          /* the largest movement anywhere on the hull surface, taken on the finer model the mode was worked out on (the shape arrives with its largest node movement set to 1) */
          var dm = FEM3.skinMotion(SKf, q.shape), mx = 0, nv = dm.length / 3;
          for (i = 0; i < nv; i++) { var mv = Math.hypot(dm[3 * i], dm[3 * i + 1], dm[3 * i + 2]); if (mv > mx) mx = mv; }
          q.skinMax = mx;
          for (i = 0; i < M.nodes.length; i++) for (d = 0; d < 6; d++) sh[6 * i + d] = q.shape[6 * from[i] + d];
          q.shape = sh;
        });
      }
      catch (err) { busy = false; if (window.console) console.error(err); toast('The calculation stopped on an unexpected error.', 'warn', 6000); return; }
      busy = false;
      if (!r.ok) { toast(r.msg, 'warn', 6000); return; }
      var list = r.modes.filter(function (q) { return !q.rigid; }).slice(0, NMODES);
      if (!list.length) { toast('No vibration mode was found.', 'warn'); return; }
      list.forEach(function (q) {
        q.local = strutShare(q.shape) > 0.5;
        /* the largest movement anywhere on the hull surface, for the shape at unit modal mass: what the color scale runs up to */
        q.peak = q.peak * q.skinMax; q.mm = q.peak > 0 ? 1 / (q.peak * q.peak) : 0;
      });
      ui.modes = { list: list, mass: r.mass, size: modelSize(), nRigid: r.modes.length - list.length }; ui.modeIx = 0; ui.amp = 1;
      hideToast(); if (ui.on) setMode('modes');
    }, 30);
  }
  function setModeShape() {
    var md = ui.modes.list[ui.modeIx], i, mx = 0;
    D = FEM3.skinMotion(SK, md.shape);
    for (i = 0; i < nV; i++) { var m = Math.hypot(D[3 * i], D[3 * i + 1], D[3 * i + 2]); T[i] = m; if (m > mx) mx = m; }
    if (mx > 0) for (i = 0; i < nV; i++) { T[i] /= mx; D[3 * i] /= mx; D[3 * i + 1] /= mx; D[3 * i + 2] /= mx; }
    animT0 = clock();
  }

  /* ---------- touch ---------- */
  function pos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function nPtr() { return Object.keys(ptrs).length; }
  function two() { var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])) }; }
  function blurLoad() { var a = document.activeElement; if (a && a.id === 'load3Val') a.blur(); }
  function anchor2() { var t = two(); gest = { kind: 'two', cx: t.cx, cy: t.cy, d: t.d, moved: true }; }
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button > 2) return;
    blurLoad();
    if (e.isPrimary && nPtr()) { ptrs = {}; gest = null; }   // a finger whose end never arrived must not turn the next touch into a pinch
    try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ }
    var p = pos(e); ptrs[e.pointerId] = p;
    if (nPtr() === 1) gest = { kind: (e.button === 2 || e.shiftKey) ? 'pan' : 'turn', btn: e.button || 0, x: p[0], y: p[1], x0: p[0], y0: p[1], t: Date.now(), moved: false };
    else anchor2();
    if (e.cancelable) e.preventDefault();
  }
  function onMove(e) {
    if (!(e.pointerId in ptrs) || !gest) return;
    var p = pos(e); ptrs[e.pointerId] = p;
    if (gest.kind === 'wait') return;
    if (gest.kind === 'two') {
      if (nPtr() < 2) return;
      var t = two(); cam.ox += t.cx - gest.cx; cam.oy += t.cy - gest.cy; zoomAt(t.cx, t.cy, t.d / gest.d); gest.cx = t.cx; gest.cy = t.cy; gest.d = t.d; draw(); return;
    }
    if (!gest.moved) { if (Math.hypot(p[0] - gest.x0, p[1] - gest.y0) < 8) return; gest.moved = true; gest.x = p[0]; gest.y = p[1]; return; }
    var dx = p[0] - gest.x, dy = p[1] - gest.y; gest.x = p[0]; gest.y = p[1];
    if (gest.kind === 'pan') { cam.ox += dx; cam.oy += dy; cam.auto = false; } else { cam.az -= dx * 0.009; cam.el = clamp(cam.el + dy * 0.009, -1.5, 1.5); }
    draw();
  }
  function onUp(e) {
    if (!(e.pointerId in ptrs)) return;
    delete ptrs[e.pointerId];
    var n = nPtr();
    if (gest && (gest.kind === 'turn' || gest.kind === 'pan') && !gest.moved && !gest.btn && n === 0 && e.type !== 'pointercancel' && Date.now() - gest.t < 800) tap(gest.x0, gest.y0);
    if (n === 0) { gest = null; saveSoon(); }
    else if (n === 1) gest = { kind: 'wait' };   // after a pinch the finger that stays down does nothing until it lifts too
    else anchor2();
  }
  function onWheel(e) { var p = pos(e); zoomAt(p[0], p[1], Math.exp(-clamp(e.deltaY, -200, 200) * 0.0022)); draw(); saveSoon(); if (e.cancelable) e.preventDefault(); }

  function nearNode(x, y, ok) {
    var best = -1, bd = 34 * 34;
    for (var i = 0; i < SK.nodeV.length; i++) { if (ok && !ok(i)) continue; var v = SK.nodeV[i], d = (sx(v) - x) * (sx(v) - x) + (sy(v) - y) * (sy(v) - y); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  function idMember(id) { return id >= 1010 ? id - 1010 : id >= 1000 ? -1 : id >= 300 ? id - 300 : id >= 200 ? (id - 200) >> 1 : id >= 100 ? id - 100 : -1; }
  function seenMember(x, y, ok) {
    if (!idb || showing()) return -1;
    var px = Math.round(x * rs), py = Math.round(y * rs), R = Math.round(14 * rs), best = -1, bd = Infinity, strut = -1, sd = Infinity, dx, dy;
    for (dy = -R; dy <= R; dy++) {
      var yy = py + dy; if (yy < 0 || yy >= bh) continue;
      for (dx = -R; dx <= R; dx++) {
        var xx = px + dx, d2 = dx * dx + dy * dy; if (xx < 0 || xx >= bw || d2 > R * R) continue;
        var id = idb[yy * bw + xx]; if (!id) continue;
        var m = idMember(id); if (m < 0 || (ok && !ok(m))) continue;
        if (id >= 300 && id < 1000) { if (d2 < sd) { sd = d2; strut = m; } } else if (d2 < bd) { bd = d2; best = m; }
      }
    }
    /* a strut is a thin line: it wins when the finger is on it or close to it */
    if (strut >= 0 && (bd > 0 || sd <= 49 * rs * rs)) return strut;
    return best;
  }
  function nearMember(x, y, ok) {
    var seen = seenMember(x, y, ok); if (seen >= 0) return seen;
    var best = -1, bd = 26 * 26;
    SK.axes.forEach(function (a) {
      if (ok && !ok(a.member)) return;
      for (var k = 0; k < 2; k++) {
        var x0 = sx(a.v[k]), y0 = sy(a.v[k]), x1 = sx(a.v[k + 1]), y1 = sy(a.v[k + 1]), dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy, t = l2 > 0 ? clamp(((x - x0) * dx + (y - y0) * dy) / l2, 0, 1) : 0, d = (x - x0 - t * dx) * (x - x0 - t * dx) + (y - y0 - t * dy) * (y - y0 - t * dy);
        if (d < bd) { bd = d; best = a.member; }
      }
    });
    return best;
  }
  function tap(x, y) {
    if (!XS) return;
    var n, m, key;
    if (ui.mode === 'support') {
      n = nearNode(x, y); if (n < 0) { toast('Tap one of the points on the model.'); return; }
      key = M.nodes[n].key;
      if (ui.sup === 'water') {
        if (key.charAt(0) !== 'c') { toast('A water spring goes on a column. Tap one of the four columns.', 'warn'); return; }
        key = key.split(':')[0] + ':0';   // the water pushes on the bottom of the column
      }
      var ix = -1, la = ui.lastAdd; S.supports.forEach(function (q, k) { if (q.key === key && q.type === ui.sup) ix = k; });
      if (ix >= 0) {
        if (la && la.key === key && la.type === ui.sup && Date.now() - la.t < 700) return;   // a double tap does not undo what the first tap did
        S.supports.splice(ix, 1); ui.lastAdd = null; toast(SUP[ui.sup].name + ' removed from ' + lower(M.nodes[keyIx[key]].name) + '.');
      } else { S.supports.push({ key: key, type: ui.sup }); ui.lastAdd = { key: key, type: ui.sup, t: Date.now() }; toast(SUP[ui.sup].name + ' on ' + lower(M.nodes[keyIx[key]].name) + (ui.sup === 'water' ? ', under the column.' : '.')); }
      changed(); return;
    }
    if (ui.mode === 'load') {
      var val = ui.val[ui.kind];
      if (!(val > 0)) { toast('Enter a load value first.', 'warn'); return; }
      if (ui.kind === 'q') {
        m = nearMember(x, y); if (m < 0) { toast('Tap a column, a pontoon or a strut.'); return; }
        var mk = M.members[m].key; S.dloads = S.dloads.filter(function (q) { return !(q.member === mk && q.axis === ui.axis); });
        S.dloads.push({ member: mk, axis: ui.axis, val: ui.sign * val });
        toast('Line load ' + f3(val) + ' kN/m along ' + (ui.sign < 0 ? '−' : '+') + AX[ui.axis] + ' on ' + lower(M.members[m].name) + '.');
      } else {
        n = nearNode(x, y); if (n < 0) { toast('Tap one of the points on the model.'); return; }
        key = M.nodes[n].key; S.loads = S.loads.filter(function (q) { return !(q.key === key && q.kind === ui.kind && q.axis === ui.axis); });
        S.loads.push({ key: key, kind: ui.kind, axis: ui.axis, val: ui.sign * val });
        toast(KIND[ui.kind] + ' ' + f3(val) + ' ' + UNIT[ui.kind] + (ui.kind === 'M' ? ' about ' : ' along ') + (ui.sign < 0 ? '−' : '+') + AX[ui.axis] + ' on ' + lower(M.nodes[n].name) + '.');
      }
      changed(); return;
    }
    if (ui.mode === 'erase') {
      n = nearNode(x, y, function (i) { var k = M.nodes[i].key; return S.loads.some(function (q) { return q.key === k; }) || S.supports.some(function (q) { return q.key === k; }); });
      if (n >= 0) {
        key = M.nodes[n].key;
        if (S.loads.some(function (q) { return q.key === key; })) { S.loads = S.loads.filter(function (q) { return q.key !== key; }); toast('Loads removed from ' + lower(M.nodes[n].name) + '.'); }
        else { S.supports = S.supports.filter(function (q) { return q.key !== key; }); toast('Supports removed from ' + lower(M.nodes[n].name) + '.'); }
        changed(); return;
      }
      m = nearMember(x, y, function (id) { return S.dloads.some(function (q) { return memIx[q.member] === id; }); });
      if (m >= 0) { S.dloads = S.dloads.filter(function (q) { return memIx[q.member] !== m; }); toast('Line load removed from ' + lower(M.members[m].name) + '.'); changed(); return; }
      toast('Tap a support or a load to remove it.'); return;
    }
    n = nearNode(x, y); if (n < 0) return;
    var nd = M.nodes[n], txt = nd.name + ' (x ' + trim(nd.x, 2) + ', y ' + trim(nd.y, 2) + ', z ' + trim(nd.z, 2) + ' m)';
    if (ui.mode === 'result' && ui.result) { var U = ui.elastic ? ui.fit.U : ui.result.U; txt += ': moves ' + f3(Math.hypot(U[6 * n], U[6 * n + 1], U[6 * n + 2]) * 1e3) + ' mm' + (ui.elastic ? ' from the rigid position' : ''); }
    toast(txt);
  }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  /* ---------- panels ---------- */
  function toast(msg, kind, ms) {
    var t = $('toast3'); if (!ui.on) return; t.textContent = msg; t.className = kind || ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(hideToast, ms || 3600);
  }
  function hideToast() { clearTimeout(toastTimer); var t = $('toast3'); if (t) t.hidden = true; }
  function sync() {
    each('#tools3 button[data-m3]', function (b) { b.classList.toggle('on', b.getAttribute('data-m3') === ui.mode); });
    $('b3Modes').classList.toggle('on', ui.mode === 'modes');
    ['View', 'Support', 'Load', 'Erase', 'Result', 'Modes'].forEach(function (n) { $('o3' + n).hidden = n.toLowerCase() !== ui.mode; });
    $('t3Mesh').classList.toggle('on', S.mesh);
    each('[data-s3]', function (b) { b.classList.toggle('on', b.getAttribute('data-s3') === ui.sup); });
    each('[data-k3]', function (b) { b.classList.toggle('on', b.getAttribute('data-k3') === ui.kind); });
    each('[data-d3]', function (b) { var d = b.getAttribute('data-d3'); b.classList.toggle('on', +d.charAt(0) === ui.axis && (d.charAt(1) === '-' ? -1 : 1) === ui.sign); });
    $('load3Unit').textContent = UNIT[ui.kind];
    var inp = $('load3Val'); if (document.activeElement !== inp) inp.value = ui.val[ui.kind] > 0 ? String(ui.val[ui.kind]) : '';
    $('t3Grav').classList.toggle('on', S.gravity);
    $('h3Load').textContent = ui.kind === 'q' ? 'Tap a member. The load is spread along it.' : ui.kind === 'M' ? 'Tap a point. The moment turns about the chosen axis.' : 'Tap a point on the model.';
    if (ui.result) {
      $('res3Max').textContent = ui.elastic ? 'Bending up to ' + f3(ui.maxShown * 1e3) + ' mm' : 'Largest movement ' + f3(ui.maxShown * 1e3) + ' mm';
      $('res3Scale').textContent = 'shown ×' + trim(ui.scale, 2); $('t3Elastic').classList.toggle('on', ui.elastic);
    }
    if (ui.modes) {
      var md = ui.modes.list[ui.modeIx];
      $('res3Mode').textContent = 'Mode ' + (ui.modeIx + 1) + ' of ' + ui.modes.list.length + ': ' + f3(md.f) + ' Hz'; $('res3Where').textContent = md.local ? 'struts only' : 'whole hull';
      $('res3Amp').textContent = 'swing ×' + trim(ui.amp, 2);
    }
  }
  function openSheet(id) { $('backdrop').hidden = false; $(id).hidden = false; $(id).scrollTop = 0; paused = true; }
  function closeSheets() { $('backdrop').hidden = true; $('model3').hidden = true; $('details3').hidden = true; if (paused) { paused = false; draw(); } }
  function massLine() {
    var m = FEM3.steelMass(M) / 1000;
    $('m3Mass').textContent = 'Steel mass with these values: ' + grp(m) + ' t. Published hull steel mass: 3,914 t.';
  }
  function syncSheet() {
    var o = S.opts; $('in3tH').value = o.tHull; $('in3tS').value = o.tStrut; $('in3E').value = o.E; $('in3G').value = o.G; $('in3Rho').value = o.rho;
    $('sw3Struts').checked = o.struts; $('sw3Rigid').checked = o.rigid; massLine();
  }
  function pct(a, b) { return Math.round(100 * a / b) + '%'; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function metres(v) { return Math.abs(v) < 1e-3 ? '0 m' : f3(Math.abs(v)) + ' m'; }
  function details() {
    var r = ui.result, fit = ui.fit, h = '', by = r.memberForces, nd = M.nodes[ui.maxNode];
    warnings().forEach(function (w) { h += '<p class="warn">' + w + '</p>'; });
    h += '<p>' + (ui.elastic ? 'Largest bending movement of the hull' : 'Largest movement') + '</p><div class="big">' + f3(ui.maxShown * 1e3) + ' mm</div>';
    h += '<p>on the hull surface near ' + lower(nd.name) + (ui.elastic ? ', measured from where that point would be if the hull had moved as one rigid body (the best fit over all points of the model)' : '') + '. On the beam axes the largest is ' + f3(ui.maxNodeDisp * 1e3) + ' mm. The picture shows it ×' + trim(ui.scale, 2) + ' larger than life.</p>';
    if (ui.elastic) {
      var tb = M.nodes[keyIx[TOWER]], cr = cross(fit.r, [tb.x - fit.c[0], tb.y - fit.c[1], tb.z - fit.c[2]]), mv = [fit.t[0] + cr[0], fit.t[1] + cr[1], fit.t[2] + cr[2]];
      var tilt = Math.hypot(fit.r[0], fit.r[1]) * 180 / PI;
      h += '<p>The float motion is taken out of the picture: as a whole the floater tilts ' + f3(tilt) + '°, and the tower base moves ' + metres(Math.hypot(mv[0], mv[1])) + ' sideways and ' + (Math.abs(mv[2]) < 1e-3 ? 'stays at its height' : metres(mv[2]) + (mv[2] < 0 ? ' down' : ' up')) + ' on these supports. Switch off Bending only to see it.</p>';
      if (hasWater()) h += '<p>Take the tilt as rough. The water springs give only the part of the stability that comes from the waterline area. On a real floater the weight sits above the centre of buoyancy, which lowers the stability, the leaning tower adds load, and the mooring holds back a little. So the real tilt is likely larger. The bending of the hull does not depend on this.</p>';
    }
    h += '<h3>Members</h3><table><tr><th>Member</th><th>Axial MN</th><th>Bending MN·m</th><th>Stress MPa</th></tr>';
    M.members.forEach(function (m) { var q = by[m.id]; h += '<tr><td>' + m.name + '</td><td>' + z3(q.N / 1e6) + '</td><td>' + z3(q.M / 1e6) + '</td><td>' + z3(q.sig / 1e6) + '</td></tr>'; });
    h += '</table><p>Axial: plus is tension. Bending is the largest moment along the member. Stress is the nominal beam stress from axial force and bending with the wall thickness in the model settings; it leaves out local plate bending, stiffeners and joint hot spots.</p>';
    var st = M.members.filter(function (m) { return m.type === 'strut' && by[m.id].N < 0; });
    if (st.length) {
      var pcr = eulerLoad();
      h += '<h3>Struts in compression</h3><p>' + st.map(function (m) { return m.name + ' carries ' + f3(-by[m.id].N / 1e6) + ' MN, ' + pct(-by[m.id].N, pcr) + ' of its Euler buckling load'; }).join('. ') + '. Euler load of one strut with pinned ends over ' + trim(eulerLen(), 1) + ' m: ' + f3(pcr / 1e6) + ' MN for the assumed ' + trim(S.opts.tStrut, 1) + ' mm wall.</p>';
    }
    h += '<h3>Support reactions</h3><table><tr><th>Support</th><th>X MN</th><th>Y MN</th><th>Z MN</th></tr>';
    function who(q) { return M.nodes[q.n].name + '<br><span style="color:var(--muted);font-size:12.5px">' + S.supports.filter(function (x) { return keyIx[x.key] === q.n; }).map(function (x) { return SUP[x.type].name; }).join(' + ') + '</span>'; }
    r.reactions.forEach(function (q) { h += '<tr><td>' + who(q) + '</td><td>' + z3(q.r[0] / 1e6) + '</td><td>' + z3(q.r[1] / 1e6) + '</td><td>' + z3(q.r[2] / 1e6) + '</td></tr>'; });
    h += '<tr><th>Sum of reactions</th><th>' + z3(r.sums.r[0] / 1e6) + '</th><th>' + z3(r.sums.r[1] / 1e6) + '</th><th>' + z3(r.sums.r[2] / 1e6) + '</th></tr>';
    h += '<tr><th>Sum of loads</th><th>' + z3(r.sums.f[0] / 1e6) + '</th><th>' + z3(r.sums.f[1] / 1e6) + '</th><th>' + z3(r.sums.f[2] / 1e6) + '</th></tr></table>';
    var mom = r.reactions.filter(function (q) { return Math.hypot(q.r[3], q.r[4], q.r[5]) > 1e3; });
    if (mom.length) {
      h += '<table><tr><th>Fixing moment</th><th>X MN·m</th><th>Y MN·m</th><th>Z MN·m</th></tr>';
      mom.forEach(function (q) { h += '<tr><td>' + who(q) + '</td><td>' + z3(q.r[3] / 1e6) + '</td><td>' + z3(q.r[4] / 1e6) + '</td><td>' + z3(q.r[5] / 1e6) + '</td></tr>'; });
      h += '</table>';
    }
    h += '<h3>Model</h3><p>' + r.nNodes + ' nodes, ' + r.nElems + ' beam elements, ' + r.nFree + ' unknowns. Hull wall ' + trim(S.opts.tHull, 1) + ' mm, strut wall ' + trim(S.opts.tStrut, 1) + ' mm, E ' + trim(S.opts.E, 1) + ' GPa' + (S.opts.struts ? '' : ', struts left out') + (S.opts.rigid ? '' : ', no rigid joints inside the columns') + '.</p>';
    h += LIMITS;
    $('det3Body').innerHTML = h; $('det3Title').textContent = 'Results';
  }
  function fPk(v) { var a = Math.abs(v); if (!isFinite(v)) return '\u2013'; return a >= 1e-4 && a < 1e4 ? String(+v.toPrecision(3)) : v.toExponential(2); }   // three figures
  function modeDetails() {
    var h = '<p>Vibration modes of the steel hull alone, free in the air. Tap a row to watch that mode.</p><table class="modes m3"><tr><th>Mode</th><th>Frequency Hz</th><th>Period s</th><th>Peak 1/&radic;kg</th><th>Modal mass</th><th>Moves</th></tr>';
    ui.modes.list.forEach(function (q, i) { h += '<tr class="pick' + (i === ui.modeIx ? ' cur' : '') + '" data-mi3="' + i + '"><td>' + (i + 1) + '</td><td>' + f3(q.f) + '</td><td>' + f3(1 / q.f) + '</td><td>' + fPk(q.peak) + '</td><td>' + fPk(100 * q.mm / ui.modes.mass) + ' %</td><td>' + (q.local ? 'Struts' : 'Hull') + '</td></tr>'; });
    h += '</table><p><b>Peak</b> is the largest movement anywhere on the hull surface once the mode shape is scaled to unit modal mass (&phi;&#7488;M&phi; = 1, where M also holds the turning inertia of the members), the scaling FE programs usually report. The color scale runs from 0 to this value. <b>Modal mass</b> is 1/peak&sup2;, the mass that moves with the shape when its largest movement is 1, given as a share of the steel mass. A mode has no size of its own, so neither value is a deflection.</p>';
    h += '<p>The six free-body motions come first and are left out. Modes with the same frequency come in pairs because the hull has three equal arms; any mix of such a pair is a mode too, so the peak and modal mass of a pair can differ from another program\u2019s. In a mode marked Struts, the thin struts swing on their own and the rest of the hull hardly moves; those frequencies depend on the assumed strut wall.</p>';
    h += '<p>Mass in the model: ' + grp(ui.modes.mass / 1000) + ' t of steel, with no ballast, tower, turbine or water moving with the hull. In the water all of those add mass, so the real frequencies are lower than these.</p>';
    $('det3Body').innerHTML = h; $('det3Title').textContent = 'Vibration modes';
  }
  var LIMITS = '<h3>What this model can and cannot show</h3><p>It shows how the hull works as a frame: which members carry a load, how the forces split between pontoons and struts, how much the whole hull bends, and what changes when you alter a wall thickness or leave the struts out.</p>' +
    '<p>It cannot show plate stresses, stiffeners or bulkheads, stress peaks at the joints, buckling of plates or shells, fatigue, wave and water pressure loads, ballast, or motions in waves. The tilt on water springs is rough and is not the real floating stability. For those you need a shell model and a hydrodynamic analysis.</p>';

  /* ---------- page ---------- */
  var ICON = {
    view: '<svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/></svg>',
    support: '<svg viewBox="0 0 24 24"><path d="M12 5l6 10H6z"/><path d="M4 19h16"/></svg>',
    load: '<svg viewBox="0 0 24 24"><path d="M12 3v14"/><path d="m6 12 6 6 6-6"/><path d="M5 21h14"/></svg>',
    erase: '<svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
    modes: '<svg viewBox="0 0 24 24"><path d="M2 12c2.5-8 5-8 7.5 0s5 8 7.5 0 3.5-5 5-3"/></svg>',
    solve: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>',
    fit: '<svg viewBox="0 0 24 24"><path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/></svg>',
    menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>'
  };
  function add(parent, html, before) { var t = document.createElement('div'); t.innerHTML = html; var out = []; while (t.firstChild) { out.push(t.firstChild); parent.insertBefore(t.firstChild, before || null); } return out; }
  function mount() {
    var app = $('app'), top = $('top');
    stage = $('stage');
    add(top, '<button id="b3Open" class="chip c3" aria-label="Open the 3D floater">3D</button><button id="b3Back" class="chip c3" aria-label="Back to the 2D sketch">2D sketch</button>' +
      '<button id="b3Fit" class="ib" aria-label="Fit the model to the screen">' + ICON.fit + '</button><button id="b3Menu" class="ib" aria-label="Cases and model values">' + ICON.menu + '</button>', $('bUndo'));
    add(stage, '<canvas id="cv3" role="img" aria-label="3D view of the floater. Drag to turn, two fingers to move and zoom, tap a point to pick it."></canvas><canvas id="ov3" aria-hidden="true"></canvas>', $('toast'));
    add(document.body, '<div id="toast3" role="status" aria-live="polite" hidden></div>');
    var dirs = ''; [0, 1, 2].forEach(function (a) { dirs += '<button class="chip" data-d3="' + a + '+" aria-label="Along plus ' + AX[a] + '">+' + AX[a] + '</button><button class="chip" data-d3="' + a + '-" aria-label="Along minus ' + AX[a] + '">&minus;' + AX[a] + '</button>'; });
    add(app, '<section id="opts3">' +
      '<div id="o3View" class="orow"><span class="hint">Drag to turn. Two fingers to move and zoom.</span><button id="t3Mesh" class="chip">Beam model</button><button id="b3Cases" class="chip">Cases and values</button></div>' +
      '<div id="o3Support" class="orow" hidden><button class="chip" data-s3="pin">Fixed (pin)</button><button class="chip" data-s3="clamp">Clamp</button><button class="chip" data-s3="roller">Roller</button><button class="chip" data-s3="hold">Sideways hold</button><button class="chip" data-s3="water">Water spring</button></div>' +
      '<div id="o3Load" class="orow" hidden><div class="seg"><button data-k3="F">Force</button><button data-k3="M">Moment</button><button data-k3="q">Line</button></div>' +
      '<label class="val"><input id="load3Val" type="number" inputmode="decimal" step="any" min="0" aria-label="Load value"><span id="load3Unit">MN</span></label>' +
      '<div class="dirs">' + dirs + '</div><button id="t3Grav" class="chip">Steel weight</button><span class="hint" id="h3Load"></span></div>' +
      '<div id="o3Erase" class="orow" hidden><span class="hint">Tap a support or a load to remove it.</span><button id="b3ClearAll" class="chip">Remove all</button></div>' +
      '<div id="o3Result" class="orow" hidden><span class="resmax" id="res3Max"></span><div class="stepper"><button id="b3ScaleDown" aria-label="Smaller deformation">&#8722;</button><span id="res3Scale"></span><button id="b3ScaleUp" aria-label="Larger deformation">+</button></div>' +
      '<button id="t3Elastic" class="chip">Bending only</button><button id="b3Replay" class="chip">Replay</button><button id="b3Details" class="chip">Details</button></div>' +
      '<div id="o3Modes" class="orow" hidden><div class="stepper"><button id="b3ModePrev" aria-label="Previous mode">&#8249;</button><span id="res3Mode" class="w3"></span><button id="b3ModeNext" aria-label="Next mode">&#8250;</button></div>' +
      '<span class="hint" id="res3Where"></span><div class="stepper"><button id="b3AmpDown" aria-label="Smaller swing">&#8722;</button><span id="res3Amp"></span><button id="b3AmpUp" aria-label="Larger swing">+</button></div><button id="b3ModeList" class="chip">Details</button></div>' +
      '</section><nav id="tools3">' +
      '<button data-m3="view">' + ICON.view + '<span>View</span></button><button data-m3="support">' + ICON.support + '<span>Support</span></button><button data-m3="load">' + ICON.load + '<span>Load</span></button>' +
      '<button data-m3="erase">' + ICON.erase + '<span>Erase</span></button><button id="b3Solve">' + ICON.solve + '<span>Solve</span></button><button id="b3Modes">' + ICON.modes + '<span>Modes</span></button></nav>');
    var P = ' <span class="tag3">published</span>', A = ' <span class="tag3 a">assumed</span>';
    add(document.body, '<div id="model3" class="sheet" hidden><div class="head"><h2>3D floater</h2><button class="btn" data-x3>Done</button></div>' +
      '<p>A coarse beam model of the UMaine VolturnUS-S floater for the IEA 15 MW turbine: four columns, three pontoons and three struts, drawn as solids.</p>' +
      '<h3>Ready-made cases</h3><div class="btnrow"><button class="btn" data-c3="thrust">Thrust, afloat</button><button class="btn" data-c3="blocks">Dry, on keel blocks</button><button class="btn" data-c3="empty">No supports or loads</button></div>' +
      '<p><b>Thrust, afloat</b>: rotor thrust ' + THRUST + ' MN and its moment ' + Math.round(THRUST * ARM) + ' MN·m at the tower base, a water spring under each column and a sideways hold at the fairlead level of column 1. Only the thrust is applied: the weight and the buoyancy that balance in still water are left out, and the tilt it gives is rough. <b>Dry, on keel blocks</b>: the weight of the steel on three blocks under the outer columns, a what-if case, not a design case.</p>' +
      '<h3>Values you can change</h3>' +
      '<label class="field"><span class="name3">Hull wall thickness' + A + '</span><input id="in3tH" type="number" inputmode="decimal" step="any" min="0"><span class="u">mm</span></label>' +
      '<label class="field"><span class="name3">Strut wall thickness' + A + '</span><input id="in3tS" type="number" inputmode="decimal" step="any" min="0"><span class="u">mm</span></label>' +
      '<label class="field"><span class="name3">Elastic modulus E' + A + '</span><input id="in3E" type="number" inputmode="decimal" step="any" min="0"><span class="u">GPa</span></label>' +
      '<label class="field"><span class="name3">Shear modulus G' + A + '</span><input id="in3G" type="number" inputmode="decimal" step="any" min="0"><span class="u">GPa</span></label>' +
      '<label class="field"><span class="name3">Steel density' + A + '</span><input id="in3Rho" type="number" inputmode="decimal" step="any" min="0"><span class="u">kg/m&sup3;</span></label>' +
      '<label class="switch"><span>Struts in the model</span><input id="sw3Struts" type="checkbox"></label>' +
      '<label class="switch"><span>Rigid joints inside the columns' + A + '</span><input id="sw3Rigid" type="checkbox"></label>' +
      '<p id="m3Mass"></p><button class="btn" id="b3Reset">Back to the starting values</button>' +
      '<h3>Where the values come from</h3><ul class="l3">' +
      '<li>Outer shape' + P + ': centre column 10 m across, three outer columns 12.5 m across at 51.75 m from the centre, keel 20 m below and top 15 m above the waterline, pontoons 12.5 m wide and 7 m high, struts 0.91 m across. From the NREL report TP-5000-76773 and the IEA 15 MW reference model.</li>' +
      '<li>Pontoon ends' + A + ': each pontoon is taken to run from the centre axis to the axis of its outer column, and the part inside a column is not counted.</li>' +
      '<li>Check' + P + ': the volume under water from this shape is 20,206 m&sup3;, the same as in the report.</li>' +
      '<li>Hull wall 50 mm' + A + ': the report gives no plate thickness. 50 mm is the wall in the public RAFT model of this floater. It stands for plates and stiffeners together and gives 3,958 t of steel against 3,914 t published. The real hull is probably somewhat less stiff.</li>' +
      '<li>Strut wall 25 mm' + A + ': the report gives none. Change it to see what it does.</li>' +
      '<li>Steel E 200 GPa, G 79.3 GPa, 7,850 kg/m&sup3;' + A + ': the report gives these for the tower steel; the hull steel is taken as the same.</li>' +
      '<li>Thrust 2.5 MN' + A + ': worked out from the published thrust coefficient 0.804 at 10.59 m/s on the 240 m rotor, with air at 1.225 kg/m&sup3;. Its moment is that force 135 m above the tower base (hub height 150 m' + P + ').</li>' +
      '<li>Water springs' + A + ': each column is held up by the weight of sea water (1,025 kg/m&sup3;) on its waterline area: 0.79 MN/m for the centre column and 1.23 MN/m for an outer one, acting on the bottom of the column. That is only part of a floater’s real stability, so the tilt is rough.</li>' +
      '<li>Tower and turbine weigh 22.1 MN' + P + ' (1,263 t and 991 t). Add it as a force along &minus;Z on the top of the centre column if you want it.</li></ul>' +
      '<h3>What the model assumes</h3><p>Each member is one line of beam elements with bending, shear, axial and twisting stiffness (Timoshenko beams), small movements, elastic steel. Members join rigidly. Inside a column the pontoon and strut ends are tied to the column axis by rigid links, which you can switch off. Lengths in metres, forces in MN, line loads in kN/m, movements in mm. Z points up, X from column 1 towards the centre.</p>' +
      LIMITS + '</div>' +
      '<div id="details3" class="sheet" hidden><div class="head"><h2 id="det3Title">Results</h2><button class="btn" data-x3>Done</button></div><div id="det3Body"></div></div>');
    var exRow = document.querySelector('#menu .btnrow');
    if (exRow) add(exRow, '<button class="btn" id="b3Ex">3D floater</button>');
    cv = $('cv3'); rctx = cv.getContext('2d'); ov = $('ov3'); ctx = ov.getContext('2d');
  }
  /* a second tap within a few seconds confirms a step that throws work away */
  function again(btn, txt) {
    if (btn._arm) { clearTimeout(btn._arm); btn._arm = 0; btn.textContent = btn._txt; return true; }
    btn._txt = btn.textContent; btn.textContent = txt;
    btn._arm = setTimeout(function () { btn._arm = 0; btn.textContent = btn._txt; }, 3500); return false;
  }
  function setupKey(q) { return JSON.stringify([q.supports.map(function (x) { return x.key + '|' + x.type; }).sort(), q.loads.map(function (x) { return [x.key, x.kind, x.axis, x.val].join('|'); }).sort(), q.dloads.map(function (x) { return [x.member, x.axis, x.val].join('|'); }).sort(), !!q.gravity]); }
  function custom() { var cur = setupKey(S); return !Object.keys(CASES).some(function (id) { var t = { supports: [], loads: [], dloads: [], gravity: false }; setCase(t, id); return setupKey(t) === cur; }); }
  /* a value of the model changed: rebuild it, say what went with it, and solve again if a result was on screen */
  function rebuilt() {
    var was = ui.mode === 'result' && !!ui.result, lost = remodel();
    massLine(); changed();
    if (lost > 0) toast(lost + (lost === 1 ? ' support or load on the struts was' : ' supports or loads on the struts were') + ' removed with them.', 'warn', 5000);
    if (was) solve();
  }
  function bind() {
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ['touchstart', 'touchmove'].forEach(function (n) { cv.addEventListener(n, function (e) { if (e.cancelable) e.preventDefault(); }, { passive: false }); });
    $('b3Open').addEventListener('click', open);
    $('b3Back').addEventListener('click', close);
    if ($('b3Ex')) $('b3Ex').addEventListener('click', function () { $('backdrop').click(); open(); });
    $('b3Fit').addEventListener('click', function () { cam.az = AZ0; cam.el = EL0; fitView(); draw(); saveSoon(); });
    $('b3Menu').addEventListener('click', function () { syncSheet(); openSheet('model3'); });
    $('b3Cases').addEventListener('click', function () { syncSheet(); openSheet('model3'); });
    $('backdrop').addEventListener('click', closeSheets);
    each('[data-x3]', function (b) { b.addEventListener('click', closeSheets); });
    each('#tools3 button[data-m3]', function (b) { b.addEventListener('click', function () { setMode(b.getAttribute('data-m3')); }); });
    $('b3Solve').addEventListener('click', solve);
    $('b3Modes').addEventListener('click', function () { blurLoad(); if (busy) return; if (ui.modes) setMode('modes'); else runModes(); });
    $('t3Mesh').addEventListener('click', function () { S.mesh = !S.mesh; save(); sync(); draw(); });
    each('[data-s3]', function (b) { b.addEventListener('click', function () { ui.sup = b.getAttribute('data-s3'); sync(); }); });
    each('[data-k3]', function (b) { b.addEventListener('click', function () { blurLoad(); ui.kind = b.getAttribute('data-k3'); sync(); draw(); }); });
    each('[data-d3]', function (b) { b.addEventListener('click', function () { var d = b.getAttribute('data-d3'); ui.axis = +d.charAt(0); ui.sign = d.charAt(1) === '-' ? -1 : 1; sync(); }); });
    var inp = $('load3Val');
    inp.addEventListener('input', function () { var v = parseFloat(inp.value); ui.val[ui.kind] = isFinite(v) && v > 0 && v <= 1e6 ? v : 0; });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') inp.blur(); });
    $('t3Grav').addEventListener('click', function () { S.gravity = !S.gravity; toast(S.gravity ? 'The weight of the steel is now a load.' : 'The weight of the steel is left out.'); changed(); });
    $('b3ClearAll').addEventListener('click', function () {
      if (!(S.supports.length + S.loads.length + S.dloads.length) && !S.gravity) { toast('There is nothing to remove.'); return; }
      if (!again(this, 'Tap again to remove all')) return;
      S.supports = []; S.loads = []; S.dloads = []; S.gravity = false; toast('All supports and loads removed.'); changed();
    });
    $('b3ScaleDown').addEventListener('click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.max(0, i - 1)]; sync(); draw(); });
    $('b3ScaleUp').addEventListener('click', function () { var i = STEPS.indexOf(nice(ui.scale)); ui.scale = STEPS[Math.min(STEPS.length - 1, i + 1)]; sync(); draw(); });
    $('t3Elastic').addEventListener('click', function () { ui.elastic = !ui.elastic; setField(true); sync(); replay(); });
    $('b3Replay').addEventListener('click', replay);
    $('b3Details').addEventListener('click', function () { if (ui.result) { details(); openSheet('details3'); } });
    $('b3ModePrev').addEventListener('click', function () { var n = ui.modes.list.length; ui.modeIx = (ui.modeIx + n - 1) % n; setModeShape(); sync(); draw(); });
    $('b3ModeNext').addEventListener('click', function () { ui.modeIx = (ui.modeIx + 1) % ui.modes.list.length; setModeShape(); sync(); draw(); });
    $('b3AmpDown').addEventListener('click', function () { ui.amp = AMPS[Math.max(0, AMPS.indexOf(ui.amp) - 1)]; sync(); });
    $('b3AmpUp').addEventListener('click', function () { ui.amp = AMPS[Math.min(AMPS.length - 1, AMPS.indexOf(ui.amp) + 1)]; sync(); });
    $('b3ModeList').addEventListener('click', function () { if (ui.modes) { modeDetails(); openSheet('details3'); } });
    $('det3Body').addEventListener('click', function (e) {
      var el = e.target;
      while (el && el !== this && !(el.getAttribute && el.getAttribute('data-mi3') !== null)) el = el.parentNode;
      if (el && el !== this && ui.modes && ui.mode === 'modes') { ui.modeIx = Math.max(0, Math.min(ui.modes.list.length - 1, +el.getAttribute('data-mi3') || 0)); closeSheets(); setModeShape(); sync(); draw(); }
    });
    each('[data-c3]', function (b) { b.addEventListener('click', function () {
      var id = b.getAttribute('data-c3');
      if (custom() && !again(b, 'Tap again to replace yours')) return;
      setCase(S, id); remodel(); closeSheets(); ui.mode = 'view'; changed(); toast(id === 'empty' ? 'Supports and loads cleared.' : CASES[id].name + ' is set up. Press Solve.');
    }); });
    [['in3tH', 'tHull', 5, 500], ['in3tS', 'tStrut', 3, 400], ['in3E', 'E', 1, 1000], ['in3G', 'G', 0.3, 500], ['in3Rho', 'rho', 100, 20000]].forEach(function (q) {
      $(q[0]).addEventListener('change', function () {
        var v = parseFloat(this.value);
        if (!(isFinite(v) && v >= q[2] && v <= q[3])) { this.value = S.opts[q[1]]; toast('Enter a value between ' + q[2] + ' and ' + grp(q[3]) + '.', 'warn'); return; }
        if (q[1] === 'G' && !gOk(S.opts.E, v)) { this.value = S.opts.G; toast('For a real material G lies between E/3 and E/2: here ' + trim(S.opts.E / 3, 1) + ' to ' + trim(S.opts.E / 2, 1) + ' GPa.', 'warn', 6000); return; }
        S.opts[q[1]] = v;
        if (q[1] === 'E' && !gOk(v, S.opts.G)) { S.opts.G = gFor(v); $('in3G').value = S.opts.G; toast('G is set to ' + S.opts.G + ' GPa to go with this E.'); }
        rebuilt();
      });
      $(q[0]).addEventListener('keydown', function (e) { if (e.key === 'Enter') this.blur(); });
    });
    $('sw3Struts').addEventListener('change', function () { S.opts.struts = this.checked; rebuilt(); });
    $('sw3Rigid').addEventListener('change', function () { S.opts.rigid = this.checked; rebuilt(); });
    $('b3Reset').addEventListener('click', function () { S.opts = defaults().opts; syncSheet(); rebuilt(); toast('Starting values are back.'); });
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(stage);
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)'), f = function () { palette(); draw(); };
      if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
    }
  }
  function resize() {
    if (!ui.on) return;
    var r = stage.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height); if (w < 2 || h < 2) return;
    var dpr = window.devicePixelRatio || 1, d = clamp(Math.sqrt(MAXPIX / (w * h)), 0.75, clamp(dpr, 1, 2)), o = clamp(dpr, 1, 3);
    if (w === cw && h === ch && d === rs && o === os && img) return;
    /* a turned phone or a new window size fits the model again, unless the view was zoomed or moved by hand */
    var refit = !cam.fitted || (cam.auto && (Math.abs(w - cw) > 40 || Math.abs(h - ch) > 80));
    if (cw && !refit) { cam.ox += (w - cw) / 2; cam.oy += (h - ch) / 2; }
    cw = w; ch = h; rs = d; os = o; bw = Math.max(1, Math.round(cw * rs)); bh = Math.max(1, Math.round(ch * rs));
    cv.width = bw; cv.height = bh; ov.width = Math.max(1, Math.round(cw * os)); ov.height = Math.max(1, Math.round(ch * os));
    img = rctx.createImageData(bw, bh); zb = new Float32Array(bw * bh); idb = new Int16Array(bw * bh); em = new Uint8Array(bw * bh);
    if (refit) fitView();
    drawNow();   // a canvas is wiped when its size changes, so draw at once
  }
  function open() {
    if (ui.on) return;
    ui.on = true; $('app').classList.add('m3d');
    var b = document.querySelector('#top .brand'); if (b) { brand0 = b.textContent; b.textContent = '3D floater'; }
    S.open = true; save(); sync(); resize(); draw();
    resizeSoon(); setTimeout(resize, 60); setTimeout(resize, 400);
  }
  function close() {
    if (!ui.on) return;
    hideToast(); closeSheets();
    ui.on = false; $('app').classList.remove('m3d');
    var b = document.querySelector('#top .brand'); if (b && brand0) b.textContent = brand0;
    S.open = false; save();
    try { if (/^#floater/i.test(location.hash || '') && window.history && history.replaceState) history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* the link keeps its ending */ }
    try { window.dispatchEvent(new Event('resize')); } catch (e2) { /* the 2D app sizes itself on the next resize */ }
    try { if (window.FEMSketch && window.FEMSketch.resume) window.FEMSketch.resume(); } catch (e3) { /* a playing 2D mode starts again on its next tap */ }
  }
  function init() {
    palette(); load(); mount(); remodel(); bind(); sync();
    try { calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { calm = false; }
    if (S.open || /^#floater/i.test(location.hash || '')) open();
  }
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init(); }
  catch (err) { if (window.console) console.error(err); }
  window.FEMSketch3D = { state: function () { return S; }, ui: ui, cam: cam, open: open, close: close, solve: solve, setMode: setMode, tap: tap, fit: fitView, draw: frame, runModes: runModes,
    model: function () { return M; }, skin: function () { return SK; }, screen: function (v) { return [sx(v), sy(v)]; }, buffers: function () { return { img: img, idb: idb, zb: zb, bw: bw, bh: bh, rs: rs }; }, FEM3: FEM3 };
})();
