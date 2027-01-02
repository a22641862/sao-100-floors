// 高度場地形的純計算（不依賴 three.js）：特徵清單 → 網格頂點高度 → 高度與坡度查詢、資料檢查。
// 查詢高度和畫面用同一組三角形，所以腳底和看到的地面一定一致。
const rad = d => d * Math.PI / 180, clamp = v => Math.max(0, Math.min(1, v)), smooth = t => t * t * (3 - 2 * t);
export const MAX_SLOPE = 40, STEEP = Math.tan(rad(MAX_SLOPE + .01)); // 超過這個坡度就走不上去
export const LOW = -8, HIGH = 30, DEEP = .6, BLEND = 4, FLAT = .05; // 高度範圍、水深上限、path／pad 外圍接回原地形的寬度、「平地」容許的高差
export const CELLS = [1, 2, 4], EDGE = 12, REST = 1; // REST：起點與落點周圍要平坦的半徑
const TYPES = ['hill', 'basin', 'valley', 'path', 'pad'], LAST = ['path', 'pad'];

// 固定的雜湊噪聲，範圍 -1～1。演算法不可再改，否則舊地圖會變形。
function hash(ix, iz, seed) { let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1274126177) | 0; h = Math.imul(h ^ h >>> 13, 1103515245); h = Math.imul(h ^ h >>> 16, 1540483477); return ((h ^ h >>> 15) >>> 0) / 4294967295 * 2 - 1; }
function noiseAt(x, z, n) {
  const u = x / n.wavelength, v = z / n.wavelength, i = Math.floor(u), j = Math.floor(v), a = smooth(u - i), b = smooth(v - j), s = n.seed | 0;
  return n.amplitude * ((hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b);
}
// 點到折線每一段的 [距離, 沿線里程]
function along(points, x, z) {
  const out = []; let s = 0;
  for (let i = 0; i < points.length - 1; i++) { const [ax, az] = points[i], dx = points[i + 1][0] - ax, dz = points[i + 1][1] - az, l = Math.hypot(dx, dz), t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l)); out.push([Math.hypot(x - ax - dx * t, z - az - dz * t), s + l * t]); s += l; }
  return out;
}
const near = (points, x, z) => Math.min(...along(points, x, z).map(q => q[0]));

