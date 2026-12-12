// Collision world: spatial hash of boxes / ramps / tree circles, player body mover, raycasts.
import { heightAt, WATER_Y } from './terrain.js';

const CS = 8;
const key = (cx, cz) => (cx + 512) * 1024 + (cz + 512);

export class Hash {
  constructor() { this.m = new Map(); this.stamp = 1; }
  insert(o) {
    const ax = Math.floor(o.x0 / CS), bx = Math.floor(o.x1 / CS), az = Math.floor(o.z0 / CS), bz = Math.floor(o.z1 / CS);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
      const k = key(x, z); let a = this.m.get(k); if (!a) this.m.set(k, (a = []));
      a.push(o);
    }
    o._h = true;
  }
  remove(o) {
    const ax = Math.floor(o.x0 / CS), bx = Math.floor(o.x1 / CS), az = Math.floor(o.z0 / CS), bz = Math.floor(o.z1 / CS);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
      const a = this.m.get(key(x, z)); if (!a) continue;
      const i = a.indexOf(o); if (i >= 0) a.splice(i, 1);
    }
    o._h = false;
  }
  clear() { this.m.clear(); }
  // calls cb(o) once for each object overlapping rect
  query(x0, z0, x1, z1, cb) {
    const st = ++this.stamp;
    const ax = Math.floor(x0 / CS), bx = Math.floor(x1 / CS), az = Math.floor(z0 / CS), bz = Math.floor(z1 / CS);
    for (let x = ax; x <= bx; x++) for (let z = az; z <= bz; z++) {
      const a = this.m.get(key(x, z)); if (!a) continue;
      for (let i = 0; i < a.length; i++) { const o = a[i]; if (o._q === st) continue; o._q = st; cb(o); }
    }
  }
  // 2D DDA along a ray. cb(o) returns the best t so far (Infinity if none); stops when passed.
  traverse(ox, oz, dx, dz, tMax, cb) {
    const st = ++this.stamp;
    let cx = Math.floor(ox / CS), cz = Math.floor(oz / CS);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(CS / dx) : Infinity, tdz = dz !== 0 ? Math.abs(CS / dz) : Infinity;
    let tx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CS - ox : ox - cx * CS) / Math.abs(dx)) : Infinity;
    let tz = dz !== 0 ? ((dz > 0 ? (cz + 1) * CS - oz : oz - cz * CS) / Math.abs(dz)) : Infinity;
    let t = 0, best = Infinity;
    for (let i = 0; i < 400 && t <= tMax && t <= best; i++) {
      const a = this.m.get(key(cx, cz));
      if (a) for (let j = 0; j < a.length; j++) { const o = a[j]; if (o._q === st) continue; o._q = st; const r = cb(o); if (r < best) best = r; }
      if (tx < tz) { t = tx; tx += tdx; cx += sx; } else { t = tz; tz += tdz; cz += sz; }
    }
    return best;
  }
}

export const boxes = new Hash();   // walls, floors, ramps, props (solid)
export const trees = new Hash();   // round obstacles (trees, rocks): {x,z,r,y0,y1,alive,kind}

export function addBox(x0, y0, z0, x1, y1, z1, owner = null) {
  const b = { x0, y0, z0, x1, y1, z1, owner, ramp: null };
  boxes.insert(b); return b;
}
// Ramp: axis aligned run direction (ax,az), centre (cx,cz), length `len`, width `wid`, rising `rise` from baseY
export function addRamp(cx, cz, ax, az, len, wid, baseY, rise, owner = null) {
  const hx = ax !== 0 ? len / 2 : wid / 2, hz = az !== 0 ? len / 2 : wid / 2;
  const b = { x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz, y0: baseY, y1: baseY + rise, owner, ramp: { cx, cz, ax, az, len, baseY, rise } };
  boxes.insert(b); return b;
}
export function rampH(r, x, z) {
  const t = ((x - r.cx) * r.ax + (z - r.cz) * r.az) / r.len + 0.5;
  return r.baseY + t * r.rise;
}
export function removeBox(b) { if (b._h) boxes.remove(b); }

const STEP = 0.8, MANTLE = 0.95;
export const GRAV = 26;

export function rockH(o, x, z) {
  const d = Math.hypot(x - o.x, z - o.z) / o.r; if (d >= 1) return -1e9;
  return o.gy + o.top * Math.pow(1 - d * d, 0.7);
}
export function groundAt(x, z, refY, r) {
  let g = heightAt(x, z), water = false;
  trees.query(x - 0.3, z - 0.3, x + 0.3, z + 0.3, (o) => { if (o.kind !== 'rock' || !o.alive) return; const h = rockH(o, x, z); if (h <= refY + 0.95 && h > g) { g = h; water = false; } });
  if (g < WATER_Y) { g = WATER_Y; water = true; }
  const rr = r * 0.7;
  boxes.query(x - rr, z - rr, x + rr, z + rr, (b) => {
    if (b.ramp) {
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) {
        const h = rampH(b.ramp, x, z);
        if (h <= refY + 0.9 && h > g) { g = h; water = false; }
      }
    } else if (b.y1 <= refY + 0.35 && b.y1 > g && x + rr > b.x0 && x - rr < b.x1 && z + rr > b.z0 && z - rr < b.z1) { g = b.y1; water = false; }
  });
  return { g, water };
}

