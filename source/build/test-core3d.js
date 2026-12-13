/* Checks of the 3D core against closed-form results. Run: node test-core3d.js */
'use strict';
var path = require('path');
var F = require(path.join(__dirname, '..', 'src', 'core3d.js'));
var pass = 0, failn = 0, PI = Math.PI;
function ok(name, cond, extra) { if (cond) pass++; else failn++; console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); }
function close(name, got, want, tol) { var e = Math.abs(got - want) / Math.max(1e-300, Math.abs(want)); ok(name, e <= (tol || 1e-9), 'got ' + got.toPrecision(8) + ' want ' + want.toPrecision(8) + ' rel ' + e.toExponential(2)); }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function unit(a) { var n = Math.sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; }
var CL = [1, 1, 1, 1, 1, 1];

var E = 200e9, G = 79.3e9;

/* 1. cantilever in a skew direction, load in each local plane, with shear */
(function () {
  var s = F.box(0.3, 0.5, 0.02), L = 3, ex = unit([1, 2, 2]), vref = [0, 0, 1];
  var ey = unit(cross(vref, ex)), ez = cross(ex, ey), P = 1e4, n = 4, nodes = [], elems = [], i;
  for (i = 0; i <= n; i++) nodes.push({ x: ex[0] * L * i / n, y: ex[1] * L * i / n, z: ex[2] * L * i / n });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0, vref: vref });
  function run(dir) {
    var m = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: n, f: [P * dir[0], P * dir[1], P * dir[2], 0, 0, 0] }] };
    var r = F.solve(m); if (!r.ok) throw new Error(r.msg);
    return { d: dot([r.U[6 * n], r.U[6 * n + 1], r.U[6 * n + 2]], dir), r: r };
  }
  var a = run(ez), b = run(ey), c = run(ex);
  close('cantilever, load along local z (Iy, Asz)', a.d, P * L * L * L / (3 * E * s.Iy) + P * L / (G * s.Asz));
  close('cantilever, load along local y (Iz, Asy)', b.d, P * L * L * L / (3 * E * s.Iz) + P * L / (G * s.Asy));
  close('cantilever, axial', c.d, P * L / (E * s.A));
  close('cantilever, fixing moment', a.r.memberForces[0].M, P * L, 1e-9);
  var rr = a.r.reactions[0].r; close('cantilever, reaction balances load', Math.hypot(rr[0] + P * ez[0], rr[1] + P * ez[1], rr[2] + P * ez[2]) + P, P, 1e-9);
  /* one element only: the Timoshenko element is exact for end loads */
  var m1 = { nodes: [nodes[0], nodes[n]], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: vref }], secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [P * ez[0], P * ez[1], P * ez[2], 0, 0, 0] }] };
  var r1 = F.solve(m1); close('cantilever, one element is exact', dot([r1.U[6], r1.U[7], r1.U[8]], ez), P * L * L * L / (3 * E * s.Iy) + P * L / (G * s.Asz));
  /* midpoint of the one-element solution from the interpolation */
  var mid = F.field(r1.P[0], r1.U, 0.5), xm = L / 2;
  close('interpolated deflection at mid-length', dot(mid, ez), P * xm * xm * (3 * L - xm) / (6 * E * s.Iy) + P * xm / (G * s.Asz));
  /* uniform load on the cantilever */
  var w = 2e3, m2 = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [], dloads: [{ member: 0, w: [w * ez[0], w * ez[1], w * ez[2]] }] };
  var r2 = F.solve(m2); close('cantilever, uniform load', dot([r2.U[6 * n], r2.U[6 * n + 1], r2.U[6 * n + 2]], ez), w * Math.pow(L, 4) / (8 * E * s.Iy) + w * L * L / (2 * G * s.Asz));
  close('cantilever, uniform load fixing moment', r2.memberForces[0].M, w * L * L / 2);
})();

