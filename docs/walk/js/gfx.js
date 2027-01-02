// 3A 向渲染管線樣板（gfx1）。預設關閉；?gfx=aaa 才啟用，只作用在 GFX.layouts 列出的場景，離開該場景或拿掉參數就是原版畫面。
// 內容：HDR 後期鏈（泛光、ACES、調色、暗角、FXAA）、地面與樹幹材質升級、貼圖 AO、遠景霧與太陽光暈、較細的陰影、葉片與豬牙草風擺。
// ?gfx=zelda（gfx2）＝aaa 全部內容＋實體草原、地表手繪混色、散佈小物、另一組色票，參數在 GFX.zelda；做草與地表的程式在 meadow.js，只有這一階才下載。這一階任何部分失敗就整階退回 aaa。
// 只改外觀：幾何、碰撞、燈、門、互動點都和關閉時逐值相同。沒有任何外部資產，新增的兩種貼圖（粗糙度、AO）都是瀏覽器即時用 canvas 畫的。
import * as THREE from '../vendor/three.module.min.js';
import { makeTextures, rng } from './textures.js';
import { footprint } from './layout.js';
import { SUN } from './sky.js';

const DEFAULT = 'default', MODE = 'aaa', FIELD = 'zelda';
// 全部參數只放這裡。後期鏈的值每幀讀取，其餘在載入場景或進出場景時讀取
export const GFX = {
  layouts: ['horunka'],
  // ---- 後期鏈 ----
  samples: 4,                     // 場景畫布的 MSAA 取樣數（硬體上限較低時自動取上限）
  exposure: 1.05,                 // ACES 之前的曝光，和 main.js 的 toneMappingExposure 相同
  bloom: {
    threshold: .8, knee: .25,     // 線性 HDR 亮度超過 threshold 才泛光；knee 是漸進的寬度，避免邊界跳動
    clamp: 8,                     // 單一像素最多貢獻多少亮度：水面反射的極亮點才不會閃爍
    strength: .35,                // 合成強度；0＝關閉
    mix: [.5, .3, .2]             // 1/2、1/4、1/8 三段各佔多少：前面的貼著亮部，後面的散得開
  },
  grade: {
    on: 1,                        // 0＝不調色（中性對照用）
    warm: [1.025, 1, .965],       // 紅綠藍增益：輕微暖調
    contrast: .16,                // S 曲線的混合比例：暗部略沉、亮部略揚，中灰不動
    saturation: 1.05              // 飽和度
  },
  vignette: .3,                   // 暗角：最角落壓暗的比例
  fxaa: 1,                        // 0＝不做 FXAA（MSAA 管幾何邊緣，FXAA 管葉片鏤空與高光邊緣）
  // ---- 材質 ----
  ground: { env: .55, normal: 1.15 },       // 地面與牆面：環境反射強度、法線強度倍率
  rough: { size: 256, low: .72, high: 1 },  // 程序生成粗糙度貼圖：邊長、最低與最高粗糙度
  water: { color: 0x2f7596, roughness: .05, env: 1.3, normal: 1.4 }, // 原版 0x3f8fb5、.07、環境強度同全場景、1
  wood: { roughness: .95, env: .5 },        // 闊葉與古樹的非葉材質（樹皮、枝條、苔面）
  // ---- 貼圖 AO ----
  ao: {
    size: 1024, x: [-235, 10], z: [-55, 60], // 貼圖邊長與覆蓋範圍（公尺）：spawn 到古樹空地的走廊
    max: .38,                     // 疊加後最多壓暗多少
    edge: 6,                      // 範圍邊界的淡出寬度，避免看到一條線
    tree: [1.4, 2.2, .34], ancient: [3.5, .38], shrub: [.8, .26], // 半徑（闊葉取最小、最大之間）、樹根處的強度
    wall: [1.3, .32], pool: [.9, .3]         // 建築牆腳與水池石框：往外漸層的寬度、強度
  },
  // ---- 光影 ----
  light: { hemi: .82, env: .5 },  // 原版 .75、.42；日光維持 3.7
  shadow: { radius: 34, size: 4096, sizeMobile: 2048, bias: -.0002, normalBias: .02 }, // 原版 42、2048、1536、-.0004、.035
  // ---- 大氣 ----
  fog: { color: 0xa9c6e2, near: 55, far: 520 },                       // 原版 0xb9c3cf、70、900
  sky: [['pow(a,8.)*.22', 'pow(a,8.)*mix(.22,.30,gfxK)'], ['pow(a,90.)*.5', 'pow(a,90.)*mix(.5,.8,gfxK)']], // 太陽光暈：外圈、內圈。[天空著色器原文, 換成]
  // ---- 風 ----
  wind: { amplitude: .05, frequency: 1.1, height: 6, plant: .02, plantHeight: 1.5 }, // 葉片振幅（m）、主頻（rad/s）、到這個高度（模型座標 m）振幅全開；豬牙草的振幅與高度
  // ---- zelda 階（gfx2）：沒寫的項目一律沿用上面 aaa 的值 ----
  zelda: {
    zone: [-58, -66],               // 只在村西木柵欄（x = -57.5）外：從第一個 x 開始漸進，到第二個 x 全開；村內地表不動
    // 色票。colors 是材質底色（打光前），look 是大氣與調色
    colors: {
      deep: '#4c7f2b', base: '#68983a', light: '#86ac48', dry: '#bdb95a', tip: '#9cbd56', // 草地：暗、主、亮、枯黃色塊；草尖
      soil: '#b58c58', clay: '#94703f', rim: '#7d6a38',                                   // 土路：主、暗塊；與草交界的苔土
      petalWhite: '#f6f4e6', petalYellow: '#f5cf3e', heart: '#e8a92c', herb: '#7d9438', stone: '#a9a796'
    },
    look: {
      exposure: 1.05, bloom: { threshold: .85, knee: .3, clamp: 8, strength: .3, mix: [.5, .3, .2] },
      grade: { on: 1, warm: [1.02, 1, .975], contrast: .1, saturation: 1.06 }, vignette: .14, fxaa: 1,
      sun: { color: '#ffdf9f', intensity: 3.9 },                                          // 原版 ffdcae、3.7
      fog: { color: '#a3cdf0', near: 38, far: 430 },                                      // 遠景藍調；天空地平線用同一個顏色
      sky: { mid: '#5fa4e0', top: '#2f6fbf' }                                             // 天空中段、天頂
    },
    ground: { dirt: 'soda-dirt', ragged: [1.7, .5, .32], detail: .4 },                    // 土路邊緣：大鋸齒、小鋸齒的幅度與過渡半寬（m）；原貼圖明暗保留多少
    grass: {
      slope: 32, yellow: .12, tints: [[1, 1, 1], [.86, .97, .9], [1.07, 1.03, .88], [1.24, 1.08, .72]], // 坡度上限（度）；最後一種（黃綠）佔多少；逐叢色差的倍率
      direction: 200, wave: 15, ragged: 3.2, ink: [.74, .3, .5],                          // 風向（度）、波長（m）、波前彎曲；根部明暗、波峰提亮、逆光提亮
      // 近帶：密、葉片細；遠帶：疏、葉片寬。corridor＝離土路多遠開始變疏、到哪裡為止；full～end＝離鏡頭多遠開始變少、到哪裡全部收掉
      near: { density: 14, corridor: [9, 16], full: 12, end: 36, cell: 12, blades: 7, rows: 2, spread: .2, width: .017, size: 1, height: [.18, .46], sway: .17, tip: .5 },
      far: { density: 2.6, corridor: [24, 42], full: 34, end: 105, cell: 24, blades: 7, rows: 1, spread: .34, width: .045, size: 1.25, height: [.26, .5], sway: .15, tip: .45 }
    },
    decor: { // 散佈小物（編排）。clear：離土路邊緣至少多遠
      clear: .12, full: 24, end: 62, cell: 48, sway: .1,
      flowers: { clusters: 120, white: .6, each: [5, 13], radius: [.4, 1.3], height: [.44, .66] }, herbs: { count: 620, size: [1, 1.7], height: [.2, .36] }, stones: { count: 300, size: [.07, .24] }
    }
  }
};
export const gfxMode = Q => [MODE, FIELD].includes(Q.get('gfx')) ? Q.get('gfx') : DEFAULT;

