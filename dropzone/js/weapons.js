// Weapon / item definitions, 3D models, loot tables.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RARITY, RARITY_ORDER } from './character.js';
import { pick } from './util.js';

export const DMG_MUL = [1, 1.05, 1.1, 1.15, 1.2];
export const WEAPONS = {
  pickaxe: { name: 'Pickaxe', type: 'melee' },
  pistol: { name: 'Rapid Pistol', type: 'gun', ammo: 'light', dmg: 24, rate: 4.6, mag: 16, reload: 1.5, spread: 1.0, range: 160, auto: false, recoil: 0.016, pellets: 1, zoom: 0.85 },
  ar: { name: 'Assault Rifle', type: 'gun', ammo: 'medium', dmg: 30, rate: 5.4, mag: 30, reload: 2.3, spread: 1.15, range: 280, auto: true, recoil: 0.011, pellets: 1, zoom: 0.78 },
  smg: { name: 'Compact SMG', type: 'gun', ammo: 'light', dmg: 17, rate: 11, mag: 30, reload: 1.9, spread: 2.2, range: 120, auto: true, recoil: 0.007, pellets: 1, zoom: 0.85 },
  shotgun: { name: 'Pump Shotgun', type: 'gun', ammo: 'shells', dmg: 11, rate: 0.95, mag: 5, reload: 3.6, spread: 4.6, range: 55, auto: false, recoil: 0.05, pellets: 10, zoom: 0.85 },
  sniper: { name: 'Bolt Sniper', type: 'gun', ammo: 'heavy', dmg: 105, rate: 0.62, mag: 1, reload: 2.6, spread: 0.05, range: 600, auto: false, recoil: 0.06, pellets: 1, zoom: 0.3, scope: true },
  rocket: { name: 'Rocket Launcher', type: 'gun', ammo: 'rockets', dmg: 110, rate: 0.55, mag: 1, reload: 3.2, spread: 0.2, range: 400, auto: false, recoil: 0.07, pellets: 1, zoom: 0.8, rocket: true, splash: 6.5 },
};
export const AMMO = {
  light: { name: 'Light Ammo', color: 0xffcf6a, pack: 30 },
  medium: { name: 'Medium Ammo', color: 0x6ad0ff, pack: 30 },
  shells: { name: 'Shells', color: 0xff6a5a, pack: 8 },
  heavy: { name: 'Heavy Ammo', color: 0xc68aff, pack: 6 },
  rockets: { name: 'Rockets', color: 0xff9a3a, pack: 3 },
};
export const CONSUMABLES = {
  bandage: { name: 'Bandage', use: 3.0, heal: 15, hpMax: 75, stack: 15, color: 0xf0f0f0, glow: 0x7dff9a },
  medkit: { name: 'Med Kit', use: 6.0, heal: 100, hpMax: 100, stack: 3, color: 0xffffff, glow: 0xff5a5a },
  mini: { name: 'Mini Shield', use: 2.0, shield: 25, shMax: 50, stack: 6, color: 0x4aa8ff, glow: 0x4aa8ff },
  big: { name: 'Shield Potion', use: 4.0, shield: 50, shMax: 100, stack: 3, color: 0x2d6bff, glow: 0x5aa0ff },
};
export const itemName = (it) => (it.kind === 'weapon' ? WEAPONS[it.id].name : it.kind === 'consumable' ? CONSUMABLES[it.id].name : AMMO[it.id].name);

export function weaponStats(it) {
  const w = WEAPONS[it.id], r = RARITY_ORDER.indexOf(it.rarity || 'common');
  return { ...w, dmg: (w.dmg || 0) * DMG_MUL[r], reload: (w.reload || 1) * (1 - r * 0.03), mag: w.mag };
}

// ---- loot tables ----
const WEAPON_POOL = [['ar', 22], ['smg', 16], ['pistol', 14], ['shotgun', 16], ['sniper', 7], ['rocket', 4]];
const RARITY_BY_TIER = {
  1: [[0, 60], [1, 28], [2, 10], [3, 2], [4, 0]],
  2: [[0, 35], [1, 32], [2, 22], [3, 9], [4, 2]],
  3: [[0, 12], [1, 22], [2, 34], [3, 22], [4, 10]],
};
function wpick(list) {
  let t = 0; for (const [, w] of list) t += w;
  let r = Math.random() * t;
  for (const [v, w] of list) { r -= w; if (r <= 0) return v; }
  return list[0][0];
}
export function rollWeapon(tier = 2) {
  const id = wpick(WEAPON_POOL), ri = wpick(RARITY_BY_TIER[tier] || RARITY_BY_TIER[2]);
  const w = WEAPONS[id];
  return { kind: 'weapon', id, rarity: RARITY_ORDER[Math.max(id === 'rocket' ? 2 : 0, ri)], mag: w.mag };
}
export function rollAmmo(forWeapon) {
  const id = forWeapon ? WEAPONS[forWeapon].ammo : pick(Object.keys(AMMO));
  return { kind: 'ammo', id, count: AMMO[id].pack };
}
export function rollConsumable(tier = 2) {
  const t = Math.random();
  const id = t < 0.4 ? 'bandage' : t < 0.62 ? 'mini' : t < 0.82 ? 'big' : 'medkit';
  const c = CONSUMABLES[id]; return { kind: 'consumable', id, count: id === 'bandage' ? 5 : id === 'mini' ? 2 : 1 };
}
export function rollLoot(tier = 2) {
  const r = Math.random();
  if (r < 0.5) return rollWeapon(tier);
  if (r < 0.75) return rollAmmo();
  return rollConsumable(tier);
}