/* 2. rigid arm beyond a flexible cantilever */
(function () {
  var s = F.tube(0.4, 0.01), L = 2.5, a = 1.2, P = 5e3;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: L + a, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0, rb: [-a, 0, 0], vref: [0, 0, 1] }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [0, 0, -P, 0, 0, 0] }] };
  var r = F.solve(m), EI = E * s.Iy;
  close('rigid arm beyond a cantilever', -r.U[8], P * L * L * L / (3 * EI) + P * a * L * L / EI + P * a * a * L / EI + P * L / (G * s.Asz));
  close('rigid arm, moment at the wall', r.memberForces[0].M, P * (L + a));
})();

/* 3. L-bracket with torsion */
(function () {
  var s = F.tube(0.3, 0.012), a = 2, b = 1.5, P = 3e3;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: a, y: 0, z: 0 }, { x: a, y: b, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0 }, { a: 1, b: 2, sec: 0, member: 1 }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }], loads: [{ n: 2, f: [0, 0, -P, 0, 0, 0] }] };
  var r = F.solve(m), EI = E * s.Iy;
  close('L-bracket tip deflection (bending, torsion, shear)', -r.U[14], P * a * a * a / (3 * EI) + P * b * b * b / (3 * EI) + P * b * b * a / (G * s.J) + P * (a + b) / (G * s.Asz));
  close('L-bracket torque in the first leg', r.memberForces[0].T, P * b);
})();

/* 4. sway stiffness of a column fixed against rotation at both ends */
(function () {
  var s = F.tube(12.5, 0.05), L = 7, P = 1e6;
  var m = { nodes: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: L }], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: [1, 0, 0] }], secs: [s], E: E, G: G, rho: 7850,
    supports: [{ n: 0, fix: CL }, { n: 1, fix: [0, 0, 1, 1, 1, 1] }], loads: [{ n: 1, f: [P, 0, 0, 0, 0, 0] }] };
  var r = F.solve(m), phi = 12 * E * s.Iy / (G * s.Asy * L * L);
  close('sway stiffness 12EI/(L^3(1+phi))', P / r.U[6], 12 * E * s.Iy / (L * L * L * (1 + phi)));
  ok('shear matters for this stocky column (phi = ' + phi.toFixed(2) + ')', phi > 1);
})();

