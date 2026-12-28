// 地面範圍的純計算（不依賴 three.js）：矩形一律是 {x0, x1, z0, z1}。
import { raisedList, deckList, boxOf } from './height.js';
const EPS = 1e-6;
export const rect = (c, s) => ({ x0: c[0] - s[0] / 2, x1: c[0] + s[0] / 2, z0: c[1] - s[1] / 2, z1: c[1] + s[1] / 2 });
export const inRect = (r, x, z) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
export const hits = (a, b, tol = EPS) => a.x0 < b.x1 - tol && a.x1 > b.x0 + tol && a.z0 < b.z1 - tol && a.z1 > b.z0 + tol;
const grow = (r, m) => ({ x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m });
const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), z0: Math.min(a.z0, b.z0), z1: Math.max(a.z1, b.z1) });
const holds = (a, b) => a.x0 <= b.x0 + EPS && a.x1 >= b.x1 - EPS && a.z0 <= b.z0 + EPS && a.z1 >= b.z1 - EPS;
export function minus(r, holes) {
  let out = [r];
  for (const h of holes) out = out.flatMap(q => {
    if (!hits(q, h)) return [q]; const a = Math.max(q.z0, h.z0), b = Math.min(q.z1, h.z1), p = [];
    if (h.z0 > q.z0 + EPS) p.push({ ...q, z1: h.z0 }); if (h.z1 < q.z1 - EPS) p.push({ ...q, z0: h.z1 });
    if (h.x0 > q.x0 + EPS) p.push({ x0: q.x0, x1: h.x0, z0: a, z1: b }); if (h.x1 < q.x1 - EPS) p.push({ x0: h.x1, x1: q.x1, z0: a, z1: b }); return p;
  });
  return out;
}
// 廣場的形狀：box 是外接矩形，poly 是凸多邊形（圓用 64 邊形）
export function plazaShape(p) {
  if (p.shape !== 'circle') { const r = rect(p.centre, p.size); return { box: r, poly: corners(r), has: (x, z) => inRect(r, x, z) }; }
  if (p.sunken?.arc) return pitShape(p);
  const [x, z] = p.centre, R = p.radius; return { bowl: p.sunken ? bowlShape(p) : null, circle: true, x, z, r: R, box: rect(p.centre, [2 * R, 2 * R]), poly: Array.from({ length: 64 }, (_, i) => [x + R * Math.cos(i * Math.PI / 32), z + R * Math.sin(i * Math.PI / 32)]), has: (a, b) => Math.hypot(a - x, b - z) < R };
}
// 下沉圓形：最外圈與地面齊平，往內每圈低一階，中心是平台。at(離圓心距離) 回傳高度（≤ 0）；cut[k] 是第 k 階立面的半徑
export function bowlShape(p) {
  const { innerRadius: r, depth, steps } = p.sunken, R = p.radius, tread = (R - r) / steps, h = depth / steps;
  return { x: p.centre[0], z: p.centre[1], R, r, depth, steps, h, tread, cut: Array.from({ length: steps }, (_, k) => k === steps - 1 ? r : R - (k + 1) * tread), at: d => d >= R ? 0 : -h * (d < r ? steps : Math.min(steps - 1, Math.floor((R - d) / tread + 1e-9))) };
}
// 扇形下沉：座席只在 arc 裡，底部是中心圓盤加上 floor 矩形，其他地方保持原本的地面。角度和 yaw 相同（0 北、90 西、180 南、270 東）
const mod = v => ((v % 360) + 360) % 360, RAD = Math.PI / 180;
export function pitShape(p) {
  const w = bowlShape(p), [x, z] = p.centre, { from, to } = p.sunken.arc, span = to - from, floors = (p.sunken.floor || []).map(f => rect(f.centre, f.size)), n = Math.max(4, Math.round(span / 5.625));
  const at = (d, a) => [x - d * Math.sin(a * RAD), z - d * Math.cos(a * RAD)], angles = Array.from({ length: n + 1 }, (_, i) => to - span * i / n); // 由大到小：多邊形方向與整圓相同
  const inArc = (px, pz) => mod(Math.atan2(x - px, z - pz) / RAD - from) <= span;
  const height = (px, pz) => { const d = Math.hypot(px - x, pz - z); if (d < w.r || floors.some(f => px >= f.x0 && px <= f.x1 && pz >= f.z0 && pz <= f.z1)) return -w.depth; return d < w.R && inArc(px, pz) ? w.at(d) : null; };
  const wrap = poly => ({ poly, box: { x0: Math.min(...poly.map(q => q[0])), x1: Math.max(...poly.map(q => q[0])), z0: Math.min(...poly.map(q => q[1])), z1: Math.max(...poly.map(q => q[1])) } });
  const disc = Array.from({ length: 64 }, (_, i) => [x + w.r * Math.cos(i * Math.PI / 32), z + w.r * Math.sin(i * Math.PI / 32)]), parts = [wrap(disc), ...floors.map(f => wrap(corners(f)))], q = Math.ceil(n / 16);
  for (let i = 0; i < n; i += q * 4) parts.push(wrap([[x, z], ...angles.slice(i, i + q * 4 + 1).map(a => at(w.R, a))]));
  const seat = (px, pz) => { const d = Math.hypot(px - x, pz - z); return d >= w.r && d < w.R && inArc(px, pz) && !floors.some(f => inRect(f, px, pz)); };
  Object.assign(w, { arc: { from, to, span }, floors, disc, angles, at2: at, height, seat, aisles: (p.sunken.aisles || []).map(a => { const h = (p.sunken.aisleWidth || 1.2) / 2, u = -Math.sin(a * RAD), v = -Math.cos(a * RAD), c = (d, o) => [x + u * d - v * o, z + v * d + u * o]; return [c(w.r - .5, -h), c(w.R + .5, -h), c(w.R + .5, h), c(w.r - .5, h)]; }) });
  return { bowl: w, circle: true, pit: true, x, z, r: w.R, parts, box: parts.map(q => q.box).reduce(join), has: (a, b) => height(a, b) !== null };
}
// 佔地（可旋轉的矩形）有沒有碰到／完全落在底部
export function pitProbe(w, f, m = .02) {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw), nx = Math.ceil(f.hx * 2 / .25), nz = Math.ceil(f.hz * 2 / .25); let any = false, all = true;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const a = (i / nx * 2 - 1) * (f.hx - m), b = (j / nz * 2 - 1) * (f.hz - m), x = f.x + a * c + b * s, z = f.z - a * s + b * c, d = Math.hypot(x - w.x, z - w.z), h = w.height ? w.height(x, z) : d < w.R ? w.at(d) : null; if (h !== null) any = true; if (h === null || h > -w.depth + 1e-6) all = false; }
  return { any, all };
}
export const clip = (P, Q) => { if (area(Q) < 0) Q = [...Q].reverse(); for (let i = 0; i < Q.length && P.length > 2; i++) P = half(P, Q[i], Q[(i + 1) % Q.length], 1); return P.length > 2 && Math.abs(area(P)) > 1e-6 ? P : null; };
function arcErrors(p, n) {
  const q = p.sunken, err = [], num = (v, k) => Array.isArray(v) && v.length === k && v.every(Number.isFinite);
  if (!q.arc) { for (const k of ['floor', 'aisles']) if (q[k] != null) err.push(`${n}：sunken.${k} 要搭配 arc 使用`); return err; }
  const { from, to } = q.arc; if (!Number.isFinite(from) || !Number.isFinite(to) || !(to - from >= 30 && to - from <= 330)) return [`${n}：sunken.arc 要有 from 與 to（度），to 要比 from 大 30～330`];
  for (const [i, f] of (q.floor || []).entries()) if (!num(f.centre, 2) || !num(f.size, 2) || !f.size.every(v => v >= 1)) err.push(`${n}：sunken.floor 第 ${i + 1} 塊要有 centre [x, z] 與 size [寬, 深]，每邊至少 1 m`);
  if (q.aisles != null && !(Array.isArray(q.aisles) && q.aisles.every(Number.isFinite))) err.push(`${n}：sunken.aisles 要是角度清單`); if (q.aisleWidth != null && !(q.aisleWidth >= .6 && q.aisleWidth <= 4)) err.push(`${n}：sunken.aisleWidth 要在 0.6～4 m`); if (q.aisleMaterial != null && typeof q.aisleMaterial !== 'string') err.push(`${n}：sunken.aisleMaterial 要是材質代號`); if (err.length) return err;
  const plain = pitShape({ ...p, sunken: { ...q, floor: [] } }).bowl;
  for (const [i, f] of (q.floor || []).entries()) { const r = rect(f.centre, f.size); if (corners(r).some(c => Math.hypot(c[0] - plain.x, c[1] - plain.z) > plain.R + 1e-6)) err.push(`${n}：sunken.floor 第 ${i + 1} 塊超出 radius`); let bad = false; for (let x = r.x0 + .03; x < r.x1; x += .1) for (let z = r.z0 + .03; z < r.z1 - .02; z += .1) if (plain.seat(x, z)) bad = true; if (bad) err.push(`${n}：sunken.floor 第 ${i + 1} 塊壓到座席，請移到 arc 以外`); }
  const half = Math.asin(Math.min(1, (q.aisleWidth || 1.2) / 2 / q.innerRadius)) / RAD, A = (q.aisles || []).map(a => mod(a - from)); A.forEach((a, i) => { if (a < half || a > to - from - half) err.push(`${n}：sunken.aisles 第 ${i + 1} 條（${q.aisles[i]}°）不在座席範圍內`); if (A.some((b, j) => j < i && Math.abs(a - b) < half * 2)) err.push(`${n}：sunken.aisles 第 ${i + 1} 條和前面的通道重疊`); });
  return err;
}
export function bowlErrors(p, n) {
  const q = p.sunken, err = [], ok = v => Number.isFinite(v); if (p.shape !== 'circle') return [`${n}：sunken 只能用在 shape: "circle"`];
  if (!ok(q.innerRadius) || q.innerRadius < 1 || q.innerRadius >= p.radius) err.push(`${n}：sunken.innerRadius 要在 1 m 以上、小於 radius`);
  if (!(ok(q.depth) && q.depth > 0 && q.depth <= 10)) err.push(`${n}：sunken.depth 要大於 0、不超過 10 m`);
  if (!Number.isInteger(q.steps) || q.steps < 1) err.push(`${n}：sunken.steps 要是正整數`); if (err.length) return err;
  if (q.depth / q.steps > .25 + 1e-9) err.push(`${n}：sunken 每階 ${+(q.depth / q.steps).toFixed(3)} m，不能高於 0.25 m，steps 至少 ${Math.ceil(q.depth / .25 - 1e-9)}`);
  if ((p.radius - q.innerRadius) / q.steps < .35 - 1e-9) err.push(`${n}：sunken 每圈只有 ${((p.radius - q.innerRadius) / q.steps).toFixed(2)} m 寬，至少要 0.35 m`);
  if (q.stepMaterial != null && typeof q.stepMaterial !== 'string') err.push(`${n}：sunken.stepMaterial 要是材質代號`); if (p.water) err.push(`${n}：sunken 廣場不能同時有 water`); if (!err.length) err.push(...arcErrors(p, n)); return err;
}
export const corners = r => [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
const area = P => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
function half(P, a, b, sign) { // 保留邊 a→b 左側（sign = 1）或右側（-1）
  const d = p => sign * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])), out = [];
  P.forEach((p, i) => { const q = P[(i + 1) % P.length], u = d(p), v = d(q); if (u >= 0) out.push(p); if ((u > 0 && v < 0) || (u < 0 && v > 0)) { const t = u / (u - v); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } }); return out;
}
// 凸多邊形們扣掉凸多邊形 Q，剩下的仍是凸多邊形
export function carve(polys, Q) {
  return polys.flatMap(P => {
    const out = [], whole = P;
    for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], o = half(P, a, b, -1); if (o.length > 2 && Math.abs(area(o)) > 1e-6) out.push(o); P = half(P, a, b, 1); if (P.length < 3 || Math.abs(area(P)) < 1e-6) return [whole]; } // 沒有交集：原樣保留，不切碎
    return out;
  });
}
export function footRect(b) { const a = (b.rotation || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), [w, d] = b.size; return rect(b.position, [w * c + d * s, w * s + d * c]); }

