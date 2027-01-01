// 把整條街的幾何依材質合併成少數幾個 mesh，手機才跑得動。UV 以公尺計，相鄰牆段紋理會接續。
import * as THREE from '../vendor/three.module.min.js';

const V = new THREE.Vector3(), N = new THREE.Vector3(), NM = new THREE.Matrix3(), C = new THREE.Color();
export class Batch {
  constructor(tile) { this.tile = tile; this.skin = null; this.parts = {}; this.m = new THREE.Matrix4(); this.stack = []; }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    this.stack.push(this.m.clone());
    this.m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z)); return this;
  }
  pop() { this.m = this.stack.pop(); return this; }
  at(x, y, z, ry, rx, rz, fn) { this.push(x, y, z, ry, rx, rz); fn(); this.pop(); }
  // skin：材質替換表（街道樣板用，見 style.js）；平常是 null，畫什麼就是什麼
  code(mat) { return this.skin?.[mat] || mat; }
  part(mat) { mat = this.code(mat); return this.parts[mat] || (this.parts[mat] = { p: [], n: [], u: [], c: [], i: [] }); }
  vert(P, x, y, z, nx, ny, nz, u, v, r, g, b) {
    V.set(x, y, z).applyMatrix4(this.m); N.set(nx, ny, nz).applyMatrix3(this.nm).normalize();
    P.p.push(V.x, V.y, V.z); P.n.push(N.x, N.y, N.z); P.u.push(u, v); P.c.push(r, g, b);
  }
  tint(t) { C.set(t ?? 0xffffff); return C; }
  // ao：底部壓暗，讓牆腳不會像浮在地上。lit 是頂部的明暗，only 只畫哪一軸的兩面（0 x、1 y、2 z），把一面牆切成許多格時才需要給
  box(mat, x, y, z, sx, sy, sz, tint, ao = 1, lit = 1, only = -1) {
    const P = this.part(mat), k = 1 / (this.tile[this.code(mat)] || 1), c = this.tint(tint), r = c.r, g = c.g, b = c.b; this.nm = NM.getNormalMatrix(this.m);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2, grain = mat === 'timber' || mat === 'planks', off = mat === 'timber' ? (Math.abs(x * 7.3 + y * 3.1 + z * 5.7) % 1) : 0;
    const F = [[2, 1, 0, 1], [2, 1, 0, -1], [0, 1, 2, 1], [0, 1, 2, -1], [0, 2, 1, 1], [0, 2, 1, -1]], h = [hx, hy, hz], o = [x, y, z];
    for (const [a, w, n, s] of F) {
      if (only >= 0 && n !== only) continue;
      const i0 = P.p.length / 3, nn = [0, 0, 0]; nn[n] = s; const swap = grain && h[w] > h[a];
      for (const [da, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = [0, 0, 0]; q[a] = o[a] + da * h[a]; q[w] = o[w] + dw * h[w]; q[n] = o[n] + s * h[n];
        let u = q[a] * k + off, v = q[w] * k + off; if (swap) [u, v] = [v, u];
        const f = q[1] < o[1] ? ao : lit; this.vert(P, q[0], q[1], q[2], ...nn, u, v, r * f, g * f, b * f);
      }
      const flip = (n === 2 ? 1 : -1) * s > 0; // 讓每一面都朝外
      if (flip) P.i.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3); else P.i.push(i0, i0 + 2, i0 + 1, i0, i0 + 3, i0 + 2);
    }
  }
  // 旋轉體：prof 為 [半徑, 高度] 由下而上。
  lathe(mat, x, y, z, prof, seg = 10, tint) {
    const P = this.part(mat), k = 1 / (this.tile[this.code(mat)] || 1), c = this.tint(tint); this.nm = NM.getNormalMatrix(this.m);
    for (let j = 0; j < prof.length - 1; j++) {
      const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], i0 = P.p.length / 3, l = Math.hypot(r1 - r0, y1 - y0) || 1, ny = (r0 - r1) / l, nr = (y1 - y0) / l;
      for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), u = a * Math.max(r0, r1, .05) * k; this.vert(P, x + ca * r0, y + y0, z + sa * r0, ca * nr, ny, sa * nr, u, y0 * k, c.r, c.g, c.b); this.vert(P, x + ca * r1, y + y1, z + sa * r1, ca * nr, ny, sa * nr, u, (y0 + l) * k, c.r, c.g, c.b); }
      for (let i = 0; i < seg; i++) { const a = i0 + i * 2; P.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  }
  cyl(mat, x, y, z, r, h, seg, tint) { this.lathe(mat, x, y, z, [[0, 0], [r, 0], [r, h], [0, h]], seg, tint); }
  poly(mat, pts, tint, uv) { // 凸多邊形，逆時針為正面
    const P = this.part(mat), k = 1 / (this.tile[this.code(mat)] || 1), c = this.tint(tint), i0 = P.p.length / 3; this.nm = NM.getNormalMatrix(this.m);
    const a = pts[0], b = pts[1], d = pts[2], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    pts.forEach((q, i) => this.vert(P, ...q, ...n, uv ? uv[i][0] : (Math.abs(n[0]) > Math.abs(n[2]) ? q[2] : q[0]) * k, uv ? uv[i][1] : q[1] * k, c.r, c.g, c.b));
    for (let i = 1; i < pts.length - 1; i++) P.i.push(i0, i0 + i, i0 + i + 1);
  }
  // 水平多邊形，正面朝上；UV 與方塊頂面相同，紋理會接續
  flat(mat, pts, y, tint) {
    const P = this.part(mat), k = 1 / (this.tile[this.code(mat)] || 1), c = this.tint(tint), i0 = P.p.length / 3; this.nm = NM.getNormalMatrix(this.m);
    let A = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; });
    for (const [x, z] of pts) this.vert(P, x, y, z, 0, 1, 0, x * k, z * k, c.r, c.g, c.b);
    for (let i = 1; i < pts.length - 1; i++) A > 0 ? P.i.push(i0, i0 + i + 1, i0 + i) : P.i.push(i0, i0 + i, i0 + i + 1);
  }
  // 把一塊現成的網格（{p,n,u,c,i}，見 goods.js）放進合併批次；ry 轉向，s 是 [x, y, z] 縮放，tint 乘在頂點顏色上
  mesh(mat, g, x, y, z, ry, s, tint) {
    const P = this.part(mat), c = this.tint(tint), r = c.r, q = c.g, b = c.b, i0 = P.p.length / 3; this.push(x, y, z, ry); this.m.scale(V.set(...s)); this.nm = NM.getNormalMatrix(this.m);
    for (let i = 0, n = g.p.length / 3; i < n; i++) { const a = i * 3; this.vert(P, g.p[a], g.p[a + 1], g.p[a + 2], g.n[a], g.n[a + 1], g.n[a + 2], g.u[i * 2], g.u[i * 2 + 1], g.c[a] * r, g.c[a + 1] * q, g.c[a + 2] * b); }
    for (const i of g.i) P.i.push(i0 + i); this.pop();
  }
  // 平滑曲面：f(u, v) 給出點，u、v 從 0 到 1；正面朝 ∂u × ∂v。UV 依中線長度換算成公尺，紋理沿 u
  surf(mat, f, nu, nv, tint) {
    const P = this.part(mat), k = 1 / (this.tile[this.code(mat)] || 1), c = this.tint(tint), i0 = P.p.length / 3, e = .01, D = (a, b) => [b[0] - a[0], b[1] - a[1], b[2] - a[2]], len = g => { let l = 0; for (let i = 0; i < 12; i++) l += Math.hypot(...D(g(i / 12), g((i + 1) / 12))); return l; }, lu = len(t => f(t, .5)) * k, lv = len(t => f(.5, t)) * k; this.nm = NM.getNormalMatrix(this.m);
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = i / nu, v = j / nv, a = Math.max(e, Math.min(1 - e, u)), b = Math.max(e, Math.min(1 - e, v)), [ux, uy, uz] = D(f(a - e, b), f(a + e, b)), [vx, vy, vz] = D(f(a, b - e), f(a, b + e)); this.vert(P, ...f(u, v), uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx, u * lu, v * lv, c.r, c.g, c.b); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = i0 + j * (nu + 1) + i, d = a + nu + 1; P.i.push(a, a + 1, d + 1, a, d + 1, d); }
  }
  build(mats, group) {
    for (const [name, P] of Object.entries(this.parts)) {
      if (!mats[name]) throw new Error('沒有這種材質：' + name);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(P.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(P.c, 3)); g.setIndex(P.i);
      const m = new THREE.Mesh(g, mats[name]); m.name = name; m.castShadow = !mats[name].transparent; m.receiveShadow = true; group.add(m);
    }
    this.parts = {};
  }
}
