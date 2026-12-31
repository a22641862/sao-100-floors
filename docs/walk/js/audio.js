// 音訊管理器：master → BGM／AMB／SFX／STINGER 四條 bus。目前只有 BGM 有資產，其他三條只建節點、不出聲。
// 網址 audio=off 時 main.js 不會載入這個檔。任何音訊錯誤都只記錄、保持無聲，不會往外丟，也不會擋住場景。
//
// 流程：scene(L) 只記下「現在該播哪一首」，pump() 負責讓實際狀態追上。載入是非同步的，
// 完成時若已經不是目前要的那首（job 被換掉）就丟棄，所以快速連續傳送不會疊播或播錯。
export const AUDIO = {
  gain: { bgm: .65, amb: .4, sfx: .75, stinger: .7 }, // 線性乘數，再乘上 master
  crossfade: 2,       // 秒；換場景時舊曲淡出、新曲淡入各用這麼久
  smooth: .02,        // 秒；調音量與靜音的平滑時間，避免爆音
  sampleRate: 48000,  // 和音檔相同，解碼不重取樣，loop 點才會落在整數樣本上
  decodeLead: 0,      // 主要格式 ogg 解碼後開頭多出的樣本數（編碼延遲補償；mp3 備援另由 leadOf 判斷）。Chromium 實測三首都是 0；manifest 的 loop 點不含這個補償
  retryAfter: 15,     // 秒；載入失敗的曲子過這麼久之後，再次進入場景才重試
  store: 'walk.audio' // localStorage 鍵
};
const why = e => e?.message || String(e), clamp = v => Math.max(0, Math.min(1, v));