export function groundPlan(L) {
  const S = L.street, [sx] = S.centre, hz = S.zone / 2, inset = L.perimeter ? Math.max(.5, hz - L.perimeter.x) : .5;
  const zone = rect(S.centre, [S.zone, S.length]), strip = rect(S.centre, [S.road + 2 * S.sidewalk, S.length]), shapes = (L.plazas || []).map(plazaShape), plazas = shapes.filter((s, i) => L.plazas[i].wall !== false).map(s => s.box), terrace = L.terrace ? rect(L.terrace.centre, L.terrace.size) : null;
  const raised = [...raisedList(L), ...deckList(L)].map(boxOf);
  let rest = [...L.buildings.filter(b => b.wall !== false).map(b => grow(footRect(b), inset + 1)), ...raised.map(r => grow(r, inset + 3))].filter(f => !holds(zone, f));
  // 每座廣場往外留 3 m 草地，並把緊鄰的建築一起圈進來
  const areas = plazas.map(p => { let r = grow(p, inset + 3), more = true; while (more) { more = false; rest = rest.filter(f => { if (!hits(grow(r, 4), f)) return true; if (!holds(r, f)) { r = join(r, f); more = true; } return false; }); } return r; });
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) if (hits(rest[i], rest[j])) { rest[i] = join(rest[i], rest[j]); rest.splice(j, 1); i = -1; break; }
  const regions = [zone, ...areas, ...(plazas.length || raised.length ? rest : [])];
  // wall: false 的廣場只鋪地面，不影響圍牆：自己加上 margin（預設 3 m）草地，扣掉鎮內已有的地面
  const outside = []; shapes.forEach((s, i) => { if (L.plazas[i].wall === false) outside.push(...minus(grow(s.box, L.plazas[i].margin ?? 3), [...regions, ...(terrace ? [terrace] : []), ...outside])); });
  // 用所有邊線切格，找出聯集的外框
  const cuts = (a, b) => [...regions, ...outside, ...(terrace ? [terrace] : [])].flatMap(r => [r[a], r[b]]).sort((p, q) => p - q).filter((v, i, A) => !i || v - A[i - 1] > EPS), xs = cuts('x0', 'x1'), zs = cuts('z0', 'z1');
  const kind = (i, j) => { if (i < 0 || j < 0 || i >= xs.length - 1 || j >= zs.length - 1) return ''; const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; return terrace && inRect(terrace, x, z) ? 'T' : regions.some(r => inRect(r, x, z)) ? 'G' : outside.some(r => inRect(r, x, z)) ? 'O' : ''; };
  const raw = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const k = kind(i, j); if (!k) continue;
    for (const [axis, side, ni, nj] of [['z', -1, i - 1, j], ['z', 1, i + 1, j], ['x', -1, i, j - 1], ['x', 1, i, j + 1]]) {
      const near = kind(ni, nj); if (near && !(k === 'G' && near === 'O')) continue; if (k === 'T' && !(axis === 'x' && side === 1)) continue; // 平台其他三面有欄杆
      raw.push({ axis, side, k, at: axis === 'z' ? (side < 0 ? xs[i] : xs[i + 1]) : (side < 0 ? zs[j] : zs[j + 1]), a: axis === 'z' ? zs[j] : xs[i], b: axis === 'z' ? zs[j + 1] : xs[i + 1] });
    }
  }
  raw.sort((p, q) => (p.axis + p.side + p.k).localeCompare(q.axis + q.side + q.k) || p.at - q.at || p.a - q.a);
  const edges = []; for (const e of raw) { const l = edges.at(-1); if (l && l.axis === e.axis && l.side === e.side && l.k === e.k && Math.abs(l.at - e.at) < EPS && Math.abs(l.b - e.a) < EPS) l.b = e.b; else edges.push({ ...e }); }
  // 內凹轉角兩段牆要各自延伸才會接上
  const solid = (x, z) => (terrace && inRect(terrace, x, z)) || regions.some(r => inRect(r, x, z)), q = .01;
  for (const e of edges) for (const [end, dir] of [['a', -1], ['b', 1]]) { if (e.k === 'O') { e['x' + end] = 0; continue; } const t = e[end] + dir * q, out = e.at + e.side * q; e['x' + end] = (e.axis === 'z' ? solid(out, t) : solid(t, out)) ? inset + .45 : 0; }
  const gate = !!L.perimeter && L.perimeter.gate !== false && edges.some(e => e.k === 'G' && e.axis === 'x' && e.side === 1 && Math.abs(e.at - zone.z1) < EPS && e.a <= zone.x0 + EPS && e.b >= zone.x1 - EPS);
  // 圍牆開口：同一側有好幾段牆時，取最外面、而且放得下整個開口的那段
  const SIDE = { south: ['x', 1], north: ['x', -1], east: ['z', 1], west: ['z', -1] }, openings = (L.perimeter?.openings || []).map(o => {
    const [axis, side] = SIDE[o.side] || [], lo = o.at - o.width / 2, hi = o.at + o.width / 2, all = edges.filter(e => e.k === 'G' && e.axis === axis && e.side === side), edge = all.filter(e => lo >= e.a + 1 && hi <= e.b - 1).sort((p, q) => side * (q.at - p.at))[0];
    return { ...o, lo, hi, all, edge, open: edge ? minus({ x0: lo, x1: hi, z0: 0, z1: 1 }, outside.filter(r => axis === 'x' ? edge.at + side * .05 > r.z0 && edge.at + side * .05 < r.z1 : edge.at + side * .05 > r.x0 && edge.at + side * .05 < r.x1).map(r => ({ x0: axis === 'x' ? r.x0 : r.z0, x1: axis === 'x' ? r.x1 : r.z1, z0: -1, z1: 2 }))).map(r => [r.x0, r.x1]) : [] }; // open：外面沒有地面的部分
  });
  return { inset, zone, strip, shapes, terrace, regions, outside, openings, edges, gate, bounds: [...regions, ...outside, ...(terrace ? [terrace] : [])].reduce(join) };
}

