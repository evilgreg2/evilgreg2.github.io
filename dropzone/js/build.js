// Fortnite-style building: grid-snapped walls, floors, ramps and roofs with three materials.
import * as THREE from 'three';
import { boxGeo, wedgeGeo } from './geo.js';
import { addBox, addRamp, removeBox } from './physics.js';
import { heightAt } from './terrain.js';

export const GRID = 4;
export const COST = 10;
export const BMAT = {
  wood: { name: 'Wood', hp: 160, color: 0xd8a870, css: '#d8a870', dust: [0.65, 0.45, 0.25] },
  stone: { name: 'Stone', hp: 300, color: 0xc2c8d0, css: '#c2c8d0', dust: [0.6, 0.6, 0.6] },
  metal: { name: 'Metal', hp: 480, color: 0x9ab6d0, css: '#9ab6d0', dust: [0.5, 0.6, 0.7] },
};
export const PIECES = ['wall', 'floor', 'stairs', 'roof'];

const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const faceDir = (yaw) => { const fx = Math.sin(yaw), fz = Math.cos(yaw); return Math.abs(fx) > Math.abs(fz) ? [Math.sign(fx), 0] : [0, Math.sign(fz)]; };

export class Build {
  constructor(game) {
    this.g = game; this.pieces = []; this.keys = new Map(); this.group = new THREE.Group(); game.scene.add(this.group);
    const T = game.world.T;
    this.mats = {
      wood: new THREE.MeshStandardMaterial({ map: T.wood, color: BMAT.wood.color, roughness: 0.8, envMapIntensity: 0.4 }),
      stone: new THREE.MeshStandardMaterial({ map: T.stone, color: BMAT.stone.color, roughness: 0.85, envMapIntensity: 0.4 }),
      metal: new THREE.MeshStandardMaterial({ map: T.plate, color: BMAT.metal.color, roughness: 0.4, metalness: 0.75, envMapIntensity: 0.9 }),
    };
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x45e6ff, transparent: true, opacity: 0.38, depthWrite: false });
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.ghostMat); this.ghost.visible = false; this.ghost.renderOrder = 8;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0 }));
    this.group.add(this.ghost);
    this.geos = {
      wall: [boxGeo(0.3, GRID, GRID, 4), boxGeo(GRID, GRID, 0.3, 4)],
      floor: boxGeo(GRID, 0.3, GRID, 4),
      stairs: wedgeGeo(GRID, GRID, GRID, 4),
      roof: (() => { const g = new THREE.ConeGeometry(GRID * 0.72, 2.2, 4, 1); g.rotateY(Math.PI / 4); g.translate(0, 1.1, 0); return g; })(),
    };
  }

  baseFor(f) {
    // keep a consistent vertical grid: align to the nearest existing piece, else to the terrain under the player
    let best = null, bd = 64;
    for (const p of this.pieces) { const d = (p.x - f.pos.x) ** 2 + (p.z - f.pos.z) ** 2; if (d < bd) { bd = d; best = p; } }
    const phase = best ? ((best.baseY % GRID) + GRID) % GRID : ((Math.max(heightAt(f.pos.x, f.pos.z), -0.5) % GRID) + GRID) % GRID;
    const k = Math.round((f.pos.y - phase) / GRID);
    return phase + k * GRID;
  }

  plan(f, type) {
    const [dx, dz] = faceDir(f.yaw), cx = Math.floor(f.pos.x / GRID), cz = Math.floor(f.pos.z / GRID);
    let baseY = this.baseFor(f), x, z, key, sizeX = GRID, sizeZ = GRID, y = baseY, rot = 0;
    const up = f.pitch > 0.6, down = f.pitch < -0.8;
    if (up && (type === 'wall' || type === 'floor')) baseY += GRID;
    y = baseY;
    if (type === 'wall') { x = (cx + 0.5) * GRID + dx * GRID / 2; z = (cz + 0.5) * GRID + dz * GRID / 2; key = `w|${cx}|${cz}|${dx}|${dz}|${Math.round(baseY * 4)}`; if (dx === -1) key = `w|${cx - 1}|${cz}|1|0|${Math.round(baseY * 4)}`; if (dz === -1) key = `w|${cx}|${cz - 1}|0|1|${Math.round(baseY * 4)}`; }
    else if (type === 'floor') { const own = up || down, ox = own ? 0 : dx, oz = own ? 0 : dz; x = (cx + ox + 0.5) * GRID; z = (cz + oz + 0.5) * GRID; key = `f|${cx + ox}|${cz + oz}|${Math.round(baseY * 4)}`; }
    else if (type === 'stairs') { x = (cx + dx + 0.5) * GRID; z = (cz + dz + 0.5) * GRID; key = `s|${cx + dx}|${cz + dz}|${Math.round(baseY * 4)}`; }
    else { x = (cx + 0.5) * GRID; z = (cz + 0.5) * GRID; baseY += GRID; y = baseY; key = `r|${cx}|${cz}|${Math.round(baseY * 4)}`; }
    let valid = !this.keys.has(key);
    // don't wall the player into a body overlap
    if (valid && type === 'wall') {
      const hx = dx !== 0 ? 0.15 : GRID / 2, hz = dz !== 0 ? 0.15 : GRID / 2;
      if (Math.abs(f.pos.x - x) < hx + 0.4 && Math.abs(f.pos.z - z) < hz + 0.4 && f.pos.y < baseY + GRID && f.pos.y + 1.8 > baseY) valid = false;
    }
    if (valid && (type === 'floor' || type === 'roof') && Math.abs(f.pos.x - x) < GRID / 2 + 0.4 && Math.abs(f.pos.z - z) < GRID / 2 + 0.4 && f.pos.y + 1.8 > baseY - 0.3 && f.pos.y < baseY - 0.4) valid = false;
    return { type, x, z, y, baseY, dx, dz, key, valid };
  }

  place(f, type) {
    const mat = f.buildMat;
    if (f.mats[mat] < COST) return null;
    const p = this.plan(f, type); if (!p.valid) return null;
    f.mats[mat] -= COST;
    return this.create(p, mat, f);
  }

  create(p, mat, owner) {
    const { type, x, z, baseY, dx, dz } = p, piece = { type, mat, x, z, baseY, hp: BMAT[mat].hp, maxHp: BMAT[mat].hp, key: p.key, cols: [], owner };
    let mesh;
    if (type === 'wall') {
      const alongZ = dx !== 0, geo = this.geos.wall[alongZ ? 0 : 1];
      mesh = new THREE.Mesh(geo, this.mats[mat]); mesh.position.set(x, baseY + GRID / 2, z);
      const hx = alongZ ? 0.15 : GRID / 2, hz = alongZ ? GRID / 2 : 0.15;
      piece.cols.push(addBox(x - hx, baseY - 2.5, z - hz, x + hx, baseY + GRID, z + hz, piece));
      // skirt so walls on slopes never leave a gap
      const sk = new THREE.Mesh(alongZ ? boxGeo(0.3, 2.5, GRID, 4) : boxGeo(GRID, 2.5, 0.3, 4), this.mats[mat]); sk.position.set(0, -GRID / 2 - 1.25, 0); mesh.add(sk);
    } else if (type === 'floor') {
      mesh = new THREE.Mesh(this.geos.floor, this.mats[mat]); mesh.position.set(x, baseY - 0.15, z);
      piece.cols.push(addBox(x - GRID / 2, baseY - 0.3, z - GRID / 2, x + GRID / 2, baseY, z + GRID / 2, piece));
    } else if (type === 'stairs') {
      mesh = new THREE.Mesh(this.geos.stairs, this.mats[mat]); mesh.position.set(x, baseY, z);
      mesh.rotation.y = dx === 1 ? 0 : dx === -1 ? Math.PI : dz === 1 ? -Math.PI / 2 : Math.PI / 2;
      piece.cols.push(addRamp(x, z, dx, dz, GRID, GRID, baseY, GRID, piece));
    } else {
      mesh = new THREE.Mesh(this.geos.roof, this.mats[mat]); mesh.position.set(x, baseY, z);
      for (const [hh, hw] of [[0.6, 2.0], [1.2, 1.4], [1.8, 0.8]]) piece.cols.push(addBox(x - hw, baseY, z - hw, x + hw, baseY + hh, z + hw, piece));
    }
    mesh.castShadow = mesh.receiveShadow = true; mesh.userData.scaleT = 0; mesh.scale.setScalar(0.78);
    piece.mesh = mesh; this.group.add(mesh); this.pieces.push(piece); this.keys.set(piece.key, piece);
    this.g.fx.debris({ x, y: baseY + 1, z }, BMAT[mat].dust, 5, 2);
    return piece;
  }

  damage(piece, amt, attacker) {
    if (!piece || piece.dead) return false;
    piece.hp -= amt; piece.mesh.userData.flash = 0.12;
    if (piece.hp <= 0) { this.destroy(piece); return true; }
    return false;
  }
  destroy(piece) {
    if (piece.dead) return; piece.dead = true;
    for (const c of piece.cols) removeBox(c);
    this.group.remove(piece.mesh); this.pieces.splice(this.pieces.indexOf(piece), 1); this.keys.delete(piece.key);
    this.g.fx.debris({ x: piece.x, y: piece.baseY + 1.6, z: piece.z }, BMAT[piece.mat].dust, 26, 6);
    this.g.fx.smoke.emit(piece.x, piece.baseY + 1.5, piece.z, 0, 1, 0, 1.2, 1.5, 4.5, 0.6, 0.6, 0.6, 0.45, -0.3, 1);
  }
  explodeAt(x, y, z, radius, dmg, owner) {
    for (const p of [...this.pieces]) {
      const d = Math.hypot(p.x - x, p.baseY + 1.5 - y, p.z - z); if (d < radius + 2) this.damage(p, dmg * 2.5 * (1 - d / (radius + 2)) + 20, owner);
    }
  }

  updateGhost(f, type, show) {
    const gh = this.ghost;
    if (!show) { gh.visible = false; return null; }
    const p = this.plan(f, type);
    gh.visible = true;
    gh.geometry = type === 'wall' ? this.geos.wall[p.dx !== 0 ? 0 : 1] : this.geos[type];
    gh.position.set(p.x, type === 'wall' ? p.baseY + GRID / 2 : type === 'floor' ? p.baseY - 0.15 : p.baseY, p.z);
    gh.rotation.y = type === 'stairs' ? (p.dx === 1 ? 0 : p.dx === -1 ? Math.PI : p.dz === 1 ? -Math.PI / 2 : Math.PI / 2) : 0;
    this.ghostMat.color.setHex(p.valid && f.mats[f.buildMat] >= COST ? 0x45e6ff : 0xff4a4a);
    this.ghostMat.opacity = 0.3 + Math.sin(performance.now() * 0.008) * 0.06;
    return p;
  }

  update(dt) {
    for (const p of this.pieces) {
      const m = p.mesh, u = m.userData;
      if (u.scaleT < 1) { u.scaleT = Math.min(1, u.scaleT + dt * 9); const e = 1 - Math.pow(1 - u.scaleT, 3); m.scale.setScalar(0.78 + 0.22 * e); }
      if (u.flash > 0) u.flash -= dt;
    }
  }
  reset() { for (const p of [...this.pieces]) { for (const c of p.cols) removeBox(c); this.group.remove(p.mesh); } this.pieces.length = 0; this.keys.clear(); this.ghost.visible = false; }
}
