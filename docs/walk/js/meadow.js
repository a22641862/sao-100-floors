// 實體草原、地表手繪混色、散佈小物（gfx2）。只有 ?gfx=zelda 才會下載這個檔，參數全部在 gfx.js 的 GFX.zelda。
// 沒有任何外部資產：雜訊與地表控制圖是瀏覽器即時算的，草、花、石、矮草本的幾何是程式生成。純外觀：不加碰撞、不改高度、不投影。
// 散佈位置（草、花、石、矮草本）全部是編排，沒有正典出處。
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './textures.js';
import { groundPlan, rect } from './ground.js';
import { GFX, WIND, sound } from './gfx.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, val = value => ({ value }), F = n => Number.isInteger(n) ? n + '.' : String(n);
const NOISE = 256, REACH = 4; // REACH：控制圖記錄離土路邊緣 ±4 m 內的距離

// 四個互不相關、可無縫重複的低頻雜訊，平均 .5、標準差 .16。CPU 與著色器讀同一份，草的邊界才會和地表的邊界一致
function makeNoise() {
  const n = NOISE, d = new Uint8Array(n * n * 4);
  for (let k = 0; k < 4; k++) {
    const H = new Float32Array(n * n); let amp = 1; for (const c of [4, 8, 16, 32]) { const G = Float32Array.from({ length: c * c }, rng(9100 + k * 64 + c)); for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++, i++) { const u = x / n * c, v = y / n * c, a = Math.floor(u), b = Math.floor(v), s = step(0, 1, u - a), t = step(0, 1, v - b), A = (a + 1) % c, B = ((b + 1) % c) * c, q = b * c; H[i] += amp * ((G[q + a] * (1 - s) + G[q + A] * s) * (1 - t) + (G[B + a] * (1 - s) + G[B + A] * s) * t); } amp *= .5; }
    let m = 0, v = 0; for (const h of H) m += h; m /= H.length; for (const h of H) v += (h - m) ** 2; v = Math.sqrt(v / H.length); H.forEach((h, i) => { d[i * 4 + k] = Math.round(255 * clamp(.5 + (h - m) / v * .16)); });
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  const at = (x, y, k) => { x = x * n - .5; y = y * n - .5; const i = Math.floor(x), j = Math.floor(y), s = x - i, v = y - j, g = (a, b) => d[(((b % n + n) % n) * n + (a % n + n) % n) * 4 + k] / 255; return (g(i, j) * (1 - s) + g(i + 1, j) * s) * (1 - v) + (g(i, j + 1) * (1 - s) + g(i + 1, j + 1) * s) * v; };
  return { t, at };
}

// 地表混色：大尺度色塊（67 m、23 m 兩張轉過角度的圖打散重複）＋中尺度筆觸（7.3 m）＋近景（1.9 m）；土路與草地共用同一個函式，所以交界沒有接縫
const PAINT = `
uniform sampler2D zMap,zNoise;uniform vec4 zBox;uniform vec3 zRag;uniform vec2 zFar;uniform vec3 zDeep,zBase,zLight,zDry,zTip,zSoil,zClay,zRim;
vec2 zTurn(vec2 p,float c,float s){return vec2(c*p.x+s*p.y,c*p.y-s*p.x);}
vec3 zGround(vec2 p,float D){vec4 t=texture2D(zMap,(p-zBox.xy)/(zBox.zw-zBox.xy)),a=texture2D(zNoise,p/67.),b=texture2D(zNoise,zTurn(p,.83,.56)/23.),c=texture2D(zNoise,zTurn(p,.42,.91)/7.3),f=texture2D(zNoise,zTurn(p,.83,.56)/1.9);
float big=a.r*.55+b.g*.45,mid=b.r*.45+c.g*.55,e=(t.r-.5)*${F(REACH * 2)}+(c.a-.5)*zRag.x+(f.a-.5)*zRag.y;
vec3 g=mix(zDeep,zBase,smoothstep(.36,.5,big));g=mix(g,zLight,.85*smoothstep(.5,.6,mid*.6+big*.4));g=mix(g,zDry,.55*smoothstep(.57,.68,a.b*.5+c.b*.5));
float open=max(1.-t.g,smoothstep(zFar.x,zFar.y,D));g=mix(g*.84,mix(g,zTip,.3),open);
vec3 s=mix(zClay,zSoil,smoothstep(.4,.58,b.b*.4+c.r*.6));s*=mix(.93,1.05,smoothstep(.42,.58,f.r));
s=mix(s,zRim,.7*smoothstep(-.9,.1,e));return mix(s,g,smoothstep(-zRag.z,zRag.z,e));}
`;
const GROUND = [['#include <common>', PAINT + 'uniform vec2 zEdge;uniform vec2 zDetail;'],
  ['#include <map_fragment>', `
{float zD=distance(cameraPosition,vGfxAt),zT=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722))/zDetail.x;
diffuseColor.rgb=mix(diffuseColor.rgb,zGround(vGfxAt.xz,zD)*mix(1.,zT,zDetail.y*(1.-.85*smoothstep(4.,28.,zD))),1.-smoothstep(zEdge.y,zEdge.x,vGfxAt.x));}`]];

