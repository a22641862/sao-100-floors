// 所有手感參數集中在這裡，單位：公尺、秒、弧度。
export const CONFIG = {
  speed: { walk: 4, run: 7, sprint: 10 },
  accel: 14,
  jump: { velocity: 6.33, gravity: 20 }, // 跳高 = velocity² ÷ (2 × gravity) ≈ 1.0 m
  player: { height: 1.7, eye: 1.6, radius: 0.3, step: 0.3, clearance: 1.8 },
  look: { mouse: 0.0022, touch: 0.0052, maxPitch: 1.45 },
  fov: 72,
  third: { distance: 3.6, min: 1.2, max: 7, pivot: 1.5, skin: 0.22, returnSpeed: 7 },
  door: { trigger: 2.7, speed: 5, angle: 1.75 },
  interactRange: 2.4,
  stick: { radius: 56, dead: 0.12, runAt: 0.92 },
  startView: 'first'
};
