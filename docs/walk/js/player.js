import * as THREE from '../vendor/three.module.min.js';
// 簡易人形佔位：沒有角色美術，只有會擺動的關節。
function dummy() {
  const g = new THREE.Group(), M = (c, r = .8) => new THREE.MeshStandardMaterial({ color: c, roughness: r }), skin = M(0xc9b79f), top = M(0x6f8f8a), bot = M(0x4b5058), J = {};
  const part = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }, cap = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 10);
  part(g, new THREE.SphereGeometry(.115, 16, 12), skin, 0, 1.57, 0).scale.y = 1.12; part(g, cap(.05, .06), skin, 0, 1.43, 0); part(g, cap(.155, .28), top, 0, 1.18, 0).scale.z = .72; part(g, cap(.135, .08), bot, 0, .92, 0).scale.z = .78;
  for (const s of [-1, 1]) { const hip = new THREE.Group(), knee = new THREE.Group(), sh = new THREE.Group(), el = new THREE.Group(); hip.position.set(s * .09, .9, 0); knee.position.y = -.42; hip.add(knee); part(hip, cap(.07, .3), bot, 0, -.2, 0); part(knee, cap(.055, .3), bot, 0, -.2, 0); part(knee, new THREE.BoxGeometry(.1, .08, .25), M(0x37322e), 0, -.43, -.05); sh.position.set(s * .215, 1.36, 0); el.position.y = -.28; sh.add(el); part(sh, cap(.048, .2), top, 0, -.13, 0); part(el, cap(.04, .2), skin, 0, -.13, 0); g.add(hip, sh); J[s] = { hip, knee, sh, el }; }
  return { g, J };
}
const RISE = .05; // 秒：高度場場景裡，腳低於支撐面時多久內要追平
export class Player {
  constructor(cfg, world, spawn) { this.cfg = cfg; this.view = cfg.startView; this.dist = cfg.third.distance; this.body = dummy(); this.enter(world, spawn); }
  // 進入一個場景：位置與面向照 spawn，速度、跳躍、相機全部歸零；人稱與鏡頭距離保留
  enter(world, spawn) { this.world = world; this.p = { x: spawn.position[0], z: spawn.position[1] }; this.yaw = (spawn.yaw || 0) * Math.PI / 180; this.pitch = 0; this.v = { x: 0, z: 0 }; this.y = world.heightAt(this.p.x, this.p.z); this.vy = 0; this.air = false; this.want = 0; this.home = spawn.position; this.fell = false; this.floor = this.y; this.last = { ...this.p }; this.speed = 0; this.boom = 0; this.ball = this.y; this.slip = 0; this.lag = 0; this.blend = this.view === 'third' ? 1 : 0; this.face = this.yaw; this.phase = 0; }
  update(I, dt, cam) {
    const c = this.cfg, W = this.world; I.poll();
    this.yaw -= I.lookX; this.pitch = Math.max(-c.look.maxPitch, Math.min(c.look.maxPitch, this.pitch - I.lookY)); I.lookX = I.lookY = 0;
    if (I.toggle) { this.view = this.view === 'first' ? 'third' : 'first'; I.toggle = false; } this.dist = Math.max(c.third.min, Math.min(c.third.max, this.dist + I.zoom)); I.zoom = 0;
    const s = Math.sin(this.yaw), k = Math.cos(this.yaw), mag = Math.min(1, Math.hypot(I.mx, I.mz)), sp = I.sprint ? c.speed.sprint : I.run ? c.speed.run : c.speed.walk, full = I.sprint || I.run ? 1 / (mag || 1) : 1;
    const tx = (I.mx * k + I.mz * s) * sp * full, tz = (-I.mx * s + I.mz * k) * sp * full, a = 1 - Math.exp(-c.accel * dt); this.v.x += (tx - this.v.x) * a; this.v.z += (tz - this.v.z) * a;
    if (this.p.x !== this.last.x || this.p.z !== this.last.z) this.floor = W.heightAt(this.p.x, this.p.z, this.y + c.player.step); // 被外部移動過
    const before = W.field && !this.air ? this.footing(this.y + c.player.step) : null; if (before !== null) this.slide(dt, W, c); else this.slip = 0;
    const tol = this.air ? .02 : c.player.step, px = this.p.x, pz = this.p.z, n = Math.max(1, Math.ceil(Math.hypot(this.v.x, this.v.z) * dt / .12)); // 分段推進，衝刺也不穿牆
    for (let i = 0; i < n; i++) { const ox = this.p.x, oz = this.p.z; this.p.x += this.v.x * dt / n; this.p.z += this.v.z * dt / n; const feet = this.air ? this.y : Math.max(this.y, this.floor), up = feet + c.player.step; W.colliders.resolve(this.p, c.player.radius, up, feet + (this.air ? c.player.height : c.player.clearance), feet + tol); if (W.field) this.climb(ox, oz, feet, W, c); const h = W.heightAt(this.p.x, this.p.z, up); if (h - feet <= 3 && !this.air) this.floor = Math.max(h, W.colliders.support(this.p, c.player.radius - .02, up)); if (h - feet > 3) { this.p.x = ox; this.p.z = oz; break; } }
    if (before !== null) { const now = this.footing(this.y + c.player.step); if (now !== null && before - now < 12 * dt) this.y += now - before; } // 貼地：跟著地形升降，不靠平滑追趕；掉得太快就交給重力
    this.vertical(I, dt, W, c); this.speed = dt ? Math.hypot(this.p.x - px, this.p.z - pz) / dt : 0;
    this.animate(dt); this.camera(cam, dt);
  }
  // ---- 高度場的坡度規則：只在踩著地形本身時生效，平台、樓板、物件上都不算 ----
  footing(ref) { const h = this.world.terrainAt(this.p.x, this.p.z, ref); return h !== null && this.floor <= h + .01 ? h : null; }
  // 站在 40° 以上：沿最陡的方向往下滑，直到平緩處或谷底
  slide(dt, W, c) {
    const s0 = W.steepAt(this.p.x, this.p.z, this.y + c.player.step); if (!s0) { this.slip = 0; return; } this.slip = Math.min(6, this.slip + 12 * dt); let left = this.slip * dt / Math.hypot(1, s0.tan);
    while (left > 1e-6) { const s = W.steepAt(this.p.x, this.p.z, this.y + c.player.step); if (!s) break; const d = Math.min(.12, left), q = { x: this.p.x - s.x * d, z: this.p.z - s.z * d }; left -= d; W.colliders.resolve(q, c.player.radius, s.h + c.player.step, s.h + c.player.clearance, s.h + c.player.step); const h = W.terrainAt(q.x, q.z, s.h + c.player.step); if (h === null || h > s.h) break; this.p = q; this.floor = h; }
  }
  // 這一小段移動若爬上 40° 以上的坡，去掉上坡分量，只留橫移。跳躍時可以到「拋物線高度＋跨步 0.3 m」
  climb(ox, oz, feet, W, c) {
    const p = this.p, ref = feet + c.player.step, h0 = W.terrainAt(ox, oz, ref), lim = this.air ? this.ball + c.player.step : h0 === null || this.floor > h0 + .01 ? ref : h0, from = W.steepAt(ox, oz, ref); let cut = false;
    for (let k = 0; k < 4; k++) {
      const s = W.steepAt(p.x, p.z, ref); if (!s || s.h <= lim + 1e-6) break; const up = (p.x - ox) * s.x + (p.z - oz) * s.z;
      if (up <= 1e-9 && !from) break; if (k === 3 || up <= 1e-9) { p.x = ox; p.z = oz; return; } p.x -= s.x * up * 1.000001; p.z -= s.z * up * 1.000001; cut = true;
    }
    if (cut) { const q = { ...p }; W.colliders.resolve(q, c.player.radius, ref, feet + c.player.clearance, ref); if (Math.hypot(q.x - p.x, q.z - p.z) > 1e-4) { p.x = ox; p.z = oz; } }
  }
  // 往支撐面靠攏一格，回傳新高度。高度場場景裡支撐面突然變高（踏上台緣、岩石旁的高地）時，指數平滑會讓腳留在地面下約 0.2 秒，
  // 所以往上改成 RISE 秒內追平；往下與沒有高度場的場景維持原本的平滑。
  settle(floor, y, dt, follow) {
    if (!this.world.field || floor <= y) { this.lag = 0; return y + (floor - y) * follow; }
    const left = RISE - this.lag; if (dt >= left - 1e-9) { this.lag = 0; return floor; }
    this.lag += dt; return y + (floor - y) * Math.max(follow, dt / left);
  }
  // 垂直運動：站著時平滑跟隨地面（台階不會一格一格跳）；跳起或踩空超過 0.7 m 就交給重力。
  vertical(I, dt, W, c) {
    const r = c.player.radius - .02, floor = this.air ? Math.max(W.heightAt(this.p.x, this.p.z, this.y + c.player.step), W.colliders.support(this.p, r, this.y + .02)) : this.floor, G = c.jump.gravity, follow = 1 - Math.exp(-16 * dt); if (I.jump) { this.want = .12; I.jump = false; }
    if (!this.air) { if (this.want > 0 && W.field && this.footing(this.y + c.player.step) !== null && W.steepAt(this.p.x, this.p.z, this.y + c.player.step)) this.want = 0; if (this.want > 0) { this.air = true; this.vy = c.jump.velocity; this.want = 0; this.ball = this.y; } else if (this.y - floor > .7) { this.air = true; this.vy = 0; this.ball = this.y; } }
    if (this.air) {
      const from = this.y, head = c.player.height; let y = from + this.vy * dt - G * dt * dt / 2; this.vy -= G * dt; this.ball += y - from;
      if (y > from) { const top = W.colliders.ceiling(this.p, c.player.radius, from + head - .02) - head - .01; if (y > top) { y = Math.max(from, top); this.vy = Math.min(0, this.vy); this.ball = Math.min(this.ball, y); } }
      if (y <= floor) { if (from >= floor || (W.field && W.terrainAt(this.p.x, this.p.z, from + c.player.step) === floor)) y = floor; else y = this.settle(floor, Math.max(y, from), dt, follow); if (this.vy <= 0) { this.air = false; this.vy = 0; this.floor = floor; } }
      this.y = y;
    } else this.y = this.settle(floor, this.y, dt, follow);
    this.want = Math.max(0, this.want - dt);
    if (this.y < -40) { this.p = { x: this.home[0], z: this.home[1] }; this.v = { x: 0, z: 0 }; this.y = W.heightAt(...this.home); this.air = false; this.vy = 0; this.fell = true; this.floor = this.y; }
    this.last = { ...this.p }; // 掉出世界：回到起點
  }
  animate(dt) {
    const v = this.speed, { g, J } = this.body; if (v > .3) { const t = Math.atan2(-this.v.x, -this.v.z); let d = ((t - this.face + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; this.face += d * (1 - Math.exp(-12 * dt)); }
    this.phase += dt * (v < .3 ? 0 : 4.2 + v * .95); const A = Math.min(1, v / 7) * .75 + (v > .3 ? .18 : 0); g.position.set(this.p.x, this.y + Math.abs(Math.sin(this.phase)) * A * .05, this.p.z); g.rotation.set(-A * .12, this.face, 0, 'YXZ');
    for (const s of [-1, 1]) { const w = Math.sin(this.phase) * s; J[s].hip.rotation.x = w * A; J[s].knee.rotation.x = -Math.max(0, Math.cos(this.phase) * s) * A * 1.5; J[s].sh.rotation.x = -w * A * .9; J[s].sh.rotation.z = s * .08; J[s].el.rotation.x = .15 + A * 1.1; if (this.air) { J[s].hip.rotation.x = s > 0 ? .7 : .15; J[s].knee.rotation.x = s > 0 ? -1.1 : -.6; J[s].sh.rotation.z = s * .5; } }
  }
  camera(cam, dt) {
    const c = this.cfg, cp = Math.cos(this.pitch), f = { x: -Math.sin(this.yaw) * cp, y: Math.sin(this.pitch), z: -Math.cos(this.yaw) * cp }, back = { x: -f.x, y: -f.y, z: -f.z };
    const want = this.view === 'third' ? 1 : 0; this.blend += (want - this.blend) * (1 - Math.exp(-11 * dt)); if (Math.abs(want - this.blend) < .004) this.blend = want;
    const eye = c.player.eye + (c.third.pivot - c.player.eye) * this.blend, o = { x: this.p.x, y: this.y + eye, z: this.p.z }; let max = this.dist * this.blend; if (back.y < 0) max = Math.min(max, (eye - .25) / -back.y);
    const free = max > .01 ? this.world.colliders.cast(o, back, max, c.third.skin) : 0; // 撞牆立刻收短，離牆再慢慢放長
    this.boom = free < this.boom ? free : this.boom + (free - this.boom) * (1 - Math.exp(-c.third.returnSpeed * dt));
    cam.position.set(o.x + back.x * this.boom, o.y + back.y * this.boom, o.z + back.z * this.boom); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); this.body.g.visible = this.boom > .75;
  }
}
