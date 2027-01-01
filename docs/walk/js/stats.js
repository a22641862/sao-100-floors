// 引擎內統計（?stats=1，實機量測用）。沒開就不會下載這個檔。
// 即時：最近 5 秒的幀時間中位數／P95、主畫面與陰影 pass 的繪製次數和三角形、實際解析度、像素比、載入時間。
// 葉材質：網址要求的版本、實際使用的版本、沒用上的原因，以及像素比與 FPS。木質版本（trunk）與街道樣板（style）同樣三項，一律顯示；室內樣板（interior）每間店各三項，只在網址要求樣板時出現；二樓樣板（loft）三項只在網址寫 loft=sample 時出現；傢俱版本（furniture）三項只在寫 furniture=v2 時出現；挑高樣板（storey）三項只在網址寫了 storey 時出現。
// 「量測」：自動沿固定路線走，暖機 8 秒後連跑三輪各 30 秒；手動操作或切到背景會作廢。
const ROUTES = { horunka: [[-9, 0], [-30, 0], [-30, -12], [-57, -12], [-104, -12], [-57, -12], [-30, -12], [-30, 0], [-9, 0], [0, 8]] };
const pick = (a, q) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0, sum = a => { const s = [...a].sort((x, y) => x - y); return { n: s.length, med: +pick(s, .5).toFixed(1), p95: +pick(s, .95).toFixed(1), max: +(s.at(-1) || 0).toFixed(1) }; };
export function makeStats({ api, I, P, label, loadMs }) {
  const box = document.createElement('div'), text = document.createElement('pre'), go = document.createElement('button'), R = api.renderer, info = R.info.render; box.id = 'stats';
  box.style.cssText = 'position:fixed;left:8px;top:64px;z-index:30;background:#000a;color:#e8f0e4;padding:6px 8px;border-radius:6px;font:11px/1.45 ui-monospace,monospace;box-sizing:border-box;max-width:calc(100vw - 16px)'; text.style.cssText = 'margin:0;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere'; go.textContent = '量測 3×30 秒'; go.style.cssText = 'margin-top:6px;font:inherit;padding:6px 10px'; box.append(text, go); document.body.append(box);
  // 陰影 pass 在 three 內部先畫、之後才歸零計數，所以在歸零的那一刻讀到的就是陰影的量
  const shadow = { calls: 0, tris: 0 }; R.info.autoReset = false; const raw = R.shadowMap.render; R.shadowMap.render = function (...a) { R.info.reset(); raw.apply(this, a); if (info.calls) { shadow.calls = info.calls; shadow.tris = info.triangles; } R.info.reset(); };
  const ratio0 = R.getPixelRatio();
  let recent = [], shown = 0, run = null, done = [];
  const res = () => `${R.domElement.width}×${R.domElement.height}`, poll = I.poll;
  const stop = why => { run = null; I.poll = poll; I.mx = I.mz = 0; I.run = false; go.textContent = why || '量測 3×30 秒'; };
  go.addEventListener('click', () => { if (run) return stop('已取消，重新量測'); const route = ROUTES[api.L.id]; if (!route) return void (go.textContent = '這個場景沒有固定路線'); done = []; P.enter(api.W, { position: [0, 8], yaw: 45 }); run = { route, i: 0, t: -8, a: [], ratio: R.getPixelRatio() }; I.poll = () => {}; go.textContent = '量測中…（點這裡取消）'; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && run) stop('切到背景，作廢；重新量測'); });
  // 要求受光模式（leaf 的 b、b1，或 pine、willow、ancient、shrub 的 b）卻因故障退回 A 時，整塊標成紅字。針葉、沼澤柳、古樹、帶刺灌木各三行，網址寫 a 時不出現
  const rows = (k, f) => f.requested === 'a' ? [] : [`${k} requested mode ${f.requested}`, `actual ${k} mode ${f.actual}${used(f)}`, `${k} fallback reason ${f.reason || '無'}`];
  const packed = r => ['dense', 'center'].filter(k => r[k]).flatMap(k => { const t = k === 'dense' ? 'density' : 'center'; return [`${t} ${r.id} requested mode ${r.requested}`, `actual ${t} mode ${r[k].actual}${r[k].pieces ? `（${r[k].pieces} 件）` : ''}`, `${t} fallback reason ${r[k].reason || '無'}`]; }), thin = r => ['dense', 'center'].some(k => r[k] && down({ requested: r.requested, actual: r[k].actual, reason: r[k].reason }));
  const down = f => f.requested !== f.actual && !f.reason.includes('非故障'), used = f => f.actual !== 'a' ? `（${f.meshes} 個網格，著色器${f.compiled ? '已編譯' : '尚未用到'}）` : '';
  function show() {
    const s = sum(recent.map(r => r[1])), f = api.leaf, n = api.pine, w = api.willow, t = api.ancient, h = api.shrub, k = api.trunk, y = api.style, e = api.storey; box.style.color = down(f) || down(n) || down(w) || down(t) || down(h) || down(k) || down(y) || y.rooms.some(r => down(r) || thin(r)) || down(y.loft) || thin(y.loft) || down(y.furniture) || down(e) ? '#ff9a8a' : '#e8f0e4';
    const mode = [`requested mode ${f.requested}`, `actual leaf mode ${f.actual}${used(f)}`, `fallback reason ${f.reason || '無'}`, ...rows('pine', n), ...rows('willow', w), ...rows('ancient', t), ...rows('shrub', h), `trunk requested mode ${k.requested}`, `actual trunk mode ${k.actual}${k.trees ? `（${k.trees} 棵）` : ''}`, `trunk fallback reason ${k.reason || '無'}`, `style requested mode ${y.requested}`, `actual style mode ${y.actual}${y.files.length ? `（${y.files.length} 張貼圖）` : ''}`, `style fallback reason ${y.reason || '無'}`, ...y.rooms.flatMap(r => [`interior ${r.id} requested mode ${r.requested}`, `actual interior mode ${r.actual}${r.items ? `（${r.items} 件傢俱，${r.files.length} 張專用貼圖）` : ''}`, `interior fallback reason ${r.reason || '無'}`, ...packed(r)]), ...(y.loft.requested === 'default' ? [] : [`loft requested mode ${y.loft.requested}`, `actual loft mode ${y.loft.actual}${y.loft.items ? `（${y.loft.items} 件傢俱，${y.loft.files.length} 張專用貼圖）` : ''}`, `loft fallback reason ${y.loft.reason || '無'}`, ...packed(y.loft)]), ...(y.furniture.requested === 'v1' ? [] : [`furniture requested mode ${y.furniture.requested}`, `actual furniture mode ${y.furniture.actual}${y.furniture.pieces ? `（${y.furniture.pieces} 種模型）` : ''}`, `furniture fallback reason ${y.furniture.reason || '無'}`]), ...(e.requested === 'default' ? [] : [`storey requested mode ${e.requested}`, `actual storey mode ${e.actual}${e.height ? `（${e.building} 各層 ${e.height} m）` : ''}`, `storey fallback reason ${e.reason || '無'}`]), api.audioLine, `Pixel Ratio ${R.getPixelRatio().toFixed(2)}（起始 ${ratio0.toFixed(2)}）`, `FPS ${s.med ? (1000 / s.med).toFixed(1) : '—'} / frame time ${s.med || '—'} ms`];
    text.textContent = [`${api.L.id}　${label}`, `幀 中位 ${s.med} ms　P95 ${s.p95} ms`, `主畫面 ${info.calls} calls　${(info.triangles / 1e6).toFixed(2)}M 三角`, `陰影　 ${shadow.calls} calls　${(shadow.tris / 1e6).toFixed(2)}M 三角`, `${res()}　像素比 ${R.getPixelRatio().toFixed(2)}　載入 ${(loadMs / 1000).toFixed(1)} s`, ...mode, ...(run ? [run.t < 0 ? `暖機 ${(-run.t).toFixed(0)} 秒` : `第 ${done.length + 1} 輪 ${run.t.toFixed(0)}／30 秒`] : []), ...done.map((r, i) => `${i + 1}：中位 ${r.med}　P95 ${r.p95}　最長 ${r.max} ms　${r.n} 幀　比 ${r.ratio}　${r.res}`)].join('\n');
  }
  show();
  return {
    // 每幀 step 之前：固定路線的駕駛（轉向以秒計，和幀率無關）
    drive(dt) { if (!run) return; const [x, z] = run.route[run.i], dx = x - P.p.x, dz = z - P.p.z; if (Math.hypot(dx, dz) < .5) run.i = (run.i + 1) % run.route.length; let d = Math.atan2(-dx, -dz) - P.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); P.yaw += Math.max(-1.8 * dt, Math.min(1.8 * dt, d)); P.pitch = .06; I.lookX = I.lookY = 0; I.mx = 0; I.mz = Math.abs(d) < .6 ? -1 : 0; I.run = false; },
    // 每幀 draw 之後
    frame(now, ms) {
      recent.push([now, ms]); while (recent.length && now - recent[0][0] > 5000) recent.shift();
      if (run) { run.t += ms / 1000; if (run.t > 0) run.a.push(ms); if (run.t >= 30) { done.push({ ...sum(run.a), ratio: `${run.ratio.toFixed(2)}→${R.getPixelRatio().toFixed(2)}`, res: res() }); if (done.length === 3) { stop('完成，重新量測'); console.info('stats', JSON.stringify({ label, load: loadMs, runs: done, leaf: api.leaf, pine: api.pine, willow: api.willow, ancient: api.ancient, shrub: api.shrub, trunk: api.trunk, style: api.style, storey: api.storey, ua: navigator.userAgent })); } else run = { ...run, t: 0, a: [], ratio: R.getPixelRatio() }; } }
      if (now - shown < 500) return; shown = now; show();
    }
  };
}
