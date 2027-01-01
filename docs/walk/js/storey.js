// 挑高樣板開關。預設 default：什麼都不動。?storey=42 才把起始之宿的一樓層高與樓上層高都當成 4.2 m（layout 的 3.4 m 與預設 3 m 不改）。
// 在讀完 layout 之後、蓋場景之前換掉那一棟的參數，牆、窗、樓板、樓梯、樑、屋頂都由 building.js 照新參數長出來。不綁 style，可和 style、loft、furniture 任意併用。
// 傢俱的高度是寫死的，所以另外給 fit：吊燈跟著天花、窗簾跟著窗，被變長的樓梯口壓到的幾件往旁邊移。其餘傢俱不動。
import { stairwell } from './building.js';

const DEFAULT = 'default', WINDOW = .36, UPPER = 3; // WINDOW：樓上的窗台高是層高的 0.36 倍（building.js 的 facade）；UPPER：upperHeight 的預設值
const ROD = 3.2, SLAB = .12, BITE = .02; // 吊燈吊桿頂端的高度、天花板厚、吊桿插進天花的深度
const MODES = {
  42: {
    layout: 'town-of-beginnings-avenue', building: 'tob-inn-hajimari', height: 4.2,
    // 二樓要移位的傢俱，以原本的 at 對應。原因都是樓梯口往西多開 1.11 m
    move: {
      '0,-0.95': { at: [-.0653, -.95] }, // loft 的書架
      '0.0196,-0.9443': { at: [-.0089, -.9443], w: 1.1 }, // loft-sample 的斗櫃：衣櫃與護欄之間只剩 1.19 m，寬度由 1.2 m 收成 1.1 m；檯面小物同一個 at
      '0.0196,-1': { at: [-.0089, -1] }, // 斗櫃上方的畫框
      '0.1501,-0.9406': { at: [.1501, -.6825] } // 樓梯旁的行李：移到護欄外側
    }
  }
};

// 回傳 [傢俱, 抬高幾公尺]
const fitOf = ({ height, move }) => (storey, it) => {
  const q = storey === 2 && move[it.at.join()], item = q ? { ...it, at: q.at, ...(q.w && it.type === 'dresser' ? { w: q.w } : {}) } : it;
  return [item, it.type === 'chandelier' || it.type === 'lantern' ? height - SLAB + BITE - ROD : storey === 2 && it.type === 'curtains' ? (height - UPPER) * WINDOW : 0];
};

// 狀態：requested 網址要求、actual 實際、reason 沒換的原因
export function makeStorey(Q) {
  const raw = Q.get('storey'), S = raw !== null && Object.hasOwn(MODES, raw) ? MODES[raw] : null, requested = raw === null ? DEFAULT : raw.slice(0, 20);
  return {
    requested,
    // 載入一個場景：回傳蓋場景要用的 layout（不換時就是原本那一份，原物件一律不改）與狀態
    load(L) {
      const no = reason => ({ L, state: { requested, actual: DEFAULT, building: '', height: 0, reason } });
      if (raw === null) return no(''); if (!S) return no('不認得的值，已忽略（非故障）'); if (S.layout !== L.id) return no(`此場景不在 storey=${requested} 範圍（非故障）`);
      const old = L.buildings.find(b => b.id === S.building); if (!old?.upstairs) return no(`找不到有開放二樓的建築 ${S.building}`);
      const d = { ...old, storeyHeight: S.height, upperHeight: S.height, fit: fitOf(S) }; if (!stairwell(d).fits) return no(`層高 ${S.height} m 放不下室內樓梯`);
      return { L: { ...L, buildings: L.buildings.map(b => b === old ? d : b) }, state: { requested, actual: requested, building: S.building, height: S.height, reason: '' } };
    }
  };
}
