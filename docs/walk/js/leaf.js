// 樹冠受光（H-4.1）。預設啟用，?leaf=a 回到原版；只在 LEAF.layouts 列出的場景、只換闊葉 v4 的葉材質。
// 明暗以枝群為單位：每片葉帶「枝群中心→葉」與「樹冠中心→枝群」兩個方向（models/*.clusters.bin），
// 在世界座標與日光比對，所以樹怎麼轉（yaw）亮面都朝同一邊；不看鏡頭、不看葉片正反面，也沒有逐片亂數。
// 例外是試驗中的局部透光（lux，預設關閉）：只有它會看鏡頭方向。
import * as THREE from '../vendor/three.module.min.js';
import { SUN } from './sky.js';
import { WIND, sway } from './gfx.js';

// 網址沒寫 leaf（或寫了不認得的值）時用哪一版：'a' 原版、'b' 受光版、'b1' 受光版的候選色票
export const LEAF_DEFAULT = 'b';
// 受光模式各自覆蓋的色票，其餘參數一律用下面的 LEAF。b 就是 LEAF 原值；b1 是 H-4.2c-1 候選對照，不是預設
const PALETTES = { b: {}, b1: { lit: 'c7d95f', base: '719e49', shade: '32684b', deep: '23463e' } };
export const leafMode = (Q, S = BROAD) => { const v = Q.get(S.q); return v === 'a' || Object.hasOwn(S.palettes, v) ? v : S.def; };

// 全部可用網址覆寫，例：?leaf=b&leaf.group=0.7&leaf.leaf=0.3&leaf.lit=d8e070
export const LEAF = {
  layouts: ['horunka', 'forest-slice-preview'],
  group: .8, leaf: .2,          // 枝群方向／單葉法線的權重（初始測試值）
  crown: .5,                    // 枝群方向裡，「枝群在樹冠的位置」佔多少（0＝只看葉在枝群裡的位置）
  mid: .02, midSoft: .3,        // 暗→中：受光值的中心與半寬
  high: .53, highSoft: .22,     // 中→亮
  shadow: .5,                   // 陰影貼圖對直射光的作用比例（1＝完全壓掉）
  depth: 1,                     // 內層壓暗（COLOR_0）的作用比例，與方向受光相乘
  floor: .9,                    // 環境光下限：不低於「最深色 × 這個值」
  detail: .5,                   // 手繪葉紋的對比
  // H-4.2c-2 試驗，全部 0＝關閉；lux 與 midSep 都是 0 時，著色器和沒有這項功能時一字不差
  lux: 0,                       // 透光強度 0..1：逆光看背光側的外層葉時，加上日光透過來的顏色（最多到 base 與 lit 的中間）
  luxPow: 0,                    // 視線與日光對齊的陡度：冪次＝1＋這個值，越大越集中在太陽附近
  luxDepth: 0,                  // 透光受深度（COLOR_0，外層＝薄）限制的程度 0..1：1＝內層完全不透光
  midSep: 0,                    // 背光區分層 0..1：外層靠向 shade、內層靠向最深色下限
  lit: 'b9d958', base: '609e49', shade: '286451', deep: '193f40' // 試色對照：正常曝光下各區想看到的顏色
};

// 針葉 a／b／c v4 與 lite（H-4.2b-1，預設 B）：?pine=a 回到原版，與 leaf 互不影響；參數用 pine.* 覆寫，例：?pine=b&pine.crown=0
// 受光法與闊葉相同，枝群改以「層（tier）」為單位。四色取自 pine_bunch 貼圖的綠色針葉像素（色相 80–200°，依亮度四等分、各取平均），不是闊葉色票
export const PINE = {
  layouts: ['south-tower-forest', 'west-fields'],
  group: .8, leaf: .2,
  crown: .25,                   // 比闊葉低：各層中心都在樹軸上，方向只剩上或下，佔多了會變成上半亮、下半暗的硬切
  mid: .02, midSoft: .3, high: .53, highSoft: .22, shadow: .5, depth: 1, floor: .9,
  detail: .8,                   // 比闊葉高：保留貼圖的明暗，近看才分得出一根根針葉
  lit: '78ab44', base: '4b7c3f', shade: '365f40', deep: '254737' // 暗部兩階在 H-4.2b-INT 提亮（原 2f5c3c／193b2d），近看陰面才分得出針簇
};