// body: {pos:Vector3, vel:Vector3, r, h, onGround, inWater}
export function moveBody(b, dt, gravity = true) {
  const { pos, vel, r } = b;
  // horizontal, axis by axis
  for (let ax = 0; ax < 2; ax++) {
    const d = (ax === 0 ? vel.x : vel.z) * dt; if (d === 0) continue;
    if (ax === 0) pos.x += d; else pos.z += d;
    boxes.query(pos.x - r, pos.z - r, pos.x + r, pos.z + r, (o) => {
      if (o.ramp) return;
      if (pos.x + r <= o.x0 || pos.x - r >= o.x1 || pos.z + r <= o.z0 || pos.z - r >= o.z1 || pos.y + b.h <= o.y0 + 0.02 || pos.y + 0.03 >= o.y1) { if (o.pass === b) o.pass = null; return; }
      if (o.pass === b) return;
      if (pos.y + b.h <= o.y0 + 0.02 || pos.y + 0.03 >= o.y1) return;
      if (b.climbY !== undefined && o.y1 <= b.climbY + 0.02) return;
      if (o.y1 - pos.y <= STEP && (b.onGround || vel.y <= 0.5)) { pos.y = o.y1; if (vel.y < 0) vel.y = 0; b.onGround = true; return; }
      // vault / mantle: airborne and the ledge is within reach -> pull up onto it (needs headroom)
      if (b.canMantle && !b.onGround && vel.y > -5 && o.y1 - pos.y <= MANTLE && o.y1 - pos.y > 0.2 && !b.climbing) {
        let clear = true; boxes.query(o.x0, o.z0, o.x1, o.z1, (q) => { if (q !== o && !q.ramp && q.y0 >= o.y1 - 0.01 && q.y0 < o.y1 + b.h + 0.1 && pos.x + r > q.x0 && pos.x - r < q.x1 && pos.z + r > q.z0 && pos.z - r < q.z1) clear = false; });
        if (clear) { b.climbing = true; b.climbY = o.y1 + 0.02; b.climbDir = d > 0 ? 1 : -1; b.climbAx = ax; return; }
      }
      // push out along this axis by the SMALLEST penetration (never snap across the whole box)
      if (ax === 0) { const pen = d > 0 ? pos.x + r - o.x0 : o.x1 - (pos.x - r); if (pen > 0) { pos.x += d > 0 ? -pen : pen; vel.x = 0; } }
      else { const pen = d > 0 ? pos.z + r - o.z0 : o.z1 - (pos.z - r); if (pen > 0) { pos.z += d > 0 ? -pen : pen; vel.z = 0; } }
    });
    trees.query(pos.x - r - 1, pos.z - r - 1, pos.x + r + 1, pos.z + r + 1, (o) => {
      if (!o.alive || pos.y > o.y1 || pos.y + b.h < o.y0) return;
      if (o.kind === 'rock') {   // rocks are walkable domes: block only when the face is too steep to step onto
        const dd0 = Math.hypot(pos.x - o.x, pos.z - o.z); if (dd0 >= o.r) return;
        if (rockH(o, pos.x, pos.z) - pos.y <= STEP + 0.1) return;
      }
      const dx = pos.x - o.x, dz = pos.z - o.z, dd = Math.hypot(dx, dz), m = o.r + r;
      if (dd < m && dd > 1e-4) { pos.x = o.x + (dx / dd) * m; pos.z = o.z + (dz / dd) * m; }
    });
  }
  // mantle rise: float up the ledge, then step forward onto it
  if (b.climbing) {
    pos.y = Math.min(b.climbY, pos.y + 7.5 * dt); vel.y = 0; b.onGround = false;
    if (pos.y >= b.climbY - 1e-3) { b.climbing = false; b.onGround = true; b.climbDone = 0.12; }
    return;
  }
  if (b.climbDone > 0) { b.climbDone -= dt; if (b.climbDone <= 0) b.climbY = undefined; }
  // vertical
  if (gravity) { if (!b.onGround) vel.y -= GRAV * dt; }
  let newY = pos.y + vel.y * dt;
  const was = b.onGround;
  const { g, water } = groundAt(pos.x, pos.z, pos.y, r);
  b.inWater = water && newY <= g + 0.2;
  if (vel.y <= 0) {
    if (newY <= g + 0.001) { newY = g; vel.y = 0; b.onGround = true; }
    else if (was && pos.y - g <= 0.6 && vel.y === 0) { newY = g; b.onGround = true; }
    else b.onGround = false;
  } else {
    b.onGround = false;
    boxes.query(pos.x - r * 0.8, pos.z - r * 0.8, pos.x + r * 0.8, pos.z + r * 0.8, (o) => {
      if (o.ramp) return;
      if (pos.x + r * 0.8 <= o.x0 || pos.x - r * 0.8 >= o.x1 || pos.z + r * 0.8 <= o.z0 || pos.z - r * 0.8 >= o.z1) return;
      if (o.y0 >= pos.y + b.h - 0.05 && o.y0 <= newY + b.h) { newY = o.y0 - b.h; vel.y = 0; }
    });
  }
  pos.y = newY;
}

