// 樹冠受光樣板（H-4.1）。預設關閉；?leaf=b 才啟用，而且只在 LEAF.layouts 列出的場景、只換闊葉 v4 的葉材質。
// 明暗以枝群為單位：每片葉帶「枝群中心→葉」與「樹冠中心→枝群」兩個方向（models/*.clusters.bin），
// 在世界座標與日光比對，所以樹怎麼轉（yaw）亮面都朝同一邊；不看鏡頭、不看葉片正反面，也沒有逐片亂數。
import * as THREE from '../vendor/three.module.min.js';
import { SUN } from './sky.js';

// 全部可用網址覆寫，例：?leaf=b&leaf.group=0.7&leaf.leaf=0.3&leaf.lit=d8e070
export const LEAF = {
  layouts: ['horunka'],
  group: .8, leaf: .2,          // 枝群方向／單葉法線的權重（初始測試值）
  crown: .5,                    // 枝群方向裡，「枝群在樹冠的位置」佔多少（0＝只看葉在枝群裡的位置）
  mid: .02, midSoft: .3,        // 暗→中：受光值的中心與半寬
  high: .53, highSoft: .22,     // 中→亮
  shadow: .5,                   // 陰影貼圖對直射光的作用比例（1＝完全壓掉）
  depth: 1,                     // 內層壓暗（COLOR_0）的作用比例，與方向受光相乘
  floor: .9,                    // 環境光下限：不低於「最深色 × 這個值」
  detail: .5,                   // 手繪葉紋的對比
  lit: 'b9d958', base: '609e49', shade: '286451', deep: '193f40' // 試色對照：正常曝光下各區想看到的顏色
};
const luma = c => c.r * .2126 + c.g * .7152 + c.b * .0722;

// 畫面上的顏色 → 打光階段的亮度值（three 的 ACES 反算）
function unTone(hex, exposure) {
  const c = new THREE.Color('#' + hex), v = new THREE.Vector3(c.r, c.g, c.b);
  v.applyMatrix3(new THREE.Matrix3().set(1.60475, -.53108, -.07367, -.10208, 1.10813, -.00605, -.00327, -.07276, 1.07602).invert());
  for (const k of 'xyz') { const y = Math.max(0, Math.min(.98, v[k])), a = 1 - .983729 * y, b = .0245786 - .432951 * y, d = -.000090537 - .238081 * y; v[k] = (-b + Math.sqrt(b * b - 4 * a * d)) / (2 * a); }
  v.applyMatrix3(new THREE.Matrix3().set(.59719, .35458, .04823, .076, .90834, .01566, .0284, .13383, .83777).invert()).multiplyScalar(.6 / exposure);
  return new THREE.Color(Math.max(0, v.x), Math.max(0, v.y), Math.max(0, v.z));
}

const VERT = [['#include <common>', `#include <common>
attribute vec4 clusterDir;uniform vec3 slSun;uniform vec4 slMix;uniform vec4 slRamp;varying vec3 vLeafLight;
vec3 slOct(vec2 e){vec3 v=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y);float t=max(-v.y,0.);v.x+=v.x>=0.?-t:t;v.z+=v.z>=0.?-t:t;return normalize(v);}`],
['#include <normal_vertex>', `#include <normal_vertex>
vec3 slG=normalize(mix(slOct(clusterDir.xy),slOct(clusterDir.zw),slMix.z)+vec3(0.,1e-4,0.));
vec3 slL=normal*(dot(normal,slG)<0.?-1.:1.);
vec3 slN=normalize(slG*slMix.x+slL*slMix.y);
float slD=dot(normalize(mat3(modelMatrix)*slN),slSun);
vLeafLight=vec3(smoothstep(slRamp.x-slRamp.y,slRamp.x+slRamp.y,slD),smoothstep(slRamp.z-slRamp.w,slRamp.z+slRamp.w,slD),mix(1.,max(color.r,max(color.g,color.b)),slMix.w));
vNormal=normalize(normalMatrix*slN);`]];
const FRAG = [['#include <common>', `#include <common>
uniform vec3 slLit,slBase,slShade,slDeep;uniform float slMean;uniform vec4 slK;uniform float slShadow;varying vec3 vLeafLight;`],
['#include <color_fragment>', ''], // 內層壓暗改在下面與方向受光相乘
['#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;'], // 不隨正反面翻轉
['RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n\t}\n\t#pragma unroll_loop_end\n#endif\n#if ( NUM_RECT_AREA_LIGHTS', 'slDir+=directLight.color;\n\t}\n\t#pragma unroll_loop_end\n#endif\n#if ( NUM_RECT_AREA_LIGHTS'],
['IncidentLight directLight;', 'IncidentLight directLight;vec3 slDir=vec3(0.);'],
['vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;', `
const vec3 slW=vec3(.2126,.7152,.0722);
vec3 slInk=mix(1.,dot(diffuseColor.rgb,slW)/slMean,slK.y)*(vColor.rgb/max(vColor.r,max(vColor.g,vColor.b)));
float slAmb=dot(irradiance,slW)*slK.w,slEven=1.;
#if NUM_HEMI_LIGHTS > 0
slEven=dot(hemisphereLights[0].skyColor+hemisphereLights[0].groundColor,slW)*.5*slK.w; // 下限只看環境光總量，不因葉片朝下再打折
#endif
float slSunK=dot(slDir,slW)*slK.z;
vec3 slBody=slShade*slAmb+slSunK*((slBase-slShade)*vLeafLight.x+(slLit-slBase)*vLeafLight.y);
vec3 outgoingLight=max(slBody*vLeafLight.z,slDeep*(slEven*slK.x))*slInk+reflectedLight.directDiffuse*vLeafLight.z;`]];
const patch = (src, list, name) => { for (const [a, b] of list) { if (src.split(a).length !== 2) throw new Error(`葉材質：${name} 找不到唯一的插入點「${a.slice(0, 40)}」`); src = src.replace(a, () => b); } return src; };