// 風的共用 uniform：x 時間、y 振幅、z 頻率、w 未用。leaf.js 與豬牙草讀同一份，main.js 的 step() 經 gfx.tick 寫入時間
export const WIND = { slWind: { value: new THREE.Vector4(0, GFX.wind.amplitude, GFX.wind.frequency, 0) } };
// 接在 #include <begin_vertex> 之後的頂點位移。相位看世界位置，高度權重看模型座標的 y；只動位置，不動法線與受光
const f1 = n => Number.isInteger(n) ? n + '.' : String(n);
export const sway = (height = GFX.wind.height, scale = 1) => `
{vec3 wdP=(modelMatrix*vec4(transformed,1.)).xyz;float wdA=slWind.y*${f1(scale)}*clamp(position.y/${f1(height)},0.,1.),wdT=slWind.x*slWind.z,wdH=dot(wdP.xz,vec2(.31,.23));
transformed.x+=wdA*(.7*sin(wdT+wdH)+.3*sin(wdT*2.7+wdH*3.1+wdP.y*1.3));transformed.z+=wdA*(.7*sin(wdT*.83+wdH*1.4+1.9)+.3*sin(wdT*2.1+wdH*2.3+wdP.y*1.7));}`;

// 測試專用：gfx.fault=compile 弄壞合成著色器、target 畫布建立失敗、ao 生成 AO 貼圖時失敗、ao-compile 弄壞 AO 著色器。zelda 階另有 grass 種草失敗、grass-hook 草的插入點對不上、ground 地表貼圖生成失敗、grass-compile 與 ground-compile 弄壞各自的著色器、import 讀不到 meadow.js
const BREAK = '\n#error gfx.fault\n', VERT = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const LUM = 'const vec3 W=vec3(.2126,.7152,.0722);';
const BRIGHT = `uniform sampler2D src;uniform vec2 texel;uniform vec3 bright;varying vec2 vUv;${LUM}
vec3 pick(vec2 o){vec3 c=min(max(texture2D(src,vUv+o*texel).rgb,0.),vec3(bright.z));float l=dot(c,W),s=clamp(l-bright.x+bright.y,0.,2.*bright.y);s=s*s/(4.*bright.y+1e-5);return c*max(s,l-bright.x)/max(l,1e-4);}
void main(){gl_FragColor=vec4((pick(vec2(-.5,-.5))+pick(vec2(.5,-.5))+pick(vec2(-.5,.5))+pick(vec2(.5,.5)))*.25,1.);}`;
// 9 格高斯，借雙線性取樣只讀 5 次
const BLUR = `uniform sampler2D src;uniform vec2 dir;varying vec2 vUv;
void main(){vec3 c=texture2D(src,vUv).rgb*.2270270;c+=(texture2D(src,vUv+dir*1.3846154).rgb+texture2D(src,vUv-dir*1.3846154).rgb)*.3162162;c+=(texture2D(src,vUv+dir*3.2307692).rgb+texture2D(src,vUv-dir*3.2307692).rgb)*.0702703;gl_FragColor=vec4(c,1.);}`;
// 場景＋泛光 → ACES（three 的 ACESFilmicToneMapping 同一組係數）→ 調色 → 暗角 → sRGB。整條管線只有這裡做一次 tone mapping
const COMPOSITE = `uniform sampler2D src,b0,b1,b2;uniform vec4 bloom,grade;uniform vec3 warm;uniform vec2 look;varying vec2 vUv;${LUM}
vec3 fit(vec3 v){vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.4329510)+.238081;return a/b;}
vec3 aces(vec3 c){const mat3 I=mat3(vec3(.59719,.07600,.02840),vec3(.35458,.90834,.13383),vec3(.04823,.01566,.83777)),O=mat3(vec3(1.60475,-.10208,-.00327),vec3(-.53108,1.10813,-.07276),vec3(-.07367,-.00605,1.07602));return clamp(O*fit(I*(c*look.x/.6)),0.,1.);}
void main(){vec3 c=max(texture2D(src,vUv).rgb,0.);if(bloom.w>0.)c+=bloom.w*(bloom.x*texture2D(b0,vUv).rgb+bloom.y*texture2D(b1,vUv).rgb+bloom.z*texture2D(b2,vUv).rgb);
c=aces(c);if(grade.x>0.){c*=warm;c=clamp(mix(vec3(dot(c,W)),c,grade.z),0.,1.);vec3 g=pow(c,vec3(1./2.2));c=pow(mix(g,g*g*(3.-2.*g),grade.y),vec3(2.2));}
c*=1.-look.y*smoothstep(.45,1.,length(vUv-.5)*1.4142136);
gl_FragColor=vec4(mix(1.055*pow(max(c,0.),vec3(1./2.4))-.055,c*12.92,vec3(lessThanEqual(c,vec3(.0031308)))),1.);}`;
// 精簡 FXAA：找出邊緣方向，沿邊緣取 2 或 4 點平均；平坦處原樣輸出
const FXAA = `uniform sampler2D src;uniform vec2 texel;uniform float on;varying vec2 vUv;const vec3 L=vec3(.299,.587,.114);
void main(){vec3 m=texture2D(src,vUv).rgb;gl_FragColor=vec4(m,1.);if(on<.5)return;
float a=dot(texture2D(src,vUv+vec2(-1.,-1.)*texel).rgb,L),b=dot(texture2D(src,vUv+vec2(1.,-1.)*texel).rgb,L),c=dot(texture2D(src,vUv+vec2(-1.,1.)*texel).rgb,L),d=dot(texture2D(src,vUv+vec2(1.,1.)*texel).rgb,L),e=dot(m,L);
float lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d)));if(hi-lo<max(.0312,hi*.125))return;
vec2 r=vec2(-((a+b)-(c+d)),(a+c)-(b+d));r=clamp(r/(min(abs(r.x),abs(r.y))+max((a+b+c+d)*.03125,.0078125)),-8.,8.)*texel;
vec3 p=.5*(texture2D(src,vUv-r/6.).rgb+texture2D(src,vUv+r/6.).rgb),q=p*.5+.25*(texture2D(src,vUv-r*.5).rgb+texture2D(src,vUv+r*.5).rgb);float l=dot(q,L);gl_FragColor=vec4(l<lo||l>hi?p:q,1.);}`;

