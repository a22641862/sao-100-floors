// 依 layout 的一筆建築資料長出整棟房子。局部座標：地面中心為原點，+Z 是臨街正面。
import { PIECES, IRON, BRASS, DK } from './furniture.js';
import { rng } from './textures.js';
import { minus } from './ground.js';
const T = .26, IN = .08, DOOR_H = 2.1;
// fitCeiling（layout 的建築欄位）：傢俱的高度是寫死的，層高改大時用這條規則接回天花與窗。
// ROD 吊桿頂端的原高度、SLAB 天花板厚、BITE 插進天花的深度；樓上的窗台是層高的 0.36 倍（facade），UPPER 是寫死窗簾時的樓上層高
const ROD = 3.2, SLAB = .12, BITE = .02, UPPER = 3, HANG = ['chandelier', 'lantern'];
// 樓上第 f 層（1 是二樓）的高度：開放的二樓永遠用 upperHeight；其餘不可進入的外觀帶填了 bandHeight 就用它，沒填照舊
export const upperOf = (d, f) => (f > 1 || !d.upstairs) && d.bandHeight || d.upperHeight || 3;
// 樓上第 f 層的窗戶類型 { sill, head }（離該層地板的公尺數）；沒指定就是 null，照舊公式：窗台 = 層高 × 0.36 + 0.1、窗高 1.25
export const windowOf = (d, types, f) => types?.[d.windows?.[f + 1]] || null;
const baysOf = len => { const n = Math.max(2, Math.round(len / 2.1)), bw = len / n; return { n, bw, ww: Math.min(1.05, bw - .75), has: i => n < 5 || i % 2 === (n % 2 ? 0 : (i < n / 2 ? 0 : 1)) }; }; // 牆面分幾格、哪幾格有窗、窗多寬
const skipped = (i, len, bw, skip) => skip && -len / 2 + i * bw < skip[1] && -len / 2 + (i + 1) * bw > skip[0]; // 陽台門占掉的格子
const riseOf = (type, h, upper) => HANG.includes(type) ? h - SLAB + BITE - ROD : upper && type === 'curtains' ? (h - UPPER) * .36 : 0;

export function hashId(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; }

// 有開口的牆：把牆切成直條，只畫實心的部分。whole：二樓真窗用，照開口切成格子、相鄰格共用頂點，只畫正反兩面，明暗照整面牆連續，接縫才看不出來；開口側面由襯板蓋住（lined），沒有襯板的門洞旁仍畫整塊
function wall(b, mat, along, fixed, a0, a1, y0, y1, th, holes, tint, whole) {
  const xs = [a0, a1]; for (const h of holes) xs.push(h.a, h.b); xs.sort((p, q) => p - q);
  if (whole) { const ys = [y0, y1, ...holes.flatMap(h => [h.y0, h.y1])].sort((p, q) => p - q), k = t => .92 + .08 * (t - y0) / (y1 - y0);
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) { const l = xs[i], r = xs[i + 1], s = ys[j], e = ys[j + 1], m = (l + r) / 2, t = (s + e) / 2; if (r - l < 1e-4 || e - s < 1e-4 || holes.some(h => h.a < m && h.b > m && h.y0 < t && h.y1 > t)) continue; b.box(mat, m, t, fixed, r - l, e - s, th, tint, k(s), k(e), holes.some(h => !h.lined && (h.a === r || h.b === l || h.y1 === s)) ? -1 : 2); }
    return; }
  for (let i = 0; i < xs.length - 1; i++) {
    const l = xs[i], r = xs[i + 1]; if (r - l < 1e-4) continue; const m = (l + r) / 2, hs = holes.filter(h => h.a < m && h.b > m).sort((p, q) => p.y0 - q.y0);
    let y = y0; const seg = (s, e) => { if (e - s < 1e-4) return; const ao = s < .2 ? .62 : .92; along === 'x' ? b.box(mat, m, (s + e) / 2, fixed, r - l, e - s, th, tint, ao) : b.box(mat, fixed, (s + e) / 2, m, th, e - s, r - l, tint, ao); };
    for (const h of hs) { seg(y, h.y0); y = h.y1; } seg(y, y1);
  }
}

