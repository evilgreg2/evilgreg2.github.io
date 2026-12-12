// Procedural buildings and points of interest. Everything static is merged per material and registered as colliders.
import * as THREE from 'three';
import { Batch, boxGeo, wedgeGeo, gableGeo } from './geo.js';
import { addBox, addRamp } from './physics.js';
import { heightAt, POIS, poiById, slopeAt, roadDist, ROADS, addFlat } from './terrain.js';
import { signTexture } from './textures.js';
import { srand } from './util.js';

const r = (a, b) => a + srand() * (b - a);

export class Builder {
  constructor(world) { this.w = world; this.b = new Batch(); this.m = world.mats; this.group = new THREE.Group(); world.group.add(this.group); }
  gy(x, z, w = 0, d = 0) {
    let m = heightAt(x, z);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) m = Math.max(m, heightAt(x + dx * w / 2, z + dz * d / 2));
    return m;
  }
  solid(mat, x0, y0, z0, x1, y1, z1, { ts = 4, collide = true } = {}) {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001 || z1 - z0 < 0.001) return;
    const rec = this.b.box(mat, x0, y0, z0, x1, y1, z1, ts);
    if (collide) {
      const bx = addBox(x0, y0, z0, x1, y1, z1), thin = Math.min(x1 - x0, y1 - y0, z1 - z0);
      if (y0 > -1 && Math.max(x1 - x0, z1 - z0, y1 - y0) < 42) { const k = this.matKind(mat); bx.owner = { isStatic: true, rec, box: bx, mat: k, hp: { wood: 110, stone: 220, metal: 360 }[k] * Math.min(6, Math.max(1, thin / 0.45)), x: (x0 + x1) / 2, z: (z0 + z1) / 2, y: (y0 + y1) / 2 }; }
    }
  }
  matKind(mat) {
    const m = this.m, n = Object.keys(m).find((k) => m[k] === mat) || '';
    if (/^(stone|brick|concrete|snow)/.test(n)) return 'stone';
    if (/^(metal|plate|container|c[A-Z]|cranes|silo|dark)/.test(n)) return 'metal';
    return 'wood';
  }
  deco(mat, x0, y0, z0, x1, y1, z1, ts = 4) { this.solid(mat, x0, y0, z0, x1, y1, z1, { ts, collide: false }); }
  boxC(mat, cx, y0, cz, w, h, d, opts) { this.solid(mat, cx - w / 2, y0, cz - d / 2, cx + w / 2, y0 + h, cz + d / 2, opts); }
  ramp(mat, cx, cz, ax, az, len, wid, baseY, rise) {
    const g = wedgeGeo(len, rise, wid, 4);
    const rot = ax === 1 ? 0 : ax === -1 ? Math.PI : az === 1 ? -Math.PI / 2 : Math.PI / 2;
    this.b.add(mat, g, cx, baseY, cz, rot);
    addRamp(cx, cz, ax, az, len, wid, baseY, rise);
  }
  cyl(mat, x, y0, z, rad, h, { seg = 20, collide = true, ts = 4 } = {}) {
    const g = new THREE.CylinderGeometry(rad, rad, h, seg, 1); const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rad * 6.28 / ts, uv.getY(i) * h / ts);
    this.b.add(mat, g, x, y0 + h / 2, z);
    if (collide) addBox(x - rad * 0.8, y0, z - rad * 0.8, x + rad * 0.8, y0 + h, z + rad * 0.8);
  }
  wall(mat, axis, a0, a1, c, y0, y1, th, ops = [], opts) {
    const list = [...ops].sort((p, q) => p.at - q.at); let cur = a0;
    const seg = (s, e, ya, yb) => {
      if (e - s < 0.01 || yb - ya < 0.01) return;
      if (axis === 'x') this.solid(mat, s, ya, c - th / 2, e, yb, c + th / 2, opts); else this.solid(mat, c - th / 2, ya, s, c + th / 2, yb, e, opts);
    };
    for (const o of list) {
      const s = o.at - o.w / 2, e = o.at + o.w / 2;
      seg(cur, s, y0, y1); seg(s, e, y0, y0 + o.sill); seg(s, e, y0 + o.sill + o.h, y1);
      if (o.glass) {
        if (axis === 'x') this.b.box(this.m.glass, s, y0 + o.sill, c - 0.03, e, y0 + o.sill + o.h, c + 0.03, 4);
        else this.b.box(this.m.glass, c - 0.03, y0 + o.sill, s, c + 0.03, y0 + o.sill + o.h, e, 4);
      }
      cur = e;
    }
    seg(cur, a1, y0, y1);
  }
  slabWithHole(mat, x0, z0, x1, z1, yTop, thick, hole) {
    const y0 = yTop - thick;
    if (!hole) { this.solid(mat, x0, y0, z0, x1, yTop, z1); return; }
    const [hx0, hz0, hx1, hz1] = hole;
    this.solid(mat, x0, y0, z0, hx0, yTop, z1); this.solid(mat, hx1, y0, z0, x1, yTop, z1);
    this.solid(mat, hx0, y0, z0, hx1, yTop, hz0); this.solid(mat, hx0, y0, hz1, hx1, yTop, z1);
  }
  lamp(x, y, z, color = 0xffe2a8, size = 0.5, intensity = 4, light = true) {
    this.b.box(this.w.mats.lampFor(color), x - size / 2, y - 0.06, z - size / 2, x + size / 2, y + 0.06, z + size / 2, 4);
    if (light) this.w.lamps.push({ x, y: y - 0.3, z, color });
  }
  chest(x, y, z, rot = 0, tier = 2) { this.w.chestSpawns.push({ x, y, z, rot, tier }); }
  loot(x, y, z, tier = 2) { this.w.lootSpawns.push({ x, y, z, tier }); }
  sign(text, x, y, z, w, h, rotY = 0, opts = {}) {
    const mat = new THREE.MeshBasicMaterial({ map: signTexture(text, opts), transparent: true, depthWrite: false, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = rotY; m.renderOrder = 5; this.group.add(m); return m;
  }
  finish() { this.b.build(this.group); }

  // ---------- generic building ----------
  house(o) {
    const { x, z, w, d, floors = 1, wall = this.m.wood, roof = this.m.roof, door = 's', flat = false, floorH = 4, tier = 2, every = 4.4, chests = 1, lampCol = 0xffe2a8, base = this.m.concrete, trimMat = this.m.woodDark, loot = 3, ts = 4, glass = true } = o;
    (this.w.occ || (this.w.occ = [])).push({ x, z, r: Math.hypot(w, d) / 2 + 2.5 });
    const shutMat = [this.m.woodBlue, this.m.woodGreen, this.m.woodRed, this.m.woodDark, this.m.woodCream][Math.floor(srand() * 5)];
    const y0 = o.y0 ?? this.gy(x, z, w, d); if (o.y0 === undefined) addFlat(x, z, Math.hypot(w, d) / 2 + 0.8, y0 + 0.1, 9);
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, th = 0.35, yb = y0 + 0.3, H = floorH * floors;
    this.solid(base, x0 - 0.25, y0 - 2.4, z0 - 0.25, x1 + 0.25, yb, z1 + 0.25);
    const sides = [
      { n: 'n', axis: 'x', a0: x0, a1: x1, c: z0, mid: x }, { n: 's', axis: 'x', a0: x0, a1: x1, c: z1, mid: x },
      { n: 'w', axis: 'z', a0: z0, a1: z1, c: x0, mid: z }, { n: 'e', axis: 'z', a0: z0, a1: z1, c: x1, mid: z },
    ];
    for (let f = 0; f < floors; f++) {
      const ya = yb + f * floorH, yz = ya + floorH;
      for (const s of sides) {
        const L = s.a1 - s.a0, ops = [], hasDoor = f === 0 && s.n === door;
        if (hasDoor) ops.push({ at: s.mid, w: 2.0, sill: 0, h: 2.8 });
        if (glass) {
          const n = Math.max(0, Math.floor((L - 3.5) / every));
          for (let k = 0; k < n; k++) {
            const at = s.a0 + 2.0 + (k + 0.5) * ((L - 4) / n);
            if (hasDoor && Math.abs(at - s.mid) < 2.4) continue;
            ops.push({ at, w: 1.5, sill: 1.0, h: 1.5, glass: true });
          }
        }
        this.wall(wall, s.axis, s.a0 - th / 2, s.a1 + th / 2, s.c, ya, yz, th, ops, { ts });
        if (!flat && !o.noTrim) this.trimSide(s, ops, ya, yz, th, shutMat, f === 0 ? s.n === door : false);
      }
      // ceiling lamp
      this.lamp(x, yz - 0.45, z, lampCol, 0.55, 4, true);
    }
    // stairs + upper slabs
    for (let f = 1; f < floors; f++) {
      const i = f - 1, even = i % 2 === 0, yLow = yb + i * floorH, yTop = yb + f * floorH;
      const rz = even ? z0 + 1.5 : z1 - 1.5, sx = even ? x0 + 1.0 : x1 - 1.0, dir = even ? 1 : -1;
      this.ramp(trimMat, sx + dir * floorH / 2, rz, dir, 0, floorH, 1.9, yLow, floorH);
      const hx0 = even ? sx : sx - floorH - 0.1, hx1 = even ? sx + floorH + 0.1 : sx;
      this.slabWithHole(trimMat, x0, z0, x1, z1, yTop, 0.3, [Math.min(hx0, hx1), rz - 1.05, Math.max(hx0, hx1), rz + 1.05]);
      for (let k = 0; k < loot; k++) this.loot(x + r(-w / 2 + 2, w / 2 - 2), yTop, z + r(-d / 2 + 2, d / 2 - 2), tier);
    }
    const yTopWall = yb + H;
    if (flat) {
      this.solid(o.roofMat || this.m.concrete, x0 - 0.3, yTopWall, z0 - 0.3, x1 + 0.3, yTopWall + 0.45, z1 + 0.3, { ts: 6 });
      const p = 0.35, ph = 1.0;
      this.deco(o.roofMat || this.m.concrete, x0 - 0.3, yTopWall + 0.45, z0 - 0.3, x1 + 0.3, yTopWall + 0.45 + ph, z0 - 0.3 + p);
      this.deco(o.roofMat || this.m.concrete, x0 - 0.3, yTopWall + 0.45, z1 + 0.3 - p, x1 + 0.3, yTopWall + 0.45 + ph, z1 + 0.3);
      this.deco(o.roofMat || this.m.concrete, x0 - 0.3, yTopWall + 0.45, z0 - 0.3, x0 - 0.3 + p, yTopWall + 0.45 + ph, z1 + 0.3);
      this.deco(o.roofMat || this.m.concrete, x1 + 0.3 - p, yTopWall + 0.45, z0 - 0.3, x1 + 0.3, yTopWall + 0.45 + ph, z1 + 0.3);
      addBox(x0 - 0.3, yTopWall + 0.45, z0 - 0.3, x1 + 0.3, yTopWall + 1.45, z0 - 0.3 + p); addBox(x0 - 0.3, yTopWall + 0.45, z1 + 0.3 - p, x1 + 0.3, yTopWall + 1.45, z1 + 0.3);
      addBox(x0 - 0.3, yTopWall + 0.45, z0 - 0.3, x0 - 0.3 + p, yTopWall + 1.45, z1 + 0.3); addBox(x1 + 0.3 - p, yTopWall + 0.45, z0 - 0.3, x1 + 0.3, yTopWall + 1.45, z1 + 0.3);
    } else {
      const ridgeZ = o.ridgeZ ?? (d >= w), span = ridgeZ ? w : d, rh = Math.min(3, span * 0.26), over = 0.5;
      this.b.add(roof, gableGeo(w, d, rh, ridgeZ, over, 3), x, yTopWall, z);
      this.solid(trimMat, x0, yTopWall, z0, x1, z1 > 0 ? yTopWall + 0.3 : yTopWall + 0.3, z1, { collide: true });
      const n = 5, half = span / 2 + over;
      for (let k = 0; k < n - 1; k++) {
        const hw = half * (1 - (k + 1) / n) + 0.0, top = yTopWall + 0.3 + (rh * (k + 1)) / n - 0.35;
        if (top <= yTopWall + 0.3) continue;
        if (ridgeZ) addBox(x - hw, yTopWall, z0, x + hw, top, z1); else addBox(x0, yTopWall, z - hw, x1, top, z + hw);
      }
    }
    if (!flat && !o.noTrim) {
      // corner posts, roof ridge cap, chimney
      for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) this.deco(this.m.trimWhite, cx - 0.28, yb, cz - 0.28, cx + 0.28, yTopWall + 0.05, cz + 0.28, 2);
      const ridgeZ2 = o.ridgeZ ?? (d >= w), span2 = ridgeZ2 ? w : d, rh2 = Math.min(3, span2 * 0.26), yr = yTopWall + rh2;
      if (w * d > 90) {
        const chx = ridgeZ2 ? x : x0 + w * 0.22, chz = ridgeZ2 ? z0 + d * 0.22 : z, hh = rh2 * 0.78 + 1.5;
        this.deco(this.m.brick, chx - 0.5, yTopWall + 0.2, chz - 0.5, chx + 0.5, yTopWall + hh, chz + 0.5, 1.5);
        this.deco(this.m.stone, chx - 0.62, yTopWall + hh, chz - 0.62, chx + 0.62, yTopWall + hh + 0.22, chz + 0.62, 1.5);
        this.deco(this.m.dark, chx - 0.3, yTopWall + hh + 0.2, chz - 0.3, chx + 0.3, yTopWall + hh + 0.24, chz + 0.3, 1);
      }
    }
    // loot + chests
    for (let k = 0; k < loot; k++) this.loot(x + r(-w / 2 + 2, w / 2 - 2), yb, z + r(-d / 2 + 2, d / 2 - 2), tier);
    const cs = [[x0 + 1.2, z1 - 1.0, Math.PI], [x1 - 1.2, z1 - 1.0, Math.PI], [x1 - 1.0, z0 + 1.2, -Math.PI / 2], [x0 + 1.0, z1 - 4, Math.PI / 2]];
    for (let k = 0; k < chests; k++) { const c = cs[(k + (o.chestOff || 0)) % cs.length]; this.chest(c[0], yb, c[1], c[2], tier); }
    return { x0, x1, z0, z1, y0, yb, yTop: yTopWall };
  }

  // window frames, sills, mullions, shutters, door frame, step and porch light on one wall
  trimSide(s, ops, ya, yz, th, shutMat, hasDoor) {
    const m = this.m, nrm = s.n === 'n' || s.n === 'w' ? -1 : 1, base = s.c + nrm * th / 2;
    // box on the outside of the wall: along [a0,a1], out [o0,o1] from the face, vertical [y0,y1]
    const dec = (mat, a0, a1, o0, o1, y0, y1) => {
      const p0 = base + nrm * Math.min(o0, o1), p1 = base + nrm * Math.max(o0, o1);
      if (s.axis === 'x') this.deco(mat, a0, y0, Math.min(p0, p1), a1, y1, Math.max(p0, p1), 2); else this.deco(mat, Math.min(p0, p1), y0, a0, Math.max(p0, p1), y1, a1, 2);
    };
    for (const op of ops) {
      const a0 = op.at - op.w / 2, a1 = op.at + op.w / 2, y0 = ya + op.sill, y1 = y0 + op.h, f = 0.14;
      if (op.glass) {
        dec(m.trimWhite, a0 - f, a1 + f, 0, 0.1, y1, y1 + f);                       // lintel
        dec(m.trimWhite, a0 - f - 0.08, a1 + f + 0.08, 0, 0.22, y0 - f, y0);        // sill
        dec(m.trimWhite, a0 - f, a0, 0, 0.1, y0, y1); dec(m.trimWhite, a1, a1 + f, 0, 0.1, y0, y1);
        dec(m.trimWhite, op.at - 0.04, op.at + 0.04, 0, 0.07, y0, y1); dec(m.trimWhite, a0, a1, 0, 0.07, (y0 + y1) / 2 - 0.04, (y0 + y1) / 2 + 0.04);   // cross mullions
        dec(shutMat, a0 - f - 0.62, a0 - f, 0, 0.1, y0 - 0.05, y1 + 0.05); dec(shutMat, a1 + f, a1 + f + 0.62, 0, 0.1, y0 - 0.05, y1 + 0.05);
      } else if (op.sill === 0) {
        const f2 = 0.2;                                                              // door frame, step, porch light
        dec(m.trimWhite, a0 - f2, a0, 0, 0.16, y0, y1 + f2); dec(m.trimWhite, a1, a1 + f2, 0, 0.16, y0, y1 + f2); dec(m.trimWhite, a0 - f2, a1 + f2, 0, 0.2, y1, y1 + f2);
        dec(m.concrete, a0 - 0.5, a1 + 0.5, 0, 1.25, y0 - 0.02, y0 + 0.18);
        dec(m.dark, op.at + 1.5, op.at + 1.75, 0, 0.14, y0 + 2.2, y0 + 2.55);
      }
    }
  }
  crate(x, z, s = 1.1, y0, mat) {
    const y = y0 ?? this.gy(x, z); this.boxC(mat || this.m.woodDark, x, y, z, s, s, s, { ts: 2 });
  }
  fence(x0, z0, x1, z1, mat, y0) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n, y = y0 ?? heightAt(x, z); this.deco(mat, x - 0.08, y, z - 0.08, x + 0.08, y + 1.3, z + 0.08, 2); }
    const horizontal = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    for (const yy of [0.5, 1.0]) for (let i = 0; i < n; i++) {
      const ax = x0 + (x1 - x0) * i / n, az = z0 + (z1 - z0) * i / n, bx = x0 + (x1 - x0) * (i + 1) / n, bz = z0 + (z1 - z0) * (i + 1) / n, y = (y0 ?? heightAt(ax, az)) + yy;
      if (horizontal) this.deco(mat, Math.min(ax, bx), y, az - 0.04, Math.max(ax, bx), y + 0.1, az + 0.04, 2); else this.deco(mat, ax - 0.04, y, Math.min(az, bz), ax + 0.04, y + 0.1, Math.max(az, bz), 2);
    }
  }
  lampPost(x, z, y0, col = 0xffe2a8) {
    const y = y0 ?? heightAt(x, z); this.deco(this.m.dark, x - 0.08, y, z - 0.08, x + 0.08, y + 4.6, z + 0.08, 2);
    this.lamp(x, y + 4.7, z, col, 0.55, 3, true); addBox(x - 0.1, y, z - 0.1, x + 0.1, y + 4.6, z + 0.1);
  }
  torch(x, y, z) {
    this.deco(this.m.dark, x - 0.06, y, z - 0.06, x + 0.06, y + 0.9, z + 0.06, 2);
    this.b.box(this.m.fire, x - 0.1, y + 0.9, z - 0.1, x + 0.1, y + 1.12, z + 0.1, 2);
    this.w.torches.push({ x, y: y + 1.2, z }); this.w.lamps.push({ x, y: y + 1.3, z, color: 0xff8a30 });
  }
}