function makePost(renderer, fault) {
  const quad = new THREE.Scene(), eye = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), v = x => ({ value: x }), v2 = () => v(new THREE.Vector2()), size = new THREE.Vector2();
  quad.userData.gfxPass = true; plane.frustumCulled = false; quad.add(plane); // gfxPass：stats.js 據此把後期的繪製量併入主畫面，不當成新的一幀
  const pass = (name, fragmentShader, uniforms) => { const m = new THREE.ShaderMaterial({ name: 'gfx-' + name, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false }); m.customProgramCacheKey = () => 'gfx-post-' + name; return m; };
  const bright = pass('bright', BRIGHT, { src: v(null), texel: v2(), bright: v(new THREE.Vector3()) }), blur = pass('blur', BLUR, { src: v(null), dir: v2() }),
    comp = pass('composite', COMPOSITE + (fault === 'compile' ? BREAK : ''), { src: v(null), b0: v(null), b1: v(null), b2: v(null), bloom: v(new THREE.Vector4()), grade: v(new THREE.Vector4()), warm: v(new THREE.Vector3()), look: v2() }), fxaa = pass('fxaa', FXAA, { src: v(null), texel: v2(), on: v(1) });
  let T = null;
  const free = () => { if (T) for (const t of [T.scene, T.ldr, ...T.a, ...T.b]) t.dispose(); T = null; };
  const alloc = () => {
    const gl = renderer.getContext(), ext = renderer.extensions; if (fault === 'target') throw new Error('測試：畫布建立失敗');
    if (!ext.has('EXT_color_buffer_float') && !ext.has('EXT_color_buffer_half_float')) throw new Error('顯示卡不支援半浮點畫布');
    renderer.getDrawingBufferSize(size); const w = Math.max(1, size.x), h = Math.max(1, size.y), hdr = (k, o) => new THREE.WebGLRenderTarget(Math.max(1, w >> k), Math.max(1, h >> k), { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, ...o });
    T = { w, h, scene: hdr(0, { depthBuffer: true, samples: Math.min(GFX.samples, renderer.capabilities.maxSamples || 0) }), a: [1, 2, 3].map(k => hdr(k)), b: [1, 2, 3].map(k => hdr(k)), ldr: new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: false }) };
    for (const t of [T.scene, T.ldr, ...T.a, ...T.b]) { renderer.setRenderTarget(t); const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); if (s !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`畫布建立失敗（0x${s.toString(16)}）`); }
  };
  const run = (m, to) => { plane.material = m; renderer.setRenderTarget(to); renderer.render(quad, eye); };
  return {
    free,
    resize() { if (!T) return; renderer.getDrawingBufferSize(size); if (size.x !== T.w || size.y !== T.h) free(); }, // 下一幀用新尺寸重建
    render(scene, cam, K) { // K：這一階的調色參數（aaa 是 GFX 本身）
      const U = (m, k) => m.uniforms[k].value, B = K.bloom, G = K.grade;
      try {
        if (!T) alloc(); renderer.setRenderTarget(T.scene); renderer.render(scene, cam);
        if (B.strength > 0) {
          bright.uniforms.src.value = T.scene.texture; U(bright, 'texel').set(1 / T.w, 1 / T.h); U(bright, 'bright').set(B.threshold, B.knee, B.clamp); run(bright, T.a[0]);
          // 每段先橫後直；第 2、3 段直接拿上一段的成品縮小
          T.a.forEach((d, i) => { blur.uniforms.src.value = T.a[Math.max(0, i - 1)].texture; U(blur, 'dir').set(1 / d.width, 0); run(blur, T.b[i]); blur.uniforms.src.value = T.b[i].texture; U(blur, 'dir').set(0, 1 / d.height); run(blur, d); });
        }
        comp.uniforms.src.value = T.scene.texture; ['b0', 'b1', 'b2'].forEach((k, i) => { comp.uniforms[k].value = T.a[i].texture; }); U(comp, 'bloom').set(...B.mix, B.strength); U(comp, 'grade').set(G.on, G.contrast, G.saturation, 0); U(comp, 'warm').set(...G.warm); U(comp, 'look').set(K.exposure, K.vignette); run(comp, T.ldr);
        fxaa.uniforms.src.value = T.ldr.texture; U(fxaa, 'texel').set(1 / T.w, 1 / T.h); fxaa.uniforms.on.value = K.fxaa; run(fxaa, null); return '';
      } catch (e) { free(); return e.message || String(e); } finally { renderer.setRenderTarget(null); }
    }
  };
}

