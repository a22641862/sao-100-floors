// 鍵盤、滑鼠、觸控統一輸出成 {mx, mz, run, sprint} 與視角增量。
export function createInput(el, ui, cfg) {
  const I = { mx: 0, mz: 0, run: false, sprint: false, lookX: 0, lookY: 0, zoom: 0, toggle: false, use: false, jump: false, touch: matchMedia('(pointer: coarse)').matches };
  const keys = new Set(); let sprintOn = false, stick = null, look = null, drag = null, sx = 0, sy = 0;
  addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey) return; if (!e.repeat) { if (e.code === 'KeyV') I.toggle = true; if (e.code === 'KeyE') I.use = true; if (e.code === 'Space') I.jump = true; } if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); keys.add(e.code); });
  addEventListener('keyup', e => keys.delete(e.code)); const clear = () => { keys.clear(); endStick(); look = drag = null; }; addEventListener('blur', clear); document.addEventListener('visibilitychange', clear);
  // 滑鼠：優先 Pointer Lock；被嵌入頁面擋下時退回按住拖曳。
  el.addEventListener('click', e => { if (e.pointerType !== 'touch' && !I.touch && !document.pointerLockElement) try { el.requestPointerLock?.()?.catch?.(() => {}); } catch {} });
  addEventListener('mousemove', e => { if (document.pointerLockElement === el) { I.lookX += e.movementX * cfg.look.mouse; I.lookY += e.movementY * cfg.look.mouse; } });
  el.addEventListener('wheel', e => { e.preventDefault(); I.zoom += Math.sign(e.deltaY) * .4; }, { passive: false });
  const setStick = () => { ui.knob.style.transform = `translate(${sx * cfg.stick.radius}px,${sy * cfg.stick.radius}px)`; ui.stick.classList.toggle('run', Math.hypot(sx, sy) >= cfg.stick.runAt); };
  function endStick() { stick = null; sx = sy = 0; setStick(); if (I.touch && sprintOn) { sprintOn = false; ui.sprint.setAttribute('aria-pressed', 'false'); } }
  const moveStick = e => { const r = ui.stick.getBoundingClientRect(); let x = (e.clientX - r.left - r.width / 2) / cfg.stick.radius, y = (e.clientY - r.top - r.height / 2) / cfg.stick.radius; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } sx = x; sy = y; setStick(); };
  ui.stickZone.addEventListener('pointerdown', e => { if (stick !== null) return; stick = e.pointerId; ui.stickZone.setPointerCapture(stick); moveStick(e); e.preventDefault(); });
  ui.stickZone.addEventListener('pointermove', e => { if (e.pointerId === stick) moveStick(e); }); for (const t of ['pointerup', 'pointercancel']) ui.stickZone.addEventListener(t, e => { if (e.pointerId === stick) endStick(); });
  el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { if (!document.pointerLockElement) { drag = e.pointerId; look = null; el._x = e.clientX; el._y = e.clientY; } } else if (look === null) { I.touch = true; document.body.classList.add('touch'); look = e.pointerId; el._x = e.clientX; el._y = e.clientY; el.setPointerCapture(look); } });
  el.addEventListener('pointermove', e => { const t = e.pointerId === look, m = e.pointerId === drag && !document.pointerLockElement; if (!t && !m) return; const k = t ? cfg.look.touch : cfg.look.mouse * 1.6; I.lookX += (e.clientX - el._x) * k; I.lookY += (e.clientY - el._y) * k; el._x = e.clientX; el._y = e.clientY; });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, e => { if (e.pointerId === look) look = null; if (e.pointerId === drag) drag = null; });
  const tap = (n, fn) => n.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
  tap(ui.view, () => { I.toggle = true; }); tap(ui.use, () => { I.use = true; }); tap(ui.jump, () => { I.jump = true; }); tap(ui.sprint, () => { sprintOn = !sprintOn; ui.sprint.setAttribute('aria-pressed', sprintOn); });
  for (const t of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(t, e => e.preventDefault());
  if (I.touch) document.body.classList.add('touch');
  I.poll = () => {
    const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0; let x = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), z = k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp'); const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; }
    const s = Math.hypot(sx, sy); if (s > cfg.stick.dead) { x = sx; z = sy; } I.mx = x; I.mz = z; I.run = s >= cfg.stick.runAt || !!k('ShiftLeft', 'ShiftRight'); I.sprint = sprintOn || !!k('KeyQ');
  };
  return I;
}
