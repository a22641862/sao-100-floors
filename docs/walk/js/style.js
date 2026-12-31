// 街道＋室內手繪樣板（H-5/H-7）開關。預設 default：外觀和原本完全相同，不下載任何樣板貼圖；?style=sample 才把起始之鎮大道南段換成手繪貼圖。
// 街道只換材質：layout 資料、幾何形狀、碰撞都不動。範圍以外沿用原材質。
// 室內只有 room 指定的那一間：換表面材質，並改用 room.set 那組傢俱（碰撞與燈跟著傢俱走）。陳設是編排，無原作出處。
import * as THREE from '../vendor/three.module.min.js';
import { PIECES } from './furniture.js';

const DEFAULT = 'default';
// 範圍：大道南口到第一個巷口。zone 是地面與道具的 z 範圍；band 是巷口那道與路面齊平的收邊石，新舊鋪面在這裡交接
const SAMPLE = {
  layout: 'town-of-beginnings-avenue', buildings: ['tob-inn-hajimari', 'tob-item-shop', 'tob-weapon-shop', 'tob-smithy'], zone: [-54, 0], band: .6,
  // 貼圖都是 512²，木紋沿 u。ratio：貼圖直向一格的公尺數 ÷ 橫向，磚、瓦、板才不會變形
  files: { stone: .861, plaster: 1, roof: 1.1, planks: .838, timber: .47 },
  // 材質代號：貼圖、一格幾公尺（橫向）、底色、哪一面（不寫是單面）
  mats: {
    'st-stone': ['stone', 3.4, 0xfff6ea], 'st-block': ['stone', 5.2, 0xf0e2e4], 'st-road': ['stone', 3.6, 0xf2e2d6], 'st-walk': ['stone', 3, 0xffffff], 'st-slate': ['stone', 2.1, 0x899cae],
    'st-plaster': ['plaster', 4, 0xf4ece0], 'st-cream': ['plaster', 4, 0xf3e2c6], 'st-roof': ['roof', 1.9, 0xffffff], 'st-planks': ['planks', 1.3, 0xf0e4da], 'st-timber': ['timber', 1.8, 0xf2e8e0], 'st-cloth': ['plaster', 2.2, 0xffffff, THREE.DoubleSide],
    'in-plaster': ['plaster', 3.4, 0xfff0d8], 'in-planks': ['planks', 1.7, 0xd6dadc], 'in-timber': ['timber', 1.6, 0xdcdcda]
  },
  // 原材質 → 樣板材質
  building: { 'soda-stone': 'st-stone', 'soda-wall': 'st-plaster', 'soda-wall-cream': 'st-cream', 'soda-roof-terra': 'st-roof', 'soda-roof-slate': 'st-slate', ashlar: 'st-block', rubble: 'st-stone', plaster: 'st-plaster', timber: 'st-timber', planks: 'st-planks', cloth: 'st-cloth' },
  prop: { ashlar: 'st-block', timber: 'st-timber', planks: 'st-planks', cloth: 'st-cloth' },
  ground: { road: { setts: 'st-road' }, curb: { ashlar: 'st-stone' }, sidewalk: { ashlar: 'st-walk' } }, edge: { setts: 'st-block', ashlar: 'st-block' },
  // 室內樣板：哪一棟、用哪組傢俱、原材質 → 室內材質。貼圖和街道共用，不多下載
  room: { building: 'tob-item-shop', set: 'shop-sample', skin: { plaster: 'in-plaster', planks: 'in-planks', timber: 'in-timber', cloth: 'st-cloth' } }
};
export const STYLES = { sample: SAMPLE };
export const styleMode = Q => { const v = Q.get('style'); return v !== null && Object.hasOwn(STYLES, v) ? v : DEFAULT; };

