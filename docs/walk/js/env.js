// 環境對照版 C（H-4.1）。預設關閉；?env=c 才啟用，只作用在 ENV.layouts 列出的場景，離開該場景或拿掉參數就是原版環境。
import * as THREE from '../vendor/three.module.min.js';
export const ENV = {
  layouts: ['horunka'],
  fog: { color: 0x9fc6e0, near: 25, far: 300 },                      // 原版 0xb9c3cf、70、900
  sun: { color: 0xffe4bc, intensity: 3.9 },                          // 原版 0xffdcae、3.7
  hemi: { sky: 0xb2d0f4, ground: 0x8c8468, intensity: .85 },         // 原版 0xc4d6ee、0x9a7d62、.75
  shadow: { intensity: .86 },                                        // 原版 1（柔邊由 PCFSoft 固定，沒有半徑可調）
  sky: [ // [原版常數, C 的值]，換在天空著色器裡
    ['vec3(.60,.70,.80)', 'vec3(.50,.70,.88)'], ['vec3(1.,.80,.60)', 'vec3(.92,.86,.74)'],   // 地平線：背光側、向光側
    ['vec3(.20,.42,.68)', 'vec3(.09,.33,.78)'], ['vec3(.10,.25,.50)', 'vec3(.04,.17,.56)'],   // 中空、天頂
    ['vec3(.62,.66,.76)', 'vec3(.66,.75,.90)'], ['vec3(1.05,.97,.88)', 'vec3(1.25,1.22,1.16)'] // 雲：暗部、亮部
  ]
};
// 回傳 (layoutId) => 是否套用；沒開就回傳 null，天空著色器完全不動
export function makeEnv(Q, { sky, scene, sun, hemi, bake }) {
  if (Q.get('env') !== 'c') return null; const k = { value: 0 }, hits = new Set();
  sky.group.traverse(o => { const m = o.material; if (!m?.fragmentShader) return; let s = m.fragmentShader; for (const [a, b] of ENV.sky) if (s.includes(a)) { s = s.split(a).join(`mix(${a},${b},envK)`); hits.add(a); } m.fragmentShader = 'uniform float envK;' + s; m.uniforms.envK = k; m.needsUpdate = true; });
  if (hits.size !== ENV.sky.length) throw new Error('環境 C：天空著色器的常數對不上'); const base = { env: scene.environment, near: scene.fog.near, far: scene.fog.far, sun: sun.color.clone(), si: sun.intensity, sky: hemi.color.clone(), gnd: hemi.groundColor.clone(), hi: hemi.intensity, sh: sun.shadow.intensity };
  k.value = 1; const env = bake(); k.value = 0;
  return id => {
    const on = ENV.layouts.includes(id), e = ENV; k.value = +on; scene.environment = on ? env : base.env; scene.fog.near = on ? e.fog.near : base.near; scene.fog.far = on ? e.fog.far : base.far;
    if (on) { sun.color.set(e.sun.color); hemi.color.set(e.hemi.sky); hemi.groundColor.set(e.hemi.ground); } else { sun.color.copy(base.sun); hemi.color.copy(base.sky); hemi.groundColor.copy(base.gnd); }
    sun.shadow.intensity = on ? e.shadow.intensity : base.sh; return on;
  };
}