/* 5. floater: published checks, rigid-body modes, symmetry, balance */
(function () {
  var fl = F.floater({ E: 210e9, G: 80.77e9 });
  console.log('     floater: ' + fl.nodes.length + ' nodes, ' + fl.elems.length + ' elements');
  close('hull volume below the waterline vs published 20,206 m3', F.hullVolume(), 20206, 2e-4);
  var mass = F.steelMass(fl); ok('steel mass within 3% of published 3,914 t: ' + (mass / 1000).toFixed(0) + ' t', Math.abs(mass / 3.914e6 - 1) < 0.03);
  /* K * rigid body = 0 : solve with supports nowhere is refused, so test through a statically determinate hold */
  var P = F.prep(fl), N = fl.nodes.length, ND = 6 * N;
  var K = new Float64Array(ND * ND);
  P.forEach(function (p) {
    for (var a = 0; a < 12; a++) for (var b = 0; b < 12; b++) { var s = 0; for (var i = 0; i < 12; i++) for (var j = 0; j < 12; j++) s += p.B[i * 12 + a] * p.kl[i * 12 + j] * p.B[j * 12 + b]; K[p.dof[a] * ND + p.dof[b]] += s; }
  });
  var worst = 0, kmax = 0, d, i, j;
  for (i = 0; i < ND; i++) kmax = Math.max(kmax, K[i * ND + i]);
  for (d = 0; d < 6; d++) {
    var v = new Float64Array(ND);
    for (i = 0; i < N; i++) { var n = fl.nodes[i], e = [0, 0, 0]; e[d % 3] = 1; if (d < 3) { v[6 * i + d] = 1; } else { var c = cross(e, [n.x, n.y, n.z]); v[6 * i] = c[0]; v[6 * i + 1] = c[1]; v[6 * i + 2] = c[2]; v[6 * i + d] = 1; } }
    for (i = 0; i < ND; i++) { var s2 = 0; for (j = 0; j < ND; j++) s2 += K[i * ND + j] * v[j]; worst = Math.max(worst, Math.abs(s2)); }
  }
  ok('K times the six rigid-body motions is zero (' + (worst / kmax).toExponential(1) + ' of the largest stiffness)', worst / kmax < 1e-9);

  /* quay: pins at the three outer keels, self weight; vertical reactions equal by symmetry and sum to the weight */
  fl.supports = [1, 2, 3].map(function (c) { return { n: fl.col[c][0], fix: [1, 1, 1, 0, 0, 0] }; });
  fl.gravity = 9.81;
  var r = F.solve(fl); ok('quay case solves', r.ok, r.msg || '');
  var rz = r.reactions.map(function (q) { return q.r[2]; });
  close('quay: reactions sum to the steel weight', rz[0] + rz[1] + rz[2], mass * 9.81, 1e-9);
  close('quay: three equal reactions', rz[0], rz[1], 1e-8); close('quay: three equal reactions (2)', rz[1], rz[2], 1e-8);
  var c0 = fl.col[0][6]; ok('quay: centre column moves straight down', Math.abs(r.U[6 * c0]) < 1e-9 && Math.abs(r.U[6 * c0 + 1]) < 1e-9 && r.U[6 * c0 + 2] < 0, 'uz ' + (r.U[6 * c0 + 2] * 1000).toFixed(2) + ' mm');
  var sN = [0, 1, 2].map(function (k) { return r.memberForces[fl.members.filter(function (m) { return m.type === 'strut' && m.idx === k; })[0].id].N; });
  close('quay: equal strut forces', sN[0], sN[1], 1e-7); close('quay: equal strut forces (2)', sN[1], sN[2], 1e-7);
  console.log('     quay: strut force ' + (sN[0] / 1e6).toFixed(3) + ' MN, largest sag ' + (Math.min.apply(null, Array.from(r.U).filter(function (v, q) { return q % 6 === 2; })) * 1000).toFixed(2) + ' mm');

  /* unstable models are refused, not solved */
  fl.supports = [{ n: fl.col[0][0], fix: [1, 1, 1, 0, 0, 0] }];
  var u = F.solve(fl); ok('one pin is refused as unstable', !u.ok && u.error === 'unstable');
  fl.supports = [0, 1, 2, 3].map(function (c) { var k = [0, 0, F.waterSpring(c), 0, 0, 0]; return { n: fl.col[c][4], k: k }; });
  u = F.solve(fl); ok('water springs alone are refused (free to drift and yaw)', !u.ok && u.error === 'unstable');
  fl.supports = []; u = F.solve(fl); ok('no supports is refused', !u.ok && u.error === 'nosupport');
})();

