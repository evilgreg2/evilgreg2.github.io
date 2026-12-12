// Stylised humanoid models, skins and procedural animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { damp } from './util.js';

export const RARITY = {
  common: { name: 'Common', color: 0xbfc5cc, css: '#bfc5cc' },
  uncommon: { name: 'Uncommon', color: 0x5ddc3b, css: '#5ddc3b' },
  rare: { name: 'Rare', color: 0x3da9ff, css: '#3da9ff' },
  epic: { name: 'Epic', color: 0xb84bff, css: '#b84bff' },
  legendary: { name: 'Legendary', color: 0xffb52e, css: '#ffb52e' },
};
export const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

export const SKINS = [
  { id: 'recon', name: 'Recon', rarity: 'common', suit: 0x6a8442, accent: 0x4a5b2a, pants: 0x9b8658, boots: 0x4a3322, gloves: 0x35352f, hair: 0x4a2f1a, skin: 0xe0b090, trim: 0xffcc33, em: 0.6, extra: 'recon' },
  { id: 'ranger', name: 'Jungle Ranger', rarity: 'uncommon', suit: 0x5a9c3e, accent: 0xa06a2e, pants: 0x86602e, boots: 0x3a2514, gloves: 0x6a4420, hair: 0x2a1a10, skin: 0xc99872, trim: 0xffe08a, em: 0.5, extra: 'ranger' },
  { id: 'ninja', name: 'Neon Ninja', rarity: 'rare', suit: 0x1c1c2a, accent: 0x34344a, pants: 0x20202e, boots: 0x14141c, gloves: 0x14141c, hair: 0x111111, skin: 0xd8a98a, trim: 0x19f0ff, em: 3, extra: 'ninja' },
  { id: 'frost', name: 'Frostbyte', rarity: 'rare', suit: 0xe4f2ff, accent: 0x6aa4ee, pants: 0x4a88dc, boots: 0xf0f6ff, gloves: 0x4a88dc, hair: 0xdfe8f5, skin: 0xe9c7b0, trim: 0x7ff0ff, em: 2.4, extra: 'frost' },
  { id: 'hopper', name: 'Hopper', rarity: 'epic', suit: 0xf0a0c8, accent: 0xf4f4f8, pants: 0xf8f8fc, boots: 0xf0a0c8, gloves: 0xf4f4f8, hair: 0xf0a0c8, skin: 0xf0c8b0, trim: 0xff4fa0, em: 2.2, extra: 'bunny' },
  { id: 'lava', name: 'Magma Knight', rarity: 'epic', suit: 0x3a2a26, accent: 0x6a4a40, pants: 0x2a1c1a, boots: 0x2a1c1a, gloves: 0x6a4a40, hair: 0x2a1c1a, skin: 0xd0a080, trim: 0xff6a1a, em: 3.2, extra: 'knight', metal: 0.7 },
  { id: 'gold', name: 'Gold Rush', rarity: 'legendary', suit: 0xf0bd2a, accent: 0xb88410, pants: 0xd9a41c, boots: 0xb88410, gloves: 0xf0bd2a, hair: 0x6a4a10, skin: 0xe5b894, trim: 0xfff1a0, em: 1.4, extra: 'gold', metal: 0.95 },
  { id: 'void', name: 'Void Walker', rarity: 'legendary', suit: 0x2a1650, accent: 0x4a2c88, pants: 0x1c0e38, boots: 0x14082a, gloves: 0x4a2c88, hair: 0x1c0e38, skin: 0xb9a7d0, trim: 0xb44bff, em: 3.4, extra: 'void' },
];

const sphereG = new THREE.SphereGeometry(1, 20, 14);
const rbox = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, r);
const cap = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 12);

export function makeSkinMats(s) {
  const std = (c, rough = 0.62, metal = s.metal ? s.metal * 0.6 : 0.08) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  return {
    suit: std(s.suit, s.metal ? 0.3 : 0.6, s.metal || 0.1),
    accent: std(s.accent, 0.55, s.metal ? s.metal * 0.7 : 0.15),
    skin: std(s.skin, 0.7, 0),
    pants: std(s.pants ?? s.accent, 0.75, s.metal ? s.metal * 0.5 : 0.02),
    boots: std(s.boots ?? 0x3a2a20, 0.7, s.metal ? s.metal * 0.4 : 0.05),
    gloves: std(s.gloves ?? s.accent, 0.8, 0.02),
    hair: std(s.hair ?? 0x3a2a20, 0.6, 0.05),
    dark: std(0x15161a, 0.5, 0.3),
    white: std(0xf4f4f4, 0.7, 0),
    trim: new THREE.MeshStandardMaterial({ color: s.trim, emissive: s.trim, emissiveIntensity: s.em * 0.5, roughness: 0.4 }),
    eye: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 }),
    iris: new THREE.MeshStandardMaterial({ color: s.iris ?? 0x4a7a3a, roughness: 0.3 }),
    mouth: new THREE.MeshStandardMaterial({ color: 0x7a2e2e, roughness: 0.5 }),
  };
}