// 沼澤柳 v4（H-4.2b-2，預設 B）：?willow=a 回到原版，只在 ne-marsh，與 leaf、pine 互不影響；參數用 willow.* 覆寫，例：?willow=b&willow.crown=.35
// 受光法與數值都和闊葉相同，垂簾的上下層次做在枝群檔：垂條以束為單位，方向沿垂條走向逐節點取樣（束頂朝上受光、束尾朝下入陰）
// 四色取自柳樹原版在 ne-marsh 的實際畫面（中、近六鏡位的柳葉像素，依亮度百分位），不是闊葉或針葉色票
export const WILLOW = {
  layouts: ['ne-marsh'],
  group: .8, leaf: .2, crown: .5, mid: .02, midSoft: .3, high: .53, highSoft: .22, shadow: .5, depth: 1, floor: .9, detail: .5,
  lit: '95b640', base: '5d831f', shade: '386a13', deep: '0b370f'
};

// 古樹 v5（H-4.2b-3，預設 B）：?ancient=a 回到原版，只在 horunka 與 south-tower-forest，與 leaf、pine、willow 互不影響；參數用 ancient.* 覆寫，例：?ancient=b&ancient.crown=.35
// 受光法與數值都和闊葉相同，枝群也是 L1 細枝；只有四色不同，取自古樹原版在這兩個場景的實際畫面（中、近八鏡位的樹冠像素，依亮度百分位），不是其他樹種的色票
export const ANCIENT = {
  layouts: ['horunka', 'south-tower-forest', 'forest-slice-preview'],
  group: .8, leaf: .2, crown: .5, mid: .02, midSoft: .3, high: .53, highSoft: .22, shadow: .5, depth: 1, floor: .9, detail: .5,
  lit: '759429', base: '507615', shade: '3a6120', deep: '173c20' // 暗部兩階在 H-4.2b-INT 提亮（原 315c12／0a2e10），近看陰面才分得出葉群
};