// 可無縫重複的亂數雜訊，固定種子：五層疊加，畫進 G 色版（three 的粗糙度色版）
function makeRough() {
  const { size, low, high } = GFX.rough, H = new Float32Array(size * size); let amp = .5;
  for (const n of [4, 8, 16, 32, 64]) {
    const r = rng(7000 + n), G = Float32Array.from({ length: n * n }, r), q = t => t * t * (3 - 2 * t);
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) { const u = x / size * n, v = y / size * n, a = Math.floor(u), b = Math.floor(v), s = q(u - a), t = q(v - b), A = (a + 1) % n, B = ((b + 1) % n) * n, b0 = b * n; H[i] += amp * ((G[b0 + a] * (1 - s) + G[b0 + A] * s) * (1 - t) + (G[B + a] * (1 - s) + G[B + A] * s) * t); }
    amp *= .55;
  }
  let lo = Infinity, hi = -Infinity; for (const h of H) { if (h < lo) lo = h; if (h > hi) hi = h; }
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), d = g.createImageData(size, size);
  H.forEach((h, i) => { const k = Math.round(255 * (low + (high - low) * (h - lo) / (hi - lo))); d.data.set([k, k, k, 255], i * 4); }); g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

// 走廊的接觸陰影：以公尺為單位畫在 canvas 上，值＝壓暗多少（黑＝不壓）。樹根、灌木是圓形漸層，建築與石框是沿邊往外的漸層
function makeAO(L) {
  const A = GFX.ao, [x0, x1] = A.x, [z0, z1] = A.z, c = document.createElement('canvas'); c.width = c.height = A.size; const g = c.getContext('2d'); if (!g) throw new Error('沒有 2D 畫布');
  g.fillStyle = '#000'; g.fillRect(0, 0, A.size, A.size); g.setTransform(A.size / (x1 - x0), 0, 0, A.size / (z1 - z0), -x0 * A.size / (x1 - x0), -z0 * A.size / (z1 - z0)); g.globalCompositeOperation = 'lighter';
  const grey = k => `rgba(255,255,255,${k.toFixed(4)})`, near = (x, z, r) => x > x0 - r && x < x1 + r && z > z0 - r && z < z1 + r; let n = 0;
  const blob = (x, z, r, k) => { if (!near(x, z, r)) return; const q = g.createRadialGradient(x, z, 0, x, z, r); for (const [t, m] of [[0, 1], [.38, 1], [.6, .6], [.8, .22], [1, 0]]) q.addColorStop(t, grey(k * m)); g.fillStyle = q; g.fillRect(x - r, z - r, r * 2, r * 2); n++; };
  const wall = ({ x, z, hx, hz, yaw }, [w, k]) => { // 外圈由寬到窄疊 8 層；內側只留 0.3 m，室內地板不受影響
    if (!near(x, z, Math.hypot(hx, hz) + w)) return; const C = Math.cos(yaw), S = Math.sin(yaw), N = 8; g.save(); g.transform(C, -S, S, C, x, z); g.fillStyle = grey(k / N);
    for (let i = 0; i < N; i++) { const e = w * ((i + .5) / N) ** 1.4, ix = Math.max(0, hx - .3), iz = Math.max(0, hz - .3); g.beginPath(); g.rect(-hx - e, -hz - e, 2 * (hx + e), 2 * (hz + e)); g.rect(-ix, -iz, 2 * ix, 2 * iz); g.fill('evenodd'); } g.restore(); n++;
  };
  const r = rng(4107);
  for (const p of L.props || []) { const src = p.model?.src || '', [x, z] = p.position; if (/broadleaf-tree/.test(src)) blob(x, z, A.tree[0] + (A.tree[1] - A.tree[0]) * r(), A.tree[2]); else if (/ancient-tree/.test(src)) blob(x, z, ...A.ancient); else if (/thorn-shrub|rock|boulder/.test(src)) blob(x, z, ...A.shrub); }
  for (const d of L.buildings || []) wall(footprint(d), A.wall);
  for (const p of L.plazas || []) if (p.water) wall({ x: p.water.centre[0], z: p.water.centre[1], hx: p.water.size[0] / 2, hz: p.water.size[1] / 2, yaw: 0 }, A.pool);
  if (!n) throw new Error('走廊範圍裡沒有物件'); const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; t.userData.marks = n; return t;
}

