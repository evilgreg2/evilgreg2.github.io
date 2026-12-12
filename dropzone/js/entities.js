// Fighters (the player and bots): movement states, inventory, combat, and bot AI.
import * as THREE from 'three';
import { moveBody, groundAt, lineClear, raycastStatic, trees as treeHash } from './physics.js';
import { buildCharacter, animateChar, buildGlider, SKINS } from './character.js';
import { WEAPONS, weaponStats, weaponModel, consumableModel, CONSUMABLES, AMMO } from './weapons.js';
import { heightAt, POIS, MAP_R, WATER_Y } from './terrain.js';
import { clamp, angDiff, damp, rr, pick, lerp } from './util.js';

let NEXT_ID = 1;
const V3 = THREE.Vector3;
const modelCache = new Map();
function heldModel(it) {
  const key = it.kind + it.id + (it.rarity || '');
  let m = modelCache.get(key);
  if (!m) { m = it.kind === 'weapon' ? weaponModel(it.id, it.rarity) : consumableModel(it.id); modelCache.set(key, m); }
  const c = m.clone(); c.userData.muzzle = m.userData.muzzle; return c;
}

export class Fighter {
  constructor(game, name, skin, isPlayer = false) {
    this.g = game; this.id = NEXT_ID++; this.name = name; this.skin = skin; this.isPlayer = isPlayer;
    this.char = buildCharacter(skin);
    this.char.glider = buildGlider(skin.trim); this.char.root.add(this.char.glider); this.char.glider.visible = false;
    game.scene.add(this.char.root);
    this.pos = new V3(); this.vel = new V3(); this.r = 0.42; this.h = 1.8; this.onGround = false; this.inWater = false;
    this.yaw = 0; this.pitch = 0; this.bodyYaw = 0; this.crouch = false;
    this.intent = { mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, sprint: false, crouch: false, fire: false, use: false, emote: false };
    this.heldKey = ''; this.muzzleObj = null; this.deadTimer = 0; this.stateT = 0; this.emoteT = 0;
    this.resetStats();
  }
  resetStats() {
    this.health = 100; this.shield = 0; this.alive = true; this.state = 'lobby'; this.kills = 0;
    this.inv = [{ kind: 'weapon', id: 'pickaxe', rarity: 'common' }, null, null, null, null, null]; this.sel = 0;
    this.ammo = { light: 0, medium: 0, shells: 0, heavy: 0, rockets: 0 };
    this.mats = { wood: this.isPlayer ? 150 : 100, stone: this.isPlayer ? 60 : 40, metal: this.isPlayer ? 30 : 0 }; this.buildMat = 'wood';
    this.cool = 0; this.reloadT = 0; this.reloading = null; this.swingT = 0; this.swingHit = false; this.useT = 0; this.useMax = 0; this.interactT = 0; this.interactMax = 0.8; this.pending = null; this.grabT = 0; this.canMantle = true; this.climbing = false; this.lastShot = -9; this.hurtT = 0;
    this.deadTimer = 0; this.char.deadT = 0; this.vel.set(0, 0, 0); this.char.root.visible = true; this.heldKey = ''; this.dropAt = null; this.recoil = 0;
  }
  held() { return this.inv[this.sel]; }
  eye(out = new V3()) { return out.set(this.pos.x, this.pos.y + (this.crouch ? 1.2 : 1.55), this.pos.z); }
  gunStats() { const it = this.held(); return it && it.kind === 'weapon' && it.id !== 'pickaxe' ? weaponStats(it) : null; }
  hasGun() { return this.inv.some((it) => it && it.kind === 'weapon' && it.id !== 'pickaxe'); }
  select(i) {
    if (i < 0 || i >= this.inv.length || i === this.sel) return;
    this.sel = i; this.reloadT = 0; this.reloading = null; this.useT = 0;
  }
  selectBest(dist = 30, needAmmo = true) {
    let bi = -1, bs = -1;
    this.inv.forEach((it, i) => {
      if (!it || it.kind !== 'weapon' || it.id === 'pickaxe') return;
      const w = WEAPONS[it.id]; if (needAmmo && it.mag <= 0 && this.ammo[w.ammo] <= 0) return;
      let s = 10 + ['common', 'uncommon', 'rare', 'epic', 'legendary'].indexOf(it.rarity);
      if (w.rocket) s -= 6; if (it.id === 'shotgun') s += dist < 14 ? 12 : -8; if (it.id === 'sniper') s += dist > 70 ? 12 : -9; if (it.id === 'smg') s += dist < 25 ? 6 : 0; if (it.id === 'ar') s += 5;
      if (s > bs) { bs = s; bi = i; }
    });
    if (bi >= 0) this.select(bi); return bi >= 0;
  }
  findConsumable(pred) { return this.inv.findIndex((it) => it && it.kind === 'consumable' && pred(CONSUMABLES[it.id])); }

