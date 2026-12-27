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
  const [x, z] = p.centre, R = p.radius; return { bowl: p.sunken ? bowlShape(p) : null, circle: true, x, z, r: R, box: rect(p.centre, [2 * R, 2 * R]), poly: Array.from({ length: 64 }, (_, i) => [x + R * Math.cos(i * Math.PI / 32), z + R * Math.sin(i * Math.PI / 32)]), has: (a, b) => Math.hypot(a - x, b - z) < R };
}
// 下沉圓形：最外圈與地面齊平，往內每圈低一階，中心是平台。at(離圓心距離) 回傳高度（≤ 0）；cut[k] 是第 k 階立面的半徑
export function bowlShape(p) {
  const { innerRadius: r, depth, steps } = p.sunken, R = p.radius, tread = (R - r) / steps, h = depth / steps;
  return { x: p.centre[0], z: p.centre[1], R, r, depth, steps, h, tread, cut: Array.from({ length: steps }, (_, k) => k === steps - 1 ? r : R - (k + 1) * tread), at: d => d >= R ? 0 : -h * (d < r ? steps : Math.min(steps - 1, Math.floor((R - d) / tread + 1e-9))) };
}
export function bowlErrors(p, n) {
  const q = p.sunken, err = [], ok = v => Number.isFinite(v); if (p.shape !== 'circle') return [`${n}：sunken 只能用在 shape: "circle"`];
  if (!ok(q.innerRadius) || q.innerRadius < 1 || q.innerRadius >= p.radius) err.push(`${n}：sunken.innerRadius 要在 1 m 以上、小於 radius`);
  if (!(ok(q.depth) && q.depth > 0 && q.depth <= 10)) err.push(`${n}：sunken.depth 要大於 0、不超過 10 m`);
  if (!Number.isInteger(q.steps) || q.steps < 1) err.push(`${n}：sunken.steps 要是正整數`); if (err.length) return err;
  if (q.depth / q.steps > .25 + 1e-9) err.push(`${n}：sunken 每階 ${+(q.depth / q.steps).toFixed(3)} m，不能高於 0.25 m，steps 至少 ${Math.ceil(q.depth / .25 - 1e-9)}`);
  if ((p.radius - q.innerRadius) / q.steps < .35 - 1e-9) err.push(`${n}：sunken 每圈只有 ${((p.radius - q.innerRadius) / q.steps).toFixed(2)} m 寬，至少要 0.35 m`);
  if (q.stepMaterial != null && typeof q.stepMaterial !== 'string') err.push(`${n}：sunken.stepMaterial 要是材質代號`); if (p.water) err.push(`${n}：sunken 廣場不能同時有 water`); return err;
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
  const zone = rect(S.centre, [S.zone, S.length]), strip = rect(S.centre, [S.road + 2 * S.sidewalk, S.length]), shapes = (L.plazas || []).map(plazaShape), plazas = shapes.map(s => s.box), terrace = L.terrace ? rect(L.terrace.centre, L.terrace.size) : null;
  const raised = [...raisedList(L), ...deckList(L)].map(boxOf);
  let rest = [...L.buildings.map(b => grow(footRect(b), inset + 1)), ...raised.map(r => grow(r, inset + 3))].filter(f => !holds(zone, f));
  // 每座廣場往外留 3 m 草地，並把緊鄰的建築一起圈進來
  const areas = plazas.map(p => { let r = grow(p, inset + 3), more = true; while (more) { more = false; rest = rest.filter(f => { if (!hits(grow(r, 4), f)) return true; if (!holds(r, f)) { r = join(r, f); more = true; } return false; }); } return r; });
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) if (hits(rest[i], rest[j])) { rest[i] = join(rest[i], rest[j]); rest.splice(j, 1); i = -1; break; }
  const regions = [zone, ...areas, ...(plazas.length || raised.length ? rest : [])];
  // 用所有邊線切格，找出聯集的外框
  const cuts = (a, b) => [...regions, ...(terrace ? [terrace] : [])].flatMap(r => [r[a], r[b]]).sort((p, q) => p - q).filter((v, i, A) => !i || v - A[i - 1] > EPS), xs = cuts('x0', 'x1'), zs = cuts('z0', 'z1');
  const kind = (i, j) => { if (i < 0 || j < 0 || i >= xs.length - 1 || j >= zs.length - 1) return ''; const x = (xs[i] + xs[i + 1]) / 2, z = (zs[j] + zs[j + 1]) / 2; return terrace && inRect(terrace, x, z) ? 'T' : regions.some(r => inRect(r, x, z)) ? 'G' : ''; };
  const raw = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const k = kind(i, j); if (!k) continue;
    for (const [axis, side, ni, nj] of [['z', -1, i - 1, j], ['z', 1, i + 1, j], ['x', -1, i, j - 1], ['x', 1, i, j + 1]]) {
      if (kind(ni, nj)) continue; if (k === 'T' && !(axis === 'x' && side === 1)) continue; // 平台其他三面有欄杆
      raw.push({ axis, side, k, at: axis === 'z' ? (side < 0 ? xs[i] : xs[i + 1]) : (side < 0 ? zs[j] : zs[j + 1]), a: axis === 'z' ? zs[j] : xs[i], b: axis === 'z' ? zs[j + 1] : xs[i + 1] });
    }
  }
  raw.sort((p, q) => (p.axis + p.side + p.k).localeCompare(q.axis + q.side + q.k) || p.at - q.at || p.a - q.a);
  const edges = []; for (const e of raw) { const l = edges.at(-1); if (l && l.axis === e.axis && l.side === e.side && l.k === e.k && Math.abs(l.at - e.at) < EPS && Math.abs(l.b - e.a) < EPS) l.b = e.b; else edges.push({ ...e }); }
  // 內凹轉角兩段牆要各自延伸才會接上
  const solid = (x, z) => (terrace && inRect(terrace, x, z)) || regions.some(r => inRect(r, x, z)), q = .01;
  for (const e of edges) for (const [end, dir] of [['a', -1], ['b', 1]]) { const t = e[end] + dir * q, out = e.at + e.side * q; e['x' + end] = (e.axis === 'z' ? solid(out, t) : solid(t, out)) ? inset + .45 : 0; }
  const gate = !!L.perimeter && edges.some(e => e.k === 'G' && e.axis === 'x' && e.side === 1 && Math.abs(e.at - zone.z1) < EPS && e.a <= zone.x0 + EPS && e.b >= zone.x1 - EPS);
  return { inset, zone, strip, shapes, terrace, regions, edges, gate, bounds: [...regions, ...(terrace ? [terrace] : [])].reduce(join) };
}
