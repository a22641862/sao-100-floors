// layout JSON → 可走的世界。這裡不認得任何一棟特定建築，全部由資料決定。
import * as THREE from '../vendor/three.module.min.js';
import { Batch } from './batch.js';
import { Colliders } from './collision.js';
import { buildBuilding, hashId } from './building.js';
import { PIECES, DK, IRON } from './furniture.js';
import { makeTextures, canvasTexture, noteTexture, rng } from './textures.js';
import { footprint } from './layout.js';
import { raisedList, deckList, deckThickness, covers, raisedAt, toLocal, toWorld, slopeAt, stepCount, lifted } from './height.js';
import { fieldOf, blendOf, blendErrors, STEEP } from './terrain.js';
import { makeGround } from './guard.js';
import { groundPlan, rect, inRect, minus, hits, carve, clip, corners } from './ground.js';

export const FLOOR_Y = .14;
const TILE = { setts: 2.2, ashlar: 2.4, rubble: 2.2, plaster: 3.2, timber: 1.2, planks: 1.6, scale: 2.2, grass: 3, cloth: .8, paper: 1, gloss: 1, metal: 1, brass: 1, dark: 1, ember: 1, flame: 1, glow: 1, glass: .5, pane: .5, paneLit: .5, leaf: 1, sign: 1, water: 1, spray: 1 };

