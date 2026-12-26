// 高度區的純計算：平台、台階、坡道。高度一律從路面（0）算起，單位公尺。
// 台階與坡道的局部座標：腳在 +Z、頂在 -Z，rotation 0 就是面朝南、往北走上去。
const rad = d => (d || 0) * Math.PI / 180;
const make = (kind, d, i) => { const yaw = rad(d.rotation); return { kind, d, i, x: d.centre[0], z: d.centre[1], hx: d.size[0] / 2, hz: d.size[1] / 2, yaw, c: Math.cos(yaw), s: Math.sin(yaw), from: kind === 'platform' ? 0 : d.from || 0, to: kind === 'platform' || kind === 'deck' ? d.height : d.to }; };
export const deckList = L => (L.decks || []).map((d, i) => make('deck', d, i));
export const covers = (r, x, z) => { const [a, b] = toLocal(r, x, z); return Math.abs(a) <= r.hx + 1e-6 && Math.abs(b) <= r.hz + 1e-6; };
export const deckThickness = d => d.thickness || .3;
export const raisedList = L => [...(L.platforms || []).map((d, i) => make('platform', d, i)), ...(L.stairs || []).map((d, i) => make('stairs', d, i)), ...(L.ramps || []).map((d, i) => make('ramp', d, i))];
export const toLocal = (r, x, z) => { const dx = x - r.x, dz = z - r.z; return [dx * r.c - dz * r.s, dx * r.s + dz * r.c]; };
export const toWorld = (r, x, z) => [r.x + x * r.c + z * r.s, r.z - x * r.s + z * r.c];
export const slopeAt = (r, lz) => r.kind === 'platform' || r.kind === 'deck' ? r.to : r.from + (r.to - r.from) * Math.min(1, Math.max(0, (r.hz - lz) / (2 * r.hz)));
// 這一點最高的高度區；沒有就回傳 null
export function raisedAt(list, x, z) { let h = null; for (const r of list) { const [a, b] = toLocal(r, x, z); if (Math.abs(a) <= r.hx + 1e-6 && Math.abs(b) <= r.hz + 1e-6) { const y = slopeAt(r, b); if (h === null || y > h) h = y; } } return h; }
export const boxOf = r => { const w = r.hx * Math.abs(r.c) + r.hz * Math.abs(r.s), d = r.hx * Math.abs(r.s) + r.hz * Math.abs(r.c); return { x0: r.x - w, x1: r.x + w, z0: r.z - d, z1: r.z + d }; };
export const stepCount = r => r.d.steps || Math.max(1, Math.round((r.to - r.from) / .17));

export function heightErrors(L, overlaps, footprint) {
  const err = [], num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite), NAME = { platforms: '平台', decks: '樓板', stairs: '台階', ramps: '坡道' };
  for (const k of Object.keys(NAME)) for (const [i, d] of (L[k] || []).entries()) {
    const n = `${k} 第 ${i + 1} 個（${NAME[k]}）`; if (!num(d.centre, 2) || !num(d.size, 2) || !d.size.every(v => v > 0)) { err.push(`${n}：要有 centre [x, z] 與 size`); continue; }
    if (typeof d.material !== 'string') err.push(`${n}：缺 material（材質代號）`);
    if (k === 'platforms') { if (!(d.height >= .2 && d.height <= 40)) err.push(`${n}：height 要在 0.2～40 m`); continue; }
    if (k === 'decks') { const th = deckThickness(d); if (!(d.height >= .4 && d.height <= 60)) err.push(`${n}：height 要在 0.4～60 m`); if (!(th >= .1 && th <= 1 && th < d.height)) err.push(`${n}：thickness 要在 0.1～1 m，而且小於 height`); if (d.rails && !(Array.isArray(d.rails) && d.rails.every(s => ['front', 'back', 'left', 'right'].includes(s)))) err.push(`${n}：rails 只能填 front、back、left、right`); continue; }
    const from = d.from || 0, rise = d.to - from; if (!(from >= 0 && rise > 0)) { err.push(`${n}：to 要大於 from（公尺）`); continue; }
    const max = k === 'stairs' ? .8 : .5; if (rise / d.size[1] > max + 1e-9) err.push(`${n}：太陡，升高 ${rise} m 至少要 ${(rise / max).toFixed(1)} m 長（size 第 2 個數）`);
    if (k === 'stairs' && d.steps != null) { const h = rise / d.steps; if (!Number.isInteger(d.steps) || d.steps < 1 || h > .25) err.push(`${n}：steps 要是整數，且每階不高於 0.25 m`); }
  }
  if (err.length) return err;
  const list = raisedList(L), decks = deckList(L), tag = r => `${r.kind === 'ramp' ? 'ramps' : r.kind} 第 ${r.i + 1} 個`;
  for (const r of list) if (r.kind !== 'platform') {
    const others = list.filter(q => q !== r), end = (z, want, what) => { const q = toWorld(r, 0, z), h = raisedAt(others, ...q) ?? 0; if (Math.abs(h - want) > .3 && !decks.some(t => covers(t, ...q) && Math.abs(t.to - want) <= .3)) err.push(`${tag(r).replace('platform', 'platforms')}：${what}高度是 ${want}，但接到的地方高度是 ${+h.toFixed(2)}`); };
    end(r.hz + .15, r.from, '底端'); end(-r.hz - .15, r.to, '頂端');
  }
  for (const b of L.buildings || []) { if (!num(b.position, 2) || !num(b.size, 2)) continue; const f = footprint(b), c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    for (const r of list) { if (!overlaps({ x: r.x, z: r.z, hx: r.hx - .02, hz: r.hz - .02, yaw: r.yaw }, f)) continue;
      if (r.kind !== 'platform') err.push(`建築 ${b.id}：壓到 ${tag(r)}`);
      else if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([u, v]) => { const [a, e] = toLocal(r, f.x + u * f.hx * c + v * f.hz * s, f.z - u * f.hx * s + v * f.hz * c); return Math.abs(a) > r.hx + .02 || Math.abs(e) > r.hz + .02; })) err.push(`建築 ${b.id}：只有一部分在 platforms 第 ${r.i + 1} 個上，要整棟放上去或完全移開`); } }
  for (const b of L.buildings || []) if (!b.model && num(b.position, 2) && num(b.size, 2)) for (const r of decks) if (overlaps({ x: r.x, z: r.z, hx: r.hx - .02, hz: r.hz - .02, yaw: r.yaw }, footprint(b))) err.push(`建築 ${b.id}：和 decks 第 ${r.i + 1} 個重疊；樓板要貼在牆外，室內二樓請用 upstairs`);
  return err;
}
