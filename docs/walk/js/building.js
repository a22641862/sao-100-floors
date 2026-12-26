// 依 layout 的一筆建築資料長出整棟房子。局部座標：地面中心為原點，+Z 是臨街正面。
import { PIECES, IRON, BRASS, DK } from './furniture.js';
import { rng } from './textures.js';
const T = .26, IN = .08, DOOR_H = 2.1;

export function hashId(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; }

// 有開口的牆：把牆切成直條，只畫實心的部分。
function wall(b, mat, along, fixed, a0, a1, y0, y1, th, holes, tint) {
  const xs = [a0, a1]; for (const h of holes) xs.push(h.a, h.b); xs.sort((p, q) => p - q);
  for (let i = 0; i < xs.length - 1; i++) {
    const l = xs[i], r = xs[i + 1]; if (r - l < 1e-4) continue; const m = (l + r) / 2, hs = holes.filter(h => h.a < m && h.b > m).sort((p, q) => p.y0 - q.y0);
    let y = y0; const seg = (s, e) => { if (e - s < 1e-4) return; const ao = s < .2 ? .62 : .92; along === 'x' ? b.box(mat, m, (s + e) / 2, fixed, r - l, e - s, th, tint, ao) : b.box(mat, fixed, (s + e) / 2, m, th, e - s, r - l, tint, ao); };
    for (const h of hs) { seg(y, h.y0); y = h.y1; } seg(y, y1);
  }
}

// 窗：石框或木框、窗台、中梃、格條、窗扇。z=0 是牆面，+Z 朝外。
function windowUnit(b, x, y, w, h, frame, o = {}) {
  const f = .11, z = .04; b.box(frame, x, y - f / 2 - .02, z + .05, w + .4, f, .26); b.box(frame, x, y + h + f / 2, z, w + .3, f + .03, .16);
  for (const s of [-1, 1]) b.box(frame, x + s * (w / 2 + f / 2), y + h / 2, z, f, h, .14);
  b.box(o.glass || 'pane', x, y + h / 2, o.gz ?? .012, w, h, .012); const n = Math.max(2, Math.round(w / .5));
  for (let i = 1; i < n; i++) b.box('timber', x - w / 2 + i * w / n, y + h / 2, .03, .045, h, .05, DK); b.box('timber', x, y + h * .64, .03, w, .045, .05, DK);
  if (o.shutter) for (const s of [-1, 1]) { const sw = w / 2; b.at(x + s * (w / 2 + f + sw / 2 + .02), y + h / 2, .06, s * -.14, 0, 0, () => { b.box('planks', 0, 0, 0, sw, h, .04, o.shutter); for (const q of [-.3, .3]) b.box('planks', 0, q * h, .03, sw, .08, .03, o.shutter); }); }
}