  // ---- inventory ----
  pickup(item) {
    if (item.kind === 'ammo') { this.ammo[item.id] = Math.min(999, this.ammo[item.id] + item.count); return { ok: true }; }
    if (item.kind === 'consumable') {
      const c = CONSUMABLES[item.id];
      const i = this.inv.findIndex((x) => x && x.kind === 'consumable' && x.id === item.id && x.count < c.stack);
      if (i >= 0) { const add = Math.min(c.stack - this.inv[i].count, item.count); this.inv[i].count += add; return { ok: true, rest: item.count - add > 0 ? { ...item, count: item.count - add } : null }; }
      const e = this.inv.findIndex((x, k) => k > 0 && !x); if (e >= 0) { this.inv[e] = { ...item }; return { ok: true }; }
      return { ok: false };
    }
    const e = this.inv.findIndex((x, k) => k > 0 && !x);
    if (e >= 0) { this.inv[e] = { ...item }; this.ammo[WEAPONS[item.id].ammo] = Math.min(999, this.ammo[WEAPONS[item.id].ammo] + WEAPONS[item.id].mag * 2); if (this.isPlayer && this.sel === 0) this.select(e); return { ok: true }; }
    let s = this.sel; if (s === 0 || !this.inv[s]) s = this.inv.findIndex((x, k) => k > 0 && x && x.kind === 'weapon'); if (s < 1) s = 1;
    const old = this.inv[s]; this.inv[s] = { ...item }; this.ammo[WEAPONS[item.id].ammo] = Math.min(999, this.ammo[WEAPONS[item.id].ammo] + WEAPONS[item.id].mag);
    this.sel = s; this.heldKey = ''; return { ok: true, swapped: old };
  }
  reload() {
    const it = this.held(), st = this.gunStats(); if (!st || this.reloadT > 0 || it.mag >= st.mag || this.ammo[st.ammo] <= 0) return;
    this.reloadT = st.reload; this.reloading = it;
  }
  fire(aim) {
    const it = this.held(); if (!it || it.kind !== 'weapon') return;
    if (it.id === 'pickaxe') { if (this.swingT <= 0) { this.swingT = 0.001; this.swingHit = false; } return; }
    const st = weaponStats(it);
    if (this.cool > 0 || this.reloadT > 0) return;
    if (it.mag <= 0) { this.reload(); return; }
    it.mag--; this.cool = 1 / st.rate; this.lastShot = this.g.time; this.recoil = Math.min(1, this.recoil + 0.25);
    this.g.shoot(this, it, st, aim);
    if (it.mag <= 0 && !this.isPlayer) this.reload();
  }
  useConsumable(dt) {
    const it = this.held(); if (!it || it.kind !== 'consumable') return false;
    const c = CONSUMABLES[it.id];
    if ((c.heal && this.health >= c.hpMax) && !c.shield) return false;
    if (c.shield && !c.heal && this.shield >= c.shMax) return false;
    if (this.useT <= 0) { this.useT = c.use; this.useMax = c.use; }
    return true;
  }
  beginOpen(c) {
    if (c.opened || this.interactT > 0 || this.state !== 'ground') return;
    this.interactT = this.interactMax = 0.85; this.pending = c; this.useT = 0; this.swingT = 0;
    const dx = c.x - this.pos.x, dz = c.z - this.pos.z; if (!this.isPlayer) this.yaw = Math.atan2(dx, dz);
  }
  finishUse() {
    const it = this.held(), c = CONSUMABLES[it.id];
    if (c.heal) this.health = Math.min(c.hpMax, this.health + c.heal);
    if (c.shield) this.shield = Math.min(c.shMax, this.shield + c.shield);
    it.count--; if (it.count <= 0) { this.inv[this.sel] = null; this.sel = 0; }
    this.g.fx.ring(this.pos.x, this.pos.y, this.pos.z, 1.6, c.shield ? 0x4aa8ff : 0x66ff99, 0.5);
    for (let i = 0; i < 14; i++) this.g.fx.add.emit(this.pos.x + rr(-0.5, 0.5), this.pos.y + rr(0, 1.8), this.pos.z + rr(-0.5, 0.5), 0, rr(1, 2.5), 0, 0.8, 0.22, 0.05, c.shield ? 0.4 : 0.6, c.shield ? 1.4 : 2.4, c.shield ? 3 : 1.2, 1);
  }

  // ---- damage ----
  damage(amount, attacker, head = false, wname = 'Weapon') {
    if (!this.alive || this.state === 'bus' || this.state === 'lobby') return;
    let rem = amount;
    if (this.shield > 0) { const s = Math.min(this.shield, rem); this.shield -= s; rem -= s; }
    this.health -= rem; this.hurtT = 0.3; this.useT = 0; if (this.interactT > 0) { this.interactT = 0; if (this.pending && this.pending.setCrack) this.pending.setCrack(0); this.pending = null; }
    this.g.onDamage(this, attacker, amount, head);
    if (this.brain && attacker && attacker !== this) this.brain.provoked(attacker);
    if (this.health <= 0) { this.health = 0; this.die(attacker, wname); }
  }
  die(attacker, wname) {
    this.alive = false; this.state = 'dead'; this.deadTimer = 0; this.vel.set(this.vel.x * 0.3, 0, this.vel.z * 0.3);
    this.g.onDeath(this, attacker, wname);
  }