// 帶刺灌木 v4（H-4.2b-4，預設 B）：?shrub=a 回到原版，與 leaf、pine、willow、ancient 互不影響；參數用 shrub.* 覆寫，例：?shrub=b&shrub.group=.8&shrub.leaf=.2&shrub.detail=.5（闊葉起始值）
// 受光法與闊葉相同，枝群以 40 根枝為單位（每枝 9 葉）。四色取自灌木原版在 horunka 與 north-canyon 的實際畫面（中、近十鏡位的葉像素，依亮度四等分、各取平均），不是其他樹種的色票
export const SHRUB = {
  layouts: ['horunka', 'ne-marsh', 'north-canyon', 'south-tower-forest', 'forest-slice-preview'],
  group: .6, leaf: .4,          // 比闊葉弱：每枝只有 9 葉，照闊葉的 .8／.2 會讓整簇葉變成同一塊亮綠
  crown: .5, mid: .02, midSoft: .3, high: .53, highSoft: .22, shadow: .5, depth: 1, floor: .9,
  detail: .8,                   // 比闊葉高：保留貼圖的深色葉緣，葉片才不會糊在一起
  lit: '8cb036', base: '538822', shade: '2b641d', deep: '0f361a'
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
// 局部透光與背光分層：接在上面兩組改完的著色器之後，只有 lux 或 midSep 大於 0 才套用。slLux＝lux、冪次、luxDepth、midSep
const THIN = 'smoothstep(.5,.8,max(color.r,max(color.g,color.b)))'; // 外層程度。葉片深度值實際落在 .4–1、中位數約 .78
const LUX_VERT = [['vec3 slOct(vec2 e)', 'uniform vec4 slLux;varying vec2 vLeafLux;\nvec3 slOct(vec2 e)'],
['vNormal=normalize(normalMatrix*slN);', `vNormal=normalize(normalMatrix*slN);
vLeafLux=vec2(pow(max(dot(normalize((modelMatrix*vec4(position,1.)).xyz-cameraPosition),slSun),0.),slLux.y),${THIN});`]];
const LUX_FRAG = [['uniform float slShadow;', 'uniform float slShadow;uniform vec4 slLux;varying vec2 vLeafLux;'],
['vec3 outgoingLight=max(slBody*vLeafLight.z,slDeep*(slEven*slK.x))*slInk+', `
vec3 slFloor=slDeep*(slEven*slK.x),slLeaf=max(slBody*vLeafLight.z,slFloor);float slBack=1.-vLeafLight.x;
float slOver=dot(slLeaf*slInk,slW)/max(dot(slFloor,slW),1e-5); // 比最深色下限亮幾倍。貼著下限的深陰影不提亮，也不透光
vec3 slOuter=slShade*slAmb;slOuter+=(slBody-slOuter)*vLeafLight.z; // 外層：環境光不再被深度壓暗，直射光照舊
slLeaf=mix(slLeaf,max(mix(slFloor,slOuter,vLeafLux.y*smoothstep(1.05,1.25,slOver)),slFloor),slLux.w*slBack);
slLeaf+=(mix(slBase,slLit,.5*vLeafLux.x)-slShade)*(slSunK*slLux.x*slBack*vLeafLux.x*mix(1.,vLeafLux.y,slLux.z)*smoothstep(1.35,1.8,slOver)); // 乘日光量：沒有日光就沒有透光
vec3 outgoingLight=slLeaf*slInk+`]];
// 風擺（只有 ?gfx=aaa 啟用）：只在頂點位置上加位移，受光、法線、色票都不動；沒啟用時著色器和沒有這項功能時一字不差
const WIND_VERT = [['attribute vec4 clusterDir;', 'attribute vec4 clusterDir;uniform vec4 slWind;'], ['#include <begin_vertex>', '#include <begin_vertex>' + sway()]];
const patch = (src, list, name) => { for (const [a, b] of list) { if (src.split(a).length !== 2) throw new Error(`葉材質：${name} 找不到唯一的插入點「${a.slice(0, 40)}」`); src = src.replace(a, () => b); } return src; };

// 測試專用（?leaf.fault=compile 或 link）：故意讓葉著色器在 GPU 編譯或連結時失敗，用來驗證回退。沒寫就原封不動。
const FAULT = { __proto__: null, compile: s => s + '\n#error leaf.fault\n', link: s => s.replace('varying vec3 vLeafLight;', 'varying vec4 vLeafLight;') };
// 各樹種自己的設定。key 是著色器的識別字，lit 記「受光材質 → 原材質」供回退時換回；都分開，一種樹退回 A 不會牽動另一種
// mean：葉貼圖不透明處（alpha ≥ .45）的平均亮度（線性）
const BROAD = { q: 'leaf', key: 'leaf-lit', def: LEAF_DEFAULT, palettes: PALETTES, params: LEAF, url: /\/broadleaf-tree-([ab]-v4|a-g1s2-deep(-uvfix(2c?)?)?)(-lite)?\.glb$/, material: 'leaf_single', mean: .283, name: '闊葉 v4', lit: new WeakMap() };
export const NEEDLE = { q: 'pine', key: 'pine-lit', def: 'b', palettes: { b: {} }, params: PINE, url: /\/pine-tree-[abc]-v4(-lite)?\.glb$/, material: 'pine_bunch', mean: .2577, name: '針葉 v4', lit: new WeakMap() };
// tint：柳葉 COLOR_0 本身帶的偏黃色相（線性平均）。著色器會再乘一次 COLOR_0 的色相，所以四色先除掉它，畫面才會是 WILLOW 寫的顏色
export const WEEPING = { q: 'willow', key: 'willow-lit', def: 'b', palettes: { b: {} }, params: WILLOW, url: /\/marsh-willow-v4\.glb$/, material: 'leaf_single', mean: .283, tint: [.9066, 1, .7263], name: '沼澤柳 v4', lit: new WeakMap() };
// 只換樹冠的葉材質：金苔面、苔盤、樹幹、枝條是另外的節點與材質，名稱對不上就不會動到
export const AGED = { q: 'ancient', key: 'ancient-lit', def: 'b', palettes: { b: {} }, params: ANCIENT, url: /\/ancient-tree-v5\.glb$/, material: 'leaf_single', mean: .283, name: '古樹 v5', lit: new WeakMap() };
// 只換葉片：深色內核（thorn_shrub）與細枝（thorn_twigs）是另外的節點，沒有命名材質，名稱對不上就不會動到
export const THORNY = { q: 'shrub', key: 'shrub-lit', def: 'b', palettes: { b: {} }, params: SHRUB, url: /\/thorn-shrub-v4\.glb$/, material: 'leaf_single', mean: .283, name: '帶刺灌木 v4', lit: new WeakMap() };
function makeMaterial(src, U, fault, lux, S = BROAD, windy = false) {
  const m = new THREE.MeshLambertMaterial({ name: src.name + '_lit', map: src.map, alphaTest: src.alphaTest, side: src.side, vertexColors: true });
  // 先改好著色器：插入點對不上會在這裡就丟錯、退回原材質。陰影比例要在 getShadow 之後、累加之前套用，所以先展開 lights_fragment_begin
  const lib = THREE.ShaderLib.lambert, vs = patch(lib.vertexShader, VERT, 'vertex'), fs = patch(lib.fragmentShader.replace('#include <lights_fragment_begin>', () => LIGHTS), FRAG, 'fragment');
  const lv = lux ? patch(vs, LUX_VERT, 'vertex 透光') : vs, xv = windy ? patch(lv, WIND_VERT, 'vertex 風擺') : lv, xf = lux ? patch(fs, LUX_FRAG, 'fragment 透光') : fs, gs = fault ? fault(xf) : xf;
  if (!LIGHTS.includes('slShadow')) throw new Error('葉材質：找不到日光陰影的插入點');
  m.onBeforeCompile = s => { Object.assign(s.uniforms, U, windy ? WIND : null); s.vertexShader = xv; s.fragmentShader = gs; };
  m.customProgramCacheKey = () => S.key + (lux ? '-lux' : '') + (windy ? '-wind' : ''); S.lit.set(m, src); return m;
}
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= (\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \].*? : 1\.0);/, 'directLight.color *= mix( 1.0, $1, slShadow );');

