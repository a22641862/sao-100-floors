// 傢俱 v2 的小物模型（?style=sample&furniture=v2，見 style.js）。只有網址要求時才會下載這個檔與模型。
// 模型裡一個節點是一件的一種材質：<件>__<材質>[__tint]。讀進來後由 Batch.mesh 併入整棟的合併網格，不多佔 draw call。
import * as THREE from '../vendor/three.module.min.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

const FILE = 'shop-goods-v2.glb', BOOST = 1.3; // 頂點顏色存成 1/1.3，才放得下比 1 亮的邊
const NEED = [...[0, 1, 2].flatMap(t => [0, 1, 2, 3, 4].map(c => `flask-${t}-${c}`)), 'book-0', 'book-1', 'book-2', 'cloth-a', 'cloth-b', 'cloth-roll', 'jar', 'counter-back'];
// 玻璃感：不透明，靠貼圖畫的液體與高光，加上低粗糙度與較強的環境反射
const LOOK = { glass: { envMapIntensity: 2.4 }, matte: {}, glaze: { envMapIntensity: 1.4 } };

// 讀一個 glTF，攤成 { items, mats }；prefix 是材質代號的開頭。材質不認得或沒有貼圖都會丟出原因
async function read(file, prefix, look) {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL(`../assets/goods/${file}`, import.meta.url).href), items = {}, mats = {}, v = new THREE.Vector3(); g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => {
    if (!o.isMesh) return; const [name, mat, tint] = o.name.split('__'), a = o.geometry.attributes, N = a.position.count, s = { p: new Float32Array(N * 3), n: new Float32Array(N * 3), u: new Float32Array(N * 2), c: new Float32Array(N * 3), i: o.geometry.index.array, code: `${prefix}-${mat}`, tint: !!tint }, nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    if (!look[mat]) throw new Error(`${o.name}：沒有材質 ${mat}`); mats[s.code] ||= new THREE.MeshStandardMaterial({ vertexColors: true, map: o.material.map, roughness: o.material.roughness, metalness: o.material.metalness, ...look[mat] });
    for (let i = 0; i < N; i++) { v.fromBufferAttribute(a.position, i).applyMatrix4(o.matrixWorld).toArray(s.p, i * 3); v.fromBufferAttribute(a.normal, i).applyMatrix3(nm).normalize().toArray(s.n, i * 3); s.u[i * 2] = a.uv.getX(i); s.u[i * 2 + 1] = a.uv.getY(i); for (let k = 0; k < 3; k++) s.c[i * 3 + k] = a.color.getComponent(i, k) * BOOST; }
    (items[name] ||= []).push(s);
  });
  for (const m of Object.values(mats)) if (!m.map) throw new Error(`${file} 沒有貼圖`); else m.map.anisotropy = 8;
  return { items, mats, put: (b, name, x, y, z, { ry = 0, s = 1, tint } = {}) => { for (const q of items[name]) b.mesh(q.code, q, x, y, z, ry, Array.isArray(s) ? s : [s, s, s], q.tint ? tint : undefined); } };
}
// 道具店小物 v2，回傳 { file, pieces, mats, put }；檔案讀不到、少件或材質不對都會丟出原因，由 style.js 退回 v1
export async function loadGoods() {
  const { items, mats, put } = await read(FILE, 'gv', LOOK), miss = NEED.filter(n => !items[n]); if (miss.length) throw new Error(`${FILE} 缺少 ${miss.join('、')}`);
  return { file: FILE, pieces: NEED.length, mats, put };
}
// 室內密度增量的模型（density-*.glb，每間一個檔，共用外部圖集 density-atlas.jpg）。回傳 { file, names, mats, put }；讀不到就丟出原因，由 style.js 只退回那一間的增量
export async function loadDense(file) { const { items, mats, put } = await read(file, 'dn', { matte: {}, glaze: { envMapIntensity: 1.5 } }); return { file, names: new Set(Object.keys(items)), mats, put }; }
