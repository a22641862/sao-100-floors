// 街道＋室內手繪樣板（H-5/H-7）開關。預設 default：外觀和原本完全相同，不下載任何樣板貼圖；?style=sample 才把起始之鎮全鎮換成手繪貼圖。
// 街道只換材質：layout 資料、幾何形狀、碰撞都不動。glTF 模型（黑鐵宮、南門、轉移門）、圍牆與草地沿用原材質。
// 室內只有 rooms 指定的店：換表面材質，並改用該店 set 那組傢俱（碰撞與燈跟著傢俱走）。storey: 2 是二樓，和一樓互不影響。陳設是編排，無原作出處。
// 子開關 ?loft=sample（要搭配 style=sample）：起始之宿二樓才換成客房樣板；不寫時二樓維持原樣。
// 傢俱組裡 dense: true 的陳設是密度增量：跟著該間既有的開關出現，模型每間一個檔（rooms 的 dense）。讀不到或資料有誤時只拿掉那一間的增量，其餘照換。
// 再加 center: true 的是中央填充（展示台、長桌、地毯與上面的小物）：同一個開關，另有自己的模型檔（rooms 的 center），讀不到或資料有誤時只拿掉那一間的中央組。檯面小物沿用 dense 那個檔的件，所以 dense 檔讀不到時中央組也不擺。
// 子開關 ?furniture=v2（要搭配 style=sample）：goods 的那間店，瓶罐、布、書、陶罐與櫃台背面改用模型（goods.js）。擺位與碰撞和 v1 相同；不寫就是 v1。
import * as THREE from '../vendor/three.module.min.js';
import { PIECES } from './furniture.js';

const DEFAULT = 'default';
// zone 是大道路面的 z 範圍；band 是兩端（南門下、水池公園口）與 seams 用的收邊石寬度，都和路面齊平。seams：[x0, x1, z0, z1]，兩種鋪面在廣場口、側街口、街尾交接的地方
const SAMPLE = {
  layout: 'town-of-beginnings-avenue', zone: [-192, 0], band: .6,
  seams: [[-8, 8, -232.1, -231.5], [22, 22.6, -218.25, -205.25], [-22.6, -22, -218.25, -205.25], [85.4, 86, -218.25, -205.25], [-86, -85.4, -218.25, -205.25]],
  // 貼圖都是 512²，木紋沿 u。ratio：貼圖直向一格的公尺數 ÷ 橫向，磚、瓦、板才不會變形
  files: { stone: .861, plaster: 1, terracotta: 1, planks: .838, timber: .47 },
  // 材質代號：貼圖、一格幾公尺（橫向）、底色、哪一面（不寫是單面）。terracotta 橫向 8 片瓦、直向 10 排，2.4 m 一格＝每片寬 0.30 m、露出 0.24 m；st-slate 是原本石板瓦的屋頂，同一張陶瓦壓成深褐的舊瓦
  mats: {
    'st-stone': ['stone', 3.4, 0xfff6ea], 'st-block': ['stone', 5.2, 0xf0e2e4], 'st-road': ['stone', 3.6, 0xf2e2d6], 'st-walk': ['stone', 3, 0xffffff], 'st-court': ['stone', 2.6, 0xe0dce2],
    'st-plaster': ['plaster', 4, 0xf4ece0], 'st-cream': ['plaster', 4, 0xf3e2c6], 'st-roof': ['terracotta', 2.4, 0xffffff], 'st-slate': ['terracotta', 2.4, 0xb8c4cc], 'st-planks': ['planks', 1.3, 0xf0e4da], 'st-timber': ['timber', 1.8, 0xf2e8e0], 'st-cloth': ['plaster', 2.2, 0xffffff, THREE.DoubleSide],
    'in-plaster': ['plaster', 3.4, 0xfff0d8], 'in-planks': ['planks', 1.7, 0xd6dadc], 'in-timber': ['timber', 1.6, 0xdcdcda], 'in-floor': ['floor-light', 1.9, 0xd8d0c6]
  },
  // 原材質 → 樣板材質
  building: { 'soda-stone': 'st-stone', 'soda-wall': 'st-plaster', 'soda-wall-cream': 'st-cream', 'soda-roof-terra': 'st-roof', 'soda-roof-slate': 'st-slate', ashlar: 'st-block', rubble: 'st-stone', plaster: 'st-plaster', timber: 'st-timber', planks: 'st-planks', cloth: 'st-cloth' },
  prop: { ashlar: 'st-block', timber: 'st-timber', planks: 'st-planks', cloth: 'st-cloth' },
  ground: { road: { setts: 'st-road' }, curb: { ashlar: 'st-stone' }, sidewalk: { ashlar: 'st-walk' } }, edge: { setts: 'st-block', ashlar: 'st-block', 'soda-stone': 'st-block', 'soda-cobble': 'st-block' },
  plaza: { 'soda-stone': 'st-walk', 'soda-cobble': 'st-court', ashlar: 'st-stone', rubble: 'st-stone' }, // 廣場、平台、台階
  // 室內樣板：哪一棟、用哪組傢俱。skin 是原材質 → 室內材質（和街道共用貼圖），floor 是地板材質；files 是室內專用貼圖，讀不到時只有室內退回
  rooms: [{ building: 'tob-item-shop', set: 'shop-sample', goods: true, dense: 'density-shop.glb', center: 'center-shop.glb' }, { building: 'tob-weapon-shop', set: 'weapons-sample', dense: 'density-weapons.glb', center: 'center-weapons.glb' }],
  loft: { building: 'tob-inn-hajimari', storey: 2, set: 'loft-sample', dense: 'density-loft.glb', center: 'center-loft.glb' }, // 只有 ?loft=sample 才加進來
  room: { files: { 'floor-light': .8 }, floor: 'in-floor', skin: { plaster: 'in-plaster', planks: 'in-planks', timber: 'in-timber', cloth: 'st-cloth' } }
};
export const STYLES = { sample: SAMPLE };
export const styleMode = Q => { const v = Q.get('style'); return v !== null && Object.hasOwn(STYLES, v) ? v : DEFAULT; };