// 枝群檔：'SLC1'、葉數、葉片座標雜湊、枝群數，之後每葉 4 個 int8。雜湊不符就不用（代表模型換過）。
// SUMS：整個檔案的 FNV-1a，擋掉方向資料本身損壞或被改過的檔。重做枝群檔後要一起更新。
const SUMS = { 'broadleaf-tree-a-v4': 0x0bb98fce, 'broadleaf-tree-a-v4-lite': 0x9b32d54f, 'broadleaf-tree-b-v4': 0x9c75966b, 'broadleaf-tree-b-v4-lite': 0xa9c182df,
  'broadleaf-tree-a-g1s2-deep': 0xabf8e312, 'broadleaf-tree-a-g1s2-deep-lite': 0x4edfefc5, // ?trunk=g1 的接入候選（js/trunk.js）
  'broadleaf-tree-a-g1s2-deep-uvfix': 0xabf8e312, 'broadleaf-tree-a-g1s2-deep-uvfix-lite': 0x4edfefc5, // ?trunk=g1uv；葉片與枝群沒變，所以值和 g1 相同
  'broadleaf-tree-a-g1s2-deep-uvfix2': 0xabf8e312, 'broadleaf-tree-a-g1s2-deep-uvfix2-lite': 0x4edfefc5, // ?trunk=g1uv2；同上
  'broadleaf-tree-a-g1s2-deep-uvfix2c': 0xabf8e312, 'broadleaf-tree-a-g1s2-deep-uvfix2c-lite': 0x4edfefc5, // ?trunk=g1uv2c；同上，只換碰撞節點
  'pine-tree-a-v4': 0x7b1a4dcf, 'pine-tree-a-v4-lite': 0x7007476f, 'pine-tree-b-v4': 0xd3303798, 'pine-tree-b-v4-lite': 0xc97fa59a, 'pine-tree-c-v4': 0xc3eff8fe, 'pine-tree-c-v4-lite': 0xb966f9f3,
  'marsh-willow-v4': 0xe19c2a65,
  'ancient-tree-v5': 0x9763405a,
  'thorn-shrub-v4': 0x2d1efc92 };