// 窗：石框或木框、窗台、中梃、格條、窗扇。z=0 是牆面，+Z 朝外。bare：只有外框與窗台（真窗的室內側，玻璃與格條在外牆那一面）
function windowUnit(b, x, y, w, h, frame, o = {}) {
  const f = .11, z = .04; b.box(frame, x, y - f / 2 - (o.bare ? 0 : .02), z + .05, w + .4, f, .26); b.box(frame, x, y + h + f / 2, z, w + .3, f + .03, .16);
  for (const s of [-1, 1]) b.box(frame, x + s * (w / 2 + f / 2), y + h / 2, z, f, h, .14);
  if (o.bare) return;
  b.box(o.glass || 'pane', x, y + h / 2, o.gz ?? .012, w, h, .012); const n = Math.max(2, Math.round(w / .5));
  for (let i = 1; i < n; i++) b.box('timber', x - w / 2 + i * w / n, y + h / 2, .03, .045, h, .05, DK); b.box('timber', x, y + h * .64, .03, w, .045, .05, DK);
  if (o.shutter) for (const s of [-1, 1]) { const sw = w / 2; b.at(x + s * (w / 2 + f + sw / 2 + .02), y + h / 2, .06, s * -.14, 0, 0, () => { b.box('planks', 0, 0, 0, sw, h, .04, o.shutter); for (const q of [-.3, .3]) b.box('planks', 0, q * h, .03, sw, .08, .03, o.shutter); }); }
}

