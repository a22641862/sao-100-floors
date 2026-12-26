// 碰撞體都是可繞 Y 軸旋轉的方塊：{x,z,hx,hz,yaw,y0,y1}。純數學，不依賴 three.js，方便測試。
export class Colliders {
  constructor() { this.list = []; }
  add(c) {
    if (c.circle) { c.hx = c.hz = c.r * Math.SQRT1_2; c.noCam = true; } // 圓形：只擋人，hx／hz 是內接方塊
    const R = c.r; c.cos = Math.cos(c.yaw || 0); c.sin = Math.sin(c.yaw || 0);
    c.r = c.circle ? R : Math.hypot(c.hx, c.hz); c.on = true;
    this.list.push(c); return c;
  }
  // 把半徑 r 的圓推出所有方塊。
  // low：一般障礙物用的腳底高度（腳下地面，跳起來也不變）；y0：平台與斜面用的實際腳底高度。
  resolve(p, r, y0, y1, low = y0) {
    for (let pass = 0; pass < 3; pass++) {
      let hit = false;
      for (const c of this.list) {
        if (!c.on || c.y1 <= (c.raised ? y0 : low) || c.y0 >= y1) continue;
        const dx = p.x - c.x, dz = p.z - c.z;
        const reach = c.r + r;
        if (dx * dx + dz * dz > reach * reach) continue;
        if (c.circle) { const d = Math.hypot(dx, dz) || 1e-6, ux = d > 1e-5 ? dx / d : 1, uz = d > 1e-5 ? dz / d : 0; if (reach - d < 1e-9) continue; p.x = c.x + ux * reach; p.z = c.z + uz * reach; hit = true; continue; }
        const lx = dx * c.cos - dz * c.sin, lz = dx * c.sin + dz * c.cos;
        const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
        let ex = lx - qx, ez = lz - qz, nx = lx, nz = lz;
        const d2 = ex * ex + ez * ez;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const k = r / Math.sqrt(d2); nx = qx + ex * k; nz = qz + ez * k;
        } else {
          const px = c.hx - Math.abs(lx), pz = c.hz - Math.abs(lz);
          if (px < pz) nx = (lx < 0 ? -1 : 1) * (c.hx + r); else nz = (lz < 0 ? -1 : 1) * (c.hz + r);
        }
        p.x = c.x + nx * c.cos + nz * c.sin; p.z = c.z - nx * c.sin + nz * c.cos;
        hit = true;
      }
      if (!hit) break;
    }
    return p;
  }
  // 頭頂上方最低的障礙物底面
  ceiling(p, r, head) {
    let y = Infinity;
    for (const c of this.list) {
      if (!c.on || c.circle || c.y0 < head || c.y0 >= y) continue; const dx = p.x - c.x, dz = p.z - c.z;
      if (Math.abs(dx * c.cos - dz * c.sin) < c.hx + r && Math.abs(dx * c.sin + dz * c.cos) < c.hz + r) y = c.y0;
    }
    return y;
  }
  // 射線對外擴 skin 的方塊，回傳可走的最遠距離。第三人稱相機用。
  cast(o, d, max, skin) {
    let best = max;
    for (const c of this.list) {
      if (!c.on || c.noCam) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const lo = [dx * c.cos - dz * c.sin, o.y, dx * c.sin + dz * c.cos];
      const ld = [d.x * c.cos - d.z * c.sin, d.y, d.x * c.sin + d.z * c.cos];
      const mn = [-c.hx - skin, c.y0 - skin, -c.hz - skin], mx = [c.hx + skin, c.y1 + skin, c.hz + skin];
      let t0 = -Infinity, t1 = Infinity;
      for (let i = 0; i < 3; i++) {
        if (Math.abs(ld[i]) < 1e-9) { if (lo[i] < mn[i] || lo[i] > mx[i]) { t0 = 1; t1 = 0; break; } continue; }
        let a = (mn[i] - lo[i]) / ld[i], b = (mx[i] - lo[i]) / ld[i];
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      }
      if (t0 > t1 || t1 < 0) continue;
      if (t0 < 0) { // 起點已在外擴層內：只有朝實體前進時才算擋住
        const inside = Math.abs(lo[0]) < c.hx && Math.abs(lo[2]) < c.hz && lo[1] > c.y0 && lo[1] < c.y1;
        if (inside) continue;
        const cx = Math.max(-c.hx, Math.min(c.hx, lo[0])) - lo[0], cy = Math.max(c.y0, Math.min(c.y1, lo[1])) - lo[1], cz = Math.max(-c.hz, Math.min(c.hz, lo[2])) - lo[2];
        if (cx * ld[0] + cy * ld[1] + cz * ld[2] <= 1e-6) continue;
        t0 = 0;
      }
      if (t0 < best) best = t0;
    }
    return best;
  }
}
