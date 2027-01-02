// 森林地被候選（W-02-FOREST）。只有 ?ground=forest（或只換地表的 ?ground=forest-paint）而且 layout 的高度場寫了 cover 才會下載這個檔。
// 技術移植自 meadow.js（gfx2）：固定種子散佈、近遠分帶的 InstancedMesh、逐叢縮小收尾、土路柔邊、CPU 與著色器共用同一份雜訊與控制圖。
// 這裡沒有任何場景的座標：路、水面、樹根、坡度都從 layout 讀，參數全部寫在高度場的 cover，缺一項就報錯、退回場景原本的地表。
// 純外觀：不改高度、水位、路徑與碰撞，不投影。擺位全部是編排，沒有正典出處。
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './textures.js';
import { raisedList, raisedAt } from './height.js';
import { sound } from './gfx.js';
import { SUN } from './sky.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, val = value => ({ value }), F = n => Number.isInteger(n) ? n + '.' : String(n);
const NOISE = 256, REACH = 4, PX = 6; // REACH：控制圖記錄離路緣 ±4 m 內的距離；PX：控制圖每公尺幾格
export const KEY = 'field-forest'; // 這個候選所有著色器的識別字都以它開頭，guard.js 靠它認出編譯失敗

// ---- 參數格式：'#' 顏色、0 數字、n 是 n 個數字的陣列、'*' 鍵名自訂 ----
const LAYER = { density: 0, grass: 0, root: 0, shore: 0, verge: 0, base: 0, reach: 2, slope: 0, full: 0, end: 0, cell: 0, size: 2, height: 2 }, BLADE = { blades: 0, rows: 0, spread: 0, width: 0, bend: 0, sway: 0, tip: 0 };
const SPEC = {
  colors: { deep: '#', base: '#', light: '#', tip: '#', floor: '#', humus: '#', litter: '#', bank: '#', moss: '#', soil: '#', clay: '#', rim: '#', wet: '#', mud: '#', fern: '#', leafA: '#', leafB: '#', stone: '#', shallow: '#', deepWater: '#' },
  path: { ragged: 3, clear: 0, soft: 0 }, patch: { scale: 0, range: 2, least: 0 }, slope: { range: 2, keep: 0, paint: 2 }, wet: { rise: 0, reach: 0, shore: 2 }, roots: { '*': { clear: 0, litter: 0, dark: 0 } },
  detail: 0, wind: { amplitude: 0, frequency: 0, direction: 0, wave: 0, ink: 3 },
  layers: { near: { ...LAYER, ...BLADE }, far: { ...LAYER, ...BLADE }, fern: { ...LAYER, sway: 0 }, leaf: LAYER, stone: LAYER },
  water: { edge: 2, ragged: 2, depth: 2, opacity: 2 }
};
function check(v, s, at, err) {
  if (s === '#') { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) err.push(`${at} 格式要是 #rrggbb`); return; }
  if (s === 0) { if (!Number.isFinite(v)) err.push(`${at} 要是數字`); return; }
  if (typeof s === 'number') { if (!Array.isArray(v) || v.length !== s || !v.every(Number.isFinite)) err.push(`${at} 要是 ${s} 個數字`); return; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) { err.push(`${at} 要是物件`); return; }
  for (const k of Object.keys(v)) if (!s['*'] && !Object.hasOwn(s, k)) err.push(`${at}.${k} 不認得`);
  for (const k of s['*'] ? Object.keys(v) : Object.keys(s)) if (!Object.hasOwn(v, k)) err.push(`${at}.${k} 沒有填`); else check(v[k], s['*'] || s[k], `${at}.${k}`, err);
}
export function coverErrors(C) {
  const err = []; check(C, SPEC, 'cover', err); if (err.length) return err; const up = (v, at) => { if (!(v[1] > v[0])) err.push(`${at}：第二個數字要比第一個大`); };
  up(C.patch.range, 'cover.patch.range'); up(C.slope.range, 'cover.slope.range'); up(C.slope.paint, 'cover.slope.paint'); up(C.wet.shore, 'cover.wet.shore'); up(C.water.edge, 'cover.water.edge'); up(C.water.depth, 'cover.water.depth');
  for (const [k, v] of [['patch.scale', C.patch.scale], ['path.soft', C.path.soft], ['wet.rise', C.wet.rise], ['wet.reach', C.wet.reach], ['wind.wave', C.wind.wave]]) if (!(v > 0)) err.push(`cover.${k} 要大於 0`);
  for (const [k, l] of Object.entries(C.layers)) { up(l.reach, `cover.layers.${k}.reach`); if (!(l.density > 0 && l.density <= 30)) err.push(`cover.layers.${k}.density 要在 0～30（每平方公尺）`); if (!(l.end > l.full && l.cell >= 4)) err.push(`cover.layers.${k}：end 要大於 full，cell 至少 4`); }
  return err;
}