function make(d) {
  const { cell } = d, nx = Math.round(d.size[0] / cell), nz = Math.round(d.size[1] / cell), x0 = d.centre[0] - d.size[0] / 2, z0 = d.centre[1] - d.size[1] / 2, box = { x0, x1: x0 + d.size[0], z0, z1: z0 + d.size[1] };
  let H = new Float64Array((nx + 1) * (nz + 1)); const soil = new Map(); // soil：頂點編號 → [染色, 濃度]
  const each = f => { for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k++) f(k, x0 + i * cell, z0 + j * cell); };
  const locate = (x, z) => { if (x < box.x0 - 1e-6 || x > box.x1 + 1e-6 || z < box.z0 - 1e-6 || z > box.z1 + 1e-6) return null; const u = (x - x0) / cell, v = (z - z0) / cell, i = Math.max(0, Math.min(nx - 1, Math.floor(u))), j = Math.max(0, Math.min(nz - 1, Math.floor(v))); return [j * (nx + 1) + i, u - i, v - j]; };
  // 每格沿同一個方向切成兩個三角形
  const height = (x, z) => { const q = locate(x, z); if (!q) return null; const [k, u, v] = q, r = k + nx + 1; return u + v <= 1 ? H[k] + u * (H[k + 1] - H[k]) + v * (H[r] - H[k]) : H[r + 1] + (1 - u) * (H[r] - H[r + 1]) + (1 - v) * (H[k + 1] - H[r + 1]); };
  // 所在三角形的坡度：tan 值與指向上坡的單位向量
  const slope = (x, z) => { const q = locate(x, z); if (!q) return null; const [k, u, v] = q, r = k + nx + 1, a = u + v <= 1, gx = (a ? H[k + 1] - H[k] : H[r + 1] - H[r]) / cell, gz = (a ? H[r] - H[k] : H[r + 1] - H[k + 1]) / cell, tan = Math.hypot(gx, gz); return { tan, x: tan ? gx / tan : 0, z: tan ? gz / tan : 0 }; };

  const apply = f => {
    if (f.type === 'hill' || f.type === 'basin') { const [rx, rz] = [].concat(f.radius, f.radius), a = f.type === 'hill' ? f.height : -f.depth; each((k, x, z) => { const r = Math.hypot((x - f.centre[0]) / rx, (z - f.centre[1]) / rz); if (r < 1) H[k] += a * (1 + Math.cos(Math.PI * r)) / 2; }); }
    else if (f.type === 'valley') each((k, x, z) => { const t = (near(f.points, x, z) - f.width / 2) / f.bank; if (t < 1) H[k] -= f.depth * (1 - smooth(clamp(t))); });
    else if (f.type === 'pad') { const flat = f.radius + cell * Math.SQRT2; each((k, x, z) => { const t = clamp((Math.hypot(x - f.centre[0], z - f.centre[1]) - flat) / BLEND); if (t < 1) H[k] = f.height + (H[k] - f.height) * t; }); } // 多整平一格，三角形化之後 radius 內仍是全平
    else { // path：橫向整平，縱向沿中心線的原地形，前後 6 m 平均
      const P = f.points, len = P.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - P[i][0], p[1] - P[i][1]), 0), n = Math.max(2, Math.ceil(len)), raw = [], w = Math.ceil(6 / (len / n));
      const at = s => { for (let i = 0; i < P.length - 1; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); if (s <= l || i === P.length - 2) { const t = Math.min(1, s / l); return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; } s -= l; } };
      for (let i = 0; i <= n; i++) raw.push(height(...at(len * i / n)) ?? 0);
      const line = raw.map((_, i) => { const m = Math.min(w, i, n - i); let s = 0; for (let j = i - m; j <= i + m; j++) s += raw[j]; return s / (2 * m + 1); }), level = s => { const t = Math.min(n - 1e-9, s / len * n), i = Math.floor(t); return line[i] + (line[i + 1] - line[i]) * (t - i); };
      each((k, x, z) => { const q = along(P, x, z), r = Math.min(...q.map(e => e[0])) - f.width / 2; if (r >= BLEND) return; let a = 0, b = 0; for (const [dist, s] of q) { const g = 1 / (dist ** 4 + .01); a += g * level(s); b += g; } const h = a / b; H[k] = h + (H[k] - h) * clamp(r / BLEND); if (f.tint && r < cell) soil.set(k, [f.tint, 1 - clamp(r / cell)]); });
    }
  };
  const edge = d.edge?.blend ?? EDGE, rim = (x, z) => smooth(clamp(Math.min(x - box.x0, box.x1 - x, z - box.z0, box.z1 - z) / edge)); // 最外圈回到 0，和周圍廣場接平
  each((k, x, z) => { H[k] = (d.base || 0) + (d.noise ? noiseAt(x, z, d.noise) : 0); });
  const steps = [H.slice()]; for (const f of d.features || []) { apply(f); steps.push(H.slice()); }
  each((k, x, z) => { H[k] *= rim(x, z); }); H = Float32Array.from(H); // 和畫面頂點同精度

  let min = Infinity, max = -Infinity, lo = 0, hi = 0; H.forEach((h, k) => { if (h < min) { min = h; lo = k; } if (h > max) { max = h; hi = k; } });
  const spot = k => [x0 + k % (nx + 1) * cell, z0 + Math.floor(k / (nx + 1)) * cell];
  // 這個頂點的高度主要是哪個特徵造成的（dir：1 找墊高的，-1 找挖低的）；沒有就回傳 -1
  const blame = (k, dir) => { let best = -1, most = 1e-6; for (let i = 1; i < steps.length; i++) { const v = (steps[i][k] - steps[i - 1][k]) * dir; if (v > most) { most = v; best = i - 1; } } return best; };
  // 可旋轉的矩形範圍內的最低與最高
  const range = f => { const c = Math.cos(f.yaw || 0), s = Math.sin(f.yaw || 0), a = Math.max(1, Math.ceil(f.hx * 4)), b = Math.max(1, Math.ceil(f.hz * 4)); let u = Infinity, v = -Infinity; for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) { const p = (i / a * 2 - 1) * f.hx, q = (j / b * 2 - 1) * f.hz, h = height(f.x + p * c + q * s, f.z - p * s + q * c) ?? 0; u = Math.min(u, h); v = Math.max(v, h); } return [u, v]; };
  return { d, box, cell, nx, nz, x0, z0, H, soil, min, max, lo, hi, spot, blame, height, slope, range, locate };
}
// 材質混合（選填 blend）：只讀算好的高度，回傳每個頂點的顏色權重；沒有 blend 回傳 null，畫面走原本的染色。
export const MIX = { water: { mud: '#4a3826', wet: '#4d4a2c', band: .15, rise: .35, reach: 24 }, slope: { rock: '#857d72', from: 25, to: 45 }, path: { soil: '#6b4e33', feather: 4 }, tile: { scale: 2.7, mix: .5, turn: 37 } };
const TINTS = ['mud', 'wet', 'rock', 'soil'], down = t => 1 - smooth(clamp(t));
export function blendOf(T) {
  if (!T.d.blend) return null; const w = { ...MIX.water, ...T.d.blend.water }, s = { ...MIX.slope, ...T.d.blend.slope }, r = { ...MIX.path, ...T.d.blend.path }, tile = { ...MIX.tile, ...T.d.blend.tile }, n = T.H.length, mud = new Float32Array(n), wet = new Float32Array(n), path = new Float32Array(n);
  for (const p of T.d.waters || []) {
    const far = new Float32Array(n), W = T.nx + 1, a = T.cell, b = a * Math.SQRT2; // far：到這片水面的距離（兩趟掃描的近似值）。水域是矩形，拿它的邊來淡出會看到方塊
    for (let k = 0; k < n; k++) { const [x, z] = T.spot(k); far[k] = T.H[k] <= p.level && Math.abs(x - p.centre[0]) <= p.size[0] / 2 && Math.abs(z - p.centre[1]) <= p.size[1] / 2 ? 0 : 1e9; }
    const pull = (k, i, j, di, dj, c) => { if (i + di >= 0 && i + di < W && j + dj >= 0 && j + dj <= T.nz) far[k] = Math.min(far[k], far[k + dj * W + di] + c); };
    for (const s of [-1, 1]) for (let q = 0; q < n; q++) { const k = s < 0 ? q : n - 1 - q, i = k % W, j = k / W | 0; pull(k, i, j, s, 0, a); pull(k, i, j, 0, s, a); pull(k, i, j, s, s, b); pull(k, i, j, -s, s, b); }
    for (let k = 0; k < n; k++) { // 泥色 → 濕土 → 原色；離水面超過 reach 的一半開始淡出
      const t = (T.H[k] - p.level - w.band) / w.rise, f = down(far[k] / w.reach * 2 - 1); if (t >= 1 || !f) continue; wet[k] = Math.max(wet[k], f * down(t)); mud[k] = Math.max(mud[k], f * down(t / .4));
    }
  }
  const roads = (T.d.features || []).filter(f => f.type === 'path' && f.tint);
  if (roads.length) for (let k = 0; k < n; k++) { const [x, z] = T.spot(k); path[k] = down(Math.min(...roads.map(f => near(f.points, x, z) - f.width / 2)) / r.feather); } // 離路緣的距離在路內是負的，所以路面全是土色
  return { mud, wet, path, tile, colors: { mud: w.mud, wet: w.wet, rock: s.rock, soil: r.soil }, rock: deg => 1 - down((deg - s.from) / (s.to - s.from)) };
}
const cache = new WeakMap();
export function fieldOf(L) { const d = L.heightfields?.[0]; if (!d) return null; if (!cache.has(d)) cache.set(d, make(d)); return cache.get(d); }
// 圓形範圍內的高差；at(x, z) 是高度查詢
export function spread(at, x, z, r) { let lo = at(x, z), hi = lo; const n = Math.max(2, Math.ceil(r / .25)); for (let i = 1; i <= n; i++) for (let a = 0; a < 24; a++) { const h = at(x + Math.cos(a * Math.PI / 12) * r * i / n, z + Math.sin(a * Math.PI / 12) * r * i / n); lo = Math.min(lo, h); hi = Math.max(hi, h); } return hi - lo; }