function checkSum(buf, name) { let f = 0x811c9dc5; for (const b of new Uint8Array(buf)) f = Math.imul(f ^ b, 0x01000193); if (f >>> 0 !== SUMS[name]) throw new Error('枝群檔內容雜湊不符'); }
function readClusters(buf, geo) {
  const h = new DataView(buf), n = h.getUint32(4, true), pos = geo.attributes.position; if (h.getUint32(0, true) !== 0x31434c53) throw new Error('枝群檔格式不對');
  const w = new Uint32Array(pos.array.buffer, pos.array.byteOffset, pos.array.length); let f = 0x811c9dc5; for (let i = 0; i < w.length; i++) f = Math.imul(f ^ w[i], 0x01000193);
  if (pos.count !== n * 4 || buf.byteLength !== 16 + n * 4 || f >>> 0 !== h.getUint32(8, true)) throw new Error('枝群檔與模型不相符');
  const d = new Int8Array(buf, 16), out = new Int8Array(n * 16); for (let i = 0; i < n; i++) for (let v = 0; v < 4; v++) for (let k = 0; k < 4; k++) out[i * 16 + v * 4 + k] = d[i * 4 + k];
  return new THREE.BufferAttribute(out, 4, true);
}

// 回傳 null＝A 原版。否則回傳 (gltf, 模型網址) => gltf，載入後換掉葉材質；任何一步失敗就保留原材質，並用 onFail 回報原因。
export function leafSwap(Q, layout, exposure, onFail, S = BROAD, windy = false) {
  const D = S.params, mode = leafMode(Q, S); if (mode === 'a' || !D.layouts.includes(layout)) return null;
  const o = { ...D, ...S.palettes[mode] }; for (const k in D) { const v = Q.get(S.q + '.' + k); if (v === null || k === 'layouts') continue; if (typeof D[k] === 'string' ? /^[0-9a-f]{6}$/i.test(v) : v !== '' && isFinite(v)) o[k] = typeof D[k] === 'string' ? v : +v; }
  const sky = new THREE.Color(0xc4d6ee), gnd = new THREE.Color(0x9a7d62), sun = new THREE.Color(0xffdcae), val = v => ({ value: v }), ink = h => { const c = unTone(h, exposure), t = S.tint; return t ? c.setRGB(c.r / t[0], c.g / t[1], c.b / t[2]) : c; }; // 基準光：main.js 的預設日光與半球光
  const U = { slSun: val(SUN), slMix: val(new THREE.Vector4(o.group, o.leaf, o.crown, o.depth)), slRamp: val(new THREE.Vector4(o.mid, Math.max(.001, o.midSoft), o.high, Math.max(.001, o.highSoft))), slShadow: val(o.shadow),
    slK: val(new THREE.Vector4(o.floor, o.detail, 1 / (luma(sun) * 3.7), 1 / ((luma(sky) + luma(gnd)) / 2 * .75))), slMean: val(S.mean),
    slLit: val(ink(o.lit)), slBase: val(ink(o.base)), slShade: val(ink(o.shade)), slDeep: val(ink(o.deep)) };
  const unit = v => Math.max(0, Math.min(1, v)), lux = o.lux > 0 || o.midSep > 0; if (lux) U.slLux = val(new THREE.Vector4(unit(o.lux), 1 + Math.max(0, o.luxPow), unit(o.luxDepth), unit(o.midSep)));
  const swap = async (g, url) => {
    if (!S.url.test(url)) return g; const hit = []; g.scene.traverse(n => { if (n.isMesh && n.material.name === S.material) hit.push(n); });
    try { const r = await fetch(url.replace(/\.glb$/, '.clusters.bin')); if (!r.ok) throw new Error('讀不到枝群檔 ' + r.status); const b = await r.arrayBuffer(), a = hit.map(n => readClusters(b, n.geometry)); checkSum(b, url.split('/').at(-1).slice(0, -4)); hit.forEach((n, i) => { n.geometry.setAttribute('clusterDir', a[i]); n.material = makeMaterial(n.material, U, FAULT[Q.get(S.q + '.fault')], lux, S, windy); }); }
    catch (e) { console.warn('葉材質沿用原版：' + url, e); onFail?.(`${url.split('/').at(-1)}：${e.message}`); } return g;
  };
  swap.uniforms = U; swap.params = o; return swap;
}

