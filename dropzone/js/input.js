// Keyboard / mouse input with rebindable actions (stored in localStorage).
export const ACTIONS = [
  ['forward', 'Move Forward', 'KeyW', 'Movement'], ['back', 'Move Backward', 'KeyS', 'Movement'], ['left', 'Move Left', 'KeyA', 'Movement'], ['right', 'Move Right', 'KeyD', 'Movement'],
  ['jump', 'Jump / Deploy Glider', 'Space', 'Movement'], ['sprint', 'Sprint', 'ShiftLeft', 'Movement'], ['crouch', 'Crouch', 'ControlLeft', 'Movement'],
  ['fire', 'Fire / Use / Place', 'Mouse0', 'Combat'], ['aim', 'Aim Down Sights', 'Mouse2', 'Combat'], ['reload', 'Reload', 'KeyR', 'Combat'], ['interact', 'Interact / Pick Up', 'KeyE', 'Combat'],
  ['build', 'Toggle Build Mode', 'KeyQ', 'Building'], ['wall', 'Wall', 'KeyZ', 'Building'], ['floor', 'Floor', 'KeyX', 'Building'], ['stairs', 'Ramp', 'KeyC', 'Building'], ['roof', 'Roof', 'KeyV', 'Building'], ['material', 'Cycle Material', 'KeyF', 'Building'],
  ['slot1', 'Pickaxe', 'Digit1', 'Inventory'], ['slot2', 'Slot 2', 'Digit2', 'Inventory'], ['slot3', 'Slot 3', 'Digit3', 'Inventory'], ['slot4', 'Slot 4', 'Digit4', 'Inventory'], ['slot5', 'Slot 5', 'Digit5', 'Inventory'], ['slot6', 'Slot 6', 'Digit6', 'Inventory'],
  ['inventory', 'Inventory', 'AltLeft', 'Other'], ['map', 'Open Map', 'KeyM', 'Other'], ['emote', 'Emote', 'KeyB', 'Other'], ['stats', 'Show Performance', 'F3', 'Other'],
];
export const pretty = (code) => {
  if (!code) return 'None';
  if (code.startsWith('Mouse')) return ['LMB', 'MMB', 'RMB', 'Mouse 4', 'Mouse 5'][+code.slice(5)] || code;
  return code.replace('Key', '').replace('Digit', '').replace('Left', '').replace('Right', ' (R)').replace('Control', 'Ctrl').replace('Arrow', '') || code;
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.down = new Set(); this.pressedSet = new Set(); this.dx = 0; this.dy = 0; this.wheel = 0; this.locked = false; this.capture = null; this.onLock = () => {};
    this.binds = {}; for (const a of ACTIONS) this.binds[a[0]] = a[2];
    try { Object.assign(this.binds, JSON.parse(localStorage.getItem('dz_binds') || '{}')); } catch (e) {}
    const block = (e) => { if (this.locked) e.preventDefault(); };
    addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); if (e.code !== 'Escape') this.capture(e.code); else this.capture(null); return; }
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!e.repeat) { this.down.add(e.code); this.pressedSet.add(e.code); }
      if (this.locked || e.code === 'AltLeft' || e.code === 'Tab' || e.code === 'F3' || (e.code === 'Space' && !this.uiOpen)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); block(e); });
    addEventListener('blur', () => this.down.clear());
    canvas.addEventListener('mousedown', (e) => {
      if (this.capture) return;
      if (!this.locked) return; const c = 'Mouse' + e.button; this.down.add(c); this.pressedSet.add(c); e.preventDefault();
    });
    addEventListener('mouseup', (e) => { this.down.delete('Mouse' + e.button); });
    addEventListener('mousemove', (e) => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } });
    addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => { if (this.locked || e.target === canvas) e.preventDefault(); });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) this.down.clear(); this.onLock(this.locked); });
  }
  lock() { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  isDown(a) { return this.down.has(this.binds[a]); }
  pressed(a) { return this.pressedSet.has(this.binds[a]); }
  endFrame() { this.pressedSet.clear(); this.dx = 0; this.dy = 0; this.wheel = 0; }
  rebind(action, code) {
    for (const k in this.binds) if (this.binds[k] === code && k !== action) this.binds[k] = this.binds[action];
    this.binds[action] = code; localStorage.setItem('dz_binds', JSON.stringify(this.binds));
  }
  reset() { for (const a of ACTIONS) this.binds[a[0]] = a[2]; localStorage.removeItem('dz_binds'); }
}