const num = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite), pos = v => Number.isFinite(v) && v > 0, r2 = v => +v.toFixed(2);
// blend 的資料檢查。blend 只影響外觀，寫錯不擋進場：world.js 會退回沒有 blend 的原始地表，原因寫在 ?stats=1 與主控台
export function blendErrors(d) {
  if (d.blend == null) return []; const n = `高度場 ${d.id || '(無 id)'}`, err = [], obj = v => v && typeof v === 'object' && !Array.isArray(v); if (!obj(d.blend)) return [`${n}：blend 要是物件`];
  for (const [k, v] of Object.entries(d.blend)) {
    const m = `${n}：blend.${k}`; if (!Object.hasOwn(MIX, k)) { err.push(`${m} 不認得，只能是 ${Object.keys(MIX).join('、')}`); continue; } if (!obj(v)) { err.push(`${m} 要是物件`); continue; }
    for (const [q, e] of Object.entries(v)) if (!Object.hasOwn(MIX[k], q)) err.push(`${m}.${q} 不認得，只能是 ${Object.keys(MIX[k]).join('、')}`); else if (TINTS.includes(q) ? !/^#[0-9a-f]{6}$/i.test(e) : !Number.isFinite(e)) err.push(`${m}.${q} ${TINTS.includes(q) ? '格式要是 #rrggbb' : '要是數字'}`);
    const e = { ...MIX[k], ...v }; if (k === 'water' && !(e.band >= 0 && e.rise > 0 && e.reach > 0)) err.push(`${m}：band 要 0 以上，rise、reach 要大於 0（公尺）`);
    if (k === 'path' && e.feather <= 0) err.push(`${m}.feather 要大於 0（公尺）`); if (k === 'tile') { if (e.scale <= 0) err.push(`${m}.scale 要大於 0`); if (e.mix < 0 || e.mix > 1) err.push(`${m}.mix 要在 0～1（0 = 關閉）`); }
    if (k === 'slope' && !(e.from >= 0 && e.to > e.from && e.to <= 90)) err.push(`${m}：要 0 ≤ from < to ≤ 90（度）`);
  }
  return err;
}
// 高度場本身的資料檢查：格式、範圍、水深、和其他地面的關係。錯誤都指名是第幾個特徵。blend 另外由 blendErrors 檢查
export function fieldErrors(L) {
  if (L.heightfields == null) return []; if (!Array.isArray(L.heightfields)) return ['heightfields 要是陣列']; if (!L.heightfields.length) return [];
  if (L.heightfields.length > 1) return ['heightfields：每張地圖只能有一塊高度場'];
  const d = L.heightfields[0], n = `高度場 ${d.id || '(無 id)'}`, err = [];
  if (typeof d.id !== 'string' || !d.id) err.push(`${n}：缺 id`);
  if (!num(d.centre, 2) || !num(d.size, 2) || !d.size.every(pos)) return [...err, `${n}：要有 centre [x, z] 與 size [寬, 深]`];
  if (!CELLS.includes(d.cell)) return [...err, `${n}：cell 只能是 1、2、4（公尺）`];
  if (d.size.some(v => Math.abs(v / d.cell - Math.round(v / d.cell)) > 1e-9)) err.push(`${n}：size 要能被 cell（${d.cell}）整除`);
  if (typeof d.material !== 'string') err.push(`${n}：缺 material（材質代號）`);
  if (d.base != null && !Number.isFinite(d.base)) err.push(`${n}：base 要是數字（公尺）`);
  const blend = d.edge?.blend ?? EDGE; if (!(blend >= d.cell && blend <= Math.min(...d.size) / 2)) err.push(`${n}：edge.blend 要在 ${d.cell} m 以上、不超過短邊的一半`);
  if (d.noise && !(Number.isInteger(d.noise.seed) && d.noise.amplitude >= 0 && d.noise.wavelength >= d.cell * 2)) err.push(`${n}：noise 要有 seed（整數）、amplitude（0 以上）、wavelength（至少 ${d.cell * 2} m）`);
  const box = { x0: d.centre[0] - d.size[0] / 2, x1: d.centre[0] + d.size[0] / 2, z0: d.centre[1] - d.size[1] / 2, z1: d.centre[1] + d.size[1] / 2 }, inside = p => p[0] >= box.x0 && p[0] <= box.x1 && p[1] >= box.z0 && p[1] <= box.z1;
  if (d.features != null && !Array.isArray(d.features)) return [...err, `${n}：features 要是陣列`]; if (d.waters != null && !Array.isArray(d.waters)) return [...err, `${n}：waters 要是陣列`];
  const F = d.features || [], tag = i => `${n} 的 features 第 ${i + 1} 個（${F[i]?.type ?? '無 type'}）`; let late = -1;
  F.forEach((f, i) => {
    const m = tag(i), bad = t => err.push(`${m}：${t}`); if (!TYPES.includes(f?.type)) return bad(`type 只能是 ${TYPES.join('、')}`);
    if (LAST.includes(f.type)) { if (late < 0) late = i; } else if (late >= 0) bad(`要排在 path、pad 前面（第 ${late + 1} 個已經是 ${F[late].type}），否則會蓋掉整好的地`);
    if (f.type === 'valley' || f.type === 'path') {
      if (!Array.isArray(f.points) || f.points.length < 2 || !f.points.every(p => num(p, 2))) bad('points 至少要兩個 [x, z]');
      else { if (f.points.some((p, j) => j && Math.hypot(p[0] - f.points[j - 1][0], p[1] - f.points[j - 1][1]) < .01)) bad('points 有相鄰的重複點'); if (!f.points.every(inside)) bad('points 超出高度場範圍'); }
      if (!pos(f.width)) bad('width 要大於 0');
    } else { if (!num(f.centre, 2)) bad('要有 centre [x, z]'); else if (!inside(f.centre)) bad('centre 超出高度場範圍'); }
    if (f.type === 'hill' || f.type === 'basin') if (!(pos(f.radius) || (num(f.radius, 2) && f.radius.every(pos)))) bad('radius 要是大於 0 的數字，或 [x 半徑, z 半徑]');
    if (f.type === 'pad' && !pos(f.radius)) bad('radius 要大於 0'); if (f.type === 'pad' && !Number.isFinite(f.height)) bad('height 要是數字（絕對高度，公尺）');
    if (f.type === 'hill' && !pos(f.height)) bad('height 要大於 0'); if ((f.type === 'basin' || f.type === 'valley') && !pos(f.depth)) bad('depth 要大於 0（正數，往下挖）');
    if (f.type === 'valley' && !(f.bank >= d.cell)) bad(`bank 至少 ${d.cell} m（一格）`); if (f.tint != null && !(f.type === 'path' && /^#[0-9a-f]{6}$/i.test(f.tint))) bad('tint 只能用在 path，格式 #rrggbb');
  });
  const S = d.waters || [], pool = i => `${n} 的 waters 第 ${i + 1} 個`;
  S.forEach((w, i) => { if (!num(w?.centre, 2) || !num(w?.size, 2) || !w.size.every(pos) || !Number.isFinite(w.level)) err.push(`${pool(i)}：要有 centre、size、level（水位，公尺）`); else if (![-1, 1].every(q => inside([w.centre[0] + q * w.size[0] / 2, w.centre[1] + q * w.size[1] / 2]))) err.push(`${pool(i)}：超出高度場範圍`); });
  // 和其他地面的關係
  const hit = (a, b) => a.x0 < b.x1 - 1e-6 && a.x1 > b.x0 + 1e-6 && a.z0 < b.z1 - 1e-6 && a.z1 > b.z0 + 1e-6, rect = (c, s) => ({ x0: c[0] - s[0] / 2, x1: c[0] + s[0] / 2, z0: c[1] - s[1] / 2, z1: c[1] + s[1] / 2 }), P = L.plazas || [];
  if (!P.some(p => { if (p.shape === 'circle') return false; const r = rect(p.centre, p.size); return r.x0 <= box.x0 + 1e-6 && r.x1 >= box.x1 - 1e-6 && r.z0 <= box.z0 + 1e-6 && r.z1 >= box.z1 - 1e-6; })) err.push(`${n}：必須整塊落在一座矩形基底廣場（plazas）裡`);
  P.forEach((p, i) => { if (p.sunken && Math.hypot(Math.max(box.x0 - p.centre[0], 0, p.centre[0] - box.x1), Math.max(box.z0 - p.centre[1], 0, p.centre[1] - box.z1)) < p.radius) err.push(`${n}：和 plazas 第 ${i + 1} 座的 sunken 重疊`); if (p.water && hit(box, rect(p.water.centre, p.water.size))) err.push(`${n}：和 plazas 第 ${i + 1} 座的 water 重疊，高度場裡的水請用 waters`); });
  if (L.terrace && hit(box, rect(L.terrace.centre, L.terrace.size))) err.push(`${n}：和 terrace 重疊`);
  if (err.length) return err;
  // 算出地形後才看得出來的：高度範圍與水深
  const T = fieldOf(L), who = (k, dir) => { const i = T.blame(k, dir); return i < 0 ? `${n}（base 與 noise）` : tag(i); }, at = k => { const [x, z] = T.spot(k); return `[${r2(x)}, ${r2(z)}]`; };
  if (T.max > HIGH) err.push(`${who(T.hi, 1)}：${at(T.hi)} 的高度 ${r2(T.max)} m，超過上限 ${HIGH} m`); if (T.min < LOW) err.push(`${who(T.lo, -1)}：${at(T.lo)} 的高度 ${r2(T.min)} m，低於下限 ${LOW} m`);
  S.forEach((w, i) => { // 三角形的最低點在頂點或水面範圍的邊上
    const r = rect(w.centre, w.size); let low = Infinity, spot; const look = (x, z) => { const h = T.height(x, z); if (h < low) { low = h; spot = [x, z]; } };
    for (let j = 0; j <= T.nz; j++) for (let q = 0; q <= T.nx; q++) { const x = T.x0 + q * T.cell, z = T.z0 + j * T.cell; if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) look(x, z); }
    for (const [a, b, c, e] of [[r.x0, r.z0, 1, 0], [r.x0, r.z1, 1, 0], [r.x0, r.z0, 0, 1], [r.x1, r.z0, 0, 1]]) { const l = c ? w.size[0] : w.size[1], m = Math.ceil(l / .25); for (let q = 0; q <= m; q++) look(Math.min(r.x1, a + c * l * q / m), Math.min(r.z1, b + e * l * q / m)); }
    if (w.level - low > DEEP + 1e-6) { const [k, u, v] = T.locate(...spot), c = k + (u > .5 ? 1 : 0) + (v > .5 ? T.nx + 1 : 0); err.push(`${pool(i)}：[${r2(spot[0])}, ${r2(spot[1])}] 水深 ${r2(w.level - low)} m，超過上限 ${DEEP} m（主要來自 ${who(c, -1)}）`); }
  });
  return err;
}