export function buildBuilding(ctx, d, set) {
  const { b, kit, colliders } = ctx, yaw = (d.rotation || 0) * Math.PI / 180, R = rng(hashId(d.id)), [w, dp] = d.size, H = d.storeyHeight, n = d.storeys, M = d.materials, hw = w / 2, hd = dp / 2, C = d.colors || {}, wallC = C.wall, shut = C.shutter || 0x3f6d68, F0 = ctx.floorY;
  const c = Math.cos(yaw), s = Math.sin(yaw), world = (x, z) => [d.position[0] + x * c + z * s, d.position[1] - x * s + z * c];
  const solid = (x, z, sx, sz, y0, y1, ry = 0) => { const [X, Z] = world(x, z); return colliders.add({ x: X, z: Z, hx: sx / 2, hz: sz / 2, yaw: yaw + ry, y0, y1 }); };
  const K = kit(b, solid, world, yaw, R, d.id, F0);
  b.push(d.position[0], F0, d.position[1], yaw);

  // ---- 一樓：真的有厚度的牆，內外材質不同 ----
  const door = d.door, dx = door ? door.offset || 0 : 0, dw = door ? door.width || 1.3 : 0, holes = [], front = [];
  if (door) holes.push({ a: dx - dw / 2, b: dx + dw / 2, y0: 0, y1: DOOR_H });
  const ww = 1.7, wy = .95, wh = 1.35;
  for (const x of d.shopWindows || []) { front.push(x); holes.push({ a: x - ww / 2, b: x + ww / 2, y0: wy, y1: wy + wh }); }
  const back = (d.backWindows || []).map(x => ({ a: x - .6, b: x + .6, y0: 1.1, y1: 2.3 }));
  wall(b, M.ground, 'x', hd - T / 2, -hw, hw, 0, H, T, holes, C.ground); wall(b, M.ground, 'x', -hd + T / 2, -hw, hw, 0, H, T, back, C.ground);
  for (const q of [-1, 1]) wall(b, M.ground, 'z', q * (hw - T / 2), -hd + T, hd - T, 0, H, T, [], C.ground);
  const iw = C.interior || 0xe8dcc6, ih = H - .12;
  wall(b, 'plaster', 'x', hd - T - IN / 2, -hw + T, hw - T, 0, ih, IN, holes, iw); wall(b, 'plaster', 'x', -hd + T + IN / 2, -hw + T, hw - T, 0, ih, IN, back, iw);
  for (const q of [-1, 1]) wall(b, 'plaster', 'z', q * (hw - T - IN / 2), -hd + T, hd - T, 0, ih, IN, [], iw);
  // 腰板、地板、天花與樑
  for (const q of [-1, 1]) { b.box('planks', q * (hw - T - IN - .02), .5, 0, .04, 1, dp - 2 * T - .2, DK); b.box('timber', q * (hw - T - IN - .03), 1.03, 0, .07, .07, dp - 2 * T - .2, DK); }
  b.box('planks', 0, .5, -hd + T + IN + .02, w - 2 * T - .2, 1, .04, DK); b.box('timber', 0, 1.03, -hd + T + IN + .03, w - 2 * T - .2, .07, .07, DK);
  b.box(M.floor || 'planks', 0, -.05, 0, w - .1, .1, dp - .1, C.floor || 0xd8c4a8); b.box('planks', 0, H - .06, 0, w - .1, .12, dp - .1, 0x9a8468);
  const nb = Math.round(w / 1.9); for (let i = 1; i < nb; i++) b.box('timber', -hw + i * w / nb, H - .24, 0, .2, .26, dp - 2 * T - .05, 0x8f7a66); b.box('timber', 0, H - .4, 0, w - 2 * T - .05, .3, .26, 0x8f7a66);
  // 碰撞：窗戶算實心，門洞留空，門楣以上擋相機
  const wallH = F0 + H;
  if (door && d.enterable) { const L = dx - dw / 2 + hw, Rr = hw - dx - dw / 2; solid(-hw + L / 2, hd - T / 2 - IN / 2, L, T + IN, 0, wallH); solid(hw - Rr / 2, hd - T / 2 - IN / 2, Rr, T + IN, 0, wallH); solid(dx, hd - T / 2, dw, T, F0 + DOOR_H, wallH); } else solid(0, hd - T / 2, w, T, 0, wallH);
  solid(0, -hd + T / 2 + IN / 2, w, T + IN, 0, wallH); for (const q of [-1, 1]) solid(q * (hw - T / 2 - IN / 2), 0, T + IN, dp, 0, wallH);

  // 轉角石與基座
  for (const q of [-1, 1]) for (const zz of [-1, 1]) for (let y = 0, i = 0; y < H - .1; y += .42, i++) { const L = i % 2 ? .62 : .4, D = i % 2 ? .4 : .62; b.box('ashlar', q * (hw - L / 2 + .035), y + .2, zz * (hd - D / 2 + .035), L, .385, D, i % 2 ? 0xfff6ee : 0xe9dedb, y ? 1 : .6); }
  const plinth = (a, e) => { if (e - a > .05) b.box('ashlar', (a + e) / 2, .2, hd + .04, e - a, .4, .12, 0xd6cbc6, .6); }; if (door) { plinth(-hw, dx - dw / 2 - .22); plinth(dx + dw / 2 + .22, hw); } else plinth(-hw, hw); b.box('ashlar', 0, .2, -hd - .04, w, .4, .12, 0xd6cbc6, .6); for (const q of [-1, 1]) b.box('ashlar', q * (hw + .04), .2, 0, .12, .4, dp, 0xd6cbc6, .6);

  // 臨街窗與門框
  for (const x of front) b.at(0, 0, hd, 0, 0, 0, () => { windowUnit(b, x, wy, ww, wh, 'timber', { glass: 'glass', gz: -.12 }); flowerBox(K, b, x, wy - .16, .2, ww - .1, R); });
  for (const h of back) b.at(0, 0, -hd, Math.PI, 0, 0, () => windowUnit(b, -(h.a + h.b) / 2, 1.1, 1.2, 1.2, 'timber', { glass: 'glass', gz: -.12 }));
  if (door) b.at(dx, 0, hd, 0, 0, 0, () => {
    for (const q of [-1, 1]) { for (let i = 0; i < 5; i++) b.box('ashlar', q * (dw / 2 + (i % 2 ? .15 : .12)), i * .42 + .21, .02, i % 2 ? .3 : .24, .4, .3, i % 2 ? 0xfff4ec : 0xe2d6d2, i ? 1 : .6); b.box('timber', q * (dw / 2 - .02), 1.05, -.17, .05, 2.1, .34, DK); }
    // 門頂的弧形石券：七塊楔石
    for (let i = 0; i < 7; i++) { const a = (i - 3) * .27; b.at(Math.sin(a) * (dw / 2 + .32), DOOR_H - .34 + Math.cos(a) * .62, .04, 0, 0, -a * .75, () => b.box('ashlar', 0, 0, 0, .27, i === 3 ? .46 : .36, .3, i === 3 ? 0xffe9d0 : 0xf0e4de)); }
    b.box('ashlar', 0, -.02, .12, dw + .7, .1, .6, 0xcfc6c2); 
  });
  if (door && d.enterable) ctx.doors.push({ x: world(dx, hd - T / 2)[0], z: world(dx, hd - T / 2)[1], yaw, w: dw, h: DOOR_H, y: F0, color: C.door || 0x5a7a74, open: 0 });

  // ---- 二樓以上：外挑木構 ----
  const jet = d.jetty ?? .45; let y = H, fz = hd;
  for (let f = 1; f < n; f++) {
    const j = f === 1 ? jet : jet * .5; if (j > 0) { for (let i = 0; i <= Math.round(w / 1.3); i++) { const x = -hw + .15 + i * (w - .3) / Math.round(w / 1.3); b.box('timber', x, y - .05, fz + j / 2, .17, .2, j + .2, DK); b.at(x, y - .32, fz + j * .32, 0, .8, 0, () => b.box('timber', 0, 0, 0, .13, .13, j * 1.25 + .1, DK)); } }
    fz += j; const depth = fz + hd, zc = (fz - hd) / 2, h = d.upperHeight || 3;
    b.box(M.upper, 0, y + h / 2, zc, w, h, depth, wallC); solid(0, zc, w, depth, F0 + y, F0 + y + h);
    const faces = [[0, fz, 0, w, true], [0, -hd, Math.PI, w, true], [hw, zc, Math.PI / 2, depth, false], [-hw, zc, -Math.PI / 2, depth, false]];
    for (const [x, z, ry, len, win] of faces) b.at(x, y, z, ry, 0, 0, () => facade(K, b, len, h, M.frame, shut, win, R, d.pattern || 0, z === fz && f === 1));
    y += h;
  }
  roof(K, b, d, y, w, fz + hd, (fz - hd) / 2, M, C, R, solid, F0, wallC);

  // ---- 招牌 ----
  if (d.sign) { const sx = d.sign.offset ?? dx + dw / 2 + 1; b.at(sx, 2.95, hd, 0, 0, 0, () => { b.box('metal', 0, .14, .75, .05, .05, 1.5, IRON); b.at(0, -.13, .38, 0, .75, 0, () => b.box('metal', 0, 0, 0, .035, .035, .75, IRON)); b.lathe('metal', 0, .1, 1.52, [[0, 0], [.05, .04], [0, .12]], 6, BRASS); for (const q of [.55, 1.25]) b.box('metal', 0, .05, q, .02, .16, .02, IRON); b.box('timber', 0, -.36, .9, .07, .7, 1.12, DK); });
    ctx.signs.push({ d, at: q => { const p = world(sx + q * .041, hd + .9); return [p[0], F0 + 2.59, p[1]]; }, yaw }); }
  if (d.awning) { const { offset, width, color } = d.awning; b.at(offset, 2.72, hd + .02, 0, .42, 0, () => { const k = Math.round(width / .36); for (let i = 0; i < k; i++) { const x = -width / 2 + (i + .5) * width / k, t = i % 2 ? 0xeee4cd : parseInt(color.slice(1), 16); b.box('cloth', x, 0, .62, width / k, .03, 1.25, t); b.box('cloth', x, -.1, 1.24, width / k - .03, .22, .02, t); } }); }

  // ---- 室內 ----
  if (d.enterable) for (const it of set.items) { const def = PIECES[it.type]; if (!def) throw new Error(`傢俱組 ${d.furniture}：沒有 ${it.type}`); const [u, v] = it.at, a = (it.yaw || 0) * Math.PI / 180, ihw = hw - T - IN, ihd = hd - T - IN, x = u * ihw + (it.dx || 0), z = v * ihd + (it.dz || 0); if (Math.abs(x - dx) < dw / 2 + .5 && z > ihd - 1.6 && !['rug', 'chandelier', 'lantern'].includes(it.type)) continue; b.at(x, 0, z, a, 0, 0, () => def(K.at(x, z, a), it)); }
  if (d.note) ctx.interact.push({ p: world(...(d.note.at ? [d.note.at[0] * (hw - .6), d.note.at[1] * (hd - .6)] : [0, 0])), text: d.note.text, label: d.note.label || '查看', name: d.name });
  b.pop();
}