/* 6. the reviewer's cross-check: thrust 2.4 MN and 324 MN.m at the tower base, afloat */
(function () {
  var fl = F.floater({ E: 210e9, G: 80.77e9 });
  fl.supports = [0, 1, 2, 3].map(function (c) { return { n: fl.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; });
  fl.supports.push({ n: fl.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  fl.loads = [{ n: fl.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r = F.solve(fl); ok('thrust afloat solves', r.ok, r.msg || '');
  var by = {}; fl.members.forEach(function (m) { by[m.type + m.idx] = r.memberForces[m.id]; });
  console.log('     struts N (MN): ' + [0, 1, 2].map(function (k) { return (by['strut' + k].N / 1e6).toFixed(2); }).join(' / ') + '   reviewer: +4.85 / -2.32 / -2.32');
  console.log('     pontoon M (MN.m): ' + [0, 1, 2].map(function (k) { return (by['pon' + k].M / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 93 / 46 / 46');
  console.log('     pontoon nominal stress (MPa): ' + [0, 1, 2].map(function (k) { return (by['pon' + k].sig / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 18');
  var fit = F.rigidFit(fl.nodes, r.U), mx = 0, me = 0, i;
  for (i = 0; i < fl.nodes.length; i++) { mx = Math.max(mx, Math.hypot(r.U[6 * i], r.U[6 * i + 1], r.U[6 * i + 2])); me = Math.max(me, Math.hypot(fit.U[6 * i], fit.U[6 * i + 1], fit.U[6 * i + 2])); }
  console.log('     pitch ' + (fit.r[1] * 180 / PI).toFixed(2) + ' deg, largest movement ' + mx.toFixed(2) + ' m, elastic part ' + (me * 1000).toFixed(1) + ' mm   reviewer: 4.5 deg, 4.1 m, 24 mm');
  ok('strut 1 force within 10% of the reviewer', Math.abs(by.strut0.N / 4.85e6 - 1) < 0.1);
  ok('strut 2 force within 10% of the reviewer', Math.abs(by.strut1.N / -2.32e6 - 1) < 0.1);
  var root = [0, 1, 2].map(function (k) { var m = fl.members.filter(function (q) { return q.type === 'pon' && q.idx === k; })[0], f = r.P[m.elems[0]].f; return Math.hypot(f[4], f[5]); });
  console.log('     pontoon M at the centre column (MN.m): ' + root.map(function (v) { return (v / 1e6).toFixed(1); }).join(' / ') + '   reviewer: 93 / 46 / 46');
  ok('pontoon 1 root moment within 3% of the reviewer', Math.abs(root[0] / 93e6 - 1) < 0.03);
  ok('pontoon 2 root moment within 3% of the reviewer', Math.abs(root[1] / 46e6 - 1) < 0.03);
  close('struts 2 and 3 equal', by.strut1.N, by.strut2.N, 1e-6);
  /* hand check of the heel: moment about y over the waterplane stiffness */
  var kth = 0; [1, 2, 3].forEach(function (c) { var x = fl.nodes[fl.col[c][4]].x; kth += F.waterSpring(c) * x * x; });
  var Mtot = 324e6 + 2.4e6 * (15 - (-14));
  close('pitch angle vs M / sum(k x^2)', fit.r[1], Mtot / kth, 0.02);
  ok('vertical reactions sum to zero (' + r.sums.r[2].toExponential(1) + ' N)', Math.abs(r.sums.r[2]) < 1e-6 * 2.4e6);
  close('horizontal reaction balances the thrust', -r.sums.r[0], 2.4e6, 1e-9);

  /* without struts, and without rigid joint zones */
  var f2 = F.floater({ E: 210e9, G: 80.77e9, struts: false }); f2.supports = [0, 1, 2, 3].map(function (c) { return { n: f2.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; }); f2.supports.push({ n: f2.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  f2.loads = [{ n: f2.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r2 = F.solve(f2); console.log('     no struts: pontoon 1 M ' + (r2.memberForces[f2.members.filter(function (m) { return m.type === 'pon'; })[0].id].M / 1e6).toFixed(0) + ' MN.m   reviewer: 244');
  var f3 = F.floater({ E: 210e9, G: 80.77e9, rigid: false }); f3.supports = [0, 1, 2, 3].map(function (c) { return { n: f3.col[c][4], k: [0, 0, F.waterSpring(c), 0, 0, 0] }; }); f3.supports.push({ n: f3.col[1][2], fix: [1, 1, 0, 0, 0, 1] });
  f3.loads = [{ n: f3.col[0][6], f: [2.4e6, 0, 0, 0, 324e6, 0] }];
  var r3 = F.solve(f3); console.log('     no rigid zones: pontoon 1 M ' + (r3.memberForces[f3.members.filter(function (m) { return m.type === 'pon'; })[0].id].M / 1e6).toFixed(0) + ' MN.m   reviewer: 126');
})();

/* 7. vibration: free-free beam, cantilever, and the dry floater */
(function () {
  var s = F.tube(0.2, 0.008), L = 6, n = 12, nodes = [], elems = [], i, rho = 7850;
  for (i = 0; i <= n; i++) nodes.push({ x: L * i / n, y: 0, z: 0 });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0 });
  var sNoShear = Object.assign({}, s, { Asy: 0, Asz: 0 });
  var m = { nodes: nodes, elems: elems, secs: [sNoShear], E: E, G: G, rho: rho, supports: [] };
  var r = F.modes(m, 10); ok('free-free modes solve', r.ok, r.msg || '');
  var nr = r.modes.filter(function (q) { return q.rigid; }).length; ok('six free-body modes found: ' + nr, nr === 6);
  var f1 = r.modes[6].f, ref = 4.730041 * 4.730041 / (2 * PI * L * L) * Math.sqrt(E * s.Iy / (rho * s.A));
  /* rotary inertia lowers it slightly; slender tube so within 0.5% */
  close('free-free beam first bending frequency', f1, ref, 5e-3);
  close('mode mass total equals the beam mass', r.mass, rho * s.A * L, 1e-12);
  m.supports = [{ n: 0, fix: CL }];
  var rc = F.modes(m, 4), refc = 1.875104 * 1.875104 / (2 * PI * L * L) * Math.sqrt(E * s.Iy / (rho * s.A));
  close('cantilever first frequency', rc.modes[0].f, refc, 2e-3);
  ok('cantilever has no free-body mode', !rc.modes[0].rigid);
  /* peak = largest node movement of the shape at unit modal mass; for a slender uniform beam the first bending mode of a cantilever and of a free beam both carry a quarter of the mass */
  var mb = rho * s.A * L;
  close('cantilever: modal mass from the peak is a quarter of the beam mass', 1 / (rc.modes[0].peak * rc.modes[0].peak) / mb, 0.25, 1e-2);
  close('free beam: modal mass from the peak is a quarter of the beam mass', 1 / (r.modes[6].peak * r.modes[6].peak) / mb, 0.25, 1e-2);
  ok('every mode reports a peak', r.modes.every(function (q) { return q.peak > 0 && isFinite(q.peak); }));

  var fl = F.floater({ E: 210e9, G: 80.77e9 }), t0 = Date.now();
  var rf = F.modes(fl, 14), dt = Date.now() - t0;
  var el = rf.modes.filter(function (q) { return !q.rigid; }).map(function (q) { return q.f.toFixed(2); });
  console.log('     dry floater, free in space: ' + rf.modes.filter(function (q) { return q.rigid; }).length + ' free-body modes, then ' + el.join(', ') + ' Hz   (' + dt + ' ms, ' + rf.iterations + ' iterations)   reviewer: 2.62 pair, 3.41-3.50, 4.2, 4.6');
  ok('floater has six free-body modes', rf.modes.filter(function (q) { return q.rigid; }).length === 6);
  ok('first hull mode near the reviewer 2.62 Hz', Math.abs(rf.modes[6].f / 2.62 - 1) < 0.1);
  ok('first two hull modes are a pair', Math.abs(rf.modes[6].f / rf.modes[7].f - 1) < 1e-4);
})();

/* 8. drawing surface */
(function () {
  var fl = F.floater(), sk = F.skin(fl);
  console.log('     surface: ' + sk.V.length + ' vertices, ' + sk.faces.length + ' faces, ' + sk.lines.length + ' strut pieces, ' + sk.stations.length + ' stations');
  /* a rigid-body motion of the whole model moves every vertex rigidly */
  var U = new Float64Array(6 * fl.nodes.length), w = [0.01, -0.02, 0.015], t = [0.3, -0.1, 0.2];
  fl.nodes.forEach(function (n, i) { var c = cross(w, [n.x, n.y, n.z]); U[6 * i] = t[0] + c[0]; U[6 * i + 1] = t[1] + c[1]; U[6 * i + 2] = t[2] + c[2]; U[6 * i + 3] = w[0]; U[6 * i + 4] = w[1]; U[6 * i + 5] = w[2]; });
  var D = F.skinMotion(sk, U), worst = 0;
  sk.V.forEach(function (p, i) { var c = cross(w, p); worst = Math.max(worst, Math.hypot(D[3 * i] - t[0] - c[0], D[3 * i + 1] - t[1] - c[1], D[3 * i + 2] - t[2] - c[2])); });
  ok('surface follows a rigid-body motion exactly (' + worst.toExponential(1) + ' m)', worst < 1e-12);
  /* every face faces outwards: its normal points away from the member axis; closed-volume check by the divergence theorem */
  var vol = 0;
  sk.faces.forEach(function (f) { for (var q = 1; q < f.v.length - 1; q++) { var a = sk.V[f.v[0]], b = sk.V[f.v[q]], c = sk.V[f.v[q + 1]]; vol += dot(a, cross(b, c)) / 6; } });
  /* the cuts round the outer columns and the underside of the centre column are hidden joints with no faces: add them back by hand */
  var G = F.GEO, hidden = 3 * (2 * G.R - PI * G.ro) * G.ro * G.ph / 3 + (-(G.zk + G.ph)) * 20 / 2 * Math.sin(2 * PI / 20) * G.rc * G.rc / 3;
  console.log('     volume enclosed by the drawn faces: ' + (vol + hidden).toFixed(0) + ' m3 (solid outer shape on the drawing: 26,986; the drawn columns are 20-sided)');
  ok('drawn faces close a volume within 1.5% of the drawing', Math.abs((vol + hidden) / 26985.82 - 1) < 0.015);
})();

/* 9. points raised by the independent review */
(function () {
  /* largest stress in a round tube: the two bending moments add as a resultant, whatever the direction of the load */
  var s = F.tube(1.2, 0.02), L = 6, P = 4e4, c = Math.SQRT1_2;
  function tip(f) { var r = F.solve({ nodes: [{ x: 0, y: 0, z: 0 }, { x: L, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0 }], secs: [s], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: f }] }); return r.memberForces[0]; }
  var a = tip([0, 0, -P, 0, 0, 0]), b = tip([0, P * c, -P * c, 0, 0, 0]), want = P * L * 0.6 / s.Iy;
  close('tube stress, load along one axis', a.sig, want);
  close('tube stress, same load turned 45 degrees gives the same stress', b.sig, want);
  var sb = F.box(0.4, 0.6, 0.02);
  var rb = F.solve({ nodes: [{ x: 0, y: 0, z: 0 }, { x: L, y: 0, z: 0 }], elems: [{ a: 0, b: 1, sec: 0, member: 0, vref: [0, 0, 1] }], secs: [sb], E: E, G: G, rho: 7850, supports: [{ n: 0, fix: CL }], loads: [{ n: 1, f: [0, P, -P, 0, 0, 0] }] });
  close('box stress, corner value with bending about both axes', rb.memberForces[0].sig, P * L * sb.cz / sb.Iy + P * L * sb.cy / sb.Iz);
  /* sign of the axial force: pull is plus, push is minus */
  close('axial force, pull is plus', tip([P, 0, 0, 0, 0, 0]).N, P);
  close('axial force, push is minus', tip([-P, 0, 0, 0, 0, 0]).N, -P);

  /* a rigid block on three springs: a load at a known point gives a known sinking and tilt */
  var k = 2e6, R = 3, big = F.tube(2, 0.5), nodes = [{ x: 0, y: 0, z: 0 }], elems = [], sup = [], q;
  for (q = 0; q < 3; q++) { var an = 2 * PI * q / 3; nodes.push({ x: R * Math.cos(an), y: R * Math.sin(an), z: 0 }); elems.push({ a: 0, b: q + 1, sec: 0, member: q }); sup.push({ n: q + 1, k: [0, 0, k, 0, 0, 0] }); }
  sup.push({ n: 0, fix: [1, 1, 0, 0, 0, 1] });
  var W = 9e4, Mo = 6e4, rs = F.solve({ nodes: nodes, elems: elems, secs: [big], E: E * 1e4, G: G * 1e4, rho: 7850, supports: sup, loads: [{ n: 0, f: [0, 0, -W, 0, Mo, 0] }] });
  ok('block on three springs solves', rs.ok, rs.msg);
  close('block on springs sinks by W / 3k', -rs.U[2], W / (3 * k), 1e-6);
  close('block on springs tilts by M / (k sum x^2)', rs.U[4], Mo / (k * 1.5 * R * R), 1e-6);
  close('springs carry the weight (block 10,000 times stiffer than steel, so to 1e-6)', rs.sums.r[2], W, 1e-6);
  /* the rigid-body fit recovers a known movement and leaves nothing over */
  var fl = F.floater(), U = new Float64Array(6 * fl.nodes.length), w = [0.004, -0.007, 0.002], t = [0.5, -0.2, 0.1], cg = [0, 0, 0];
  fl.nodes.forEach(function (n) { cg[0] += n.x / fl.nodes.length; cg[1] += n.y / fl.nodes.length; cg[2] += n.z / fl.nodes.length; });
  fl.nodes.forEach(function (n, i) { var cr = cross(w, [n.x - cg[0], n.y - cg[1], n.z - cg[2]]); for (var d = 0; d < 3; d++) { U[6 * i + d] = t[d] + cr[d]; U[6 * i + 3 + d] = w[d]; } });
  var fit = F.rigidFit(fl.nodes, U), worst = 0;
  for (q = 0; q < U.length; q++) worst = Math.max(worst, Math.abs(fit.U[q]));
  ok('rigid-body fit recovers a known movement (left over ' + worst.toExponential(1) + ')', worst < 1e-12 && Math.hypot(fit.t[0] - t[0], fit.t[1] - t[1], fit.t[2] - t[2]) < 1e-12 && Math.hypot(fit.r[0] - w[0], fit.r[1] - w[1], fit.r[2] - w[2]) < 1e-12);

  /* steel is not counted twice when the joints are not rigid */
  close('steel mass, rigid joints', F.steelMass(F.floater()) / 1e3, 3958.0, 2e-5);
  close('steel mass, joints not rigid', F.steelMass(F.floater({ rigid: false })) / 1e3, F.steelMass(F.floater()) / 1e3, 1e-9);
  var mr = F.modes(F.floater({ rigid: false }), 8);
  close('mode mass total, joints not rigid', mr.mass / 1e3, F.steelMass(F.floater()) / 1e3, 1e-9);

  /* free-body modes are told apart from real ones at extreme material values too */
  [[200e9, 79.3e9], [200e9, 0.5e9], [1000e9, 400e9], [1e9, 0.4e9], [200e9, 5e9], [70e9, 26e9]].forEach(function (eg) {
    var m = F.floater({ E: eg[0], G: eg[1] }), r = F.modes(m, 14), nr = r.modes.filter(function (x) { return x.rigid; }).length, el = r.modes.filter(function (x) { return !x.rigid; });
    ok('E ' + eg[0] / 1e9 + ' GPa, G ' + eg[1] / 1e9 + ' GPa: six free-body modes and ' + el.length + ' real ones from ' + (el[0] ? el[0].f.toPrecision(3) : '-') + ' Hz', nr === 6 && el.length >= 8 && el[0].f > 0);
  });
})();

/* 10. mass matrix with shear: stocky pinned-pinned tube against the closed-form Timoshenko frequency */
(function () {
  var s = F.tube(12.5, 0.05), L = 35, n = 16, rho = 7850, nodes = [], elems = [], i;
  for (i = 0; i <= n; i++) nodes.push({ x: L * i / n, y: 0, z: 0 });
  for (i = 0; i < n; i++) elems.push({ a: i, b: i + 1, sec: 0, member: 0 });
  var m = { nodes: nodes, elems: elems, secs: [s], E: E, G: G, rho: rho, supports: [{ n: 0, fix: [1, 1, 1, 1, 0, 0] }, { n: n, fix: [0, 1, 1, 0, 0, 0] }] };
  var r = F.modes(m, 6), k = PI / L, kg = G * s.Asz;
  var A2 = rho * rho * s.Iy * s.A / kg, B2 = rho * s.A + rho * s.Iy * k * k + rho * E * s.Iy * s.A * k * k / kg, C2 = E * s.Iy * Math.pow(k, 4);
  var om2 = (B2 - Math.sqrt(B2 * B2 - 4 * A2 * C2)) / (2 * A2), ref = Math.sqrt(om2) / (2 * PI), eb = k * k / (2 * PI) * Math.sqrt(E * s.Iy / (rho * s.A));
  console.log('     stocky tube 12.5 m across, 35 m long, pinned at both ends: ' + r.modes[0].f.toFixed(3) + ' Hz, closed form with shear ' + ref.toFixed(3) + ' Hz (slender-beam formula ' + eb.toFixed(2) + ' Hz)');
  close('stocky pinned-pinned tube, first frequency with shear and rotary inertia', r.modes[0].f, ref, 2e-3);
})();

console.log('\n' + pass + ' passed, ' + failn + ' failed');
process.exit(failn ? 1 : 0);
