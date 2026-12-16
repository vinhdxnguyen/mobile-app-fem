// The result picker on every screen: every 2D example and a set of drawn sketches, every plate, shell and solid example with
// each support choice, and the floater with each strut kind and set-up. Each solve must give finite values for every result
// offered, and a component that cannot arise must be refused with its reason.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-results-all.js
const H2 = require('./harness'), HS = require('./harnessS'), H3 = require('./harness3d');
let pass = 0, fail = 0;
const seen = [];
function ok(c, name, extra) { if (c) pass++; else { fail++; console.log('FAIL', name, extra === undefined ? '' : extra); } }
const fin = (a) => Array.from(a).every((x) => Number.isFinite(x));
function change(t, id, v) { const s = t.doc.getElementById(id); s.value = v; s.dispatchEvent(new t.win.Event('change', { bubbles: true })); return s; }
async function until(fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; }

/* ---------- 2D: the examples and drawn sketches of each kind ---------- */
function arc(c, r, a0, a1, n) { const p = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; p.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]); } return p; }
const SKETCH = {
  'simply supported beam, line load': { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [6, 0]] }], supports: [{ id: 2, x: 0, y: 0, type: 'pin' }, { id: 3, x: 6, y: 0, type: 'rollerY' }], ploads: [], dloads: [{ id: 4, prim: 1, w: 5, dir: 'down' }] },
  'arch, load at the crown': { prims: [{ id: 1, kind: 'arc', pts: arc([2, 0], 2, Math.PI, 0, 24), r: 2 }], supports: [{ id: 2, x: 0, y: 0, type: 'pin' }, { id: 3, x: 4, y: 0, type: 'pin' }], ploads: [{ id: 4, x: 2, y: 2, fx: 0, fy: -10, m: 0 }], dloads: [] },
  'free curve, clamp, end load and moment': { prims: [{ id: 1, kind: 'free', pts: Array.from({ length: 21 }, (_, i) => [i * 0.2, 0.6 * Math.sin(i / 3)]) }], supports: [{ id: 2, x: 0, y: 0, type: 'clamp' }], ploads: [{ id: 3, x: 4, y: 0.6 * Math.sin(20 / 3), fx: 3, fy: -5, m: 2 }], dloads: [] },
  'ring under pressure': { prims: [{ id: 1, kind: 'circle', pts: arc([0, 0], 1.5, -Math.PI / 2, 1.5 * Math.PI, 64).slice(0, 64), closed: true, c: [0, 0], r: 1.5 }], supports: [{ id: 2, x: 0, y: -1.5, type: 'pin' }, { id: 3, x: 1.5, y: 0, type: 'rollerY' }], ploads: [], dloads: [{ id: 4, prim: 1, w: 8, dir: 'normal' }] },
  'braced frame, side load, side roller': { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [0, 3]] }, { id: 2, kind: 'line', pts: [[0, 3], [4, 3]] }, { id: 3, kind: 'line', pts: [[4, 3], [4, 0]] }, { id: 4, kind: 'line', pts: [[0, 0], [4, 3]] }],
    supports: [{ id: 5, x: 0, y: 0, type: 'pin' }, { id: 6, x: 4, y: 0, type: 'rollerX' }, { id: 9, x: 4, y: 3, type: 'rollerY' }], ploads: [{ id: 7, x: 0, y: 3, fx: 10, fy: 0, m: 0 }], dloads: [{ id: 8, prim: 2, w: 4, dir: 'down' }] },
  'pulled tie, axial only': { prims: [{ id: 1, kind: 'line', pts: [[0, 0], [3, 0]] }], supports: [{ id: 2, x: 0, y: 0, type: 'pin' }, { id: 3, x: 3, y: 0, type: 'rollerY' }], ploads: [{ id: 4, x: 3, y: 0, fx: 20, fy: 0, m: 0 }], dloads: [] }
};
async function check2D(t, name) {
  t.click('#bSolve'); await t.wait(30);
  const r = t.ui().result;
  ok(t.ui().mode === 'result' && !!r, '2D ' + name + ' solves', t.text('toastText'));
  if (!r) return;
  const sel = t.doc.getElementById('resField'), ids = Array.from(sel.options).map((o) => o.value);
  ok(ids.length === 13 && !t.hidden('resField'), '2D ' + name + ' picker shows thirteen choices', ids.length);
  let live = 0, refused = 0;
  for (const id of ids) {
    const before = sel.value; change(t, 'resField', id);
    if (sel.value !== id) { refused++; ok(before === sel.value && /zero/.test(t.text('toastText')), '2D ' + name + ' ' + id + ' refused with a reason', t.text('toastText')); continue; }
    live++;
    const txt = t.text('resMax');
    ok(txt && !/NaN|undefined|Infinity/.test(txt) && (id === 'u' ? /mm/ : /MPa/).test(txt), '2D ' + name + ' ' + id + ' readout', txt);
    if (id !== 'u') { const P = r.peak[id]; ok(P && [P.hi, P.lo, P.v].filter((x) => x !== undefined).every(Number.isFinite), '2D ' + name + ' ' + id + ' finite peaks', JSON.stringify(P && [P.hi, P.lo])); }
    t.ui().anim = 1; t.frame && t.frame();
  }
  ok(live === 9 && refused === 4, '2D ' + name + ' nine results and four refused', live + ' ' + refused);
  ok(r.elems.every((e) => e.ss.every((s) => ['vm', 'top', 'low', 'ax', 'bend', 'sh', 'p1', 'p3'].every((k) => Number.isFinite(s[k])))), '2D ' + name + ' stresses finite in every element');
  change(t, 'resField', 'u');
  ok(t.errors.length === 0, '2D ' + name + ' no errors', t.errors);
  seen.push('2D ' + name);
}