// 草與小物的頂點：距離收尾（每叢有自己的消失距離，先縮小再不畫，沒有切換線）→ 風 → 顏色。h＝離地高度 0～1，根部 0
const GROW = paint => `
{vec3 zR=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;float h=clamp(position.y,0.,1.),zD=distance(cameraPosition.xz,zR.xz),zK=clamp((zLayer.y-zD)/(zLayer.y-zLayer.x),0.,1.);
transformed*=smoothstep(0.,.18,zK*1.18-gRank.x);
float zW=slWind.x*slWind.z,zE=texture2D(zNoise,(zR.xz-zDir*slWind.x*1.6)/88.).g,zG=.5+.5*sin(dot(zR.xz,zDir)*zWave.x-zW+(texture2D(zNoise,zR.xz/41.).r-.5)*zWave.y);zG=zG*zG*smoothstep(.25,.65,zE);
float zL=slWind.y*zLayer.z*(.18+zG+.16*sin(zW*3.1+gRank.y*6.2832+dot(zR.xz,vec2(.9,.7)))),zH=pow(h,1.6)*zL;
mat3 zM=mat3(modelMatrix)*mat3(instanceMatrix);transformed+=(transpose(zM)*vec3(zDir.x*zH,-.6*abs(zL)*zH,zDir.y*zH))/vec3(dot(zM[0],zM[0]),dot(zM[1],zM[1]),dot(zM[2],zM[2]));
float zB=pow(max(dot(normalize(zR-cameraPosition),zSun),0.),3.);
${paint}}`;
const SHADE = '\nuniform sampler2D gfxAO;uniform vec4 gfxBox;uniform vec2 gfxCap;', ROOT = '{vec2 q=zR.xz,e=min(q-gfxBox.xy,gfxBox.zw-q);zc*=1.-smoothstep(0.,gfxCap.y,min(e.x,e.y))*min(texture2D(gfxAO,(q-gfxBox.xy)/(gfxBox.zw-gfxBox.xy)).r,gfxCap.x);}'; // 樹根旁的草跟著貼圖 AO 變暗，和地面同一套
const BLADES = dark => `vec3 zc=zGround(zR.xz,0.);${dark ? ROOT : ''}vec3 zt=mix(zc,zTip,zLayer.w)*vColor.rgb;vColor.rgb=mix(zc*zInk.x,zt,smoothstep(0.,.85,h))*(1.+h*(zInk.y*zG+zInk.z*zB));`;
const BITS = 'vColor.rgb*=1.+h*(.5*zInk.y*zG+zInk.z*zB);';
const HEAD = '\nuniform vec4 slWind,zLayer;uniform vec3 zSun,zInk;uniform vec2 zDir,zWave;attribute vec2 gRank;';
const UPRIGHT = [['#include <normal_fragment_begin>', '\nnormal=normalize(vNormal);nonPerturbedNormal=normal;']]; // 不隨正反面翻轉：草葉的受光和腳下地面一致