  // ---- per-frame ----
  update(dt) {
    const I = this.intent;
    this.cool -= dt; this.hurtT -= dt; if (this.grabT > 0) this.grabT -= dt; this.recoil = Math.max(0, this.recoil - dt * 3); this.stateT += dt;
    if (!this.alive) { this.deadTimer += dt; this.vel.x *= 0.9; this.vel.z *= 0.9; if (this.state === 'dead') moveBody(this, dt, true); this.syncModel(dt); return; }
    if (this.state === 'bus' || this.state === 'lobby') { this.syncModel(dt); return; }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0 && this.reloading) { const it = this.reloading, st = weaponStats(it); if (this.held() === it) { const need = st.mag - it.mag, take = Math.min(need, this.ammo[st.ammo]); it.mag += take; this.ammo[st.ammo] -= take; } this.reloading = null; } }
    if (this.useT > 0) { this.useT -= dt; if (this.useT <= 0) this.finishUse(); }
    if (this.interactT > 0) { this.interactT -= dt; const pr = 1 - Math.max(0, this.interactT) / this.interactMax; if (this.pending && this.pending.setCrack) this.pending.setCrack(pr); if (this.interactT <= 0) { const c = this.pending; this.pending = null; if (c) { c.setCrack && c.setCrack(0); this.g.openChest(c, this); } } }
    if (this.swingT > 0) { this.swingT += dt / 0.55; if (!this.swingHit && this.swingT > 0.42) { this.swingHit = true; this.g.pickaxeHit(this); } if (this.swingT >= 1) this.swingT = 0; }
    this.yaw = I.yaw; this.pitch = I.pitch;
    if (this.state === 'freefall' || this.state === 'glide') this.stepAir(dt, I);
    else this.stepGround(dt, I);
    // keep on the playable plane
    this.syncModel(dt);
  }
  stepAir(dt, I) {
    const f = new V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), r = new V3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const agl = this.pos.y - groundAt(this.pos.x, this.pos.z, this.pos.y + 5, 0.3).g;
    if (this.state === 'freefall') {
      const wish = f.clone().multiplyScalar(I.mz).addScaledVector(r, I.mx); if (wish.lengthSq() > 1) wish.normalize();
      const dive = this.pitch < -0.45; const sp = dive ? 40 : 27;
      const k = Math.min(1, dt * 3.4);
      this.vel.x += (wish.x * sp - this.vel.x) * k; this.vel.z += (wish.z * sp - this.vel.z) * k;
      const target = dive ? -38 : -21; this.vel.y += (target - this.vel.y) * Math.min(1, dt * 1.2);
      if (this.stateT > 0.6 && (I.jump || agl < 105)) { this.state = 'glide'; this.stateT = 0; if (this.isPlayer) this.g.ui.toast('Glider deployed'); }
    } else {
      const dive = Math.max(0, -this.pitch);
      const sp = 17 + dive * 9;
      // free steering: forward/back and strafe both respond directly; hands off = gentle forward drift
      const fw = I.mz > 0.1 ? I.mz : I.mz < -0.1 ? I.mz * 0.45 : 0.3;
      const wish = f.clone().multiplyScalar(fw).addScaledVector(r, I.mx * 0.85); if (wish.lengthSq() > 1) wish.normalize();
      const k = Math.min(1, dt * 5);
      this.vel.x += (wish.x * sp - this.vel.x) * k; this.vel.z += (wish.z * sp - this.vel.z) * k;
      this.vel.y += ((-4.6 - dive * 8 + (I.mz < -0.1 ? 2.2 : 0)) - this.vel.y) * Math.min(1, dt * 2.5);
    }
    this.skyTrail(dt);
    this.onGround = false; moveBody(this, dt, false);
    if (this.onGround) { this.state = 'ground'; this.stateT = 0; this.vel.y = 0; if (this.isPlayer) this.g.fx.shake = Math.max(this.g.fx.shake, 0.12); }
    this.pos.x = clamp(this.pos.x, -900, 900); this.pos.z = clamp(this.pos.z, -900, 900);
  }
  skyTrail(dt) {
    const g = this.g, fx = g.fx, pl = g.player; if (!fx || !pl) return;
    if (!this.isPlayer && (Math.abs(pl.pos.x - this.pos.x) + Math.abs(pl.pos.z - this.pos.z) > 260)) return;
    this.trailAcc = (this.trailAcc || 0) + dt; const step = this.isPlayer ? 0.018 : 0.05; if (this.trailAcc < step) return; this.trailAcc = 0;
    const gl = this.state === 'glide', y = this.pos.y + (gl ? 1.0 : 0.5), sp = Math.hypot(this.vel.x, this.vel.y, this.vel.z);
    const c = this.skinTrail || [0.55, 0.85, 1.0];
    const ox = Math.cos(this.yaw) * 0.28, oz = -Math.sin(this.yaw) * 0.28;
    for (const sgn of gl ? [0] : [-1, 1]) {
      const x = this.pos.x + ox * sgn, z = this.pos.z + oz * sgn;
      fx.add.emit(x, y, z, -this.vel.x * 0.04, 0.3, -this.vel.z * 0.04, gl ? 0.7 : 1.1, gl ? 0.18 : 0.3, 0.02, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6, 0.9, 0, 0.8);
      fx.smoke.emit(x, y, z, rr(-0.3, 0.3), rr(-0.1, 0.4), rr(-0.3, 0.3), gl ? 1.0 : 1.6, 0.35, 1.5 + sp * 0.02, 0.95, 0.97, 1.0, gl ? 0.18 : 0.3, 0, 1.2);
    }
  }
  stepGround(dt, I) {
    this.crouch = I.crouch && this.onGround;
    const using = this.useT > 0;
    let speed = this.interactT > 0 ? 0 : this.crouch ? 3.0 : I.sprint && I.mz > 0 && !this.g.isAiming(this) ? 8.4 : 6.0;
    if (this.inWater) speed *= 0.6; if (using || this.reloadT > 0) speed *= 0.7; if (this.g.isAiming(this)) speed *= 0.7;
    const f = new V3(Math.sin(this.yaw), 0, Math.cos(this.yaw)), r = new V3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const wish = f.multiplyScalar(I.mz).addScaledVector(r, I.mx); if (wish.lengthSq() > 1) wish.normalize();
    const acc = this.onGround ? 14 : 7;
    this.vel.x += (wish.x * speed - this.vel.x) * Math.min(1, dt * acc); this.vel.z += (wish.z * speed - this.vel.z) * Math.min(1, dt * acc);
    // jump with coyote time + input buffer so ledges and doorways are forgiving
    this.coyote = this.onGround ? 0.12 : (this.coyote || 0) - dt; this.jumpBuf = I.jump ? 0.14 : (this.jumpBuf || 0) - dt;
    if (this.jumpBuf > 0 && this.coyote > 0 && !this.crouch && !(this.interactT > 0) && this.vel.y <= 1.5) { this.vel.y = 9.2; this.onGround = false; this.coyote = 0; this.jumpBuf = 0; this.climbing = false; }
    moveBody(this, dt, true);
    this.sprinting = speed > 8;
  }
  syncModel(dt) {
    const c = this.char, I = this.intent, I2 = I;
    c.root.position.copy(this.pos);
    const hsp = Math.hypot(this.vel.x, this.vel.z);
    // facing
    const aiming = this.g.isAiming(this) || this.g.time - this.lastShot < 2.5 || this.swingT > 0 || this.useT > 0 || this.interactT > 0 || this.isPlayer && this.g.buildMode;
    let target = this.bodyYaw;
    if (this.state === 'freefall' || this.state === 'glide' || this.state === 'bus') target = this.yaw;
    else if (!this.isPlayer || aiming) target = this.yaw; else if (hsp > 0.5) target = Math.atan2(this.vel.x, this.vel.z);
    if (this.state === 'dead') target = this.bodyYaw;
    this.bodyYaw += angDiff(this.bodyYaw, target) * Math.min(1, dt * 12);
    c.root.rotation.y = this.bodyYaw;
    c.weaponMount.visible = this.state === 'ground' || this.state === 'dead';
    // item model
    const it = this.alive ? this.held() : null; const key = it ? it.kind + it.id + (it.rarity || '') : '';
    if (key !== this.heldKey) {
      this.heldKey = key; while (c.weaponMount.children.length) c.weaponMount.remove(c.weaponMount.children[0]);
      if (it && it.id === 'pickaxe') { const m = heldModel(it); m.rotation.z = Math.PI / 2; m.position.set(0, 0, -0.1); c.weaponMount.add(m); this.muzzleObj = m; c.weaponMount.position.set(0, -0.03, 0.02); c.weaponMount.rotation.set(0.8, 0, 0); }
      else if (it && !(it.kind === 'consumable')) { const m = heldModel(it); c.weaponMount.add(m); this.muzzleObj = m; c.weaponMount.position.set(0, -0.02, 0.0); c.weaponMount.rotation.set(Math.PI / 2, 0, 0); }
      else if (it) { const m = heldModel(it); m.scale.setScalar(1.3); c.weaponMount.add(m); this.muzzleObj = null; c.weaponMount.rotation.set(0, 0, 0); c.weaponMount.position.set(0, -0.05, 0.1); }
    }
    const lv = Math.sin(this.bodyYaw) * this.vel.x + Math.cos(this.bodyYaw) * this.vel.z, ls = -Math.cos(this.bodyYaw) * this.vel.x + Math.sin(this.bodyYaw) * this.vel.z;
    let mode = 'ground';
    if (this.state === 'dead') mode = 'dead'; else if (this.state === 'freefall') mode = 'skydive'; else if (this.state === 'glide') mode = 'glide'; else if (this.state === 'bus') mode = 'bus';
    else if (this.emoteT > 0 && hsp < 0.5) mode = 'emote';
    const wtype = it ? (it.kind === 'weapon' ? it.id : 'consumable') : null;
    const swing = this.swingT > 0 ? this.swingT : (this.g.buildSwing && this.isPlayer ? this.g.buildSwing : 0);
    animateChar(c, {
      mode, speed: Math.min(1.3, hsp / 6.5), back: lv < -0.5, strafe: Math.abs(ls) > Math.abs(lv) ? Math.sign(ls) : 0, onGround: this.onGround || this.state !== 'ground', crouch: this.crouch,
      holding: !!it && this.state === 'ground', weapon: this.isPlayer && this.g.buildMode ? 'build' : wtype, aimPitch: this.pitch, aiming: this.g.isAiming(this), firing: this.g.time - this.lastShot < 0.4,
      swing, interact: this.interactT > 0 ? 1 - this.interactT / this.interactMax : 0, using: this.useT > 0 && this.useMax ? 1 - this.useT / this.useMax : 0, grab: this.grabT > 0 ? 1 - this.grabT / 0.3 : 0, dive: this.pitch < -0.5 ? 1 : 0, bank: clamp(angDiff(this.bodyYaw, this.yaw) * -2, -1, 1) * 0 + (this.state === 'glide' ? clamp(ls * -0.05, -1, 1) : 0),
    }, dt);
    if (this.emoteT > 0) this.emoteT -= dt;
    c.root.visible = this.state !== 'bus' && this.state !== 'lobby' && (this.alive || this.deadTimer < 8);
    if (this.isPlayer && this.g.firstFade) c.root.visible = c.root.visible;
  }
  muzzleWorld(out = new V3()) {
    if (this.muzzleObj && this.muzzleObj.userData.muzzle) { this.char.root.updateMatrixWorld(true); return this.muzzleObj.localToWorld(out.copy(this.muzzleObj.userData.muzzle)); }
    return out.set(this.pos.x, this.pos.y + 1.4, this.pos.z);
  }
}