export function buildCharacter(skin) {
  const M = makeSkinMats(skin);
  const root = new THREE.Group();
  const pivot = new THREE.Group(); pivot.position.y = 1.0; root.add(pivot);
  const model = new THREE.Group(); model.position.y = -1.0; pivot.add(model);
  const hips = new THREE.Group(); hips.position.y = 0.97; model.add(hips);
  const spine = new THREE.Group(); hips.add(spine);
  const mesh = (g, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

  // pelvis + torso
  mesh(rbox(0.43, 0.22, 0.27, 0.07), M.pants, hips, 0, -0.04, 0);
  mesh(rbox(0.5, 0.56, 0.31, 0.11), M.suit, spine, 0, 0.33, 0);
  mesh(rbox(0.54, 0.16, 0.3, 0.07), M.suit, spine, 0, 0.5, 0);                        // broad shoulders
  for (const sx of [1, -1]) { mesh(rbox(0.13, 0.12, 0.05, 0.02), M.accent, spine, sx * 0.13, 0.4, 0.165); mesh(rbox(0.12, 0.03, 0.052, 0.01), M.suit, spine, sx * 0.13, 0.44, 0.166); }   // chest pockets
  for (const sx of [1, -1]) mesh(rbox(0.06, 0.5, 0.33, 0.02), M.accent, spine, sx * 0.17, 0.34, 0).scale.set(1, 1, 1);   // harness straps
  for (const sx of [1, -1]) { mesh(rbox(0.1, 0.12, 0.08, 0.02), M.accent, hips, sx * 0.24, -0.06, 0.04); mesh(rbox(0.09, 0.03, 0.082, 0.01), M.pants, hips, sx * 0.24, -0.0, 0.04); }   // belt pouches
  const collar = mesh(new THREE.TorusGeometry(0.095, 0.035, 8, 16), M.accent, spine, 0, 0.6, 0); collar.rotation.x = Math.PI / 2;
  mesh(rbox(0.53, 0.075, 0.325, 0.03), M.dark, spine, 0, 0.07, 0);               // belt
  mesh(rbox(0.1, 0.07, 0.02, 0.01), M.trim, spine, 0, 0.07, 0.145);                 // buckle glow
  mesh(rbox(0.1, 0.3, 0.02, 0.01), M.trim, spine, 0, 0.33, 0.14);                   // chest stripe
  const pack = mesh(rbox(0.38, 0.46, 0.18, 0.06), M.accent, spine, 0, 0.36, -0.24);  // backpack
  mesh(rbox(0.34, 0.05, 0.02, 0.01), M.trim, pack, 0, 0.12, -0.095); mesh(rbox(0.3, 0.2, 0.06, 0.02), M.suit, pack, 0, -0.08, -0.1);

  // head
  const head = new THREE.Group(); head.position.y = 0.79; spine.add(head);
  const hm = mesh(sphereG, M.skin, head); hm.scale.set(0.2, 0.215, 0.205);
  mesh(cap(0.07, 0.07), M.skin, spine, 0, 0.63, 0);                                  // neck
  const hair = mesh(sphereG, M.hair, head, 0, 0.045, -0.02); hair.scale.set(0.196, 0.19, 0.2); hair.name = 'hair';
  const fringe = mesh(rbox(0.3, 0.07, 0.1, 0.03), M.hair, head, 0, 0.115, 0.1); fringe.name = 'hair';
  const faceParts = [];
  const sclera = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
  for (const sx of [1, -1]) {
    const w = mesh(sphereG, sclera, head, sx * 0.07, 0.015, 0.168); w.scale.set(0.03, 0.034, 0.016); faceParts.push(w);
    const iris = mesh(sphereG, M.iris, head, sx * 0.07, 0.013, 0.178); iris.scale.set(0.02, 0.025, 0.009); faceParts.push(iris);
    const pu = mesh(sphereG, M.eye, head, sx * 0.07, 0.013, 0.1855); pu.scale.set(0.011, 0.015, 0.006); faceParts.push(pu);
    const br = mesh(rbox(0.082, 0.02, 0.02, 0.008), M.hair, head, sx * 0.07, 0.07, 0.165); br.rotation.z = sx * 0.1; faceParts.push(br);
  }
  const nose = mesh(sphereG, M.skin, head, 0, -0.03, 0.188); nose.scale.set(0.024, 0.026, 0.026); faceParts.push(nose);
  const mouth = mesh(new THREE.TorusGeometry(0.034, 0.006, 6, 14, Math.PI), M.mouth, head, 0, -0.058, 0.172); mouth.rotation.z = Math.PI; mouth.scale.set(1, 0.7, 0.8); faceParts.push(mouth);

  // arms
  const mkArm = (side) => {
    const sh = new THREE.Group(); sh.position.set(0.335 * side, 0.52, 0); spine.add(sh);
    mesh(sphereG, M.suit, sh).scale.setScalar(0.105);
    mesh(cap(0.08, 0.2), M.suit, sh, 0, -0.17, 0);
    const el = new THREE.Group(); el.position.y = -0.33; sh.add(el);
    mesh(sphereG, M.suit, el).scale.setScalar(0.076);
    mesh(cap(0.07, 0.18), M.suit, el, 0, -0.16, 0);
    mesh(rbox(0.16, 0.07, 0.16, 0.025), M.gloves, el, 0, -0.2, 0);                    // glove cuff
    const hand = new THREE.Group(); hand.position.y = -0.34; el.add(hand);
    mesh(sphereG, M.gloves, hand).scale.set(0.088, 0.09, 0.08); const th = mesh(sphereG, M.gloves, hand, 0.055 * side, 0.015, 0.04); th.scale.set(0.035, 0.05, 0.035);
    return { sh, el, hand };
  };
  const armL = mkArm(1), armR = mkArm(-1);

  // legs
  const mkLeg = (side) => {
    const hp = new THREE.Group(); hp.position.set(0.125 * side, -0.02, 0); hips.add(hp);
    mesh(cap(0.115, 0.24), M.pants, hp, 0, -0.22, 0);
    const kn = new THREE.Group(); kn.position.y = -0.44; hp.add(kn);
    mesh(rbox(0.17, 0.13, 0.08, 0.03), M.accent, kn, 0, 0.0, 0.085);               // knee pad
    mesh(sphereG, M.pants, kn).scale.setScalar(0.105);
    mesh(cap(0.095, 0.26), M.pants, kn, 0, -0.22, 0);
    mesh(rbox(0.2, 0.1, 0.2, 0.04), M.boots, kn, 0, -0.4, 0.0);                      // boot shaft
    const foot = mesh(rbox(0.19, 0.12, 0.35, 0.05), M.boots, kn, 0, -0.455, 0.07);
    mesh(rbox(0.2, 0.035, 0.36, 0.015), M.dark, kn, 0, -0.51, 0.07);                  // sole
    mesh(rbox(0.12, 0.05, 0.1, 0.02), M.boots, kn, 0, -0.42, 0.18);
    return { hp, kn, foot };
  };
  const legL = mkLeg(1), legR = mkLeg(-1);

  const c = {
    root, pivot, model, hips, spine, head, armL, armR, legL, legR, faceParts, M, skin,
    weaponMount: new THREE.Group(), anim: [], phase: Math.random() * 6, pose: {}, deadT: 0, gliderOn: 0, spin: [],
  };
  c.weaponMount.rotation.x = Math.PI / 2; armR.hand.add(c.weaponMount);
  addExtras(c, skin, M, mesh);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return c;
}

function addExtras(c, s, M, mesh) {
  const head = c.head, spine = c.spine;
  const hideFace = () => c.faceParts.forEach((f) => (f.visible = false));
  // spherical band of the head: theta measured from the top pole (0..PI)
  const band = (mat, t0, t1, sx = 0.19, sy = 0.2, sz = 0.2, y = 0, z = 0, tilt = 0) => {
    const o = mesh(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, t0, t1 - t0), mat, head, 0, y, z); o.scale.set(sx, sy, sz); o.rotation.x = tilt; o.material.side === undefined; return o;
  };
  const eyeGlow = (y = 0.02, sp = 0.062, w = 0.034, h = 0.016) => {
    for (const sx of [1, -1]) { const e = mesh(sphereG, M.trim, head, sx * sp, y, 0.165); e.scale.set(w, h, 0.012); e.castShadow = false; e.rotation.z = -sx * 0.18; }
  };
  switch (s.extra) {
    case 'recon': {
      band(M.suit, 0, 1.22, 0.19, 0.19, 0.2, 0.03, -0.005, -0.18);
      const rim = mesh(new THREE.TorusGeometry(1, 0.07, 6, 28), M.accent, head, 0, 0.075, 0.0); rim.rotation.x = Math.PI / 2 - 0.18; rim.scale.set(0.19, 0.2, 0.19);
      mesh(rbox(0.16, 0.028, 0.06, 0.01), M.trim, head, 0, 0.125, 0.175);       // front badge
      for (const sx of [1, -1]) mesh(rbox(0.025, 0.12, 0.06, 0.01), M.accent, head, sx * 0.172, -0.05, 0.0);  // chin strap
      mesh(rbox(0.12, 0.2, 0.06, 0.02), M.accent, spine, 0, 0.5, 0.16).scale.set(1, 0.25, 1);
      break;
    }
    case 'ranger': {
      mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 24), M.accent, head, 0, 0.1, 0);
      mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.13, 20), M.accent, head, 0, 0.17, 0);
      mesh(new THREE.CylinderGeometry(0.172, 0.172, 0.04, 20), M.trim, head, 0, 0.13, 0);
      const f = mesh(new THREE.ConeGeometry(0.03, 0.2, 6), M.suit, head, 0.14, 0.2, -0.04); f.rotation.z = -0.9;
      mesh(rbox(0.1, 0.52, 0.28, 0.05), M.accent, spine, -0.23, 0.33, 0).scale.set(0.5, 1, 1);
      const bed = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.5, 12), M.suit, spine, 0, 0.62, -0.25); bed.rotation.z = Math.PI / 2;
      break;
    }
    case 'ninja': {
      band(M.suit, 0, 1.28, 0.19, 0.2, 0.2, 0.0, -0.005);                 // hood top
      band(M.suit, 1.78, Math.PI, 0.19, 0.2, 0.2, 0.0, -0.005);           // face mask below the eyes
      const hb = mesh(new THREE.TorusGeometry(1, 0.11, 6, 28), M.trim, head, 0, 0.092, 0.0); hb.rotation.x = Math.PI / 2; hb.scale.set(0.19, 0.2, 0.19);
      for (let i = 0; i < 2; i++) { const t = mesh(rbox(0.05, 0.03, 0.4, 0.01), M.trim, head, i ? 0.05 : -0.05, 0.1, -0.35); t.rotation.set(0.25, i ? 0.35 : -0.35, 0); c.anim.push({ o: t, k: 'flap', i }); }
      for (const sx of [1, -1]) { const pad = mesh(rbox(0.16, 0.05, 0.2, 0.02), M.accent, spine, sx * 0.3, 0.6, 0); mesh(rbox(0.12, 0.012, 0.15, 0.004), M.trim, pad, 0, 0.03, 0); }
      break;
    }
    case 'frost': {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2, cone = mesh(new THREE.ConeGeometry(0.035, 0.18 + (i % 2) * 0.1, 5), M.trim, head, Math.sin(a) * 0.13, 0.19, Math.cos(a) * 0.13);
        cone.rotation.set(Math.cos(a) * 0.35, 0, -Math.sin(a) * 0.35);
      }
      band(M.suit, 0, 1.05, 0.185, 0.19, 0.195, 0.02, -0.01);
      const collar = mesh(new THREE.TorusGeometry(0.17, 0.07, 8, 18), M.white, spine, 0, 0.6, 0); collar.rotation.x = Math.PI / 2;
      for (const sx of [1, -1]) { const sp = mesh(new THREE.ConeGeometry(0.06, 0.26, 5), M.trim, spine, sx * 0.34, 0.66, 0); sp.rotation.z = -sx * 0.6; }
      break;
    }
    case 'bunny': {
      band(M.suit, 0, 1.2, 0.19, 0.2, 0.2, 0.02, -0.01, -0.1);
      for (const sx of [1, -1]) {
        const ear = new THREE.Group(); ear.position.set(sx * 0.07, 0.17, -0.02); ear.rotation.set(-0.12, 0, -sx * 0.16); head.add(ear);
        const o = mesh(cap(0.06, 0.34), M.suit, ear, 0, 0.22, 0); o.scale.z = 0.55;
        const inn = mesh(cap(0.034, 0.3), M.trim, ear, 0, 0.22, 0.03); inn.scale.z = 0.4;
        c.anim.push({ o: ear, k: 'ear', i: sx });
      }
      for (const sx of [1, -1]) { const ck = mesh(sphereG, M.trim, head, sx * 0.1, -0.035, 0.145); ck.scale.set(0.028, 0.02, 0.012); ck.material = ck.material; }
      const tail = mesh(sphereG, M.white, spine, 0, 0.12, -0.3); tail.scale.setScalar(0.09);
      break;
    }
    case 'knight': {
      hideFace();
      const helm = mesh(rbox(0.37, 0.4, 0.38, 0.12), M.suit, head, 0, 0.02, -0.01);
      mesh(rbox(0.31, 0.06, 0.04, 0.015), M.dark, head, 0, 0.045, 0.185);                    // visor recess
      for (const sx of [1, -1]) { const e = mesh(rbox(0.09, 0.03, 0.03, 0.01), M.trim, head, sx * 0.07, 0.045, 0.196); e.rotation.z = sx * 0.2; }
      for (let i = 0; i < 3; i++) mesh(rbox(0.16, 0.012, 0.03, 0.004), M.dark, head, 0, -0.06 - i * 0.03, 0.19);   // mouth grille
      mesh(rbox(0.035, 0.1, 0.36, 0.01), M.accent, head, 0, 0.24, -0.01);                  // crest
      for (const sx of [1, -1]) { const h = mesh(new THREE.ConeGeometry(0.05, 0.3, 8), M.accent, head, sx * 0.17, 0.2, 0); h.rotation.z = -sx * 0.7; }
      for (const sx of [1, -1]) { const pad = mesh(sphereG, M.suit, spine, sx * 0.31, 0.58, 0); pad.scale.set(0.15, 0.11, 0.15); mesh(rbox(0.15, 0.015, 0.05, 0.005), M.trim, pad, 0, 0.8, 0.5).scale.set(2, 0.6, 1); }
      mesh(rbox(0.3, 0.3, 0.05, 0.02), M.accent, spine, 0, 0.34, 0.15);
      mesh(rbox(0.07, 0.24, 0.02, 0.01), M.trim, spine, 0, 0.34, 0.18);
      break;
    }
    case 'gold': {
      band(M.suit, 0, 1.3, 0.19, 0.19, 0.2, 0.03, -0.005, -0.12);
      mesh(rbox(0.04, 0.12, 0.34, 0.015), M.suit, head, 0, 0.21, -0.02);
      for (const sx of [1, -1]) mesh(rbox(0.13, 0.075, 0.03, 0.02), M.dark, head, sx * 0.07, 0.025, 0.172);   // shades
      mesh(rbox(0.04, 0.012, 0.03, 0.004), M.dark, head, 0, 0.03, 0.172);
      const chain = mesh(new THREE.TorusGeometry(0.16, 0.018, 6, 24), M.trim, spine, 0, 0.52, 0.04); chain.rotation.x = 1.2;
      mesh(sphereG, M.trim, spine, 0, 0.38, 0.17).scale.setScalar(0.04);
      for (const sx of [1, -1]) mesh(rbox(0.15, 0.06, 0.2, 0.02), M.suit, spine, sx * 0.31, 0.6, 0);
      break;
    }
    case 'void': {
      hideFace();
      band(M.suit, 0, 1.45, 0.2, 0.21, 0.21, 0.0, -0.02);
      mesh(sphereG, M.dark, head, 0, -0.02, 0.0).scale.set(0.172, 0.172, 0.178);                       // empty face
      band(M.suit, 1.9, Math.PI, 0.2, 0.21, 0.21, 0.0, -0.02);
      eyeGlow(0.02, 0.06, 0.036, 0.02);
      const cape = mesh(rbox(0.46, 0.7, 0.04, 0.02), M.accent, spine, 0, 0.1, -0.25); cape.rotation.x = 0.12; c.anim.push({ o: cape, k: 'cape' });
      for (let i = 0; i < 5; i++) { const sh = mesh(new THREE.OctahedronGeometry(0.06 + (i % 2) * 0.025), M.trim, c.model, 0, 0, 0); sh.castShadow = false; c.spin.push({ o: sh, a: i / 5 * Math.PI * 2, r: 0.62 + (i % 2) * 0.1, y: 0.75 + (i % 3) * 0.28 }); }
      break;
    }
  }
}

