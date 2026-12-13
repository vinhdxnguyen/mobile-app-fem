/* FEM Sketch shells and solids core: a flat four-node shell element (MITC4 bending and shear, a membrane with incompatible modes,
   a small drilling stiffness), an eight-node brick with incompatible modes, a profile (skyline) solver with renumbering,
   loads, stresses at element centres, and vibration modes. Pure functions, no DOM. Units inside: metres, newtons, pascals, kilograms. */
var FEMS = (function () {
  'use strict';
  var sqrt = Math.sqrt, abs = Math.abs, GP = 1 / sqrt(3);
  var KD = 0.02;      // drilling stiffness as a share of G*t: results move by well under 1 % between 0.002 and 0.2
  var CAP = 1.2e9;    // largest factorisation accepted, in multiply-adds (about a second on a laptop, a few on a phone)

  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function unit(a) { var n = sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; }

  /* ---------- small dense helpers ---------- */
  function chol(A, n) {   // in place, lower triangle; false if the matrix is not positive definite
    for (var j = 0; j < n; j++) {
      var s = A[j * n + j], k, i;
      for (k = 0; k < j; k++) s -= A[j * n + k] * A[j * n + k];
      if (!(s > 0)) return false;
      var l = sqrt(s); A[j * n + j] = l;
      for (i = j + 1; i < n; i++) { var t = A[i * n + j]; for (k = 0; k < j; k++) t -= A[i * n + k] * A[j * n + k]; A[i * n + j] = t / l; }
    }
    return true;
  }
  function cholSolve(A, n, x, o, st) {   // x[o + i*st], i = 0..n-1
    var i, k, s; o = o || 0; st = st || 1;
    for (i = 0; i < n; i++) { s = x[o + i * st]; for (k = 0; k < i; k++) s -= A[i * n + k] * x[o + k * st]; x[o + i * st] = s / A[i * n + i]; }
    for (i = n - 1; i >= 0; i--) { s = x[o + i * st]; for (k = i + 1; k < n; k++) s -= A[k * n + i] * x[o + k * st]; x[o + i * st] = s / A[i * n + i]; }
  }
  /* Eigenvalues and vectors of a small symmetric matrix (cyclic Jacobi). Vectors are the columns of V. */
  function jacobi(A, n) {
    var V = new Float64Array(n * n), i, j, k, sweep;
    for (i = 0; i < n; i++) V[i * n + i] = 1;
    for (sweep = 0; sweep < 60; sweep++) {
      var off = 0, dg = 0;
      for (i = 0; i < n; i++) { dg += A[i * n + i] * A[i * n + i]; for (j = i + 1; j < n; j++) off += A[i * n + j] * A[i * n + j]; }
      if (!(off > 1e-28 * dg)) break;
      for (i = 0; i < n - 1; i++) for (j = i + 1; j < n; j++) {
        var apq = A[i * n + j]; if (apq === 0) continue;
        var th = (A[j * n + j] - A[i * n + i]) / (2 * apq), t = (th >= 0 ? 1 : -1) / (abs(th) + sqrt(th * th + 1)), c = 1 / sqrt(t * t + 1), s = t * c;
        for (k = 0; k < n; k++) { var akp = A[k * n + i], akq = A[k * n + j]; A[k * n + i] = c * akp - s * akq; A[k * n + j] = s * akp + c * akq; }
        for (k = 0; k < n; k++) { var apk = A[i * n + k], aqk = A[j * n + k]; A[i * n + k] = c * apk - s * aqk; A[j * n + k] = s * apk + c * aqk; }
        for (k = 0; k < n; k++) { var vkp = V[k * n + i], vkq = V[k * n + j]; V[k * n + i] = c * vkp - s * vkq; V[k * n + j] = s * vkp + c * vkq; }
      }
    }
    var w = []; for (i = 0; i < n; i++) w.push(A[i * n + i]);
    return { w: w, V: V };
  }
  /* C (n x m) += w * B' D A, where B is r rows of length n, A is r rows of length m and D is r x r. T is scratch of r*m. */
  function btda(C, n, m, B, A, r, D, w, T) {
    var i, j, k, s;
    for (k = 0; k < r; k++) for (j = 0; j < m; j++) { s = 0; for (i = 0; i < r; i++) s += D[k * r + i] * A[i * m + j]; T[k * m + j] = s * w; }
    for (k = 0; k < r; k++) for (i = 0; i < n; i++) {
      var b = B[k * n + i]; if (b === 0) continue;
      var o = i * m, p = k * m; for (j = 0; j < m; j++) C[o + j] += b * T[p + j];
    }
  }
  /* K (n x n) -= Kua * inv(Kaa) * Kua', with Kua n x m and Kaa m x m (symmetric positive definite). Returns S = inv(Kaa) Kua' (m x n). */
  function condense(K, n, Kua, Kaa, m) {
    var S = new Float64Array(m * n), i, j, k;
    if (!chol(Kaa, m)) throw new Error('element is badly shaped');
    for (j = 0; j < n; j++) { for (i = 0; i < m; i++) S[i * n + j] = Kua[j * m + i]; cholSolve(Kaa, m, S, j, n); }
    for (i = 0; i < n; i++) for (k = 0; k < m; k++) { var a = Kua[i * m + k]; if (a === 0) continue; for (j = 0; j < n; j++) K[i * n + j] -= a * S[k * n + j]; }
    return S;
  }
  /* Turn an element matrix from local to global axes: every node carries `nv` three-vectors, R holds the local axes in its rows. */
  function rotate(K, n, R) {
    var nb = n / 3, a, b, i, j, k, T = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (a = 0; a < nb; a++) for (b = 0; b < nb; b++) {
      for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) { var s = 0; for (k = 0; k < 3; k++) s += K[(3 * a + i) * n + 3 * b + k] * R[k * 3 + j]; T[i * 3 + j] = s; }
      for (i = 0; i < 3; i++) for (j = 0; j < 3; j++) { var s2 = 0; for (k = 0; k < 3; k++) s2 += R[k * 3 + i] * T[k * 3 + j]; K[(3 * a + i) * n + 3 * b + j] = s2; }
    }
  }

  /* ---------- the shell element ----------
     Local axes: x from the middle of side 4-1 to the middle of side 2-3 (in the element's plane), z square to the element, y = z cross x.
     Local unknowns per node: u v w and the rotation vector rx ry rz. A point at height z above the mid-surface moves by u + z*ry, v - z*rx. */
  var XI = [-1, 1, 1, -1], ET = [-1, -1, 1, 1];
  function frame4(X) {
    var n = unit(cross([X[6] - X[0], X[7] - X[1], X[8] - X[2]], [X[9] - X[3], X[10] - X[4], X[11] - X[5]]));
    var e1 = [X[3] + X[6] - X[0] - X[9], X[4] + X[7] - X[1] - X[10], X[5] + X[8] - X[2] - X[11]], dp = dot(e1, n);
    e1 = unit([e1[0] - dp * n[0], e1[1] - dp * n[1], e1[2] - dp * n[2]]);
    var e2 = cross(n, e1), c = [(X[0] + X[3] + X[6] + X[9]) / 4, (X[1] + X[4] + X[7] + X[10]) / 4, (X[2] + X[5] + X[8] + X[11]) / 4], x = [], y = [], warp = 0;
    for (var i = 0; i < 4; i++) {
      var r = [X[3 * i] - c[0], X[3 * i + 1] - c[1], X[3 * i + 2] - c[2]];
      x.push(dot(r, e1)); y.push(dot(r, e2)); warp = Math.max(warp, abs(dot(r, n)));
    }
    return { R: [e1[0], e1[1], e1[2], e2[0], e2[1], e2[2], n[0], n[1], n[2]], x: x, y: y, c: c, warp: warp };
  }
  /* Shape functions and their derivatives at (xi, et) of a flat quad with corner coordinates x, y. */
  function sh4(xi, et, x, y) {
    var N = [], dx = [], de = [], i, a = 0, b = 0, c = 0, d = 0;
    for (i = 0; i < 4; i++) {
      N.push(0.25 * (1 + XI[i] * xi) * (1 + ET[i] * et)); dx.push(0.25 * XI[i] * (1 + ET[i] * et)); de.push(0.25 * ET[i] * (1 + XI[i] * xi));
      a += dx[i] * x[i]; b += dx[i] * y[i]; c += de[i] * x[i]; d += de[i] * y[i];
    }
    var det = a * d - b * c, Nx = [], Ny = [];
    for (i = 0; i < 4; i++) { Nx.push((d * dx[i] - b * de[i]) / det); Ny.push((-c * dx[i] + a * de[i]) / det); }
    return { N: N, dx: dx, de: de, J: [a, b, c, d], det: det, Nx: Nx, Ny: Ny };
  }
  /* The covariant shear strain along xi (which = 0) or eta (which = 1) at a point, as a row over the 24 local unknowns. */
  function tie(xi, et, which, x, y) {
    var s = sh4(xi, et, x, y), r = new Float64Array(24), d = which ? s.de : s.dx, jx = s.J[2 * which], jy = s.J[2 * which + 1];
    for (var i = 0; i < 4; i++) { r[6 * i + 2] = d[i]; r[6 * i + 4] = s.N[i] * jx; r[6 * i + 3] = -s.N[i] * jy; }
    return r;
  }
  function shellD(E, nu, t) {
    var cm = E * t / (1 - nu * nu), cb = cm * t * t / 12, G = E / (2 * (1 + nu));
    return { Dm: [cm, cm * nu, 0, cm * nu, cm, 0, 0, 0, cm * (1 - nu) / 2], Db: [cb, cb * nu, 0, cb * nu, cb, 0, 0, 0, cb * (1 - nu) / 2], ks: 5 / 6 * G * t, G: G };
  }
  /* Stiffness of one shell element in global axes (24 x 24), and the integrals of Ni*Nj over its area (4 x 4) for the mass. */
  function shellK(X, E, nu, t, kd) {
    var f = frame4(X), x = f.x, y = f.y, D = shellD(E, nu, t), i, j, g;
    if (kd === undefined) kd = KD;
    var K = new Float64Array(576), Kma = new Float64Array(96), Kaa = new Float64Array(16), T = new Float64Array(72), mm = new Float64Array(16), area = 0;
    var s0 = sh4(0, 0, x, y), j0 = s0.det, J0 = s0.J;
    var gA = tie(0, 1, 0, x, y), gC = tie(0, -1, 0, x, y), gB = tie(-1, 0, 1, x, y), gD = tie(1, 0, 1, x, y);
    var Bm = new Float64Array(72), Bb = new Float64Array(72), Bs = new Float64Array(48), Ba = new Float64Array(12), Ds = [D.ks, 0, 0, D.ks], rd = new Float64Array(24), one = [1];
    for (g = 0; g < 4; g++) {
      var xi = XI[g] * GP, et = ET[g] * GP, s = sh4(xi, et, x, y), w = s.det, J = s.J;
      Bm.fill(0); Bb.fill(0); Ba.fill(0);
      for (i = 0; i < 4; i++) {
        var o = 6 * i;
        Bm[o] = s.Nx[i]; Bm[24 + o + 1] = s.Ny[i]; Bm[48 + o] = s.Ny[i]; Bm[48 + o + 1] = s.Nx[i];
        Bb[o + 4] = s.Nx[i]; Bb[24 + o + 3] = -s.Ny[i]; Bb[48 + o + 4] = s.Ny[i]; Bb[48 + o + 3] = -s.Nx[i];
        rd[o] = 0.5 * s.Ny[i]; rd[o + 1] = -0.5 * s.Nx[i]; rd[o + 5] = s.N[i];
      }
      /* assumed shear: covariant strains taken from the side middles, then turned to x, y */
      for (i = 0; i < 24; i++) {
        var gx = 0.5 * (1 + et) * gA[i] + 0.5 * (1 - et) * gC[i], ge = 0.5 * (1 + xi) * gD[i] + 0.5 * (1 - xi) * gB[i];
        Bs[i] = (J[3] * gx - J[1] * ge) / w; Bs[24 + i] = (-J[2] * gx + J[0] * ge) / w;
      }
      /* incompatible modes 1 - xi^2 and 1 - eta^2 for u and for v, with the centre Jacobian so that a constant strain is still exact */
      var q = j0 / w, m1 = -2 * xi * q / j0, m2 = -2 * et * q / j0;
      var d1x = J0[3] * m1, d2x = -J0[1] * m2, d1y = -J0[2] * m1, d2y = J0[0] * m2;
      Ba[0] = d1x; Ba[1] = d2x; Ba[4 + 2] = d1y; Ba[4 + 3] = d2y; Ba[8] = d1y; Ba[8 + 1] = d2y; Ba[8 + 2] = d1x; Ba[8 + 3] = d2x;
      btda(K, 24, 24, Bm, Bm, 3, D.Dm, w, T); btda(K, 24, 24, Bb, Bb, 3, D.Db, w, T); btda(K, 24, 24, Bs, Bs, 2, Ds, w, T);
      btda(Kma, 24, 4, Bm, Ba, 3, D.Dm, w, T); btda(Kaa, 4, 4, Ba, Ba, 3, D.Dm, w, T);
      one[0] = kd * D.G * t; btda(K, 24, 24, rd, rd, 1, one, w, T);
      for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) mm[i * 4 + j] += w * s.N[i] * s.N[j];
      area += w;
    }
    condense(K, 24, Kma, Kaa, 4);
    rotate(K, 24, f.R);
    return { K: K, mm: mm, area: area, f: f };
  }
  /* Membrane forces N (N/m), moments M (N) and shear forces Q (N/m) at the centre of a shell element, in its local axes, for global nodal values ue (24). */
  function shellCentre(X, ue, E, nu, t) {
    var f = frame4(X), R = f.R, s = sh4(0, 0, f.x, f.y), D = shellD(E, nu, t), ul = new Float64Array(24), i, k;
    for (i = 0; i < 8; i++) for (k = 0; k < 3; k++) ul[3 * i + k] = R[3 * k] * ue[3 * i] + R[3 * k + 1] * ue[3 * i + 1] + R[3 * k + 2] * ue[3 * i + 2];
    var e = [0, 0, 0], c = [0, 0, 0];
    for (i = 0; i < 4; i++) {
      var o = 6 * i;
      e[0] += s.Nx[i] * ul[o]; e[1] += s.Ny[i] * ul[o + 1]; e[2] += s.Ny[i] * ul[o] + s.Nx[i] * ul[o + 1];
      c[0] += s.Nx[i] * ul[o + 4]; c[1] -= s.Ny[i] * ul[o + 3]; c[2] += s.Ny[i] * ul[o + 4] - s.Nx[i] * ul[o + 3];
    }
    var gA = tie(0, 1, 0, f.x, f.y), gC = tie(0, -1, 0, f.x, f.y), gB = tie(-1, 0, 1, f.x, f.y), gD = tie(1, 0, 1, f.x, f.y), gx = 0, ge = 0;
    for (i = 0; i < 24; i++) { gx += 0.5 * (gA[i] + gC[i]) * ul[i]; ge += 0.5 * (gB[i] + gD[i]) * ul[i]; }
    var J = s.J, Dm = D.Dm, Db = D.Db;
    return { N: [Dm[0] * e[0] + Dm[1] * e[1], Dm[3] * e[0] + Dm[4] * e[1], Dm[8] * e[2]], M: [Db[0] * c[0] + Db[1] * c[1], Db[3] * c[0] + Db[4] * c[1], Db[8] * c[2]],
      Q: [D.ks * (J[3] * gx - J[1] * ge) / s.det, D.ks * (-J[2] * gx + J[0] * ge) / s.det], R: R };
  }

  /* ---------- the brick element ---------- */
  var SG = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
  function sh8(p, X) {
    var N = [], d = [[], [], []], J = [0, 0, 0, 0, 0, 0, 0, 0, 0], i, k, c;
    for (i = 0; i < 8; i++) {
      var a = 1 + SG[i][0] * p[0], b = 1 + SG[i][1] * p[1], e = 1 + SG[i][2] * p[2];
      N.push(0.125 * a * b * e); d[0].push(0.125 * SG[i][0] * b * e); d[1].push(0.125 * SG[i][1] * a * e); d[2].push(0.125 * SG[i][2] * a * b);
      for (k = 0; k < 3; k++) for (c = 0; c < 3; c++) J[k * 3 + c] += d[k][i] * X[3 * i + c];   // J[k][c] = d x_c / d xi_k
    }
    var det = J[0] * (J[4] * J[8] - J[5] * J[7]) - J[1] * (J[3] * J[8] - J[5] * J[6]) + J[2] * (J[3] * J[7] - J[4] * J[6]);
    var I = [(J[4] * J[8] - J[5] * J[7]) / det, (J[2] * J[7] - J[1] * J[8]) / det, (J[1] * J[5] - J[2] * J[4]) / det,
      (J[5] * J[6] - J[3] * J[8]) / det, (J[0] * J[8] - J[2] * J[6]) / det, (J[2] * J[3] - J[0] * J[5]) / det,
      (J[3] * J[7] - J[4] * J[6]) / det, (J[1] * J[6] - J[0] * J[7]) / det, (J[0] * J[4] - J[1] * J[3]) / det];
    var g = [[], [], []];   // derivatives along x, y, z: g[c][i] = sum over k of inv(J)[c][k] * d[k][i]
    for (i = 0; i < 8; i++) for (c = 0; c < 3; c++) g[c].push(I[c * 3] * d[0][i] + I[c * 3 + 1] * d[1][i] + I[c * 3 + 2] * d[2][i]);
    return { N: N, det: det, I: I, g: g };
  }
  function solidD(E, nu) {
    var l = E * nu / ((1 + nu) * (1 - 2 * nu)), mu = E / (2 * (1 + nu)), D = new Float64Array(36), i, j;
    for (i = 0; i < 3; i++) { for (j = 0; j < 3; j++) D[i * 6 + j] = l; D[i * 7] += 2 * mu; D[(i + 3) * 7] = mu; }
    return D;
  }
  /* Strain rows (xx, yy, zz, xy, yz, zx) for n "nodes" with derivative lists g[0..2]. */
  function bmat(B, n, g) {
    B.fill(0); var w = 3 * n;
    for (var i = 0; i < n; i++) {
      var o = 3 * i, gx = g[0][i], gy = g[1][i], gz = g[2][i];
      B[o] = gx; B[w + o + 1] = gy; B[2 * w + o + 2] = gz; B[3 * w + o] = gy; B[3 * w + o + 1] = gx; B[4 * w + o + 1] = gz; B[4 * w + o + 2] = gy; B[5 * w + o] = gz; B[5 * w + o + 2] = gx;
    }
  }
  /* Stiffness of one brick (24 x 24) with nine incompatible modes condensed out, and the integrals of Ni*Nj over its volume (8 x 8). */
  function solidK(X, E, nu) {
    var D = solidD(E, nu), K = new Float64Array(576), Kua = new Float64Array(216), Kaa = new Float64Array(81), mm = new Float64Array(64), T = new Float64Array(144), vol = 0;
    var s0 = sh8([0, 0, 0], X), B = new Float64Array(144), Ga = new Float64Array(54), g, i, j, c;
    for (g = 0; g < 8; g++) {
      var p = [SG[g][0] * GP, SG[g][1] * GP, SG[g][2] * GP], s = sh8(p, X), w = s.det, q = s0.det / w, dm = [[], [], []];
      /* mode k is 1 - xi_k^2: its derivative along x_c is inv(J0)[c][k] * (-2 xi_k) * j0/j */
      for (c = 0; c < 3; c++) for (i = 0; i < 3; i++) dm[c].push(s0.I[c * 3 + i] * (-2 * p[i]) * q);
      bmat(B, 8, s.g); bmat(Ga, 3, dm);
      btda(K, 24, 24, B, B, 6, D, w, T); btda(Kua, 24, 9, B, Ga, 6, D, w, T); btda(Kaa, 9, 9, Ga, Ga, 6, D, w, T);
      for (i = 0; i < 8; i++) for (j = 0; j < 8; j++) mm[i * 8 + j] += w * s.N[i] * s.N[j];
      vol += w;
    }
    condense(K, 24, Kua, Kaa, 9);
    return { K: K, mm: mm, vol: vol };
  }
  /* Stress (xx, yy, zz, xy, yz, zx) at the centre of a brick for nodal values ue (24). The incompatible modes add nothing there. */
  function solidCentre(X, ue, E, nu) {
    var s = sh8([0, 0, 0], X), D = solidD(E, nu), e = [0, 0, 0, 0, 0, 0], i, j, out = [];
    for (i = 0; i < 8; i++) {
      var gx = s.g[0][i], gy = s.g[1][i], gz = s.g[2][i], u = ue[3 * i], v = ue[3 * i + 1], w = ue[3 * i + 2];
      e[0] += gx * u; e[1] += gy * v; e[2] += gz * w; e[3] += gy * u + gx * v; e[4] += gz * v + gy * w; e[5] += gz * u + gx * w;
    }
    for (i = 0; i < 6; i++) { var a = 0; for (j = 0; j < 6; j++) a += D[i * 6 + j] * e[j]; out.push(a); }
    return out;
  }

  /* ---------- the model ----------
     model: { kind: 'shell' | 'solid', X: Float64Array(3*nn), conn: Int32Array(nen*ne), mat: [{E, nu, rho, t}], emat: Uint8Array(ne) }
     A shell node has six unknowns (three movements, three rotations), a brick node three. */
  function dims(model) { var nen = model.kind === 'shell' ? 4 : 8; return { nen: nen, nd: model.kind === 'shell' ? 6 : 3, nn: model.X.length / 3, ne: model.conn.length / nen }; }
  function elemX(model, e, nen) {
    var X = new Float64Array(3 * nen), c = model.conn, P = model.X;
    for (var i = 0; i < nen; i++) { var n = c[e * nen + i]; X[3 * i] = P[3 * n]; X[3 * i + 1] = P[3 * n + 1]; X[3 * i + 2] = P[3 * n + 2]; }
    return X;
  }
  function elemK(model, e) {
    var m = model.mat[model.emat ? model.emat[e] : 0];
    if (model.kind === 'shell') { var s = shellK(elemX(model, e, 4), m.E, m.nu, m.t, model.kd); return { K: s.K, mm: s.mm, mt: m.rho * m.t, mr: m.rho * m.t * m.t * m.t / 12, nz: [s.f.R[6], s.f.R[7], s.f.R[8]], size: s.area, warp: s.f.warp }; }
    var b = solidK(elemX(model, e, 8), m.E, m.nu); return { K: b.K, mm: b.mm, mt: m.rho, mr: 0, nz: null, size: b.vol, warp: 0 };
  }

  /* ---------- numbering and the profile ---------- */
  function neighbours(model) {
    var D = dims(model), nn = D.nn, nen = D.nen, conn = model.conn, cnt = new Int32Array(nn + 1), i, e, k;
    for (i = 0; i < conn.length; i++) cnt[conn[i] + 1]++;
    for (i = 0; i < nn; i++) cnt[i + 1] += cnt[i];
    var pos = cnt.slice(0, nn), el = new Int32Array(conn.length);
    for (e = 0; e < D.ne; e++) for (k = 0; k < nen; k++) el[pos[conn[e * nen + k]]++] = e;
    var mark = new Int32Array(nn).fill(-1), ptr = new Int32Array(nn + 1), list = [];
    for (i = 0; i < nn; i++) {
      mark[i] = i;
      for (k = cnt[i]; k < cnt[i + 1]; k++) for (var q = 0; q < nen; q++) { var m = conn[el[k] * nen + q]; if (mark[m] !== i) { mark[m] = i; list.push(m); } }
      ptr[i + 1] = list.length;
    }
    return { ptr: ptr, list: Int32Array.from(list) };
  }
  /* Reverse Cuthill-McKee order of the nodes. */
  function rcm(nn, A) {
    var ptr = A.ptr, list = A.list, deg = new Int32Array(nn), order = new Int32Array(nn), level = new Int32Array(nn), done = new Uint8Array(nn), count = 0, i, k;
    for (i = 0; i < nn; i++) deg[i] = ptr[i + 1] - ptr[i];
    function bfs(start, out, o0) {   // breadth first from start over nodes not yet done; returns the number reached, levels in `level`
      var head = o0, tail = o0; out[tail++] = start; level[start] = 0; var stamp = [start]; done[start] = 2;
      while (head < tail) {
        var v = out[head++], nb = [];
        for (k = ptr[v]; k < ptr[v + 1]; k++) { var m = list[k]; if (!done[m]) { done[m] = 2; level[m] = level[v] + 1; nb.push(m); stamp.push(m); } }
        nb.sort(function (a, b) { return deg[a] - deg[b] || a - b; });
        for (k = 0; k < nb.length; k++) out[tail++] = nb[k];
      }
      return { n: tail - o0, stamp: stamp };
    }
    var tmp = new Int32Array(nn);
    for (;;) {
      var start = -1;
      for (i = 0; i < nn; i++) if (!done[i] && (start < 0 || deg[i] < deg[start])) start = i;
      if (start < 0) break;
      /* walk to a node at the far end of the piece, so that the levels are short */
      for (var round = 0, ecc = -1; round < 6; round++) {
        var r = bfs(start, tmp, 0), last = tmp[r.n - 1], far = level[last], best = last;
        for (i = r.n - 1; i >= 0 && level[tmp[i]] === far; i--) if (deg[tmp[i]] < deg[best]) best = tmp[i];
        for (i = 0; i < r.stamp.length; i++) done[r.stamp[i]] = 0;
        if (far <= ecc) break;
        ecc = far; start = best;
      }
      var res = bfs(start, order, count);
      for (i = 0; i < res.stamp.length; i++) done[res.stamp[i]] = 1;
      count += res.n;
    }
    for (i = 0, k = nn - 1; i < k; i++, k--) { var t = order[i]; order[i] = order[k]; order[k] = t; }
    return order;
  }
  /* Equation numbers for the unknowns that are not held, following a node order, and the profile of the matrix. */
  function number(model, fix, order) {
    var D = dims(model), nd = D.nd, nen = D.nen, eq = new Int32Array(D.nn * nd).fill(-1), n = 0, i, d, e, k;
    for (i = 0; i < D.nn; i++) { var nodeI = order ? order[i] : i; for (d = 0; d < nd; d++) if (!fix[nodeI * nd + d]) eq[nodeI * nd + d] = n++; }
    var first = new Int32Array(n), conn = model.conn;
    for (i = 0; i < n; i++) first[i] = i;
    for (e = 0; e < D.ne; e++) {
      var lo = n;
      for (k = 0; k < nen; k++) for (d = 0; d < nd; d++) { var q = eq[conn[e * nen + k] * nd + d]; if (q >= 0 && q < lo) lo = q; }
      for (k = 0; k < nen; k++) for (d = 0; d < nd; d++) { var q2 = eq[conn[e * nen + k] * nd + d]; if (q2 >= 0 && lo < first[q2]) first[q2] = lo; }
    }
    var ptr = new Float64Array(n + 1), work = 0;
    for (i = 0; i < n; i++) { var h = i - first[i]; ptr[i + 1] = ptr[i] + h + 1; work += h * h / 2; }
    return { eq: eq, n: n, first: first, ptr: ptr, size: ptr[n], work: work };
  }
  /* The cheaper of the model's own node order and the Cuthill-McKee order. */
  function numbering(model, fix) {
    var a = number(model, fix, null), b = number(model, fix, rcm(dims(model).nn, neighbours(model)));
    return b.work < a.work ? b : a;
  }

  /* ---------- profile storage: row i holds columns first[i] .. i ---------- */
  function assemble(model, num, shift) {
    var D = dims(model), nd = D.nd, nen = D.nen, ned = nd * nen, val = new Float64Array(num.size), eq = num.eq, ptr = num.ptr, first = num.first, conn = model.conn, e, a, b, idx = new Int32Array(ned), warp = 0;
    var cache = shift === undefined ? null : [];
    for (e = 0; e < D.ne; e++) {
      var el = elemK(model, e), K = el.K;
      if (el.warp > warp) warp = el.warp;
      for (a = 0; a < nen; a++) for (b = 0; b < nd; b++) idx[a * nd + b] = eq[conn[e * nen + a] * nd + b];
      if (shift) {   // K + shift * M
        for (a = 0; a < nen; a++) for (b = 0; b < nen; b++) {
          var m = el.mm[a * nen + b] * shift, c, d2;
          for (c = 0; c < 3; c++) K[(a * nd + c) * ned + b * nd + c] += m * el.mt;
          if (nd === 6) for (c = 0; c < 3; c++) for (d2 = 0; d2 < 3; d2++) K[(a * nd + 3 + c) * ned + b * nd + 3 + d2] += m * el.mr * ((c === d2 ? 1 : 0) - el.nz[c] * el.nz[d2]);
        }
      }
      for (a = 0; a < ned; a++) { var ia = idx[a]; if (ia < 0) continue; var base = ptr[ia] - first[ia]; for (b = 0; b < ned; b++) { var ib = idx[b]; if (ib >= 0 && ib <= ia) val[base + ib] += K[a * ned + b]; } }
      if (cache) cache.push({ mm: el.mm, mt: el.mt, mr: el.mr, nz: el.nz });
    }
    return { val: val, mass: cache, warp: warp };
  }
  /* L D L' in place. Returns -1, or the equation whose pivot is not safely positive. */
  function factor(val, num) {
    var n = num.n, first = num.first, ptr = num.ptr, i, j, k;
    for (i = 0; i < n; i++) {
      var fi = first[i], pi = ptr[i] - fi, d0 = val[pi + i];
      for (j = fi; j < i; j++) {
        var fj = first[j], pj = ptr[j] - fj, s = val[pi + j];
        for (k = fi > fj ? fi : fj; k < j; k++) s -= val[pi + k] * val[pj + k];
        val[pi + j] = s;
      }
      var d = d0;
      for (j = fi; j < i; j++) { var g = val[pi + j], l = g / val[ptr[j + 1] - 1]; val[pi + j] = l; d -= g * l; }
      if (!(d > 1e-12 * abs(d0)) || !(d0 > 0)) return i;
      val[pi + i] = d;
    }
    return -1;
  }
  function backsolve(val, num, x, o) {   // x[o .. o+n-1] in place
    var n = num.n, first = num.first, ptr = num.ptr, i, k; o = o || 0;
    for (i = 0; i < n; i++) { var fi = first[i], pi = ptr[i] - fi, s = x[o + i]; for (k = fi; k < i; k++) s -= val[pi + k] * x[o + k]; x[o + i] = s; }
    for (i = 0; i < n; i++) x[o + i] /= val[ptr[i + 1] - 1];
    for (i = n - 1; i >= 0; i--) { var f2 = first[i], p2 = ptr[i] - f2, xi = x[o + i]; if (xi !== 0) for (k = f2; k < i; k++) x[o + k] -= val[p2 + k] * xi; }
  }

  var MSG = {
    empty: 'There is no model to solve.',
    nosupport: 'Add at least one support: choose Support, then tap an edge or a face.',
    noload: 'Add a load: choose Load, then tap a named edge or face, or switch on Own weight.',
    held: 'The load sits only where the structure is held, so nothing moves. Free that edge or face, or put the load somewhere else.',
    unstable: 'The model can still slide or turn as a whole, so it has no single answer. Hold it in every direction.',
    illcond: 'The answer cannot be trusted: the supports may not hold the structure firmly, or the values are extreme. Hold more edges or faces, then check the thickness and the material.',
    toobig: 'This mesh is too fine to solve on a phone. Choose a coarser mesh.'
  };
  function fail(code, extra) { var r = { ok: false, error: code, msg: MSG[code] }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }

  /* Forces in the nodes that go with nodal values U (K times U), element by element. */
  function internal(model, U) {
    var D = dims(model), nd = D.nd, nen = D.nen, ned = nd * nen, f = new Float64Array(U.length), conn = model.conn, e, a, b, ue = new Float64Array(ned), idx = new Int32Array(ned);
    for (e = 0; e < D.ne; e++) {
      var any = false;
      for (a = 0; a < nen; a++) for (b = 0; b < nd; b++) { var q = conn[e * nen + a] * nd + b; idx[a * nd + b] = q; ue[a * nd + b] = U[q]; if (U[q] !== 0) any = true; }
      if (!any) continue;
      var K = elemK(model, e).K;
      for (a = 0; a < ned; a++) { var s = 0; for (b = 0; b < ned; b++) s += K[a * ned + b] * ue[b]; f[idx[a]] += s; }
    }
    return f;
  }
  /* Solve K U = F with the unknowns marked in `fix` held at zero. fix: Uint8Array, F: Float64Array, both over all unknowns. */
  function solve(model, fix, F, opt) {
    var D = dims(model), nt = D.nn * D.nd, i, held = 0, loaded = false;
    if (!D.nn || !D.ne) return fail('empty');
    var any = false;
    for (i = 0; i < nt; i++) { if (F[i] !== 0) any = true; if (fix[i]) held++; else if (F[i] !== 0) loaded = true; }
    if (!held) return fail('nosupport');
    if (!loaded) return fail(any ? 'held' : 'noload');
    var num = numbering(model, fix);
    if (num.work > ((opt && opt.cap) || CAP)) return fail('toobig', { work: num.work, n: num.n });
    var A = assemble(model, num), bad = factor(A.val, num);
    if (bad >= 0) return fail('unstable', { at: eqNode(num, bad, D.nd) });
    var x = new Float64Array(num.n), U = new Float64Array(nt);
    for (i = 0; i < nt; i++) if (num.eq[i] >= 0) x[num.eq[i]] = F[i];
    backsolve(A.val, num, x);
    for (i = 0; i < nt; i++) { if (num.eq[i] >= 0) U[i] = x[num.eq[i]]; if (!isFinite(U[i])) return fail('illcond'); }
    /* what the supports carry, and how well the equations are met */
    var fi = internal(model, U), R = new Float64Array(nt), res = 0, scale = 0;
    for (i = 0; i < nt; i++) { if (fix[i]) { R[i] = fi[i] - F[i]; if (abs(R[i]) > scale) scale = abs(R[i]); } else { var r = abs(fi[i] - F[i]); if (r > res) res = r; if (abs(F[i]) > scale) scale = abs(F[i]); } }
    var out = { ok: true, U: U, R: R, residual: scale > 0 ? res / scale : 0, n: num.n, work: num.work, size: num.size, nNodes: D.nn, nElems: D.ne, warp: A.warp };
    if (out.residual > 1e-5) return fail('illcond', { residual: out.residual });
    return out;
  }
  function eqNode(num, q, nd) { for (var i = 0; i < num.eq.length; i++) if (num.eq[i] === q) return (i / nd) | 0; return -1; }

  /* ---------- loads ---------- */
  /* Pressure on shell elements: p(x, y, z) in Pa, acting along the element's own normal (its local z). 2x2 points, so a pressure that varies is taken properly. */
  function shellPressure(model, elems, p, F) {
    for (var q = 0; q < elems.length; q++) {
      var e = elems[q], X = elemX(model, e, 4), f = frame4(X), n = [f.R[6], f.R[7], f.R[8]], g, i;
      for (g = 0; g < 4; g++) {
        var s = sh4(XI[g] * GP, ET[g] * GP, f.x, f.y), pt = [0, 0, 0];
        for (i = 0; i < 4; i++) { pt[0] += s.N[i] * X[3 * i]; pt[1] += s.N[i] * X[3 * i + 1]; pt[2] += s.N[i] * X[3 * i + 2]; }
        var pv = (typeof p === 'function' ? p(pt[0], pt[1], pt[2]) : p) * s.det;
        for (i = 0; i < 4; i++) { var nd = model.conn[e * 4 + i] * 6; F[nd] += s.N[i] * pv * n[0]; F[nd + 1] += s.N[i] * pv * n[1]; F[nd + 2] += s.N[i] * pv * n[2]; }
      }
    }
  }
  /* A force per unit area with a fixed direction on shell elements (for example the weight of a roof per square metre): w = [wx, wy, wz] in Pa. */
  function shellArea(model, elems, w, F) {
    for (var q = 0; q < elems.length; q++) {
      var e = elems[q], mm = shellK(elemX(model, e, 4), 1, 0, 1, 0).mm, i, j;   // only the integrals of Ni*Nj are used
      for (i = 0; i < 4; i++) { var s = 0; for (j = 0; j < 4; j++) s += mm[i * 4 + j]; var nd = model.conn[e * 4 + i] * 6; F[nd] += s * w[0]; F[nd + 1] += s * w[1]; F[nd + 2] += s * w[2]; }
    }
  }
  /* The four corner nodes of face f (0..5) of a brick, in an order that turns anticlockwise seen from outside. */
  var FACE = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
  /* Load on brick faces. faces: [[element, face], ...]. kind 'p': pressure p (Pa, or a function of x, y, z) pushing into the solid; kind 't': a force per unit area [tx, ty, tz]. Returns the area. */
  function solidFace(model, faces, kind, val, F) {
    var area = 0;
    for (var q = 0; q < faces.length; q++) {
      var e = faces[q][0], fc = FACE[faces[q][1]], n = [], P = [], g, i, k;
      for (i = 0; i < 4; i++) { n.push(model.conn[e * 8 + fc[i]]); P.push([model.X[3 * n[i]], model.X[3 * n[i] + 1], model.X[3 * n[i] + 2]]); }
      for (g = 0; g < 4; g++) {
        var xi = XI[g] * GP, et = ET[g] * GP, N = [], a = [0, 0, 0], b = [0, 0, 0], pt = [0, 0, 0];
        for (i = 0; i < 4; i++) {
          N.push(0.25 * (1 + XI[i] * xi) * (1 + ET[i] * et));
          for (k = 0; k < 3; k++) { a[k] += 0.25 * XI[i] * (1 + ET[i] * et) * P[i][k]; b[k] += 0.25 * ET[i] * (1 + XI[i] * xi) * P[i][k]; pt[k] += N[i] * P[i][k]; }
        }
        var c = cross(a, b), dA = sqrt(dot(c, c)), t;
        if (kind === 'p') { var pv = typeof val === 'function' ? val(pt[0], pt[1], pt[2]) : val; t = [-pv * c[0], -pv * c[1], -pv * c[2]]; } else t = [val[0] * dA, val[1] * dA, val[2] * dA];
        for (i = 0; i < 4; i++) for (k = 0; k < 3; k++) F[n[i] * 3 + k] += N[i] * t[k];
        area += dA;
      }
    }
    return area;
  }
  /* A force spread evenly along a chain of nodes (an edge): total [fx, fy, fz] in N. Works for shells (6 unknowns per node) and bricks (3). */
  function edgeForce(model, chain, total, F) {
    var nd = dims(model).nd, X = model.X, L = 0, i, k, len = [];
    for (i = 0; i < chain.length - 1; i++) { var a = chain[i], b = chain[i + 1], l = Math.hypot(X[3 * a] - X[3 * b], X[3 * a + 1] - X[3 * b + 1], X[3 * a + 2] - X[3 * b + 2]); len.push(l); L += l; }
    if (!(L > 0)) { if (chain.length) for (k = 0; k < 3; k++) F[chain[0] * nd + k] += total[k]; return 0; }
    for (i = 0; i < len.length; i++) for (k = 0; k < 3; k++) { var h = total[k] * len[i] / L / 2; F[chain[i] * nd + k] += h; F[chain[i + 1] * nd + k] += h; }
    return L;
  }
  /* Weight: the mass of every element times g = [gx, gy, gz] (m/s2). */
  function weight(model, g, F) {
    var D = dims(model), nen = D.nen, nd = D.nd, e, i, j, mass = 0;
    for (e = 0; e < D.ne; e++) {
      var m = model.mat[model.emat ? model.emat[e] : 0], X = elemX(model, e, nen), mm = model.kind === 'shell' ? shellK(X, 1, 0, 1, 0).mm : solidK(X, 1, 0.25).mm, rho = model.kind === 'shell' ? m.rho * m.t : m.rho;
      for (i = 0; i < nen; i++) { var s = 0; for (j = 0; j < nen; j++) s += mm[i * nen + j]; s *= rho; mass += s; var q = model.conn[e * nen + i] * nd; F[q] += s * g[0]; F[q + 1] += s * g[1]; F[q + 2] += s * g[2]; }
    }
    return mass;
  }

  /* ---------- values at element centres ---------- */
  /* Shell: six numbers per element (Nx, Ny, Nxy, Mx, My, Mxy in the element's axes). Brick: the six stresses in global axes. */
  function centres(model, U) {
    var D = dims(model), nen = D.nen, nd = D.nd, out = new Float64Array(6 * D.ne), ue = new Float64Array(nen * nd), e, a, b;
    for (e = 0; e < D.ne; e++) {
      var m = model.mat[model.emat ? model.emat[e] : 0], X = elemX(model, e, nen);
      for (a = 0; a < nen; a++) for (b = 0; b < nd; b++) ue[a * nd + b] = U[model.conn[e * nen + a] * nd + b];
      if (model.kind === 'shell') { var c = shellCentre(X, ue, m.E, m.nu, m.t); out.set(c.N, 6 * e); out.set(c.M, 6 * e + 3); } else out.set(solidCentre(X, ue, m.E, m.nu), 6 * e);
    }
    return out;
  }
  function vonMises3(s) { return sqrt(0.5 * ((s[0] - s[1]) * (s[0] - s[1]) + (s[1] - s[2]) * (s[1] - s[2]) + (s[2] - s[0]) * (s[2] - s[0])) + 3 * (s[3] * s[3] + s[4] * s[4] + s[5] * s[5])); }
  function vonMises2(sx, sy, txy) { return sqrt(sx * sx - sx * sy + sy * sy + 3 * txy * txy); }

  /* ---------- vibration modes ----------
     Subspace iteration on K + shift*M (the small shift lets a model that is not held be solved too).
     modesBegin sets it up, modesRound does one round and says whether it is finished, modesEnd gives the result,
     so a screen can stay alive between rounds. modes() runs them in one go. */
  function modesBegin(model, fix, want, opt) {
    var D = dims(model), nd = D.nd, nen = D.nen, ned = nd * nen, i, e, a, b, c;
    if (!D.nn || !D.ne) return fail('empty');
    var num = numbering(model, fix), n = num.n;
    if (!n) return fail('empty');
    if (num.work > ((opt && opt.cap) || CAP)) return fail('toobig', { work: num.work, n: n });
    /* a first pass for the sizes of K and M on the diagonal, to choose the shift */
    var tk = 0, tm = 0;
    for (e = 0; e < D.ne; e++) { var el = elemK(model, e); for (a = 0; a < nen; a++) for (c = 0; c < nd; c++) { var q0 = num.eq[model.conn[e * nen + a] * nd + c]; if (q0 >= 0) { tk += el.K[(a * nd + c) * (ned + 1)]; tm += el.mm[a * (nen + 1)] * (c < 3 ? el.mt : el.mr * (1 - el.nz[c - 3] * el.nz[c - 3])); } } }
    if (!(tm > 0)) return fail('illcond');
    var sig = 1e-7 * tk / tm, A = assemble(model, num, sig);
    if (factor(A.val, num) >= 0) return fail('illcond');
    var mass = A.mass, eqs = new Int32Array(D.ne * ned), total = 0;
    for (e = 0; e < D.ne; e++) { for (a = 0; a < nen; a++) { for (c = 0; c < nd; c++) eqs[e * ned + a * nd + c] = num.eq[model.conn[e * nen + a] * nd + c]; for (b = 0; b < nen; b++) total += mass[e].mm[a * nen + b] * mass[e].mt; } }
    want = Math.min(want || 10, n);
    var q = Math.min(n, Math.max(2 * want, want + 8)), X = new Float64Array(n * q), seed = 12345;
    for (i = 0; i < n * q; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; X[i] = seed / 0x7fffffff - 0.5; }
    for (i = 0; i < n; i++) X[i] = 1;
    return { ok: true, D: D, num: num, n: n, val: A.val, mass: mass, eqs: eqs, total: total, sig: sig, want: want, q: q, X: X, Y: new Float64Array(n * q), Z: new Float64Array(n * q), MY: new Float64Array(n * q),
      mu: [], last: null, it: 0, conv: false, tol: (opt && opt.tol) || 1e-6, maxIt: (opt && opt.maxIt) || 40 };
  }
  function mulM(st, x, xo, y, yo) {   // y = M x for one vector (equation numbering)
    var D = st.D, nd = D.nd, nen = D.nen, ned = nd * nen, n = st.n, eqs = st.eqs, mass = st.mass;
    for (var z = 0; z < n; z++) y[yo + z] = 0;
    for (var e = 0; e < D.ne; e++) {
      var me = mass[e], mm = me.mm, o = e * ned;
      for (var a = 0; a < nen; a++) for (var b = 0; b < nen; b++) {
        var m = mm[a * nen + b]; if (m === 0) continue;
        var pa = o + a * nd, pb = o + b * nd, c, ia, ib, mt = m * me.mt;
        for (c = 0; c < 3; c++) { ia = eqs[pa + c]; ib = eqs[pb + c]; if (ia >= 0 && ib >= 0) y[yo + ia] += mt * x[xo + ib]; }
        if (nd === 6) {   // a turn about the normal of a flat element carries no mass
          var nz = me.nz, mr = m * me.mr, i3 = eqs[pb + 3], i4 = eqs[pb + 4], i5 = eqs[pb + 5], r0 = i3 >= 0 ? x[xo + i3] : 0, r1 = i4 >= 0 ? x[xo + i4] : 0, r2 = i5 >= 0 ? x[xo + i5] : 0, dn = nz[0] * r0 + nz[1] * r1 + nz[2] * r2;
          ia = eqs[pa + 3]; if (ia >= 0) y[yo + ia] += mr * (r0 - nz[0] * dn);
          ia = eqs[pa + 4]; if (ia >= 0) y[yo + ia] += mr * (r1 - nz[1] * dn);
          ia = eqs[pa + 5]; if (ia >= 0) y[yo + ia] += mr * (r2 - nz[2] * dn);
        }
      }
    }
  }
  /* One round. Returns true when the wanted modes have settled (or the rounds are used up), 'illcond' if the numbers broke down. */
  function modesRound(st) {
    var n = st.n, q = st.q, X = st.X, Y = st.Y, Z = st.Z, MY = st.MY, i, j, k, s;
    for (j = 0; j < q; j++) { mulM(st, X, j * n, Z, j * n); for (i = 0; i < n; i++) Y[j * n + i] = Z[j * n + i]; backsolve(st.val, st.num, Y, j * n); mulM(st, Y, j * n, MY, j * n); }
    var Kr = new Float64Array(q * q), Mr = new Float64Array(q * q);
    for (i = 0; i < q; i++) for (j = i; j < q; j++) { var s1 = 0, s2 = 0, oi = i * n, oj = j * n; for (k = 0; k < n; k++) { s1 += Y[oi + k] * Z[oj + k]; s2 += Y[oi + k] * MY[oj + k]; } Kr[i * q + j] = Kr[j * q + i] = s1; Mr[i * q + j] = Mr[j * q + i] = s2; }
    if (!chol(Mr, q)) return 'illcond';
    var C = new Float64Array(q * q);   // C = L^-1 Kr L^-T
    for (j = 0; j < q; j++) for (i = 0; i < q; i++) { s = Kr[i * q + j]; for (k = 0; k < i; k++) s -= Mr[i * q + k] * C[k * q + j]; C[i * q + j] = s / Mr[i * q + i]; }
    for (i = 0; i < q; i++) for (j = 0; j < q; j++) { s = C[i * q + j]; for (k = 0; k < j; k++) s -= Mr[j * q + k] * C[i * q + k]; C[i * q + j] = s / Mr[j * q + j]; }
    for (i = 0; i < q; i++) for (j = i + 1; j < q; j++) C[i * q + j] = C[j * q + i] = (C[i * q + j] + C[j * q + i]) / 2;
    var ev = jacobi(C, q), ord = ev.w.map(function (v, ix) { return ix; }).sort(function (p, r) { return ev.w[p] - ev.w[r]; });
    var Q = new Float64Array(q * q);   // back to the big space: X = Y * L^-T * (vectors)
    for (j = 0; j < q; j++) { var src = ord[j]; for (i = q - 1; i >= 0; i--) { s = ev.V[i * q + src]; for (k = i + 1; k < q; k++) s -= Mr[k * q + i] * Q[k * q + j]; Q[i * q + j] = s / Mr[i * q + i]; } }
    X.fill(0);
    for (j = 0; j < q; j++) for (k = 0; k < q; k++) { var w = Q[k * q + j]; if (w === 0) continue; var ox = j * n, oy = k * n; for (i = 0; i < n; i++) X[ox + i] += w * Y[oy + i]; }
    st.mu = ord.map(function (o) { return ev.w[o]; }); st.it++;
    if (st.last) { var worst = 0; for (j = 0; j < st.want; j++) worst = Math.max(worst, abs(st.mu[j] - st.last[j]) / Math.max(abs(st.mu[j]), st.sig)); if (worst < st.tol) st.conv = true; }
    st.last = st.mu.slice();
    return st.conv || st.it >= st.maxIt;
  }
  function modesEnd(st) {
    var out = [], n = st.n, nd = st.D.nd, nt = st.D.nn * nd, i, j;
    for (j = 0; j < st.want; j++) {
      var lam = st.mu[j] - st.sig, sh = new Float64Array(nt), mx = 0;
      for (i = 0; i < nt; i++) if (st.num.eq[i] >= 0) sh[i] = st.X[j * n + st.num.eq[i]];
      for (i = 0; i < st.D.nn; i++) mx = Math.max(mx, Math.hypot(sh[nd * i], sh[nd * i + 1], sh[nd * i + 2]));
      if (mx > 0) for (i = 0; i < nt; i++) sh[i] /= mx;
      /* X is scaled so that the modal mass is 1: with the largest movement set to 1 the modal mass becomes 1 / mx^2 */
      out.push({ f: sqrt(Math.max(0, lam)) / (2 * Math.PI), lam: lam, shape: sh, rigid: lam < 1e-4 * st.sig, mgen: mx > 0 ? 1 / (mx * mx) : 0, peak: mx });   // peak: the largest movement at unit modal mass, in 1/sqrt(kg)
    }
    return { ok: true, modes: out, mass: st.total, iterations: st.it, converged: st.conv, n: n, work: st.num.work, shift: st.sig };
  }
  function modes(model, fix, want, opt) {
    var st = modesBegin(model, fix, want, opt), r;
    if (!st.ok) return st;
    do { r = modesRound(st); if (r === 'illcond') return fail('illcond'); } while (!r);
    return modesEnd(st);
  }

  return { KD: KD, CAP: CAP, MSG: MSG, shellK: shellK, shellCentre: shellCentre, solidK: solidK, solidCentre: solidCentre, frame4: frame4, FACE: FACE,
    dims: dims, elemX: elemX, elemK: elemK, neighbours: neighbours, rcm: rcm, number: number, numbering: numbering, assemble: assemble, factor: factor, backsolve: backsolve,
    solve: solve, internal: internal, modes: modes, modesBegin: modesBegin, modesRound: modesRound, modesEnd: modesEnd, shellPressure: shellPressure, shellArea: shellArea, solidFace: solidFace, edgeForce: edgeForce, weight: weight,
    centres: centres, vonMises2: vonMises2, vonMises3: vonMises3, chol: chol, cholSolve: cholSolve, jacobi: jacobi };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = FEMS;