// ---- models (forward = +Z, origin at the grip) ----
const rb = (w, h, d, r = 0.01) => new RoundedBoxGeometry(w, h, d, 2, r);
const metal = (c = 0x2a2d33) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.85 });
export function weaponModel(id, rarity = 'common') {
  const g = new THREE.Group(), col = RARITY[rarity].color;
  const body = metal(), dark = metal(0x14161a), acc = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.88, roughness: 0.4 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x6a4a2e, roughness: 0.7 });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
  const cyl = (r, l, mat, x, y, z) => add(new THREE.CylinderGeometry(r, r, l, 14), mat, x, y, z, Math.PI / 2);
  let muzzle = 0.4;
  switch (id) {
    case 'pickaxe': {
      cyl(0.022, 0.85, wood, 0, 0, 0.3);
      add(rb(0.04, 0.05, 0.1, 0.01), dark, 0, 0, 0.74);
      add(new THREE.BoxGeometry(0.5, 0.045, 0.06), body, 0, 0, 0.78);
      add(new THREE.ConeGeometry(0.03, 0.16, 6), body, 0.31, 0, 0.78, 0, 0, -Math.PI / 2);
      add(new THREE.ConeGeometry(0.03, 0.16, 6), body, -0.31, 0, 0.78, 0, 0, Math.PI / 2);
      add(rb(0.52, 0.012, 0.02, 0.004), acc, 0, 0.026, 0.78);
      muzzle = 0.8; break;
    }
    case 'pistol': {
      add(rb(0.05, 0.065, 0.25), body, 0, 0.05, 0.09);
      add(rb(0.046, 0.12, 0.07, 0.015), dark, 0, -0.03, -0.01, -0.2);
      add(rb(0.052, 0.012, 0.2, 0.004), acc, 0, 0.088, 0.1);
      cyl(0.012, 0.06, dark, 0, 0.05, 0.24);
      muzzle = 0.27; break;
    }
    case 'smg': {
      add(rb(0.06, 0.09, 0.32), body, 0, 0.05, 0.1);
      add(rb(0.05, 0.2, 0.06, 0.015), dark, 0, -0.1, 0.06);
      add(rb(0.05, 0.1, 0.07, 0.015), dark, 0, -0.04, -0.03, -0.25);
      cyl(0.016, 0.16, dark, 0, 0.055, 0.33);
      add(rb(0.062, 0.012, 0.22, 0.004), acc, 0, 0.1, 0.1);
      add(rb(0.03, 0.04, 0.06), dark, 0, 0.12, 0.12);
      add(rb(0.04, 0.06, 0.2, 0.01), dark, 0, 0.04, -0.2);
      muzzle = 0.42; break;
    }
    case 'ar': {
      add(rb(0.065, 0.1, 0.5), body, 0, 0.06, 0.15);
      cyl(0.02, 0.3, dark, 0, 0.065, 0.52);
      add(rb(0.05, 0.2, 0.08, 0.015), dark, 0, -0.08, 0.14, 0.2);
      add(rb(0.06, 0.1, 0.07, 0.015), dark, 0, -0.04, -0.04, -0.25);
      add(rb(0.05, 0.09, 0.32), body, 0, 0.03, -0.32);
      add(rb(0.068, 0.014, 0.42, 0.005), acc, 0, 0.116, 0.16);
      add(rb(0.04, 0.045, 0.1), dark, 0, 0.14, 0.2); cyl(0.014, 0.03, acc, 0, 0.16, 0.25);
      muzzle = 0.7; break;
    }
    case 'shotgun': {
      cyl(0.026, 0.8, body, 0, 0.07, 0.4);
      cyl(0.024, 0.55, dark, 0, 0.025, 0.36);
      add(rb(0.06, 0.06, 0.22, 0.015), wood, 0, 0.03, 0.34);
      add(rb(0.06, 0.1, 0.3), body, 0, 0.05, 0.0);
      add(rb(0.055, 0.12, 0.34, 0.02), wood, 0, 0.0, -0.3, 0.12);
      add(rb(0.064, 0.012, 0.3, 0.004), acc, 0, 0.1, 0.0);
      muzzle = 0.83; break;
    }
    case 'sniper': {
      add(rb(0.06, 0.09, 0.5), body, 0, 0.06, 0.1);
      cyl(0.017, 0.85, dark, 0, 0.065, 0.78);
      add(rb(0.05, 0.1, 0.3, 0.01), wood, 0, 0.0, -0.3, 0.1);
      cyl(0.034, 0.3, dark, 0, 0.17, 0.12);
      add(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 14), new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x2288ff, emissiveIntensity: 0.66, metalness: 1, roughness: 0.1 }), 0, 0.17, 0.28, Math.PI / 2);
      add(rb(0.07, 0.016, 0.48, 0.005), acc, 0, 0.11, 0.1);
      add(rb(0.02, 0.1, 0.02), dark, 0.03, -0.06, 0.55, 0, 0, 0.5);
      muzzle = 1.22; break;
    }
    case 'rocket': {
      cyl(0.095, 0.95, new THREE.MeshStandardMaterial({ color: 0x45523a, roughness: 0.6, metalness: 0.4 }), 0, 0.08, 0.2);
      add(new THREE.CylinderGeometry(0.12, 0.095, 0.15, 14), dark, 0, 0.08, 0.7, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.095, 0.13, 0.12, 14), dark, 0, 0.08, -0.3, Math.PI / 2);
      add(rb(0.05, 0.14, 0.06, 0.015), dark, 0, -0.04, 0.1);
      add(rb(0.05, 0.1, 0.06, 0.015), dark, 0, -0.03, -0.1, -0.2);
      cyl(0.098, 0.06, acc, 0, 0.08, 0.45);
      add(new THREE.ConeGeometry(0.07, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a0a, emissiveIntensity: 0.99 }), 0, 0.08, 0.86, Math.PI / 2);
      muzzle = 0.95; break;
    }
  }
  g.userData.muzzle = new THREE.Vector3(0, 0.06, muzzle);
  return g;
}