const keyOf = (id, storey) => storey === 2 ? `${id}#2` : id;
// 交給 buildWorld 的樣板：mats／tile 併入材質表，其餘回答「這裡要換成哪一組」；不換時一律回傳 null。rooms：建築 id（二樓加 #2）→ 室內樣板
function skinOf(S, maps, rooms, goods, dense) {
  const mats = { ...goods?.mats, ...dense }, tile = {}, [z0, z1] = S.zone, w = S.band;
  for (const [code, [file, metres, color, side]] of Object.entries(S.mats)) { if (!maps[file]) continue; mats[code] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .94, color, map: maps[file], side: side ?? THREE.FrontSide }); tile[code] = metres; }
  return {
    mats, tile, plaza: S.plaza, edge: S.edge, deck: S.building, seams: S.seams.map(([a, b, c, d]) => ({ x0: a, x1: b, z0: c, z1: d })), building: () => S.building, room: (d, storey) => rooms.get(keyOf(d.id, storey)) || null, prop: () => S.prop,
    // 把一塊大道地面沿 z 切開：[矩形, 替換表]
    lay(part, r) {
      return [[z0, z0 + w, S.edge], [z0 + w, z1 - w, S.ground[part]], [z1 - w, z1, S.edge]].map(([a, b, skin]) => [{ ...r, z0: Math.max(r.z0, a), z1: Math.min(r.z1, b) }, skin]).filter(([q]) => q.z1 - q.z0 > 1e-6);
    }
  };
}