function makeMaterials(custom, mobile, base) {
  const T = makeTextures(mobile ? 512 : 1024), std = o => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, ...o });
  const m = {}, rough = { setts: .8, scale: .62, timber: .85, planks: .72 };
  for (const [k, t] of Object.entries(T)) m[k] = std({ ...t, roughness: rough[k] || .94 });
  const lattice = lit => canvasTexture(128, 128, (g, w) => { g.fillStyle = lit ? '#e6a758' : '#4d6570'; g.fillRect(0, 0, w, w); for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(255,255,255,${.04 + (i * 37 % 10) / 90})`; g.fillRect((i % 3) * 43, (i / 3 | 0) * 43, 42, 42); } g.strokeStyle = '#23292c'; g.lineWidth = 5; for (let i = -1; i < 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64 + 128, 128); g.moveTo(i * 64 + 128, 0); g.lineTo(i * 64, 128); g.stroke(); } });
  const a = lattice(false), b = lattice(true); for (const t of [a, b]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  Object.assign(m, {
    pane: std({ map: a, roughness: .18, metalness: .35 }), paneLit: std({ map: b, roughness: .3, emissive: 0xffa550, emissiveMap: b, emissiveIntensity: .9 }),
    glass: std({ color: 0xbfd6d8, roughness: .08, metalness: .1, transparent: true, opacity: .2, depthWrite: false }),
    water: std({ color: 0x3f8fb5, roughness: .07, metalness: .1, transparent: true, opacity: .74, depthWrite: false, normalMap: T.ripple.normalMap }), spray: std({ color: 0xcfe9f2, roughness: .2, transparent: true, opacity: .34, depthWrite: false, side: THREE.DoubleSide }),
    paper: std({ color: 0xf0e4c8 }), gloss: std({ roughness: .42 }), metal: std({ roughness: .5, metalness: .65 }), brass: std({ color: 0xc99a4a, roughness: .32, metalness: .85, side: THREE.DoubleSide }), dark: std({ color: 0x120d0a }),
    ember: std({ color: 0x3a1408, emissive: 0xff4a12, emissiveIntensity: 2.2 }), flame: std({ color: 0xffa040, emissive: 0xff8a2a, emissiveIntensity: 3 }), glow: std({ color: 0xffe2ac, emissive: 0xffbe6a, emissiveIntensity: 2.6 }),
    leaf: std({ side: THREE.DoubleSide, alphaTest: .5, map: canvasTexture(128, 128, g => { const r = rng(5); for (let i = 0; i < 26; i++) { g.save(); g.translate(18 + r() * 92, 18 + r() * 92); g.rotate(r() * 6.28); const s = 150 + r() * 105 | 0; g.fillStyle = `rgb(${s},${s},${s})`; g.beginPath(); g.ellipse(0, 0, 6, 15, 0, 0, 7); g.fill(); g.restore(); } }) })
  });
  m.cloth.side = THREE.DoubleSide;
  // layout.materials：自訂材質代號，可指向自己的貼圖。
  const tl = new THREE.TextureLoader(), tile = { ...TILE }, waits = [];
  for (const [code, d] of Object.entries(custom || {})) {
    const from = m[d.base || 'plaster']; if (!from) throw new Error(`材質 ${code}：沒有內建材質 ${d.base}`);
    const n = from.clone(); if (d.color) n.color.set(d.color); if (d.roughness != null) n.roughness = d.roughness; if (d.metalness != null) n.metalness = d.metalness;
    for (const k of ['map', 'normalMap']) if (d[k]) { let done; waits.push(new Promise(r => { done = r; })); const t = tl.load(new URL(d[k], base).href, done, undefined, () => { console.warn(`貼圖載入失敗：${d[k]}`); n[k] = null; n.needsUpdate = true; done(); }); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (k === 'map') { t.colorSpace = THREE.SRGBColorSpace; if (!d.normalMap) n.normalMap = null; } n[k] = t; }
    m[code] = n; tile[code] = d.metres || TILE[d.base || 'plaster'];
  }
  return { m, tile, ready: Promise.race([Promise.all(waits), new Promise(r => setTimeout(r, 15000))]) }; // 貼圖到齊才亮畫面；最多等 15 秒
}

const ICON = {
  lamp: g => { g.fillRect(-14, -30, 28, 6); g.strokeRect(-18, -22, 36, 44); g.beginPath(); g.ellipse(0, 4, 7, 13, 0, 0, 7); g.fill(); },
  bread: g => { g.beginPath(); g.ellipse(0, 4, 34, 20, 0, 0, 7); g.stroke(); for (const x of [-14, 0, 14]) { g.beginPath(); g.moveTo(x - 5, 12); g.lineTo(x + 5, -6); g.stroke(); } },
  anvil: g => { g.beginPath(); g.moveTo(-36, -16); g.lineTo(26, -16); g.lineTo(26, -2); g.lineTo(8, 4); g.lineTo(10, 16); g.lineTo(20, 26); g.lineTo(-20, 26); g.lineTo(-10, 16); g.lineTo(-8, 4); g.closePath(); g.fill(); },
  leaf: g => { g.beginPath(); g.moveTo(0, 30); g.quadraticCurveTo(-32, 0, 0, -32); g.quadraticCurveTo(32, 0, 0, 30); g.stroke(); g.beginPath(); g.moveTo(0, 34); g.lineTo(0, -16); g.stroke(); },
  compass: g => { g.beginPath(); g.arc(0, 0, 30, 0, 7); g.stroke(); g.beginPath(); g.moveTo(0, -24); g.lineTo(8, 0); g.lineTo(0, 24); g.lineTo(-8, 0); g.fill(); },
  mug: g => { g.strokeRect(-22, -22, 32, 46); g.beginPath(); g.arc(12, 0, 13, -1.5, 1.5); g.stroke(); g.fillRect(-22, -22, 32, 12); },
  pack: g => { g.strokeRect(-24, -12, 48, 38); g.beginPath(); g.arc(0, -12, 18, 3.14, 0); g.stroke(); g.fillRect(-7, 2, 14, 12); },
  needle: g => { g.beginPath(); g.moveTo(-24, 28); g.lineTo(22, -26); g.stroke(); g.beginPath(); g.moveTo(22, -26); g.quadraticCurveTo(-20, -34, -14, -4); g.quadraticCurveTo(-4, 24, 28, 18); g.stroke(); },
  book: g => { g.beginPath(); g.moveTo(0, 22); g.lineTo(-34, 14); g.lineTo(-34, -22); g.lineTo(0, -14); g.lineTo(34, -22); g.lineTo(34, 14); g.closePath(); g.moveTo(0, -14); g.lineTo(0, 22); g.stroke(); },
  scroll: g => { g.strokeRect(-20, -26, 40, 52); for (const y of [-12, 0, 12]) g.fillRect(-12, y - 2, 24, 4); }
};

export function buildWorld(L, { mobile, base, style = null, gfx = null, ground = makeGround(), cover = null }) { // style：全鎮樣板（style.js）、gfx：渲染管線樣板的材質（gfx.js），平常都是 null；ground：地表著色器的安全回退（guard.js）；cover：網址要求的地表候選（guard.js 的 prepare），平常是 null
  const group = new THREE.Group(), { m: mats, tile, ready } = makeMaterials(L.materials, mobile, base), b = new Batch(tile), colliders = new Colliders(), lights = [], interact = [], signs = [], doors = [];
  if (style) { Object.assign(mats, style.mats); Object.assign(tile, style.tile); }
  if (gfx) { Object.assign(mats, gfx.mats); Object.assign(tile, gfx.tile); }
  const v = new THREE.Vector3();
  const leaves = (x, y, z, rad, n, flat, color, colors) => { const r = rng(hashId([x, y, z, n].join())); for (let i = 0; i < n; i++) { const a = r() * 6.283, e = Math.acos(2 * r() - 1), q = rad * (.55 + .45 * r()), nx = Math.sin(e) * Math.cos(a), ny = Math.cos(e), nz = Math.sin(e) * Math.sin(a), s = flat ? .24 : .3 + rad * .2; const px = x + nx * q, py = y + ny * (flat || q), pz = z + nz * (flat || q), c = color && r() < .4 ? color : colors[r() * colors.length | 0]; b.at(px, py, pz, r() * 6.28, r() * 2 - 1, 0, () => b.poly('leaf', [[-s / 2, -s / 2, 0], [s / 2, -s / 2, 0], [s / 2, s / 2, 0], [-s / 2, s / 2, 0]], c, [[0, 0], [1, 0], [1, 1], [0, 1]])); } };
  const GREEN = [0x6f8a44, 0x86984e, 0x587542];
  const S = L.street, [sx, sz] = S.centre, z0 = sz - S.length / 2, z1 = sz + S.length / 2, hr = S.road / 2, hz = S.zone / 2, e = hr + S.sidewalk, SM = { road: 'setts', sidewalk: 'ashlar', ground: 'grass', ...S.materials };
  const G0 = groundPlan(L), P = G0.shapes.filter(p => !p.circle).map(p => p.box), discs = G0.shapes.filter(p => p.circle), terr = G0.terrace, pits = discs.filter(p => p.bowl), solidParts = l => l.flatMap(p => p.parts || [p]); // 扇形下沉由幾塊凸多邊形組成
  // 分層：SOLID 底下是實心的（平台、從地面起的台階）；FLOAT 與 DECKS 底下還可以有別的地面。
  const RAISED = raisedList(L), SOLID = RAISED.filter(r => !lifted(r)), FLOAT = RAISED.filter(lifted), field = fieldOf(L), DECKS = deckList(L), INNER = [], onTop = [], basins = []; // basins：水池與噴泉內部的淺水地面
  const flatAt = (x, z) => { if (field) { const h = field.height(x, z); if (h !== null) return h; } for (const p of pits) { if (p.pit) { const h = p.bowl.height(x, z); if (h !== null) return h; continue; } const d = Math.hypot(x - p.x, z - p.z); if (d < p.r) return p.bowl.at(d); } return levelAt(x, z); };
  const levelAt = (x, z) => terr && inRect(terr, x, z) ? FLOOR_Y : G0.shapes.some(p => p.has(x, z)) || (Math.abs(x - sx) < hr && z > z0 && z < z1) ? 0 : FLOOR_Y;
  const solidAt = (x, z) => { const h = raisedAt(SOLID, x, z); if (h === null) return flatAt(x, z); for (const t of onTop) { const [a, c] = toLocal(t, x, z); if (Math.abs(a) < t.hx && Math.abs(c) < t.hz) return t.y; } return Math.max(h, flatAt(x, z)); };
  // 不高於 ref 的最高一層；不給 ref 就是最上層
  const layerOver = (base, x, z, ref) => { let y = base; for (const r of FLOAT) if (covers(r, x, z)) { const h = slopeAt(r, toLocal(r, x, z)[1]); if (h > y && h <= ref) y = h; } for (const r of DECKS) if (r.to > y && r.to <= ref && covers(r, x, z)) y = r.to; return y; };
  const heightAt = (x, z, ref = Infinity) => layerOver(solidAt(x, z), x, z, ref);
  // 模型建築的地板高度：直接站在高度場上時取佔地內最低點（高差已限制在 0.3 m 內）
  const footAt = d => { const y = solidAt(...d.position), h = field && field.height(...d.position); return field && h === y ? field.range(footprint(d))[0] : y; };
  const notes = new Map(), note = text => { if (!notes.has(text)) { const k = `note:${notes.size}`; notes.set(text, k); mats[k] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .92, map: noteTexture(text) }); } return notes.get(text); }; // 告示牌文字：每段一張貼圖，同文共用
  const kit = (B, solid, world, yaw, R, room, Y = FLOOR_Y) => {
    const K = { b: B, r: R, note, bush: (x, y, z, r, n, flat, col) => leaves(x, y, z, r, n, flat, col, GREEN),
      at: (x, z, a) => Object.assign(Object.create(K), {
        solid: (w, h, d) => solid(x, z, w, d, Y, Y + h, a).noCam = h < 2.4,
        round: (r, h) => colliders.add({ circle: true, x: world(x, z)[0], z: world(x, z)[1], r, y0: Y, y1: Y + h }),
        ring: (r, inner, h) => colliders.add({ circle: true, x: world(x, z)[0], z: world(x, z)[1], r, inner, y0: Y, y1: Y + h }),
        disc: (r, lo, h) => colliders.add({ circle: true, x: world(x, z)[0], z: world(x, z)[1], r, y0: Y + lo, y1: Y + h }),
        basin: (r, h) => basins.push({ has: (u, v) => Math.hypot(u - world(x, z)[0], v - world(x, z)[1]) < r, y: Y + h }),
        solidAt: (lx, lz, w, h, d) => solid(x + lx * Math.cos(a) + lz * Math.sin(a), z - lx * Math.sin(a) + lz * Math.cos(a), w, d, Y, Y + h, a) }),
      light: (x, y, z, color, power, fire) => { v.set(x, y, z).applyMatrix4(B.m); const l = { x: v.x, y: v.y, z: v.z, color, power, fire, room }; lights.push(l); return l; },
      lamp: (x, y, z) => { B.box('metal', x, y + .2, z, .24, .04, .24, IRON); B.lathe('metal', x, y + .22, z, [[.15, 0], [.03, .13], [0, .13]], 4, IRON); B.box('metal', x, y - .19, z, .22, .04, .22, IRON); B.lathe('glow', x, y - .16, z, [[0, 0], [.055, .04], [.05, .17], [0, .24]], 8); for (const p of [-.1, .1]) for (const q of [-.1, .1]) B.box('metal', x + p, y, z + q, .018, .38, .018, IRON); B.box('glass', x, y, z, .2, .36, .2); },
      tree: s => { const r = rng(s * 99), h = 2.3 + r() * .6, A = [[0xd99a3e, 0xc9803a, 0xe0b04e], [0x86984e, 0x9aa858, 0x6f8a44], [0xb8623e, 0xd08a48, 0xa8503c]][s % 3]; B.lathe('timber', 0, .55, 0, [[.17, 0], [.12, .5], [.09, h], [.03, h + .9]], 8, DK); for (let i = 0; i < 5; i++) { const a = i * 1.257 + r(), q = .75 + r() * .35, x = Math.cos(a) * q, z = Math.sin(a) * q, y = h + .4 + r() * .8; B.at(Math.cos(a) * q / 2, (h + y) / 2 + .1, Math.sin(a) * q / 2, -a, 0, Math.atan2(y - h + .4, q) - Math.PI / 2, () => B.cyl('timber', 0, -.6, 0, .04, 1.1, 5, DK)); leaves(x, y, z, .95, mobile ? 80 : 130, 0, 0, A); } leaves(0, h + 1.5, 0, 1.05, mobile ? 90 : 150, 0, 0, A); }
    }; return K;
  };
  const ctx = { inner: INNER, float: FLOAT, decks: DECKS, railing, b, kit, colliders, doors, signs, interact, style, windowTypes: L.windowTypes, floorY: FLOOR_Y };
  for (const d of L.buildings) {
    const h = raisedAt(SOLID, ...d.position); if (d.model) { modelParts(ctx, d, lights, footAt(d)); continue; }
    ctx.floorY = h === null ? FLOOR_Y : h + FLOOR_Y; // 平台上的建築：底下墊一層石基
    if (h !== null) { const f = footprint(d); onTop.push({ x: f.x, z: f.z, hx: f.hx, hz: f.hz, c: Math.cos(f.yaw), s: Math.sin(f.yaw), y: ctx.floorY }); b.at(f.x, h, f.z, f.yaw, 0, 0, () => b.box('ashlar', 0, FLOOR_Y / 2, 0, f.hx * 2 + .16, FLOOR_Y, f.hz * 2 + .16, 0xd6cbc6)); }
    buildBuilding(ctx, d, L.furnitureSets?.[d.furniture], L.furnitureSets?.[d.upstairs?.furniture]);
  }

  // ---- 地面 ----
  for (const [k, code] of Object.entries(SM)) if (!mats[code]) throw new Error(`street.materials.${k}：沒有材質 ${code}`);
  // 多邊形地面：旁邊比較低的邊補上立面，才不會露出縫
  const hole = field ? [field.box] : [];
  const slab = (mat, polys, top, tint) => { if (field) polys = carve(polys, corners(field.box)); for (const p of polys) { b.flat(mat, p, top, tint); if (top < .05) continue; const A = p.reduce((s, v, i) => { const q = p[(i + 1) % p.length]; return s + v[0] * q[1] - q[0] * v[1]; }, 0), pts = A > 0 ? p : [...p].reverse(); pts.forEach((v, i) => { const q = pts[(i + 1) % pts.length], dx = q[0] - v[0], dz = q[1] - v[1], l = Math.hypot(dx, dz); if (l < .01 || solidAt((v[0] + q[0]) / 2 + dz / l * .02, (v[1] + q[1]) / 2 - dx / l * .02) > .05) return; b.poly(mat, [[q[0], -.05, q[1]], [v[0], -.05, v[1]], [v[0], top, v[1]], [q[0], top, q[1]]], tint); }); } };
  const box = (mat, r, y, h, tint, ao, cut = discs) => { if (field && hits(r, field.box)) { for (const q of minus(r, hole)) box(mat, q, y, h, tint, ao, cut); return; } let rest = [r]; const near = solidParts(cut).filter(d => hits(r, d.box)); if (near.length) { rest = minus(r, near.map(d => d.box)); const inner = minus(r, rest); for (const q of inner) slab(mat, near.reduce((ps, d) => carve(ps, d.poly), [corners(q)]), y + h / 2, tint); }
    for (const q of rest) b.box(mat, (q.x0 + q.x1) / 2, y, (q.z0 + q.z1) / 2, q.x1 - q.x0, h, q.z1 - q.z0, tint, ao); };
  const lane = (x0, x1) => minus({ x0, x1, z0, z1 }, P);
  const lay = (part, rs, fn) => { for (const r of rs) for (const [q, skin] of style ? style.lay(part, r) : [[r, null]]) { b.skin = skin; fn(q); b.skin = null; } };
  lay('road', lane(sx - hr, sx + hr), r => box(SM.road, r, -.1, .2));
  const hollow = solidParts(pits).map(p => ({ poly: p.poly, box: { x0: p.box.x0 - .06, x1: p.box.x1 + .06, z0: p.box.z0 - .06, z1: p.box.z1 + .06 } })); // 地基側面退開一點，才不會和擋土牆疊在同一平面
  const lands = [...G0.regions, ...G0.outside];
  for (const r of lands) box('rubble', r, -15.3, 30, 0xb0a8a4, 1, hollow); // 下沉廣場要把地基挖空
  for (const q of [-1, 1]) { const span = (u, v) => q < 0 ? lane(sx - v, sx - u) : lane(sx + u, sx + v); lay('curb', span(hr, hr + .26), r => box('ashlar', r, .02, .26, 0xd8cec8)); lay('sidewalk', span(hr + .26, e), r => box(SM.sidewalk, r, .01, .25, S.materials?.sidewalk ? 0xffffff : 0xb9b0ac)); }
  lands.forEach((g, i) => { for (const r of minus(g, [G0.strip, ...P, ...lands.slice(0, i)])) box(SM.ground, r, .0, .26); });
  // ---- 下沉圓形：一圈圈踏面、立面、中心平台 ----
  const bowl = (d, w, i) => {
    const side = d.sunken.stepMaterial || d.material, n = 64, at = (r, j) => [w.x + r * Math.cos(j * Math.PI * 2 / n), w.z + r * Math.sin(j * Math.PI * 2 / n)]; if (!mats[side]) throw new Error(`plazas 第 ${i + 1} 座：沒有材質 ${side}`);
    let out = w.R; w.cut.forEach((r, k) => { const y = -k * w.h, lip = Math.min(.32, w.tread * .3); // lip：踏面前緣用立面材質收邊，階梯才看得清楚
      for (let j = 0; j < n; j++) { const a = at(r, j), c = at(r, j + 1); b.flat(d.material, [at(r + lip, j), at(out, j), at(out, j + 1), at(r + lip, j + 1)], y); b.flat(side, [a, at(r + lip, j), at(r + lip, j + 1), c], y, 0xfff4ea); b.poly(side, [[a[0], y - w.h, a[1]], [c[0], y - w.h, c[1]], [c[0], y, c[1]], [a[0], y, a[1]]], 0xd0c6c0, [[j, y - w.h], [j + 1, y - w.h], [j + 1, y], [j, y]].map(([u, v]) => [u * r * Math.PI * 2 / n / (tile[side] || 1), v / (tile[side] || 1)])); }
      colliders.add({ circle: true, x: w.x, z: w.z, r: out, inner: r, y0: -w.depth - .5, y1: y, raised: true }); out = r; });
    b.flat(d.material, Array.from({ length: n }, (_, j) => at(w.r, j)), -w.depth); colliders.bowls.push(w);
  };
  // ---- 扇形下沉：座席只在 arc 裡；底部以外的邊用擋土牆收，牆頂加一道壓頂石 ----
  const pit = (d, w, i, others) => {
    const side = d.sunken.stepMaterial || d.material, path = d.sunken.aisleMaterial || side; for (const m of [side, path]) if (!mats[m]) throw new Error(`plazas 第 ${i + 1} 座：沒有材質 ${m}`);
    const A = w.angles, H = (x, z) => w.height(x, z) ?? levelAt(x, z), k = 1 / (tile[side] || 1), D = .03;
    const face = (a, c, lo, hi, tint) => { const l = Math.hypot(c[0] - a[0], c[1] - a[1]), u = (a[0] + a[1]) * k; b.poly(side, [[a[0], lo, a[1]], [c[0], lo, c[1]], [c[0], hi, c[1]], [a[0], hi, a[1]]], tint, [[u, lo * k], [u + l * k, lo * k], [u + l * k, hi * k], [u, hi * k]]); };
    const tread = (mat, P, y, tint) => { for (const q of w.aisles.reduce((ps, s) => carve(ps, s), [P])) b.flat(mat, q, y, tint); for (const s of w.aisles) { const q = clip(P, s); if (q) b.flat(path, q, y, 0xeee0d6); } };
    let out = w.R; w.cut.forEach((r, j) => { const y = -j * w.h, lip = Math.min(.32, w.tread * .3); for (let q = 0; q < A.length - 1; q++) { const a = A[q], c = A[q + 1]; tread(d.material, [w.at2(r + lip, a), w.at2(out, a), w.at2(out, c), w.at2(r + lip, c)], y); tread(side, [w.at2(r, a), w.at2(r + lip, a), w.at2(r + lip, c), w.at2(r, c)], y, 0xfff4ea); face(w.at2(r, a), w.at2(r, c), y - w.h, y, 0xd0c6c0); } out = r; });
    b.flat(d.material, w.disc, -w.depth); w.floors.forEach((f, j) => { for (const q of [w.disc, ...w.floors.slice(0, j).map(corners)].reduce((ps, c) => carve(ps, c), [corners(f)])) b.flat(d.material, q, -w.depth); });
    // 沿一條線找出兩側高度不同的區段：畫立面、放擋人的方塊；高的一側是一般地面時加壓頂石
    const wall = (p, q, skipSeat) => {
      const L0 = Math.hypot(q[0] - p[0], q[1] - p[1]), tx = (q[0] - p[0]) / L0, tz = (q[1] - p[1]) / L0, nx = -tz, nz = tx, pt = (t, o) => [p[0] + tx * t + nx * o, p[1] + tz * t + nz * o], pair = t => [H(...pt(t, D)), H(...pt(t, -D))], same = (a, c) => Math.abs(a[0] - c[0]) < 1e-6 && Math.abs(a[1] - c[1]) < 1e-6, N = Math.max(1, Math.ceil(L0 / .1)), cuts = [0]; let last = pair(.5 * L0 / N);
      for (let j = 1; j < N; j++) { const t1 = (j + .5) * L0 / N, v1 = pair(t1); if (!same(last, v1)) { let lo = (j - .5) * L0 / N, hi = t1; for (let s = 0; s < 14; s++) { const m = (lo + hi) / 2; if (same(pair(m), last)) lo = m; else hi = m; } cuts.push((lo + hi) / 2); } last = v1; } cuts.push(L0);
      for (let j = 0; j < cuts.length - 1; j++) {
        const s = cuts[j], e2 = cuts[j + 1], m = (s + e2) / 2; if (e2 - s < .004) continue; const [f, g] = pair(m); if (Math.abs(f - g) < .01) continue; const o = f > g ? 1 : -1, hiP = pt(m, o * D), loP = pt(m, -o * D); if (skipSeat && (w.seat(...hiP) || w.seat(...loP))) continue;
        const top = Math.max(f, g), low = Math.min(f, g), open = w.height(...hiP) === null, a = pt(s, 0), c = pt(e2, 0); o < 0 ? face(a, c, low, open ? -.05 : top, 0xd0c6c0) : face(c, a, low, open ? -.05 : top, 0xd0c6c0);
        const [cx, cz] = pt(m, o * .2); colliders.add({ x: cx, z: cz, hx: (e2 - s) / 2, hz: .2, yaw: Math.atan2(-tz, tx), y0: low - .5, y1: top, raised: true }).noCam = true;
        if (open) { const more = (t, u) => w.height(...pt(t + u * .15, o * .15)) === null ? u * .3 : 0, a0 = s + more(s, -1), c0 = e2 + more(e2, 1); slab('ashlar', [[pt(a0, 0), pt(c0, 0), pt(c0, o * .3), pt(a0, o * .3)]], .15, 0xd8cec8); }
      }
    };
    for (const a of [w.arc.from, w.arc.to]) wall(w.at2(w.r, a), w.at2(w.R, a));
    for (const f of w.floors) { const c = corners(f); c.forEach((p, j) => wall(p, c[(j + 1) % 4], true)); }
    w.disc.forEach((p, j) => { const q = w.disc[(j + 1) % 64]; const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], g = [w.x + (m[0] - w.x) * 1.02, w.z + (m[1] - w.z) * 1.02]; if (!w.seat(...g)) wall(p, q, true); });
    const cut = [...solidParts(others).map(q => q.poly), corners(G0.strip), ...(terr ? [corners(terr)] : [])]; for (let q = 0; q < A.length - 1; q++) slab('ashlar', cut.reduce((ps, c) => carve(ps, c), [[w.at2(w.R, A[q]), w.at2(w.R + .26, A[q]), w.at2(w.R + .26, A[q + 1]), w.at2(w.R, A[q + 1])]]), .15, 0xd8cec8);
    colliders.bowls.push(w);
  };
  // ---- 廣場：與路面同高；沒有接到街道的邊補路緣石 ----
  b.skin = style?.plaza || null;
  (L.plazas || []).forEach((d, i) => {
    const s = G0.shapes[i], p = s.box, k = .26, before = G0.shapes.slice(0, i), others = G0.shapes.filter(q => q !== s); if (!mats[d.material]) throw new Error(`plazas 第 ${i + 1} 座：沒有材質 ${d.material}`);
    if (s.circle) {
      if (s.pit) { pit(d, s.bowl, i, others); return; }
      if (s.bowl) bowl(d, s.bowl, i); else slab(d.material, solidParts([...new Set([...before, ...pits])]).reduce((ps, q) => carve(ps, q.poly), [s.poly]), 0); const R = s.r, n = 64;
      for (let j = 0; j < n; j++) { const a = j * Math.PI * 2 / n, c = (j + 1) * Math.PI * 2 / n, at = (r, t) => [s.x + r * Math.cos(t), s.z + r * Math.sin(t)], seg = [at(R, a), at(R + k, a), at(R + k, c), at(R, c)]; slab('ashlar', [...solidParts(others).map(q => q.poly), corners(G0.strip), ...(terr ? [corners(terr)] : [])].reduce((ps, q) => carve(ps, q), [seg]), .15, 0xd8cec8); }
    } else for (const r of minus(p, before.filter(q => !q.circle).map(q => q.box))) { const put = q => box(d.material, q, -.1, .2, undefined, 1, discs.filter(q => q.bowl || before.includes(q))), rest = style ? minus(r, style.seams) : [r]; rest.forEach(put); if (style) { b.skin = style.edge; minus(r, rest).forEach(put); b.skin = style.plaza; } } // 樣板：兩種鋪面交接處鋪一道收邊石
    if (!s.circle) for (const c of [{ x0: p.x0 - k, x1: p.x1 + k, z0: p.z0 - k, z1: p.z0 }, { x0: p.x0 - k, x1: p.x1 + k, z0: p.z1, z1: p.z1 + k }, { x0: p.x0 - k, x1: p.x0, z0: p.z0, z1: p.z1 }, { x0: p.x1, x1: p.x1 + k, z0: p.z0, z1: p.z1 }]) for (const r of minus(c, [G0.strip, ...P, ...(G0.terrace ? [G0.terrace] : [])])) box('ashlar', r, .02, .26, 0xd8cec8);
    if (d.water) { // 水池：size 是含石框的外緣；水面比框頂低 0.18 m
      // 最後的 []：石框不避開圓形廣場，否則放在圓形廣場裡的水池會整圈被切掉
      const o = rect(d.water.centre, d.water.size), t = .5, n = { x0: o.x0 + t, x1: o.x1 - t, z0: o.z0 + t, z1: o.z1 - t }; box('ashlar', n, .03, .06, 0x6f8f98, undefined, []);
      for (const r of minus(o, [n])) { box('ashlar', r, .23, .46, 0xe6dad4, .7, []); }
      const c = { x0: o.x0 - .06, x1: o.x1 + .06, z0: o.z0 - .06, z1: o.z1 + .06 }; for (const r of minus(c, [{ x0: n.x0 + .04, x1: n.x1 - .04, z0: n.z0 + .04, z1: n.z1 - .04 }])) box('ashlar', r, .52, .12, 0xfff4ea, undefined, []);
      b.poly('water', [[n.x0, .4, n.z1], [n.x1, .4, n.z1], [n.x1, .4, n.z0], [n.x0, .4, n.z0]], 0xffffff, [[n.x0 / 3, n.z1 / 3], [n.x1 / 3, n.z1 / 3], [n.x1 / 3, n.z0 / 3], [n.x0 / 3, n.z0 / 3]]);
      for (const r of minus(o, [n])) colliders.add({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, yaw: 0, y0: 0, y1: .58 }).noCam = true;
      basins.push({ has: (x, z) => inRect(n, x, z), y: .06 });
    }
  });
  b.skin = null;
  let groundState = { requested: 'plain', actual: 'plain', reason: '' }; if (field) { groundState = terrainMesh(field, mats, tile, group, b, ready, ground, cover, L, mobile); colliders.fields.push(field); } if (cover?.note) groundState.reason = cover.note;
  const block = (x, z, w, h, d, y = 0) => colliders.add({ x, z, hx: w / 2, hz: d / 2, yaw: 0, y0: y, y1: y + h });
  // ---- 高度區 ----
  for (const r of [...RAISED, ...INNER]) {
    b.skin = INNER.includes(r) ? null : style?.plaza || null; // INNER 是室內樓梯，不換
    const m = r.d.material, w = r.hx * 2, l = r.hz * 2, rise = r.to - r.from, low = r.onTerrain ? (lifted(r) ? r.from - .05 : r.low) : r.from > 0 ? r.from - .05 : -.05; if (!mats[m]) throw new Error(`${r.kind}：沒有材質 ${m}`); const trim = r.d.trim || 'ashlar'; if (!mats[trim]) throw new Error(`${r.kind}：沒有材質 ${trim}`);
    b.at(r.x, 0, r.z, r.yaw, 0, 0, () => {
      if (r.kind === 'platform') { if (r.onTerrain) b.box(trim, 0, (r.to - .1 + r.low) / 2, 0, w, r.to - .1 - r.low, l, 0xe0d5cf, .65); else b.box(trim, 0, (r.to - .1) / 2 - .025, 0, w, r.to - .05, l, 0xe0d5cf, .65); b.box(m, 0, r.to - .05, 0, w - .5, .1, l - .5); for (const q of [-1, 1]) { b.box(trim, 0, r.to - .07, q * (r.hz - .1), w + .1, .14, .3, 0xfff4ea); b.box(trim, q * (r.hx - .1), r.to - .07, 0, .3, .14, l - .5, 0xfff4ea); } }
      else if (r.kind === 'stairs') { const n = stepCount(r), t = l / n, h = rise / n; for (let i = 0; i < n; i++) { const top = r.from + (i + 1) * h, z = r.hz - (i + .5) * t; b.box(trim, 0, (top - .05 + low) / 2, z + .008, w - .04, top - .05 - low, t + .016, 0xd6cbc6, .7); b.box(m, 0, top - .025, z + .015, w, .05, t + .03); } }
      else { const y0 = r.from, y1 = r.to, k = 1 / (tile[m] || 1), L0 = Math.hypot(l, rise); b.poly(m, [[-r.hx, y0, r.hz], [r.hx, y0, r.hz], [r.hx, y1, -r.hz], [-r.hx, y1, -r.hz]], 0xffffff, [[-r.hx * k, 0], [r.hx * k, 0], [r.hx * k, L0 * k], [-r.hx * k, L0 * k]]);
        b.poly(trim, [[r.hx, low, r.hz], [r.hx, low, -r.hz], [r.hx, y1, -r.hz], [r.hx, y0, r.hz]], 0xe0d5cf); b.poly(trim, [[-r.hx, low, -r.hz], [-r.hx, low, r.hz], [-r.hx, y0, r.hz], [-r.hx, y1, -r.hz]], 0xe0d5cf); b.poly(trim, [[r.hx, low, -r.hz], [-r.hx, low, -r.hz], [-r.hx, y1, -r.hz], [r.hx, y1, -r.hz]], 0xe0d5cf);
        const a = Math.atan2(rise, l); for (const q of [-1, 1]) b.at(q * (r.hx - .08), (y0 + y1) / 2, 0, 0, a, 0, () => b.box(trim, 0, .01, 0, .2, .08, L0, 0xfff4ea)); }
    });
    // 碰撞：平台一整塊；斜面切成短段，頂面取該段低的一端，正面走得上去、側面高處擋得住
    if (r.kind === 'platform') colliders.add({ x: r.x, z: r.z, hx: r.hx, hz: r.hz, yaw: r.yaw, y0: r.onTerrain ? r.low : 0, y1: r.to, raised: true });
    else { const n = Math.ceil(l / .25), t = l / n; for (let i = 0; i < n; i++) { const z = r.hz - (i + .5) * t, y1 = slopeAt(r, z + t / 2); if (y1 < (r.onTerrain ? r.from : 0) + .05) continue; colliders.add({ x: r.x + z * r.s, z: r.z + z * r.c, hx: r.hx, hz: t / 2, yaw: r.yaw, y0: r.onTerrain ? low : r.from > 0 ? r.from - .05 : 0, y1, raised: true }); } }
  }
  // ---- 懸空樓板 ----
  b.skin = style?.deck || null;
  for (const r of DECKS) {
    if (r.quiet) { colliders.add({ x: r.x, z: r.z, hx: r.hx, hz: r.hz, yaw: r.yaw, y0: r.to - r.thick, y1: r.to, raised: true }); continue; } // 室內樓板已由建築畫好
    const d = r.d, th = deckThickness(d), trim = d.trim || 'ashlar', w = r.hx * 2, l = r.hz * 2; for (const m of [d.material, trim]) if (!mats[m]) throw new Error(`decks：沒有材質 ${m}`);
    colliders.add({ x: r.x, z: r.z, hx: r.hx, hz: r.hz, yaw: r.yaw, y0: r.to - th, y1: r.to, raised: true });
    b.at(r.x, 0, r.z, r.yaw, 0, 0, () => { b.box(trim, 0, r.to - .05 - (th - .05) / 2, 0, w, th - .05, l, 0xe0d5cf); b.box(d.material, 0, r.to - .025, 0, w, .05, l); });
    for (const side of d.rails || []) { // 護欄頂 1.05 m：平地跳不上去
      const alongX = side === 'front' || side === 'back', q = side === 'front' || side === 'right' ? 1 : -1, len = alongX ? w : l, lx = alongX ? 0 : q * (r.hx - .08), lz = alongX ? q * (r.hz - .08) : 0, [x, z] = toWorld(r, lx, lz);
      colliders.add({ x, z, hx: alongX ? len / 2 : .06, hz: alongX ? .06 : len / 2, yaw: r.yaw, y0: r.to, y1: r.to + 1.05 }).noCam = true;
      b.at(x, r.to, z, r.yaw + (alongX ? 0 : Math.PI / 2), 0, 0, () => railing(b, len, trim === 'ashlar' ? 'timber' : trim));
    }
  }
  b.skin = null;
  // 看不見的邊界要比最高的可站面多 3 m，從山頂起跳也越不過去
  const FENCE = 3 + (field ? Math.max(0, field.max, ...RAISED.filter(r => r.onTerrain).map(r => r.to)) : 0);
  // ---- 外框：有 perimeter 蓋圍牆，沒有就放看不見的邊界 ----
  const WOOD = L.perimeter?.style === 'fence';
  for (const g of G0.edges) {
    if (G0.gate && g.axis === 'x' && g.side === 1 && Math.abs(g.at - z1) < 1e-6) { // 南門自己有牆；超出街區寬度的部分才補
      for (const r of minus({ x0: g.a, x1: g.b, z0: 0, z1: 1 }, [{ x0: G0.zone.x0, x1: G0.zone.x1, z0: 0, z1: 1 }])) fence({ ...g, a: r.x0, b: r.x1, xa: 0, xb: 0, cut: true });
    } else fence(g);
  }
  // 木柵欄（perimeter.style: "fence"）的外觀：木樁、三道橫木、外側直板。只畫圖，碰撞與石牆共用
  function paling(a, z, c, along, side, h) {
    const len = z - a, mid = (a + z) / 2, put = (mat, t, y, o, l, hh, th, tint, ao) => along ? b.box(mat, c + o, y, t, th, hh, l, tint, ao) : b.box(mat, t, y, c + o, l, hh, th, tint, ao); if (len < .3) return;
    const n = Math.max(1, Math.round((len - .2) / 2.4)), m = Math.max(1, Math.round(len / .3)), r = rng(hashId([a, c, along].join()));
    for (let i = 0; i <= n; i++) put('timber', a + .1 + i * (len - .2) / n, h / 2, 0, .2, h, .2, DK, .7);
    for (const y of [.18, .52, .86]) put('timber', mid, h * y, 0, len, .12, .1, 0xc8b49c);
    for (let i = 0; i < m; i++) { const t = h - .08 - r() * .12; put('planks', a + (i + .5) * len / m, t / 2, side * .08, .22, t, .05, [0xc8b49c, 0xb8a48c, 0xd2c0a8][r() * 3 | 0], .7); }
  }
  function fence(g) {
    const len = g.b - g.a + g.xa + g.xb, mid = (g.a - g.xa + g.b + g.xb) / 2, along = g.axis === 'z', wallOn = L.perimeter && g.k === 'G', c = g.at - g.side * (wallOn ? G0.inset : .1), at = (t, y, th, h, l, mat, tint, ao) => along ? b.box(mat, c, y, t, th, h, l, tint, ao) : b.box(mat, t, y, c, l, h, th, tint, ao);
    if (!wallOn) { along ? block(c, mid, .2, FENCE, len) : block(mid, c, len, FENCE, .2); Object.assign(colliders.list.at(-1), { noCam: true, ghost: true }); return; }
    const h = L.perimeter.height, holes = G0.openings.filter(o => o.edge === g), cut = holes.map(o => ({ x0: o.lo, x1: o.hi, z0: 0, z1: 1 }));
    // 柵欄很薄，兩端要收在轉角的牆中心線上（石牆 0.9 m 厚，多出來的部分看不出來）；接內建南門的那端延伸到門牆
    const A = g.a - g.xa, B = g.b + g.xb, trim = x => x ? .35 : g.cut ? 0 : G0.inset - .1, toGate = G0.gate && along && Math.abs(g.b - z1) < 1e-6 && Math.min(Math.abs(g.at - G0.zone.x0), Math.abs(g.at - G0.zone.x1)) < 1e-6;
    for (const r of minus({ x0: A, x1: B, z0: 0, z1: 1 }, cut)) { const len = r.x1 - r.x0, mid = (r.x0 + r.x1) / 2; if (WOOD) paling(r.x0 === A ? A + trim(g.xa) : r.x0, r.x1 !== B ? r.x1 : toGate ? z1 + .7 : B - trim(g.xb), c, along, g.side, h); else { at(mid, (h - .18) / 2, .9, h - .18, len, 'rubble', 0xe6dcd6, .6); at(mid, h - .09, 1.15, .18, len, 'ashlar'); } along ? block(c, mid, .9, h, len) : block(mid, c, len, h, .9); }
    if (!WOOD) for (let t = g.a + 1; t < g.b; t += 2.2) if (!holes.some(o => t > o.lo - (o.ends === 'pier' ? 1.8 : .6) && t < o.hi + (o.ends === 'pier' ? 1.8 : .6))) at(t, h + .4, .8, .8, 1.2, 'ashlar', 0xeee2dc);
    for (const o of holes) { // 收邊：plain 切齊；pier 加方柱。外面沒有地面的部分用看不見的邊界擋住
      if (o.ends === 'pier') for (const t of [o.lo - .6, o.hi + .6]) { if (WOOD) { at(t, (h + .7) / 2, 1.2, h + .7, 1, 'planks', 0xc8b49c, .7); for (const p of [-.47, .47]) for (const q of [-.57, .57]) along ? b.box('timber', c + q, (h + .7) / 2, t + p, .26, h + .7, .26, DK, .7) : b.box('timber', t + p, (h + .7) / 2, c + q, .26, h + .7, .26, DK, .7); at(t, h + .8, 1.6, .2, 1.2, 'timber', DK); } else { at(t, (h + .7) / 2, 1.4, h + .7, 1.2, 'ashlar', 0xf4ebe6, .65); at(t, h + .8, 1.6, .2, 1.2, 'ashlar'); } along ? block(c, t, 1.4, h + .9, 1.2) : block(t, c, 1.2, h + .9, 1.4); }
      for (const [u, v] of o.open) { const m = (u + v) / 2, q = g.at - g.side * .1; along ? block(q, m, .2, FENCE, v - u) : block(m, q, v - u, FENCE, .2); Object.assign(colliders.list.at(-1), { noCam: true, ghost: true }); }
    }
  }
  if (G0.gate) { const h = L.perimeter.height;
    // 南門：圓拱、封閉的木門
    const G = z1 + .6, r = 2.5, sp = 2.6, top = 8; for (const q of [-1, 1]) { if (WOOD) { const u = sx + q * (r + 2), v = sx + q * (hz - G0.inset + .1); paling(Math.min(u, v), Math.max(u, v), G, false, 1, h); } else b.box('rubble', sx + q * (r + (hz - r) / 2), h / 2, G, hz - r, h, 1.4, 0xe6dcd6, .6); b.box('ashlar', sx + q * (r + 1), top / 2, G, 2, top, 2, W0, .65); b.lathe('scale', sx + q * (r + 1), top, G, [[1.75, 0], [.9, 1.1], [0, 3.2]], 4); }
    for (let i = 0; i < 20; i++) { const x0 = -r + i * r / 10, y = sp + Math.sqrt(Math.max(0, r * r - (x0 + r / 20) ** 2)); b.box('ashlar', sx + x0 + r / 20, (y + top - .8) / 2, G, r / 10, top - .8 - y, 1.3); } for (let i = 0; i < 15; i++) { const a = (i - 7) * .21; b.at(sx + Math.sin(a) * (r + .2), sp + Math.cos(a) * (r + .2), G - .66, 0, 0, -a, () => b.box('ashlar', 0, 0, 0, .5, .5, .2, i % 2 ? 0xffeedd : 0xdccfca)); }
    b.box('planks', sx, 2.6, G + .1, r * 2, 5.2, .2, 0x8a7a68); for (const y of [.7, 2.2, 3.7]) b.box('metal', sx, y, G - .03, r * 2, .16, .06, IRON); for (let x = -2; x <= 2; x++) for (const y of [.7, 2.2, 3.7]) b.lathe('metal', sx + x, y, G - .1, [[0, -.05], [.06, 0], [0, .05]], 6, IRON); block(sx, G, 9, 8, 1.4); for (const q of [-1, 1]) block(sx + q * (4.5 + (hz - 4.5) / 2), G, hz - 4.5, h, 1.4); }
  if (L.terrace) { const [tx, tz] = L.terrace.centre, [tw, td] = L.terrace.size; const tz0 = tz - td / 2; b.box('ashlar', tx, .0, tz, tw, .28, td, 0xd0c6c0); b.box('rubble', tx, -15.2, tz, tw, 30, td, 0xb0a8a4);
    const rail = (x, z, w, d) => { const along = w > d, len = along ? w : d, n = Math.round(len / .55); b.box('ashlar', x, .25, z, w, .24, d, 0xffffff, .7); b.box('ashlar', x, 1.08, z, w + .1, .14, d + .1); for (let i = 0; i <= n; i++) { const t = -len / 2 + i * len / n, X = along ? x + t : x, Z = along ? z : z + t; if (i % 8 === 0) b.box('ashlar', X, .72, Z, .46, 1.16, .46, 0xfff4ea); else b.lathe('ashlar', X, .37, Z, [[.1, 0], [.055, .12], [.11, .34], [.06, .54], [.1, .64]], 7); } block(x, z, w, 1.29, d); colliders.list.at(-1).noCam = true; };
    rail(tx, tz0 + .3, tw, .32); for (const q of [-1, 1]) rail(tx + q * (tw / 2 - .2), tz, .32, td); }
  const propAt = p => heightAt(...p.position, p.level == null ? Infinity : p.level + .3); // level：指定放在哪一層
  // 直接站在高度場上的物件：底部範圍 pts 內取最低點，下側才不會懸空
  const restAt = (p, pts) => { const y = propAt(p), h = field ? field.height(...p.position) : null; if (h === null || Math.abs(h - y) > 1e-6) return y; let lo = h; for (const [x, z] of pts) lo = Math.min(lo, field.height(x, z) ?? 0); return lo; };
  const K0 = (r, y) => kit(b, (x, z, w, d, y0, y1, a = 0) => colliders.add({ x, z, hx: w / 2, hz: d / 2, yaw: a, y0, y1 }), (x, z) => [x, z], 0, r, 'street', y);
  // 內建物件的底部範圍：先試做一次，量貼地的頂點與碰撞底面，再把試做留下的幾何、碰撞與燈丟掉
  const feetOf = (p, a) => {
    const n = [colliders.list, lights, basins].map(l => [l, l.length]), own = b.parts, [x, z] = p.position, out = []; b.parts = {};
    b.at(x, 0, z, a, 0, 0, () => PIECES[p.type](kit(b, (u, v, w, d, y0, y1, q = 0) => { for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) out.push([u + i * w / 2 * Math.cos(q) + j * d / 2 * Math.sin(q), v - i * w / 2 * Math.sin(q) + j * d / 2 * Math.cos(q)]); return {}; }, (u, v) => [u, v], 0, rng(1), 'street', 0).at(x, z, a), p));
    for (const { p: q } of Object.values(b.parts)) for (let i = 0; i < q.length; i += 3) if (q[i + 1] < .1) out.push([q[i], q[i + 2]]);
    for (const c of colliders.list.slice(n[0][1])) if (c.y0 < .1) for (let i = 0; i < 16; i++) out.push([c.x + c.r * Math.cos(i * Math.PI / 8), c.z + c.r * Math.sin(i * Math.PI / 8)]);
    b.parts = own; for (const [l, m] of n) l.length = m; return out;
  };
  for (const p of L.props || []) { if (p.model) continue; if (!PIECES[p.type]) throw new Error('街道物件：沒有 ' + p.type); const a = (p.yaw || 0) * Math.PI / 180, [x, z] = p.position, y = restAt(p, field && field.height(x, z) !== null ? feetOf(p, a) : []), k = K0(rng(hashId(p.type + x + z)), y); b.skin = style?.prop(p) || null; b.at(x, y, z, a, 0, 0, () => PIECES[p.type](k.at(x, z, a), p)); b.skin = null; }
  for (const [z, y] of L.bunting || []) { const n = 22, X = i => sx - e + i * 2 * e / n, Y = i => y - 1.1 * (1 - ((i / n) * 2 - 1) ** 2); for (let i = 0; i < n; i++) { const dx = X(i + 1) - X(i), dy = Y(i + 1) - Y(i); b.at((X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2, z, 0, 0, Math.atan2(dy, dx), () => { b.box('cloth', 0, 0, 0, Math.hypot(dx, dy), .02, .02, 0xd8c8a0); b.poly('cloth', [[-.2, -.01, 0], [0, -.42, 0], [.2, -.01, 0]], [0x3f7a78, 0xe9dfc8, 0xb8573f, 0xc9a55a][i % 4]); }); } }

  // ---- 招牌圖集 ----
  const rows = Math.max(1, Math.ceil(signs.length / 2));
  mats.sign = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, map: canvasTexture(1024, rows * 256, g => signs.forEach((s, i) => { const x = (i % 2) * 512, y = (i / 2 | 0) * 256; g.fillStyle = '#33524e'; g.fillRect(x, y, 512, 256); g.strokeStyle = '#d8b46a'; g.lineWidth = 8; g.strokeRect(x + 14, y + 14, 484, 228); g.save(); g.translate(x + 256, y + 88); g.scale(1.55, 1.55); g.fillStyle = g.strokeStyle = '#f0ddb0'; g.lineWidth = 5; g.lineCap = g.lineJoin = 'round'; ICON[s.d.sign.icon]?.(g); g.restore(); g.fillStyle = '#f0ddb0'; g.font = '600 56px "Noto Serif TC","Songti TC","Noto Serif CJK TC","PMingLiU",serif'; g.textAlign = 'center'; g.fillText(s.d.sign.text, x + 256, y + 212, 450); })) });
  signs.forEach((s, i) => { const u = (i % 2) * .5, w = 1 - ((i / 2 | 0) + 1) / rows, h = 1 / rows; for (const q of [-1, 1]) { const p = s.at(q); b.at(p[0], p[1], p[2], s.yaw + q * Math.PI / 2, 0, 0, () => b.poly('sign', [[-.52, -.29, 0], [.52, -.29, 0], [.52, .29, 0], [-.52, .29, 0]], 0xffffff, [[u, w], [u + .5, w], [u + .5, w + h], [u, w + h]])); } });
  b.build(mats, group); groundState.cover?.attach();

  // ---- 自動門：雙扇、向內開 ----
  for (const d of doors) {
    d.leaves = []; const lw = d.w / 2 - .035;
    for (const q of [-1, 1]) { const D = new Batch(tile), g = new THREE.Group(); D.skin = d.skin || null; const c = Math.cos(d.yaw), s = Math.sin(d.yaw), ox = q * (d.w / 2 - .03), off = -q * lw / 2; D.box('planks', off, d.h / 2, 0, lw, d.h - .03, .06, d.color); for (const y of [.4, 1.65]) D.box('metal', off - q * -.04, y, .035, lw * .8, .07, .02, IRON); for (const y of [.12, 1.05, 2]) D.box('timber', off, y, .035, lw, .12, .025, d.color); D.lathe('brass', off * 1.75, 1.02, .07, [[0, -.035], [.035, 0], [0, .035]], 8); D.build(mats, g); g.position.set(d.x + ox * c, d.y, d.z - ox * s); g.rotation.y = d.yaw; group.add(g); d.leaves.push([g, -q]); }
    d.col = colliders.add({ x: d.x, z: d.z, hx: d.w / 2, hz: .06, yaw: d.yaw, y0: d.y, y1: d.y + d.h });
  }
  if (L.bell) interact.push({ p: L.bell.position, text: L.bell.text, label: '敲鐘', bell: true });
  const prints = L.buildings.filter(d => !d.model?.onPlaza).map(d => ({ id: d.id, name: d.name, f: footprint(d) }));
  const roomAt = (x, z) => prints.find(({ f }) => { const dx = x - f.x, dz = z - f.z, c = Math.cos(f.yaw), s = Math.sin(f.yaw); return Math.abs(dx * c - dz * s) < f.hx && Math.abs(dx * s + dz * c) < f.hz; });
  // 世界邊界，任何資料漏洞都不會讓人掉出去
  const B0 = G0.bounds, bounds = { x0: B0.x0 + .5, x1: B0.x1 - .5, z0: B0.z0 + .5, z1: B0.z1 };
  const tick = t => { mats.water.normalMap.offset.set(t * .035, t * .022); groundState.cover?.tick(t); };
  // 世界以外是空的：越過外牆真的會掉下去
  const e9 = 1e-6, within = (r, x, z) => x >= r.x0 - e9 && x <= r.x1 + e9 && z >= r.z0 - e9 && z <= r.z1 + e9;
  const groundAt = (x, z, ref = Infinity) => { if (!lands.some(r => within(r, x, z)) && !(terr && within(terr, x, z))) return -60; let base = solidAt(x, z); for (const q of basins) if (q.has(x, z) && (q.y <= ref || base > ref)) { base = q.y; break; } return layerOver(base, x, z, ref); };
  // 腳下最上層就是高度場本身時回傳高度，否則 null；steepAt 再限定坡度超過 40° 的地方
  const terrainAt = (x, z, ref = Infinity) => { const h = field ? field.height(x, z) : null; return h !== null && Math.abs(groundAt(x, z, ref) - h) < 1e-9 ? h : null; };
  const steepAt = (x, z, ref = Infinity) => { const s = field && field.slope(x, z); if (!s || s.tan <= STEEP) return null; const h = terrainAt(x, z, ref); return h === null ? null : { ...s, h }; };
  return { group, ready, tick, ground: groundState, colliders, doors, lights, interact, baseAt: solidAt, footAt, propAt, restAt, field, terrainAt, steepAt, heightAt: groundAt, roomAt, bounds };
}
const W0 = 0xffffff;
// 高度場的畫面：一片共用頂點的網格＋每片水域一個水平面。路與陡坡用頂點顏色染色；有 blend 時再加上水邊的泥與濕土，路面改用土色，貼圖用兩種比例取樣。
// 地表分兩階：blend（layout 寫了 blend 才有）→ plain（沒有 blend 的原始地表）。blend 的參數、插入點、貼圖或編譯有問題就退到 plain，畫面和沒寫 blend 的 layout 相同；形狀在分階之前就做好，不受影響。
// 網址要求的候選（cover，目前是森林地被 forest.js）排在清單最前面，任何一部分失敗就整個收掉、先退回這個場景現在的地表。回傳目前的狀態；state.cover 是生效中的候選，沒有就是 null
function terrainMesh(T, mats, tile, group, b, ready, ground, cover, L, mobile) {
  const code = T.d.material, mat = mats[code]; if (!mat) throw new Error(`高度場 ${T.d.id}：沒有材質 ${code}`);
  const w = T.nx + 1, n = w * (T.nz + 1), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = new Uint32Array(T.nx * T.nz * 6), k = 1 / (tile[code] || 1), degs = new Float64Array(n), at = (i, j) => i < 0 || j < 0 || i > T.nx || j > T.nz ? 0 : T.H[j * w + i];
  for (let j = 0, q = 0; j <= T.nz; j++) for (let i = 0; i <= T.nx; i++, q++) {
    const x = T.x0 + i * T.cell, z = T.z0 + j * T.cell, gx = (at(i + 1, j) - at(i - 1, j)) / (2 * T.cell), gz = (at(i, j + 1) - at(i, j - 1)) / (2 * T.cell), g = Math.hypot(gx, gz), l = Math.hypot(1, g);
    pos.set([x, T.H[q], z], q * 3); nor.set([-gx / l, 1 / l, -gz / l], q * 3); uv.set([x * k, z * k], q * 2); degs[q] = Math.atan(g) * 180 / Math.PI;
  }
  for (let j = 0, q = 0; j < T.nz; j++) for (let i = 0; i < T.nx; i++) { const a = j * w + i; idx.set([a, a + w, a + 1, a + w + 1, a + 1, a + w], q); q += 6; }
  const shape = colour => { const geo = new THREE.BufferGeometry(); for (const [name, arr, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2]]) geo.setAttribute(name, new THREE.BufferAttribute(arr, size)); geo.setAttribute('color', colour); geo.setIndex(new THREE.BufferAttribute(idx, 1)); return geo; };
  const m = new THREE.Mesh(undefined, mat), loaded = () => !!mat.map?.image?.width, pictured = !!mat.map, early = loaded(), luma = c => .2126 * c.r + .7152 * c.g + .0722 * c.b; let repaint; m.name = '高度場'; m.castShadow = m.receiveShadow = true;
  // 換上一階地表：顏色與材質都備妥才動網格。mix4 是 blend 的參數，null 就是原始地表
  const dress = (mix4, grown) => {
    const cs = mix4 ? 4 : 3, col = new Float32Array(n * cs).fill(1), colour = new THREE.BufferAttribute(col, cs), steep = Float32Array.from(degs, d => mix4 ? mix4.rock(d) : Math.max(0, Math.min(1, (d - 36) / 8))), ROCK = new THREE.Color(mix4?.colors.rock || '#857d72'), skin = mix4 ? toneable(mat, mix4.tile, ground.fault) : null, worn = grown?.skin || skin?.m || mat;
    // 頂點顏色會乘上貼圖，所以先除掉貼圖的平均色，染出來才是指定的顏色
    repaint = () => {
      const avg = new THREE.Color(1, 1, 1), img = mat.map?.image;
      if (img?.width) { // 內建材質是像素陣列，自訂貼圖是圖片
        let d = img.data, step = 4 * 61; if (!d) { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 16, 16); d = g.getImageData(0, 0, 16, 16).data; step = 4; }
        const s = [0, 0, 0]; let m = 0; for (let i = 0; i < d.length; i += step, m++) for (let k = 0; k < 3; k++) s[k] += d[i + k] / 255; avg.setRGB(s[0] / m, s[1] / m, s[2] / m, THREE.SRGBColorSpace);
      }
      if (skin) skin.tone.value.setRGB(avg.r, avg.g, avg.b).multiplyScalar(1 / Math.max(.02, luma(avg)));
      if (grown) { grown.mean.x = Math.max(.02, luma(avg)); return; } // 候選的底色全由自己的著色器畫，只借貼圖的明暗；頂點顏色維持全白
      avg.multiply(mat.color);
      const dye = c => [c.r / Math.max(.02, avg.r), c.g / Math.max(.02, avg.g), c.b / Math.max(.02, avg.b)], mix = (q, c, t, keep = 1) => { for (let i = 0; i < 3; i++) col[q * cs + i] += (c[i] - col[q * cs + i]) * t; if (skin) col[q * 4 + 3] += (keep - col[q * 4 + 3]) * t; }, rock = dye(ROCK), dyes = {};
      col.fill(1); if (mix4) { const mud = dye(new THREE.Color(mix4.colors.mud)), wet = dye(new THREE.Color(mix4.colors.wet)), soil = dye(new THREE.Color(mix4.colors.soil)); for (let q = 0; q < n; q++) { if (mix4.wet[q]) mix(q, wet, mix4.wet[q], .35); if (mix4.mud[q]) mix(q, mud, mix4.mud[q], 0); if (mix4.path[q]) mix(q, soil, mix4.path[q], 0); } }
      else for (const [q, [tint, t]] of T.soil) mix(q, dyes[tint] ||= dye(new THREE.Color(tint)), t); for (let q = 0; q < n; q++) if (steep[q]) mix(q, rock, steep[q], 0); colour.needsUpdate = true;
    };
    repaint(); const old = [m.geometry, m.material]; m.geometry = shape(colour); m.material = worn; // 幾何一律另建（共用同一份頂點陣列）：釋放過的幾何再拿來畫，three 不會重建，地面會整片消失
    old[0].dispose(); if (old[1] !== mat) old[1].dispose();
  };
  const plain = { mode: 'plain', use: () => dress(null) }, blend = { mode: 'blend', key: 'field-blend', use() { const bad = blendErrors(T.d); if (bad.length) throw new Error(bad.join('；')); ground.anchors(BLEND_AT); dress(blendOf(T)); } };
  let grown = null; const forest = cover?.mode && { mode: cover.mode, key: cover.KEY, use() { if (cover.lost) throw new Error(cover.lost); grown = cover.makeCover({ L, T, mat, pool: mats.water, group, mobile, bare: cover.mode === 'forest-paint', fault: ground.fault, anchors: l => ground.anchors(l) }); try { dress(null, grown); } catch (e) { this.undo(); throw e; } }, undo() { grown.dispose(); grown = null; } };
  const state = ground.load([forest, T.d.blend != null && blend, plain].filter(Boolean)); Object.defineProperty(state, 'cover', { get: () => grown }); group.add(m);
  if (pictured) ready.then(() => {
    if (state.requested !== 'plain' && !loaded()) { // 地表貼圖讀不到，或等滿 15 秒還沒到：退回原始地表，用底色畫
      while (state.actual !== 'plain') state.fall(mat.map ? '地表貼圖等待超過 15 秒' : '地表貼圖讀不到'); if (mat.map) { const bare = mat.clone(); bare.map = bare.normalMap = null; m.material = bare; }
    } else if (state.actual !== 'plain' && m.material.normalMap !== mat.normalMap) { m.material.normalMap = mat.normalMap; m.material.needsUpdate = true; } // 只有法線圖讀不到
    if (!early) repaint(); // 自訂貼圖要等載入完才知道平均色
  });
  for (const s of T.d.waters || []) { const x0 = s.centre[0] - s.size[0] / 2, x1 = x0 + s.size[0], z0 = s.centre[1] - s.size[1] / 2, z1 = z0 + s.size[1], y = s.level; b.poly('water', [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], 0xffffff, [[x0 / 3, z1 / 3], [x1 / 3, z1 / 3], [x1 / 3, z0 / 3], [x0 / 3, z0 / 3]]); }
  return state;
}
// 貼圖本身有色相（草地是綠帶褐），直接乘岩石色會變成青綠配紫。頂點顏色的第 4 個分量 = 保留多少貼圖色相；
// 0 時只留貼圖明暗，染出來才是指定的顏色。tile：同一張貼圖放大、轉個角度再取樣一次，和原比例混合，打散每幾公尺重複一次的格紋。
// 每個像素多一次貼圖取樣（tile.mix 是 0 就不取）、一次內積與內插；不加貼圖檔、不加每幀運算。
const BLEND_AT = [['#include <common>'], ['#include <map_fragment>']]; // 用到的插入點，套用前由 guard.js 確認各只有一個
function toneable(mat, tile, fault) {
  const m = mat.clone(), tone = { value: new THREE.Color(1, 1, 1) }, two = tile.mix > 0, a = tile.turn * Math.PI / 180, turn = { value: new THREE.Vector3(Math.cos(a) / tile.scale, Math.sin(a) / tile.scale, tile.mix) };
  m.onBeforeCompile = s => { s.uniforms.blendTone = tone; s.uniforms.blendTile = turn; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 blendTone, blendTile;' + (fault === 'link' ? '\nvarying vec3 blendLost;' : '')).replace('#include <map_fragment>', `#ifdef USE_MAP
\tvec4 blendTexel = texture2D( map, vMapUv );${two ? `
\tblendTexel = mix( blendTexel, texture2D( map, mat2( blendTile.x, blendTile.y, - blendTile.y, blendTile.x ) * vMapUv ), blendTile.z );` : ''}
\tdiffuseColor.rgb *= mix( blendTone * dot( blendTexel.rgb, vec3( .2126, .7152, .0722 ) ), blendTexel.rgb, vColor.a );
#endif${fault === 'compile' ? '\n#error ground.fault\n' : fault === 'link' ? '\ndiffuseColor.rgb += blendLost;' : ''}`); };
  m.customProgramCacheKey = () => two ? 'field-blend-tile' : 'field-blend'; return { m, tone };
}
export function railing(b, len, mat) { b.box(mat, 0, 1.01, 0, len, .08, .1, 0xc8b49c); b.box(mat, 0, .12, 0, len, .06, .07, 0xc8b49c); const n = Math.max(2, Math.round(len / .3)); for (let i = 0; i <= n; i++) { const e = i === 0 || i === n; b.box(mat, -len / 2 + .05 + i * (len - .1) / n, .5, 0, e ? .1 : .045, 1, e ? .1 : .045, 0xb8a48c); } }

// 模型建築裡由資料決定的部分：門、燈、碰撞方塊、互動文字。外觀由 models.js 載入。
function modelParts({ doors, colliders, interact }, d, lights, Y) {
  const a = (d.rotation || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (x, z) => [d.position[0] + x * c + z * s, d.position[1] - x * s + z * c], m = d.model;
  for (const q of m.doors || []) { const [x, z] = at(...q.at); doors.push({ x, z, yaw: a + (q.yaw || 0) * Math.PI / 180, w: q.width || 1.4, h: q.height || 2.1, y: Y, color: q.color || 0x5a7a74, open: 0 }); }
  if (m.collision === 'boxes') for (const q of m.boxes) { const [x, z] = at(q.at[0], q.at[2]); colliders.add({ x, z, hx: q.size[0] / 2, hz: q.size[2] / 2, yaw: a + (q.yaw || 0) * Math.PI / 180, y0: Y + q.at[1], y1: Y + q.at[1] + q.size[1] }); }
  for (const q of m.lights || []) { const [x, z] = at(q.at[0], q.at[2]); lights.push({ x, y: Y + q.at[1], z, color: q.color || 0xffc27a, power: q.power || 10, range: q.range, fire: q.flicker, room: d.id }); }
  if (d.note) interact.push({ p: at(...(d.note.at ? [d.note.at[0] * d.size[0] / 2, d.note.at[1] * d.size[1] / 2] : [0, d.size[1] / 2 + 1])), text: d.note.text, label: d.note.label || '查看', name: d.name });
}

export function updateDoors(doors, p, dt, cfg, y) {
  for (const d of doors) {
    const near = Math.hypot(p.x - d.x, p.z - d.z) < Math.max(cfg.trigger, d.w) && (y === undefined || Math.abs(y - d.y) < 2); d.open += ((near ? 1 : 0) - d.open) * (1 - Math.exp(-cfg.speed * dt)); if (Math.abs((near ? 1 : 0) - d.open) < .002) d.open = near ? 1 : 0;
    d.col.on = d.open < .55; for (const [g, s] of d.leaves) g.rotation.y = d.yaw + s * d.open * cfg.angle;
  }
}
