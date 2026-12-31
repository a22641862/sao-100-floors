// 木質版本（枝幹幾何＋樹皮）開關。預設 v4；?trunk=g1 把闊葉 a 換成 G1 接入候選，?trunk=g1uv 換成同一候選的樹皮 UV 修正版（uvfix），?trunk=g1uv2 再換成接縫修復候選（uvfix2），?trunk=g1uv2c 是 uvfix2 同一外觀、碰撞改成貼合樹幹的版本（uvfix2c），都只在 layouts 列出的場景。
// 做法是載入時改模型網址，layout 資料不動；和 leaf、shrub 等葉材質開關互不影響，可以同時使用。
export const TRUNK_DEFAULT = 'v4';
const G1 = { layouts: ['horunka'], from: /\/broadleaf-tree-a-v4(-lite)?\.glb$/, to: '/broadleaf-tree-a-g1s2-deep$1.glb', name: '闊葉 a v4' };
export const TRUNKS = { g1: G1, g1uv: { ...G1, to: '/broadleaf-tree-a-g1s2-deep-uvfix$1.glb' }, g1uv2: { ...G1, to: '/broadleaf-tree-a-g1s2-deep-uvfix2$1.glb' }, g1uv2c: { ...G1, to: '/broadleaf-tree-a-g1s2-deep-uvfix2c$1.glb' } };
export const trunkMode = Q => { const v = Q.get('trunk'); return v !== null && Object.hasOwn(TRUNKS, v) ? v : TRUNK_DEFAULT; };

// 狀態：requested 網址要求、actual 實際、reason 沒換的原因、trees 換上的棵數、files 換上的檔名。
// 只要有一個候選檔讀不到，整個場景都留在 v4，不會新舊混用。
export function makeTrunk(Q) {
  const requested = trunkMode(Q), T = TRUNKS[requested];
  return {
    requested,
    // 載入一個場景：prepare 交給 loadModels，先確認候選檔都讀得到，回傳 { map 改網址, ready 已讀好的模型 }；載完呼叫 done 取得狀態
    load(layout) {
      const covered = !!T && T.layouts.includes(layout); let trees = 0, files = [], error = '';
      const prepare = !covered ? null : async (urls, read) => {
        const swap = u => u.replace(T.from, T.to), hit = urls.filter(u => T.from.test(u)), ready = new Map();
        try { await Promise.all([...new Set(hit.map(swap))].map(async u => ready.set(u, await read(u)))); }
        catch (e) { error = `候選模型讀取失敗：${e.message}`; console.warn('木質版本沿用 v4：', e); return null; }
        trees = hit.length; files = [...ready.keys()].map(u => u.split('/').at(-1)).sort(); return { map: swap, ready };
      };
      return { prepare, done: () => ({ requested, actual: trees ? requested : TRUNK_DEFAULT, trees, files, reason: !T || trees ? '' : !covered ? `此場景不在 ${requested} 範圍（非故障）` : error || `場景裡沒有${T.name}（非故障）` }) };
    }
  };
}
