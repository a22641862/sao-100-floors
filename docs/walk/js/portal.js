import { spread, FLAT, REST } from './terrain.js';
// 傳送門的純資料判定：格式檢查、人在哪座門裡、落點能不能站。外觀不歸這裡管。
const num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);
export function portalErrors(L) {
  const err = [], ids = new Set(); if (L.portals == null) return err; if (!Array.isArray(L.portals)) return ['portals 要是陣列'];
  L.portals.forEach((d, i) => {
    const n = `傳送門 ${d.id || `第 ${i + 1} 座`}`, t = d.target || {};
    if (!d.id || ids.has(d.id)) err.push(`${n}：id 缺少或重複`); ids.add(d.id);
    if (!num(d.position, 2)) err.push(`${n}：position 要是 [x, z]`);
    if (!(d.trigger?.radius >= .5 && d.trigger.radius <= 10)) err.push(`${n}：trigger.radius 要在 0.5～10 m`);
    if (d.activate != null && !['use', 'step'].includes(d.activate)) err.push(`${n}：activate 只能是 use 或 step`);
    if (typeof t.layout !== 'string' || !/^[\w-]+$/.test(t.layout)) err.push(`${n}：target.layout 要填目標 layout 的 id（英數、底線、連字號）`);
    if (!num(t.position, 2)) err.push(`${n}：target.position 要是 [x, z]`);
    if (t.yaw != null && !Number.isFinite(t.yaw)) err.push(`${n}：target.yaw 要是數字（度）`);
  });
  return err;
}
const inside = (d, x, z) => { const r = Math.hypot(d.position[0] - x, d.position[1] - z); return r < d.trigger.radius ? r : -1; };
// 玩家所在的傳送門（同一層才算），最近的優先
export function portalAt(L, W, P) {
  let best = null; for (const d of L.portals || []) { const r = inside(d, P.p.x, P.p.z); if (r >= 0 && Math.abs(W.heightAt(...d.position) - P.y) < 1.5 && (!best || r < best.dist)) best = { d, dist: r }; }
  return best;
}
// 落點要在地面上、站得下、而且在所有觸發範圍外；沒問題回傳空字串
export function landingError(L, W, t, cfg) {
  const [x, z] = t.position, at = `${L.id} 的落點 [${x}, ${z}]`, y = W.heightAt(x, z), p = { x, z }, c = cfg.player;
  if (y < -10) return `${at} 不在地面上`;
  if (W.field && W.field.height(x, z) !== null) { const gap = spread((a, b) => W.heightAt(a, b, y + c.step), x, z, REST); if (gap > FLAT) return `${at} 周圍 ${REST} m 內高差 ${gap.toFixed(2)} m，不是平地，請在 ${L.id} 加 pad 整平`; }
  W.colliders.resolve(p, c.radius, y + c.step, y + c.clearance, y + c.step); if (Math.hypot(p.x - x, p.z - z) > .01) return `${at} 被建築或物件擋住`;
  const g = (L.portals || []).find(d => inside(d, x, z) >= 0 && Math.abs(W.heightAt(...d.position) - y) < 1.5); return g ? `${at} 在傳送門 ${g.id} 的觸發範圍內` : '';
}