// 四個互不相關、可無縫重複的低頻雜訊，平均 .5、標準差 .16。CPU 與著色器讀同一份，草的邊界才會和地表的邊界一致
function makeNoise() {
  const n = NOISE, d = new Uint8Array(n * n * 4);
  for (let k = 0; k < 4; k++) {
    const H = new Float32Array(n * n); let amp = 1;
    for (const c of [4, 8, 16, 32]) {
      const G = Float32Array.from({ length: c * c }, rng(5200 + k * 64 + c));
      for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const u = x / n * c, v = y / n * c, a = Math.floor(u), b = Math.floor(v), s = step(0, 1, u - a), t = step(0, 1, v - b), A = (a + 1) % c, B = ((b + 1) % c) * c, q = b * c; H[i] += amp * ((G[q + a] * (1 - s) + G[q + A] * s) * (1 - t) + (G[B + a] * (1 - s) + G[B + A] * s) * t); }
      amp *= .5;
    }
    let m = 0, v = 0; for (const h of H) m += h; m /= H.length; for (const h of H) v += (h - m) ** 2; v = Math.sqrt(v / H.length); H.forEach((h, i) => { d[i * 4 + k] = Math.round(255 * clamp(.5 + (h - m) / v * .16)); });
  }
  const t = texture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const at = (x, y, k) => { x = x * n - .5; y = y * n - .5; const i = Math.floor(x), j = Math.floor(y), s = x - i, v = y - j, g = (a, b) => d[(((b % n + n) % n) * n + (a % n + n) % n) * 4 + k] / 255; return (g(i, j) * (1 - s) + g(i + 1, j) * s) * (1 - v) + (g(i, j + 1) * (1 - s) + g(i + 1, j + 1) * s) * v; };
  return { t, at };
}
const texture = (d, w, h, format = THREE.RGBAFormat) => { const t = new THREE.DataTexture(d, w, h, format); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };

// ---- 遮罩：地表控制圖與散佈共用同一組函式 ----
function makeMask(L, T, C, N) {
  const segs = []; for (const f of T.d.features || []) if (f.type === 'path' && f.tint) for (let i = 1; i < f.points.length; i++) { const [ax, az] = f.points[i - 1], dx = f.points[i][0] - ax, dz = f.points[i][1] - az; segs.push([ax, az, dx, dz, dx * dx + dz * dz, f.width / 2]); }
  if (!segs.length) throw new Error('高度場沒有土路（有 tint 的 path）');
  const road = (x, z) => { let d = Infinity; for (const [a, b, dx, dz, l, w] of segs) { const t = clamp(((x - a) * dx + (z - b) * dz) / l); d = Math.min(d, Math.hypot(x - a - dx * t, z - b - dz * t) - w); } return d; }; // 離路緣多遠，路面內是負的
  const turn = (x, z, c, s) => [c * x + s * z, c * z - s * x], [r0, r1] = C.path.ragged, noise = (q, m, k) => N(q[0] / m, q[1] / m, k);
  const edge = (x, z, s) => s + (noise(turn(x, z, .42, .91), 4.7, 3) - .5) * r0 + (noise(turn(x, z, .83, .56), 1.3, 3) - .5) * r1; // 和著色器同一條帶鋸齒的邊界
  // 樹根、灌木、石頭：clear 內不長草，litter 內是落葉圈，dark 是根部壓暗多少
  const rules = Object.entries(C.roots), bins = new Map(), key = (x, z) => Math.floor(x / 8) * 4096 + Math.floor(z / 8);
  for (const p of L.props || []) { const r = rules.find(([k]) => p.model?.src?.includes(k))?.[1]; if (!r) continue; const k = p.model.scale || 1, [x, z] = p.position, e = { x, z, clear: r.clear * k, litter: r.litter * k, dark: r.dark }; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = key(x + i * 8, z + j * 8); if (!bins.has(q)) bins.set(q, []); bins.get(q).push(e); } }
  const roots = (x, z) => { let litter = 0, dark = 0, gap = Infinity; for (const e of bins.get(key(x, z)) || []) { const d = Math.hypot(x - e.x, z - e.z); gap = Math.min(gap, d - e.clear); if (e.litter > e.clear) litter = Math.max(litter, 1 - step(e.clear, e.litter, d)); dark = Math.max(dark, e.dark * (1 - step(e.clear * .5, e.clear * 1.9, d))); } return { litter, dark, gap }; };
  // 水：離實際水線多遠。水域是矩形、水線不是，所以取高度場低於水位的格點
  const pools = (T.d.waters || []).map(w => { const x0 = w.centre[0] - w.size[0] / 2, z0 = w.centre[1] - w.size[1] / 2, pts = []; for (let x = x0; x <= x0 + w.size[0]; x += .5) for (let z = z0; z <= z0 + w.size[1]; z += .5) if (T.height(x, z) <= w.level) pts.push([x, z]); const R = C.wet.reach + 1; return { level: w.level, pts, box: [x0 - R, z0 - R, x0 + w.size[0] + R, z0 + w.size[1] + R] }; });
  const water = (x, z, h) => { let wet = 0, far = Infinity, depth = -Infinity; for (const p of pools) { if (x < p.box[0] || z < p.box[1] || x > p.box[2] || z > p.box[3]) continue; let d = Infinity; for (const [a, b] of p.pts) d = Math.min(d, (x - a) ** 2 + (z - b) ** 2); d = Math.sqrt(d); if (d < .75) depth = Math.max(depth, p.level - h); far = Math.min(far, d); wet = Math.max(wet, (1 - step(0, C.wet.rise, h - p.level)) * (1 - step(C.wet.reach * .4, C.wet.reach, d))); } return { wet, far, depth }; };
  const K = C.patch, S = C.slope;
  // 草的覆蓋率：斑塊 × 坡度 × 路緣 × 樹根 × 濕度
  const grass = (x, z, deg, s, r, w) => (K.least + (1 - K.least) * step(...K.range, .6 * N(x / K.scale, z / K.scale, 1) + .4 * N(z / K.scale / 2.7, x / K.scale / 2.7, 2))) * (1 - (1 - S.keep) * step(...S.range, deg)) * step(0, C.path.soft, s) * (1 - .85 * r.litter) * (1 - step(.25, .7, w.wet));
  return { road, edge, roots, water, grass, pools };
}