// 在內建著色器的插入點後面接程式碼。先確認每個插入點都恰好有一個，對不上就丟錯；真正編譯時只做替換，不會在畫面迴圈裡丟錯
const luma = t => { const d = t.image.data, c = new THREE.Color(); let s = 0, n = 0; for (let i = 0; i < d.length; i += 4 * 61, n++) { c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); s += .2126 * c.r + .7152 * c.g + .0722 * c.b; } return s / n; }; // 貼圖的平均亮度（線性）
const LIB = THREE.ShaderLib.physical, hook = (src, list) => { for (const [a, b] of list) src = src.replace(a, () => a + b); return src; };
export const sound = (V, F = []) => { for (const [s, l] of [[LIB.vertexShader, V], [LIB.fragmentShader, F]]) for (const [a] of l) if (s.split(a).length !== 2) throw new Error(`著色器找不到唯一的插入點「${a}」`); };
const AO_V = [['#include <common>', '\nvarying vec3 vGfxAt;varying float vGfxUp;'], ['#include <begin_vertex>', '\nvGfxAt=(modelMatrix*vec4(transformed,1.)).xyz;vGfxUp=normalize(mat3(modelMatrix)*objectNormal).y;']];
// 只壓朝上、離地 0.6 m 內的面（牆面與窗台不動）；超出貼圖範圍前先淡出
const AO_F = [['#include <common>', '\nuniform sampler2D gfxAO;uniform vec4 gfxBox;uniform vec2 gfxCap;varying vec3 vGfxAt;varying float vGfxUp;'],
  ['#include <color_fragment>', '\n{vec2 q=vGfxAt.xz,e=min(q-gfxBox.xy,gfxBox.zw-q);float k=smoothstep(0.,gfxCap.y,min(e.x,e.y))*smoothstep(.6,.9,vGfxUp)*(1.-smoothstep(.6,.9,vGfxAt.y));diffuseColor.rgb*=1.-k*min(texture2D(gfxAO,(q-gfxBox.xy)/(gfxBox.zw-gfxBox.xy)).r,gfxCap.x);}']];
const SWAY_V = [['#include <common>', '\nuniform vec4 slWind;'], ['#include <begin_vertex>', sway(GFX.wind.plantHeight, GFX.wind.plant / GFX.wind.amplitude)]];
const shade = (m, key, V, F, uniforms) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, uniforms); s.vertexShader = hook(s.vertexShader, V); s.fragmentShader = hook(s.fragmentShader, F); }; m.customProgramCacheKey = () => key; };
// zelda 階的天空：地平線改用霧的顏色（天空球、雲海、遠山三個著色器共用同一段），藍色更飽和、太陽側的暖色收窄。gfxZ＝0 時和 aaa 逐值相同
const SKY_Z = [['mix(vec3(.60,.70,.80),vec3(1.,.80,.60),t*t*.75)', 'mix(mix(vec3(.60,.70,.80),gfxHz,gfxZ),vec3(1.,.80,.60),t*t*mix(.75,.35,gfxZ))']], DOME_Z = [['vec3(.20,.42,.68)', 'mix(vec3(.20,.42,.68),gfxMid,gfxZ)'], ['vec3(.10,.25,.50)', 'mix(vec3(.10,.25,.50),gfxTop,gfxZ)']], FAR_Z = [['mix(horizon(v,s)*.98,c,m)', 'mix(horizon(v,s)*.98,mix(c,horizon(v,s),.45*gfxZ),m)']];
const plain = m => { m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'gfx-plain'; m.needsUpdate = true; };