// ---------- ray casting against static world ----------
const _res = { t: 0, kind: '', obj: null, nx: 0, ny: 1, nz: 0 };
export function raycastStatic(ox, oy, oz, dx, dy, dz, maxT, skipTrees = false) {
  let bestT = maxT, kind = '', obj = null, nx = 0, ny = 1, nz = 0;
  // boxes
  boxes.traverse(ox, oz, dx, dz, bestT, (b) => {
    let t0 = 0, t1 = bestT, axis = -1, sgn = 0;
    const o = [ox, oy, oz], d = [dx, dy, dz], mn = [b.x0, b.y0, b.z0], mx = [b.x1, b.y1, b.z1];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) { if (o[i] < mn[i] || o[i] > mx[i]) return Infinity; continue; }
      let ta = (mn[i] - o[i]) / d[i], tb = (mx[i] - o[i]) / d[i], s = -1;
      if (ta > tb) { const tmp = ta; ta = tb; tb = tmp; s = 1; }
      if (ta > t0) { t0 = ta; axis = i; sgn = s; }
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
    if (t0 <= 0 || t0 >= bestT) return Infinity;
    if (b.ramp) { const hx = ox + dx * t0, hz = oz + dz * t0, hy = oy + dy * t0; if (hy > rampH(b.ramp, hx, hz) + 0.15) return Infinity; }
    bestT = t0; kind = 'box'; obj = b; nx = ny = nz = 0;
    if (axis === 0) nx = sgn; else if (axis === 1) ny = sgn; else nz = sgn;
    return t0;
  });
  if (!skipTrees) {
    trees.traverse(ox, oz, dx, dz, bestT, (o) => {
      if (!o.alive) return Infinity;
      const fx = ox - o.x, fz = oz - o.z, a = dx * dx + dz * dz; if (a < 1e-9) return Infinity;
      const bq = fx * dx + fz * dz, c = fx * fx + fz * fz - o.r * o.r, disc = bq * bq - a * c;
      if (disc < 0) return Infinity;
      const t = (-bq - Math.sqrt(disc)) / a; if (t <= 0 || t >= bestT) return Infinity;
      const y = oy + dy * t; if (y < o.y0 || y > o.y1) return Infinity;
      bestT = t; kind = 'tree'; obj = o; nx = (ox + dx * t - o.x) / o.r; ny = 0; nz = (oz + dz * t - o.z) / o.r; return t;
    });
  }
  // terrain: march + bisect
  {
    let prev = 0, step = 1.2;
    for (let t = 0; t < bestT; t += step) {
      const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
      if (y < heightAt(x, z)) {
        let lo = prev, hi = t;
        for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; if (oy + dy * m < heightAt(ox + dx * m, oz + dz * m)) hi = m; else lo = m; }
        if (hi < bestT) { bestT = hi; kind = 'terrain'; obj = null; nx = 0; ny = 1; nz = 0; }
        break;
      }
      prev = t; step = Math.min(8, 1.2 + t * 0.02);
    }
  }
  if (!kind) return null;
  _res.t = bestT; _res.kind = kind; _res.obj = obj; _res.nx = nx; _res.ny = ny; _res.nz = nz;
  return _res;
}

export function lineClear(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
  if (len < 0.01) return true;
  return !raycastStatic(ax, ay, az, dx / len, dy / len, dz / len, len - 0.3, false);
}

// ray vs fighter hit volumes. returns {t, head} or null
export function rayFighter(ox, oy, oz, dx, dy, dz, maxT, f) {
  const p = f.pos, h = f.crouch ? 1.35 : 1.75;
  // head sphere
  const hx = p.x, hy = p.y + h - 0.2, hz = p.z, hr = 0.27;
  let best = null;
  {
    const fx = ox - hx, fy = oy - hy, fz = oz - hz;
    const b = fx * dx + fy * dy + fz * dz, c = fx * fx + fy * fy + fz * fz - hr * hr, disc = b * b - c;
    if (disc >= 0) { const t = -b - Math.sqrt(disc); if (t > 0 && t < maxT) best = { t, head: true }; }
  }
  // body cylinder
  const a = dx * dx + dz * dz;
  if (a > 1e-9) {
    const fx = ox - p.x, fz = oz - p.z, br = 0.42;
    const bq = fx * dx + fz * dz, c = fx * fx + fz * fz - br * br, disc = bq * bq - a * c;
    if (disc >= 0) {
      const t = (-bq - Math.sqrt(disc)) / a, y = oy + dy * t;
      if (t > 0 && t < maxT && y >= p.y && y <= p.y + h - 0.45 && (!best || t < best.t)) best = { t, head: false };
    }
  }
  return best;
}
