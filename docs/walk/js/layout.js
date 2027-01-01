import { heightErrors, raisedList, raisedAt, covers } from './height.js';
import { portalErrors } from './portal.js';
import { stairwell, upperOf } from './building.js';
import { rect, hits, plazaShape, bowlErrors, pitProbe, wallErrors, groundPlan } from './ground.js';
import { fieldErrors, fieldOf, spread, FLAT, REST } from './terrain.js';
// layout JSON 的讀取與檢查。資料有錯就明講是哪一棟、哪個欄位。
export function footprint(b) { return { x: b.position[0], z: b.position[1], hx: b.size[0] / 2, hz: b.size[1] / 2, yaw: (b.rotation || 0) * Math.PI / 180 }; }
function corners(f) { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * f.hx, z = b * f.hz; return [f.x + x * c + z * s, f.z - x * s + z * c]; }); }
export function overlaps(a, b) {
  const A = corners(a), B = corners(b);
  for (const yaw of [a.yaw, a.yaw + Math.PI / 2, b.yaw, b.yaw + Math.PI / 2]) {
    const ax = Math.cos(yaw), az = -Math.sin(yaw), pr = P => P.map(p => p[0] * ax + p[1] * az), p = pr(A), q = pr(B);
    if (Math.max(...p) <= Math.min(...q) + 1e-6 || Math.max(...q) <= Math.min(...p) + 1e-6) return false;
  }
  return true;
}
// 圓與旋轉矩形相交超過 tol 公尺
function discHit(s, f, tol) { const c = Math.cos(f.yaw), n = Math.sin(f.yaw), dx = s.x - f.x, dz = s.z - f.z, x = dx * c - dz * n, z = dx * n + dz * c; return Math.hypot(Math.max(0, Math.abs(x) - f.hx), Math.max(0, Math.abs(z) - f.hz)) < s.r - tol; }
function modelErrors(m, n, err) {
  if (m.onPlaza != null && typeof m.onPlaza !== 'boolean') err.push(`${n}：model.onPlaza 只能是 true 或 false`);
  if (m.inSunken != null && typeof m.inSunken !== 'boolean') err.push(`${n}：model.inSunken 只能是 true 或 false`);
  if (typeof m.src !== 'string' || !/\.(glb|gltf)$/i.test(m.src)) err.push(`${n}：model.src 要是 .glb 或 .gltf 路徑`);
  if (m.collision && !['footprint', 'nodes', 'boxes', 'none'].includes(m.collision)) err.push(`${n}：model.collision 只能是 footprint、nodes、boxes、none`);
  if (m.scale != null && !(m.scale > 0)) err.push(`${n}：model.scale 要大於 0`);
}
// 放在高度場上的東西：建築、門、起點都要在平地上（平台那些在 heightErrors）
function siteErrors(L) {
  const T = fieldOf(L), err = []; if (!T) return err; const F = T.box, list = raisedList(L), mid = { x: (F.x0 + F.x1) / 2, z: (F.z0 + F.z1) / 2, hx: (F.x1 - F.x0) / 2 - .02, hz: (F.z1 - F.z0) / 2 - .02, yaw: 0 }, top = (x, z) => Math.max(raisedAt(list, x, z) ?? -Infinity, T.height(x, z) ?? 0), n2 = v => +v.toFixed(2);
  for (const b of L.buildings) {
    const f = footprint(b); if (!overlaps(mid, f)) continue; if (!b.model) { err.push(`建築 ${b.id}：程式生成的建築不能放在高度場 ${T.d.id} 上，請改用模型或移到外面`); continue; }
    if (list.some(r => covers(r, f.x, f.z))) continue; const [lo, hi] = T.range(f); if (hi - lo > .3) err.push(`建築 ${b.id}：佔地內地形高差 ${n2(hi - lo)} m，超過 0.3 m，請在 [${b.position}] 加 pad 整平`);
  }
  for (const d of L.portals || []) {
    const [x, z] = d.position, need = d.trigger.radius + 1; if (T.height(x, z) === null) continue; const pads = (T.d.features || []).filter(f => f.type === 'pad' && Math.hypot(f.centre[0] - x, f.centre[1] - z) + need <= f.radius + 1e-6);
    if (!pads.length) err.push(`傳送門 ${d.id}：[${x}, ${z}] 不在 pad 整平地上，整平半徑至少要 ${n2(need)} m（觸發半徑 + 1 m）`); else { const gap = spread((a, b) => T.height(a, b) ?? 0, x, z, need); if (gap > FLAT) err.push(`傳送門 ${d.id}：[${x}, ${z}] 半徑 ${n2(need)} m 內高差 ${n2(gap)} m，pad 被後面的特徵或 edge.blend 改掉了`); }
  }
  const [x, z] = L.spawn.position; if (T.height(x, z) !== null) { const gap = spread(top, x, z, REST); if (gap > FLAT) err.push(`spawn：[${x}, ${z}] 周圍 ${REST} m 內高差 ${n2(gap)} m，不是平地，請加 pad 整平`); }
  for (const e of groundPlan(L).edges) if (e.k === 'G' && (e.axis === 'z' ? e.at > F.x0 && e.at < F.x1 && e.a < F.z1 && e.b > F.z0 : e.at > F.z0 && e.at < F.z1 && e.a < F.x1 && e.b > F.x0)) { err.push(`高度場 ${T.d.id}：街區外框（${e.axis} = ${n2(e.at)}）從中間穿過，基底廣場請不要加 wall: false`); break; }
  return err;
}
// 外觀帶高度與窗戶類型。validate 用它查正式資料，variant.js 用它查套上候選之後的資料
export function storeyErrors(b, L) {
  const err = [], n = `建築 ${b.id || '(無 id)'}`, open = !!b.upstairs, first = open ? 3 : 2;
  if (b.bandHeight != null) { if (!(Number.isFinite(b.bandHeight) && b.bandHeight >= 2.4 && b.bandHeight <= 6)) err.push(`${n}：bandHeight 要是 2.4～6 m`); if (!(b.storeys >= first)) err.push(`${n}：沒有不可進入的樓上外觀帶，不能填 bandHeight（storeys 至少 ${first}）`); }
  if (b.windows == null) return err; if (typeof b.windows !== 'object' || Array.isArray(b.windows)) { err.push(`${n}：windows 要是 { "樓層": "窗戶類型" }`); return err; }
  for (const [k, t] of Object.entries(b.windows)) {
    const f = +k, w = `${n}：windows 的 ${k} 樓`; if (!/^\d+$/.test(k) || f < 2 || f > b.storeys) { err.push(`${w}不存在，只能填 2～${b.storeys}`); continue; }
    const q = L.windowTypes && Object.hasOwn(L.windowTypes, t) ? L.windowTypes[t] : null, h = upperOf(b, f - 1), low = open && f === 2 ? 1.1 : .3; if (!q) { err.push(`${w}：windowTypes 沒有 ${t}`); continue; }
    if (!Number.isFinite(q.sill) || !Number.isFinite(q.head)) { err.push(`${w}：windowTypes.${t} 要有 sill 與 head（公尺）`); continue; }
    if (q.sill < low) err.push(`${w}：窗台 ${q.sill} m 太低，至少 ${low} m${low > 1 ? '（開放的樓層要高過跳躍高度與腰板）' : ''}`); if (q.head - q.sill < .6) err.push(`${w}：窗高至少 0.6 m`); if (q.head > h - .4) err.push(`${w}：窗楣 ${q.head} m 太高，層高 ${h} m 時最多 ${+(h - .4).toFixed(2)} m`);
  }
  return err;
}
export function validate(L) {
  const err = [], ids = new Set(), num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
  if (L.unit !== 'metre') err.push('unit 必須是 "metre"');
  if (!L.spawn || !num(L.spawn.position, 2)) err.push('缺 spawn.position [x, z]');
  err.push(...portalErrors(L));
  if (L.indoor != null && typeof L.indoor !== 'boolean') err.push('indoor 只能是 true 或 false');
  if (L.bgm != null && (typeof L.bgm !== 'string' || !/^[\w-]+$/.test(L.bgm))) err.push('bgm 要是 audio/manifest.json 裡的曲目代號（英數、底線、連字號）');
  if (L.lights != null) err.push('lights 要放在建築的 model.lights 裡，放在最外層不會亮');
  const W = L.perimeter; if (W?.gate != null && typeof W.gate !== 'boolean') err.push('perimeter.gate 只能是 true 或 false');
  if (W?.style != null && !['stone', 'fence'].includes(W.style)) err.push('perimeter.style 只能是 stone 或 fence');
  if (W?.openings != null && !Array.isArray(W.openings)) err.push('perimeter.openings 要是陣列');
  else for (const [i, o] of (W?.openings || []).entries()) {
    const n = `perimeter.openings 第 ${i + 1} 個`;
    if (!['south', 'north', 'east', 'west'].includes(o.side)) err.push(`${n}：side 只能是 south、north、east、west`);
    if (!Number.isFinite(o.at)) err.push(`${n}：at 要是數字（南北牆填 x，東西牆填 z）`);
    if (!(o.width >= 2)) err.push(`${n}：width 至少 2 m`);
    if (o.ends != null && !['plain', 'pier'].includes(o.ends)) err.push(`${n}：ends 只能是 plain 或 pier`);
  }
  for (const [k, l] of [['plazas', L.plazas], ['buildings', L.buildings]]) for (const [i, q] of (l || []).entries()) if (q.wall != null && typeof q.wall !== 'boolean') err.push(`${k} 第 ${i + 1} 個：wall 只能是 true 或 false`);
  for (const [i, p] of (L.plazas || []).entries()) if (p.margin != null && (p.wall !== false || !(p.margin >= 0 && p.margin <= 40))) err.push(`plazas 第 ${i + 1} 座：margin 只能搭配 wall: false，範圍 0～40 m`);
  for (const b of L.buildings || []) {
    const n = `建築 ${b.id || '(無 id)'}`;
    if (!b.id || ids.has(b.id)) err.push(`${n}：id 缺少或重複`); ids.add(b.id);
    if (!num(b.position, 2)) err.push(`${n}：position 要是 [x, z]`);
    if (!num(b.size, 2)) err.push(`${n}：size 要是 [寬, 深]`);
    if (b.model) {
      modelErrors(b.model, n, err); if (!(b.height > 0)) err.push(`${n}：用模型的建築要有 height（公尺）`);
      if (b.model.collision === 'boxes' && !(b.model.boxes || []).length) err.push(`${n}：collision 是 boxes，但沒有 model.boxes`);
      for (const [i, q] of (b.model.boxes || []).entries()) if (!num(q.at, 3) || !num(q.size, 3)) err.push(`${n}：model.boxes 第 ${i + 1} 個要有 at [x, y, z] 與 size [寬, 高, 深]`);
      for (const [i, q] of (b.model.doors || []).entries()) if (!num(q.at, 2)) err.push(`${n}：model.doors 第 ${i + 1} 個要有 at [x, z]`);
      for (const [i, q] of (b.model.lights || []).entries()) { if (!num(q.at, 3)) err.push(`${n}：model.lights 第 ${i + 1} 個要有 at [x, y, z]`); if (q.range != null && !(q.range >= 1 && q.range <= 60)) err.push(`${n}：model.lights 第 ${i + 1} 個的 range 要在 1～60 m`); }
      continue;
    }
    if (!(b.storeys >= 1)) err.push(`${n}：storeys 至少 1`);
    if (!(b.storeyHeight >= 3)) err.push(`${n}：storeyHeight 至少 3 m`);
    if (b.fitCeiling != null && typeof b.fitCeiling !== 'boolean') err.push(`${n}：fitCeiling 只能是 true 或 false`);
    err.push(...storeyErrors(b, L));
    for (const k of ['ground', 'upper', 'roof', 'frame']) if (!b.materials || !b.materials[k]) err.push(`${n}：缺 materials.${k}`);
    if (b.enterable && !(L.furnitureSets || {})[b.furniture]) err.push(`${n}：找不到傢俱組 ${b.furniture}`);
    if (b.upstairs) {
      const u = b.upstairs; if (!(b.storeys >= 2)) err.push(`${n}：upstairs 需要 storeys 至少 2`); if (!b.enterable) err.push(`${n}：upstairs 需要 enterable: true`); if (u.side && !['left', 'right'].includes(u.side)) err.push(`${n}：upstairs.side 只能是 left 或 right`);
      if (u.furniture && !(L.furnitureSets || {})[u.furniture]) err.push(`${n}：找不到傢俱組 ${u.furniture}`);
      if (num(b.size, 2) && b.storeyHeight >= 3 && !stairwell(b).fits) err.push(`${n}：放不下室內樓梯，面寬至少 ${(b.storeyHeight / .72 + 2.9).toFixed(1)} m、進深至少 4.7 m`);
      if (u.balcony && num(b.size, 2) && Math.abs(u.balcony.offset || 0) + (u.balcony.width || 3.2) / 2 > b.size[0] / 2) err.push(`${n}：陽台超出面寬`);
    }
    if (b.enterable && !b.door) err.push(`${n}：可進入的建築要有 door`);
  }
  for (const [i, p] of (L.props || []).entries()) { const n = `街道物件第 ${i + 1} 個`; if (!num(p.position, 2)) err.push(`${n}：position 要是 [x, z]`); if (!p.type === !p.model) err.push(`${n}：type 與 model 要擇一`); if (p.note != null && (p.type !== 'noticeboard' || typeof p.note !== 'string' || !p.note.trim() || p.note.length > 120)) err.push(`${n}：note 只能用在 noticeboard，要是 1～120 字的文字`); if (p.model) { modelErrors(p.model, n, err); if (p.model.collision === 'boxes') err.push(`${n}：街道物件不支援 boxes，請用 footprint、nodes 或 none`); } }
  const placed = new Set();
  for (const [i, p] of (L.plazas || []).entries()) {
    const n = `plazas 第 ${i + 1} 座`, pos = (v, m) => num(v, 2) && v.every(q => q > m); const round = p.shape === 'circle';
    if (p.shape != null && !round && p.shape !== 'rect') { err.push(`${n}：shape 只能是 rect 或 circle`); continue; }
    if (!num(p.centre, 2) || (round ? !(p.radius > 0) : !pos(p.size, 0))) { err.push(round ? `${n}：圓形要有 centre [x, z] 與 radius（公尺）` : `${n}：要有 centre [x, z] 與 size [寬, 深]`); continue; }
    if (p.sunken) { const e = bowlErrors(p, n); if (e.length) { err.push(...e); continue; } }
    if (typeof p.material !== 'string') err.push(`${n}：缺 material（材質代號）`); const s = plazaShape(p), r = s.box;
    const inPit = f => s.pit ? pitProbe(s.bowl, f).any : discHit(s, f, .02);
    if (p.sunken) { // 下沉範圍內不能有別的高度物件，否則會懸空或埋住
      for (const k of ['platforms', 'stairs', 'ramps']) for (const [j, d] of (L[k] || []).entries()) if (num(d.centre, 2) && num(d.size, 2) && inPit({ x: d.centre[0], z: d.centre[1], hx: d.size[0] / 2, hz: d.size[1] / 2, yaw: (d.rotation || 0) * Math.PI / 180 })) err.push(`${n}：sunken 範圍壓到 ${k} 第 ${j + 1} 個，請移開或刪除`);
      for (const [j, o] of L.plazas.entries()) { if (j === i || !num(o.centre, 2)) continue; if (o.sunken && j > i && o.radius > 0 && Math.hypot(o.centre[0] - s.x, o.centre[1] - s.z) < o.radius + s.r - .02) err.push(`${n}：和 plazas 第 ${j + 1} 座都是 sunken，不能重疊`); if (o.water && num(o.water.centre, 2) && num(o.water.size, 2) && discHit(s, { x: o.water.centre[0], z: o.water.centre[1], hx: o.water.size[0] / 2, hz: o.water.size[1] / 2, yaw: 0 }, .02)) err.push(`${n}：sunken 範圍壓到 plazas 第 ${j + 1} 座的 water`); }
    }
    for (const b of L.buildings || []) if (p.sunken) {
      if (!num(b.position, 2) || !num(b.size, 2) || !inPit(footprint(b))) continue; if (!b.model?.inSunken) err.push(`${n}：與建築 ${b.id} 重疊，建築要放在廣場外緣`); else { placed.add(b.id); if (!pitProbe(s.bowl, footprint(b)).all) err.push(`${n}：建築 ${b.id} 沒有完全站在底部平面上，請移動模型或加大 sunken.floor`); }
    } else if (!b.model?.onPlaza && num(b.position, 2) && num(b.size, 2) && (round ? discHit(s, footprint(b), .02) : overlaps({ x: p.centre[0], z: p.centre[1], hx: p.size[0] / 2 - .02, hz: p.size[1] / 2 - .02, yaw: 0 }, footprint(b)))) err.push(`${n}：與建築 ${b.id} 重疊，建築要放在廣場外緣`);
    if (L.terrace && (round ? discHit(s, { x: L.terrace.centre[0], z: L.terrace.centre[1], hx: L.terrace.size[0] / 2, hz: L.terrace.size[1] / 2, yaw: 0 }, 1) : hits(r, rect(L.terrace.centre, L.terrace.size), 1))) err.push(`${n}：與 terrace 重疊，請移動 terrace 或縮小廣場`);
    if (p.water) { if (!num(p.water.centre, 2) || !pos(p.water.size, 1.5)) { err.push(`${n}：water 要有 centre 與 size，每邊大於 1.5 m`); continue; } const w = rect(p.water.centre, p.water.size); if (round ? [[w.x0, w.z0], [w.x1, w.z0], [w.x0, w.z1], [w.x1, w.z1]].some(q => Math.hypot(q[0] - s.x, q[1] - s.z) > s.r) : w.x0 < r.x0 || w.x1 > r.x1 || w.z0 < r.z0 || w.z1 > r.z1) err.push(`${n}：water 超出廣場範圍`); }
  }
  for (const b of L.buildings || []) if (b.model?.inSunken && !placed.has(b.id)) err.push(`建築 ${b.id}：標了 inSunken，但不在任何下沉廣場裡`);
  if (err.length) return err;
  err.push(...fieldErrors(L)); if (err.length) return err;
  err.push(...heightErrors(L, overlaps, footprint)); if (err.length) return err;
  err.push(...siteErrors(L)); if (err.length) return err;
  const F = L.buildings.map(footprint);
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) if (overlaps(F[i], F[j])) err.push(`建築 ${L.buildings[i].id} 與 ${L.buildings[j].id} 重疊`);
  if (!err.length) err.push(...wallErrors(L));
  return err;
}