// ---- 幾何（都以根部為原點，y 0～1，由每叢的縮放決定實際高度）----
const build = () => ({ p: [], n: [], c: [], i: [] });
const done = g => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); if (g.c.length) o.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3)); o.setIndex(g.i); return o; };
const put = (g, p, n, c) => { const l = Math.hypot(...n); g.p.push(...p); g.n.push(n[0] / l, n[1] / l, n[2] / l); if (c) g.c.push(c.r, c.g, c.b); return g.p.length / 3 - 1; };
// 一片向外彎的葉：rows＝節數（最後一節收成尖），法線以朝上為主
function blade(g, [x, z], a, { h, w, bend, rows, flat = .3, c }) {
  const dx = Math.cos(a), dz = Math.sin(a), at = t => [x + dx * bend * t * t, h * t, z + dz * bend * t * t], n = [dx * flat, 1, dz * flat]; let last = null;
  for (let r = 0; r <= rows; r++) { const t = r / rows, [px, py, pz] = at(t), k = w * (rows > 2 ? Math.sin(Math.PI * (.22 + .78 * t)) ** .8 : 1 - t * .45); if (r === rows) { const q = put(g, [px, py, pz], n, c); g.i.push(last[0], last[1], q); } else { const q = [put(g, [px - dz * k, py, pz + dx * k], n, c), put(g, [px + dz * k, py, pz - dx * k], n, c)]; if (last) g.i.push(last[0], last[1], q[0], last[1], q[1], q[0]); last = q; } }
}
function tuft({ blades, spread, width, rows }, seed) { const g = build(), r = rng(seed); for (let i = 0; i < blades; i++) { const a = (i + r() * .7) / blades * 6.283, d = spread * Math.sqrt(r()); blade(g, [Math.cos(a) * d, Math.sin(a) * d], a + (r() - .5), { h: .6 + .4 * r(), w: width * (.75 + .5 * r()), bend: .06 + .16 * r(), rows }); } return done(g); }
function flower(petal, heart) {
  const g = build(), stem = new THREE.Color('#5f8f38'), P = new THREE.Color(petal), P2 = P.clone().multiplyScalar(.82), H = new THREE.Color(heart), up = [.15, 1, 0], R = .085;
  blade(g, [0, 0], .3, { h: .97, w: .006, bend: .02, rows: 2, c: stem }); blade(g, [0, 0], 2.4, { h: .4, w: .016, bend: .09, rows: 2, c: stem }); blade(g, [0, 0], 5, { h: .3, w: .016, bend: .08, rows: 2, c: stem });
  const m = [.02, .97, 0]; for (let i = 0; i < 5; i++) { const a = i * 1.2566, q = (b, r, y, c) => put(g, [m[0] + Math.cos(b) * r, m[1] + y, m[2] + Math.sin(b) * r], up, c), o = q(a, .008, .004, P2), l = q(a - .46, R * .74, .03, P), t = q(a, R, .035, P), s = q(a + .46, R * .74, .03, P); g.i.push(o, t, l, o, s, t); }
  const k = put(g, [m[0], m[1] + .05, 0], up, H), ring = Array.from({ length: 5 }, (_, i) => put(g, [m[0] + Math.cos(i * 1.2566 + .6) * .02, m[1] + .025, Math.sin(i * 1.2566 + .6) * .02], up, H)); ring.forEach((q, i) => g.i.push(k, ring[(i + 1) % 5], q)); return done(g);
}
function rosette() { const g = build(), c = new THREE.Color('#ffffff'); for (let i = 0; i < 8; i++) blade(g, [0, 0], i * .785 + (i % 2) * .2, { h: i % 2 ? .95 : .6, w: .07, bend: i % 2 ? .17 : .27, rows: 3, flat: .55, c }); return done(g); }
function stone(seed) { // 壓扁的低面數石塊，逐面法線（手繪感的平塊面）
  const s = new THREE.IcosahedronGeometry(1, 0), a = s.attributes.position, r = rng(seed), K = new Map(), g = build(), pts = [], c = new THREE.Color('#ffffff');
  for (let i = 0; i < a.count; i++) { const k = [a.getX(i), a.getY(i), a.getZ(i)].map(v => v.toFixed(3)).join(); if (!K.has(k)) K.set(k, .78 + .44 * r()); const q = K.get(k); pts.push([a.getX(i) * q, a.getY(i) * q * .62 + .28, a.getZ(i) * q * .8]); }
  for (let i = 0; i < pts.length; i += 3) { const [A, B, C] = pts.slice(i, i + 3), u = B.map((v, k) => v - A[k]), v = C.map((v, k) => v - A[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; g.i.push(put(g, A, n, c), put(g, B, n, c), put(g, C, n, c)); } s.dispose(); return done(g);
}

// 回傳 { ground(mat)：地表要加的著色器與 uniform、grow(W)：種草與小物、update(cam)：每幀距離剔除、dispose、info }
export function makeMeadow(L, { env, sun, mobile, fault, ao }) {
  const Z = GFX.zelda, C = Z.colors, plan = groundPlan(L), shapes = plan.shapes, street = L.street.materials?.ground || 'grass';
  // 地表分類：和 world.js 鋪地的順序相同——先列的廣場蓋在上面，都不在就是街區草地
  const surface = (x, z) => { const i = shapes.findIndex(s => s.has(x, z)); return i < 0 ? street : L.plazas[i].material; };
  const paths = shapes.map((s, i) => [s.box, L.plazas[i]]).filter(([, p]) => p.material === Z.ground.dirt && p.wall === false).map(q => q[0]); if (!paths.length) throw new Error('場景裡沒有土路');
  const off = (r, x, z) => { const a = Math.max(r.x0 - x, x - r.x1), b = Math.max(r.z0 - z, z - r.z1); return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0); }, road = (x, z) => { let d = Infinity; for (const r of paths) d = Math.min(d, off(r, x, z)); return d; }; // 離土路多遠（公尺），路面內是負的
  const waters = [...(L.plazas || []).filter(p => p.water).map(p => rect(p.water.centre, p.water.size)), ...(L.terrain?.waters || []).map(w => rect(w.centre, w.size))], shore = (x, z) => { let d = Infinity; for (const r of waters) d = Math.min(d, off(r, x, z)); return d; };
  const far = Z.grass.far, box = paths.reduce((b, r) => ({ x0: Math.min(b.x0, r.x0), x1: Math.max(b.x1, r.x1), z0: Math.min(b.z0, r.z0), z1: Math.max(b.z1, r.z1) })), pad = far.corridor[1] + 2, B = { x0: box.x0 - pad, x1: Math.min(box.x1 + pad, Z.zone[0] + 2), z0: box.z0 - pad, z1: box.z1 + pad };
  const zone = x => 1 - step(Z.zone[1], Z.zone[0], x); // 村內 0、林緣 1：木柵欄外 8 m 內漸進
  if (fault === 'ground') throw new Error('地表：測試：地表貼圖生成失敗');
  const noise = makeNoise(), N = noise.at, turn = (x, z, c, s) => [c * x + s * z, c * z - s * x], [r0, r1, r2] = Z.ground.ragged;
  const edge = (x, z) => road(x, z) + (N(...turn(x, z, .42, .91).map(v => v / 7.3), 3) - .5) * r0 + (N(...turn(x, z, .83, .56).map(v => v / 1.9), 3) - .5) * r1; // 和著色器同一條帶鋸齒的邊界
  // 地表控制圖：R 離土路邊緣的距離、G 有沒有草（沒長草的地方地色直接用草尖色調，遠近才接得起來）
  const W0 = 1024, H0 = 512, d = new Uint8Array(W0 * H0 * 4); for (let j = 0, q = 0; j < H0; j++) for (let i = 0; i < W0; i++, q += 4) { const x = B.x0 + (i + .5) / W0 * (B.x1 - B.x0), z = B.z0 + (j + .5) / H0 * (B.z1 - B.z0), s = road(x, z); d[q] = Math.round(255 * clamp(s / (2 * REACH) + .5)); d[q + 1] = Math.round(255 * (1 - step(...far.corridor, s)) * zone(x)); d[q + 3] = 255; }
  const map = new THREE.DataTexture(d, W0, H0); map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter; map.generateMipmaps = true; map.anisotropy = 4; map.needsUpdate = true;
  const col = k => val(new THREE.Color(C[k])), paint = { zMap: val(map), zNoise: val(noise.t), zBox: val(new THREE.Vector4(B.x0, B.z0, B.x1, B.z1)), zRag: val(new THREE.Vector3(r0, r1, r2)), zFar: val(new THREE.Vector2(far.full * .8, far.end)), zDeep: col('deep'), zBase: col('base'), zLight: col('light'), zDry: col('dry'), zTip: col('tip'), zSoil: col('soil'), zClay: col('clay'), zRim: col('rim') };
  const root = new THREE.Group(), chunks = [], geos = [], mats = []; root.name = '草原（編排）';
  const info = { total: 0, near: 0, far: 0, decor: {}, chunks: 0, drawn: 0, calls: 0 };
  const G = Z.grass, a = G.direction * Math.PI / 180, blow = { ...WIND, zSun: val(sun), zDir: val(new THREE.Vector2(Math.cos(a), Math.sin(a))), zWave: val(new THREE.Vector2(6.2832 / G.wave, G.ragged)), zInk: val(new THREE.Vector3(...G.ink)) };

  function material(layer, grass) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: !grass, side: THREE.DoubleSide, envMap: env, envMapIntensity: GFX.ground.env }), U = { ...paint, ...blow, ...ao, zLayer: val(new THREE.Vector4(layer.full, layer.end, layer.sway / GFX.wind.amplitude, layer.tip || 0)) };
    m.name = grass ? '草' : '小物'; const V = [['#include <common>', (grass ? PAINT + (ao ? SHADE : '') : '\nuniform sampler2D zNoise;') + HEAD], ['#include <begin_vertex>', GROW(grass ? BLADES(ao) : BITS) + (fault === 'grass-compile' && grass ? '\n#error gfx.fault\n' : '')]];
    sound(fault === 'grass-hook' ? [...V, ['#include <grass_fault>']] : V, UPRIGHT); // 插入點對不上就丟錯，由 gfx.js 整階退回 aaa；不檢查的話會靜默少掉效果
    m.onBeforeCompile = s => { Object.assign(s.uniforms, U); for (const [k, t] of V) s.vertexShader = s.vertexShader.replace(k, () => k + t); for (const [k, t] of UPRIGHT) s.fragmentShader = s.fragmentShader.replace(k, () => k + t); };
    m.customProgramCacheKey = () => 'gfx-meadow-' + (grass ? 'grass' + (ao ? '-ao' : '') : 'decor'); mats.push(m); return m;
  }
  // items：[x, y, z, 轉角, 寬, 高, 色]。依格子分塊，每塊一個 InstancedMesh；塊內順序打亂，名次（rank）決定誰先隨距離消失
  function plant(name, items, geo, mat, layer) {
    const cells = new Map(), r = rng(501); for (const t of items) { const k = `${Math.floor(t[0] / layer.cell)},${Math.floor(t[2] / layer.cell)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(t); } geos.push(geo);
    for (const l of cells.values()) {
      for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; }
      const g = new THREE.BufferGeometry(); for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v); g.setIndex(geo.index); const n = l.length, rank = new Float32Array(n * 2), m = new THREE.InstancedMesh(g, mat, n), M = m.instanceMatrix.array, K = new Float32Array(n * 3); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
      l.forEach(([x, y, z, yaw, w, h, c], i) => { const s = Math.sin(yaw) * w, o = Math.cos(yaw) * w; M.set([o, 0, -s, 0, 0, h, 0, 0, s, 0, o, 0, x, y, z, 1], i * 16); K.set([c.r, c.g, c.b], i * 3); rank[i * 2] = (i + .5) / n; rank[i * 2 + 1] = r(); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y + h); });
      g.setAttribute('gRank', new THREE.InstancedBufferAttribute(rank, 2)); m.instanceColor = new THREE.InstancedBufferAttribute(K, 3); m.name = name; m.castShadow = false; m.receiveShadow = true;
      const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), R = Math.hypot(x1 - x0, z1 - z0) / 2; m.boundingSphere = new THREE.Sphere(c, Math.hypot(R, (y1 - y0) / 2) + 1); m.boundingBox = new THREE.Box3().setFromCenterAndSize(c, new THREE.Vector3(x1 - x0 + 2, y1 - y0 + 2, z1 - z0 + 2)); root.add(m); chunks.push({ m, n, c, R, layer });
    }
    return items.length;
  }

  return {
    info, root, glsl: GROUND,
    uniforms: mean => ({ ...paint, zEdge: val(new THREE.Vector2(...Z.zone)), zDetail: val(new THREE.Vector2(mean, Z.ground.detail)) }),
    grow(W) {
      if (fault === 'grass') throw new Error('測試：草生成失敗');
      // 樹幹、灌木、捕食植物腳邊不長，才不會從模型裡穿出來
      const KEEP = [[/broadleaf-tree/, .55], [/ancient-tree/, 1.9], [/thorn-shrub/, .5], [/nepenthes/, .35]], solid = (L.props || []).map(p => [...p.position, KEEP.find(([k]) => k.test(p.model?.src || ''))?.[1] || .8]), bins = new Map(), key = (i, j) => i * 4096 + j; for (const s of solid) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const k = key(Math.floor(s[0] / 4) + i, Math.floor(s[1] / 4) + j); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(s); }
      const clear = (x, z, m = 0) => !(bins.get(key(Math.floor(x / 4), Math.floor(z / 4))) || []).some(s => Math.hypot(s[0] - x, s[1] - z) < s[2] + m), steep = Math.tan(G.slope * Math.PI / 180), rough = (x, z) => W.field ? (W.field.slope(x, z)?.tan || 0) > steep : false;
      // 這個點能不能種：要是草地（或帶鋸齒邊界的草側）、不在水裡、坡度不過大。回傳高度，不行就是 null
      const ok = (x, z) => { if (surface(x, z) !== 'grass' && surface(x, z) !== Z.ground.dirt) return null; if (shore(x, z) < 1 || !clear(x, z) || rough(x, z)) return null; const y = W.heightAt(x, z); return y < -20 ? null : y; };
      const half = mobile ? .5 : 1, tint = new THREE.Color(), shades = G.tints.map(c => new THREE.Color(...c));
      for (const [name, l] of [['near', G.near], ['far', G.far]]) {
        const r = rng(name === 'near' ? 301 : 302), g = 1 / Math.sqrt(l.density * half), items = [];
        for (let z = B.z0; z < B.z1; z += g) for (let x = B.x0; x < B.x1; x += g) {
          const X = x + r() * g, Z1 = z + r() * g, q = r(), a = r(), b = r(), t = r(), s = road(X, Z1); if (s > l.corridor[1]) continue;
          const e = edge(X, Z1), clump = .45 + .75 * step(.38, .56, N(X / 5.3, Z1 / 5.3, 1)), p = (1 - step(...l.corridor, s)) * step(-.25, .4, e) * clump * zone(X) * step(1, 3, shore(X, Z1)); if (q > p) continue; const y = ok(X, Z1); if (y === null) continue;
          const tall = N(X / 19, Z1 / 19, 2), h = (l.height[0] + (l.height[1] - l.height[0]) * clamp((tall - .25) * 1.6 + (a - .5) * .5)) * (.5 + .5 * step(0, 1.8, e)); // 路邊較矮，往林子裡漸高
          tint.copy(shades[t < G.yellow ? shades.length - 1 : Math.floor(a * 7919 % 1 * (shades.length - 1))]).multiplyScalar(.92 + .16 * b); items.push([X, y, Z1, b * 6.283, l.size * (.8 + .45 * a), h, tint.clone()]);
        }
        info[name] = plant('草 ' + name, items, tuft(l, name === 'near' ? 41 : 42), material(l, true), l);
      }
      info.total = info.near + info.far;
      // ---- 散佈小物（編排）----
      const D = Z.decor, r = rng(777), spots = (count, lo, hi, each) => { let n = 0; for (let k = 0; k < count * 40 && n < count; k++) { const x = B.x0 + r() * (B.x1 - B.x0), z = B.z0 + r() * (B.z1 - B.z0), e = edge(x, z); if (e < lo || e > hi || zone(x) < .6 || r() > 1 - .6 * e / hi || ok(x, z) === null || !clear(x, z, .3)) continue; each(x, z, e); n++; } };
      const add = (list, x, z, w, h, c) => { const y = edge(x, z) > D.clear ? ok(x, z) : null; if (y !== null) list.push([x, y, z, r() * 6.283, w, h, c]); }, scale = ([a, b]) => a + (b - a) * r(), white = [], yellow = [], herbs = [], stones = [], W1 = new THREE.Color(1, 1, 1);
      spots(Math.round(D.flowers.clusters * half), .5, 14, (x, z) => { const l = r() < D.flowers.white ? white : yellow, n = Math.round(scale(D.flowers.each)), R = scale(D.flowers.radius); for (let i = 0; i < n; i++) { const a = r() * 6.283, q = R * Math.sqrt(r()); add(l, x + Math.cos(a) * q, z + Math.sin(a) * q, scale([.8, 1.25]), scale(D.flowers.height), W1); } });
      spots(Math.round(D.herbs.count * half), .4, 16, (x, z) => add(herbs, x, z, scale(D.herbs.size), scale(D.herbs.height), new THREE.Color(C.herb).multiplyScalar(.85 + .3 * r())));
      spots(Math.round(D.stones.count * half), .15, 9, (x, z) => { const s = D.stones.size[0] + (D.stones.size[1] - D.stones.size[0]) * r() ** 2; add(stones, x, z, s, s, new THREE.Color(C.stone).multiplyScalar(.85 + .3 * r())); });
      const soft = material(D, false), hard = material({ ...D, sway: 0 }, false); for (const [k, l, geo, m] of [['白花', white, flower(C.petalWhite, C.heart), soft], ['黃花', yellow, flower(C.petalYellow, C.heart), soft], ['矮草本', herbs, rosette(), soft], ['小石', stones, stone(5), hard]]) info.decor[k] = plant(k, l, geo, m, D);
      info.chunks = chunks.length; W.group.add(root);
    },
    // 每次畫之前：塊離鏡頭越遠，畫的叢越少（名次排後面的先不畫；著色器裡它們早已縮到 0，所以看不到切換）
    update(cam) { let n = 0, k = 0; for (const { m, n: all, c, R, layer: l } of chunks) { const q = clamp((l.end - Math.max(0, Math.hypot(cam.position.x - c.x, cam.position.z - c.z) - R)) / (l.end - l.full)) * 1.18; m.count = Math.ceil(all * Math.min(1, q)); m.visible = m.count > 0; if (m.visible) { n += m.count; k++; } } info.drawn = n; info.calls = k; },
    dispose() { root.removeFromParent(); for (const { m } of chunks) { m.geometry.dispose(); m.dispose(); } for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); map.dispose(); noise.t.dispose(); chunks.length = 0; }
  };
}