// ======================================================================
export function buildPOIs(w) {
  const m = w.mats;
  // ---------------- RUSTPORT (harbor) ----------------
  {
    const p = poiById('rustport'), S = new Builder(w), Y = p.y;
    S.sign('RUSTPORT', p.x, Y + 13, p.z - 26, 22, 5.5, 0, { glow: '#ffb060' });
    // pier
    S.solid(m.woodDark, p.x - 5, Y - 0.6, p.z + 30, p.x + 5, Y + 0.05, p.z + 112, { ts: 4 });
    for (let k = 0; k < 14; k++) for (const sx of [-4.6, 4.6]) S.deco(m.dark, p.x + sx - 0.25, -6, p.z + 32 + k * 6 - 0.25, p.x + sx + 0.25, Y, p.z + 32 + k * 6 + 0.25, 2);
    S.torch(p.x - 4.5, Y + 0.05, p.z + 108); S.torch(p.x + 4.5, Y + 0.05, p.z + 108);
    // warehouses
    S.house({ x: p.x - 32, z: p.z - 4, w: 26, d: 16, floors: 1, wall: m.metal, roof: m.metal, flat: true, door: 'e', roofMat: m.metal, tier: 2, chests: 2, loot: 5, y0: Y, ts: 6, every: 6 });
    S.house({ x: p.x + 34, z: p.z - 8, w: 22, d: 18, floors: 2, wall: m.plate, flat: true, door: 'w', tier: 3, chests: 2, loot: 5, y0: Y, ts: 6, every: 6 });
    S.house({ x: p.x + 2, z: p.z - 34, w: 14, d: 12, floors: 1, wall: m.brick, flat: false, roof: m.roof, door: 's', tier: 2, chests: 1, loot: 3, y0: Y });
    // containers
    const cc = [m.cRed, m.cBlue, m.cOrange, m.cGreen, m.cYellow, m.cWhite];
    let ci = 0;
    for (const [gx, gz, rows, vert] of [[-18, 28, 3, 2], [14, 20, 4, 2], [-20, 62, 2, 1], [24, 62, 2, 2], [-30, 40, 1, 2]]) {
      for (let i = 0; i < rows; i++) for (let lv = 0; lv < vert; lv++) {
        if (srand() < 0.12 && lv > 0) continue;
        const along = ((i + gx + gz) % 2 === 0);
        const cx = p.x + gx + (along ? 0 : i * 3.2), cz = p.z + gz + (along ? i * 3.1 : 0);
        S.solid(cc[(ci++) % cc.length], cx - (along ? 1.25 : 6), Y + lv * 2.6, cz - (along ? 6 : 1.25), cx + (along ? 1.25 : 6), Y + (lv + 1) * 2.6, cz + (along ? 6 : 1.25), { ts: 5 });
      }
    }
    S.loot(p.x - 8, Y, p.z + 40, 2); S.loot(p.x + 12, Y, p.z + 44, 2); S.loot(p.x - 12, Y, p.z + 12, 2); S.loot(p.x + 20, Y, p.z + 40, 2);
    S.chest(p.x, Y, p.z + 46, 0, 3); S.chest(p.x - 22, Y, p.z + 18, 1.2, 2);
    // cranes
    for (const cx of [-14, 28]) {
      const gz = p.z + 78;
      for (const sx of [-1, 1]) S.solid(m.cranes, p.x + cx + sx * 9 - 0.7, Y, gz - 0.7, p.x + cx + sx * 9 + 0.7, Y + 24, gz + 0.7);
      S.deco(m.cranes, p.x + cx - 10, Y + 24, gz - 0.9, p.x + cx + 10, Y + 25.6, gz + 0.9);
      S.deco(m.cranes, p.x + cx - 10, Y + 22.4, gz - 0.2, p.x + cx + 10, Y + 22.7, gz + 0.2);
      for (const sx of [-1, 1]) S.deco(m.fire, p.x + cx + sx * 9.4, Y + 25.7, gz - 0.3, p.x + cx + sx * 9.4 + 0.5, Y + 26.2, gz + 0.3, 1);
    }
    for (const sx of [-12, 14]) S.lampPost(p.x + sx, p.z + 22, Y);
    // boats
    for (const [bx, bz] of [[-14, 96], [14, 84]]) {
      S.solid(m.woodDark, p.x + bx - 3, -2.4, p.z + bz - 6, p.x + bx + 3, 0.6, p.z + bz + 6, { ts: 4 });
      S.solid(m.cWhite, p.x + bx - 2, 0.6, p.z + bz - 3, p.x + bx + 2, 3.2, p.z + bz + 1, { ts: 4 });
    }
    S.finish();
  }

  // ---------------- PINEWOOD VILLAGE ----------------
  {
    const p = poiById('pinewood'), S = new Builder(w), Y = p.y;
    S.sign('PINEWOOD VILLAGE', p.x, Y + 11, p.z + 52, 26, 5.4, Math.PI, { glow: '#9dff8a' });
    const cols = [m.wood, m.woodBlue, m.woodCream, m.woodGreen, m.woodRed];
    const n = 9, R = 36;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3, hx = p.x + Math.cos(a) * R, hz = p.z + Math.sin(a) * R, big = i % 3 === 0;
      const ang = Math.atan2(p.z - hz, p.x - hx);
      const door = Math.abs(Math.cos(ang)) > Math.abs(Math.sin(ang)) ? (Math.cos(ang) > 0 ? 'e' : 'w') : (Math.sin(ang) > 0 ? 's' : 'n');
      S.house({ x: hx, z: hz, w: big ? 15 : 12, d: big ? 13 : 10, floors: big ? 2 : 1, wall: cols[i % cols.length], roof: m.roof, door, tier: 2, chests: 1, loot: big ? 3 : 2, y0: Y, chestOff: i });
    }
    // plaza: fountain
    S.cyl(m.stone, p.x, Y, p.z, 4.2, 0.9, { seg: 24 });
    S.cyl(m.stone, p.x, Y, p.z, 0.8, 3, { seg: 12 });
    S.deco(m.waterGlow, p.x - 3.7, Y + 0.7, p.z - 3.7, p.x + 3.7, Y + 0.78, p.z + 3.7, 4);
    S.lamp(p.x, Y + 3.2, p.z, 0x8ad8ff, 0.7, 4, true);
    S.chest(p.x + 6, Y, p.z + 3, 0.5, 2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; S.lampPost(p.x + Math.cos(a) * 15, p.z + Math.sin(a) * 15, Y); }
    for (let i = 0; i < 10; i++) { const a = r(0, 6.28), rr2 = r(12, 22); S.loot(p.x + Math.cos(a) * rr2, Y, p.z + Math.sin(a) * rr2, 2); }
    // picket fences along some plots
    for (let i = 0; i < n; i += 2) { const a = (i / n) * Math.PI * 2 + 0.3, hx = p.x + Math.cos(a) * (R + 12), hz = p.z + Math.sin(a) * (R + 12); S.fence(hx - 7, hz, hx + 7, hz, m.woodCream, Y); }
    // well + hay
    for (let i = 0; i < 6; i++) S.crate(p.x + r(-12, 12), p.z + r(-12, 12), 1.0, Y);
    S.finish();
  }

  // ---------------- NEON HEIGHTS ----------------
  {
    const p = poiById('neon'), S = new Builder(w), Y = p.y;
    S.sign('NEON HEIGHTS', p.x, Y + 34, p.z + 70, 48, 11, Math.PI, { glow: '#ff3df0', fg: '#ffe6ff' });
    // roads
    for (const k of [-34, 0, 34]) { S.deco(m.asphalt, p.x - 70, Y + 0.02, p.z + k - 4, p.x + 70, Y + 0.12, p.z + k + 4, 8); S.deco(m.asphalt, p.x + k - 4, Y + 0.02, p.z - 70, p.x + k + 4, Y + 0.12, p.z + 70, 8); }
    for (let k = -2; k <= 2; k++) for (const ax of [0]) { S.deco(m.lineY, p.x - 70, Y + 0.13, p.z + k * 0 - 0.15, p.x + 70, Y + 0.14, p.z + 0.15, 8); S.deco(m.lineY, p.x - 0.15, Y + 0.13, p.z - 70, p.x + 0.15, Y + 0.14, p.z + 70, 8); break; }
    const lows = [[-17, -17, 5, 'e'], [17, -17, 4, 'w'], [-17, 17, 3, 's'], [51, 17, 4, 'w'], [-51, -17, 3, 'e']];
    for (const [dx, dz, fl, door] of lows) S.house({ x: p.x + dx, z: p.z + dz, w: 20, d: 20, floors: fl, wall: m.facade, flat: true, door, tier: 3, chests: 2, loot: 3, y0: Y, ts: 8, every: 99, glass: false, lampCol: 0xbfe6ff });
    // mall
    S.house({ x: p.x + 17, z: p.z + 17, w: 26, d: 20, floors: 1, wall: m.plate, flat: true, door: 'w', tier: 3, chests: 3, loot: 6, y0: Y, ts: 6, every: 6, lampCol: 0xffd0f6 });
    // skyscrapers (solid cores + neon)
    const sk = [[-51, 17, 46], [51, -17, 58], [-17, 51, 38], [17, -51, 66], [-51, 51, 30]];
    sk.forEach(([dx, dz, h], i) => {
      const X = p.x + dx, Z = p.z + dz, W = 16;
      S.solid(m.facade, X - W / 2, Y, Z - W / 2, X + W / 2, Y + h, Z + W / 2, { ts: 8 });
      S.deco(i % 2 ? m.neonPink : m.neonCyan, X - W / 2 - 0.15, Y + h - 1.2, Z - W / 2 - 0.15, X + W / 2 + 0.15, Y + h, Z + W / 2 + 0.15, 2);
      for (const c of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.deco(i % 2 ? m.neonCyan : m.neonPink, X + c[0] * (W / 2 + 0.1) - 0.2, Y, Z + c[1] * (W / 2 + 0.1) - 0.2, X + c[0] * (W / 2 + 0.1) + 0.2, Y + h, Z + c[1] * (W / 2 + 0.1) + 0.2, 2);
      S.lamp(X, Y + h + 2, Z, i % 2 ? 0xff3df0 : 0x19f0ff, 1.2, 6, true); S.deco(m.dark, X - 0.2, Y + h, Z - 0.2, X + 0.2, Y + h + 3, Z + 0.2, 2);
    });
    for (let i = 0; i < 14; i++) S.lampPost(p.x - 60 + (i % 7) * 20, p.z + (i < 7 ? -17 : 17), Y, i % 2 ? 0xff7ae9 : 0x7affff);
    for (let i = 0; i < 12; i++) S.loot(p.x + r(-60, 60), Y, p.z + r(-60, 60), 3);
    for (let i = 0; i < 6; i++) S.crate(p.x + r(-40, 40), p.z + r(-40, 40), 1.2, Y, m.plate);
    S.finish();
  }

  // ---------------- FORT GRANITE ----------------
  {
    const p = poiById('fort'), S = new Builder(w), Y = p.y, hs = 25, wh = 8, th = 2.2;
    S.sign('FORT GRANITE', p.x, Y + 16, p.z + 38, 24, 5.4, Math.PI, { glow: '#ffd27a' });
    const wallS = (axis, a0, a1, c, ops) => S.wall(m.stone, axis, a0, a1, c, Y - 2, Y + wh, th, ops, { ts: 6 });
    wallS('x', p.x - hs, p.x + hs, p.z - hs, []); wallS('x', p.x - hs, p.x + hs, p.z + hs, [{ at: p.x, w: 8, sill: 0, h: 6.2 }]);
    wallS('z', p.z - hs, p.z + hs, p.x - hs, []); wallS('z', p.z - hs, p.z + hs, p.x + hs, [{ at: p.z, w: 6, sill: 0, h: 6 }]);
    S.deco(m.stone, p.x - 4.4, Y + 6.2, p.z + hs - th / 2, p.x + 4.4, Y + wh, p.z + hs + th / 2, 6);
    // crenellations
    for (let i = -hs; i <= hs; i += 3.4) for (const [cx, cz, ax] of [[p.x + i, p.z - hs, 'x'], [p.x + i, p.z + hs, 'x'], [p.x - hs, p.z + i, 'z'], [p.x + hs, p.z + i, 'z']]) {
      if (ax === 'x') S.solid(m.stone, cx - 0.8, Y + wh, cz - th / 2, cx + 0.8, Y + wh + 1.3, cz + th / 2, { ts: 3 }); else S.solid(m.stone, cx - th / 2, Y + wh, cz - 0.8, cx + th / 2, Y + wh + 1.3, cz + 0.8, { ts: 3 });
    }
    // towers
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const tx = p.x + sx * hs, tz = p.z + sz * hs;
      S.solid(m.stone, tx - 5, Y - 2, tz - 5, tx + 5, Y + 15, tz + 5, { ts: 6 });
      S.solid(m.stone, tx - 5.8, Y + 15, tz - 5.8, tx + 5.8, Y + 16.2, tz + 5.8, { ts: 4 });
      for (const c of [[-5.5, -5.5], [5.5, -5.5], [-5.5, 5.5], [5.5, 5.5], [0, -5.5], [0, 5.5], [-5.5, 0], [5.5, 0]]) S.solid(m.stone, tx + c[0] - 0.8, Y + 16.2, tz + c[1] - 0.8, tx + c[0] + 0.8, Y + 17.6, tz + c[1] + 0.8, { ts: 2 });
      S.torch(tx - sx * 5.2, Y + 15.1, tz - sz * 5.2);
      S.deco(m.bannerRed, tx - sx * 5.05 - 0.05, Y + 6, tz - 1.2, tx - sx * 5.05 + 0.05, Y + 13, tz + 1.2, 4);
    }
    // keep
    S.house({ x: p.x - 4, z: p.z - 6, w: 20, d: 16, floors: 3, wall: m.stone, flat: true, door: 's', tier: 3, chests: 3, loot: 4, y0: Y, ts: 6, every: 7, base: m.stone, trimMat: m.woodDark, roofMat: m.stone });
    // gate torches & courtyard
    for (const sx of [-5.2, 5.2]) S.torch(p.x + sx, Y, p.z + hs + 1.6);
    for (let i = 0; i < 8; i++) S.crate(p.x + r(-20, 20), p.z + r(8, 22), 1.3, Y);
    S.chest(p.x + 16, Y, p.z + 16, -1.2, 3); S.chest(p.x - 17, Y, p.z + 15, 1.2, 3);
    for (let i = 0; i < 8; i++) S.loot(p.x + r(-20, 20), Y, p.z + r(-20, 20), 3);
    // barrels
    for (let i = 0; i < 6; i++) S.cyl(m.woodDark, p.x + r(-20, 20), Y, p.z + r(10, 22), 0.55, 1.1, { seg: 10 });
    // wooden bridge to gate
    S.deco(m.woodDark, p.x - 3.5, Y - 0.2, p.z + hs + 1, p.x + 3.5, Y + 0.05, p.z + hs + 14, 4);
    S.finish();
  }

  // ---------------- DUSTY QUARRY ----------------
  {
    const p = poiById('quarry'), S = new Builder(w), Y = p.y;
    S.sign('DUSTY QUARRY', p.x, Y + 14, p.z + 42, 24, 5.4, Math.PI, { glow: '#ffa060' });
    S.house({ x: p.x - 12, z: p.z - 8, w: 16, d: 12, floors: 1, wall: m.metal, flat: true, roofMat: m.metal, door: 's', tier: 2, chests: 2, loot: 4, y0: Y, ts: 6, every: 5 });
    S.house({ x: p.x + 14, z: p.z + 6, w: 12, d: 12, floors: 2, wall: m.plate, flat: true, door: 'w', tier: 3, chests: 2, loot: 3, y0: Y, ts: 6, every: 5 });
    S.house({ x: p.x + 2, z: p.z + 28, w: 10, d: 8, floors: 1, wall: m.metal, flat: true, door: 'n', tier: 2, chests: 1, loot: 3, y0: Y, ts: 6, every: 5 });
    // drill tower
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.solid(m.cranes, p.x + 6 + sx * 2.5 - 0.35, Y, p.z - 18 + sz * 2.5 - 0.35, p.x + 6 + sx * 2.5 + 0.35, Y + 26, p.z - 18 + sz * 2.5 + 0.35);
    for (const yy of [8, 16, 24]) S.deco(m.cranes, p.x + 6 - 2.9, Y + yy, p.z - 18 - 2.9, p.x + 6 + 2.9, Y + yy + 0.35, p.z - 18 + 2.9);
    S.lamp(p.x + 6, Y + 27.5, p.z - 18, 0xff9a40, 1.0, 5, true);
    // ore piles
    for (let i = 0; i < 6; i++) { const a = r(0, 6.28), d = r(14, 30), cx = p.x + Math.cos(a) * d, cz = p.z + Math.sin(a) * d; const g = new THREE.ConeGeometry(r(2.5, 4), r(2.5, 4.5), 7); w.addDeco(i % 2 ? m.ore : m.dirtPile, g, cx, Y + 1.2, cz, srand() * 6); S.solid(m.dark, cx - 1.1, Y, cz - 1.1, cx + 1.1, Y + 2.2, cz + 1.1, { collide: true, ts: 2 }); }
    // conveyor
    S.solid(m.dark, p.x - 30, Y + 2, p.z + 18, p.x - 2, Y + 2.5, p.z + 20, { collide: false });
    for (let i = 0; i < 8; i++) S.deco(m.cranes, p.x - 30 + i * 4, Y, p.z + 18.2, p.x - 29.6 + i * 4, Y + 2, p.z + 18.6, 2);
    // tanks
    S.cyl(m.metal, p.x - 26, Y, p.z - 10, 4, 7, { seg: 20, ts: 6 }); S.cyl(m.metal, p.x - 26, Y, p.z - 22, 3.4, 6, { seg: 20, ts: 6 });
    for (let i = 0; i < 12; i++) S.crate(p.x + r(-30, 30), p.z + r(-30, 30), r(1, 1.6), Y);
    for (let i = 0; i < 10; i++) S.loot(p.x + r(-30, 30), Y, p.z + r(-30, 30), 2);
    S.torch(p.x - 4, Y, p.z + 3); S.torch(p.x + 8, Y, p.z - 4); S.torch(p.x + 24, Y, p.z + 20);
    S.finish();
  }

  // ---------------- FROSTPEAK ----------------
  {
    const p = poiById('frost'), S = new Builder(w), Y = p.y;
    S.sign('FROSTPEAK', p.x, Y + 14, p.z + 30, 22, 5.2, Math.PI, { glow: '#a8f0ff', fg: '#f0ffff' });
    S.house({ x: p.x, z: p.z - 6, w: 16, d: 13, floors: 2, wall: m.woodDark, roof: m.snow, door: 's', tier: 3, chests: 3, loot: 4, y0: Y, base: m.stone });
    for (const [dx, dz, door] of [[-17, 6, 'e'], [17, 5, 'w'], [0, 18, 'n']]) S.house({ x: p.x + dx, z: p.z + dz, w: 9, d: 8, floors: 1, wall: m.woodCream, roof: m.snow, door, tier: 3, chests: 1, loot: 3, y0: Y, base: m.stone });
    // glowing ice
    for (let i = 0; i < 8; i++) { const a = r(0, 6.28), d = r(14, 24); w.addCrystal(p.x + Math.cos(a) * d, Y, p.z + Math.sin(a) * d, r(1.4, 3), 0x7ff0ff, 0xa8f8ff); }
    S.deco(m.dark, p.x - 0.15, Y, p.z + 10, p.x + 0.15, Y + 9, p.z + 10.3, 2); S.lamp(p.x, Y + 9.5, p.z + 10, 0x7ff0ff, 0.9, 5, true);
    for (let i = 0; i < 8; i++) S.loot(p.x + r(-18, 18), Y, p.z + r(-14, 18), 3);
    for (let i = 0; i < 4; i++) S.torch(p.x + r(-12, 12), Y, p.z + 12 + r(-2, 4));
    S.finish();
  }

  // ---------------- SUNNY FARMS ----------------
  {
    const p = poiById('farms'), S = new Builder(w), Y = p.y;
    S.sign('SUNNY FARMS', p.x, Y + 13, p.z + 50, 24, 5.2, Math.PI, { glow: '#ffe28a' });
    S.house({ x: p.x - 16, z: p.z - 6, w: 24, d: 15, floors: 1, wall: m.woodRed, roof: m.roofDark, door: 's', tier: 1, chests: 2, loot: 6, y0: Y, base: m.stone, ridgeZ: false });
    S.house({ x: p.x + 20, z: p.z + 12, w: 20, d: 13, floors: 1, wall: m.woodRed, roof: m.roofDark, door: 'w', tier: 1, chests: 2, loot: 5, y0: Y, base: m.stone, ridgeZ: false });
    S.house({ x: p.x + 6, z: p.z - 26, w: 13, d: 11, floors: 2, wall: m.woodCream, roof: m.roof, door: 's', tier: 2, chests: 1, loot: 3, y0: Y });
    S.cyl(m.silo, p.x - 34, Y, p.z + 14, 4, 17, { seg: 24, ts: 6 }); S.cyl(m.silo, p.x - 26, Y, p.z + 22, 3.6, 15, { seg: 24, ts: 6 });
    w.addDeco(m.roofDark, new THREE.ConeGeometry(4.3, 3, 24), p.x - 34, Y + 18.5, p.z + 14, 0); w.addDeco(m.roofDark, new THREE.ConeGeometry(3.9, 2.6, 24), p.x - 26, Y + 16.3, p.z + 22, 0);
    // windmill
    S.solid(m.woodCream, p.x + 36 - 3, Y, p.z - 14 - 3, p.x + 36 + 3, Y + 14, p.z - 14 + 3, { ts: 5 });
    w.addDeco(m.roofDark, new THREE.ConeGeometry(4.6, 4, 4), p.x + 36, Y + 16, p.z - 14, Math.PI / 4);
    w.windmill = new THREE.Group(); w.windmill.position.set(p.x + 36, Y + 12, p.z - 14 + 3.6); w.group.add(w.windmill);
    for (let i = 0; i < 4; i++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 0.12), m.woodCream); bl.position.y = 4.8; const pv = new THREE.Group(); pv.rotation.z = (i * Math.PI) / 2; pv.add(bl); w.windmill.add(pv); bl.castShadow = true; }
    // crop fields
    for (const [fx, fz, fw, fd] of [[-30, -34, 34, 22], [28, 36, 36, 20], [-8, 40, 28, 18]]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(fw, fd), m.cropMat); f.rotation.x = -Math.PI / 2; f.position.set(p.x + fx, Y + 0.12, p.z + fz); f.receiveShadow = true; w.group.add(f);
      m.cropMat.map.repeat.set(1, 1);
    }
    for (let i = 0; i < 10; i++) { const hx = p.x + r(-38, 38), hz = p.z + r(-38, 38); S.cyl(m.hay, hx, Y, hz, 1.0, 1.4, { seg: 14, ts: 2 }); }
    // tractor
    S.solid(m.cGreen, p.x - 4, Y + 0.6, p.z + 28, p.x + 1, Y + 2.0, p.z + 31, { ts: 4 }); S.solid(m.cGreen, p.x + 0.5, Y + 2.0, p.z + 28.2, p.x + 2.2, Y + 3.6, p.z + 30.8, { ts: 4 });
    S.fence(p.x - 44, p.z - 44, p.x + 44, p.z - 44, m.woodCream, Y); S.fence(p.x - 44, p.z + 44, p.x + 44, p.z + 44, m.woodCream, Y);
    for (let i = 0; i < 10; i++) S.loot(p.x + r(-34, 34), Y, p.z + r(-30, 30), 1);
    S.finish();
  }

  // ---------------- VOLTAGE YARD ----------------
  {
    const p = poiById('volt'), S = new Builder(w), Y = p.y;
    S.sign('VOLTAGE YARD', p.x, Y + 16, p.z - 44, 26, 5.6, 0, { glow: '#66ff99', fg: '#eafff0' });
    S.house({ x: p.x - 8, z: p.z + 22, w: 22, d: 14, floors: 2, wall: m.concrete, flat: true, door: 'n', tier: 3, chests: 3, loot: 5, y0: Y, ts: 6, every: 5, lampCol: 0xc8ffd8 });
    S.house({ x: p.x + 30, z: p.z - 18, w: 14, d: 12, floors: 1, wall: m.plate, flat: true, door: 'w', tier: 2, chests: 1, loot: 3, y0: Y, ts: 6, every: 5 });
    // cooling towers
    for (const [dx, dz] of [[-26, -18], [4, -30]]) {
      const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(7.5 - Math.sin(t * Math.PI) * 2.6 + t * 0.6 + (t > 0.9 ? 0.4 : 0), t * 28)); }
      const lg = new THREE.LatheGeometry(pts, 32); const uv = lg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 8, uv.getY(i) * 4);
      w.addDeco(m.concrete, lg, p.x + dx, Y, p.z + dz, 0, true);
      S.solid(m.concrete, p.x + dx - 5.2, Y, p.z + dz - 5.2, p.x + dx + 5.2, Y + 26, p.z + dz + 5.2, { collide: true, ts: 6 }); // collision only (visual drawn by lathe)
      w.steam.push({ x: p.x + dx, y: Y + 28, z: p.z + dz });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.18, 8, 36), m.neonGreen); rim.rotation.x = Math.PI / 2; rim.position.set(p.x + dx, Y + 27.4, p.z + dz); w.group.add(rim);
    }
    // reactor core
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(2.2, 2), m.core); core.position.set(p.x + 22, Y + 5.5, p.z + 14); w.group.add(core); w.coreMesh = core;
    S.cyl(m.dark, p.x + 22, Y, p.z + 14, 1.2, 3.4, { seg: 12 }); S.lamp(p.x + 22, Y + 8.4, p.z + 14, 0x66ff99, 0.8, 6, true);
    // transformers
    for (let i = 0; i < 12; i++) { const tx = p.x - 34 + (i % 6) * 8, tz = p.z + 38 + Math.floor(i / 6) * 8; S.solid(m.plate, tx - 1.6, Y, tz - 1.6, tx + 1.6, Y + 3.2, tz + 1.6, { ts: 3 }); S.deco(m.neonGreen, tx - 1.62, Y + 1.6, tz - 0.4, tx + 1.62, Y + 2.2, tz + 0.4, 1); S.deco(m.dark, tx - 0.5, Y + 3.2, tz - 0.5, tx + 0.5, Y + 4.6, tz + 0.5, 1); }
    // pylons + lines
    const pyl = [[-42, 8], [-42, -22], [44, 22], [44, -22]];
    for (const [dx, dz] of pyl) {
      S.solid(m.cranes, p.x + dx - 0.6, Y, p.z + dz - 0.6, p.x + dx + 0.6, Y + 22, p.z + dz + 0.6);
      S.deco(m.cranes, p.x + dx - 5, Y + 20, p.z + dz - 0.3, p.x + dx + 5, Y + 20.8, p.z + dz + 0.3); S.deco(m.cranes, p.x + dx - 3.5, Y + 16, p.z + dz - 0.3, p.x + dx + 3.5, Y + 16.6, p.z + dz + 0.3);
      S.lamp(p.x + dx, Y + 22.6, p.z + dz, 0x66ff99, 0.7, 5, false);
    }
    const pts = [];
    for (let i = 0; i < 2; i++) for (const o of [-4.5, 4.5]) { const a = pyl[i * 2], b = pyl[i * 2 + 1]; for (let k = 0; k < 12; k++) { const t0 = k / 12, t1 = (k + 1) / 12, sag = (t) => -Math.sin(t * Math.PI) * 2.2; pts.push(new THREE.Vector3(p.x + a[0] + o * 0 + o, Y + 20 + sag(t0), p.z + a[1] + (b[1] - a[1]) * t0), new THREE.Vector3(p.x + a[0] + o, Y + 20 + sag(t1), p.z + a[1] + (b[1] - a[1]) * t1)); } }
    w.group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x151515 })));
    for (let i = 0; i < 12; i++) S.loot(p.x + r(-34, 34), Y, p.z + r(-30, 36), 3);
    for (let i = 0; i < 8; i++) S.crate(p.x + r(-34, 34), p.z + r(-30, 36), 1.3, Y, m.plate);
    S.finish();
  }

  // ---------------- GLOWSHARD GROTTO ----------------
  {
    const p = poiById('grotto'), S = new Builder(w), Y = p.y;
    S.sign('GLOWSHARD GROTTO', p.x, Y + 12, p.z + 36, 28, 5.4, Math.PI, { glow: '#c07bff', fg: '#f6eaff' });
    S.house({ x: p.x - 10, z: p.z - 8, w: 14, d: 12, floors: 2, wall: m.woodDark, roof: m.roofDark, door: 's', tier: 2, chests: 2, loot: 3, y0: Y, base: m.stone });
    S.house({ x: p.x + 18, z: p.z + 8, w: 10, d: 9, floors: 1, wall: m.woodGreen, roof: m.roofDark, door: 'w', tier: 2, chests: 1, loot: 3, y0: Y, base: m.stone });
    const cols = [[0xb44bff, 0xd9a0ff], [0x19f0ff, 0x9ffaff], [0xff4fa0, 0xffa0d0]];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2 + r(-0.2, 0.2), d = i < 5 ? r(0, 5) : r(22, 40); const c = cols[i % 3]; w.addCrystal(p.x + Math.cos(a) * d + (i < 5 ? 4 : 0), Y, p.z + Math.sin(a) * d + (i < 5 ? 14 : 0), r(2.2, 6), c[0], c[1]); }
    // standing stones + camp
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; S.solid(m.stone, p.x + 4 + Math.cos(a) * 9 - 0.7, Y, p.z + 14 + Math.sin(a) * 9 - 0.7, p.x + 4 + Math.cos(a) * 9 + 0.7, Y + 3 + (i % 3), p.z + 14 + Math.sin(a) * 9 + 0.7, { ts: 3 }); }
    S.torch(p.x + 4, Y, p.z + 14); S.torch(p.x - 22, Y, p.z + 10); S.torch(p.x + 28, Y, p.z - 8);
    for (const [dx, dz] of [[-24, 18], [26, 22], [-16, -26]]) { const tg = new THREE.ConeGeometry(3.6, 3.2, 4); w.addDeco(m.fabric, tg, p.x + dx, Y + 1.6, p.z + dz, Math.PI / 4); S.solid(m.dark, p.x + dx - 1, Y, p.z + dz - 1, p.x + dx + 1, Y + 1.8, p.z + dz + 1, { collide: true }); S.chest(p.x + dx + 3, Y, p.z + dz + 3, 0, 2); }
    for (let i = 0; i < 10; i++) S.loot(p.x + r(-30, 30), Y, p.z + r(-26, 30), 2);
    S.finish();
  }

  // ---------------- scattered shacks ----------------
  {
    const S = new Builder(w);
    const spots = [[-120, 40], [30, -120], [60, 330], [-180, -90], [140, -150], [-60, 200], [250, 20], [-260, -300], [20, 20], [-200, 220], [400, 130], [90, 250], [-330, 20], [230, -240]];
    for (const [x, z] of spots) {
      const h = heightAt(x, z); if (h < 3 || Math.hypot(x, z) > 520) continue;
      let ok = true; for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR + p.fall + 20) ok = false;
      if (!ok) continue;
      const y0 = S.gy(x, z, 9, 8);
      S.house({ x, z, w: 9, d: 8, floors: 1, wall: srand() < 0.5 ? m.wood : m.woodDark, roof: m.roof, door: ['n', 's', 'e', 'w'][Math.floor(srand() * 4)], tier: 1, chests: 1, loot: 2, y0 });
    }
    S.finish();
  }
}