// 一間室內樣板的資料：傢俱組要存在、每一件都是認得的類型。有問題就丟出原因，只有這一間維持現況
function roomOf(S, L, { building, set, storey }) {
  const { skin, floor } = S.room, all = L.furnitureSets?.[set]?.items, items = Array.isArray(all) ? all.filter(i => !i.dense && !i.center) : all; if (!L.buildings.some(b => b.id === building && b.enterable)) throw new Error(`找不到可進入的建築 ${building}`); if (storey === 2 && !L.buildings.find(b => b.id === building).upstairs) throw new Error(`${building} 沒有開放二樓`);
  if (!Array.isArray(items) || !items.length) throw new Error(`找不到傢俱組 ${set}`); const bad = items.find(i => !Object.hasOwn(PIECES, i.type) || !Array.isArray(i.at) || i.at.length !== 2 || !i.at.every(Number.isFinite)); if (bad) throw new Error(`傢俱組 ${set}：${bad.type} 的類型或 at 不對`);
  for (const code of [floor, ...Object.values(skin)]) if (!S.mats[code]) throw new Error(`沒有材質 ${code}`); return { skin, floor, items, extra: all.filter(i => i.dense && !i.center), mid: all.filter(i => i.center) };
}
// 密度增量與中央組的資料檢查：類型、擺位、模型件名、告示文字。有問題就丟出原因，只有這一間的這一組不擺
function denseOf(extra, names, label = '密度增量') {
  const good = i => Object.hasOwn(PIECES, i.type) && Array.isArray(i.at) && i.at.length === 2 && i.at.every(Number.isFinite) && (i.type !== 'signboard' || typeof i.note === 'string' && i.note.trim() && i.note.length <= 120) && (i.type !== 'goods' || Array.isArray(i.list)), bad = extra.find(i => !good(i)); if (bad) throw new Error(`${label}：${bad.type} 的資料不對`);
  for (const i of extra) for (const q of i.list || []) if (!names.has(q[0]) || !q.slice(1, 4).every(Number.isFinite) || q.length < 4) throw new Error(`${label}：沒有模型 ${q[0]}，或擺位不對`);
}

