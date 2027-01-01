// 建築候選開關：把 layout 裡建築自帶的候選資料（variants）套上去比較，預設不套。哪幾棟有候選、候選值多少，全在 layout；這裡只認得開關名稱與它能改的那一個欄位。
// ?band=3m 不可進入的樓上外觀帶改用候選高度（bandHeight）；?window=view 二樓改用觀景窗（windows）。兩個互不影響，可以一起寫。
// 候選資料只要有一棟不合格，這個開關在整個場景都不套用，不會新舊混用；原因寫在狀態裡。
import { storeyErrors } from './layout.js';
const DEFAULT = 'default', SWITCHES = { band: { values: ['3m'], field: 'bandHeight' }, window: { values: ['view'], field: 'windows' } };

export function makeVariant(Q) {
  const wants = Object.entries(SWITCHES).map(([name, s]) => { const raw = Q.get(name); return { name, ...s, raw, on: s.values.includes(raw), requested: raw === null ? DEFAULT : raw.slice(0, 20) }; });
  return {
    requested: wants.map(w => [w.name, w.requested]),
    // 回傳 { L, state }：沒套用任何候選時 L 就是傳進來的那一份。state 每個開關一組：requested 網址要求、actual 實際、buildings 換了哪幾棟、reason 沒換的原因
    load(L) {
      const state = {};
      for (const { name, field, raw, on, requested } of wants) {
        const st = state[name] = { requested, actual: DEFAULT, buildings: [], reason: '' }; if (raw === null) continue; if (!on) { st.reason = '不認得的值，已忽略（非故障）'; continue; }
        const key = `${name}=${raw}`, picks = L.buildings.filter(b => !b.model && b.variants && Object.hasOwn(b.variants, key)); if (!picks.length) { st.reason = `此場景的 layout 沒有 ${key} 候選資料，維持現況（非故障）`; continue; }
        const next = new Map(), bad = [];
        for (const b of picks) { const v = b.variants[key]; if (!v || typeof v !== 'object' || Object.keys(v).some(k => k !== field && k !== '$comment') || v[field] == null) { bad.push(`建築 ${b.id}：候選 ${key} 要有 ${field}，也只能有這一項`); continue; } const d = { ...b, [field]: v[field] }, e = storeyErrors(d, L); if (e.length) bad.push(...e); else next.set(b.id, d); }
        if (bad.length) { st.reason = `候選資料有誤，全部維持現況：${bad.join('；')}`; console.warn(`${key} 沒有套用：${bad.join('；')}`); continue; }
        L = { ...L, buildings: L.buildings.map(b => next.get(b.id) || b) }; st.actual = requested; st.buildings = [...next].map(([id, d]) => ({ id, value: d[field] }));
      }
      return { L, state };
    }
  };
}