// ---------------- gliders ----------------
let gliderCache = null;
export function buildGlider(color = 0x19f0ff) {
  if (!gliderCache) {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f2f2f2' : '#ffffff'; g.fillRect(i * 32, 0, 32, 64); }
    gliderCache = new THREE.CanvasTexture(cv); gliderCache.colorSpace = THREE.SRGBColorSpace;
  }
  const grp = new THREE.Group();
  const cm = new THREE.MeshStandardMaterial({ color, map: gliderCache, roughness: 0.55, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25 });
  const HW = 2.1, HD = 1.5, BASE = 3.3, ARCH = 0.95;
  const surf = (x, z) => BASE + ARCH * (1 - (x / HW) * (x / HW)) - (z / HD) * (z / HD) * 0.18 + z * 0.12;
  const geo = new THREE.PlaneGeometry(HW * 2, HD * 2, 18, 8); geo.rotateX(-Math.PI / 2);
  const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) pa.setY(i, surf(pa.getX(i), pa.getZ(i)));
  geo.computeVertexNormals();
  const canopy = new THREE.Mesh(geo, cm); canopy.castShadow = true; grp.add(canopy);
  // pointed leading edge ribs
  const rib = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
  for (const sx of [-1, 0, 1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, HD * 2, 6), rib); r.rotation.x = Math.PI / 2; r.position.set(sx * HW * 0.98, surf(sx * HW * 0.98, 0) + 0.02, 0); if (sx === 0) r.position.x = 0; grp.add(r); }
  // lines run from points on the canopy edges down to the harness
  const pts = [];
  const hook = (sx) => new THREE.Vector3(sx * 0.22, 1.5, -0.05);
  for (const sx of [-1, 1]) for (const [fx, fz] of [[1, -0.9], [1, 0], [1, 0.9], [0.55, -0.9], [0.55, 0.9]]) {
    const x = sx * HW * fx, z = fz * HD * 0.95; pts.push(new THREE.Vector3(x, surf(x, z) - 0.02, z), hook(sx));
  }
  grp.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })));
  grp.userData.canopy = canopy;
  return grp;
}