// 狀態：requested 網址要求、actual 實際（aaa｜direct 後期鏈故障、改成直接畫｜default 沒啟用）、reason 沒啟用或部分退回的原因、parts 各部分有沒有套上。
// 後期鏈、AO、天空、風擺、單一材質各自退回，不會牽動其他部分；後期鏈故障後，到重新整理前都不再嘗試。
export function makeGfx(Q, { renderer, sky, scene, sun, hemi, bake, mobile, blocked = '' }) {
  const requested = gfxMode(Q), fault = Q.get('gfx.fault'), on = requested !== DEFAULT && !blocked, covers = id => on && GFX.layouts.includes(id);
  const odd = Q.get('gfx'), off = id => requested === DEFAULT ? odd && odd !== DEFAULT ? `不認得的 gfx 值「${odd.slice(0, 20)}」，維持原版（非故障）` : '' : blocked || `此場景不在 ${requested} 範圍（非故障）`;
  const idle = () => ({ requested, actual: DEFAULT, reason: off(), parts: null });
  if (!on) return { requested, windy: () => false, load: () => ({ prepare: null, decorate: null, done: idle }), apply: () => null, tick() {}, resize() {}, render: () => false, check: () => false };

  // 天空：只改天空球的太陽光暈常數，gfxK 進場景才是 1。錨點對不上就整個跳過
  const k = { value: 0 }, faults = []; let skyOn = false, env = scene.environment;
  const shadowOf = () => ({ radius: sun.shadow.camera.right, size: sun.shadow.mapSize.x, bias: sun.shadow.bias, normalBias: sun.shadow.normalBias }), base = { env, color: scene.fog.color.clone(), near: scene.fog.near, far: scene.fog.far, shadow: shadowOf() };
  const dome = sky.dome.material; if (GFX.sky.every(([a]) => dome.fragmentShader.split(a).length === 2)) {
    dome.fragmentShader = 'uniform float gfxK;' + GFX.sky.reduce((s, [a, b]) => s.replace(a, b), dome.fragmentShader); dome.uniforms.gfxK = k; dome.needsUpdate = true; k.value = 1; env = bake(); k.value = 0; skyOn = true;
  } else faults.push('太陽光暈未升級：天空著色器的常數對不上');
  // zelda 階的天空與日光
  const wantField = requested === FIELD, Z = GFX.zelda, zk = { value: 0 }, sunBase = { color: sun.color.clone(), intensity: sun.intensity }; let fieldBroken = '', field = null, K = GFX;
  if (wantField) {
    const tint = c => ({ value: new THREE.Color(c) }), U = { gfxZ: zk, gfxHz: tint(Z.look.fog.color), gfxMid: tint(Z.look.sky.mid), gfxTop: tint(Z.look.sky.top) }, skins = new Set(); sky.group.traverse(o => o.material && skins.add(o.material));
    const jobs = [...skins].map(m => [m, [...SKY_Z, ...(m === dome ? DOME_Z : []), ...FAR_Z.filter(([a]) => m.fragmentShader.includes(a))]]);
    if (skyOn && jobs.every(([m, l]) => l.every(([a]) => m.fragmentShader.split(a).length === 2))) for (const [m, l] of jobs) { m.fragmentShader = 'uniform float gfxZ;uniform vec3 gfxHz,gfxMid,gfxTop;' + l.reduce((s, [a, b]) => s.replace(a, b), m.fragmentShader); Object.assign(m.uniforms, U); m.needsUpdate = true; }
    else fieldBroken = '色票：天空著色器的常數對不上';
  }
  // 切換這一階的色票：on＝false 就是 aaa 的霧、日光、天空與調色
  const tone = on => { K = on ? Z.look : GFX; zk.value = +on; const f = on ? Z.look.fog : GFX.fog; scene.fog.near = f.near; scene.fog.far = f.far; scene.fog.color.set(f.color); sun.color.copy(sunBase.color); if (on) sun.color.set(Z.look.sun.color); sun.intensity = on ? Z.look.sun.intensity : sunBase.intensity; };
  const post = makePost(renderer, fault), seen = new WeakSet(); let active = false, broken = '', state = null, aoMats = [], swayMats = [];
  const shadow = s => { const q = sun.shadow, c = q.camera; if (q.mapSize.x !== s.size) { q.mapSize.set(s.size, s.size); q.map?.dispose(); q.map = null; } Object.assign(c, { left: -s.radius, right: s.radius, top: s.radius, bottom: -s.radius }); c.updateProjectionMatrix(); q.bias = s.bias; q.normalBias = s.normalBias; renderer.shadowMap.needsUpdate = true; };
  const explain = () => { if (!state || state.actual === DEFAULT) return; state.actual = broken ? 'direct' : field ? FIELD : MODE; state.parts.post = !broken; state.reason = [wantField && !field && `${FIELD} 階退回 ${MODE}：${state.lost || fieldBroken}`, broken && `後期鏈降級為直接繪製：${broken}`, ...faults, ...state.local].filter(Boolean).join('；'); };
  const down = why => { broken = why; post.free(); console.warn('gfx 後期鏈退回直接繪製：' + why); explain(); };
  // 整階退回 aaa：草與小物移除、地表換回 aaa 的著色器、色票還原。GPU 編譯失敗後，到重新整理前都不再試
  const drop = (f, why) => { f.meadow?.dispose(); f.revert?.(); f.parts.field = null; console.warn(`gfx ${FIELD} 階退回 ${MODE}：` + why); };
  // three 的材質若沒有自己的 envMap，envMapIntensity 會被 scene.environmentIntensity 蓋掉，所以這裡都明確掛上天空環境貼圖
  const lit = (m, strength) => { m.envMap = env; m.envMapIntensity = strength; };
  return {
    requested, windy: covers,
    // 載入一個場景：prepare 在蓋場景之前呼叫，回傳 { mats, tile }；decorate 在模型載完後呼叫；done 取得狀態
    load(L) {
      if (!covers(L.id)) return { prepare: null, decorate: null, done: idle };
      let bundle = null, lost = '', aoU = null; const local = [], parts = { post: !broken, sky: skyOn, ao: false, materials: [], wood: 0, sway: 0 }, patched = [], swayed = [];
      return {
        async prepare() {
          const T = makeTextures(mobile ? 512 : 1024), rough = makeRough(), G = GFX.ground, W = GFX.water, tl = new THREE.TextureLoader(), mats = {};
          const ground = (o, color) => { const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 1, roughnessMap: rough, ...o }); if (color) m.color.set(color); m.normalScale.setScalar(G.normal); lit(m, G.env); return m; };
          for (const c of ['grass', 'ashlar', 'rubble', 'plaster', 'timber', 'planks']) mats[c] = ground(T[c]);
          await Promise.all(['soda-dirt', 'soda-cobble', 'soda-stone'].map(async c => { // layout 自訂材質：照 layout.materials 的定義載同一批檔案
            const d = L.materials?.[c]; if (!d) return; const from = T[d.base || 'plaster'], o = { map: from?.map, normalMap: from?.normalMap };
            try {
              if (!from) throw new Error(`沒有內建材質 ${d.base}`);
              for (const q of ['map', 'normalMap']) if (d[q]) { const t = await Promise.race([tl.loadAsync(new URL(d[q], new URL(`../layouts/${L.id}.json`, import.meta.url)).href).catch(() => { throw new Error(`讀不到 ${d[q]}`); }), new Promise((_, no) => setTimeout(no, 15000, new Error(`${d[q]} 等待超過 15 秒`)))]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (q === 'map') { t.colorSpace = THREE.SRGBColorSpace; if (!d.normalMap) o.normalMap = null; } o[q] = t; }
              mats[c] = ground(o, d.color);
            } catch (e) { local.push(`材質 ${c} 沿用原版：${e.message}`); console.warn(`gfx 材質 ${c} 沿用原版：`, e); }
          }));
          const w = mats.water = new THREE.MeshStandardMaterial({ vertexColors: true, color: W.color, roughness: W.roughness, metalness: 0, transparent: true, opacity: .74, depthWrite: false, normalMap: T.ripple.normalMap }); w.normalScale.setScalar(W.normal); lit(w, W.env); // world.js 的 tick 會推動 mats.water 的水波，照常作用
          try { // AO：貼圖或插入點有問題就整組不套，材質照用
            if (fault === 'ao') throw new Error('測試：AO 貼圖生成失敗'); sound(AO_V, AO_F); const A = GFX.ao, t = makeAO(L), u = { gfxAO: { value: t }, gfxBox: { value: new THREE.Vector4(A.x[0], A.z[0], A.x[1], A.z[1]) }, gfxCap: { value: new THREE.Vector2(A.max, A.edge) } };
            aoU = u; for (const c of ['grass', 'soda-dirt', 'soda-cobble', 'soda-stone', 'rubble', 'ashlar']) if (mats[c]) { shade(mats[c], 'gfx-ao', AO_V, fault === 'ao-compile' ? [...AO_F, ['#include <map_fragment>', BREAK]] : AO_F, u); mats[c].gfxAO = t; patched.push(mats[c]); } parts.ao = true; // gfxAO 屬性：釋放場景時跟著材質一起釋放
          } catch (e) { local.push(`AO 沒有套用：${e.message}`); console.warn('gfx AO 沒有套用：', e); }
          parts.materials = Object.keys(mats);
          if (wantField) { // 地表混色接在 aaa 的材質後面：法線、粗糙度、AO 都照用，只換底色
            bundle = { parts }; parts.field = null; try {
              if (fieldBroken) throw new Error(fieldBroken); if (fault === 'import') throw new Error('測試：讀不到 meadow.js'); const M = await import('./meadow.js'), w = bundle.meadow = M.makeMeadow(L, { env, sun: SUN, mobile, fault, ao: aoU }), skins = [mats.grass, mats[Z.ground.dirt]]; if (!skins[1]) throw new Error(`地表：沒有材質 ${Z.ground.dirt}`);
              const P = [...(parts.ao ? AO_F : [['#include <common>', '\nvarying vec3 vGfxAt;varying float vGfxUp;']]), ...w.glsl, ...(fault === 'ground-compile' ? [['#include <map_fragment>', BREAK]] : [])]; sound(AO_V, P);
              const old = skins.map(m => [m, m.onBeforeCompile, m.customProgramCacheKey]); bundle.revert = () => { for (const [m, a, b] of old) { m.onBeforeCompile = a; m.customProgramCacheKey = b; m.needsUpdate = true; } }; // 記下 aaa 的著色器，退回時原樣裝回
              for (const m of skins) shade(m, 'gfx-zground' + (parts.ao ? '-ao' : ''), AO_V, P, { ...aoU, ...w.uniforms(luma(m.map)) });
            } catch (e) { lost = e.message; drop(bundle, lost); bundle = null; }
          }
          return { mats, tile: {} };
        },
        // 樹木的非葉材質調粗糙度與環境反射；豬牙草加風擺。葉材質（leaf_single 與受光版 *_lit）一律不碰
        decorate(group, W) {
          if (bundle) try { bundle.meadow.grow(W); parts.field = { ground: true, palette: true, grass: bundle.meadow.info }; } catch (e) { lost = '草：' + e.message; drop(bundle, lost); bundle = null; }
          try {
            const wood = new Set(), plants = new Map(); let swayOK = true; try { sound(SWAY_V); } catch (e) { swayOK = false; local.push(`豬牙草風擺沒有套用：${e.message}`); }
            for (const root of group.children) { const tree = /(broadleaf|ancient)-tree/.test(root.name), plant = /nepenthes/.test(root.name); if (!tree && !plant) continue; root.traverse(o => { const m = o.material; if (!o.isMesh || !m?.isMeshStandardMaterial) return; if (tree && !/^leaf_single|_lit$/.test(m.name)) wood.add(m); if (plant && swayOK) { if (!plants.has(m)) { const c = m.clone(); shade(c, 'gfx-sway', SWAY_V, [], WIND); plants.set(m, c); } o.material = plants.get(m); } }); }
            for (const m of wood) { m.roughness = GFX.wood.roughness; lit(m, GFX.wood.env); } swayed.push(...plants.values()); parts.wood = wood.size; parts.sway = plants.size;
          } catch (e) { local.push(`樹幹材質沒有升級：${e.message}`); console.warn('gfx 樹幹材質沒有升級：', e); }
        },
        done() { const s = { requested, actual: MODE, reason: '', parts, local }; Object.defineProperties(s, { lost: { value: lost }, enter: { value: () => { state = s; aoMats = patched; swayMats = swayed; field = bundle; if (wantField) tone(!!field); explain(); } } }); return s; }
      };
    },
    // 進出場景（main.js 的 mood）：套用或還原全域狀態。回傳這個場景的環境光 { hemi, env }，不在範圍內回傳 null
    apply(id, s) {
      active = covers(id); k.value = +active; scene.environment = active ? env : base.env; scene.fog.near = active ? GFX.fog.near : base.near; scene.fog.far = active ? GFX.fog.far : base.far; if (active) scene.fog.color.set(GFX.fog.color);
      if (wantField) { field?.meadow.dispose(); field = null; K = GFX; zk.value = 0; sun.color.copy(sunBase.color); }
      const S = GFX.shadow; shadow(active ? { ...S, size: mobile ? S.sizeMobile : S.size } : base.shadow); if (active) s?.enter?.(); else { state = null; aoMats = swayMats = []; post.free(); } return active ? GFX.light : null;
    },
    tick(t) { if (active) WIND.slWind.value.set(t, GFX.wind.amplitude, GFX.wind.frequency, 0); },
    resize() { post.resize(); },
    // 畫一幀。回傳 false＝這一幀沒有經過後期鏈，由呼叫端直接畫
    render(cam) { field?.meadow.update(cam); if (!active || broken) return false; const why = post.render(scene, cam, K); if (why) { down(why); return false; } return true; },
    // 每次畫完檢查新程式有沒有編譯失敗（three 不會丟例外）。有退回就回傳 true，由呼叫端立刻重畫
    check() {
      if (!active) return false; let back = false;
      for (const p of renderer.info.programs) {
        if (p.diagnostics?.runnable !== false || seen.has(p) || !p.cacheKey.includes('gfx-')) continue; seen.add(p); back = true; const d = p.diagnostics, log = [d.vertexShader.log, d.fragmentShader.log].find(s => /ERROR/i.test(s)), why = `GLSL ${log ? '編譯' : '連結'}失敗：${(log || d.programLog || '沒有訊息').replace(/\0/g, '').split('\n')[0].slice(0, 120)}`;
        if (p.cacheKey.includes('gfx-post-')) { if (!broken) down(why); }
        else if (/gfx-(meadow|zground)/.test(p.cacheKey)) { if (field) { fieldBroken = (p.cacheKey.includes('gfx-meadow') ? '草：' : '地表：') + why; drop(field, fieldBroken); field = null; tone(false); } }
        else if (p.cacheKey.includes('gfx-ao')) { if (state.parts.ao) { aoMats.forEach(plain); state.parts.ao = false; state.local.push(`AO 沒有套用：${why}`); console.warn('gfx AO 沒有套用：' + why); } }
        else if (p.cacheKey.includes('gfx-sway') && state.parts.sway) { swayMats.forEach(plain); state.parts.sway = 0; state.local.push(`豬牙草風擺沒有套用：${why}`); console.warn('gfx 豬牙草風擺沒有套用：' + why); }
      }
      if (back) explain(); return back;
    }
  };
}