/* ---------- plates, shells and solids ---------- */
const IDS = ['plate', 'panel', 'roof', 'tank', 'box', 'beam', 'hole', 'pipe'];
async function checkS(t, name) {
  const api = t.api();
  api.solve();
  const got = await until(() => (!!t.ui().result && !api.busy()) || (!api.busy() && !t.doc.getElementById('toastS').hidden && !t.ui().result));
  const r = t.ui().result;
  if (!r) { seen.push('3D ' + name + ' (refused: ' + t.doc.getElementById('toastS').textContent + ')'); return false; }
  ok(got, '3D ' + name + ' solves');
  const sel = t.doc.getElementById('resSField'), ids = Array.from(sel.options).map((o) => o.value);
  ok(ids.length === 10 && !t.hidden('resSField'), '3D ' + name + ' picker shows ten choices', ids.length);
  const faces = t.ex().kind === 'shell' ? [1, 0, -1] : [1];
  let refused = 0;
  for (const id of ids) {
    change(t, 'resSField', id);
    if (sel.value !== id) { refused++; ok(/zero/.test(t.doc.getElementById('toastS').textContent), '3D ' + name + ' ' + id + ' refused with a reason'); continue; }
    for (const f of faces) {
      if (faces.length > 1) t.click('#faceS [data-face="' + f + '"]');
      const txt = t.text('resSMax');
      ok(txt && !/NaN|undefined|Infinity/.test(txt), '3D ' + name + ' ' + id + ' face ' + f + ' readout', txt);
      if (id !== 'u' && id !== 'vm') { const g = r.field.get(id, f); ok(fin(g.v) && Number.isFinite(g.hi) && Number.isFinite(g.lo), '3D ' + name + ' ' + id + ' face ' + f + ' finite'); }
    }
    api.draw();
  }
  change(t, 'resSField', 'vm');
  ok(t.errors.length === 0, '3D ' + name + ' no errors', t.errors);
  seen.push('3D ' + name + (refused ? ' (' + refused + ' components cannot arise, refused with a reason)' : ''));
  return true;
}