// ======================================================================
// Settlements, infill and roadside props: gives the open map life between the main POIs.
const free = (w, x, z, rad) => {
  for (const o of w.occ || []) if (Math.hypot(x - o.x, z - o.z) < o.r + rad) return false;
  return true;
};
const flatEnough = (x, z, rad = 14, tol = 2.6) => {
  const h = heightAt(x, z); if (h < 2.6 || h > 34) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, -0.7]]) if (Math.abs(heightAt(x + dx * rad, z + dz * rad) - h) > tol) return false;
  return true;
};
const doorToward = (x, z, tx, tz) => { const dx = tx - x, dz = tz - z; return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'e' : 'w') : (dz > 0 ? 's' : 'n'); };

function car(S, x, z, alongX, color, y0) {
  const m = S.m, y = y0 ?? heightAt(x, z), L = 4.4, W = 1.9;
  const bx = alongX ? L : W, bz = alongX ? W : L;
  S.solid(color, x - bx / 2, y + 0.35, z - bz / 2, x + bx / 2, y + 1.1, z + bz / 2, { ts: 3 });
  const cx = alongX ? 2.2 : W - 0.1, cz = alongX ? W - 0.1 : 2.2;
  S.solid(color, x - cx / 2 + (alongX ? -0.2 : 0), y + 1.1, z - cz / 2 + (alongX ? 0 : -0.2), x + cx / 2 + (alongX ? -0.2 : 0), y + 1.75, z + cz / 2 + (alongX ? 0 : -0.2), { ts: 3, collide: false });
  S.deco(m.glass, x - cx / 2 + (alongX ? -0.15 : 0.05), y + 1.15, z - cz / 2 + (alongX ? 0.05 : -0.15), x + cx / 2 + (alongX ? -0.25 : -0.05), y + 1.7, z + cz / 2 + (alongX ? -0.05 : -0.25), 2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const wx = x + (alongX ? sx * 1.45 : sz * 0.95), wz = z + (alongX ? sz * 0.95 : sx * 1.45);
    S.deco(m.dark, wx - (alongX ? 0.45 : 0.18), y, wz - (alongX ? 0.18 : 0.45), wx + (alongX ? 0.45 : 0.18), y + 0.9, wz + (alongX ? 0.18 : 0.45), 2);
  }
  S.deco(m.lineY, x + (alongX ? L / 2 - 0.02 : -0.5), y + 0.55, z + (alongX ? -0.6 : L / 2 - 0.02), x + (alongX ? L / 2 + 0.05 : 0.5), y + 0.75, z + (alongX ? 0.6 : L / 2 + 0.05), 1);
}
function barrel(S, x, z, y0, mat) { S.cyl(mat || S.m.cRed, x, y0 ?? heightAt(x, z), z, 0.45, 1.0, { seg: 10, ts: 2 }); }
function well(S, x, z, y) { S.cyl(S.m.stone, x, y, z, 1.3, 0.9, { seg: 14 }); S.deco(S.m.waterGlow, x - 0.9, y + 0.8, z - 0.9, x + 0.9, y + 0.86, z + 0.9, 2); for (const sx of [-1, 1]) S.solid(S.m.woodDark, x + sx * 1.2 - 0.07, y, z - 0.07, x + sx * 1.2 + 0.07, y + 2.3, z + 0.07, { ts: 2, collide: false }); S.deco(S.m.roof, x - 1.5, y + 2.3, z - 0.5, x + 1.5, y + 2.6, z + 0.5, 3); }
function tent(S, w, x, z, y, col) { const tg = new THREE.ConeGeometry(2.6, 2.6, 4); w.addDeco(col, tg, x, y + 1.3, z, Math.PI / 4); S.solid(S.m.dark, x - 0.9, y, z - 0.9, x + 0.9, y + 1.5, z + 0.9, { ts: 2 }); }