// 狀態：requested 網址要求、actual 實際、reason 沒換的原因、files 換上的檔名。
// 街道的貼圖只要有一張讀不到，整鎮都留在原材質，不會新舊混用；室內共用這些貼圖，跟著留在現況。
// rooms：每間室內樣板各一組同樣的狀態。室內專用貼圖讀不到時，用到它的室內退回；某一間資料有誤時只有那一間退回。街道都照換。
export function makeStyle(Q) {
  const requested = styleMode(Q), S = STYLES[requested], wanted = Q.get('furniture') === 'v2' ? 'v2' : 'v1', loftWanted = Q.get('loft') === 'sample' ? 'sample' : DEFAULT;
  return {
    requested,
    // 載入一個場景：prepare 在蓋場景之前呼叫，回傳樣板或 null；不需要時 prepare 本身就是 null
    load(L) {
      const covered = !!S && S.layout === L.id, rooms = new Map(), roomError = {}, dense = new Map(), center = new Map(); let on = false, error = '', goods = null, goodsError = '';
      const prepare = !covered ? null : async () => {
        const tl = new THREE.TextureLoader(), late = new Promise((_, no) => setTimeout(no, 15000, new Error('等待超過 15 秒')));
        const read = async (maps, [name, ratio]) => {
          const t = await Promise.race([tl.loadAsync(new URL(`../assets/street/${name}.webp`, import.meta.url).href), late]).catch(e => { throw new Error(`${name}.webp${e?.message ? `（${e.message}）` : ''}`); });
          t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / ratio); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; maps[name] = t;
        };
        // 兩組一起下載、各自回報：回傳 [貼圖, 錯誤]
        const group = async files => { const maps = {}, r = await Promise.allSettled(Object.entries(files).map(f => read(maps, f))), bad = r.find(q => q.status === 'rejected'); if (bad) for (const t of Object.values(maps)) t.dispose(); return bad ? [{}, bad.reason] : [maps, null]; };
        const model = wanted === 'v2' ? Promise.race([import('./goods.js').then(m => m.loadGoods()), late]).catch(e => { goodsError = `模型讀取失敗：${e.message}`; console.warn('傢俱 v2 沿用 v1：', e); return null; }) : null;
        const list = loftWanted === DEFAULT ? S.rooms : [...S.rooms, S.loft], pack = key => Promise.all(list.map(r => Promise.race([import('./goods.js').then(m => m.loadDense(r[key])), late]).catch(e => ({ file: r[key], error: `模型讀取失敗：${e.message}` }))));
        const [[maps, bad], [inner, innerBad], kit, kits, cores] = await Promise.all([group(S.files), group(S.room.files), model, pack('dense'), pack('center')]);
        if (bad) { error = `貼圖讀取失敗：${bad.message}`; console.warn('街道樣板沿用原材質：', bad); for (const t of Object.values(inner)) t.dispose(); return null; }
        on = true; if (innerBad) console.warn('室內樣板沿用現況：', innerBad);
        for (const r of list) if (innerBad) roomError[keyOf(r.building, r.storey)] = `室內貼圖讀取失敗：${innerBad.message}`; else try { rooms.set(keyOf(r.building, r.storey), roomOf(S, L, r)); } catch (e) { roomError[keyOf(r.building, r.storey)] = `室內資料有誤：${e.message}`; console.warn(`室內樣板 ${r.building} 沿用現況：`, e); }
        if (kit) for (const r of S.rooms) if (r.goods && rooms.has(r.building)) { goods = kit; rooms.get(r.building).goods = kit.put; }
        // 密度增量：接在該間原本的陳設後面。各檔的圖集相同，材質共用第一份，不多佔 draw call
        let shared = null; const share = k => { if (!shared) shared = k.mats; else if (k.mats !== shared) for (const m of Object.values(k.mats)) { m.map.dispose(); m.dispose(); } };
        list.forEach((r, i) => { const id = keyOf(r.building, r.storey), room = rooms.get(id), k = kits[i], st = { file: k.file, actual: DEFAULT, items: 0, pieces: 0, reason: '' }; dense.set(id, st); if (!room) { st.reason = roomError[id]; return; } if (!room.extra.length) { st.reason = '沒有密度增量資料（非故障）'; return; }
          try { if (k.error) throw new Error(k.error); denseOf(room.extra, k.names); room.items = [...room.items, ...room.extra]; room.dense = k.put; share(k); st.actual = requested; st.items = room.extra.length; st.pieces = room.extra.reduce((n, q) => n + (q.list?.length || 1), 0); } catch (e) { st.reason = e.message; console.warn(`密度增量 ${id} 不擺：`, e); } });
        // 中央組：接在最後面，同一個 put 依件名分給兩個檔
        list.forEach((r, i) => { const id = keyOf(r.building, r.storey), room = rooms.get(id), k = kits[i], c = cores[i], st = { file: c.file, actual: DEFAULT, items: 0, pieces: 0, reason: '' }; center.set(id, st); if (!room) { st.reason = roomError[id]; return; } if (!room.mid.length) { st.reason = '沒有中央組資料（非故障）'; return; }
          try { if (c.error) throw new Error(c.error); if (k.error) throw new Error(`檯面小物要用的 ${k.file} 沒有讀到`); denseOf(room.mid, new Set([...k.names, ...c.names]), '中央組'); room.items = [...room.items, ...room.mid]; room.dense = (b, n, ...a) => (c.names.has(n) ? c : k).put(b, n, ...a); share(k); share(c); st.actual = requested; st.items = room.mid.length; st.pieces = room.mid.reduce((n, q) => n + (q.list?.length || 1), 0); } catch (e) { st.reason = e.message; console.warn(`中央組 ${id} 不擺：`, e); } });
        return skinOf(S, { ...maps, ...inner }, rooms, goods, shared);
      };
      const away = `此場景不在 ${requested} 範圍（非故障）`;
      const stateOf = ({ building, storey }) => { const id = keyOf(building, storey), r = rooms.get(id), none = { file: '', actual: DEFAULT, items: 0, pieces: 0, reason: !covered ? away : `街道樣板沒有換上（${error}）` }; return { id, requested, actual: r ? requested : DEFAULT, files: r ? Object.keys(S.room.files).map(n => `${n}.webp`) : [], items: r?.items.length || 0, reason: r ? '' : !covered ? away : on ? roomError[id] : `街道樣板沒有換上（${error}）`, dense: dense.get(id) || none, center: center.get(id) || none }; };
      return { prepare, done: () => ({ requested, actual: on ? requested : DEFAULT, files: on ? Object.keys(S.files).map(n => `${n}.webp`) : [], reason: !S || on ? '' : !covered ? away : error,
        furniture: { requested: wanted, actual: goods ? 'v2' : 'v1', files: goods ? [goods.file] : [], pieces: goods?.pieces || 0, reason: goods || wanted === 'v1' ? '' : !S ? '要搭配 style=sample（非故障）' : !covered ? away : goodsError || '道具店的室內樣板沒有換上' },
        loft: loftWanted === DEFAULT || !S ? { requested: loftWanted, actual: DEFAULT, files: [], items: 0, reason: loftWanted === DEFAULT ? '' : '要搭配 style=sample（非故障）' } : stateOf(S.loft),
        rooms: (S?.rooms || []).map(stateOf) }) };
    }
  };
}
