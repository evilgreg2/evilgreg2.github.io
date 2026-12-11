// Particle systems, tracers, explosion rings and pooled flash lights.
import * as THREE from 'three';
import { rr } from './util.js';

const VS = `
attribute float size; attribute vec4 color;
varying vec4 vColor; uniform float uScale;
void main(){
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position,1.0);
  gl_PointSize = clamp(size * uScale / max(0.1,-mv.z), 0.0, 512.0);
  gl_Position = projectionMatrix * mv;
}`;
const FS = `
varying vec4 vColor;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0;
  float a = smoothstep(1.0, 0.0, d); a *= a;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
}`;

class Particles {
  constructor(scene, n, additive) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n);
    this.s0 = new Float32Array(n); this.s1 = new Float32Array(n); this.grav = new Float32Array(n); this.drag = new Float32Array(n);
    this.c0 = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.uniforms = { uScale: { value: 800 } };
    const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.pts = new THREE.Points(g, m); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 20 : 10;
    scene.add(this.pts); this.g = g;
    for (let k = 0; k < n; k++) this.life[k] = 0;
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a = 1, grav = 0, drag = 0) {
    const k = this.i; this.i = (this.i + 1) % this.n;
    this.pos[k * 3] = x; this.pos[k * 3 + 1] = y; this.pos[k * 3 + 2] = z;
    this.vel[k * 3] = vx; this.vel[k * 3 + 1] = vy; this.vel[k * 3 + 2] = vz;
    this.life[k] = life; this.max[k] = life; this.s0[k] = s0; this.s1[k] = s1; this.grav[k] = grav; this.drag[k] = drag;
    this.c0[k * 4] = r; this.c0[k * 4 + 1] = g; this.c0[k * 4 + 2] = b; this.c0[k * 4 + 3] = a;
  }
  update(dt) {
    for (let k = 0; k < this.n; k++) {
      let l = this.life[k];
      if (l <= 0) { this.size[k] = 0; continue; }
      l -= dt; this.life[k] = l;
      if (l <= 0) { this.size[k] = 0; this.col[k * 4 + 3] = 0; continue; }
      const t = 1 - l / this.max[k], d = Math.max(0, 1 - this.drag[k] * dt);
      this.vel[k * 3] *= d; this.vel[k * 3 + 1] = this.vel[k * 3 + 1] * d - this.grav[k] * dt; this.vel[k * 3 + 2] *= d;
      this.pos[k * 3] += this.vel[k * 3] * dt; this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt; this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
      this.size[k] = this.s0[k] + (this.s1[k] - this.s0[k]) * t;
      const f = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.9;
      this.col[k * 4] = this.c0[k * 4]; this.col[k * 4 + 1] = this.c0[k * 4 + 1]; this.col[k * 4 + 2] = this.c0[k * 4 + 2]; this.col[k * 4 + 3] = this.c0[k * 4 + 3] * f;
    }
    this.g.attributes.position.needsUpdate = true; this.g.attributes.color.needsUpdate = true; this.g.attributes.size.needsUpdate = true;
  }
}

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.add = new Particles(scene, 3500, true);
    this.smoke = new Particles(scene, 1500, false);
    // tracers
    this.tracers = [];
    const tg = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true); tg.rotateX(Math.PI / 2); tg.translate(0, 0, 0.5);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(tg, new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
      m.visible = false; m.frustumCulled = false; scene.add(m); this.tracers.push({ m, life: 0 });
    }
    this.ti = 0;
    // shock rings
    this.rings = [];
    const rg = new THREE.RingGeometry(0.85, 1, 48); rg.rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0 }));
      m.visible = false; scene.add(m); this.rings.push({ m, life: 0, max: 1, r: 1 });
    }
    this.ri = 0;
    // flash lights
    this.lights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffaa55, 0, 26, 2); scene.add(l); this.lights.push({ l, life: 0, max: 1, peak: 0 }); }
    this.li = 0;
    this.shake = 0;
  }
  setScale(h, fov) { const s = h / (2 * Math.tan((fov * Math.PI) / 360)); this.add.uniforms.uScale.value = s; this.smoke.uniforms.uScale.value = s; }
  light(x, y, z, color, peak, life) {
    const o = this.lights[this.li]; this.li = (this.li + 1) % this.lights.length;
    o.l.position.set(x, y, z); o.l.color.setHex(color); o.life = life; o.max = life; o.peak = peak;
  }
  tracer(a, b, color = 0xffd27a, width = 0.035, life = 0.09) {
    const o = this.tracers[this.ti]; this.ti = (this.ti + 1) % this.tracers.length;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz);
    o.m.position.copy(a); o.m.lookAt(b); o.m.scale.set(width, width, len);
    o.m.material.color.setHex(color); o.m.material.opacity = 1; o.m.visible = true; o.life = life; o.max = life;
  }
  ring(x, y, z, r, color = 0xffb060, life = 0.5) {
    const o = this.rings[this.ri]; this.ri = (this.ri + 1) % this.rings.length;
    o.m.position.set(x, y + 0.2, z); o.m.material.color.setHex(color); o.m.visible = true; o.life = life; o.max = life; o.r = r;
  }
  muzzle(p, dir, big = 1) {
    for (let i = 0; i < 4; i++) this.add.emit(p.x + dir.x * 0.1 * i, p.y + dir.y * 0.1 * i, p.z + dir.z * 0.1 * i, dir.x * 6 + rr(-1, 1), dir.y * 6 + rr(-1, 1), dir.z * 6 + rr(-1, 1), 0.06, 0.5 * big, 0.2, 3.5, 2.4, 0.9, 1);
    this.add.emit(p.x, p.y, p.z, 0, 0, 0, 0.05, 0.9 * big, 0.5, 4, 3, 1.2, 1);
    this.light(p.x, p.y, p.z, 0xffb060, 8 * big, 0.07);
  }
  impact(p, n, kind = 'terrain') {
    const sparks = kind === 'box' || kind === 'tree' ? 5 : 3;
    for (let i = 0; i < sparks; i++) this.add.emit(p.x, p.y, p.z, n.x * 4 + rr(-3, 3), n.y * 4 + rr(0.5, 4), n.z * 4 + rr(-3, 3), rr(0.15, 0.35), 0.12, 0.04, 4, 3, 1.2, 1, 14, 0.5);
    const dust = kind === 'terrain' ? [0.55, 0.45, 0.32] : kind === 'tree' ? [0.4, 0.28, 0.16] : kind === 'player' ? [0.9, 0.9, 0.95] : [0.55, 0.55, 0.55];
    if (kind !== 'player') this.smoke.emit(p.x, p.y, p.z, n.x * 0.8, n.y * 0.8 + 0.4, n.z * 0.8, 0.7, 0.35, 1.1, dust[0], dust[1], dust[2], 0.5, -0.3, 1.5);
    else for (let i = 0; i < 6; i++) this.add.emit(p.x, p.y, p.z, rr(-3, 3), rr(0, 3), rr(-3, 3), 0.25, 0.14, 0.03, 3, 1.2, 1.0, 1, 10, 0.5);
  }
  debris(p, color, n = 14, spread = 4) {
    for (let i = 0; i < n; i++) this.smoke.emit(p.x + rr(-0.4, 0.4), p.y + rr(-0.4, 0.4), p.z + rr(-0.4, 0.4), rr(-spread, spread), rr(1, spread * 1.3), rr(-spread, spread), rr(0.6, 1.3), 0.22, 0.12, color[0], color[1], color[2], 1, 16, 0.2);
  }
  explosion(p, radius = 6) {
    for (let i = 0; i < 26; i++) { const a = rr(0, 6.28), e = rr(-0.2, 1), sp = rr(2, radius * 1.6); this.add.emit(p.x, p.y + 0.5, p.z, Math.cos(a) * sp * (1 - Math.abs(e) * 0.3), e * sp * 0.9 + 2, Math.sin(a) * sp * (1 - Math.abs(e) * 0.3), rr(0.35, 0.8), rr(2.5, 4.5), 0.5, 5, 2.2 + rr(0, 1), 0.5, 1, 1, 2.2); }
    for (let i = 0; i < 30; i++) this.add.emit(p.x, p.y + 0.5, p.z, rr(-1, 1) * 16, rr(0, 1) * 16, rr(-1, 1) * 16, rr(0.5, 1.2), 0.2, 0.04, 6, 3.5, 1.2, 1, 22, 0.4);
    for (let i = 0; i < 22; i++) this.smoke.emit(p.x + rr(-1, 1), p.y + rr(0, 1.5), p.z + rr(-1, 1), rr(-2, 2), rr(1, 5), rr(-2, 2), rr(1.2, 2.6), 2.2, 6.5, 0.18, 0.17, 0.16, 0.7, -1.2, 1.1);
    this.ring(p.x, p.y, p.z, radius * 1.1, 0xff9a50, 0.45);
    this.ring(p.x, p.y, p.z, radius * 0.6, 0xffe0a0, 0.3);
    this.light(p.x, p.y + 1.5, p.z, 0xff8a3a, 90, 0.5);
    this.shake = Math.max(this.shake, 0.5);
  }
  confetti(p) {
    const cols = [[4, 1, 1], [1, 3, 1.4], [1.4, 2.4, 4], [4, 3, 0.8], [3, 1, 3.6]];
    for (let i = 0; i < 6; i++) { const c = cols[i % 5]; this.add.emit(p.x + rr(-14, 14), p.y + rr(6, 12), p.z + rr(-14, 14), rr(-2, 2), rr(-1, -3), rr(-2, 2), rr(2.5, 4), 0.18, 0.12, c[0], c[1], c[2], 1, 2, 0.6); }
  }
  update(dt) {
    this.add.update(dt); this.smoke.update(dt);
    for (const o of this.tracers) if (o.life > 0) { o.life -= dt; o.m.material.opacity = Math.max(0, o.life / o.max); if (o.life <= 0) o.m.visible = false; }
    for (const o of this.rings) if (o.life > 0) {
      o.life -= dt; const t = 1 - o.life / o.max; o.m.scale.setScalar(Math.max(0.01, o.r * (0.15 + t * 0.85))); o.m.material.opacity = (1 - t) * 0.9;
      if (o.life <= 0) o.m.visible = false;
    }
    for (const o of this.lights) { if (o.life > 0) { o.life -= dt; o.l.intensity = (Math.max(0, o.life) / o.max) * o.peak; } else o.l.intensity = 0; }
    this.shake = Math.max(0, this.shake - dt * 1.6);
  }
}
