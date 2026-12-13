// Checks the vibration modes against closed-form results for beams, rods and rings.
const FEM = require('/home/user/fem/src/core.js');
let fails = 0, n = 0;
const quiet = process.argv.includes('-q');
function ok(name, cond, extra) { n++; if (!cond) { fails++; console.log('FAIL', name, extra || ''); } else if (!quiet) console.log('ok  ', name, extra || ''); }
function close(name, got, want, rel) { const e = Math.abs(got - want) / Math.abs(want); ok(name, e <= (rel || 1e-3), `got ${got.toPrecision(7)} want ${want.toPrecision(7)} (off by ${(100 * e).toExponential(1)} %)`); }

const E = 210e9, A = 28.5e-4, I = 1943e-8, rho = 7850, cb = Math.sqrt(E * I / (rho * A)), ca = Math.sqrt(E / rho);
const M = (o) => Object.assign({ prims: [], supports: [], ploads: [], dloads: [], E, A, I, rho }, o);
const line = (id, a, b) => ({ id, kind: 'line', pts: [a, b], closed: false });
const fb = (bl, L) => bl * bl / (2 * Math.PI * L * L) * cb;              // bending mode from its beta*L
const CF = [1.8751040687, 4.6940911330, 7.8547574382, 10.9955407349, 14.1371683910];   // clamped-free
const CC = [4.7300407449, 7.8532046241, 10.9956078380, 14.1371654913];                 // clamped-clamped and free-free
const CP = [3.9266023120, 7.0685827456, 10.2101761228, 13.3517687778];                 // clamped-pinned and pinned-free
const table = [];
function note(name, r, exact) { table.push({ name, fe: r.modes.map((m) => m.f), exact, r }); }
function sane(name, r) {
  ok(name + ': runs', r.ok, r.msg);
  if (!r.ok) return false;
  ok(name + ': converged', r.converged, `iters ${r.iters} change ${r.change}`);
  ok(name + ': every mode says it is settled', r.modes.every((m) => m.err <= 1e-8) && r.change <= 1e-8, r.modes.map((m) => m.err.toExponential(1)).join(' '));
  ok(name + ': ascending', r.modes.every((m, i) => !i || m.f >= r.modes[i - 1].f * (1 - 1e-9)));
  ok(name + ': shapes sized to 1', r.modes.every((m) => { let mx = 0; m.shape.forEach((s) => s.forEach((p) => { if (p[4] > mx) mx = p[4]; })); return Math.abs(mx - 1) < 1e-9; }));
  return true;
}

