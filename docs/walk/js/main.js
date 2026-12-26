import * as THREE from '../vendor/three.module.min.js';
import { CONFIG } from './config.js';
import { validate } from './layout.js';
import { buildWorld, updateDoors } from './world.js';
import { makeSky, SUN } from './sky.js';
import { loadModels, debugColliders } from './models.js';
import { createInput } from './input.js';
import { Player } from './player.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), TEST = Q.has('test');
const fail = m => { $('start').hidden = true; $('error').hidden = false; $('errorText').textContent = m; };
async function boot() {
  const name = Q.get('layout') || 'dawnbell-row'; if (!/^[\w-]+$/.test(name)) throw new Error('layout 名稱只能用英數、底線與連字號');
  const url = new URL(`../layouts/${name}.json`, import.meta.url), res = await fetch(url, { cache: 'no-cache' }); if (!res.ok) throw new Error(`讀不到 layouts/${name}.json（${res.status}）`);
  let L; try { L = await res.json(); } catch (e) { throw new Error(`${name}.json 不是合法的 JSON：${e.message}`); }
  const err = validate(L); if (err.length) throw new Error(err.join('\n'));
  document.title = L.name; $('title').textContent = L.name; await new Promise(r => setTimeout(r, 30));

  const mobile = matchMedia('(pointer: coarse)').matches, canvas = $('view'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio, mobile ? 1.6 : 2); renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(CONFIG.fov, 1, .05, 7000); scene.fog = new THREE.Fog(0xb9c3cf, 70, 900);
  const sky = makeSky(mobile), es = new THREE.Scene(); es.add(sky.dome); const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, .03, 1, 5000).texture; scene.environmentIntensity = .42; sky.group.add(sky.dome); scene.add(sky.group);
  const hemi = new THREE.HemisphereLight(0xc4d6ee, 0x9a7d62, .75), sun = new THREE.DirectionalLight(0xffdcae, 3.7), SR = 42, SM = mobile ? 1536 : 2048; scene.add(hemi, sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.set(SM, SM); Object.assign(sun.shadow.camera, { left: -SR, right: SR, top: SR, bottom: -SR, near: 1, far: 160 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .035;
  const W = buildWorld(L, { mobile, base: url }); scene.add(W.group);
  const report = await loadModels(L, W, url, (i, n) => { $('loading').textContent = `正在載入模型 ${i}／${n}…`; }), DEBUG = Q.has('debug');
  if (DEBUG) scene.add(debugColliders(W));
  const lines = [...report.missing.map(x => `缺模型（先用佔位方塊）　${x}`), ...(DEBUG ? report.notes : [])]; if (lines.length) { $('report').textContent = lines.join('\n'); $('report').hidden = false; }
  const ui = { stick: $('stick'), knob: $('knob'), stickZone: $('stickZone'), view: $('bView'), sprint: $('bSprint'), use: $('bUse'), jump: $('bJump') }, I = createInput(canvas, ui, CONFIG), P = new Player(CONFIG, W, L.spawn); scene.add(P.body.g);

  // 固定數量的點光源，永遠分配給最近的燈；換燈時先淡出再淡入，不會閃。
  const pool = Array.from({ length: mobile ? 3 : 5 }, () => { const l = new THREE.PointLight(0xffc27a, 0, 11, 1.8); scene.add(l); return { l, t: null, k: 0 }; });
  function lamps(dt, t) {
    const room = W.roomAt(P.p.x, P.p.z)?.id || 'street', best = W.lights.map(s => [s, Math.hypot(s.x - P.p.x, s.z - P.p.z) + (s.room === room ? 0 : 9) + Math.max(0, Math.abs(s.y - P.y - 1.5) - 1.5) * 4]).sort((a, b) => a[1] - b[1]).slice(0, pool.length).map(x => x[0]), free = best.filter(s => !pool.some(p => p.t === s));
    for (const p of pool) { const keep = p.t && best.includes(p.t); p.k = Math.max(0, Math.min(1, p.k + (keep ? 1 : -1) * dt * 4)); if (!keep && p.k <= 0) { p.t = free.shift() || null; if (p.t) { p.l.position.set(p.t.x, p.t.y, p.t.z); p.l.color.set(p.t.color); } } p.l.intensity = p.t ? p.t.power * 2.2 * p.k * (p.t.fire ? .88 + .12 * Math.sin(t * 11 + p.t.x) * Math.sin(t * 7.3) : 1) : 0; }
    const g = room === 'street' ? 1 : .85; hemi.intensity += (.75 * g - hemi.intensity) * Math.min(1, dt * 3); scene.environmentIntensity += (.42 * g - scene.environmentIntensity) * Math.min(1, dt * 3);
  }
  let ac; function ring() { try { ac ||= new (window.AudioContext || webkitAudioContext)(); ac.resume?.(); const t = ac.currentTime; for (const [m, g, d] of [[.5, .22, 6], [1, .3, 4.5], [1.19, .16, 3.4], [1.5, .12, 2.6], [2.02, .14, 2], [2.74, .07, 1.2]]) { const o = ac.createOscillator(), a = ac.createGain(); o.frequency.value = 294 * m; a.gain.setValueAtTime(g * .5, t); a.gain.exponentialRampToValueAtTime(1e-4, t + d); o.connect(a).connect(ac.destination); o.start(t); o.stop(t + d); } } catch {} }
  let near = null, toastT = 0, place = null;
  function interact(dt) {
    if (P.fell) { P.fell = false; $('toast').textContent = '掉進雲海了，回到起點。'; $('toast').hidden = false; toastT = 4; }
    near = null; let bd = CONFIG.interactRange; for (const i of W.interact) { const d = Math.hypot(i.p[0] - P.p.x, i.p[1] - P.p.z) + (i.y !== undefined && Math.abs(i.y - P.y) > 2 ? 99 : 0); if (d < bd) { bd = d; near = i; } }
    ui.use.disabled = !near; $('prompt').hidden = !near; if (near) $('promptText').textContent = near.label; if (I.use) { I.use = false; if (near) { $('toast').textContent = near.text; $('toast').hidden = false; toastT = 5; if (near.bell) ring(); } } if (toastT > 0 && (toastT -= dt) <= 0) $('toast').hidden = true;
    const r = W.roomAt(P.p.x, P.p.z)?.name || L.name; if (r !== place) $('place').textContent = place = r; $('bView').textContent = P.view === 'first' ? '第一人稱' : '第三人稱';
  }
  const texel = 2 * SR / SM, q = new THREE.Vector3(), basis = new THREE.Matrix4().lookAt(SUN, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), inv = basis.clone().invert();
  let time = 0, frame = 0;
  function step(dt) {
    time += dt; updateDoors(W.doors, P.p, dt, CONFIG.door, P.y); P.update(I, dt, cam); lamps(dt, time); interact(dt); sky.tick(time); W.tick(time); sky.group.position.set(cam.position.x, 0, cam.position.z);
    q.set(P.p.x - Math.sin(P.yaw) * 18, 0, P.p.z - Math.cos(P.yaw) * 18).applyMatrix4(inv); q.x = Math.round(q.x / texel) * texel; q.y = Math.round(q.y / texel) * texel; q.applyMatrix4(basis); sun.target.position.copy(q); sun.position.copy(q).addScaledVector(SUN, 80);
  }
  const draw = () => { if (!mobile || frame++ % 2 === 0) renderer.shadowMap.needsUpdate = true; renderer.render(scene, cam); };
  const size = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.fov = cam.aspect < 1 ? 82 : CONFIG.fov; cam.updateProjectionMatrix(); }; addEventListener('resize', size); size(); step(0); draw();
  window.__walk = { report, P, W, I, L, step, draw, cam, renderer };
  $('loading').hidden = true; $('go').hidden = false; document.body.classList.add('ready');
  let on = false; const go = () => { on = true; $('start').hidden = true; document.body.classList.add('playing'); if (!I.touch) try { canvas.requestPointerLock?.()?.catch?.(() => {}); } catch {} }; $('go').addEventListener('click', go);
  if (TEST) return; let last = performance.now(), acc = 0, cnt = 0;
  requestAnimationFrame(function loop(now) { const raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now; if (on) { step(dt); draw(); if (raw < .5) { acc += raw; cnt++; } if (acc > 3) { if (cnt / acc < 38 && ratio > .8) { ratio = Math.max(.8, ratio * .85); renderer.setPixelRatio(ratio); size(); } acc = cnt = 0; } } requestAnimationFrame(loop); });
}
boot().catch(e => { console.error(e); fail(e.message); });