export function makeAudio() {
  const AC = window.AudioContext || window.webkitAudioContext, base = new URL('../', import.meta.url), bad = {}, fell = {};
  let supported = !!AC, reason = AC ? '' : '瀏覽器沒有 AudioContext', ctx = null, bus = null, unlocked = false, manifest = null, scene = null, want = null, job = null, voices = [], lastError = '', started = 0;
  let volume = 1, muted = false;
  try { const s = JSON.parse(localStorage.getItem(AUDIO.store) || '{}'); if (Number.isFinite(s.volume)) volume = clamp(s.volume); muted = s.muted === true; } catch {}
  const save = () => { try { localStorage.setItem(AUDIO.store, JSON.stringify({ volume, muted })); } catch {} };
  const note = (m, e) => { lastError = `${m}：${why(e)}`; console.warn(`音訊　${lastError}`); };

  // ---- AudioContext：第一次有效手勢才建立 ----
  function create() {
    try { ctx = new AC({ sampleRate: AUDIO.sampleRate, latencyHint: 'playback' }); } catch { ctx = new AC(); } // 不支援指定取樣率的瀏覽器用預設值
    const node = v => { const g = ctx.createGain(); g.gain.value = v; return g; }; bus = { master: node(muted ? 0 : volume) }; bus.master.connect(ctx.destination);
    for (const k in AUDIO.gain) { bus[k] = node(AUDIO.gain[k]); bus[k].connect(bus.master); }
    ctx.onstatechange = running;
  }
  function running() { if (ctx.state === 'running' && !unlocked) { unlocked = true; pump(); } }
  // 背景分頁暫停、回前景恢復。整個 context 停住，播放位置與進行中的淡入淡出都凍結，回來時接續
  async function sync() {
    if (!ctx) return; const hide = document.hidden; try { await (hide ? ctx.suspend() : ctx.resume()); running(); } catch (e) { note('AudioContext 狀態切換失敗', e); return; }
    if (document.hidden !== hide) sync();
  }
  // 手勢會一直留著聽：觸控的 pointerdown 不一定算有效手勢，手機來電中斷後也要靠下一次手勢恢復
  function gesture() {
    if (!supported || document.hidden || ctx?.state === 'running') return;
    try { if (!ctx) create(); sync(); } catch (e) { supported = false; reason = `建立 AudioContext 失敗：${why(e)}`; ctx = bus = null; note('建立 AudioContext 失敗，停用音訊', e); }
  }
  if (supported) { for (const t of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) addEventListener(t, gesture, { capture: true, passive: true }); document.addEventListener('visibilitychange', sync); }

  // ---- 載入 ----
  async function get(url, signal) { const r = await fetch(url, { signal }); if (!r.ok) throw new Error(`${r.status} ${url.pathname.split('/').pop()}`); return r; }
  const decode = b => new Promise((ok, no) => { const fail = e => no(e || new Error('瀏覽器解不開')); ctx.decodeAudioData(b, ok, fail)?.catch?.(fail); }); // 舊版 Safari 失敗時給的錯誤是 null
  function drop() { job?.ctrl.abort(); job = null; }
  // 抓檔並解碼一個檔；錯誤訊息帶上卡在哪一步
  async function open(path, signal) { let at = 'fetch'; try { const b = await (await get(new URL(path, base), signal)).arrayBuffer(); at = 'decode'; return await decode(b); } catch (e) { throw new Error(`${at}：${why(e)}`); } }
  // 備援檔開頭多出的樣本數。解碼器有沒有依 LAME 標頭裁掉編碼延遲，從解出的長度判斷：剛好等於 loop 長度＝裁過，比較長＝沒裁。
  // 取樣率不同（瀏覽器不接受 48 kHz）時長度無法逐樣本比對，當作裁過。沒裁的情形在 Safari 上尚未實測
  function leadOf(t, buffer) {
    const f = t.fallback, n = t.loopEndSample - t.loopStartSample; if (buffer.sampleRate !== t.sampleRate || buffer.length === n) return f.decodeLead;
    if (buffer.length > n) return f.encoderDelaySamples; throw new Error(`decode：解碼長度 ${buffer.length} 少於 loop 長度 ${n}`);
  }
  // 先用主要格式（ogg），抓不到或解不開就改用 fallback（mp3）。兩種都失敗才往外丟，訊息含兩段原因
  async function fetchTrack(id, t, j) {
    const format = t.path.split('.').pop(), f = t.fallback; let first;
    try { const buffer = await open(t.path, j.ctrl.signal); if (job === j) delete fell[id]; return { t, buffer, format, lead: AUDIO.decodeLead }; } catch (e) { if (job !== j || !f) throw e; first = why(e); }
    fell[id] = { track: id, from: format, reason: first, format: null }; note(`${id} 的 ${format} 無法使用，改用 ${f.format}`, first);
    try { const buffer = await open(f.path, j.ctrl.signal), lead = leadOf(t, buffer); if (job === j) fell[id].format = f.format; return { t, buffer, format: f.format, lead }; } catch (e) { throw new Error(`${format} ${first}；${f.format} ${why(e)}`); }
  }
  function load(id) {
    drop(); const j = job = { id, ctrl: new AbortController(), ready: null };
    (async () => {
      manifest ||= (await (await get(new URL('audio/manifest.json', base), j.ctrl.signal)).json()).tracks || {};
      const t = manifest[id]; if (!t) throw new Error(`manifest 沒有 ${id}`);
      const r = await fetchTrack(id, t, j);
      if (job !== j) return; delete bad[id]; j.ready = r; if (want === id) pump(); // 不是目前要的就是傳送途中的預載，先留著
    })().catch(e => { if (job !== j) return; job = null; bad[id] = { reason: why(e), at: performance.now() }; note(`${id} 無法播放，保持無聲`, e); });
  }

  // ---- 播放 ----
  const level = v => { const k = clamp((ctx.currentTime - v.t0) / AUDIO.crossfade); return v.from + (v.to - v.from) * k; };
  function fade(v, to) { if (v.to === to) return; v.from = level(v); v.to = to; const t = v.t0 = ctx.currentTime, g = v.gain.gain; g.cancelScheduledValues(t); g.setValueAtTime(v.from, t); g.linearRampToValueAtTime(to, t + AUDIO.crossfade); clearTimeout(v.timer); if (!to) reap(v); }
  // 淡出完才停。用 context 的時間判斷，背景暫停時不會提早切掉
  function reap(v) { v.timer = setTimeout(() => { if (ctx.currentTime < v.t0 + AUDIO.crossfade) return reap(v); try { v.src.stop(); } catch {} v.src.disconnect(); v.gain.disconnect(); voices = voices.filter(x => x !== v); }, 200); }
  function start(id, { t, buffer, format, lead }) {
    const src = ctx.createBufferSource(), gain = ctx.createGain(), rate = t.sampleRate, end = Math.min(buffer.duration, (t.loopEndSample + lead) / rate), from = (t.loopStartSample + lead) / rate;
    src.buffer = buffer; src.loop = true; src.loopStart = from; src.loopEnd = end; gain.gain.value = 0; src.connect(gain).connect(bus.bgm); src.start(0, from);
    const v = { n: ++started, id, format, lead, src, gain, from: 0, to: 0, t0: ctx.currentTime, begin: ctx.currentTime, loop: end - from, extra: Math.round(buffer.duration * rate) - (t.loopEndSample - t.loopStartSample) }; voices.push(v); fade(v, 1);
  }
  function pump() {
    if (!unlocked) return; for (const v of voices) fade(v, v.id === want ? 1 : 0); // 淡出途中又回到同一首：拉回來，不重頭
    if (!want) return; if (voices.some(v => v.id === want)) return;
    if (job?.id === want) { if (job.ready) { const r = job.ready; job = null; start(want, r); } return; }
    if (bad[want] && performance.now() - bad[want].at < AUDIO.retryAfter * 1000) return; load(want);
  }
  const safe = f => (...a) => { if (!supported) return; try { return f(...a); } catch (e) { note('內部錯誤', e); } };

  const status = () => !supported ? 'unsupported' : !want ? 'none' : bad[want] ? 'unavailable' : !unlocked ? 'locked' : voices.some(v => v.id === want) ? 'playing' : 'loading';
  const api = {
    // 目前場景換成 L（場景真的換好之後才呼叫）。沒有 bgm 的場景會淡出到安靜
    scene(L) { scene = L.id; want = L.bgm || null; safe(() => { if (job && job.id !== want) drop(); pump(); })(); },
    // 傳送途中先載入下一個場景的曲子；傳送失敗時再呼叫一次 scene(原場景) 就會取消
    prepare: safe(L => { const id = L.bgm; if (!unlocked || !id || job?.id === id || voices.some(v => v.id === id) || bad[id]) return; load(id); }),
    setVolume(v) { if (!Number.isFinite(v)) return volume; volume = clamp(v); save(); apply(); return volume; },
    setMuted(m) { muted = !!m; save(); apply(); return muted; },
    // 其他三條 bus 的介面。還沒有資產，一律不出聲並回傳 false
    playAmb: () => false, playSfx: () => false, playStinger: () => false,
    getState() {
      const now = ctx?.currentTime ?? 0;
      return {
        enabled: true, supported, reason, status: status(), scene, track: want || 'none', lock: unlocked ? 'unlocked' : 'locked', context: ctx?.state || 'none', hidden: document.hidden, volume, muted,
        buses: Object.fromEntries(['master', ...Object.keys(AUDIO.gain)].map(k => [k, bus ? +bus[k].gain.value.toFixed(4) : k === 'master' ? (muted ? 0 : volume) : AUDIO.gain[k]])), crossfade: AUDIO.crossfade,
        loading: job && !job.ready ? job.id : null, prepared: job?.ready ? job.id : null, started, activeSources: voices.length,
        voices: voices.map(v => ({ n: v.n, id: v.id, format: v.format, lead: v.lead, target: v.to, level: +level(v).toFixed(3), played: +(now - v.begin).toFixed(3), position: +((now - v.begin) % v.loop).toFixed(3), loopStart: v.src.loopStart, loopEnd: v.src.loopEnd, bufferRate: v.src.buffer.sampleRate, extraSamples: v.extra })),
        fallback: fell[want] ? { ...fell[want] } : null, // 目前曲目改用備援格式的紀錄；format 為 null＝備援也還沒成功
        unavailable: Object.fromEntries(Object.entries(bad).map(([k, b]) => [k, b.reason])), lastError
      };
    },
    // 統計覆疊層的一行
    line() { const s = api.getState(), u = Object.entries(s.unavailable), f = s.fallback; return `audio track ${s.track}（${s.status}）／bus ${s.supported ? s.lock : 'unsupported'}・${s.context}・${s.muted ? 'muted' : 'unmuted'}・volume ${s.volume.toFixed(2)}${f?.format ? `／format=${f.format} fallback=${f.reason.slice(0, 80)}` : ''}${u.length ? `／unavailable ${u.map(([k, r]) => `${k}：${r}`).join('；')}` : ''}`; }
  };
  function apply() { if (bus) bus.master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, AUDIO.smooth); }
  window.WalkAudio = api; return api;
}