function makeMaterial(src, U) {
  const m = new THREE.MeshLambertMaterial({ name: src.name + '_lit', map: src.map, alphaTest: src.alphaTest, side: src.side, vertexColors: true });
  // 先改好著色器：插入點對不上會在這裡就丟錯、退回原材質。陰影比例要在 getShadow 之後、累加之前套用，所以先展開 lights_fragment_begin
  const lib = THREE.ShaderLib.lambert, vs = patch(lib.vertexShader, VERT, 'vertex'), fs = patch(lib.fragmentShader.replace('#include <lights_fragment_begin>', () => LIGHTS), FRAG, 'fragment');
  if (!LIGHTS.includes('slShadow')) throw new Error('葉材質：找不到日光陰影的插入點');
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = vs; s.fragmentShader = fs; };
  m.customProgramCacheKey = () => 'leaf-lit'; return m;
}
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \].*? : 1\.0);/, 'directLight.color *= mix( 1.0, $1, slShadow );');

// 枝群檔：'SLC1'、葉數、葉片座標雜湊、枝群數，之後每葉 4 個 int8。雜湊不符就不用（代表模型換過）。
function readClusters(buf, geo) {
  const h = new DataView(buf), n = h.getUint32(4, true), pos = geo.attributes.position; if (h.getUint32(0, true) !== 0x31434c53) throw new Error('枝群檔格式不對');
  const w = new Uint32Array(pos.array.buffer, pos.array.byteOffset, pos.array.length); let f = 0x811c9dc5; for (let i = 0; i < w.length; i++) f = Math.imul(f ^ w[i], 0x01000193);
  if (pos.count !== n * 4 || buf.byteLength !== 16 + n * 4 || f >>> 0 !== h.getUint32(8, true)) throw new Error('枝群檔與模型不相符');
  const d = new Int8Array(buf, 16), out = new Int8Array(n * 16); for (let i = 0; i < n; i++) for (let v = 0; v < 4; v++) for (let k = 0; k < 4; k++) out[i * 16 + v * 4 + k] = d[i * 4 + k];
  return new THREE.BufferAttribute(out, 4, true);
}

// 回傳 null＝A 原版。否則回傳 (gltf, 模型網址) => gltf，載入後換掉葉材質；任何一步失敗就保留原材質。
export function leafSwap(Q, layout, exposure) {
  if (Q.get('leaf') !== 'b' || !LEAF.layouts.includes(layout)) return null;
  const o = { ...LEAF }; for (const k in LEAF) { const v = Q.get('leaf.' + k); if (v === null || k === 'layouts') continue; if (typeof LEAF[k] === 'string' ? /^[0-9a-f]{6}$/i.test(v) : v !== '' && isFinite(v)) o[k] = typeof LEAF[k] === 'string' ? v : +v; }
  const sky = new THREE.Color(0xc4d6ee), gnd = new THREE.Color(0x9a7d62), sun = new THREE.Color(0xffdcae), val = v => ({ value: v }); // 基準光：main.js 的預設日光與半球光
  const U = { slSun: val(SUN), slMix: val(new THREE.Vector4(o.group, o.leaf, o.crown, o.depth)), slRamp: val(new THREE.Vector4(o.mid, Math.max(.001, o.midSoft), o.high, Math.max(.001, o.highSoft))), slShadow: val(o.shadow),
    slK: val(new THREE.Vector4(o.floor, o.detail, 1 / (luma(sun) * 3.7), 1 / ((luma(sky) + luma(gnd)) / 2 * .75))), slMean: val(.283), // leaf-single 貼圖不透明處的平均亮度（線性）
    slLit: val(unTone(o.lit, exposure)), slBase: val(unTone(o.base, exposure)), slShade: val(unTone(o.shade, exposure)), slDeep: val(unTone(o.deep, exposure)) };
  const swap = async (g, url) => {
    if (!/\/broadleaf-tree-[ab]-v4(-lite)?\.glb$/.test(url)) return g; const hit = []; g.scene.traverse(n => { if (n.isMesh && n.material.name === 'leaf_single') hit.push(n); });
    try { const r = await fetch(url.replace(/\.glb$/, '.clusters.bin')); if (!r.ok) throw new Error('讀不到枝群檔 ' + r.status); const b = await r.arrayBuffer(), a = hit.map(n => readClusters(b, n.geometry)); hit.forEach((n, i) => { n.geometry.setAttribute('clusterDir', a[i]); n.material = makeMaterial(n.material, U); }); }
    catch (e) { console.warn('葉材質沿用原版：' + url, e); } return g;
  };
  swap.uniforms = U; swap.params = o; return swap;
}
