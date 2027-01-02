// 地表著色器的安全回退（W-GROUND-SAFE）。地表由好到差排成幾階，任何一階套不上就往下一階退，最後一階是這個場景的原始地表：不改著色器，所以一定畫得出來。
// 只換材質與頂點顏色：高度、路徑、碰撞、燈、霧、天空、後期鏈、音訊都不經過這裡，失敗的嘗試不會留下任何東西。
import { sound } from './gfx.js';

export const failed = p => p.diagnostics?.runnable === false;
export const glslError = p => { const d = p.diagnostics, log = [d.vertexShader.log, d.fragmentShader.log].find(s => /ERROR/i.test(s)); return `GLSL ${log ? '編譯' : '連結'}失敗：${(log || d.programLog || '沒有訊息').replace(/\0/g, '').split('\n')[0].slice(0, 120)}`; };

// 測試專用：ground.fault=hook 當作找不到插入點、compile 弄壞著色器、link 讓頂點與片段對不起來
export function makeGround(Q, renderer) {
  const broken = new Map(); // 在顯示卡上編譯失敗的階 → 原因。到重新整理前都不再試
  return {
    fault: Q?.get('ground.fault') || '',
    // 確認每個插入點都恰好有一個，對不上就丟錯
    anchors(list) { sound([], this.fault === 'hook' ? [...list, ['#include <ground_fault>']] : list); },
    // tiers：[{ mode, key, use }]。key 是著色器識別字（最後一階不填）；use() 套上這一階，要全部準備好才動畫面，丟錯就是套不上。
    // 回傳狀態：requested 場景要求的階、actual 實際的階、reason 退回的原因；fall(why) 由現在這一階往下退
    load(tiers) {
      const state = { requested: tiers[0].mode, actual: '', reason: '' }, why = []; let i = 0;
      const settle = () => { for (; ; i++) { const t = tiers[i]; try { if (broken.has(t.mode)) throw new Error(broken.get(t.mode)); t.use(); state.actual = t.mode; break; } catch (e) { if (i === tiers.length - 1) throw e; why.push(`${t.mode}：${e.message}`); console.warn(`地表 ${t.mode} 退回 ${tiers[i + 1].mode}：${e.message}`); } } state.reason = why.join('；'); };
      const fall = reason => { if (i === tiers.length - 1) return; why.push(`${tiers[i].mode}：${reason}`); console.warn(`地表 ${tiers[i].mode} 退回 ${tiers[i + 1].mode}：${reason}`); i++; settle(); };
      Object.defineProperties(state, { fall: { value: fall }, key: { get: () => tiers[i].key } }); settle(); return state;
    },
    // 每次畫完檢查。three 要到第一次使用程式時才知道編譯結果，而且不會丟例外；有退回就回傳 true，由呼叫端立刻重畫
    check(state) {
      if (!state?.key) return false; const p = renderer.info.programs.find(p => failed(p) && p.cacheKey.includes(state.key)); if (!p) return false;
      const why = glslError(p); broken.set(state.actual, why); state.fall(why); return true;
    }
  };
}