// Picks the settlement sites early and lays dirt paths between them, so vegetation can keep clear of the paths.
export function planSettlements(w) {
  const sites = [], types = ['hamlet', 'hamlet', 'farm', 'gas', 'camp', 'hamlet', 'tower', 'farm', 'camp', 'hamlet', 'gas', 'tower', 'hamlet', 'farm', 'camp', 'hamlet', 'tower', 'hamlet', 'farm', 'hamlet', 'camp', 'gas', 'hamlet', 'tower', 'farm', 'hamlet', 'camp', 'hamlet'];
  for (let tries = 0; sites.length < types.length && tries < 6000; tries++) {
    const a = srand() * 6.283, d = Math.sqrt(srand()) * 480, x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (!flatEnough(x, z, 22, 3.2)) continue;
    let ok = true; for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR + p.fall + 45) ok = false;
    for (const s of sites) if (Math.hypot(x - s.x, z - s.z) < 115) ok = false;
    if (ok) sites.push({ x, z, type: types[sites.length] });
  }
  w.sites = sites;
  const nodes = POIS.map((p) => ({ x: p.x, z: p.z }));
  const link = (a, b, k) => { if (heightAt((a.x + b.x) / 2, (a.z + b.z) / 2) < 1.5) return; ROADS.push([a, b, k]); };
  sites.forEach((st, i) => {
    const cand = [...nodes, ...sites.slice(0, i)].map((n) => ({ n, d: Math.hypot(n.x - st.x, n.z - st.z) })).sort((p, q) => p.d - q.d);
    link(st, cand[0].n, 1.7); if (cand[1] && cand[1].d < 300) link(st, cand[1].n, 1.9);
  });
  // spur paths from the shacks
  for (const [x, z] of [[-120, 40], [30, -120], [60, 330], [-180, -90], [140, -150], [-60, 200], [250, 20], [-200, 220], [400, 130], [90, 250], [-330, 20], [230, -240]]) {
    let best = null, bd = 1e9; for (const n of [...nodes, ...sites]) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } }
    if (best && bd < 260) link({ x, z }, best, 2.2);
  }
}