// 地表混色。回傳底色；P 世界位置、steep 坡度（度）。陡坡的色塊連高度一起看，才不會沿坡面拉成直條。草叢根部呼叫同一個函式，所以草和腳下的地面同色
const PAINT = `
uniform sampler2D cMap,cNoise,cDark;uniform vec4 cBox;uniform vec3 cRag;uniform vec2 cBank2;uniform vec3 cDeep,cBase,cLight,cFloor,cHumus,cLitter,cBank,cMoss,cSoil,cClay,cRim,cWet,cMud;
vec2 cTurn(vec2 p,float c,float s){return vec2(c*p.x+s*p.y,c*p.y-s*p.x);}
vec3 cGround(vec3 P,float steep){vec2 p=P.xz,up=P.y*vec2(.8,-.6),at=(p-cBox.xy)/(cBox.zw-cBox.xy);vec4 t=texture2D(cMap,at),a=texture2D(cNoise,p/43.),b=texture2D(cNoise,cTurn(p,.83,.56)/13.),c=texture2D(cNoise,cTurn(p,.42,.91)/4.7),f=texture2D(cNoise,cTurn(p,.83,.56)/1.3);
float big=a.r*.5+b.g*.5,mid=b.r*.4+c.g*.6,e=(t.r-.5)*${F(REACH * 2)}+(c.a-.5)*cRag.x+(f.a-.5)*cRag.y;
vec3 g=mix(cDeep,cBase,smoothstep(.36,.52,big));g=mix(g,cLight,.8*smoothstep(.49,.62,mid*.6+big*.4));
vec3 o=mix(mix(cFloor,cHumus,smoothstep(.4,.6,c.b*.55+f.r*.45)),g,smoothstep(.22,.62,t.g+(c.r-.5)*.5+(f.g-.5)*.4));
vec4 u=texture2D(cNoise,cTurn(p+up,.42,.91)/5.3),v=texture2D(cNoise,cTurn(p-up,.83,.56)/4.3);o=mix(o,mix(cBank,mix(cMoss,cBase,.6*smoothstep(.45,.6,u.b)),smoothstep(.4,.54,u.g*.5+v.r*.5+(f.b-.5)*.25)),smoothstep(cBank2.x,cBank2.y,steep+(c.r-.5)*14.));
o=mix(o,cLitter*mix(.78,1.16,smoothstep(.42,.58,f.r)),.85*smoothstep(.25,.75,t.a*1.15+(f.b-.5)*.7)*step(.02,t.a));
vec3 s=mix(cClay,cSoil,smoothstep(.4,.58,b.b*.4+c.r*.6))*mix(.93,1.05,smoothstep(.42,.58,f.r));s=mix(s,cRim,.7*smoothstep(-.8,.1,e));o=mix(s,o,smoothstep(-cRag.z,cRag.z,e));
float w=t.b*(1.+(c.a-.5)*1.3+(f.g-.5)*.7);o=mix(o,cWet,.9*smoothstep(.12,.5,w));return mix(o,cMud,smoothstep(.5,.85,w))*(1.-texture2D(cDark,at).r);}
`;
const AT = { V: [['#include <common>', '\nvarying vec3 vCoverAt;varying float vCoverTilt;'], ['#include <begin_vertex>', '\nvCoverAt=(modelMatrix*vec4(transformed,1.)).xyz;vCoverTilt=degrees(acos(clamp(objectNormal.y,-1.,1.)));']],
  F: [['#include <common>', PAINT + 'varying vec3 vCoverAt;varying float vCoverTilt;uniform vec2 cDetail;'],
    ['#include <map_fragment>', `
{float cD=distance(cameraPosition,vCoverAt),cT=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722))/cDetail.x;
diffuseColor.rgb=cGround(vCoverAt,vCoverTilt)*mix(1.,cT,cDetail.y*(1.-.7*smoothstep(5.,30.,cD)));}`]] };
// 草與小物的頂點：依離鏡頭的距離逐叢縮小（各有自己的消失距離，沒有切換線）→ 風 → 受光改用腳下地面的法線 → 顏色。h＝離根部的高度 0～1
const HEAD = '\nuniform vec4 cWind,cLayer;uniform vec3 cSun,cInk,cTip;uniform vec2 cDir;uniform float cWave;attribute vec2 cRank,cTilt;';
const GROW = grass => `
{vec3 cR=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;float h=clamp(position.y,0.,1.),cD=distance(cameraPosition.xz,cR.xz),cK=clamp((cLayer.y-cD)/(cLayer.y-cLayer.x),0.,1.);
transformed*=smoothstep(0.,.18,cK*1.18-cRank.x);
float cW=cWind.x*cWind.z,cG=.5+.5*sin(dot(cR.xz,cDir)*cWave-cW+(texture2D(cNoise,cR.xz/41.).r-.5)*6.),cL=cWind.y*cLayer.z*(.25+cG*cG+.16*sin(cW*3.1+cRank.y*6.2832)),cH=pow(h,1.6)*cL;
if(cLayer.z>0.)transformed+=inverse(mat3(modelMatrix)*mat3(instanceMatrix))*vec3(cDir.x*cH,-.5*abs(cL)*cH,cDir.y*cH);
vNormal=normalize(normalMatrix*normalize(vec3(-cTilt.x,1.,-cTilt.y)+${grass ? '.25' : '.6'}*(mat3(instanceMatrix)*normal)*vec3(1.,0.,1.)));
float cB=pow(max(dot(normalize(cR-cameraPosition),cSun),0.),3.);
${grass ? 'vec3 cc=cGround(cR,degrees(atan(length(cTilt))));vColor.rgb=mix(cc*cInk.x,mix(cc,cTip,cLayer.w)*vColor.rgb,smoothstep(0.,.85,h))*(1.+h*(cInk.y*cG+cInk.z*cB));' : 'vColor.rgb*=1.+h*cInk.z*cB;'}}`;
const UPRIGHT = [['#include <normal_fragment_begin>', '\nnormal=normalize(vNormal);nonPerturbedNormal=normal;']]; // 不隨正反面翻轉：葉片的受光和腳下地面一致
// 水面：深淺決定顏色與透明度，水緣往內退一段不規則的距離，露出底下的濕泥。只往內退，所以不會有懸空的水
const WATER_V = [['#include <common>', '\nattribute float cDeepAt;varying float vCoverDeep;varying vec2 vCoverXZ;'], ['#include <begin_vertex>', '\nvCoverDeep=cDeepAt;vCoverXZ=(modelMatrix*vec4(transformed,1.)).xz;']];
const WATER_F = [['#include <common>', '\nuniform sampler2D cNoise;uniform vec4 cShore,cPool;uniform vec3 cShallow,cDeepWater;varying float vCoverDeep;varying vec2 vCoverXZ;'],
  ['#include <color_fragment>', '\n{float n=(texture2D(cNoise,vCoverXZ/3.7).r-.5)*cShore.z+(texture2D(cNoise,vCoverXZ.yx/1.1).g-.5)*cShore.w,d=vCoverDeep+n,k=smoothstep(cPool.x,cPool.y,d+(texture2D(cNoise,vCoverXZ/7.).b-.5)*.1);diffuseColor.rgb=mix(cShallow,cDeepWater,k);diffuseColor.a=mix(cPool.z,cPool.w,k)*smoothstep(cShore.x,cShore.y,d)*smoothstep(0.,.03,vCoverDeep);}']];