export function consumableModel(id) {
  const c = CONSUMABLES[id], g = new THREE.Group();
  const m = (geo, mat, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  const glow = new THREE.MeshStandardMaterial({ color: c.glow, emissive: c.glow, emissiveIntensity: 1.21, roughness: 0.3 });
  if (id === 'bandage') {
    const r = m(new THREE.TorusGeometry(0.1, 0.05, 10, 20), new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.9 })); r.rotation.x = Math.PI / 2;
    m(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 14), glow);
  } else if (id === 'medkit') {
    m(new RoundedBoxGeometry(0.34, 0.24, 0.12, 3, 0.04), new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.5 }));
    m(new THREE.BoxGeometry(0.16, 0.05, 0.13), glow); m(new THREE.BoxGeometry(0.05, 0.16, 0.13), glow);
    m(new THREE.BoxGeometry(0.12, 0.05, 0.1), new THREE.MeshStandardMaterial({ color: 0x888888 }), 0, 0.14, 0);
  } else {
    const s = id === 'big' ? 1.25 : 0.9;
    const fl = m(new THREE.SphereGeometry(0.15 * s, 18, 14), new THREE.MeshStandardMaterial({ color: c.glow, emissive: c.glow, emissiveIntensity: 0.88, transparent: true, opacity: 0.85, roughness: 0.15 }));
    m(new THREE.CylinderGeometry(0.05 * s, 0.06 * s, 0.14 * s, 12), new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.6, roughness: 0.1 }), 0, 0.2 * s, 0);
    m(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 0.05 * s, 12), new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.8, roughness: 0.4 }), 0, 0.3 * s, 0);
  }
  return g;
}
export function ammoModel(id) {
  const g = new THREE.Group(), c = AMMO[id].color;
  const box = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.2, 0.2, 2, 0.03), new THREE.MeshStandardMaterial({ color: 0x3b3f2e, roughness: 0.6, metalness: 0.3 }));
  box.castShadow = true; g.add(box);
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.04, 0.21), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.83 }));
  lid.position.y = 0.1; g.add(lid);
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.09, 8), new THREE.MeshStandardMaterial({ color: 0xd4a84a, metalness: 0.9, roughness: 0.3 })); b.position.set(-0.08 + i * 0.08, 0.13, 0); g.add(b); }
  return g;
}
export function itemModel(it) {
  return it.kind === 'weapon' ? weaponModel(it.id, it.rarity) : it.kind === 'consumable' ? consumableModel(it.id) : ammoModel(it.id);
}