// 圍牆開口與 wall: false 的檢查（其他檢查都過了才會跑）
export function wallErrors(L) {
  const err = [], P = L.perimeter, G = groundPlan(L), NAME = { south: '南', north: '北', east: '東', west: '西' }, n = v => +v.toFixed(2);
  G.openings.forEach((o, i) => {
    const m = `perimeter.openings 第 ${i + 1} 個（${NAME[o.side]}側 ${o.at}，寬 ${o.width}）`;
    if (!o.edge) { err.push(`${m}：這一側沒有放得下的牆，兩端至少要離牆角 1 m。現有的牆段：${o.all.map(e => `${n(e.a)}～${n(e.b)}`).join('、') || '無'}`); return; }
    if (G.gate && o.side === 'south' && Math.abs(o.edge.at - G.zone.z1) < EPS) err.push(`${m}：和內建城門在同一面牆，請加上 perimeter.gate: false`);
    if (o.open.reduce((s, r) => s + r[1] - r[0], 0) > o.width - 1) err.push(`${m}：外面沒有地面，請用 wall: false 的廣場接上`);
    if (G.openings.some((q, j) => j < i && q.edge === o.edge && q.lo < o.hi + 1 && q.hi > o.lo - 1)) err.push(`${m}：和前面的開口太近，中間至少留 1 m 的牆`);
  });
  for (const r of [...raisedList(L), ...deckList(L)]) if (!holds(G.zone, boxOf(r)) && G.shapes.some((s, i) => L.plazas[i].wall === false && hits(s.box, boxOf(r)))) err.push('platforms、stairs、ramps 不能放在 wall: false 的廣場上');
  for (const b of L.buildings) if (b.wall === false) { const f = footRect(b); if (minus(f, [...G.regions, ...G.outside, ...(G.terrace ? [G.terrace] : [])]).length) err.push(`建築 ${b.id}：標了 wall: false，但佔地有一部分沒有地面，請用 wall: false 的廣場墊滿`); }
  return err;
}
