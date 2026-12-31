// glTF／GLB 地標。資料可以先填，模型檔之後再補：缺檔時放同尺寸的佔位方塊並回報。
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

const rad = d => (d || 0) * Math.PI / 180;
export const modelItems = L => [
  ...L.buildings.filter(b => b.model).map(b => ({ label: `建築 ${b.id}`, d: b, yaw: rad(b.rotation), size: b.size, height: b.height, solid: 'footprint' })),
  ...(L.props || []).filter(p => p.model).map((p, i) => ({ label: `街道物件 model#${i + 1}（${p.model.src}）`, d: p, yaw: rad(p.yaw), size: p.size || [1, 1], height: p.height || 1, solid: p.size ? 'footprint' : 'none' }))
];

// 任意節點 → 繞 Y 軸旋轉的碰撞方塊（忽略傾斜）
function nodeBox(o) {
  const pts = [], v = new THREE.Vector3(); let yaw = null;
  o.traverse(m => { if (!m.isMesh) return; const a = m.geometry.attributes.position; if (yaw === null) { const e = m.matrixWorld.elements; yaw = Math.atan2(-e[2], e[0]); } for (let i = 0; i < a.count; i++) pts.push(v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld).toArray()); });
  if (!pts.length) return null; const c = Math.cos(yaw), s = Math.sin(yaw), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const [x, y, z] of pts) [x * c - z * s, y, x * s + z * c].forEach((q, i) => { lo[i] = Math.min(lo[i], q); hi[i] = Math.max(hi[i], q); });
  const mx = (lo[0] + hi[0]) / 2, mz = (lo[2] + hi[2]) / 2; return { x: mx * c + mz * s, z: -mx * s + mz * c, hx: (hi[0] - lo[0]) / 2, hz: (hi[2] - lo[2]) / 2, yaw, y0: lo[1], y1: hi[1] };
}

// 模型底部（最低 0.15 m）接觸地面的點，世界座標 [x, z]
function contact(root) {
  const pts = [], v = new THREE.Vector3(); let low = Infinity; root.updateMatrixWorld(true);
  root.traverse(m => { if (!m.isMesh || /^COL_/i.test(m.name)) return; const a = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); low = Math.min(low, v.y); pts.push(v.toArray()); } });
  return pts.filter(p => p[1] < low + .15).map(p => [p[0], p[2]]);
}
const rim = (d, yaw, size) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const x = a * size[0] / 2, z = b * size[1] / 2, c = Math.cos(yaw), s = Math.sin(yaw); return [d.position[0] + x * c + z * s, d.position[1] - x * s + z * c]; });

// swap：載入後先處理一次的函式（樹冠受光樣板換葉材質用），平常是 null
// prepare：載入前改模型網址（木質版本開關用，見 trunk.js），平常是 null
export async function loadModels(L, W, base, progress = () => {}, swap = null, prepare = null) {
  const items = modelItems(L), missing = [], notes = []; if (!items.length) return { missing, notes };
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map(), full = src => new URL(src, base).href, alt = prepare && await prepare(items.map(it => full(it.d.model.src)), u => loader.loadAsync(u)); let done = 0;
  const read = u => alt?.ready.has(u) ? Promise.resolve(alt.ready.get(u)) : loader.loadAsync(u);
  const get = src => { const u = alt ? alt.map(full(src)) : full(src); if (!cache.has(u)) cache.set(u, swap ? read(u).then(g => swap(g, u)) : read(u)); return cache.get(u); };
  await Promise.all(items.map(async it => {
    const { d, yaw, size, height } = it, m = d.model, [x, z] = d.position, stand = it.solid === 'footprint' && d.id, root = new THREE.Group(); let y = stand ? W.footAt(d) : W.propAt(d); const settle = pts => { if (!W.field || stand) return; y = W.restAt(d, pts); root.position.y = y; root.updateMatrixWorld(true); }; root.name = it.label; root.position.set(x, y, z); root.rotation.y = yaw; W.group.add(root);
    let mode = m.collision || it.solid; const foot = () => W.colliders.add({ x, z, hx: size[0] / 2, hz: size[1] / 2, yaw, y0: y, y1: y + height });
    try {
      const o = (await get(m.src)).scene.clone(true), s = m.scale ?? 1, [ox, oy, oz] = m.offset || [0, 0, 0];
      o.scale.multiplyScalar(s); o.position.add(new THREE.Vector3(ox, oy, oz)); const spin = new THREE.Group(); spin.rotation.y = rad(m.yaw); spin.add(o); root.add(spin); root.updateMatrixWorld(true);
      const cols = []; o.traverse(n => { if (/^COL_/i.test(n.name)) cols.push(n); if (n.isMesh) { n.castShadow = m.shadow !== false; n.receiveShadow = true; for (const q of [].concat(n.material)) if (q.map) q.map.anisotropy = 8; } });
      if (W.field && !stand) settle(contact(root)); // 高度場的斜坡上：取底部範圍的最低點，下側才不會懸空
      const boxes = cols.map(nodeBox).filter(Boolean); cols.forEach(n => n.removeFromParent());
      if (mode === 'nodes') { if (boxes.length) boxes.forEach(b => W.colliders.add(b)); else { notes.push(`${it.label}：模型裡沒有 COL_ 開頭的節點，先改用整塊佔地碰撞`); mode = 'footprint'; } }
      root.rotation.y = 0; root.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(root), got = [bb.max.x - bb.min.x, bb.max.z - bb.min.z, bb.max.y - bb.min.y]; root.rotation.y = yaw; root.updateMatrixWorld(true);
      if (d.size && d.height) { const want = [...size, height]; if (got.some((g, i) => Math.abs(g - want[i]) > Math.max(.5, want[i] * .2))) notes.push(`${it.label}：模型實際 ${got.map(g => g.toFixed(1)).join(' × ')} m（寬 × 深 × 高），資料寫 ${want.join(' × ')}`); }
    } catch (e) {
      console.warn(it.label, e); missing.push(`${it.label}：${m.src}`); if (mode === 'nodes') mode = 'footprint';
      settle(rim(d, yaw, size)); const g = new THREE.BoxGeometry(size[0], height, size[1]), p = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8fa3a0, roughness: 1, transparent: true, opacity: .55 })); p.position.y = height / 2; p.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), new THREE.LineBasicMaterial({ color: 0xe9b75c }))); root.add(p);
    }
    if (mode === 'footprint') foot(); progress(++done, items.length);
  }));
  return { missing, notes };
}

// ?debug=1：把所有碰撞方塊畫成線框
export function debugColliders(W) {
  const g = new THREE.Group(), e = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), a = new THREE.LineBasicMaterial({ color: 0xff5a3c }), b = new THREE.LineBasicMaterial({ color: 0x3cc8ff });
  const o = new THREE.EdgesGeometry(new THREE.CylinderGeometry(.5, .5, 1, 28), 5);
  for (const c of W.colliders.list) { const l = new THREE.LineSegments(c.circle ? o : e, W.doors.some(d => d.col === c) ? b : a); l.position.set(c.x, (c.y0 + c.y1) / 2, c.z); l.scale.set(c.circle ? c.r * 2 : c.hx * 2, c.y1 - c.y0, c.circle ? c.r * 2 : c.hz * 2); l.rotation.y = c.yaw; g.add(l); } return g;
}