// ---------------- animation ----------------
const POSEKEYS = ['hipsY', 'pitch', 'spineX', 'spineY', 'headX', 'lsx', 'lsz', 'lex', 'rsx', 'rsz', 'rex', 'lhx', 'lkx', 'rhx', 'rkx', 'lhz', 'rhz'];
export function animateChar(c, s, dt) {
  const T = {}; for (const k of POSEKEYS) T[k] = 0;
  const pose = c.pose; for (const k of POSEKEYS) if (pose[k] === undefined) pose[k] = 0;
  const sp = s.speed || 0;
  c.phase += dt * (3.2 + sp * 5.2) * (sp > 0.05 ? 1 : 0.0);
  c.idleT = (c.idleT || 0) + dt;
  const ph = c.phase, sw = Math.sin(ph), cw = Math.cos(ph);
  const armed = s.weapon && s.weapon !== 'consumable';
  const gun = armed && s.weapon !== 'pickaxe' && s.weapon !== 'build';
  const lean = s.lean || 0;
  let aimUp = s.aimPitch || 0;

  const mode = s.mode;
  if (mode === 'dead') {
    c.deadT = Math.min(1, c.deadT + dt * 2.2);
    T.pitch = -Math.PI / 2 * 0.98 * c.deadT; T.hipsY = -0.2;
    T.lsz = 0.6; T.rsz = 0.6; T.lhz = 0.2; T.rhz = 0.2;
  } else { c.deadT = 0; }
  if (mode === 'skydive') {
    T.pitch = 1.45 + (s.dive || 0) * 0.1; T.spineX = -0.45; T.headX = -0.7;
    T.lsx = -0.5 + Math.sin(c.idleT * 9) * 0.08; T.rsx = -0.5 + Math.cos(c.idleT * 9) * 0.08; T.lsz = -1.1; T.rsz = 1.1; T.lex = -0.5; T.rex = -0.5;
    T.lhx = 0.35 + Math.sin(c.idleT * 11) * 0.1; T.rhx = 0.35 + Math.cos(c.idleT * 11) * 0.1; T.lkx = 0.5; T.rkx = 0.5; T.lhz = -0.35; T.rhz = 0.35;
  } else if (mode === 'glide') {
    T.lsx = -2.85; T.rsx = -2.85; T.lsz = -0.2; T.rsz = 0.2; T.lex = -0.1; T.rex = -0.1; T.lhx = 0.25; T.rhx = 0.1; T.lkx = 0.5; T.rkx = 0.35; T.spineX = -0.05;
    T.pitch = 0.05 + (s.dive || 0) * 0.15;
  } else if (mode === 'bus') {
    T.hipsY = -0.45; T.lhx = -1.2; T.rhx = -1.2; T.lkx = 1.3; T.rkx = 1.3;
  } else if (mode === 'emote') {
    const t = c.idleT * 5;
    T.lsx = -2.6 + Math.sin(t) * 0.5; T.rsx = -2.6 - Math.sin(t) * 0.5; T.lsz = -0.5; T.rsz = 0.5; T.lex = -0.4; T.rex = -0.4;
    T.lhx = Math.sin(t) * 0.7; T.rhx = -Math.sin(t) * 0.7; T.lkx = Math.max(0, -Math.sin(t)) * 1.0; T.rkx = Math.max(0, Math.sin(t)) * 1.0;
    T.hipsY = -0.05 + Math.abs(Math.sin(t)) * 0.12; T.spineX = Math.sin(t * 0.5) * 0.15;
  } else if (mode !== 'dead') {
    // ground / air
    const air = !s.onGround;
    if (air) {
      T.lhx = -0.45; T.rhx = 0.35; T.lkx = 0.8; T.rkx = 0.35; T.hipsY = 0;
      T.lsx = -0.4; T.rsx = -0.4; T.lsz = -0.5; T.rsz = 0.5;
    } else if (sp > 0.05) {
      const amp = 0.55 + sp * 0.5, dirn = s.back ? -1 : 1;
      T.lhx = sw * amp * dirn; T.rhx = -sw * amp * dirn;
      T.lkx = Math.max(0, -cw * dirn) * (0.7 + sp * 0.8); T.rkx = Math.max(0, cw * dirn) * (0.7 + sp * 0.8);
      T.hipsY = -Math.abs(Math.cos(ph)) * 0.06 * (1 + sp) - 0.02;
      T.lsx = -sw * amp * 0.9; T.rsx = sw * amp * 0.9; T.lex = -0.5 - sp * 0.5; T.rex = -0.5 - sp * 0.5;
      T.spineX = 0.12 * sp + lean; T.spineY = sw * 0.12;
      if (s.strafe) { T.lhz = -0.12 * s.strafe; T.rhz = -0.12 * s.strafe; }
    } else {
      const b = Math.sin(c.idleT * 1.8);
      T.spineX = 0.02 + b * 0.015; T.lsx = b * 0.04; T.rsx = -b * 0.04; T.lsz = -0.06; T.rsz = 0.06; T.lex = -0.1; T.rex = -0.1;
    }
    if (s.crouch) { T.hipsY -= 0.34; T.lhx -= 0.9; T.rhx -= 0.9; T.lkx += 1.5; T.rkx += 1.5; T.spineX += 0.3; }
    // held item / aiming
    if (s.holding) {
      if (gun) {
        const up = aimUp * 0.9, low = s.aiming || s.firing ? 0 : 0.32;
        T.rsx = -(Math.PI / 2 - low) - up; T.rsz = 0.18; T.rex = -0.35;
        T.lsx = -(Math.PI / 2 - low) - up + 0.1; T.lsz = -0.5; T.lex = -0.55;
        T.spineY = 0; T.spineX += s.aiming ? 0.04 : 0;
        T.headX = -up * 0.5;
      } else if (s.weapon === 'pickaxe') {
        const sw2 = s.swing || 0;
        const e = sw2 > 0 ? Math.sin(sw2 * Math.PI) : 0;
        // Fortnite-style: raise overhead (wind-up, lean back), fast slam down, recover
        let arm = -1.35, el = -0.5, lean2 = 0, rz = 0.1;
        if (sw2 > 0) {
          const sm = (x) => x * x * (3 - 2 * x);
          if (sw2 < 0.3) { const k = sm(sw2 / 0.3); arm = -1.35 - k * 1.85; el = -0.5 - k * 0.7; lean2 = -0.22 * k; rz = 0.1 + 0.25 * k; }
          else if (sw2 < 0.45) { const k = (sw2 - 0.3) / 0.15; arm = -3.2 + k * 2.25; el = -1.2 + k * 0.7; lean2 = -0.22 + 0.62 * k; rz = 0.35 - 0.25 * k; }
          else { const k = sm((sw2 - 0.45) / 0.55); arm = -0.95 - k * 0.4; el = -0.5; lean2 = 0.4 * (1 - k); rz = 0.1; }
        }
        T.rsx = arm; T.rex = el; T.rsz = rz; T.lsx = sw2 > 0 ? -0.6 : (!air && sp < 0.05 ? -0.2 : T.lsx); T.lsz = sw2 > 0 ? -0.3 : T.lsz;
        T.spineX += lean2; if (sw2 > 0) T.headX = 0.1;
      } else if (s.weapon === 'build') {
        const e = s.swing ? Math.sin(s.swing * Math.PI) : 0;
        T.rsx = -1.0 - e * 0.9; T.lsx = -0.7 - e * 0.5; T.rex = -0.9; T.lex = -0.9; T.rsz = 0.2; T.lsz = -0.2;
      } else if (s.weapon === 'consumable') {
        const u = s.using || 0, b = Math.sin(u * Math.PI * 7) * (u > 0 ? 0.12 : 0);
        T.rsx = -1.3 - u * 0.7 + b; T.lsx = -1.1 - u * 0.5 - b; T.rex = -1.5 - u * 0.4; T.lex = -1.4 - u * 0.4; T.rsz = 0.3; T.lsz = -0.3;
        T.headX = 0.05 - (u > 0 ? 0.28 * Math.sin(Math.min(1, u * 3) * Math.PI * 0.5) : 0); T.spineX += u * 0.05;
      }
    }
    // opening a chest: crouch, reach, then heave the lid up
    if ((s.interact || 0) > 0 && mode === 'ground') {
      const p = s.interact, reach = Math.min(1, p / 0.35), heave = p > 0.55 ? (p - 0.55) / 0.45 : 0;
      T.hipsY -= 0.22 * reach; T.lhx -= 0.7 * reach; T.rhx -= 0.7 * reach; T.lkx += 1.2 * reach; T.rkx += 1.2 * reach;
      T.spineX += 0.55 * reach - 0.25 * heave; T.headX = -0.3 * reach;
      T.lsx = -1.1 - 0.5 * reach + heave * 0.9; T.rsx = T.lsx; T.lsz = -0.18; T.rsz = 0.18; T.lex = -0.5 + heave * 0.6; T.rex = T.lex;
    } else if ((s.grab || 0) > 0 && mode === 'ground') {
      const g = Math.sin(s.grab * Math.PI);
      T.spineX += 0.35 * g; T.hipsY -= 0.1 * g; T.rsx = -0.9 * g - 0.2; T.rex = -0.3; T.lhx -= 0.3 * g; T.lkx += 0.5 * g;
    }
  }
  const k = 1 - Math.exp(-(mode === 'dead' ? 9 : 17) * dt);
  for (const key of POSEKEYS) pose[key] += (T[key] - pose[key]) * k;
  const p = pose;
  c.pivot.rotation.x = p.pitch;
  c.pivot.position.y = 1.0 + (mode === 'dead' ? -0.7 * c.deadT : 0);
  c.hips.position.y = 0.95 + p.hipsY;
  c.spine.rotation.set(p.spineX, p.spineY, 0);
  c.head.rotation.x = p.headX;
  c.armL.sh.rotation.set(p.lsx, 0, p.lsz); c.armR.sh.rotation.set(p.rsx, 0, p.rsz);
  c.armL.el.rotation.x = p.lex; c.armR.el.rotation.x = p.rex;
  c.legL.hp.rotation.set(p.lhx, 0, p.lhz); c.legR.hp.rotation.set(p.rhx, 0, p.rhz);
  c.legL.kn.rotation.x = p.lkx; c.legR.kn.rotation.x = p.rkx;
  // misc extras
  const t = c.idleT;
  for (const a of c.anim) {
    if (a.k === 'flap') a.o.rotation.x = 0.25 + Math.sin(t * 7 + a.i * 2) * 0.12 + sp * 0.5;
    else if (a.k === 'ear') a.o.rotation.x = -0.12 - sp * 0.35 + Math.sin(t * 2 + a.i) * 0.05;
    else if (a.k === 'cape') a.o.rotation.x = 0.12 + sp * 0.5 + Math.sin(t * 3) * 0.04;
  }
  for (const s2 of c.spin) {
    const a = s2.a + t * 1.4; s2.o.position.set(Math.sin(a) * s2.r, s2.y + Math.sin(t * 2 + s2.a) * 0.06, Math.cos(a) * s2.r); s2.o.rotation.y = t * 2; s2.o.rotation.x = t;
  }
  // glider
  const want = mode === 'glide' ? 1 : 0;
  c.gliderOn = damp(c.gliderOn, want, 7, dt);
  if (c.glider) {
    c.glider.visible = c.gliderOn > 0.02;
    c.glider.scale.setScalar(Math.max(0.01, c.gliderOn));
    c.glider.position.y = 1.35;
    c.glider.rotation.z = (s.bank || 0) * 0.35;
  }
}