// 葉材質的實際狀態與回退。要求 B 或 B1 時，只要有一個模型用不了、或葉著色器在 GPU 上編譯／連結失敗，整個場景都退回 A，不會混用。
// 狀態：requested 網址要求、actual 實際、reason 沒用上受光材質的原因、meshes 目前使用受光材質的網格數。
// S：樹種設定，預設是闊葉；針葉傳 NEEDLE、沼澤柳傳 WEEPING、古樹傳 AGED、帶刺灌木傳 THORNY，各有一份獨立的狀態。
// windy：(layout) => 這個場景的葉片要不要風擺（gfx.js），預設都不要。
export function makeLeaf(Q, renderer, S = BROAD, windy = () => false) {
  const requested = leafMode(Q, S), LIT = S.lit, KEY = S.key; let broken = ''; // GPU 失敗後，到重新整理前都不再試
  const lit = root => { const a = []; root.traverse(o => { if (o.isMesh && LIT.has(o.material)) a.push(o); }); return a; };
  const restore = root => { const old = new Set(); for (const o of lit(root)) { old.add(o.material); o.material = LIT.get(o.material); } old.forEach(m => m.dispose()); };
  const failed = p => p.diagnostics?.runnable === false;
  return {
    requested,
    // 載入一個場景：swap 交給 loadModels，載完呼叫 done 取得狀態
    load(layout) {
      const errs = [], covered = S.params.layouts.includes(layout), swap = broken ? null : leafSwap(Q, layout, renderer.toneMappingExposure, m => errs.push(m), S, windy(layout));
      return { swap, done(root) {
        if (errs.length) restore(root); const n = lit(root).length;
        return { requested, actual: n ? requested : 'a', meshes: n, reason: requested === 'a' || n ? '' : !covered ? '此場景不在 B 範圍（非故障）' : broken || errs.join('；') || '場景裡沒有' + S.name };
      } };
    },
    // 葉著色器是否已在 GPU 上建好（畫面裡還沒出現過樹時是 false）
    get compiled() { return renderer.info.programs.some(p => p.cacheKey.includes(KEY) && !failed(p)); },
    // 每次畫完檢查。three 要到第一次使用程式時才知道連結結果，而且不會丟例外；失敗就換回原材質並回傳 true，由呼叫端立刻重畫
    check(root, state) {
      if (state.actual === 'a') return false; const p = renderer.info.programs.find(p => failed(p) && p.cacheKey.includes(KEY)); if (!p) return false;
      const d = p.diagnostics, log = [d.vertexShader.log, d.fragmentShader.log].find(s => /ERROR/i.test(s));
      broken = `GLSL ${log ? '編譯' : '連結'}失敗：${(log || d.programLog || '沒有訊息').replace(/\0/g, '').split('\n')[0].slice(0, 120)}`;
      restore(root); Object.assign(state, { actual: 'a', meshes: 0, reason: broken }); console.warn('葉材質退回原版：' + broken); return true;
    }
  };
}