function flowerBox(K, b, x, y, z, w, R) { b.box('planks', x, y, z, w, .2, .22, 0x7f9a90); K.bush(x, y + .13, z, w / 2, 26, .13, [0xc4566a, 0xe0b04e, 0xd9d5e8][R() * 3 | 0]); }

function facade(K, b, len, h, frame, shut, win, R, pattern, main) {
  const t = 'timber', col = 0x8a7462, d = .1, bays = Math.max(2, Math.round(len / 2.1)), bw = len / bays;
  if (frame === 'stone') { b.box('ashlar', 0, .1, .03, len + .06, .22, .16); b.box('ashlar', 0, h - .1, .05, len + .1, .2, .22); for (let i = 0; i <= bays; i += bays) for (let y = .2, k = 0; y < h - .3; y += .4, k++) b.box('ashlar', -len / 2 + i * bw + (i ? -1 : 1) * (k % 2 ? .26 : .17), y + .19, .02, k % 2 ? .52 : .34, .37, .1, 0xf6ebe5); }
  else { b.box(t, 0, .12, .02, len + .08, .24, d + .08, col); b.box(t, 0, h - .1, .02, len + .08, .2, d + .06, col); b.box(t, 0, h * .36, 0, len, .13, d, col); for (let i = 0; i <= bays; i++) b.box(t, -len / 2 + i * bw + (i === 0 ? .1 : i === bays ? -.1 : 0), h / 2, .01, .2, h, d + .02, col); }
  for (let i = 0; i < bays; i++) {
    const x = -len / 2 + (i + .5) * bw, hasWin = win && (bays < 5 || i % 2 === (bays % 2 ? 0 : (i < bays / 2 ? 0 : 1)));
    if (hasWin) { const ww = Math.min(1.05, bw - .75); windowUnit(b, x, h * .36 + .1, ww, 1.25, frame === 'stone' ? 'ashlar' : 'timber', { shutter: frame === 'stone' ? shut : 0, glass: R() < .4 ? 'paneLit' : 'pane' }); if (main && R() < .75) flowerBox(K, b, x, h * .36 - .06, .2, ww, R); }
    if (frame !== 'stone') {
      const brace = (x0, y0, x1, y1) => b.at((x0 + x1) / 2, (y0 + y1) / 2, -.005, 0, 0, Math.atan2(y1 - y0, x1 - x0), () => b.box(t, 0, 0, 0, Math.hypot(x1 - x0, y1 - y0), .13, d - .02, col)), l = x - bw / 2 + .1, r = x + bw / 2 - .1, lo = .24, mid = h * .36, hi = h - .2;
      if (pattern === 0) { brace(l, lo, x, mid); brace(r, lo, x, mid); } else if (pattern === 1) { brace(l, lo, r, mid); brace(l, mid, r, lo); } else b.box(t, x, (lo + mid) / 2, 0, .12, mid - lo, d - .02, col);
      if (!hasWin) { if (pattern === 2) { brace(l, (mid + hi) / 2, x, hi); brace(r, (mid + hi) / 2, x, hi); brace(l, (mid + hi) / 2, x, mid); brace(r, (mid + hi) / 2, x, mid); } else brace(i < bays / 2 ? l : r, mid, i < bays / 2 ? r : l, hi); }
    }
  }
}

