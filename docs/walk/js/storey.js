// 挑高開關的狀態。各層 4.2 m 已經寫在 layout 裡，是預設；?storey=42 保留給舊連結，寫不寫畫面都相同，這裡不改任何資料。
// load 原樣傳回 L，另附覆疊層要的三項：requested 網址要求、actual 實際、reason 說明。
const DEFAULT = 'default', MODES = { 42: { layout: 'town-of-beginnings-avenue', building: 'tob-inn-hajimari', height: 4.2 } };

export function makeStorey(Q) {
  const raw = Q.get('storey'), S = raw !== null && Object.hasOwn(MODES, raw) ? MODES[raw] : null, requested = raw === null ? DEFAULT : raw.slice(0, 20);
  return {
    requested,
    load(L) {
      const no = reason => ({ L, state: { requested, actual: DEFAULT, building: '', height: 0, reason } });
      if (raw === null) return no(''); if (!S) return no('不認得的值，已忽略（非故障）'); if (S.layout !== L.id) return no(`此場景不在 storey=${requested} 範圍（非故障）`);
      const d = L.buildings.find(b => b.id === S.building); if (!d?.upstairs) return no(`找不到有開放二樓的建築 ${S.building}`);
      if (d.storeyHeight !== S.height || d.upperHeight !== S.height) return no(`layout 的層高不是 ${S.height} m`);
      return { L, state: { requested, actual: requested, building: S.building, height: S.height, reason: '已是預設，加不加這個參數都相同' } };
    }
  };
}
