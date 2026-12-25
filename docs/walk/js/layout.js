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
export function validate(L) {
  const err = [], ids = new Set(), num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
  if (L.unit !== 'metre') err.push('unit 必須是 "metre"');
  if (!L.spawn || !num(L.spawn.position, 2)) err.push('缺 spawn.position [x, z]');
  for (const b of L.buildings || []) {
    const n = `建築 ${b.id || '(無 id)'}`;
    if (!b.id || ids.has(b.id)) err.push(`${n}：id 缺少或重複`); ids.add(b.id);
    if (!num(b.position, 2)) err.push(`${n}：position 要是 [x, z]`);
    if (!num(b.size, 2)) err.push(`${n}：size 要是 [寬, 深]`);
    if (!(b.storeys >= 1)) err.push(`${n}：storeys 至少 1`);
    if (!(b.storeyHeight >= 3)) err.push(`${n}：storeyHeight 至少 3 m`);
    for (const k of ['ground', 'upper', 'roof', 'frame']) if (!b.materials || !b.materials[k]) err.push(`${n}：缺 materials.${k}`);
    if (b.enterable && !(L.furnitureSets || {})[b.furniture]) err.push(`${n}：找不到傢俱組 ${b.furniture}`);
    if (b.enterable && !b.door) err.push(`${n}：可進入的建築要有 door`);
  }
  if (err.length) return err;
  const F = L.buildings.map(footprint);
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) if (overlaps(F[i], F[j])) err.push(`建築 ${L.buildings[i].id} 與 ${L.buildings[j].id} 重疊`);
  return err;
}