// 室內樓梯沿後牆往側邊上去；hole 是二樓樓板的開口（局部座標）
export const STAIR = { slope: .72, width: 1.15, landing: 1.2 };
export function stairwell(d) { const T0 = .34, ihw = d.size[0] / 2 - T0, ihd = d.size[1] / 2 - T0, run = d.storeyHeight / STAIR.slope, s = d.upstairs.side === 'left' ? -1 : 1, top = s * (ihw - STAIR.landing), foot = top - s * run; return { s, run, top, foot, fits: run + STAIR.landing + 1 <= 2 * ihw && ihd >= 2, hole: { x0: Math.min(top, foot), x1: Math.max(top, foot), z0: -ihd, z1: -ihd + STAIR.width } }; }
export function buildBuilding(ctx, d, set, set2) {
  const { b, kit, colliders } = ctx, yaw = (d.rotation || 0) * Math.PI / 180, R = rng(hashId(d.id)), [w, dp] = d.size, H = d.storeyHeight, n = d.storeys, M = d.materials, hw = w / 2, hd = dp / 2, C = d.colors || {}, wallC = C.wall, shut = C.shutter || 0x3f6d68, F0 = ctx.floorY;
  const c = Math.cos(yaw), s = Math.sin(yaw), world = (x, z) => [d.position[0] + x * c + z * s, d.position[1] - x * s + z * c];
  const solid = (x, z, sx, sz, y0, y1, ry = 0) => { const [X, Z] = world(x, z); return colliders.add({ x: X, z: Z, hx: sx / 2, hz: sz / 2, yaw: yaw + ry, y0, y1 }); };
  const K = kit(b, solid, world, yaw, R, d.id, F0);
  const up = d.upstairs && n > 1 ? stairwell(d) : null, clear = (x, z, m) => !up || x < up.hole.x0 - m || x > up.hole.x1 + m || z > up.hole.z1 + m;
  b.push(d.position[0], F0, d.position[1], yaw);
  const skin = ctx.style?.building(d) || null, room = ctx.style?.room(d) || null, attic = ctx.style?.room(d, 2) || null, face = on => { b.skin = on ? skin : room?.skin || null; }; // 街道樣板：畫外牆、屋頂、門窗框時用外觀替換表；室內用 room 的（只有指定的店有，其餘是 null）；attic 是二樓的，和一樓各自獨立

  // ---- 一樓：真的有厚度的牆，內外材質不同 ----
  const door = d.door, dx = door ? door.offset || 0 : 0, dw = door ? door.width || 1.3 : 0, holes = [], front = [];
  if (door) holes.push({ a: dx - dw / 2, b: dx + dw / 2, y0: 0, y1: DOOR_H });
  const ww = 1.7, wy = .95, wh = 1.35;
  for (const x of d.shopWindows || []) { front.push(x); holes.push({ a: x - ww / 2, b: x + ww / 2, y0: wy, y1: wy + wh }); }
  const back = (d.backWindows || []).map(x => ({ a: x - .6, b: x + .6, y0: 1.1, y1: 2.3 }));
  face(true); wall(b, M.ground, 'x', hd - T / 2, -hw, hw, 0, H, T, holes, C.ground); wall(b, M.ground, 'x', -hd + T / 2, -hw, hw, 0, H, T, back, C.ground);
  for (const q of [-1, 1]) wall(b, M.ground, 'z', q * (hw - T / 2), -hd + T, hd - T, 0, H, T, [], C.ground);
  face(false); const iw = C.interior || 0xe8dcc6, ih = H - .12;
  wall(b, 'plaster', 'x', hd - T - IN / 2, -hw + T, hw - T, 0, ih, IN, holes, iw); wall(b, 'plaster', 'x', -hd + T + IN / 2, -hw + T, hw - T, 0, ih, IN, back, iw);
  for (const q of [-1, 1]) wall(b, 'plaster', 'z', q * (hw - T - IN / 2), -hd + T, hd - T, 0, ih, IN, [], iw);
  // 腰板、地板、天花與樑
  for (const q of [-1, 1]) { b.box('planks', q * (hw - T - IN - .02), .5, 0, .04, 1, dp - 2 * T - .2, DK); b.box('timber', q * (hw - T - IN - .03), 1.03, 0, .07, .07, dp - 2 * T - .2, DK); }
  b.box('planks', 0, .5, -hd + T + IN + .02, w - 2 * T - .2, 1, .04, DK); b.box('timber', 0, 1.03, -hd + T + IN + .03, w - 2 * T - .2, .07, .07, DK);
  b.box(room?.floor || M.floor || 'planks', 0, -.05, 0, w - .1, .1, dp - .1, C.floor || (room ? 0xffffff : 0xd8c4a8)); for (const q of minus({ x0: -hw + .05, x1: hw - .05, z0: -hd + .05, z1: hd - .05 }, up ? [up.hole] : [])) b.box('planks', (q.x0 + q.x1) / 2, H - .06, (q.z0 + q.z1) / 2, q.x1 - q.x0, .12, q.z1 - q.z0, 0x9a8468);
  const nb = Math.round(w / 1.9); for (let i = 1; i < nb; i++) { const x = -hw + i * w / nb, z0 = -hd + T + .025 + (clear(x, -hd, .12) ? 0 : STAIR.width + IN), z1 = hd - T - .025; b.box('timber', x, H - .24, (z0 + z1) / 2, .2, .26, z1 - z0, 0x8f7a66); } b.box('timber', 0, H - .4, 0, w - 2 * T - .05, .3, .26, 0x8f7a66);
  if (room) trimInside();
  // 碰撞：窗戶算實心，門洞留空，門楣以上擋相機
  const wallH = F0 + H;
  if (door && d.enterable) { const L = dx - dw / 2 + hw, Rr = hw - dx - dw / 2; solid(-hw + L / 2, hd - T / 2 - IN / 2, L, T + IN, 0, wallH); solid(hw - Rr / 2, hd - T / 2 - IN / 2, Rr, T + IN, 0, wallH); solid(dx, hd - T / 2, dw, T, F0 + DOOR_H, wallH); } else solid(0, hd - T / 2, w, T, 0, wallH);
  solid(0, -hd + T / 2 + IN / 2, w, T + IN, 0, wallH); for (const q of [-1, 1]) solid(q * (hw - T / 2 - IN / 2), 0, T + IN, dp, 0, wallH);

  // 轉角石與基座
  face(true);
  for (const q of [-1, 1]) for (const zz of [-1, 1]) for (let y = 0, i = 0; y < H - .1; y += .42, i++) { const L = i % 2 ? .62 : .4, D = i % 2 ? .4 : .62; const qh = up ? Math.min(.385, H - .02 - y - .0075) : .385; const TH = .2, tc = i % 2 ? 0xfff6ee : 0xe9dedb, yy = y + .0075 + qh / 2; b.box('ashlar', q * (hw - L / 2 + .035), yy, zz * (hd - TH / 2 + .035), L, qh, TH, tc, y ? 1 : .6); b.box('ashlar', q * (hw - TH / 2 + .035), yy, zz * (hd - TH - (D - TH) / 2 + .035), TH, qh, D - TH, tc, y ? 1 : .6); }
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
  if (door && d.enterable) ctx.doors.push({ x: world(dx, hd - T / 2)[0], z: world(dx, hd - T / 2)[1], yaw, w: dw, h: DOOR_H, y: F0, color: C.door || 0x5a7a74, open: 0, skin });

  const furnish2 = [];
  // ---- 二樓以上：外挑木構 ----
  const jet = d.jetty ?? .45; let y = H, fz = hd;
  for (let f = 1; f < n; f++) {
    const j = f === 1 ? jet : jet * .5; if (j > 0) { for (let i = 0; i <= Math.round(w / 1.3); i++) { const x = -hw + .15 + i * (w - .3) / Math.round(w / 1.3); b.box('timber', x, y - (up && f === 1 ? .12 : .05), fz + j / 2, .17, .2, j + .2, DK); b.at(x, y - .32, fz + j * .32, 0, .8, 0, () => b.box('timber', 0, 0, 0, .13, .13, j * 1.25 + .1, DK)); } }
    fz += j; const depth = fz + hd, zc = (fz - hd) / 2, h = upperOf(d, f), win = windowOf(d, ctx.windowTypes, f), real = !!win && !!up && f === 1; // real：開放的樓層指定了窗戶類型，就真的開牆洞、裝透明玻璃
    if (up && f === 1) loft(y, h, depth, zc, fz, win); else { b.box(M.upper, 0, y + h / 2, zc, w, h, depth, wallC); solid(0, zc, w, depth, F0 + y, F0 + y + h); }
    const bal = f === 1 && up && d.upstairs.balcony;
    const faces = [[0, fz, 0, w, true], [0, -hd, Math.PI, w, true], [hw, zc, Math.PI / 2, depth, false], [-hw, zc, -Math.PI / 2, depth, false]];
    for (const [x, z, ry, len, glazed] of faces) b.at(x, y, z, ry, 0, 0, () => facade(K, b, len, h, M.frame, shut, glazed, R, d.pattern || 0, z === fz && f === 1, bal && z === fz ? [(bal.offset || 0) - .8, (bal.offset || 0) + .8] : null, win, real));
    y += h;
  }
  roof(K, b, d, y, w, fz + hd, (fz - hd) / 2, M, C, R, solid, F0, wallC);

  // ---- 招牌 ----
  if (d.sign) { const sx = d.sign.offset ?? dx + dw / 2 + 1; b.at(sx, 2.95, hd, 0, 0, 0, () => { b.box('metal', 0, .14, .75, .05, .05, 1.5, IRON); b.at(0, -.13, .38, 0, .75, 0, () => b.box('metal', 0, 0, 0, .035, .035, .75, IRON)); b.lathe('metal', 0, .1, 1.52, [[0, 0], [.05, .04], [0, .12]], 6, BRASS); for (const q of [.55, 1.25]) b.box('metal', 0, .05, q, .02, .16, .02, IRON); b.box('timber', 0, -.36, .9, .07, .7, 1.12, DK); });
    ctx.signs.push({ d, at: q => { const p = world(sx + q * .041, hd + .9); return [p[0], F0 + 2.59, p[1]]; }, yaw }); }
  if (d.awning) { const { offset, width, color } = d.awning; b.at(offset, 2.72, hd + .02, 0, .42, 0, () => { const k = Math.round(width / .36); for (let i = 0; i < k; i++) { const x = -width / 2 + (i + .5) * width / k, t = i % 2 ? 0xeee4cd : parseInt(color.slice(1), 16); b.box('cloth', x, 0, .62, width / k, .03, 1.25, t); b.box('cloth', x, -.1, 1.24, width / k - .03, .22, .02, t); } }); }

  // ---- 室內 ----
  face(false);
  const furnish = (items, k, y0, zc, half, blocked) => { for (const it of items) { const tall = k === K ? H : d.upperHeight || 3, view = k === K ? null : windowOf(d, ctx.windowTypes, 1), rise = d.fitCeiling && !(view && it.type === 'curtains') ? riseOf(it.type, tall, k !== K) : 0, def = PIECES[it.type]; if (!def) throw new Error(`傢俱組 ${d.furniture}：沒有 ${it.type}`); const [u, v] = it.at, a = (it.yaw || 0) * Math.PI / 180, ihw = hw - T - IN, x = u * ihw + (it.dx || 0), z = zc + v * half + (it.dz || 0); if (blocked(x, z, it)) continue; const q = k.at(x, z, a); if (view) q.view = view; if (d.fitCeiling) q.top = tall - SLAB + BITE; if (k === K && room?.goods) q.goods = room.goods; if (it.dense) q.dense = (k === K ? room : attic)?.dense; if (it.inside) q.light = (...v) => { const l = k.light(...v); l.inside = true; if (y0) l.above = F0 + y0 - 1.5; }; b.at(x, y0 + rise, z, a, 0, 0, () => def(q, it)); } }, // rise 是這件要抬高多少，top 給煙道與吊繩接到天花，都只有 fitCeiling 的建築才有。inside：這盞燈只有人在這間屋裡才亮，不會照到外牆或佔掉街上的燈；二樓的還要人上到二樓（above），才不會改到一樓
     hang = ['rug', 'chandelier', 'lantern'];
  if (d.enterable) furnish((room || set).items, K, 0, 0, hd - T - IN, (x, z, it) => (Math.abs(x - dx) < dw / 2 + .5 && z > hd - T - IN - 1.6 && !hang.includes(it.type)) || !clear(x, z, .55));
  furnish2.forEach(f => f());
  if (d.note) ctx.interact.push({ p: world(...(d.note.at ? [d.note.at[0] * (hw - .6), d.note.at[1] * (hd - .6)] : [0, 0])), text: d.note.text, label: d.note.label || '查看', name: d.name, y: F0 });
  b.pop();

  // 室內樣板的收邊：臨街牆補腰板，門洞與窗洞加木框，蓋住內外牆交界。都貼在牆面 10 cm 內，不加碰撞
  function trimInside() {
    const zf = hd - T - IN, x0 = -hw + T + .1, x1 = hw - T - .1, wide = holes.map(h => ({ x0: h.a - .12, x1: h.b + .12, z0: 0, z1: 1 }));
    wall(b, 'planks', 'x', zf - .02, x0, x1, 0, 1, .04, holes, DK); for (const q of minus({ x0, x1, z0: 0, z1: 1 }, wide)) b.box('timber', (q.x0 + q.x1) / 2, 1.03, zf - .03, q.x1 - q.x0, .07, .07, DK);
    const casing = (h, z, s, sill) => { const m = (h.a + h.b) / 2, l = h.b - h.a, hh = h.y1 - h.y0; for (const q of [-1, 1]) b.box('timber', m + q * (l / 2 + .05), h.y0 + hh / 2, z - s * .02, .155, hh, .1, DK); b.box('timber', m, h.y1 + .07, z - s * .035, l + .34, .14, .07, DK); if (sill) b.box('timber', m, h.y0 - .035, z - s * .05, l + .34, .07, .1, DK); };
    for (const h of holes) casing(h, zf, 1, h.y0 > 0); for (const h of back) casing(h, -zf, -1, true);
    if (door) b.box('timber', dx, DOOR_H - .015, hd - (T + IN) / 2, dw, .05, T + IN + .02, DK); // 門頂襯板
  }

  // 打開的二樓：四面有厚度的牆、有開口的樓板、室內樓梯、護欄，選配陽台
  // view：二樓的窗戶類型。有填就依同一份 front／back 開內外牆洞、裝框、切碰撞；沒填時外牆是實心，窗只是貼在兩面的外觀
  function loft(y, h, depth, zc, fz, view) {
    const Y = F0 + y, bal = d.upstairs.balcony, bx = bal ? bal.offset || 0 : 0, bw = 1.4, holes = bal ? [{ a: bx - bw / 2, b: bx + bw / 2, y0: y, y1: y + DOOR_H }] : [], iz0 = -hd + T, iz1 = fz - T, inner = C.interior || 0xe8dcc6, top = y + h - .12;
    const B = baysOf(w), gap = bal ? [bx - .8, bx + .8] : null, cut = skip => !view ? [] : Array.from({ length: B.n }, (_, i) => i).filter(i => B.has(i) && !skipped(i, w, B.bw, skip)).map(i => -w / 2 + (i + .5) * B.bw).map(x => ({ a: x - B.ww / 2, b: x + B.ww / 2, y0: y + view.sill, y1: y + view.head, lined: true })), front = cut(gap), back = cut(null);
    wall(b, M.upper, 'x', fz - T / 2, -hw, hw, y, y + h, T, [...holes, ...front], wallC, !!view); wall(b, M.upper, 'x', -hd + T / 2, -hw, hw, y, y + h, T, back, wallC, !!view); for (const q of [-1, 1]) wall(b, M.upper, 'z', q * (hw - T / 2), iz0, iz1, y, y + h, T, [], wallC);
    b.skin = attic?.skin || null; wall(b, 'plaster', 'x', iz1 - IN / 2, -hw + T, hw - T, y, top, IN, [...holes, ...front], inner, !!view); wall(b, 'plaster', 'x', iz0 + IN / 2, -hw + T, hw - T, y, top, IN, back, inner, !!view); for (const q of [-1, 1]) wall(b, 'plaster', 'z', q * (hw - T - IN / 2), iz0, iz1, y, top, IN, [], inner);
    // 外挑那條樓板高 1.2 cm，蓋住一樓前牆的牆頂。它的底面在街上看得到：二樓換樣板時底面與材質照舊，只把頂面降到樓板高，由樣板地板蓋住
    if (fz > hd) { const sk = b.skin; b.skin = room?.skin || null; b.box('planks', 0, y - (attic ? .056 : .05), (hd - .4 + fz - .05) / 2, w - .1, attic ? .112 : .124, fz - hd + .35, 0x9a8468); b.skin = sk; } if (attic) trimAttic(); b.box('planks', 0, top + .06, zc, w - .1, .12, depth - .1, 0x9a8468);
    const nb = Math.round(w / 2.4); for (let i = 1; i < nb; i++) b.box('timber', -hw + i * w / nb, top - .1, zc, .16, .2, depth - 2 * T - .05, 0x8f7a66);
    // 內側窗：和外牆的窗對齊
    for (const [list, z, ry] of [[front, fz, Math.PI], [back, -hd, 0]]) for (const q of list) { // 真窗：四邊木襯板蓋住內外牆的交界，室內側一圈框
      const m = (q.a + q.b) / 2, l = q.b - q.a, hh = q.y1 - q.y0, s = ry ? -1 : 1, zm = z + s * (T + IN) / 2, dd = T + IN + .02; for (const e of [-1, 1]) { b.box('timber', m + e * (l / 2 - .0125), q.y0 + hh / 2, zm, .025, hh, dd, DK); b.box('timber', m, q.y0 + hh / 2 + e * (hh / 2 - .0125), zm, l - .05, .025, dd, DK); }
      b.at(0, y, z + s * (T + IN), ry, 0, 0, () => windowUnit(b, s * m, view.sill, l, hh, 'timber', { bare: true }));
    }
    if (!view) for (let i = 0; i < B.n; i++) { if (!B.has(i)) continue; const x = -hw + (i + .5) * B.bw, ww = B.ww; if (!bal || Math.abs(x - bx) > .8 + ww / 2) b.at(0, y, iz1 - IN, Math.PI, 0, 0, () => windowUnit(b, -x, h * .36 + .1, ww, 1.25, 'timber')); b.at(0, y, iz0 + IN, 0, 0, 0, () => windowUnit(b, -x, h * .36 + .1, ww, 1.25, 'timber')); }
    // 牆與天花的碰撞
    const e = T + IN;
    // 臨街牆與後牆：有真窗時用同一份牆洞切成牆垛、窗台牆、窗、窗楣。窗也是整面牆厚的實心，各塊相接，合起來和整面牆一樣大，人過不去也站不上窗台
    const guard = (x0, x1, z, list) => { let a = x0; for (const q of list.filter(q => q.a > x0 && q.b < x1)) { solid((a + q.a) / 2, z, q.a - a, e, Y, Y + h); for (const [s, t] of [[Y, F0 + q.y0], [F0 + q.y0, F0 + q.y1], [F0 + q.y1, Y + h]]) solid((q.a + q.b) / 2, z, q.b - q.a, e, s, t); a = q.b; } solid((a + x1) / 2, z, x1 - a, e, Y, Y + h); };
    if (view) { if (bal) { guard(-hw, bx - bw / 2, fz - e / 2, front); guard(bx + bw / 2, hw, fz - e / 2, front); solid(bx, fz - T / 2, bw, T, Y + DOOR_H, Y + h); } else guard(-hw, hw, fz - e / 2, front); } else if (bal) { const L = bx - bw / 2 + hw, Q = hw - bx - bw / 2; solid(-hw + L / 2, fz - e / 2, L, e, Y, Y + h); solid(hw - Q / 2, fz - e / 2, Q, e, Y, Y + h); solid(bx, fz - T / 2, bw, T, Y + DOOR_H, Y + h); } else solid(0, fz - e / 2, w, e, Y, Y + h);
    if (view) guard(-hw, hw, -hd + e / 2, back); else solid(0, -hd + e / 2, w, e, Y, Y + h); for (const q of [-1, 1]) solid(q * (hw - e / 2), zc, e, depth, Y, Y + h); solid(0, zc, w, depth, F0 + top, Y + h);
    // 樓板分層，留出樓梯口
    for (const q of minus({ x0: -hw, x1: hw, z0: -hd, z1: fz }, [up.hole])) { const [x, z] = world((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2); ctx.decks.push({ kind: 'deck', quiet: true, thick: .12, x, z, hx: (q.x1 - q.x0) / 2, hz: (q.z1 - q.z0) / 2, yaw, c, s, to: Y }); }
    const o = up.hole, sy = yaw - up.s * Math.PI / 2, [sx, sz] = world((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2), st = { kind: 'stairs', d: { material: 'planks', trim: 'timber' }, x: sx, z: sz, hx: STAIR.width / 2, hz: up.run / 2, yaw: sy, c: Math.cos(sy), s: Math.sin(sy), from: F0, to: Y }; ctx.inner.push(st); ctx.float.push(st);
    if (d.upstairs.rail !== false) { const len = o.x1 - o.x0, foot = up.foot; b.at((o.x0 + o.x1) / 2, y, o.z1 + .05, 0, 0, 0, () => ctx.railing(b, len, 'timber')); solid((o.x0 + o.x1) / 2, o.z1 + .05, len, .1, Y, Y + 1.05).noCam = true; b.at(foot - up.s * .05, y, (o.z0 + o.z1) / 2, Math.PI / 2, 0, 0, () => ctx.railing(b, STAIR.width, 'timber')); solid(foot - up.s * .05, (o.z0 + o.z1) / 2, .1, STAIR.width, Y, Y + 1.05).noCam = true; }
    if (bal) { const wd = bal.width || 3.2, dp2 = bal.depth || 1.6, [px, pz] = world(bx, fz + dp2 / 2), [ox, oz] = world(bx, fz - T / 2); ctx.doors.push({ x: ox, z: oz, yaw, w: bw, h: DOOR_H, y: Y, color: C.door || 0x5a7a74, open: 0, skin });
      for (const q of [-1, 1]) b.box('timber', bx + q * (bw / 2 + .06), y + DOOR_H / 2, fz + .02, .14, DOOR_H + .1, .2, DK); b.box('timber', bx, y + DOOR_H + .08, fz + .02, bw + .4, .16, .22, DK); for (const q of [-1, 1]) b.at(bx + q * (wd / 2 - .25), y - .55, fz + dp2 * .3, 0, .8, 0, () => b.box('timber', 0, 0, 0, .14, .14, dp2 * .95, DK));
      ctx.decks.push({ kind: 'deck', d: { material: 'planks', trim: 'timber', thickness: .2, rails: ['front', 'left', 'right'] }, x: px, z: pz, hx: wd / 2, hz: dp2 / 2, yaw, c, s, to: Y }); }
    face(true); const K2 = kit(b, solid, world, yaw, R, d.id, Y); if (attic || set2) furnish2.push(() => { b.skin = attic?.skin || null; furnish((attic || set2).items, K2, y, zc, depth / 2 - T - IN, (x, z, it) => !clear(x, z, .55) || (bal && Math.abs(x - bx) < 1.2 && z > fz - 2 && !hang.includes(it.type))); });
    // 二樓樣板的表面：樓板上鋪一層地板面（高 3 mm，樓梯口留空），四面牆補腰板。只有外觀，不加碰撞
    function trimAttic() { const x = hw - T - IN, a = iz0 + IN, e = iz1 - IN; for (const q of minus({ x0: -x, x1: x, z0: a, z1: e }, [up.hole])) b.flat(attic.floor, [[q.x0, q.z0], [q.x1, q.z0], [q.x1, q.z1], [q.x0, q.z1]], y + .003); const door = holes.map(h => ({ x0: h.a - .12, x1: h.b + .12, z0: 0, z1: 1 }));
      for (const s of [-1, 1]) { b.box('planks', s * (x - .02), y + .5, zc, .04, 1, e - a - .08, DK); b.box('timber', s * (x - .03), y + 1.03, zc, .07, .07, e - a - .08, DK); const z = s > 0 ? e : a; for (const q of minus({ x0: -x, x1: x, z0: 0, z1: 1 }, s > 0 ? door : [])) { const m = (q.x0 + q.x1) / 2, l = q.x1 - q.x0; b.box('planks', m, y + .5, z - s * .02, l, 1, .04, DK); b.box('timber', m, y + 1.03, z - s * .03, l, .07, .07, DK); } } }
  }
}

function flowerBox(K, b, x, y, z, w, R) { b.box('planks', x, y, z, w, .2, .22, 0x7f9a90); K.bush(x, y + .13, z, w / 2, 26, .13, [0xc4566a, 0xe0b04e, 0xd9d5e8][R() * 3 | 0]); }

function facade(K, b, len, h, frame, shut, win, R, pattern, main, skip, view, real) {
  const bar = (y, hh, z, dd, c, over) => { for (const q of skip ? minus({ x0: -len / 2 - over / 2, x1: len / 2 + over / 2, z0: 0, z1: 1 }, [{ x0: skip[0], x1: skip[1], z0: 0, z1: 1 }]) : [{ x0: -len / 2 - over / 2, x1: len / 2 + over / 2 }]) b.box(frame === 'stone' ? 'ashlar' : 'timber', (q.x0 + q.x1) / 2, y, z, q.x1 - q.x0, hh, dd, c); };
  const t = 'timber', col = 0x8a7462, d = .1, { n: bays, bw, ww, has } = baysOf(len), mid = view ? view.sill - .1 : h * .36, sill = view ? view.sill : h * .36 + .1, tallness = view ? view.head - view.sill : 1.25; // mid：窗台下的橫木，四面同高
  if (frame === 'stone') { bar(.1, .22, .03, .16, undefined, .06); b.box('ashlar', 0, h - .1, .05, len + .1, .2, .22); for (let i = 0; i <= bays; i += bays) for (let y = .2, k = 0; y < h - .3; y += .4, k++) b.box('ashlar', -len / 2 + i * bw + (i ? -1 : 1) * (k % 2 ? .26 : .17), y + .19, .02, k % 2 ? .52 : .34, .37, .1, 0xf6ebe5); }
  else { bar(.12, .24, .02, d + .08, col, .08); b.box(t, 0, h - .1, .02, len + .08, .2, d + .06, col); bar(mid, .13, 0, d, col, 0); for (let i = 0; i <= bays; i++) if (!skip || -len / 2 + i * bw < skip[0] - .1 || -len / 2 + i * bw > skip[1] + .1) b.box(t, -len / 2 + i * bw + (i === 0 ? .1 : i === bays ? -.1 : 0), h / 2, .01, .2, h, d + .02, col); }
  for (let i = 0; i < bays; i++) {
    if (skipped(i, len, bw, skip)) continue;
    const x = -len / 2 + (i + .5) * bw, hasWin = win && has(i);
    if (hasWin) { const pane = R() < .4 ? 'paneLit' : 'pane'; windowUnit(b, x, sill, ww, tallness, frame === 'stone' ? 'ashlar' : 'timber', { shutter: frame === 'stone' ? shut : 0, ...(real ? { glass: 'glass', gz: -.12 } : { glass: pane }) }); if (main && R() < .75) flowerBox(K, b, x, mid - .06, .2, ww, R); }
    if (frame !== 'stone') {
      const brace = (x0, y0, x1, y1) => b.at((x0 + x1) / 2, (y0 + y1) / 2, -.005, 0, 0, Math.atan2(y1 - y0, x1 - x0), () => b.box(t, 0, 0, 0, Math.hypot(x1 - x0, y1 - y0), .13, d - .02, col)), l = x - bw / 2 + .1, r = x + bw / 2 - .1, lo = .24, hi = h - .2;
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
    if (d.roof.dormers && !gable) for (const x of d.roof.dormers) { if (s) continue; const dz = S / 2 - .9, dy = -(dz) * Math.tan(p); b.at(x, dy + .1, dz, 0, 0, 0, () => { b.box('plaster', 0, .75, -.7, 1.5, 1.6, 1.5, wallC); windowUnit2(b); b.poly('plaster', [[-.75, 1.55, .055], [.75, 1.55, .055], [0, 2.25, .055]], wallC); for (const q of [-1, 1]) b.at(q * .46, 1.93, -.75, 0, 0, -q * .75, () => b.skin ? b.at(0, 0, 0, -q * Math.PI / 2, 0, 0, () => b.box(M.roof, 0, 0, 0, 2.1, .09, 1.4, tint)) : b.box(M.roof, 0, 0, 0, 1.4, .09, 2.1, tint)); }); }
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