export function buildSettlements(w) {
  const m = w.mats; w.occ = w.occ || [];
  const cols = [m.wood, m.woodBlue, m.woodCream, m.woodGreen, m.woodRed, m.woodDark];
  const carCols = [m.cRed, m.cBlue, m.cOrange, m.cGreen, m.cYellow, m.cWhite];
  const sites = w.sites || [];
  for (const st of sites) {
    const S = new Builder(w), { x, z } = st, Y = heightAt(x, z);
    if (st.type === 'hamlet') {
      const alongX = srand() < 0.5, n = 4 + Math.floor(srand() * 3), gap = 17;
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1, k = Math.floor(i / 2) - (n / 4), hx = alongX ? x + k * gap : x + side * 13, hz = alongX ? z + side * 13 : z + k * gap;
        const big = srand() < 0.35, ww = 9 + Math.floor(srand() * 5) + (big ? 3 : 0), dd = 8 + Math.floor(srand() * 4);
        if (!flatEnough(hx, hz, 8, 3.5)) continue;
        S.house({ x: hx, z: hz, w: ww, d: dd, floors: big ? 2 : 1, wall: cols[Math.floor(srand() * cols.length)], roof: srand() < 0.5 ? m.roof : m.roofDark, door: doorToward(hx, hz, x, z), tier: big ? 2 : 1, chests: 1, loot: big ? 3 : 2, chestOff: i });
        if (srand() < 0.6) { const fx = hx + (alongX ? 0 : -side * (ww / 2 + 3)), fz = hz + (alongX ? -side * (dd / 2 + 3) : 0); S.crate(fx, fz, 1.2); if (srand() < 0.5) barrel(S, fx + 1.4, fz + 0.4); }
      }
      S.lampPost(x - (alongX ? gap : 0), z - (alongX ? 0 : gap), undefined); S.lampPost(x + (alongX ? gap : 0), z + (alongX ? 0 : gap), undefined);
      well(S, x, z, heightAt(x, z)); if (srand() < 0.7) car(S, x + (alongX ? 6 : 3), z + (alongX ? 3 : 6), alongX, carCols[Math.floor(srand() * carCols.length)]);
      S.sign(['MILLBROOK', 'ASHFORD', 'WILLOW CREEK', 'CEDAR POINT', 'HOLLOW END', 'BRIARWOOD', 'MAPLE ROW'][Math.floor(srand() * 7)], x, Y + 7.5, z + (alongX ? 22 : 0), 14, 3.2, 0, { glow: '#ffd78a' });
    } else if (st.type === 'farm') {
      S.house({ x: x - 14, z, w: 20, d: 13, floors: 1, wall: m.woodRed, roof: m.roofDark, door: 'e', tier: 2, chests: 2, loot: 3, ridgeZ: false });
      S.house({ x: x + 12, z: z - 12, w: 10, d: 9, floors: 1, wall: m.woodCream, roof: m.roof, door: 'w', tier: 1, chests: 1, loot: 2 });
      S.cyl(m.silo, x + 4, Y, z + 14, 2.8, 12, { seg: 18, ts: 4 }); S.cyl(m.roofDark, x + 4, Y + 12, z + 14, 2.9, 0.5, { seg: 18 });
      S.cyl(m.silo, x - 3, Y, z + 15, 2.3, 9, { seg: 16, ts: 4 });
      for (let i = 0; i < 6; i++) { const hx = x + 14 + (i % 3) * 3.4, hz = z + 6 + Math.floor(i / 3) * 3.4; S.boxC(m.hay, hx, heightAt(hx, hz), hz, 2.4, 1.6, 1.8, { ts: 2 }); }
      S.fence(x + 8, z - 30, x + 46, z - 30, m.woodDark); S.fence(x + 46, z - 30, x + 46, z + 4, m.woodDark); S.fence(x + 8, z + 4, x + 46, z + 4, m.woodDark);
      barrel(S, x - 4, z - 9); barrel(S, x - 3, z - 10); S.crate(x - 22, z + 9, 1.4);
    } else if (st.type === 'gas') {
      const alongX = true; const gy = S.gy(x, z, 30, 24);
      S.house({ x: x - 12, z: z - 6, w: 13, d: 9, floors: 1, wall: m.plate, flat: true, roofMat: m.concrete, door: 's', tier: 2, chests: 2, loot: 3, y0: gy, base: m.concrete });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) S.solid(m.dark, x + 6 + sx * 7 - 0.25, gy, z + 6 + sz * 5 - 0.25, x + 6 + sx * 7 + 0.25, gy + 5.2, z + 6 + sz * 5 + 0.25, { ts: 2 });
      S.solid(m.cRed, x + 6 - 8.5, gy + 5.2, z + 6 - 6.5, x + 6 + 8.5, gy + 5.7, z + 6 + 6.5, { ts: 4, collide: false }); S.deco(m.neonCyan, x + 6 - 8.5, gy + 5.0, z + 6 - 6.5, x + 6 + 8.5, gy + 5.2, z + 6 + 6.5, 4); w.lamps.push({ x: x + 6, y: gy + 4.6, z: z + 6, color: 0xbff4ff });
      for (const px of [-3, 3]) S.boxC(m.cWhite, x + 6 + px, gy, z + 6, 0.9, 1.5, 0.7, { ts: 2 });
      car(S, x + 6 + 8, z + 14, true, carCols[Math.floor(srand() * 6)], gy); car(S, x - 4, z + 14, true, carCols[Math.floor(srand() * 6)], gy);
      S.sign('GAS  &  GO', x - 12, gy + 6.6, z + 0.5, 9, 2.4, 0, { glow: '#ff7a7a' }); barrel(S, x - 20, z - 4, gy); S.lampPost(x + 22, z + 2, gy);
    } else if (st.type === 'camp') {
      const gy = Y;
      tent(S, w, x - 6, z - 3, gy, m.fabric); tent(S, w, x + 5, z - 6, gy, m.bannerRed); tent(S, w, x + 2, z + 7, gy, m.fabric);
      S.torch(x, gy, z); for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28; S.boxC(m.woodDark, x + Math.cos(a) * 2.6, gy, z + Math.sin(a) * 2.6, 1.2, 0.5, 0.5, { ts: 2 }); }
      S.house({ x: x + 16, z: z + 4, w: 9, d: 8, floors: 1, wall: m.woodDark, roof: m.roofDark, door: 'w', tier: 2, chests: 1, loot: 2 }); S.chest(x - 2, gy, z + 11, 0, 2);
      for (let i = 0; i < 4; i++) S.crate(x + r(-8, 8), z + r(-9, 9), 1.2); barrel(S, x - 10, z + 3); barrel(S, x - 11, z + 4);
    } else {
      // watchtower
      const t = S.house({ x, z, w: 7, d: 7, floors: 3, floorH: 4.2, wall: m.stone, flat: true, roofMat: m.stone, door: 's', tier: 3, chests: 2, loot: 3, base: m.stone });
      S.sign('WATCHTOWER', x, Y + 15.5, z + 4.2, 8, 1.8, 0, { glow: '#9ad8ff' }); S.lampPost(x + 8, z + 6, undefined); S.crate(x - 6, z + 6, 1.3);
    }
    S.finish();
  }
  // ---------- infill houses inside each POI ----------
  const S2 = new Builder(w);
  const infill = { rustport: 3, pinewood: 5, neon: 4, farms: 6, volt: 3 };
  for (const p of POIS) {
    const n = infill[p.id] || 0; if (!n) continue; const Sb = new Builder(w), Y = p.fixedY ?? heightAt(p.x, p.z);
    let placed = 0;
    for (let t = 0; t < 120 && placed < n; t++) {
      const a = srand() * 6.283, rad = p.flatR * (0.45 + srand() * 0.6), hx = p.x + Math.cos(a) * rad, hz = p.z + Math.sin(a) * rad;
      const ww = 8 + Math.floor(srand() * 5), dd = 8 + Math.floor(srand() * 4);
      if (!free(w, hx, hz, Math.hypot(ww, dd) / 2 + 2) || roadDist(hx, hz) < 9 || heightAt(hx, hz) < 2) continue;
      const hy = Sb.gy(hx, hz, ww, dd); if (Math.abs(hy - Y) > 6) continue;
      const city = p.id === 'neon' || p.id === 'volt', big = city ? srand() < 0.7 : srand() < 0.3;
      Sb.house({ x: hx, z: hz, w: ww + (city ? 3 : 0), d: dd + (city ? 3 : 0), floors: city ? (big ? 3 : 2) : big ? 2 : 1, wall: city ? (p.id === 'neon' ? m.facade : m.plate) : cols[Math.floor(srand() * cols.length)], roof: m.roof, flat: city, roofMat: m.concrete, door: doorToward(hx, hz, p.x, p.z), tier: p.tier, chests: 1, loot: big ? 3 : 2, chestOff: t, y0: hy });
      if (srand() < 0.7) { const cx = hx + r(-ww / 2 - 3, ww / 2 + 3), cz = hz + (dd / 2 + 3) * (srand() < 0.5 ? 1 : -1); if (free(w, cx, cz, 1.5)) { Sb.crate(cx, cz, 1.2); if (srand() < 0.5) barrel(Sb, cx + 1.3, cz); } }
      placed++;
    }
    Sb.finish();
  }
  S2.finish();
  // ---------- roadside props ----------
  const S3 = new Builder(w);
  const poleAt = (x, z, dx, dz) => {
    const y = heightAt(x, z); S3.boxC(m.woodDark, x, y, z, 0.32, 8.2, 0.32, { ts: 2 });
    const ax = Math.abs(dx) > Math.abs(dz); S3.deco(m.woodDark, ax ? x - 0.12 : x - 1.4, y + 7.3, ax ? z - 1.4 : z - 0.12, ax ? x + 0.12 : x + 1.4, y + 7.5, ax ? z + 1.4 : z + 0.12, 2);
    for (const k of [-1, 1]) S3.deco(m.dark, ax ? x - 0.05 : x + k * 1.2 - 0.05, y + 7.5, ax ? z + k * 1.2 - 0.05 : z - 0.05, ax ? x + 0.05 : x + k * 1.2 + 0.05, y + 7.9, ax ? z + k * 1.2 + 0.05 : z + 0.05, 2);
  };
  for (const [a, b, kw = 1] of ROADS) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), dx = (b.x - a.x) / len, dz = (b.z - a.z) / len, alongX = Math.abs(dx) > Math.abs(dz), main = kw === 1;
    const pt = (d, off, side) => ({ x: a.x + dx * d - dz * off * side, z: a.z + dz * d + dx * off * side });
    const lo = main ? 70 : 25, hi = len - lo;
    if (main) for (let d = lo; d < hi; d += 42) { const q = pt(d, 6.2, 1); if (heightAt(q.x, q.z) > 1.8 && free(w, q.x, q.z, 3)) poleAt(q.x, q.z, dx, dz); }
    for (let d = lo; d < hi; d += (main ? 50 : 30) + srand() * (main ? 40 : 25)) {
      const side = srand() < 0.5 ? 1 : -1, off = (main ? 5.5 : 3.6) + srand() * 2, { x, z } = pt(d, off, side), y = heightAt(x, z);
      if (y < 1.8 || !free(w, x, z, 4)) continue;
      const roll = srand();
      if (main && roll < 0.2) car(S3, x, z, alongX, carCols[Math.floor(srand() * carCols.length)]);
      else if (main && roll < 0.35) S3.lampPost(x, z, undefined);
      else if (roll < 0.5) { S3.crate(x, z, 1.3); barrel(S3, x + 1.6, z + 0.3); }
      else if (roll < 0.65) { for (let i = 0; i < 4; i++) S3.boxC(m.woodDark, x + (alongX ? 0 : (i - 1.5) * 1.6), y, z + (alongX ? (i - 1.5) * 1.6 : 0), 0.18, 1.1, 0.18, { ts: 2 }); S3.deco(m.wood, alongX ? x - 0.05 : x - 2.6, y + 0.6, alongX ? z - 2.6 : z - 0.05, alongX ? x + 0.05 : x + 2.6, y + 0.85, alongX ? z + 2.6 : z + 0.05, 2); }
      else if (roll < 0.78) { S3.boxC(m.hay, x, y, z, 2.4, 1.6, 1.8, { ts: 2 }); if (srand() < 0.6) S3.boxC(m.hay, x + 2.7, y, z + 0.4, 2.4, 1.6, 1.8, { ts: 2 }); }
      else if (roll < 0.9) { S3.boxC(m.woodDark, x, y + 0.1, z, alongX ? 0.6 : 3.4, 0.6, alongX ? 3.4 : 0.6, { ts: 2 }); }
      else { S3.boxC(m.woodDark, x, y, z, 0.14, 1.9, 0.14, { ts: 2 }); S3.deco(m.wood, x - 0.7, y + 1.4, z - 0.05, x + 0.7, y + 1.8, z + 0.05, 2); }
    }
  }
  S3.finish();
}