function roof(K, b, d, y, w, depth, zc, M, C, R, solid, F0, wallC) {
  const gable = d.roof.type !== 'eaves', L = gable ? depth : w, S = gable ? w : depth, p = (d.roof.pitch || 48) * Math.PI / 180, rh = S / 2 * Math.tan(p), over = .5, sl = (S / 2 + over) / Math.cos(p), tint = C.roof || 0xffffff, step = d.roof.type === 'stepped';
  b.push(0, y, zc, gable ? Math.PI / 2 : 0); // 之後 X 是屋脊方向
  const oe = step ? -.12 : .45;
  for (const s of [0, Math.PI]) b.at(0, rh, 0, s, 0, 0, () => {
    b.at(0, .1, 0, 0, -(Math.PI / 2 - p), 0, () => { b.box(M.roof, 0, -sl / 2, 0, L + oe * 2, sl, .13, tint); b.box('timber', 0, -sl + .02, -.06, L + oe * 2, .1, .16, DK); if (!step) for (const q of [-1, 1]) b.box('timber', q * (L / 2 + oe - .03), -sl / 2, -.09, .1, sl, .26, DK); const k = Math.round(L / .8); for (let i = 0; i <= k; i++) b.box('timber', -L / 2 + i * L / k, -sl + .32, -.14, .1, .7, .15, DK); });
    if (d.roof.dormers && !gable) for (const x of d.roof.dormers) { if (s) continue; const dz = S / 2 - .9, dy = -(dz) * Math.tan(p); b.at(x, dy + .1, dz, 0, 0, 0, () => { b.box('plaster', 0, .75, -.7, 1.5, 1.6, 1.5, wallC); windowUnit2(b); b.poly('plaster', [[-.75, 1.55, .055], [.75, 1.55, .055], [0, 2.25, .055]], wallC); for (const q of [-1, 1]) b.at(q * .46, 1.93, -.75, 0, 0, -q * .75, () => b.box(M.roof, 0, 0, 0, 1.4, .09, 2.1, tint)); }); }
  });
  b.at(0, rh + .14, 0, .785, 0, 0, () => 0); b.box('timber', 0, rh + .17, 0, L + oe * 2 + .06, .16, .22, DK);
  // 山牆
  for (const s of [-1, 1]) b.at(s * L / 2, 0, 0, s * Math.PI / 2, 0, 0, () => {
    const mat = M.frame === 'stone' ? M.upper : 'plaster'; b.poly(mat, [[-S / 2, 0, 0], [S / 2, 0, 0], [0, rh, 0]], wallC);
    if (step) { const k = 7; for (let i = 0; i < k; i++) { const a = S / 2 * (1 - i / k), e = S / 2 * (1 - (i + 1) / k), top = rh * (i + 1) / k + .38; for (const q of [-1, 1]) { b.box('ashlar', q * (a + e) / 2, top / 2, -.12, a - e + .01, top, .34, C.ground); b.box('ashlar', q * (a + e) / 2, top + .05, -.12, a - e + .1, .11, .48, 0xe6dad4); } } b.box('ashlar', 0, rh + .45, -.12, .5, .9, .36); b.lathe('ashlar', 0, rh + .9, -.12, [[.2, 0], [.2, .08], [.1, .16], [.17, .34], [0, .56]], 8); }
    else { b.box('timber', 0, rh * .45, .03, S * .55, .16, .12, DK); b.box('timber', 0, rh * .5, .03, .18, rh, .12, DK); for (const q of [-1, 1]) b.at(q * S * .14, rh * .22, .03, 0, 0, q * 1.05, () => b.box('timber', 0, 0, 0, rh * .52, .13, .1, DK)); }
    if (rh > 3) windowUnit(b, 0, rh * .16, .8, 1.05, step ? 'ashlar' : 'timber', { glass: 'paneLit', gz: step ? .06 : .1 });
  });
  for (let i = 0; i < 3; i++) { const hs = S * (1 - (i + .5) / 3); gable ? solid(0, zc, hs, L, F0 + y + rh * i / 3, F0 + y + rh * (i + 1) / 3) : solid(0, zc, L, hs, F0 + y + rh * i / 3, F0 + y + rh * (i + 1) / 3); }
  const cx = L * .28 * (R() < .5 ? -1 : 1), cz = -S * .16; b.box('rubble', cx, rh + .1, cz, .85, 2.8, .7); b.box('ashlar', cx, rh + 1.52, cz, 1.02, .14, .86); for (const q of [-.2, .2]) b.lathe('ashlar', cx + q, rh + 1.58, cz, [[.13, 0], [.1, .42], [.13, .46], [.08, .46]], 8, 0xc98a6c);
  b.pop();
}
function windowUnit2(b) { b.at(0, 0, .05, 0, 0, 0, () => windowUnit(b, 0, .35, .8, 1, 'timber', { glass: 'paneLit' })); }