// ---- 幾何（都以根部為原點；草與蕨 y 0～1，由每叢的縮放決定實際高度）----
const build = () => ({ p: [], n: [], i: [] });
const done = g => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); o.setIndex(g.i); return o; };
const put = (g, p, n) => { const l = Math.hypot(...n); g.p.push(...p); g.n.push(n[0] / l, n[1] / l, n[2] / l); return g.p.length / 3 - 1; };
function tuft({ blades, spread, width, rows, bend }, seed) { // 一叢向外彎的細葉，最後一節收成尖
  const g = build(), r = rng(seed);
  for (let i = 0; i < blades; i++) {
    const a = (i + r() * .7) / blades * 6.283, d = spread * Math.sqrt(r()), x = Math.cos(a) * d, z = Math.sin(a) * d, b = a + (r() - .5) * 1.4, dx = Math.cos(b), dz = Math.sin(b), h = .5 + .5 * r(), w = width * (.75 + .5 * r()), q = bend * (.5 + r()), n = [dx * .3, 1, dz * .3]; let last = null;
    for (let k = 0; k <= rows; k++) { const t = k / rows, c = [x + dx * q * t * t, h * t, z + dz * q * t * t], e = w * (1 - t * .45); if (k === rows) g.i.push(last[0], last[1], put(g, c, n)); else { const o = [put(g, [c[0] - dz * e, c[1], c[2] + dx * e], n), put(g, [c[0] + dz * e, c[1], c[2] - dx * e], n)]; if (last) g.i.push(last[0], last[1], o[0], last[1], o[1], o[0]); last = o; } }
  }
  return done(g);
}
function fern() { // 七片拱形羽葉，每片左右各六枚小葉
  const g = build(), r = rng(61);
  for (let i = 0; i < 7; i++) {
    const a = i * .898 + r() * .3, dx = Math.cos(a), dz = Math.sin(a), l = .75 + .3 * r(), top = .7 + .3 * r(), at = t => [dx * l * t * .62, top * Math.sin(Math.PI * (.08 + .6 * t)) - .17, dz * l * t * .62], n = [dx * .4, 1, dz * .4];
    for (let k = 0; k < 6; k++) { const t = .14 + k * .14, o = at(t), q = at(t + .13), m = at(Math.min(1, t + .16)), w = .17 * Math.sin(Math.PI * (.25 + .7 * t)) + .02; for (const s of [-1, 1]) g.i.push(put(g, o, n), put(g, q, n), put(g, [m[0] - dz * w * s, m[1] - .04, m[2] + dx * w * s], [dx * .4 - dz * s * .4, 1, dz * .4 + dx * s * .4])); }
  }
  return done(g);
}
function leaf() { const g = build(), q = [[-.5, .02, 0], [0, .1, .26], [.5, .05, 0], [0, .1, -.26], [0, 0, 0]].map(p => put(g, p, [p[0] * .5, 1, p[2] * .9])); g.i.push(q[0], q[1], q[4], q[1], q[2], q[4], q[2], q[3], q[4], q[3], q[0], q[4]); return done(g); } // 沿中脈微摺的落葉
function stone(seed) { // 壓扁的低面數石塊，逐面法線
  const s = new THREE.IcosahedronGeometry(1, 0), a = s.attributes.position, r = rng(seed), K = new Map(), g = build(), pts = [];
  for (let i = 0; i < a.count; i++) { const k = [a.getX(i), a.getY(i), a.getZ(i)].map(v => v.toFixed(3)).join(); if (!K.has(k)) K.set(k, .78 + .44 * r()); const q = K.get(k); pts.push([a.getX(i) * q, a.getY(i) * q * .62 + .25, a.getZ(i) * q * .8]); }
  for (let i = 0; i < pts.length; i += 3) { const [A, B, D] = pts.slice(i, i + 3), u = B.map((v, k) => v - A[k]), v = D.map((v, k) => v - A[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; g.i.push(put(g, A, n), put(g, B, n), put(g, D, n)); } s.dispose(); return done(g);
}

// L 場景、T 高度場（terrain.js）、mat 地表原本的材質、pool 原本的水材質、bare＝只換地表（不鋪地被、不換水面）、anchors 檢查插入點（guard.js）
export function makeCover({ L, T, mat, pool, group, mobile, bare, fault, anchors }) {
  const C = T.d.cover, bad = coverErrors(C); if (bad.length) throw new Error(bad.slice(0, 4).join('；'));
  const root = new THREE.Group(), chunks = [], geos = [], mats = [], texs = [], hidden = [], info = { layers: {}, total: 0, chunks: 0, drawn: 0, calls: 0, water: 0 }; root.name = '森林地被（編排）';
  const dispose = () => { root.removeFromParent(); for (const o of hidden) o.visible = true; hidden.length = 0; for (const { m } of chunks) { m.geometry.dispose(); m.dispose(); } for (const l of [geos, mats, texs]) { for (const o of l) o.dispose(); l.length = 0; } chunks.length = 0; };
  try {
    const noise = makeNoise(), N = noise.at, M = makeMask(L, T, C, N), B = T.box; texs.push(noise.t);
    // 整叢貼地：斜面取叢半徑 r 內的平均坡，再看外圍離地多少。坡腳、坡頂的折線處貼不平就縮小，縮到 .35 倍仍不行就不種。回傳 [縮放, 坡向 x, 坡向 z, 往下沉多少]
    const H = (x, z) => T.height(clamp(x, B.x0, B.x1), clamp(z, B.z0, B.z1)), seat = (x, z, y, r) => {
      for (const k of [1, .6, .35]) { const q = r * k, gx = (H(x + q, z) - H(x - q, z)) / (2 * q), gz = (H(x, z + q) - H(x, z - q)) / (2 * q); let up = 0, down = 0; for (let i = 0; i < 24; i++) { const a = i * Math.PI / 6, e = i < 12 ? q : q * .5, dx = Math.cos(a) * e, dz = Math.sin(a) * e, d = y + gx * dx + gz * dz - H(x + dx, z + dz); up = Math.max(up, d); down = Math.max(down, -d); } if (up < .04 && down < .1) return [k, gx, gz, up]; } return null;
    }, mean = (x, z) => { return Math.atan(Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2) * 180 / Math.PI; }; // mean：和畫面頂點法線同一種算法的坡度
    // 地表控制圖：R 離路緣的距離、G 草的覆蓋率、B 濕度、A 落葉圈；另一張單色的是樹根、灌木、石頭腳邊壓暗多少
    const w = Math.round((B.x1 - B.x0) * PX), h = Math.round((B.z1 - B.z0) * PX), d = new Uint8Array(w * h * 4), k = new Uint8Array(w * h);
    for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q += 4) { const x = B.x0 + (i + .5) / PX, z = B.z0 + (j + .5) / PX, s = M.road(x, z), r = M.roots(x, z), y = T.height(x, z), e = M.water(x, z, y); d[q] = Math.round(255 * clamp(s / (2 * REACH) + .5)); d[q + 1] = Math.round(255 * clamp(M.grass(x, z, mean(x, z), s, r, e))); d[q + 2] = Math.round(255 * e.wet); d[q + 3] = Math.round(255 * r.litter); k[q / 4] = Math.round(255 * r.dark); }
    const map = texture(d, w, h), dark = texture(k, w, h, THREE.RedFormat); texs.push(map, dark);
    const col = k => val(new THREE.Color(C.colors[k])), paint = { cMap: val(map), cDark: val(dark), cNoise: val(noise.t), cBox: val(new THREE.Vector4(B.x0, B.z0, B.x1, B.z1)), cRag: val(new THREE.Vector3(...C.path.ragged)), cBank2: val(new THREE.Vector2(...C.slope.paint)), cDeep: col('deep'), cBase: col('base'), cLight: col('light'), cFloor: col('floor'), cHumus: col('humus'), cLitter: col('litter'), cBank: col('bank'), cMoss: col('moss'), cSoil: col('soil'), cClay: col('clay'), cRim: col('rim'), cWet: col('wet'), cMud: col('mud') };
    const shade = (m, key, V, P, U) => { sound(V, P); m.onBeforeCompile = s => { Object.assign(s.uniforms, U); for (const [k, t] of V) s.vertexShader = s.vertexShader.replace(k, () => k + t); for (const [k, t] of P) s.fragmentShader = s.fragmentShader.replace(k, () => k + t); }; m.customProgramCacheKey = () => `${KEY}-${key}`; m.coverMap = map; m.coverDark = dark; m.coverNoise = noise.t; return m; }, broke = k => fault === `forest-${k}-compile` ? '\n#error ground.fault\n' : ''; // coverMap 等三個屬性：釋放場景時跟著材質一起釋放
    const detail = val(new THREE.Vector2(.2, C.detail)), P = [...AT.F]; anchors(P); if (fault === 'forest-hook') P.push(['#include <forest_fault>', '']); P[1] = [P[1][0], P[1][1] + broke('ground')];
    const skin = shade(mat.clone(), 'ground', AT.V, P, { ...paint, cDetail: detail });
    const wind = val(new THREE.Vector4(0, C.wind.amplitude, C.wind.frequency, 0)), a = C.wind.direction * Math.PI / 180, blow = { cWind: wind, cSun: val(SUN), cDir: val(new THREE.Vector2(Math.cos(a), Math.sin(a))), cWave: val(6.2832 / C.wind.wave), cInk: val(new THREE.Vector3(...C.wind.ink)), cTip: col('tip') };

    if (!bare) {
      if (fault === 'forest-grass') throw new Error('測試：草生成失敗');
      // 鋪之前先核對：散佈用的高度要和畫面上的三角形一致（離樹根、路面都無關，隨機抽 400 點）
      const mesh = (x, z) => { const u = (x - T.x0) / T.cell, v = (z - T.z0) / T.cell, i = Math.min(T.nx - 1, Math.floor(u)), j = Math.min(T.nz - 1, Math.floor(v)), W = T.nx + 1, k = j * W + i, s = u - i, t = v - j, [o, p, q] = s + t <= 1 ? [T.H[k], T.H[k + 1], T.H[k + W]] : [T.H[k + W + 1], T.H[k + W], T.H[k + 1]]; return s + t <= 1 ? o + s * (p - o) + t * (q - o) : o + (1 - s) * (p - o) + (1 - t) * (q - o); }, t0 = rng(88);
      for (let i = 0; i < 400; i++) { const x = B.x0 + t0() * (B.x1 - B.x0), z = B.z0 + t0() * (B.z1 - B.z0), off = Math.abs(T.height(x, z) - mesh(x, z)); if (!(off < .005)) throw new Error(`散佈取樣和地面差 ${off.toFixed(3)} m（[${x.toFixed(1)}, ${z.toFixed(1)}]）`); }
      const raised = raisedList(L), half = mobile ? .5 : 1, one = new THREE.Color(1, 1, 1), tint = new THREE.Color();
      const material = (l, kind) => {
        const grass = kind === 'grass', m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }); m.name = `森林 ${kind}`; mats.push(m);
        return shade(m, grass ? 'grass' : 'decor', [['#include <common>', (grass ? PAINT : '\nuniform sampler2D cNoise;') + HEAD], ['#include <begin_vertex>', GROW(grass) + broke(grass ? 'grass' : 'decor')]], UPRIGHT, { ...paint, ...blow, cLayer: val(new THREE.Vector4(l.full, l.end, l.sway || 0, l.tip || 0)) });
      };
      // items：[x, y, z, 轉角, 寬, 高, 色, 坡向 x, 坡向 z]。矩陣含切變，根部貼著所在三角形的斜面，葉片仍然直立。依格子分塊，塊內順序打亂，名次決定誰先隨距離消失
      const plant = (name, items, geo, m, l) => {
        const cells = new Map(), r = rng(701); geos.push(geo); for (const t of items) { const k = `${Math.floor(t[0] / l.cell)},${Math.floor(t[2] / l.cell)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); }
        for (const q of cells.values()) {
          for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
          const g = new THREE.BufferGeometry(); for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v); g.setIndex(geo.index);
          const n = q.length, rank = new Float32Array(n * 2), lean = new Float32Array(n * 2), o = new THREE.InstancedMesh(g, m, n), A = o.instanceMatrix.array, K = new Float32Array(n * 3), lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9), v = new THREE.Vector3();
          q.forEach(([x, y, z, yaw, wide, tall, c, gx, gz], i) => { const s = Math.sin(yaw) * wide, e = Math.cos(yaw) * wide; A.set([e, e * gx - s * gz, -s, 0, 0, tall, 0, 0, s, s * gx + e * gz, e, 0, x, y, z, 1], i * 16); K.set([c.r, c.g, c.b], i * 3); rank[i * 2] = (i + .5) / n; rank[i * 2 + 1] = r(); lean.set([gx, gz], i * 2); lo.min(v.set(x, y, z)); hi.max(v.set(x, y + tall, z)); });
          g.setAttribute('cRank', new THREE.InstancedBufferAttribute(rank, 2)); g.setAttribute('cTilt', new THREE.InstancedBufferAttribute(lean, 2)); o.instanceColor = new THREE.InstancedBufferAttribute(K, 3); o.name = name; o.castShadow = false; o.receiveShadow = true;
          o.boundingBox = new THREE.Box3(lo.clone().addScalar(-1), hi.clone().addScalar(1)); o.boundingSphere = o.boundingBox.getBoundingSphere(new THREE.Sphere()); root.add(o); chunks.push({ m: o, n, c: o.boundingSphere.center, R: Math.hypot(hi.x - lo.x, hi.z - lo.z) / 2, l });
        }
        info.layers[name] = items.length; info.total += items.length;
      };
      const pickOf = ([a, b], t) => a + (b - a) * t, green = new THREE.Color(C.colors.fern), [dryA, dryB] = [new THREE.Color(C.colors.leafA), new THREE.Color(C.colors.leafB)], grey = new THREE.Color(C.colors.stone);
      const KIND = { near: ['grass', l => tuft(l, 41)], far: ['grass', l => tuft(l, 42)], fern: ['fern', fern], leaf: ['leaf', leaf], stone: ['stone', () => stone(5)] };
      Object.entries(C.layers).forEach(([name, l], at) => {
        const [kind, shape] = KIND[name], r = rng(310 + at), g = 1 / Math.sqrt(l.density * half), items = [], low = kind === 'grass';
        for (let z0 = B.z0 + 1; z0 < B.z1 - 1; z0 += g) for (let x0 = B.x0 + 1; x0 < B.x1 - 1; x0 += g) {
          const x = x0 + r() * g, z = z0 + r() * g, pick = r(), u = r(), v = r(), t = r(), s = M.road(x, z); if (s > l.reach[1] || x > B.x1 - 1 || z > B.z1 - 1) continue;
          const e = M.edge(x, z, s); if (e < C.path.clear) continue; const q = M.roots(x, z); if (q.gap < (kind === 'fern' ? .12 : 0)) continue; // 路面與樹幹、灌木、石頭裡面不長
          const deg = mean(x, z); if (deg > l.slope) continue; const y = T.height(x, z), wet = M.water(x, z, y); if (wet.depth > (kind === 'stone' ? .12 : -.03)) continue; if (raised.length && raisedAt(raised, x, z) != null) continue;
          const shore = 1 - step(...C.wet.shore, wet.far), verge = 1 - step(.2, 1.4, e), p = (l.grass * M.grass(x, z, deg, e, q, wet) + l.root * q.litter + l.shore * shore + l.verge * verge + l.base) * (1 - step(...l.reach, s)); if (pick > p) continue;
          const tall = low ? clamp((N(x / 11, z / 11, 2) - .25) * 1.5 + (u - .5) * .5) * (.55 + .45 * step(0, 1.6, e)) : kind === 'stone' ? u * u : u, wide = pickOf(l.size, kind === 'stone' ? tall : v), fit = seat(x, z, y, wide * (low ? l.spread + l.width : .5)); if (!fit) continue; const [k, gx, gz, sink] = fit, size = wide * k;
          tint.copy(low ? one : kind === 'fern' ? green : kind === 'stone' ? grey : dryA).lerp(dryB, kind === 'leaf' ? t : 0).multiplyScalar(low ? .9 + .2 * t : .82 + .36 * v); items.push([x, y - sink + (kind === 'leaf' ? .012 : 0), z, t * 43.98 % 6.2832, size, kind === 'grass' || kind === 'fern' ? pickOf(l.height, tall) : size, tint.clone(), gx, gz]);
        }
        plant(name, items, shape(l), material(l, kind), l);
      });
      info.chunks = chunks.length;
      // 水面：和原本同一個水位、同一個範圍，只是切細並記下每點水深。廣場也有水池時不換（原本的水是合併成一個網格，藏不掉其中一塊）
      if (pool && !(L.plazas || []).some(p => p.water)) for (const s of T.d.waters || []) {
        const n = [Math.ceil(s.size[0] * 4), Math.ceil(s.size[1] * 4)], g = new THREE.PlaneGeometry(...s.size, ...n).rotateX(-Math.PI / 2).translate(s.centre[0], s.level, s.centre[1]), p = g.attributes.position, uv = g.attributes.uv, deep = new Float32Array(p.count); for (let i = 0; i < p.count; i++) { deep[i] = s.level - T.height(p.getX(i), p.getZ(i)); uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3); } g.setAttribute('cDeepAt', new THREE.BufferAttribute(deep, 1)); geos.push(g);
        const m = pool.clone(), Q = C.water; m.vertexColors = false; m.color.set(0xffffff); mats.push(m); shade(m, 'water', WATER_V, [WATER_F[0], [WATER_F[1][0], WATER_F[1][1] + broke('water')]], { cNoise: val(noise.t), cShore: val(new THREE.Vector4(...Q.edge, ...Q.ragged)), cPool: val(new THREE.Vector4(...Q.depth, ...Q.opacity)), cShallow: col('shallow'), cDeepWater: col('deepWater') });
        const o = new THREE.Mesh(g, m); o.name = '森林水面'; o.receiveShadow = true; root.add(o); info.water++;
      }
    }
    group.add(root);
    return {
      info, skin, mean: detail.value, dispose,
      attach() { if (info.water) group.traverse(o => { if (o.isMesh && o.material === pool) { o.visible = false; hidden.push(o); } }); }, // 場景蓋好後才有原本的水面；退回時會再打開
      tick(t) { wind.value.x = t; },
      // 每次畫之前：塊離鏡頭越遠，畫的叢越少（名次排後面的先不畫；著色器裡它們早已縮到 0，所以看不到切換）
      update(cam) { let n = 0, k = 0; for (const { m, n: all, c, R, l } of chunks) { const q = clamp((l.end - Math.max(0, Math.hypot(cam.position.x - c.x, cam.position.z - c.z) - R)) / (l.end - l.full)) * 1.18; m.count = Math.ceil(all * Math.min(1, q)); m.visible = m.count > 0; if (m.visible) { n += m.count; k++; } } info.drawn = n; info.calls = k; }
    };
  } catch (e) { dispose(); throw e; }
}
