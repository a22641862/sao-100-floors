// 環境對照版 C（H-4.1）。預設關閉；?env=c 才啟用，只作用在 ENV.layouts 列出的場景，離開該場景或拿掉參數就是原版環境。
// 套不上時（天空常數對不上、著色器編譯失敗）整組不套：天空著色器還原成原文，畫面就是原版環境，其他功能照常（W-GROUND-SAFE）。
import * as THREE from '../vendor/three.module.min.js';
import { failed, glslError } from './guard.js';
export const ENV = {
  layouts: ['horunka'],
  fog: { color: 0x9fc6e0, near: 25, far: 300 },                      // 原版 0xb9c3cf、70、900
  sun: { color: 0xffe4bc, intensity: 3.9 },                          // 原版 0xffdcae、3.7
  hemi: { sky: 0xb2d0f4, ground: 0x8c8468, intensity: .85 },         // 原版 0xc4d6ee、0x9a7d62、.75
  shadow: { intensity: .86 },                                        // 原版 1（柔邊由 PCFSoft 固定，沒有半徑可調）
  sky: [ // [原版常數, C 的值, 幾個著色器用到它]，換在天空著色器裡。每個著色器裡最多出現一次
    ['vec3(.60,.70,.80)', 'vec3(.50,.70,.88)', 3], ['vec3(1.,.80,.60)', 'vec3(.92,.86,.74)', 3], // 地平線：背光側、向光側（天空球、雲海、遠山共用）
    ['vec3(.20,.42,.68)', 'vec3(.09,.33,.78)', 1], ['vec3(.10,.25,.50)', 'vec3(.04,.17,.56)', 1], // 中空、天頂
    ['vec3(.62,.66,.76)', 'vec3(.66,.75,.90)', 1], ['vec3(1.05,.97,.88)', 'vec3(1.25,1.22,1.16)', 1] // 雲：暗部、亮部
  ]
};
const KEY = 'env-c-sky';
// 回傳 { apply(layoutId) => 是否套用、state(layoutId) => 狀態、check() => 畫完才發現編譯失敗、已還原 }。網址沒寫 env=c 時天空著色器完全不動
// 測試專用：env.fault=const 當作常數對不上、compile 弄壞天空著色器
export function makeEnv(Q, { sky, scene, sun, hemi, bake, renderer }) {
  const asked = Q.get('env') || 'a', on = asked === 'c', k = { value: 0 }, skins = new Set(), undo = []; let broken = '', env = null;
  const state = id => ({ requested: asked.slice(0, 20), actual: on && !broken && ENV.layouts.includes(id) ? 'c' : 'a', reason: asked === 'a' ? '' : !on ? '不認得的 env 值，維持原版環境（非故障）' : broken || (ENV.layouts.includes(id) ? '' : '此場景不在 env=c 範圍（非故障）') });
  if (!on) return { requested: asked, apply: () => false, state, check: () => false };
  const base = { env: scene.environment, near: scene.fog.near, far: scene.fog.far, sun: sun.color.clone(), sky: hemi.color.clone(), gnd: hemi.groundColor.clone(), sh: sun.shadow.intensity };
  const drop = why => { broken = why; k.value = 0; for (const f of undo.splice(0)) f(); if (sky.dome.parent !== sky.group) sky.group.add(sky.dome); console.warn('環境 C 沒有套用，維持原版環境：' + why); };
  const bad = () => renderer.info.programs.find(p => failed(p) && p.cacheKey.includes(KEY));
  sky.group.traverse(o => { if (o.material?.fragmentShader) skins.add(o.material); });
  try {
    // 先全部核對再動手：對不上，或已經替換過（常數會包在 mix() 裡），就一個都不換
    const fault = Q.get('env.fault'), list = fault === 'const' ? [...ENV.sky, ['vec3(env.fault)', '', 1]] : ENV.sky; if ([...skins].some(m => m.uniforms.envK)) throw new Error('天空著色器已經替換過');
    for (const [a, , n] of list) { const c = [...skins].map(m => m.fragmentShader.split(a).length - 1); if (Math.max(...c) > 1 || c.reduce((s, v) => s + v, 0) !== n) throw new Error(`天空著色器的常數對不上「${a}」`); }
    for (const m of skins) {
      const old = m.fragmentShader; undo.push(() => { m.fragmentShader = old; delete m.uniforms.envK; delete m.customProgramCacheKey; m.needsUpdate = true; });
      m.fragmentShader = 'uniform float envK;' + ENV.sky.reduce((s, [a, b]) => s.replace(a, `mix(${a},${b},envK)`), old) + (fault === 'compile' ? '\n#error env.fault\n' : ''); m.uniforms.envK = k; m.customProgramCacheKey = () => KEY; m.needsUpdate = true;
    }
    k.value = 1; env = bake(); k.value = 0; const p = bad(); if (p) throw new Error(glslError(p));
  } catch (e) { drop(e.message); }
  return {
    requested: asked, state,
    apply(id) {
      const on = !broken && ENV.layouts.includes(id), e = ENV; k.value = +on; scene.environment = on ? env : base.env; scene.fog.near = on ? e.fog.near : base.near; scene.fog.far = on ? e.fog.far : base.far;
      if (on) { sun.color.set(e.sun.color); hemi.color.set(e.hemi.sky); hemi.groundColor.set(e.hemi.ground); } else { sun.color.copy(base.sun); hemi.color.copy(base.sky); hemi.groundColor.copy(base.gnd); }
      sun.shadow.intensity = on ? e.shadow.intensity : base.sh; return on;
    },
    // 雲海與遠山要到第一次畫到才編譯。失敗就還原並回傳 true，由呼叫端重套光照、立刻重畫
    check() { const p = !broken && bad(); if (!p) return false; drop(glslError(p)); return true; }
  };
}