// 1. cantilever, 4 m: bending modes and the first axial mode
{
  const L = 4, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }] }), 6);
  if (sane('cantilever', r)) {
    const exact = [fb(CF[0], L), fb(CF[1], L), fb(CF[2], L), ca / (4 * L), fb(CF[3], L), fb(CF[4], L)];
    ok('cantilever: nothing loose', r.nrig === 0);
    close('cantilever bending 1', r.modes[0].f, exact[0], 1e-4);
    close('cantilever bending 2', r.modes[1].f, exact[1], 1e-4);
    close('cantilever bending 3', r.modes[2].f, exact[2], 5e-4);
    close('cantilever axial 1 = c/4L', r.modes[3].f, exact[3], 1e-3);
    close('cantilever bending 4', r.modes[4].f, exact[4], 2e-3);
    close('cantilever bending 5', r.modes[5].f, exact[5], 5e-3);
    close('cantilever mass', r.mass, rho * A * L, 1e-12);
    // first mode shape against the exact one: w(x) = cosh bx - cos bx - s (sinh bx - sin bx)
    const b = CF[0] / L, sg = (Math.cosh(CF[0]) + Math.cos(CF[0])) / (Math.sinh(CF[0]) + Math.sin(CF[0]));
    const w = (x) => Math.cosh(b * x) - Math.cos(b * x) - sg * (Math.sinh(b * x) - Math.sin(b * x)), wL = w(L);
    let worst = 0; r.modes[0].shape.forEach((s) => s.forEach((p) => { worst = Math.max(worst, Math.abs(Math.abs(p[3]) - Math.abs(w(p[0]) / wL)), Math.abs(p[2])); }));
    ok('cantilever first shape matches the exact curve', worst < 1e-4, 'worst ' + worst.toExponential(2));
    ok('cantilever first shape peaks at the tip', Math.abs(r.modes[0].at[0] - L) < 1e-9);
    note('Cantilever 4 m (clamped-free)', r, exact);
  }
}
// 2. the same cantilever drawn at an angle gives the same answers
{
  const L = 4, c = Math.cos(0.6), s = Math.sin(0.6);
  const r = FEM.modes(M({ prims: [line(1, [1, 2], [1 + L * c, 2 + L * s])], supports: [{ x: 1, y: 2, type: 'clamp' }] }), 4);
  if (sane('inclined cantilever', r)) { close('inclined cantilever bending 1', r.modes[0].f, fb(CF[0], L), 1e-4); close('inclined cantilever axial', r.modes[3].f, ca / (4 * L), 1e-3); }
}
// 3. simply supported (pin + roller), 6 m: n^2 pi / (2 L^2) sqrt(EI / rho A)
{
  const L = 6, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'pin' }, { x: L, y: 0, type: 'rollerY' }] }), 5);
  if (sane('simply supported', r)) {
    const exact = [1, 2, 3, 4].map((k) => k * k * Math.PI / (2 * L * L) * cb).concat([ca / (4 * L)]).sort((a, b) => a - b);   // the roller lets the far end slide, so the rod mode c/4L is in the list too
    exact.forEach((f, k) => close('simply supported mode ' + (k + 1), r.modes[k].f, f, [1e-4, 1e-4, 5e-4, 1e-3, 2e-3][k]));
    note('Simply supported 6 m (pin + roller)', r, exact);
  }
}
// 4. clamped at both ends, 5 m, with the axial mode n c / 2L
{
  const L = 5, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }, { x: L, y: 0, type: 'clamp' }] }), 5);
  if (sane('clamped-clamped', r)) {
    const exact = [fb(CC[0], L), fb(CC[1], L), fb(CC[2], L), ca / (2 * L), fb(CC[3], L)].sort((a, b) => a - b);
    exact.forEach((f, k) => close('clamped-clamped mode ' + (k + 1), r.modes[k].f, f, [1e-4, 3e-4, 1e-3, 5e-3, 5e-3][k]));
    note('Clamped at both ends 5 m', r, exact);
  }
}
// 5. clamped + roller (propped cantilever), 5 m
{
  const L = 5, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }, { x: L, y: 0, type: 'rollerY' }] }), 3);
  if (sane('clamped-pinned', r)) { const exact = [fb(CP[0], L), fb(CP[1], L), ca / (4 * L)]; exact.forEach((f, k) => close('clamped-pinned mode ' + (k + 1), r.modes[k].f, f, [1e-4, 3e-4, 1e-3][k])); note('Clamped + roller 5 m', r, exact); }
}
// 6. no supports at all: three free-body motions left out, then the free-free beam
{
  const L = 4, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])] }), 5);
  if (sane('free-free', r)) {
    ok('free-free: three free-body motions', r.nrig === 3, r.nrig);
    const exact = [fb(CC[0], L), fb(CC[1], L), fb(CC[2], L), ca / (2 * L), fb(CC[3], L)].sort((a, b) => a - b);
    exact.forEach((f, k) => close('free-free mode ' + (k + 1), r.modes[k].f, f, [1e-4, 3e-4, 1e-3, 5e-3, 5e-3][k]));
    note('Free beam 4 m, no supports', r, exact);
  }
}
// 7. one pin only: the beam can still swing about it (one free-body motion), then pinned-free
{
  const L = 4, r = FEM.modes(M({ prims: [line(1, [0, 0], [L, 0])], supports: [{ x: 0, y: 0, type: 'pin' }] }), 3);
  if (sane('pinned-free', r)) {
    ok('pinned-free: one free-body motion', r.nrig === 1, r.nrig);
    close('pinned-free bending 1', r.modes[0].f, fb(CP[0], L), 1e-4); close('pinned-free bending 2', r.modes[1].f, fb(CP[1], L), 3e-4);
  }
}
// 8. one roller only: two free-body motions
{
  const r = FEM.modes(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'rollerY' }] }), 2);
  if (sane('roller only', r)) ok('roller only: two free-body motions', r.nrig === 2, r.nrig);
}
// 9. free ring, R = 1.5 m: in-plane bending pairs n = 2, 3, 4 and the breathing mode
{
  const R = 1.5, wr = (k) => Math.sqrt(k * k * (k * k - 1) * (k * k - 1) / (k * k + 1)) * cb / (R * R) / (2 * Math.PI);
  const ring = { id: 1, kind: 'circle', pts: FEM.circlePts([0, 0], R, 64, 0), closed: true, c: [0, 0], r: R };
  const r = FEM.modes(M({ prims: [ring] }), 6);
  if (sane('free ring', r)) {
    ok('free ring: three free-body motions', r.nrig === 3, r.nrig);
    const exact = [wr(2), wr(2), wr(3), wr(3), wr(4), wr(4)];
    exact.forEach((f, k) => close('free ring mode ' + (k + 1) + ' (n = ' + (2 + (k >> 1)) + ')', r.modes[k].f, f, 1.5e-2));
    close('free ring: the two n = 2 modes agree', r.modes[1].f, r.modes[0].f, 1e-6);
    note('Free ring R = 1.5 m', r, exact);
  }
  const thin = FEM.modes(M({ prims: [ring], A: 28.5e-4, I: 1943e-8 / 100 }), 2);   // a thinner ring follows the bending formula more closely
  if (sane('thin free ring', thin)) close('thin free ring n = 2', thin.modes[0].f, wr(2) / 10, 3e-3);
}
// 10. two separate free beams: six free-body motions, each beam's modes show up
{
  const r = FEM.modes(M({ prims: [line(1, [0, 0], [4, 0]), line(2, [0, 2], [3, 2])] }), 3);
  if (sane('two loose beams', r)) {
    ok('two loose beams: six free-body motions', r.nrig === 6, r.nrig);
    const exact = [fb(CC[0], 4), fb(CC[0], 3), fb(CC[1], 4)].sort((a, b) => a - b);
    exact.forEach((f, k) => close('two loose beams mode ' + (k + 1), r.modes[k].f, f, 1e-3));
  }
}
// 11. a portal frame (fixed feet): symmetric frame gives sway first; results hold when the mesh is refined by hand
{
  const prims = [line(1, [0, 0], [0, 3]), line(2, [0, 3], [5, 3]), line(3, [5, 3], [5, 0])];
  const r = FEM.modes(M({ prims, supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 5, y: 0, type: 'clamp' }] }), 6);
  if (sane('portal', r)) {
    // the same frame drawn as 0.125 m pieces joined end to end, which the mesher cuts much finer
    const cut = []; let id = 10;
    for (let y = 0; y < 3 - 1e-9; y += 0.125) { cut.push(line(id++, [0, y], [0, y + 0.125]), line(id++, [5, y], [5, y + 0.125])); }
    for (let x = 0; x < 5 - 1e-9; x += 0.125) cut.push(line(id++, [x, 3], [x + 0.125, 3]));
    const f = FEM.modes(M({ prims: cut, supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 5, y: 0, type: 'clamp' }] }), 6);
    ok('portal: finer mesh has more elements', f.ok && f.nElems > 2 * r.nElems, `${r.nElems} -> ${f.nElems}`);
    r.modes.forEach((m, k) => close('portal mode ' + (k + 1) + ' holds under a finer mesh', m.f, f.modes[k].f, [1e-4, 2e-4, 5e-4, 1e-3, 2e-3, 3e-3][k]));
    const s0 = r.modes[0].shape; let sx = 0, sy = 0; s0.forEach((s) => s.forEach((p) => { sx += Math.abs(p[2]); sy += Math.abs(p[3]); }));
    ok('portal: first mode is a sideways sway', sx > 3 * sy, `sum |dx| ${sx.toFixed(1)} sum |dy| ${sy.toFixed(1)}`);
    note('Portal frame 5 x 3 m, clamped feet (no closed form: compared with a 4x finer mesh)', r, f.modes.map((m) => m.f));
  }
}
// 12. density and stiffness scale the way the formula says
{
  const base = FEM.modes(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }] }), 2);
  const heavy = FEM.modes(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], rho: 4 * rho }), 2);
  const stiff = FEM.modes(M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], I: 4 * I }), 2);
  close('four times the density halves the frequency', heavy.modes[0].f, base.modes[0].f / 2, 1e-9);
  close('four times the stiffness doubles it', stiff.modes[0].f, base.modes[0].f * 2, 1e-9);
}
// 13. loads are ignored, and the sketch is left as it was
{
  const m1 = M({ prims: [line(1, [0, 0], [4, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }], ploads: [{ x: 4, y: 0, fx: 0, fy: -10, m: 0 }], dloads: [{ prim: 1, w: 5, dir: 'down' }] });
  const before = JSON.stringify(m1), r = FEM.modes(m1, 2);
  close('loads do not change the frequency', r.modes[0].f, fb(CF[0], 4), 1e-4);
  ok('model untouched', JSON.stringify(m1) === before);
}
// 14. refusals
{
  ok('empty sketch refused', FEM.modes(M({}), 6).error === 'empty');
  const tiny = FEM.modes(M({ prims: [line(1, [0, 0], [1, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }] }), 500);
  ok('asking for more modes than exist gives what exists', tiny.ok && tiny.modes.length === tiny.neq, tiny.ok ? `${tiny.modes.length} of ${tiny.neq}` : tiny.msg);
  ok('all of them converge', tiny.ok && tiny.converged && tiny.modes.every((m) => m.err < 1e-8));
}
// 15. a member short next to the rest still gets its own bending mode: T shape with a 0.6 m stub on a 6 m beam
{
  const r = FEM.modes(M({ prims: [line(1, [0, 0], [6, 0]), line(2, [3, 0], [3, 0.6])], supports: [{ x: 0, y: 0, type: 'clamp' }, { x: 6, y: 0, type: 'clamp' }] }), 3);
  if (sane('stub', r)) { const stubEls = r.elems.filter((e) => e.prim === 2).length; ok('short member cut into 4 or more pieces', stubEls >= 4, stubEls); }
}
// 16. a big sketch stays quick: 12 circles in a row touching, 2 supports
{
  const prims = []; for (let i = 0; i < 12; i++) prims.push({ id: i + 1, kind: 'circle', pts: FEM.circlePts([2 * i, 0], 1, 64, 0), closed: true, c: [2 * i, 0], r: 1 });
  const t0 = Date.now(), r = FEM.modes(M({ prims, supports: [{ x: -1, y: 0, type: 'clamp' }, { x: 23, y: 0, type: 'pin' }] }), 6), ms = Date.now() - t0;
  if (sane('chain of rings', r)) ok('chain of rings solved quickly', ms < 4000, `${r.nElems} elements, ${r.neq} unknowns, ${r.iters} iterations, ${ms} ms`);
}

// 16b. the work is capped, so the page cannot stand still for long: far too large sketches are refused at once, and a speck is ignored
{
  const spokes = []; for (let i = 0; i < 200; i++) { const a = 2 * Math.PI * i / 200; spokes.push(line(i + 1, [0, 0], [5 * Math.cos(a), 5 * Math.sin(a)])); }
  let t0 = Date.now(), r = FEM.modes(M({ prims: spokes, supports: [{ x: 0, y: 0, type: 'clamp' }] }), 6);
  ok('200 spokes: refused as too large, quickly', !r.ok && r.error === 'toobig' && Date.now() - t0 < 3000, (r.ok ? 'ran' : r.error) + ' in ' + (Date.now() - t0) + ' ms');
  const bars = []; for (let i = 0; i < 100; i++) bars.push(line(i + 1, [i * 0.5, 0], [i * 0.5, 3 + i * 0.0005]));
  t0 = Date.now(); r = FEM.modes(M({ prims: bars }), 6);
  ok('100 loose bars of nearly equal length: stops within seconds, no wrong numbers', (!r.ok && r.error === 'toobig' || r.ok && r.modes.every((m) => m.rough)) && Date.now() - t0 < 8000, (r.ok ? 'ran' : r.error) + ' in ' + (Date.now() - t0) + ' ms');
  const near = []; const sup = []; for (let i = 0; i < 30; i++) { near.push(line(i + 1, [i * 0.5, 0], [i * 0.5, 3 + i * 0.001])); }
  r = FEM.modes(M({ prims: near }), 6);
  ok('30 loose bars 1 mm apart in length: answers, marked rough, says why', r.ok && !r.converged && r.cut === true && r.modes.some((m) => m.rough), r.ok ? '' : r.error);
  const alone = FEM.modes(M({ prims: [line(1, [0, 0], [10, 0])], supports: [{ x: 0, y: 0, type: 'clamp' }] }), 6);
  r = FEM.modes(M({ prims: [line(1, [0, 0], [10, 0]), line(2, [5, 1], [5, 1.001])], supports: [{ x: 0, y: 0, type: 'clamp' }] }), 6);
  ok('a speck beside the beam plays no part', r.ok && r.nrig === 0 && r.cut === false && r.modes.every((m, i) => Math.abs(m.f - alone.modes[i].f) <= 1e-9 * m.f), r.ok ? r.modes[0].f + ' ' + alone.modes[0].f : r.error);
  ok('an ordinary result is not cut short', alone.ok && alone.cut === false && alone.converged);
}

// 17. hard sketches (hard-cases.js) against values from a separately written solver in extended precision (xhard.py wrote hard-ref.json)
{
  const H = require('./hard-cases.js')(FEM), ref = require('./hard-ref.json');
  let worst = 0, rough = 0, refused = 0;
  Object.keys(H.cases).forEach((name) => {
    const r = FEM.modes(Object.assign({ ploads: [], dloads: [] }, H.base, H.cases[name]), 6), want = ref[name];
    if (!want) { ok('hard: ' + name + ' has a reference value', false); return; }
    if (want.refused) { refused++; ok('hard: ' + name + ': refused, with a reason', !r.ok && /cannot be trusted/.test(r.msg), r.ok ? 'gave ' + r.modes[0].f : ''); return; }
    ok('hard: ' + name + ': runs', r.ok, r.msg); if (!r.ok) return;
    ok('hard: ' + name + ': ' + want.zero + ' free-body motions left out', r.nrig === want.zero, 'got ' + r.nrig);
    let off = 0, honest = true;
    r.modes.forEach((m, i) => { const e = Math.abs(m.f - want.f[i]) / want.f[i]; if (e > off) off = e; if (e > Math.max(10 * m.err / 2, 1e-9)) honest = false; if (!m.rough && e > 1e-5) honest = false; });
    ok('hard: ' + name + ': within what the app itself estimates' + (r.converged ? '' : ' (marked rough)'), honest, 'off by ' + off.toExponential(1) + ', estimate ' + (r.change / 2).toExponential(1));
    if (r.converged) worst = Math.max(worst, off); else { rough++; ok('hard: ' + name + ': the rough ones are marked', r.modes.some((m) => m.rough) && r.modes.every((m) => m.rough === !(m.err <= 1e-5))); }
  });
  ok('hard: unmarked results are right to 1e-6', worst <= 1e-6, 'worst ' + worst.toExponential(1));
  ok('hard: the set holds marked and refused cases too', rough >= 3 && refused >= 1, rough + ' rough, ' + refused + ' refused');
  if (process.argv.includes('--table')) console.log('\nhard sketches: ' + Object.keys(H.cases).length + ' cases, worst difference among unmarked results ' + worst.toExponential(1) + ', ' + rough + ' marked rough, ' + refused + ' refused');
}

if (process.argv.includes('--table')) {
  table.forEach((t) => {
    console.log('\n' + t.name + '  [' + t.r.nElems + ' elements, ' + t.r.iters + ' iterations' + (t.r.nrig ? ', ' + t.r.nrig + ' free-body motions left out' : '') + ']');
    console.log('  app   Hz: ' + t.fe.slice(0, t.exact.length).map((f) => f.toFixed(2).padStart(9)).join(''));
    console.log('  exact Hz: ' + t.exact.map((f) => f.toFixed(2).padStart(9)).join(''));
    console.log('  off by %: ' + t.exact.map((f, i) => (100 * (t.fe[i] - f) / f).toFixed(3).padStart(9)).join(''));
  });
}
console.log(`\n${n - fails}/${n} passed`);
process.exit(fails ? 1 : 0);