// 交給 buildWorld 的樣板：mats／tile 併入材質表，其餘回答「這裡要換成哪一組」；不換時一律回傳 null
function skinOf(S, maps, room) {
  const mats = {}, tile = {}, [z0, z1] = S.zone;
  for (const [code, [file, metres, color, side]] of Object.entries(S.mats)) { mats[code] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .94, color, map: maps[file], side: side ?? THREE.FrontSide }); tile[code] = metres; }
  return {
    mats, tile, building: d => S.buildings.includes(d.id) ? S.building : null, room: d => room && d.id === S.room.building ? room : null, prop: p => p.position[1] > z0 && p.position[1] < z1 ? S.prop : null,
    // 把一塊地面沿 z 切開：[矩形, 替換表]
    lay(part, r) {
      return [[-Infinity, z0, null], [z0, z0 + S.band, S.edge], [z0 + S.band, z1, S.ground[part]], [z1, Infinity, null]].map(([a, b, skin]) => [{ ...r, z0: Math.max(r.z0, a), z1: Math.min(r.z1, b) }, skin]).filter(([q]) => q.z1 - q.z0 > 1e-6);
    }
  };
}

// 室內樣板的資料：傢俱組要存在、每一件都是認得的類型。有問題就丟出原因，只有室內維持現況
function roomOf(S, L) {
  const { building, set, skin } = S.room, items = L.furnitureSets?.[set]?.items; if (!L.buildings.some(b => b.id === building && b.enterable)) throw new Error(`找不到可進入的建築 ${building}`);
  if (!Array.isArray(items) || !items.length) throw new Error(`找不到傢俱組 ${set}`); const bad = items.find(i => !Object.hasOwn(PIECES, i.type) || !Array.isArray(i.at) || i.at.length !== 2 || !i.at.every(Number.isFinite)); if (bad) throw new Error(`傢俱組 ${set}：${bad.type} 的類型或 at 不對`);
  for (const code of Object.values(skin)) if (!S.mats[code]) throw new Error(`沒有材質 ${code}`); return { skin, items };
}

// 狀態：requested 網址要求、actual 實際、reason 沒換的原因、files 換上的檔名。
// 只要有一張貼圖讀不到，整段都留在原材質，不會新舊混用；室內共用這些貼圖，跟著留在現況。
// room：室內樣板的同一組狀態；室內資料有問題時只有室內退回，街道照換。
export function makeStyle(Q) {
  const requested = styleMode(Q), S = STYLES[requested];
  return {
    requested,
    // 載入一個場景：prepare 在蓋場景之前呼叫，回傳樣板或 null；不需要時 prepare 本身就是 null
    load(L) {
      const covered = !!S && S.layout === L.id; let on = false, error = '', room = null, roomError = '';
      const prepare = !covered ? null : async () => {
        const maps = {}, tl = new THREE.TextureLoader(), late = new Promise((_, no) => setTimeout(no, 15000, new Error('等待超過 15 秒')));
        const read = async ([name, ratio]) => {
          const t = await Promise.race([tl.loadAsync(new URL(`../assets/street/${name}.webp`, import.meta.url).href), late]).catch(e => { throw new Error(`${name}.webp${e?.message ? `（${e.message}）` : ''}`); });
          t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / ratio); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; maps[name] = t;
        };
        try { await Promise.all(Object.entries(S.files).map(read)); } catch (e) { error = `貼圖讀取失敗：${e.message}`; console.warn('街道樣板沿用原材質：', e); for (const t of Object.values(maps)) t.dispose(); return null; }
        on = true; try { room = roomOf(S, L); } catch (e) { roomError = `室內資料有誤：${e.message}`; console.warn('室內樣板沿用現況：', e); } return skinOf(S, maps, room);
      };
      return { prepare, done: () => ({ requested, actual: on ? requested : DEFAULT, files: on ? Object.keys(S.files).map(n => `${n}.webp`) : [], reason: !S || on ? '' : !covered ? `此場景不在 ${requested} 範圍（非故障）` : error, room: { requested, actual: room ? requested : DEFAULT, id: S?.room.building || '', items: room?.items.length || 0, reason: !S || room ? '' : !covered ? `此場景不在 ${requested} 範圍（非故障）` : on ? roomError : `街道樣板沒有換上（${error}）` } }) };
    }
  };
}
