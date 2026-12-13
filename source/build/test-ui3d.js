// Checks of the 3D floater screen, run on the built page in jsdom with a real canvas behind it.
// usage: NODE_PATH=<folder with jsdom and @napi-rs/canvas>/node_modules node test-ui3d.js [built page]
const { open } = require('./harness3d');
const file = process.argv[2];
let pass = 0, fail = 0;
function ok(name, cond, info) { if (cond) pass++; else { fail++; console.log('FAIL', name, info === undefined ? '' : info); } }
function near(name, a, b, tol) { ok(name, Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), a + ' vs ' + b); }
const O = (o) => Object.assign({ file }, o || {});
function painted(t) {   // how many pixels of the 3D canvas are drawn
  const s = t.surface(), d = s.getContext('2d').getImageData(0, 0, s.width, s.height).data; let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
  return n / (s.width * s.height);
}

(async () => {
  // ---------- A. opening, the ready-made case, solve, the result ----------
  let t = open(O());
  await t.wait(40);
  ok('A the 2D app starts as before', !!t.win.FEMSketch && !t.doc.getElementById('app').classList.contains('m3d'));
  ok('A 3D button in the header', t.shown('#b3Open') && !t.shown('#tools3') && !t.shown('#opts3') && !t.shown('#b3Back'));
  ok('A 3D floater in the menu examples', !!t.doc.querySelector('#menu .btnrow #b3Ex'));
  t.click('#b3Open'); await t.wait(120);
  ok('A 3D screen is open', t.doc.getElementById('app').classList.contains('m3d') && t.shown('#tools3') && t.shown('#opts3') && t.shown('#cv3'));
  ok('A 2D controls are hidden', !t.shown('#tools') && !t.shown('#opts') && !t.shown('#bUndo') && !t.shown('#b3Open'));
  ok('A title says 3D floater', t.doc.querySelector('#top .brand').textContent === '3D floater');
  ok('A thrust case is loaded', t.S().supports.length === 5 && t.S().loads.length === 2 && !t.S().gravity);
  const M = t.api().model();
  ok('A model has ten members', M.members.length === 10 && M.nodes.length === 49 && M.elems.length === 51);
  t.frame();
  ok('A the floater is drawn', painted(t) > 0.12 && painted(t) < 0.7, painted(t));
  ok('A view row shows', !t.hidden('o3View') && t.hidden('o3Result'));
  t.click('#b3Solve'); t.ui().anim = 1; t.frame();
  ok('A solve gives a result', t.ui().mode === 'result' && !!t.ui().result && !t.hidden('o3Result'));
  ok('A bending only is on with water springs', t.ui().elastic === true && /Bending up to [\d.]+ mm/.test(t.text('res3Max')), t.text('res3Max'));
  ok('A water springs sit under the columns', t.S().supports.filter((q) => q.type === 'water').every((q) => /^c\d:0$/.test(q.key)));
  near('A hull bends about 27 mm', t.ui().maxShown * 1e3, 27.4, 0.03);
  near('A largest on the beam axes 26.7 mm', t.ui().maxNodeDisp * 1e3, 26.7, 0.01);
  ok('A scale shown ×200', t.text('res3Scale') === 'shown ×200', t.text('res3Scale'));
  const mf = t.ui().result.memberForces, strut = M.members.filter((m) => m.type === 'strut').map((m) => mf[m.id].N / 1e6);
  near('A strut 1 tension 5.0 MN', strut[0], 5.01, 0.01); near('A strut 2 compression', strut[1], -2.43, 0.02); near('A strut 3 the same', strut[2], strut[1], 1e-6);
  near('A horizontal reaction equals the thrust', t.ui().result.sums.r[0], -2.5e6, 1e-6);
  near('A centre column carries no axial force from the tilt', mf[M.members[0].id].N / 1e6, 0, 0.01);
  ok('A nothing near yield, no warning', mf[M.members.find((m) => m.key === 'strut0').id].sig < 150e6 && t.doc.getElementById('toast3').hidden);
  t.click('#b3ScaleUp'); ok('A scale steps up', t.ui().scale === 500 && t.text('res3Scale') === 'shown ×500');
  t.click('#b3ScaleDown'); t.click('#b3ScaleDown'); ok('A scale steps down', t.ui().scale === 100);
  t.click('#b3Details');
  const det = t.doc.getElementById('det3Body').textContent;
  ok('A details sheet opens', !t.hidden('details3') && !t.hidden('backdrop'));
  ok('A details list members, struts and reactions', /Pontoon/.test(det) && /Euler buckling load/.test(det) && /Sum of reactions/.test(det) && /cannot show/.test(det));
  ok('A details give the float motion at the tower base', /tilts 4\.\d+°, and the tower base moves 2\.\d+ m sideways and stays at its height/.test(det) && !/e-\d/.test(det.slice(0, 900)), det.slice(0, 600));
  ok('A details say what the bending is measured from and that the tilt is rough', /one rigid body/.test(det) && /Take the tilt as rough/.test(det) && /likely larger/.test(det));
  ok('A no fixing moment table without a clamp', !/Fixing moment/.test(det));
  t.click('#details3 [data-x3]'); ok('A details close', t.hidden('details3') && t.hidden('backdrop'));
  t.click('#t3Elastic'); t.ui().anim = 1; t.frame();
  ok('A with the float motion', t.ui().elastic === false && /Largest movement \d+ mm/.test(t.text('res3Max')) && t.ui().maxShown > 4, t.text('res3Max'));
  ok('A scale drops to life size', t.ui().scale === 1);
  t.click('#b3Replay'); await t.wait(60); ok('A replay runs', t.ui().anim > 0);
  ok('A no errors', t.errors.length === 0, t.errors);

  // ---------- B. turning, zooming, picking ----------
  t.click('#tools3 [data-m3="view"]'); await t.wait(30);
  const az0 = t.cam().az, el0 = t.cam().el, s0 = t.cam().s;
  t.drag([200, 300], [120, 260]);
  ok('B one finger turns the model', Math.abs(t.cam().az - az0) > 0.5 && Math.abs(t.cam().el - el0) > 0.2);
  t.pinch([150, 300], [250, 300], [100, 300], [300, 300]);
  near('B two fingers zoom', t.cam().s / s0, 2, 0.02);
  t.pinch([100, 300], [300, 300], [140, 340], [340, 340]);
  near('B two fingers move without zoom', t.cam().s / s0, 2, 0.02);
  t.click('#b3Fit'); near('B fit brings the view back', t.cam().s, s0, 1e-6); near('B fit resets the angle', t.cam().az, az0, 1e-9);
  t.frame(); t.tapNode('c0:6'); ok('B tapping a point names it', /Top of the centre column|centre column/i.test(t.text('toast3')), t.text('toast3'));
  ok('B result stays after turning', !!t.ui().result);

  // ---------- C. supports ----------
  t.click('#b3Menu'); ok('C model sheet opens', !t.hidden('model3'));
  t.click('#model3 [data-c3="empty"]'); ok('C empty case', t.S().supports.length === 0 && t.S().loads.length === 0 && t.hidden('model3') && !t.ui().result);
  t.click('#b3Solve'); ok('C solve without supports is refused', t.ui().mode !== 'result' && /support/i.test(t.text('toast3')), t.text('toast3'));
  t.click('#tools3 [data-m3="support"]'); ok('C support row', !t.hidden('o3Support') && t.doc.querySelector('[data-s3="pin"]').classList.contains('on'));
  t.tapNode('c1:0'); ok('C pin added', t.S().supports.length === 1 && t.S().supports[0].key === 'c1:0' && t.S().supports[0].type === 'pin');
  t.tapNode('c1:0'); ok('C a double tap does not undo the first tap', t.S().supports.length === 1);
  t.ui().lastAdd.t -= 2000; t.tapNode('c1:0'); ok('C a later second tap removes it', t.S().supports.length === 0);
  t.click('[data-s3="water"]'); t.tapNode('p0:1'); ok('C water spring refused on a pontoon', t.S().supports.length === 0 && /column/.test(t.text('toast3')));
  t.tapNode('c2:1'); ok('C water spring goes under that column', t.S().supports.length === 1 && t.S().supports[0].key === 'c2:0' && t.S().supports[0].type === 'water' && /under the column/.test(t.text('toast3')), t.text('toast3'));
  t.tapNode('c0:0'); t.tapNode('c1:6'); t.tapNode('c3:3');
  ok('C four water springs', t.S().supports.filter((q) => q.type === 'water').length === 4);
  t.click('#tools3 [data-m3="load"]'); t.setInput('load3Val', 3); t.click('[data-d3="2-"]'); t.tapNode('c0:6');
  ok('C force added', t.S().loads.length === 1 && t.S().loads[0].val === -3 && t.S().loads[0].axis === 2 && t.S().loads[0].kind === 'F');
  t.click('#b3Solve'); ok('C water springs alone are refused with a hint', t.ui().mode !== 'result' && /Sideways hold/.test(t.text('toast3')), t.text('toast3'));
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="hold"]'); t.tapNode('c1:2');
  t.click('#b3Solve'); ok('C with a sideways hold it solves', t.ui().mode === 'result');
  near('C springs carry the 3 MN', t.ui().result.sums.r[2], 3e6, 1e-6);
  ok('C no errors', t.errors.length === 0, t.errors);

  // ---------- D. loads and erase ----------
  t.click('#tools3 [data-m3="load"]');
  ok('D result is kept until something changes', !!t.ui().result);
  t.click('[data-k3="M"]'); ok('D moment unit', t.text('load3Unit') === 'MN·m');
  t.setInput('load3Val', 50); t.click('[data-d3="1+"]'); t.tapNode('c0:6');
  ok('D moment added and result cleared', t.S().loads.length === 2 && t.S().loads[1].kind === 'M' && t.S().loads[1].axis === 1 && t.S().loads[1].val === 50 && !t.ui().result);
  t.tapNode('c0:6'); ok('D same load again replaces', t.S().loads.length === 2);
  t.click('[data-k3="q"]'); ok('D line load unit', t.text('load3Unit') === 'kN/m');
  t.setInput('load3Val', 80); t.click('[data-d3="2-"]'); t.frame();
  const a = t.nodeXY('p1:1'), b = t.nodeXY('p1:2'); t.tapScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  ok('D line load on a pontoon', t.S().dloads.length === 1 && t.S().dloads[0].member === 'pon1' && t.S().dloads[0].val === -80, JSON.stringify(t.S().dloads));
  t.setInput('load3Val', ''); t.tapNode('c2:6'); ok('D empty value is refused', t.S().dloads.length === 1 && /value/.test(t.text('toast3')));
  t.click('#t3Grav'); ok('D steel weight on', t.S().gravity === true && t.doc.getElementById('t3Grav').classList.contains('on'));
  t.frame(); ok('D drawn with loads', painted(t) > 0.12);
  t.click('#b3Solve'); ok('D solves with all load kinds', t.ui().mode === 'result');
  const r = t.ui().result, pon = t.api().model().members.find((m) => m.key === 'pon1');
  const Lp = Math.hypot(pon.r2[0] - pon.r1[0], pon.r2[1] - pon.r1[1], pon.r2[2] - pon.r1[2]);
  ok('D loads sum is finite', isFinite(r.sums.f[2]) && r.sums.f[2] < -3e6);
  near('D vertical balance', r.sums.r[2], -r.sums.f[2], 1e-6);
  t.click('#tools3 [data-m3="erase"]'); t.tapNode('c0:6'); ok('D erase removes the loads on a point', t.S().loads.length === 0 && t.S().supports.length === 5);
  t.tapNode('c1:2'); ok('D erase removes a support', t.S().supports.length === 4);
  t.frame(); t.tapScreen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); ok('D erase removes a line load', t.S().dloads.length === 0);
  t.click('#b3ClearAll'); ok('D remove all asks for a second tap', t.S().supports.length === 4 && /again/.test(t.text('b3ClearAll')), t.text('b3ClearAll'));
  t.click('#b3ClearAll'); ok('D remove all', t.S().supports.length === 0 && !t.S().gravity && t.text('b3ClearAll') === 'Remove all');
  t.click('#b3ClearAll'); ok('D nothing left to remove', /nothing to remove/.test(t.text('toast3')) && t.text('b3ClearAll') === 'Remove all');
  ok('D no errors', t.errors.length === 0, t.errors);

  // ---------- E. the second case, and the values of the model ----------
  t.click('#b3Menu'); t.click('#model3 [data-c3="blocks"]');
  ok('E keel block case', t.S().supports.length === 4 && t.S().gravity === true && t.S().loads.length === 0);
  t.click('#b3Solve'); ok('E solves', t.ui().mode === 'result' && t.ui().elastic === false);
  const W = t.api().FEM3.steelMass(t.api().model()) * 9.81;
  near('E blocks carry the steel weight', t.ui().result.sums.r[2], W, 1e-6); near('E steel weight 38.8 MN', W / 1e6, 38.83, 0.005);
  near('E no sideways reaction', Math.abs(t.ui().result.sums.r[0]) + Math.abs(t.ui().result.sums.r[1]), 0, 1);
  const sag0 = t.ui().maxNodeDisp;
  t.click('#b3Menu');
  ok('E sheet shows the values', t.doc.getElementById('in3tH').value === '50' && t.doc.getElementById('in3tS').value === '25' && /3,958 t/.test(t.text('m3Mass')), t.text('m3Mass'));
  ok('E published and assumed are tagged', t.doc.querySelectorAll('#model3 .tag3.a').length >= 8 && t.doc.querySelectorAll('#model3 .tag3:not(.a)').length >= 3);
  const res0 = t.ui().result;
  t.setInput('in3tH', 40, 'change'); ok('E thinner wall changes the mass and solves again', t.S().opts.tHull === 40 && t.ui().mode === 'result' && !!t.ui().result && t.ui().result !== res0 && /3,1\d\d t/.test(t.text('m3Mass')), t.text('m3Mass'));
  t.setInput('in3tH', 0, 'change'); ok('E a zero wall is refused', t.S().opts.tHull === 40 && t.doc.getElementById('in3tH').value === '40');
  t.click('#model3 [data-x3]'); t.click('#b3Solve');
  ok('E thinner wall sags more under its own weight per unit stiffness', t.ui().mode === 'result' && t.ui().maxNodeDisp > 0 && Math.abs(t.ui().maxNodeDisp / sag0 - 1) < 0.2);
  t.click('#b3Menu'); t.doc.getElementById('sw3Struts').checked = false; t.doc.getElementById('sw3Struts').dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok('E struts can be left out', t.api().model().members.length === 7 && t.S().supports.length === 4);
  t.click('#b3Reset'); ok('E starting values come back', t.S().opts.tHull === 50 && t.S().opts.struts === true && t.api().model().members.length === 10);
  t.click('#model3 [data-x3]');
  ok('E no errors', t.errors.length === 0, t.errors);

  // ---------- F. vibration modes ----------
  t.click('#b3Modes'); await t.wait(1500);
  ok('F modes are shown', t.ui().mode === 'modes' && !t.hidden('o3Modes') && !!t.ui().modes, t.text('toast3'));
  ok('F first mode 2.58 Hz with E 200 GPa (2.62 at 210, as the reviewer found)', /Mode 1 of \d+: 2\.58 Hz/.test(t.text('res3Mode')), t.text('res3Mode'));
  ok('F free-body motions are left out', t.ui().modes.nRigid === 6 && t.ui().modes.list.every((q) => q.f > 1));
  t.click('#b3ModeNext'); ok('F next mode', t.ui().modeIx === 1 && /Mode 2 of/.test(t.text('res3Mode')));
  t.click('#b3ModePrev'); t.click('#b3ModePrev'); ok('F previous wraps round', t.ui().modeIx === t.ui().modes.list.length - 1);
  t.click('#b3AmpUp'); ok('F larger swing', t.ui().amp === 2 && t.text('res3Amp') === 'swing ×2');
  t.frame(); ok('F mode shape is drawn', painted(t) > 0.12);
  // twenty modes, worked out with every strut piece cut in two; the model on screen keeps its 51 elements
  const ML = t.ui().modes;
  ok('F twenty modes of the free hull', ML.list.length === 20 && /Mode \d+ of 20: /.test(t.text('res3Mode')) && t.api().model().elems.length === 51, ML.list.length + ' | ' + t.text('res3Mode'));
  ok('F the finer struts show in the second strut family: 9.13 Hz, not 9.19', Math.abs(ML.list[14].f - 9.131) < 0.005 && Math.abs(ML.list[9].f - 4.521) < 0.002, ML.list[14].f + ' ' + ML.list[9].f);
  ok('F every mode has a peak and a modal mass below the steel mass', ML.list.every((q) => q.peak > 0 && q.mm > 0 && q.mm < ML.mass && Math.abs(q.peak * q.peak * q.mm - 1) < 1e-12), ML.list.map((q) => (100 * q.mm / ML.mass).toFixed(1)).join(' '));
  ok('F struts-only modes carry about 1 % of the mass, hull modes far more', ML.list.every((q) => q.local ? q.mm / ML.mass < 0.02 : q.mm / ML.mass > 0.04), ML.list.map((q) => (q.local ? 's' : 'h') + (100 * q.mm / ML.mass).toFixed(1)).join(' '));
  // the peak by another route: the modal mass of the shape on screen, summed element by element from translation alone (no turning inertia), gives the largest node movement at unit modal mass;
  // times the surface factor that must be the peak shown. Turning inertia is a small share of a whole-hull mode, so 10 % is a wide enough margin to catch a wrong factor.
  {
    const F3 = t.api().FEM3, Mo = t.api().model(), q0 = ML.list[0], U = q0.shape;
    let mmU = 0, nodeMax = 0;
    F3.prep(Mo).forEach((p) => {
      const rhoE = (p.sec.rho || Mo.rho) * (p.el.mk === undefined ? 1 : p.el.mk), a = p.dof.slice(0, 3).map((d) => U[d]), b = p.dof.slice(6, 9).map((d) => U[d]);
      mmU += rhoE * p.sec.A * p.L / 3 * (a[0] * a[0] + a[1] * a[1] + a[2] * a[2] + a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
    });
    for (let i = 0; i < Mo.nodes.length; i++) nodeMax = Math.max(nodeMax, Math.hypot(U[6 * i], U[6 * i + 1], U[6 * i + 2]));
    const byHand = q0.skinMax / Math.sqrt(mmU);
    ok('F peak of the first mode agrees with a modal mass summed by hand from the shape on screen', !q0.local && Math.abs(q0.peak / byHand - 1) < 0.1 && q0.skinMax >= nodeMax * 0.999, `shown ${q0.peak.toExponential(4)}, by hand ${byHand.toExponential(4)}, surface factor ${q0.skinMax.toFixed(4)}, node max ${nodeMax.toFixed(4)}`);
  }
  // the color scale ends at the calculated peak of the mode on screen
  t.api().ui.modeIx = 0; t.click('#b3ModeNext'); t.click('#b3ModePrev'); t.texts.length = 0; t.frame();
  const pk0 = ML.list[0].peak, pkTxt = String(+pk0.toPrecision(3)) + ' /\u221akg';
  ok('F color scale runs from 0 to the peak at unit modal mass', t.texts.includes(pkTxt) && !t.texts.includes('most') && pk0 > 5e-4 && pk0 < 5e-3, pkTxt + ' in ' + t.texts.slice(-8).join(' | '));
  t.click('#b3ModeList'); ok('F mode list', !t.hidden('details3') && /free in the air/.test(t.doc.getElementById('det3Body').textContent) && t.text('det3Title') === 'Vibration modes');
  const rows3 = t.doc.querySelectorAll('#det3Body tr[data-mi3]');
  ok('F twenty rows with peak and modal mass, and the list explains them', rows3.length === 20 && rows3[0].children.length === 6 && rows3[0].children[3].textContent === String(+pk0.toPrecision(3)) && / %$/.test(rows3[0].children[4].textContent) && /unit modal mass/.test(t.doc.getElementById('det3Body').textContent), rows3[0].textContent);
  t.click(rows3[9].querySelector('td'));
  ok('F tapping a row shows that mode', t.hidden('details3') && t.ui().modeIx === 9 && /Mode 10 of 20: 4\.52 Hz/.test(t.text('res3Mode')), t.text('res3Mode'));
  t.click('#b3ModeList');
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="view"]'); t.click('#b3Modes'); ok('F modes come back without a new run', t.ui().mode === 'modes');
  ok('F no errors', t.errors.length === 0, t.errors);

  // ---------- G. back to 2D, and what is remembered ----------
  t.click('#tools3 [data-m3="view"]'); t.click('#t3Mesh'); ok('G beam model view on', t.S().mesh === true); t.frame();
  const saved2d = t.win.localStorage.getItem('femsketch.v1');
  t.click('#b3Back'); await t.wait(40);
  ok('G back in the 2D sketch', !t.doc.getElementById('app').classList.contains('m3d') && t.shown('#tools') && !t.shown('#tools3') && t.shown('#b3Open'));
  ok('G title is back', t.doc.querySelector('#top .brand').textContent !== '3D floater');
  ok('G the 2D drawing is untouched', t.win.localStorage.getItem('femsketch.v1') === saved2d);
  t.click('#bMenu'); ok('G 2D menu opens', !t.hidden('menu'));
  t.click('#b3Ex'); await t.wait(60);
  ok('G menu entry opens the floater and closes the menu', t.doc.getElementById('app').classList.contains('m3d') && t.hidden('menu') && t.hidden('backdrop'));
  const store = { 'femsketch3d.v1': t.win.localStorage.getItem('femsketch3d.v1') };
  ok('G state is saved', /"open":true/.test(store['femsketch3d.v1']) && /"mesh":true/.test(store['femsketch3d.v1']));
  ok('G no errors', t.errors.length === 0, t.errors);
  t.close();

  t = open(O({ storage: store })); await t.wait(120);
  ok('G reopens in 3D with the saved case', t.doc.getElementById('app').classList.contains('m3d') && t.S().supports.length === 4 && t.S().gravity === true && t.S().mesh === true);
  ok('G no errors after reopening', t.errors.length === 0, t.errors);
  t.close();

  t = open(O({ storage: { 'femsketch3d.v1': '{"v":1,"open":true,"opts":{"tHull":"x","E":-5},"supports":[{"key":"zz:9","type":"pin"},{"key":"c1:0","type":"bad"},{"key":"c2:0","type":"pin"}],"loads":[{"key":"c0:6","kind":"F","axis":7,"val":1},{"key":"c0:6","kind":"F","axis":0,"val":"abc"}],"dloads":"no","az":"q"}' } }));
  await t.wait(120);
  ok('G damaged saved state is cleaned', t.S().opts.tHull === 50 && t.S().opts.E === 200 && t.S().supports.length === 1 && t.S().loads.length === 0 && t.errors.length === 0, JSON.stringify(t.S()) + t.errors);
  t.close();

  t = open(O({ storage: { 'femsketch3d.v1': 'not json' }, hash: '#floater', dark: true })); await t.wait(120);
  ok('G link ending in #floater opens the 3D screen', t.doc.getElementById('app').classList.contains('m3d') && t.S().supports.length === 5);
  t.frame(); ok('G drawn in dark mode', painted(t) > 0.12 && t.errors.length === 0, t.errors);
  t.close();

  // ---------- H. a wide screen and a small one ----------
  t = open(O({ w: 844, h: 300, dpr: 3, hash: '#floater' })); await t.wait(120);
  const bf = t.api().buffers();
  ok('H landscape buffer stays within the limit', bf.bw * bf.bh <= 770000 && bf.rs >= 1 && bf.rs <= 2, bf.bw + 'x' + bf.bh);
  t.frame(); ok('H drawn in landscape', painted(t) > 0.05);
  t.click('#b3Solve'); t.ui().anim = 1; t.frame(); ok('H solves in landscape', t.ui().mode === 'result' && t.errors.length === 0, t.errors);
  t.close();

  // ---------- I. points raised by the independent review of the screen ----------
  t = open(O({ hash: '#floater' })); await t.wait(120);
  const ovs = t.surface('ov3');
  ok('I labels are on their own sharp layer', !!ovs && ovs.width === 390 * 2 && ovs.height === 560 * 2 && t.surface().width < ovs.width, ovs && ovs.width + 'x' + ovs.height);
  ok('I messages sit outside the drawing area, above the sheets', t.doc.getElementById('toast3').parentNode === t.doc.body && t.doc.getElementById('toast3').getAttribute('role') === 'status');
  // a value still being typed is not lost or mixed up when the kind of load changes
  t.click('#tools3 [data-m3="load"]');
  const inp = t.doc.getElementById('load3Val'); inp.focus(); t.setInput('load3Val', 7);
  t.click('[data-k3="M"]'); ok('I switching to Moment shows the moment value, not the typed force', inp.value === '100' && t.ui().val.F === 7 && t.doc.activeElement !== inp, inp.value);
  t.click('[data-k3="F"]'); ok('I the typed force is kept', inp.value === '7');
  // after a pinch the finger that stays down does nothing
  t.click('#tools3 [data-m3="view"]');
  let azA = t.cam().az;
  t.rawEv('pointerdown', 1, 150, 300); t.rawEv('pointerdown', 2, 250, 300); t.rawEv('pointermove', 2, 270, 300); t.rawEv('pointerup', 2, 270, 300);
  t.rawEv('pointermove', 1, 60, 250); t.rawEv('pointermove', 1, 20, 220);
  ok('I the finger left over after a pinch does not turn the model', t.cam().az === azA);
  t.rawEv('pointerup', 1, 20, 220);
  t.drag([200, 300], [140, 300]); ok('I the next single finger turns again', Math.abs(t.cam().az - azA) > 0.3);
  // a touch whose end never arrived does not turn the next touch into a pinch
  t.click('#b3Fit'); azA = t.cam().az; const sA = t.cam().s;
  t.rawEv('pointerdown', 7, 100, 100);
  t.rawEv('pointerdown', 8, 200, 300, { primary: true }); for (let i = 1; i <= 6; i++) t.rawEv('pointermove', 8, 200 - 12 * i, 300); t.rawEv('pointerup', 8, 128, 300);
  ok('I a lost finger is forgotten at the next touch', t.cam().s === sA && Math.abs(t.cam().az - azA) > 0.3);
  // the right mouse button does not place anything
  t.click('#tools3 [data-m3="support"]'); t.frame(); const pr = t.nodeXY('c2:0'), nSup = t.S().supports.length;
  t.rawEv('pointerdown', 9, pr[0], pr[1], { button: 2, ptype: 'mouse' }); t.rawEv('pointerup', 9, pr[0], pr[1], { button: 2, ptype: 'mouse' });
  ok('I a right click places nothing', t.S().supports.length === nSup);
  // turning the phone: the picture is redrawn at once and fitted again, unless the view was set by hand
  t.click('#tools3 [data-m3="view"]'); t.click('#b3Fit'); const sFit = t.cam().s;
  t.resizeTo(760, 330);
  ok('I redrawn at once after the screen changes', painted(t) > 0.03, painted(t));
  ok('I fitted again after turning', t.cam().s < sFit && t.cam().auto === true && Math.abs(t.cam().ox - 380) < 60, t.cam().s + ' ' + sFit + ' ' + t.cam().ox);
  t.pinch([300, 160], [400, 160], [250, 160], [450, 160]); const sZoom = t.cam().s;
  t.resizeTo(390, 560);
  ok('I a view set by hand is kept when the screen changes', t.cam().s === sZoom && t.cam().auto === false);
  t.click('#b3Fit'); near('I fit comes back to the portrait size', t.cam().s, sFit, 1e-6);
  // a line load goes on the member that is seen under the finger
  t.click('#b3Menu'); t.click('#model3 [data-c3="empty"]');
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="q"]'); t.setInput('load3Val', 10); t.frame();
  const pc = t.nodeXY('c2:5'); t.tapScreen(pc[0] + 4 * t.cam().s, pc[1]);
  ok('I a tap on the side of a column, off its axis, picks that column', t.S().dloads.length === 1 && t.S().dloads[0].member === 'col2', JSON.stringify(t.S().dloads));
  t.frame(); const ps = t.nodeXY('s2:2'); t.tapScreen(ps[0] + 4, ps[1] + 4);
  ok('I a tap close to a thin strut picks the strut', t.S().dloads.length === 2 && t.S().dloads[1].member === 'strut2', JSON.stringify(t.S().dloads));
  // a ready-made case does not silently replace your own set-up
  t.click('#b3Menu'); t.click('#model3 [data-c3="blocks"]');
  ok('I a case over your own set-up asks for a second tap', t.S().dloads.length === 2 && !t.hidden('model3') && /again/.test(t.doc.querySelector('#model3 [data-c3="blocks"]').textContent));
  t.click('#model3 [data-c3="blocks"]'); ok('I the second tap loads the case', t.S().dloads.length === 0 && t.S().supports.length === 4 && t.hidden('model3'));
  // loads on the struts go with the struts, and you are told
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', 1); t.tapNode('s0:2');
  ok('I a force on a strut', t.S().loads.length === 1 && t.S().loads[0].key === 's0:2');
  t.click('#b3Solve'); ok('I solved before the change', t.ui().mode === 'result');
  t.click('#b3Menu'); let sw = t.doc.getElementById('sw3Struts'); sw.checked = false; sw.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  ok('I leaving the struts out removes that force and says so', t.S().loads.length === 0 && t.api().model().members.length === 7);
  ok('I and the result on screen is worked out again', t.ui().mode === 'result' && !!t.ui().result && t.ui().result.nElems < 51, t.text('toast3'));
  sw.checked = true; sw.dispatchEvent(new t.win.Event('change', { bubbles: true }));
  // E and G stay those of a real material
  t.setInput('in3G', 30, 'change'); ok('I a G outside E/3 to E/2 is refused', t.S().opts.G === 79.3 && t.doc.getElementById('in3G').value === '79.3' && /E\/3/.test(t.text('toast3')), t.text('toast3'));
  t.setInput('in3E', 70, 'change'); ok('I G follows a new E', t.S().opts.E === 70 && Math.abs(t.S().opts.G - 27.76) < 0.011 && +t.doc.getElementById('in3G').value === t.S().opts.G, t.S().opts.G);
  t.click('#b3Reset'); t.click('#model3 [data-x3]');
  // vibration modes: kept while only supports change, labelled, gone when the model changes
  t.click('#b3Modes'); await t.wait(1500);
  const md0 = t.ui().modes;
  ok('I modes say what moves', !!md0 && md0.list[0].local === false && md0.list.filter((q) => q.local).length === 12 && t.text('res3Where') === 'whole hull', t.text('res3Where'));
  t.click('#b3ModeNext'); t.click('#b3ModeNext'); ok('I the third mode is the struts on their own', t.text('res3Where') === 'struts only');
  t.click('#b3ModeList'); ok('I the list names both kinds', /Struts/.test(t.doc.getElementById('det3Body').querySelectorAll('tr[data-mi3]')[2].textContent) && /Hull/.test(t.doc.getElementById('det3Body').querySelectorAll('tr[data-mi3]')[0].textContent));
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="pin"]'); t.tapNode('c0:0');
  ok('I a new support leaves the modes of the free hull alone', t.ui().modes === md0 && t.ui().mode === 'support');
  t.click('#b3Modes'); ok('I modes come back at once', t.ui().mode === 'modes' && t.ui().modes === md0 && !t.ui().result);
  t.frame(); ok('I mode shape drawn after coming back', painted(t) > 0.12);
  t.click('#b3Menu'); t.setInput('in3tS', 30, 'change'); ok('I a new wall thickness drops the old modes', t.ui().modes === null && t.ui().mode === 'view');
  t.click('#b3Reset'); t.click('#model3 [data-x3]');
  // a clamp shows its fixing moments; a far too large load gives a warning
  t.click('#b3Menu'); t.click('#model3 [data-c3="empty"]'); if (!t.hidden('model3')) t.click('#model3 [data-c3="empty"]');
  t.click('#tools3 [data-m3="support"]'); t.click('[data-s3="clamp"]'); t.tapNode('c0:0');
  t.click('#tools3 [data-m3="load"]'); t.click('[data-k3="F"]'); t.setInput('load3Val', 2); t.click('[data-d3="0+"]'); t.tapNode('c1:6');
  t.click('#b3Solve'); t.click('#b3Details');
  ok('I fixing moments of a clamp are listed', t.ui().mode === 'result' && /Fixing moment/.test(t.doc.getElementById('det3Body').textContent) && t.doc.getElementById('toast3').hidden);
  t.click('#details3 [data-x3]');
  t.click('#tools3 [data-m3="load"]'); t.setInput('load3Val', 900); t.tapNode('c1:6'); t.click('#b3Solve');
  ok('I a load far beyond the steel gives a warning', t.ui().mode === 'result' && /yield|buckl|large/.test(t.text('toast3')) && /See Details/.test(t.text('toast3')), t.text('toast3'));
  t.click('#b3Details'); ok('I and the warning heads the details', !!t.doc.querySelector('#det3Body p.warn'));
  t.click('#details3 [data-x3]');
  ok('I no errors so far', t.errors.length === 0, t.errors);
  // a fault inside the calculation is caught and reported
  const realSolve = t.api().FEM3.solve; t.api().FEM3.solve = () => { throw new Error('made-up fault'); };
  t.click('#b3Solve'); ok('I a fault in the calculation is caught and said', /unexpected error/.test(t.text('toast3')) && t.errors.length === 1);
  t.api().FEM3.solve = realSolve; t.errors.length = 0;
  t.click('#b3Solve'); ok('I and it works again afterwards', t.ui().mode === 'result');
  t.click('#b3Back'); await t.wait(30);
  ok('I leaving 3D takes #floater off the link', t.win.location.hash === '' && t.doc.getElementById('toast3').hidden, t.win.location.hash);
  t.close();

  t = open(O({ storage: { 'femsketch3d.v1': '{"v":1,"open":true,"opts":{"E":200,"G":10},"supports":[{"key":"c2:4","type":"water"},{"key":"p0:1","type":"water"},{"key":"toString","type":"pin"},{"key":"c1:0","type":"constructor"},{"key":"c1:0","type":"toString"}],"loads":[{"key":"constructor","kind":"F","axis":0,"val":1}]}' } }));
  await t.wait(120);
  ok('I old or odd saved entries are tidied', t.S().supports.length === 1 && t.S().supports[0].key === 'c2:0' && t.S().loads.length === 0 && t.S().opts.G === 79.3 && t.errors.length === 0, JSON.stringify(t.S().supports) + JSON.stringify(t.S().loads) + t.S().opts.G + t.errors);
  t.close();

  t = open(O({ w: 1600, h: 900, dpr: 1, hash: '#floater', calm: true })); await t.wait(120);
  const bd = t.api().buffers();
  ok('I a large desktop window is drawn with a bounded buffer', bd.rs === 0.75 && bd.bw === 1200 && painted(t) > 0.05, bd.rs + ' ' + bd.bw);
  t.click('#b3Solve'); t.frame(); ok('I with reduced motion the result is shown without the build-up', t.ui().mode === 'result' && t.ui().anim === 1 && t.errors.length === 0, t.errors);
  t.close();

  // tiny leftovers in the result tables read as 0, not as powers of ten
  t = open(O({ hash: '#floater' })); await t.wait(120);
  t.click('#b3Solve'); t.click('#b3Details');
  const cells = Array.from(t.doc.querySelectorAll('#det3Body td, #det3Body th')).map((c) => c.textContent);
  ok('I the result tables hold no power-of-ten leftovers', cells.length > 40 && !cells.some((c) => /\de[-+]\d/.test(c)) && cells.indexOf('5.29') >= 0, cells.filter((c) => /\de[-+]\d/.test(c)).join(' '));
  t.close();

  // J: the 2D app beside the 3D screen
  t = open(O({})); await t.wait(120);
  const two = () => t.win.FEMSketch.ui;
  t.click('#bMenu'); t.click('#menu [data-ex="portal"]'); await t.wait(60);
  t.click('#bModes'); await t.wait(250);
  const q0 = two().phase; await t.wait(250);
  ok('J a 2D mode is moving before 3D opens', two().mode === 'modes' && two().phase > q0, two().mode + ' ' + two().phase);
  t.click('#b3Open'); await t.wait(150);
  const q1 = two().phase; await t.wait(300);
  ok('J the 2D mode rests while the 3D screen covers it', t.ui().on && two().phase === q1, two().phase - q1);
  t.click('#b3Back'); await t.wait(300);
  ok('J and moves again when 3D closes', !t.ui().on && two().mode === 'modes' && two().phase > q1, two().phase - q1);
  t.click('#tools [data-mode="draw"]'); await t.wait(40);
  t.click('#bSolve'); await t.wait(60);
  ok('J the 2D solve still works after a visit to 3D', two().mode === 'result' && two().result && two().result.maxDisp > 0 && t.errors.length === 0, two().mode + ' ' + t.errors);
  t.close();

  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('test run failed', e); process.exit(1); });
