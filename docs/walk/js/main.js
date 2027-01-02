import * as THREE from '../vendor/three.module.min.js';
import { CONFIG } from './config.js';
import { validate } from './layout.js';
import { buildWorld, updateDoors } from './world.js';
import { makeSky, SUN } from './sky.js';
import { loadModels, debugColliders } from './models.js';
import { createInput } from './input.js';
import { Player } from './player.js';
import { landingError, portalAt } from './portal.js';
import { makeLeaf, NEEDLE, WEEPING, AGED, THORNY } from './leaf.js';
import { makeTrunk } from './trunk.js';
import { makeStyle } from './style.js';
import { makeStorey } from './storey.js';
import { makeVariant } from './variant.js';
import { ENV, makeEnv } from './env.js';
import { makeGfx } from './gfx.js';
import { makeGround } from './guard.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), TEST = Q.has('test');
const fail = m => { $('start').hidden = true; $('error').hidden = false; $('errorText').textContent = m; };
// 讀一份 layout：檔名就是 id。讀不到、格式錯或資料不合法都會丟出說得清楚的錯誤。
async function readLayout(name) {
  if (!/^[\w-]+$/.test(name)) throw new Error('layout 名稱只能用英數、底線與連字號');
  const url = new URL(`../layouts/${name}.json`, import.meta.url), res = await fetch(url, { cache: 'no-cache' }); if (!res.ok) throw new Error(`讀不到 layouts/${name}.json（${res.status}）`);
  let L; try { L = await res.json(); } catch (e) { throw new Error(`${name}.json 不是合法的 JSON：${e.message}`); }
  const err = validate(L); if (err.length) throw new Error(err.join('\n')); return { L, url };
}
// 釋放一個場景佔用的顯示記憶體
function dispose(root) {
  root.removeFromParent(); const seen = new Set(), drop = o => { if (o && !seen.has(o)) { seen.add(o); o.dispose?.(); } };
  root.traverse(o => { drop(o.geometry); if (o.isInstancedMesh) drop(o); for (const m of [].concat(o.material || [])) { for (const v of Object.values(m)) if (v?.isTexture) drop(v); for (const u of Object.values(m.uniforms || {})) if (u?.value?.isTexture) drop(u.value); drop(m); } });
}
const wait = ms => new Promise(r => setTimeout(r, ms));
// 音訊獨立載入，失敗只會沒有聲音。?audio=off：連檔案都不下載
const AUDIO_OFF = Q.get('audio') === 'off', audioReady = AUDIO_OFF ? null : import('./audio.js').then(m => m.makeAudio()).catch(e => { console.warn('音訊模組載入失敗，保持無聲', e); return null; });
async function boot() {
  const first = await readLayout(Q.get('layout') || 'dawnbell-row'); let L = first.L, W, report, marks, leafState, pineState, willowState, ancientState, shrubState, trunkState, styleState, storeyState, variantState, gfxState, audio = null;
  audioReady?.then(a => { audio = a; if (W) audio?.scene(L); });
  document.title = L.name; $('title').textContent = L.name; await wait(30);

  const mobile = matchMedia('(pointer: coarse)').matches, canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, mobile ? 1.6 : 2); renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(CONFIG.fov, 1, .05, 7000); scene.fog = new THREE.Fog(0xb9c3cf, 70, 900);
  const sky = makeSky(mobile), es = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), bake = () => { es.add(sky.dome); const t = pm.fromScene(es, .03, 1, 5000).texture; sky.group.add(sky.dome); return t; }; scene.environment = bake(); scene.environmentIntensity = .42; scene.add(sky.group);
  const hemi = new THREE.HemisphereLight(0xc4d6ee, 0x9a7d62, .75), sun = new THREE.DirectionalLight(0xffdcae, 3.7), SR = 42, SM = mobile ? 1536 : 2048; scene.add(hemi, sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(SM, SM); Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 160 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .035;
  // indoor：整區都在室內。沒有日光、天空和陰影，環境光很暗，靠 model.lights 照明
  const FOG = new THREE.Color(0xb9c3cf), DARK = new THREE.Color(0x0d0b0a); let ambient = [.75, .42];
  const envC = makeEnv(Q, { sky, scene, sun, hemi, bake, renderer }), ground = makeGround(Q, renderer); // envC ?env=c：環境對照版，沒寫就什麼都不做；ground 地表著色器的安全回退
  const gfx = makeGfx(Q, { renderer, sky, scene, sun, hemi, bake, mobile, blocked: envC.requested === 'c' ? '與 env=c 互斥，gfx 不啟用（非故障）' : '' }); // ?gfx=aaa、?gfx=zelda：渲染管線樣板，只在霍魯卡；沒開時每個掛鉤都不做事
  function mood() { const n = !!L.indoor, c = envC.apply(L.id); ambient = n ? [.25, .1] : c ? [ENV.hemi.intensity, .42] : [.75, .42]; [hemi.intensity, scene.environmentIntensity] = ambient; sun.intensity = n ? 0 : c ? ENV.sun.intensity : 3.7; sky.group.visible = !n; if (c) scene.fog.color.set(ENV.fog.color); else scene.fog.color.copy(n ? DARK : FOG); const g = gfx.apply(L.id, gfxState); if (g) { ambient = [g.hemi, g.env]; [hemi.intensity, scene.environmentIntensity] = ambient; } }
  const DEBUG = Q.has('debug'), leaf = makeLeaf(Q, renderer, undefined, gfx.windy), pine = makeLeaf(Q, renderer, NEEDLE, gfx.windy), willow = makeLeaf(Q, renderer, WEEPING, gfx.windy), ancient = makeLeaf(Q, renderer, AGED, gfx.windy), shrub = makeLeaf(Q, renderer, THORNY, gfx.windy), trunk = makeTrunk(Q), style = makeStyle(Q), storey = makeStorey(Q), variant = makeVariant(Q); // variant 建築候選：預設不套，?band=3m 外觀帶高度、?window=view 二樓觀景窗，資料在 layout 的 variants； storey 挑高樣板：預設不換，?storey=42 才把起始之宿的各層層高改成 4.2 m（不綁 style）； style 街道手繪樣板：預設不換，?style=sample 才換起始之鎮全鎮、兩間店的室內，加 &loft=sample 再換起始之宿二樓，加 &furniture=v2 再把道具店小物換成模型； trunk 木質版本：預設 g1uv2c（只在霍魯卡），?trunk=v4 回到原版，?trunk=g1、g1uv、g1uv2 是歷史候選； pine 針葉、willow 沼澤柳、ancient 古樹、shrub 帶刺灌木受光：預設 B，?pine=a、?willow=a、?ancient=a、?shrub=a 各自回到原版
  async function make({ L, url }, progress) { const st = style.load(L), skin = st.prepare ? await st.prepare() : null, gf = gfx.load(L), look = gf.prepare ? await gf.prepare() : null, tall = storey.load(L), pick = variant.load(tall.L), cover = await ground.prepare(pick.L), W = buildWorld(pick.L, { mobile, base: url, style: skin, gfx: look, ground, cover }), lf = leaf.load(L.id), pf = pine.load(L.id), wf = willow.load(L.id), af = ancient.load(L.id), sf = shrub.load(L.id), tk = trunk.load(L.id), swaps = [lf, pf, wf, af, sf].map(f => f.swap).filter(Boolean), swap = swaps.length ? async (g, u) => { for (const s of swaps) g = await s(g, u); return g; } : null; try { const report = await loadModels(L, W, url, progress, swap, tk.prepare); await W.ready; gf.decorate?.(W.group, W); return { L: pick.L, W, report, leafState: lf.done(W.group), pineState: pf.done(W.group), willowState: wf.done(W.group), ancientState: af.done(W.group), shrubState: sf.done(W.group), trunkState: tk.done(), styleState: st.done(), storeyState: tall.state, variantState: pick.state, gfxState: gf.done() }; } catch (e) { dispose(W.group); throw e; } }
  function adopt(n) { // 換上新場景，丟掉舊的
    if (W) dispose(W.group); if (marks) dispose(marks); marks = null; ({ L, W, report, leafState, pineState, willowState, ancientState, shrubState, trunkState, styleState, storeyState, variantState, gfxState } = n); scene.add(W.group); mood(); if (DEBUG) scene.add(marks = debugColliders(W));
    const lines = [...report.missing.map(x => `缺模型（先用佔位方塊）　${x}`), ...(DEBUG ? report.notes : [])]; $('report').textContent = lines.join('\n'); $('report').hidden = !lines.length; audio?.scene(L);
  }
  adopt(await make(first, (i, n) => { $('loading').textContent = `正在載入模型 ${i}／${n}…`; }));
  const ui = { stick: $('stick'), knob: $('knob'), stickZone: $('stickZone'), view: $('bView'), sprint: $('bSprint'), use: $('bUse'), jump: $('bJump') }, I = createInput(canvas, ui, CONFIG), P = new Player(CONFIG, W, L.spawn); scene.add(P.body.g);

  // 固定數量的點光源，永遠分配給最近的燈；換燈時先淡出再淡入，不會閃。
  const pool = Array.from({ length: mobile ? 3 : 5 }, () => { const l = new THREE.PointLight(0xffc27a, 0, 11, 1.8); scene.add(l); return { l, t: null, k: 0 }; });
  function lamps(dt, t) {
    const room = W.roomAt(P.p.x, P.p.z)?.id || 'street', best = W.lights.filter(s => !s.inside || (s.room === room && !(P.y < s.above))).map(s => [s, Math.hypot(s.x - P.p.x, s.z - P.p.z) + (s.room === room ? 0 : 9) + Math.max(0, Math.abs(s.y - P.y - 1.5) - 1.5) * 4]).sort((a, b) => a[1] - b[1]).slice(0, pool.length).map(x => x[0]), free = best.filter(s => !pool.some(p => p.t === s));
    for (const p of pool) { const keep = p.t && best.includes(p.t); p.k = Math.max(0, Math.min(1, p.k + (keep ? 1 : -1) * dt * 4)); if (!keep && p.k <= 0) { p.t = free.shift() || null; if (p.t) { p.l.position.set(p.t.x, p.t.y, p.t.z); p.l.color.set(p.t.color); p.l.distance = p.t.range || 11; } } p.l.intensity = p.t ? p.t.power * 2.2 * p.k * (p.t.fire ? .88 + .12 * Math.sin(t * 11 + p.t.x) * Math.sin(t * 7.3) : 1) : 0; }
    const g = room === 'street' || L.indoor ? 1 : .85; hemi.intensity += (ambient[0] * g - hemi.intensity) * Math.min(1, dt * 3); scene.environmentIntensity += (ambient[1] * g - scene.environmentIntensity) * Math.min(1, dt * 3);
  }
  let ac; function ring() { try { ac ||= new (window.AudioContext || webkitAudioContext)(); ac.resume?.(); const t = ac.currentTime; for (const [m, g, d] of [[.5, .22, 6], [1, .3, 4.5], [1.19, .16, 3.4], [1.5, .12, 2.6], [2.02, .14, 2], [2.74, .07, 1.2]]) { const o = ac.createOscillator(), a = ac.createGain(); o.frequency.value = 294 * m; a.gain.setValueAtTime(g * .5, t); a.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + d); } } catch {} }
  let near = null, toastT = 0, place = null, busy = false, armed = false; // armed：到達後要先離開所有觸發範圍，傳送門才生效
  const toast = (m, t) => { $('toast').textContent = m; $('toast').hidden = false; toastT = t; };
  function interact(dt) {
    if (P.fell) { P.fell = false; toast('掉進雲海了，回到起點。', 4); }
    near = null; let bd = CONFIG.interactRange; for (const i of W.interact) { const d = Math.hypot(i.p[0] - P.p.x, i.p[1] - P.p.z) + (i.y !== undefined && Math.abs(i.y - P.y) > 2 ? 99 : 0); if (d < bd) { bd = d; near = i; } }
    const gate = portalAt(L, W, P); if (!gate) armed = true; else if (armed) { if (gate.d.activate === 'step') return void travel(gate.d); if (!near || gate.dist < bd) near = { label: gate.d.name || '傳送', portal: gate.d }; }
    ui.use.disabled = !near; $('prompt').hidden = !near; if (near) $('promptText').textContent = near.label; if (I.use) { I.use = false; if (near?.portal) return void travel(near.portal); if (near) { toast(near.text, 5); if (near.bell) ring(); } } if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
    const r = W.roomAt(P.p.x, P.p.z)?.name || L.name; if (r !== place) $('place').textContent = place = r; $('bView').textContent = P.view === 'first' ? '第一人稱' : '第三人稱';
  }
  // 傳送：先變黑，新場景完全建好、落點也確認過才換；任何一步失敗都留在原地
  async function travel(d) {
    if (busy) return; busy = true; const t0 = performance.now(), el = $('travel'), to = d.target.layout; let made = null, bad = '';
    $('prompt').hidden = true; ui.use.disabled = true; $('travelName').textContent = d.name || ''; el.hidden = false; el.offsetWidth; el.classList.add('on'); await wait(380);
    try {
      const next = await readLayout(to); audio?.prepare(next.L); made = await make(next); bad = landingError(made.L, made.W, d.target, CONFIG); if (bad) throw new Error(bad);
      adopt(made); P.enter(W, d.target); for (const p of pool) { p.t = null; p.k = p.l.intensity = 0; } armed = false; near = place = null; toastT = 0; $('toast').hidden = true; document.title = L.name;
      try { const u = new URL(location.href); u.searchParams.set('layout', to); history.replaceState(null, '', u); } catch {}
    } catch (e) { console.warn(`傳送門 ${d.id} → ${to}`, e); bad = e.message; if (made && made.W !== W) dispose(made.W.group); audio?.scene(L); armed = d.activate !== 'step'; toast(`傳送失敗，留在原地。${d.id} → ${to}：${bad}`, 7); }
    P.v.x = P.v.z = 0; Object.assign(I, { lookX: 0, lookY: 0, zoom: 0, toggle: false, use: false, jump: false }); expose(); busy = false; step(0); draw();
    await wait(Math.max(0, 800 - (performance.now() - t0))); el.classList.remove('on'); await wait(380); if (!busy) el.hidden = true;
  }
  const q = new THREE.Vector3(), basis = new THREE.Matrix4().lookAt(SUN, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), inv = basis.clone().invert();
  let time = 0, frame = 0;
  function step(dt) {
    if (busy) return; time += dt; updateDoors(W.doors, P.p, dt, CONFIG.door, P.y); P.update(I, dt, cam); lamps(dt, time); interact(dt); if (busy) return; sky.tick(time); W.tick(time); gfx.tick(time); sky.group.position.set(cam.position.x, 0, cam.position.z);
    const c = sun.shadow.camera, texel = (c.right - c.left) / sun.shadow.mapSize.x; // 貼齊陰影貼圖的格子；gfx 會改範圍與尺寸，所以每次現算
    q.set(P.p.x - Math.sin(P.yaw) * 18, W.field ? P.y : 0, P.p.z - Math.cos(P.yaw) * 18).applyMatrix4(inv); q.x = Math.round(q.x / texel) * texel; q.y = Math.round(q.y / texel) * texel; q.applyMatrix4(basis); sun.target.position.copy(q); sun.position.copy(q).addScaledVector(SUN, 80);
  }
  const paint = () => { W.ground.cover?.update(cam); if (!gfx.render(cam)) renderer.render(scene, cam); }; // 後期鏈沒開或故障時就是直接畫
  const draw = () => { if (!L.indoor && (!mobile || frame++ % 2 === 0)) renderer.shadowMap.needsUpdate = true; paint(); for (let n = 0; n < 3 && gfx.check(); n++) paint(); if (envC.check()) { mood(); paint(); } if (ground.check(W.ground)) paint(); const back = leaf.check(W.group, leafState), pineBack = pine.check(W.group, pineState), willowBack = willow.check(W.group, willowState), ancientBack = ancient.check(W.group, ancientState), shrubBack = shrub.check(W.group, shrubState); if (back || pineBack || willowBack || ancientBack || shrubBack) paint(); };
  const size = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.fov = cam.aspect < 1 ? 82 : CONFIG.fov; cam.updateProjectionMatrix(); gfx.resize(); }; addEventListener('resize', size); size(); step(0); draw();
  const api = { P, I, step, draw, cam, renderer, get busy() { return busy; }, get armed() { return armed; }, get leaf() { return { ...leafState, compiled: leaf.compiled }; }, get pine() { return { ...pineState, compiled: pine.compiled }; }, get willow() { return { ...willowState, compiled: willow.compiled }; }, get ancient() { return { ...ancientState, compiled: ancient.compiled }; }, get shrub() { return { ...shrubState, compiled: shrub.compiled }; }, get trunk() { return { ...trunkState }; }, get style() { return { ...styleState }; }, get storey() { return { ...storeyState }; }, get variant() { return { ...variantState }; }, get gfx() { return { ...gfxState }; }, get ground() { return { ...W.ground }; }, get env() { return envC.state(L.id); }, get audio() { return audio; }, get audioLine() { return AUDIO_OFF ? 'audio: off' : audio ? audio.line() : 'audio: 模組未載入'; } }, expose = () => { window.__walk = Object.assign(api, { report, W, L }); }; expose();
  $('loading').hidden = true; $('go').hidden = false; document.body.classList.add('ready');
  let on = false; const go = () => { on = true; $('start').hidden = true; document.body.classList.add('playing'); if (!I.touch) try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch {} }; $('go').addEventListener('click', go);
  const stats = Q.has('stats') ? (await import('./stats.js')).makeStats({ api, I, P, label: `leaf=${leaf.requested}${pine.requested === 'a' ? '' : ` pine=${pine.requested}`}${willow.requested === 'a' ? '' : ` willow=${willow.requested}`}${ancient.requested === 'a' ? '' : ` ancient=${ancient.requested}`}${shrub.requested === 'a' ? '' : ` shrub=${shrub.requested}`}${trunk.requested === 'v4' ? '' : ` trunk=${trunk.requested}`}${style.requested === 'default' ? '' : ` style=${style.requested}`}${storey.requested === 'default' ? '' : ` storey=${storey.requested}`}${variant.requested.map(([k, v]) => v === 'default' ? '' : ` ${k}=${v}`).join('')}${gfx.requested === 'default' ? '' : ` gfx=${gfx.requested}`} env=${Q.get('env') || 'a'}`, loadMs: performance.now() }) : null; if (stats) api.stats = stats;
  if (TEST) return; let last = performance.now(), acc = 0, cnt = 0;
  requestAnimationFrame(function loop(now) { const raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now; if (on && !busy) { stats?.drive(dt); step(dt); if (!busy) { draw(); stats?.frame(now, raw * 1000); } if (raw < .5) { acc += raw; cnt++; } if (acc > 3) { if (cnt / acc < 38 && ratio > .8) { ratio = Math.max(.8, ratio * .85); renderer.setPixelRatio(ratio); size(); } acc = cnt = 0; } } requestAnimationFrame(loop); });
}
boot().catch(e => { console.error(e); fail(e.message); });