/* ---------- the floater ---------- */
const THRUST = { supports: [['c0:0', 'water'], ['c1:0', 'water'], ['c2:0', 'water'], ['c3:0', 'water'], ['c1:2', 'hold']], loads: [{ key: 'c0:6', kind: 'F', axis: 0, val: 2.5 }, { key: 'c0:6', kind: 'M', axis: 1, val: 338 }] };
const FL = {
  'thrust afloat, beam struts': { strut: 'beam', rigid: true, ...THRUST },
  'thrust afloat, bar struts': { strut: 'bar', rigid: true, ...THRUST },
  'thrust afloat, no struts': { strut: 'off', rigid: true, ...THRUST },
  'thrust afloat, no rigid joints': { strut: 'beam', rigid: false, ...THRUST },
  'dry on keel blocks, own weight': { strut: 'beam', rigid: true, supports: [['c1:0', 'roller'], ['c2:0', 'roller'], ['c3:0', 'roller'], ['c1:0', 'hold']], loads: [], gravity: true },
  'clamped column, line loads on a pontoon and a strut': { strut: 'beam', rigid: true, supports: [['c1:0', 'clamp'], ['c2:0', 'pin'], ['c3:0', 'pin']], loads: [{ key: 'c0:6', kind: 'F', axis: 2, val: -3 }],
    dloads: [{ member: 'pon0', axis: 2, val: -200 }, { member: 'strut1', axis: 1, val: 50 }] },
  'bar struts with a load across one': { strut: 'bar', rigid: true, supports: [['c1:0', 'pin'], ['c2:0', 'pin'], ['c3:0', 'pin']], loads: [], dloads: [{ member: 'strut0', axis: 2, val: -100 }], gravity: true },
  'twisting moment at the tower': { strut: 'beam', rigid: true, supports: [['c1:0', 'clamp'], ['c2:0', 'clamp'], ['c3:0', 'clamp']], loads: [{ key: 'c0:6', kind: 'M', axis: 2, val: 50 }] }
};
function floaterState(c) {
  const g0 = (t) => ({ t, mat: 'steel', E: 200, G: 79.3, rho: 7850, fy: 355, nS: 0, aS: 100, nB: 0, tB: 12 });
  return { v: 1, open: true, opts: { g: { cc: g0(50), oc: g0(50), pon: g0(50), st: g0(25) }, strut: c.strut, rigid: c.rigid }, supports: c.supports.map((q) => ({ key: q[0], type: q[1] })),
    loads: c.loads || [], dloads: c.dloads || [], gravity: !!c.gravity, mesh: false, az: -0.62, el: 0.44, clip: { on: false, axis: 1, pos: 0, sgn: 1 } };
}
async function check3D(t, name) {
  if (!t.ui().on) { t.click('#b3Open'); await t.wait(80); }
  t.click('#b3Solve'); t.ui().anim = 1;
  const r = t.ui().result;
  ok(t.ui().mode === 'result' && !!r, 'floater ' + name + ' solves', t.text('toast3'));
  if (!r) return;
  const sel = t.doc.getElementById('res3Field'), ids = Array.from(sel.options).map((o) => o.value);
  ok(ids.length === 9 && !t.hidden('o3Result'), 'floater ' + name + ' picker shows nine choices', ids.length);
  let refused = 0;
  for (const id of ids) {
    change(t, 'res3Field', id);
    if (sel.value !== id) { refused++; ok(/is zero here/.test(t.text('toast3')), 'floater ' + name + ' ' + id + ' refused with a reason', t.text('toast3')); continue; }
    t.frame();
    const txt = t.text('res3Max');
    ok(txt && !/NaN|undefined|Infinity/.test(txt) && (id === 'u' ? /mm/ : /MPa/).test(txt), 'floater ' + name + ' ' + id + ' readout', txt);
    if (id !== 'u') ok(fin(t.ui().ss.v) && t.ui().ss.hi >= t.ui().ss.lo, 'floater ' + name + ' ' + id + ' finite on every surface point');
  }
  ok(refused === 3, 'floater ' + name + ' three components cannot arise in a beam', refused);
  t.click('#b3Details'); ok(/Stress in the member walls/.test(t.text('det3Body')) && !/NaN/.test(t.text('det3Body')), 'floater ' + name + ' details list the stresses'); t.click('#details3 [data-x3]');
  ok(t.errors.length === 0, 'floater ' + name + ' no errors', t.errors);
  seen.push('Floater ' + name);
}

(async () => {
  let t = H2.open(); await t.wait(100);
  for (const ex of ['cantilever', 'portal', 'ring']) { t.click('#bMenu'); t.click('[data-ex="' + ex + '"]'); await check2D(t, 'example ' + ex); }
  // the same cantilever with each section in the list
  t.click('#bMenu'); t.click('[data-ex="cantilever"]');
  const pre = t.doc.getElementById('preset');
  for (let i = 0; i < pre.options.length; i++) { if (!pre.options[i].value) continue; change(t, 'preset', pre.options[i].value); await check2D(t, 'cantilever, section ' + pre.options[i].textContent); }
  t.close();
  for (const name of Object.keys(SKETCH)) {
    const s = Object.assign({ nextId: 20 }, SKETCH[name]);
    t = H2.open({ storage: { 'femsketch.v1': JSON.stringify({ S: s, cfg: { E: 210, A: 28.5, I: 1943, rho: 7850, rhoSet: true, h: 20, hSet: true, field: 'u', grid: 0.5, gridSnap: true, askFit: true } }) } });
    await t.wait(100);
    ok(t.S().prims.length === s.prims.length, '2D sketch ' + name + ' loads', t.S().prims.length);
    await check2D(t, 'sketch: ' + name);
    t.close();
  }

  for (const id of IDS) {
    t = HS.open({ storage: { 'femsketch3s.v1': JSON.stringify({ v: 1, id, open: true, level: 0, mesh: false, field: 'vm' }) } }); await t.wait(20);
    ok(t.ui().on && t.S().id === id, '3D ' + id + ' opens');
    await checkS(t, id + ', starting set-up');
    // each support choice on each region, one at a time, from the starting set-up
    const regs = t.ex().regions.filter((g) => g.sup && g.sup.length > 1);
    for (const g of regs) {
      const was = t.cfg().sup[g.name];
      for (const s of g.sup) {
        if (s.k === was) continue;
        t.cfg().sup[g.name] = s.k; t.api().changed(2);
        await checkS(t, id + ', ' + g.name + ' ' + s.label);
      }
      t.cfg().sup[g.name] = was; t.api().changed(2);
    }
    t.close();
  }

  for (const name of Object.keys(FL)) {
    t = H3.open({ storage: { 'femsketch3d.v1': JSON.stringify(floaterState(FL[name])) } }); await t.wait(60);
    await check3D(t, name);
    t.close();
  }

  console.log('\nCovered:\n- ' + seen.join('\n- '));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