// =================================================================== BOT AI
// Bots behave in a loop that mirrors real play: land -> find a gun (chests/loot) -> farm materials -> heal -> rotate with the storm,
// fight when armed, build cover when hurt, and run from fights when unarmed.
export class BotBrain {
  constructor(f, g) {
    this.f = f; this.g = g; this.tThink = Math.random() * 0.4; this.target = null; this.seen = false; this.lastSeen = -9; this.loot = null; this.goal = null; this.goalT = 0;
    this.stuckT = 0; this.lastP = new V3(); this.chkT = 0; this.sideT = 0; this.sideDir = 1; this.strafe = 1; this.strafeT = 0; this.react = 0;
    this.skill = rr(0.3, 0.9); this.err = { y: 0, p: 0 }; this.dropTarget = null; this.jumpAt = 0; this.healT = 0;
    this.res = null; this.resT = 0; this.farmT = 0; this.hdgT = 0; this.hdg = 0; this.wallSide = 1; this.breakT = 0; this.bad = new Set(); this.badT = 0; this.buildCd = 0; this.panic = 0; this.fleeDir = 0; this.lootFail = 0; this.aggr = rr(0.4, 1);
  }
  provoked(att) { if (!this.target || !this.seen) { const d = att.pos.distanceTo(this.f.pos); if (d < 120 && att.alive) { this.target = att; this.react = 0.4 + (1 - this.skill) * 0.5; this.seen = true; this.lastSeen = this.g.time; } } }
  sense() {
    const f = this.f, g = this.g, eye = f.eye(), range = 80;
    let best = null, bd = 1e9; const tp = new V3();
    for (const o of g.fighters) {
      if (o === f || !o.alive || o.state === 'bus' || o.state === 'lobby') continue;
      const d = o.pos.distanceTo(f.pos); if (d > range || d > bd) continue;
      tp.set(o.pos.x, o.pos.y + 1.2, o.pos.z); if (!lineClear(eye.x, eye.y, eye.z, tp.x, tp.y, tp.z)) continue; best = o; bd = d;
    }
    if (best) { if (!this.seen || best !== this.target) this.react = 0.3 + (1 - this.skill) * 0.7; this.target = best; this.seen = true; this.lastSeen = g.time; }
    else { this.seen = false; if (this.target && g.time - this.lastSeen > 5) this.target = null; }
    const needGun = !f.hasGun() || !this.hasAmmo(), ammoLow = f.hasGun() && Object.values(f.ammo).every((a) => a < 24);
    const hurt = f.health < 70 && f.findConsumable((c) => c.heal) < 0, noShield = f.shield < 25 && f.findConsumable((c) => c.shield) < 0;
    const nl = g.findLootFor(f, needGun ? 260 : 80, { needGun, ammoLow, hurt, noShield, bad: this.bad });
    if (nl && this.loot && nl.li && this.loot.li === nl.li) { /* same */ } else if (nl && nl.chest && this.loot && this.loot.chest === nl.chest) { /* same */ }
    this.loot = nl;
  }
  hasAmmo() { const f = this.f; return f.inv.some((it) => it && it.kind === 'weapon' && it.id !== 'pickaxe' && (it.mag > 0 || f.ammo[WEAPONS[it.id].ammo] > 0)); }
  rayBlocked(y, dist = 3.2) {
    const f = this.f;
    for (const h of [0.9, 1.6]) {
      const r = raycastStatic(f.pos.x, f.pos.y + h, f.pos.z, Math.sin(y), 0, Math.cos(y), dist, true);
      if (r && !(r.obj && r.obj.ramp) && r.kind === 'box') return r.obj;
    }
    return null;
  }
  pickHeading(want) {
    const offs = this.wallSide > 0 ? [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.4] : [0, -0.5, 0.5, -1.0, 1.0, -1.6, 1.6, 2.4];
    for (const o of offs) if (!this.rayBlocked(want + o)) { if (o !== 0) this.wallSide = Math.sign(o) || 1; return want + o; }
    return want + Math.PI;
  }
  steer(I, dt, x, z, sprint, turn = 7) {
    const f = this.f, want = Math.atan2(x - f.pos.x, z - f.pos.z);
    this.hdgT -= dt; if (this.hdgT <= 0 || this.hdgWant === undefined || Math.abs(angDiff(this.hdgWant, want)) > 0.6) { this.hdgT = 0.18; this.hdgWant = want; this.hdg = this.pickHeading(want); }
    I.yaw = f.yaw + clamp(angDiff(f.yaw, this.hdg), -turn * dt, turn * dt); I.mz = 1; I.sprint = sprint;
    const ax = f.pos.x + Math.sin(I.yaw) * 4, az = f.pos.z + Math.cos(I.yaw) * 4;
    if (heightAt(ax, az) < WATER_Y - 0.5 && heightAt(f.pos.x, f.pos.z) > WATER_Y) { I.yaw += 1.6 * this.sideDir; }
  }
  findResource() {
    const f = this.f; let best = null, bd = 1e9; const R = 70;
    treeHash.query(f.pos.x - R, f.pos.z - R, f.pos.x + R, f.pos.z + R, (o) => {
      if (!o.alive) return; if (o.kind === 'tree' && o.r > 1.6) return;
      const dx = o.x - f.pos.x, dz = o.z - f.pos.z, d = dx * dx + dz * dz; if (Math.abs(o.y0 - f.pos.y) > 12) return;
      const sc = d * (o.kind === 'rock' ? 0.7 : 1); if (sc < bd) { bd = sc; best = o; }
    });
    return best;
  }
  bestMat() { const m = this.f.mats; return m.metal >= 10 ? 'metal' : m.stone >= 10 ? 'stone' : m.wood >= 10 ? 'wood' : null; }
  placeWall(I) {
    const f = this.f, g = this.g, mat = this.bestMat(); if (!mat) return false;
    f.buildMat = mat; return !!g.build.place(f, 'wall');
  }
  think(dt) {
    const f = this.f, g = this.g, I = f.intent, now = g.time;
    I.mx = 0; I.mz = 0; I.jump = false; I.sprint = false; I.crouch = false; I.fire = false; I.use = false;
    if (f.state === 'freefall' || f.state === 'glide') {
      const t = this.dropTarget || { x: 0, z: 0 }, dd = Math.hypot(t.x - f.pos.x, t.z - f.pos.z), want = Math.atan2(t.x - f.pos.x, t.z - f.pos.z);
      I.yaw = want; I.mz = 1; I.pitch = f.state === 'freefall' ? (dd > 150 ? -0.8 : 0.2) : (dd > 30 ? -0.5 : 0.3); I.jump = f.state === 'freefall' && f.pos.y < 150 + rr(-10, 10);
      return;
    }
    if (f.state !== 'ground') return;
    this.tThink -= dt; if (this.tThink <= 0) { this.tThink = 0.3 + Math.random() * 0.12; this.sense(); }
    if (this.target && (!this.target.alive || this.target.state === 'bus')) { this.target = null; this.seen = false; }
    this.buildCd -= dt; this.chkT -= dt;
    if (this.f.interactT > 0) { const I0 = this.f.intent; I0.mx = 0; I0.mz = 0; I0.jump = false; I0.fire = false; return; }
    if (this.chkT <= 0) { this.chkT = 0.4; const moved = f.pos.distanceTo(this.lastP); this.lastP.copy(f.pos); if (moved < 0.35 && f.intent.mz !== 0 && !f.useT && !this.farming) this.stuckT += 0.4; else this.stuckT = Math.max(0, this.stuckT - 0.4); if (this.stuckT > 0.35 && this.sideT <= 0) { this.sideT = 0.9; this.sideDir = Math.random() < 0.5 ? -1 : 1; } if (this.stuckT > 1.2 && this.breakT <= 0 && this.rayBlocked(f.yaw, 2.6)) this.breakT = 2.2; if (this.stuckT > 3.2) { if (this.loot) this.bad.add(this.loot.chest || this.loot.li); this.goal = null; this.loot = null; this.res = null; this.stuckT = 0; this.breakT = 0; } }
    // watchdog: orbiting a goal / loot it cannot reach -> blacklist it and pick somewhere new
    this.histT = (this.histT || 0) - dt; if (this.histT <= 0) {
      this.histT = 1; const h = this.hist || (this.hist = []); h.push(f.pos.x, f.pos.z); if (h.length > 16) h.splice(0, 2);
      const busy = this.farming || f.useT > 0 || f.interactT > 0 || (this.target && this.seen);
      if (h.length >= 16 && !busy && Math.hypot(h[14] - h[0], h[15] - h[1]) < 7) {
        let far = 0; for (let i = 0; i < 16; i += 2) far = Math.max(far, Math.hypot(h[i] - h[14], h[i + 1] - h[15]));
        if (far < 12) {
          if (this.loot) { if (this.loot.li) this.bad.add(this.loot.li); if (this.loot.chest) this.bad.add(this.loot.chest); this.loot = null; }
          this.res = null; this.resBlocked = true; setTimeout(() => (this.resBlocked = false), 8000);
          const a = Math.random() * 6.28, d = rr(60, 160); this.goal = { x: clamp(f.pos.x + Math.cos(a) * d, -700, 700), z: clamp(f.pos.z + Math.sin(a) * d, -700, 700) }; this.goalT = rr(8, 14);
          this.sideT = 1.5; this.sideDir = Math.random() < 0.5 ? -1 : 1; h.length = 0; this.tThink = 1.0;
        }
      }
    }
    if (this.loot) { this.lootAge = (this.lootAge || 0) + dt; if (this.lootAge > 14) { if (this.loot.li) this.bad.add(this.loot.li); if (this.loot.chest) this.bad.add(this.loot.chest); this.loot = null; this.lootAge = 0; } } else this.lootAge = 0;
    this.badT -= dt; if (this.badT <= 0) { this.badT = 70; this.bad.clear(); }
    const storm = g.storm, outside = storm.active && storm.dist(f.pos.x, f.pos.z) > 0;
    const hasGun = f.hasGun() && this.hasAmmo(), eye = f.eye();
    if (this.breakT > 0 && !(this.target && this.seen && hasGun)) {   // smash through a wall that is in the way
      this.breakT -= dt; f.select(0); this.farmUntil = now + 1; I.pitch = 0; I.fire = true; I.mz = 0.2; this.stuckT = Math.max(this.stuckT, 1.3);
      if (this.loot) I.yaw = f.yaw + clamp(angDiff(f.yaw, Math.atan2(this.loot.x - f.pos.x, this.loot.z - f.pos.z)), -6 * dt, 6 * dt);
      return;
    }
    this.farming = false;
    const stuckMove = () => { if (this.sideT > 0) { this.sideT -= dt; I.mx = this.sideDir; I.jump = Math.random() < 0.06 || (f.onGround && this.sideT > 0.5); } };
    // ---------------- threat handling ----------------
    if (this.target && this.seen) {
      const tg = this.target, d = f.pos.distanceTo(tg.pos);
      const lowHp = f.health + f.shield < 45;
      if (hasGun && d < 95 && !(outside && d > 30)) {
        // ---- fight ----
        f.selectBest(d); const st = f.gunStats();
        // panic: build cover and heal when low
        if (lowHp && this.bestMat() && this.panic < 3 && this.buildCd <= 0 && d > 6) { this.buildCd = 0.4; this.panic++; I.yaw = f.yaw + angDiff(f.yaw, Math.atan2(tg.pos.x - f.pos.x, tg.pos.z - f.pos.z)); if (this.placeWall(I)) return; }
        if (lowHp && this.panic >= 2 && !f.useT && f.findConsumable((c) => (c.heal && f.health < c.hpMax) || (c.shield && f.shield < c.shMax)) >= 0 && now - f.lastShot > 0.7) {
          const hi = f.findConsumable((c) => c.heal && f.health < c.hpMax && f.health < 60) >= 0 ? f.findConsumable((c) => c.heal && f.health < c.hpMax) : f.findConsumable((c) => c.shield && f.shield < c.shMax);
          if (hi >= 0) { f.select(hi); I.use = true; return; }
        }
        if (f.useT > 0 && lowHp) { I.use = true; return; }
        if (!lowHp) this.panic = Math.max(0, this.panic - dt * 0.3);
        // defensive wall when being shot at
        if (f.hurtT > -1.5 && this.buildCd <= 0 && this.bestMat() && d > 10 && Math.random() < 0.5) { this.buildCd = rr(1.2, 2.6); I.yaw = f.yaw; this.placeWall(I); }
        this.err.y += (Math.random() - 0.5) * 0.02 * dt * 60 * (1.2 - this.skill); this.err.y *= 0.96; this.err.p += (Math.random() - 0.5) * 0.015 * dt * 60 * (1.2 - this.skill); this.err.p *= 0.96;
        const dx = tg.pos.x - f.pos.x, dz = tg.pos.z - f.pos.z, dy = tg.pos.y + 1.25 + (tg.crouch ? -0.3 : 0) - eye.y;
        const wantYaw = Math.atan2(dx, dz) + this.err.y * (1 + d / 60), wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + this.err.p * (1 + d / 60);
        const turn = (5 + 5 * this.skill) * dt;
        const ey = angDiff(f.yaw, wantYaw); I.yaw = f.yaw + clamp(ey, -turn, turn); I.pitch = f.pitch + clamp(wantPitch - f.pitch, -turn, turn);
        this.react -= dt;
        this.strafeT -= dt; if (this.strafeT <= 0) { this.strafeT = rr(0.6, 1.8); this.strafe = Math.random() < 0.5 ? -1 : 1; }
        const ideal = st && st.id !== 'shotgun' ? (st.range > 200 ? 40 : 28) : 8;
        if (d > ideal + 10) { I.mz = 1; I.sprint = d > 55; } else if (d < ideal - 8) I.mz = -0.6;
        I.mx = this.sideT > 0 ? I.mx : this.strafe * 0.8; if (Math.random() < dt * 0.4 && f.onGround) I.jump = true;
        if (this.sideT > 0) stuckMove();
        if (this.react <= 0 && Math.abs(ey) < 0.07 + 0.03 * (1 - this.skill) && st && (f.held().mag > 0 || f.ammo[st.ammo] > 0)) I.fire = true;
        return;
      }
      if (!hasGun && d < 28 && !outside) {
        // ---- unarmed: run (towards loot if known, else away) ----
        if (this.loot && Math.hypot(this.loot.x - f.pos.x, this.loot.z - f.pos.z) < d + 20) { /* fall through to looting */ }
        else {
          const away = Math.atan2(f.pos.x - tg.pos.x, f.pos.z - tg.pos.z) + this.sideDir * 0.5;
          I.yaw = f.yaw + clamp(angDiff(f.yaw, away), -8 * dt, 8 * dt); I.mz = 1; I.sprint = true; if (f.onGround && Math.random() < dt * 0.3) I.jump = true;
          if (d < 14 && this.bestMat() && this.buildCd <= 0) { this.buildCd = 1.5; this.placeWall(I); }
          stuckMove(); return;
        }
      }
    }
    // ---------------- calm: heal, loot, farm, rotate ----------------
    if (now > (this.farmUntil || 0) && f.held() && f.held().id === 'pickaxe' && hasGun) f.selectBest(40);
    if (!outside && !(this.seen && this.target && f.pos.distanceTo(this.target.pos) < 40)) {
      if (f.useT > 0) { I.use = true; return; }
      let hi = -1;
      if (f.health < 60) hi = f.findConsumable((c) => c.heal && f.health < c.hpMax && (f.health < 40 || c.heal <= 15));
      if (hi < 0 && f.shield < 40) hi = f.findConsumable((c) => c.shield && f.shield < c.shMax);
      if (hi < 0 && f.health < 75) hi = f.findConsumable((c) => c.heal && !c.shield && f.health < c.hpMax);
      if (hi >= 0) { f.select(hi); I.use = true; return; }
    }
    let tx, tz, sprint = false;
    if (outside) {
      tx = storm.cx + Math.sin(f.id) * storm.r * 0.4; tz = storm.cz + Math.cos(f.id) * storm.r * 0.4; sprint = true; this.loot = null;
      if (this.bestMat() && f.pos.distanceTo(new V3(tx, f.pos.y, tz)) > 120 && Math.random() < dt * 0.05) { /* could ramp; keep simple */ }
    } else if (this.loot) {
      const L = this.loot; tx = L.x; tz = L.z; sprint = true;
      const d = Math.hypot(tx - f.pos.x, tz - f.pos.z);
      if (d < (L.chest ? 2.3 : 2.4) && Math.abs(L.y - f.pos.y) < 3.2) { if (L.chest) f.beginOpen(L.chest); else g.pickupItem(f, L.li); this.loot = null; this.tThink = 0.05; this.lootFail = 0; }
    } else if ((f.mats.wood + f.mats.stone + f.mats.metal < (hasGun ? 300 : 150) || !hasGun) && !this.resBlocked) {
      // ---- farm materials ----
      this.resT -= dt; if (!this.res || !this.res.alive || this.resT <= 0) { this.res = this.findResource(); this.resT = 3 + Math.random() * 2; this.farmT = 0; }
      if (this.res) {
        const o = this.res, dx = o.x - f.pos.x, dz = o.z - f.pos.z, d = Math.hypot(dx, dz), reach = o.r + 1.5;
        this.farmT += dt; if (this.farmT > 14) { this.res = null; this.resBlocked = true; setTimeout(() => (this.resBlocked = false), 6000); }
        if (d > reach + 0.4) { tx = o.x; tz = o.z; sprint = d > 8; }
        else {
          this.farming = true; this.farmUntil = now + 1.5; f.select(0); const want = Math.atan2(dx, dz);
          I.yaw = f.yaw + clamp(angDiff(f.yaw, want), -12 * dt, 12 * dt); const ex = f.eye(); I.pitch = Math.atan2(o.y0 + 1.3 - ex.y, Math.max(0.5, d - o.r)) * 0.9;
          if (Math.abs(angDiff(f.yaw, want)) < 0.25) I.fire = true; if (d > reach - 0.3) I.mz = 0.4;
          return;
        }
      }
    }
    if (tx === undefined) {
      this.goalT -= dt;
      if (!this.goal || this.goalT <= 0 || Math.hypot(this.goal.x - f.pos.x, this.goal.z - f.pos.z) < 6) {
        const sc = storm.active ? storm : { cx: 0, cz: 0, r: 380 };
        if (Math.random() < 0.55) { const p = POIS[Math.floor(Math.random() * POIS.length)]; this.goal = { x: p.x + rr(-25, 25), z: p.z + rr(-25, 25) }; }
        else { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * sc.r * 0.8; this.goal = { x: sc.cx + Math.cos(a) * d, z: sc.cz + Math.sin(a) * d }; }
        if (storm.active && storm.dist(this.goal.x, this.goal.z) > 0) this.goal = { x: storm.cx + rr(-1, 1) * storm.r * 0.5, z: storm.cz + rr(-1, 1) * storm.r * 0.5 };
        this.goalT = rr(10, 22);
      }
      tx = this.goal.x; tz = this.goal.z; sprint = true;
    }
    if (f.inWater) { tx = 0; tz = 0; }
    this.steer(I, dt, tx, tz, sprint); stuckMove();
    I.pitch = 0;
  }
}
