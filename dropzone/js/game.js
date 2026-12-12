// Main game: renderer, lobby scene, match flow (bus, drop, storm), player controls, camera, combat, loot.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { World, SUN_DIR } from './world.js';
import { FX } from './vfx.js';
import { Build, PIECES, BMAT, COST } from './build.js';
import { Fighter, BotBrain } from './entities.js';
import { SKINS, RARITY, RARITY_ORDER, buildCharacter, animateChar } from './character.js';
import { WEAPONS, AMMO, CONSUMABLES, weaponStats, weaponModel, itemModel, itemName, rollLoot, rollWeapon, rollAmmo, rollConsumable } from './weapons.js';
import { raycastStatic, rayFighter, groundAt, trees as treeHash, boxes, removeBox } from './physics.js';
import { hideRec } from './geo.js';
import { POIS, heightAt, MAP_R, poiById } from './terrain.js';
import { Input, pretty } from './input.js';
import { UI } from './ui.js';
import { clamp, lerp, rr, pick, angDiff, damp, fmtTime, mulberry32 } from './util.js';

const V3 = THREE.Vector3, DEG = Math.PI / 180;
const NAMES = ['Blaze', 'Nova', 'Kiwi', 'Pixel', 'Rogue', 'Echo', 'Mochi', 'Vex', 'Juno', 'Axel', 'Zed', 'Luna', 'Rex', 'Pepper', 'Onyx', 'Sparks', 'Frosty', 'Ghost', 'Tango', 'Cobalt', 'Bandit', 'Misty', 'Orbit', 'Pogo', 'Quill', 'Rumble', 'Sketch', 'Taco', 'Umbra', 'Viper', 'Waffle', 'Yeti', 'Zephyr', 'Atlas', 'Bolt', 'Cinder', 'Dash', 'Ember', 'Flux', 'Gizmo', 'Hawk', 'Iris', 'Jinx', 'Karma', 'Lynx', 'Maverick', 'Nitro', 'Opal', 'Pluto', 'Raven', 'Storm', 'Titan', 'Vortex', 'Wisp', 'Cosmo', 'Drift', 'Fable', 'Glitch', 'Havoc', 'Mango'];
const _sv = new THREE.Vector3(), _sv2 = new THREE.Vector3();
const QUALITY = { low: { pr: 1, shadow: 0, bloom: false, cull: 110, ao: false, rays: false }, medium: { pr: 1.1, shadow: 2048, bloom: true, cull: 170, ao: false, rays: true }, high: { pr: 1.75, shadow: 4096, bloom: true, cull: 230, ao: true, rays: true } };
const STORM = [{ wait: 45, shrink: 40, r: 380, dmg: 1 }, { wait: 40, shrink: 35, r: 230, dmg: 2 }, { wait: 35, shrink: 30, r: 130, dmg: 4 }, { wait: 30, shrink: 25, r: 60, dmg: 7 }, { wait: 20, shrink: 20, r: 15, dmg: 10 }, { wait: 10, shrink: 15, r: 0, dmg: 12 }];

export class Game {
  constructor(canvas) {
    this.canvas = canvas; this.time = 0; this.state = 'loading'; this.paused = false; this.fighters = []; this.items = []; this.chests = []; this.projectiles = []; this.buildMode = false; this.buildType = 'wall';
    this.buildSwing = 0; this.scoped = false; this.playerInStorm = false; this.kick = 0; this.yaw = 0; this.pitch = 0; this.camDir = new V3(0, 0, 1); this.matchTime = 0; this.lastSlot = 1;
    this.settings = Object.assign({ name: 'Player', skin: 'recon', quality: 'medium', sens: 1.0, fov: 80, bloom: true, dyn: true, fps: false, bots: 39 }, JSON.parse(localStorage.getItem('dz_settings') || '{}'));
    this.storm = { active: false, phase: 0, mode: 'wait', timer: 0, cx: 0, cz: 0, r: 700, nx: 0, nz: 0, nextR: 380, fx: 0, fz: 0, fr: 700, dist(x, z) { return Math.max(0, Math.hypot(x - this.cx, z - this.cz) - this.r); } };
    this.spec = null; this.fpsAcc = 0; this.fpsN = 0; this.fps = 60; this.dynT = 0; this.prScale = 1; this.hudT = 0; this.stormTick = 0; this.lootT = 0; this.mmT = 0;
  }

  saveSettings() { localStorage.setItem('dz_settings', JSON.stringify(this.settings)); }

  async init() {
    const canvas = this.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    const r = this.renderer; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(this.settings.fov, innerWidth / innerHeight, 0.08, 7000);
    this.scene.add(this.camera);
    this.input = new Input(canvas); this.ui = new UI(this);
    this.ui.loading(0.02, 'Warming up');
    import('./textures.js').then((m) => m.setAniso(Math.min(8, r.capabilities.getMaxAnisotropy())));
    await new Promise((res) => setTimeout(res, 30));
    this.fx = new FX(this.scene);
    this.world = new World(this.scene, r, QUALITY[this.settings.quality]);
    await this.world.build((p, t) => this.ui.loading(0.05 + p * 0.85, t));
    this.build = new Build(this);
    this.setupLights(); this.setupStorm(); this.setupBus();
    this.ui.loading(0.93, 'Rendering weapon icons'); await new Promise((res) => setTimeout(res, 20));
    this.ui.makeIcons(); this.ui.setMap(this.world.renderMap(512)); this.ui.hotbarKeys();
    this.lobby = new Lobby(this);
    this.setupComposer(); this.applySettings();
    this.ui.buildMenu();
    this.input.onLock = (l) => this.onLockChange(l);
    addEventListener('resize', () => this.resize());
    $('clickCapture').addEventListener('click', () => { if (!this.endShown) this.input.lock(); });
    $('resumeBtn').addEventListener('click', () => this.input.lock());
    $('leaveBtn').addEventListener('click', () => this.leaveMatch());
    $('endLobby').addEventListener('click', () => this.leaveMatch());
    $('endSpec').addEventListener('click', () => this.startSpectate());
    $('mmCancel').addEventListener('click', () => this.cancelQueue());
    addEventListener('mousedown', (e) => { if (this.state === 'menu' && e.target === canvas) this.lobby.drag = true; });
    addEventListener('mouseup', () => { if (this.lobby) this.lobby.drag = false; });
    addEventListener('mousemove', (e) => { if (this.lobby && this.lobby.drag) this.lobby.rot += e.movementX * 0.01; });
    this.ui.hideLoading(); this.state = 'menu'; this.ui.tab('play'); $('menu').classList.remove('hidden');
    this.last = performance.now(); this.loop = this.loop.bind(this); requestAnimationFrame(this.loop);
  }

  setupLights() {
    this.sun = new THREE.DirectionalLight(0xffefcc, 2.5); this.sun.castShadow = true; this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06;
    const sc = this.sun.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 400; this.scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xb4dcff, 0xa8c060, 1.05); this.scene.add(this.hemi);
  }
  setupComposer() {
    const r = this.renderer, size = new THREE.Vector2(innerWidth, innerHeight);
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt); this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    // ambient occlusion: contact shadows in corners, under eaves, around props (screen-space, horizon based)
    this.ao = new GTAOPass(this.scene, this.camera, innerWidth, innerHeight);
    this.ao.updateGtaoMaterial({ radius: 1.3, distanceExponent: 1.4, thickness: 1.4, scale: 1.0, samples: 12, distanceFallOff: 1.0, screenSpaceRadius: false });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, radiusExponent: 1, rings: 2, samples: 12 });
    this.ao.blendIntensity = 0.5;
    const aoRender = this.ao.render.bind(this.ao);
    this.ao.render = (...a) => { const hide = [this.world.sky, ...(this.world.clouds || []), this.stormMesh, this.nextRing].filter(Boolean), vis = hide.map((o) => o.visible); hide.forEach((o) => { o.visible = false; }); aoRender(...a); hide.forEach((o, i) => { o.visible = vis[i]; }); };
    this.composer.addPass(this.ao);
    this.bloom = new UnrealBloomPass(size, 0.1, 0.45, 1.25);
    this.composer.addPass(this.bloom);
    // volumetric sun shafts (screen-space radial march toward the sun)
    this.rays = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, sun: { value: new THREE.Vector2(0.5, 0.5) }, strength: { value: 0 }, tint: { value: new THREE.Color(1.0, 0.86, 0.62) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 sun; uniform float strength; uniform vec3 tint; varying vec2 vUv;
        float lum(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          vec4 base = texture2D(tDiffuse, vUv);
          if (strength <= 0.001) { gl_FragColor = base; return; }
          vec2 d = (sun - vUv); float dist = length(d); const int N = 28; vec2 stepv = d / float(N) * 0.85;
          vec2 uv = vUv + stepv * hash(vUv * 713.0); float acc = 0.0, w = 1.0;
          for (int i = 0; i < N; i++) { vec3 c = texture2D(tDiffuse, uv).rgb; float m = smoothstep(0.62, 1.25, lum(c)) * step(0.0, uv.y) * step(uv.y, 1.0) * step(0.0, uv.x) * step(uv.x, 1.0); acc += m * w; w *= 0.95; uv += stepv; }
          acc /= float(N); float fall = smoothstep(1.3, 0.0, dist);
          gl_FragColor = vec4(base.rgb + tint * acc * strength * fall, base.a);
        }`,
    });
    this.composer.addPass(this.rays);
    this.composer.addPass(new OutputPass());
    // final grade: gentle S-curve, saturation, vignette, fine grain (kills banding in the sky)
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          c = mix(c, c*c*(3.0-2.0*c), 0.18);
          float l = dot(c, vec3(0.299,0.587,0.114)); c = mix(vec3(l), c, 1.28);
          vec2 q = vUv - 0.5; c *= 1.0 - dot(q,q) * 0.28; c = pow(c, vec3(0.96));
          c += (fract(sin(dot(vUv*vec2(1920.0,1080.0)+time, vec2(12.9898,78.233)))*43758.5453) - 0.5) * 0.012;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.composer.addPass(this.grade);
  }
  updateFX() {
    // depth precision: push the near plane out as the camera climbs so distant geometry (seen from the bus) stops z-fighting
    { const cy = Math.max(0, this.camera.position.y), near = Math.min(4, Math.max(0.08, cy * 0.035)); if (Math.abs(near - this.camera.near) > this.camera.near * 0.08) { this.camera.near = near; this.camera.far = 5600; this.camera.updateProjectionMatrix(); }
      if (this.ao) this.ao.enabled = !!(this.q && this.q.ao) && cy < 130; }
    if (this.world.sky) this.world.sky.position.copy(this.camera.position);
    this.grade.uniforms.time.value = (this.time * 60) % 1000;
    const cam = this.camera, dir = _sv.set(0, 0, -1).applyQuaternion(cam.quaternion), facing = dir.dot(SUN_DIR);
    if (facing > 0.05) { const p = _sv2.copy(cam.position).addScaledVector(SUN_DIR, 3000).project(cam); this.rays.uniforms.sun.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5); }
    this.rays.uniforms.strength.value = facing > 0.05 && this.state !== 'menu' ? 0.2 * Math.min(1, (facing - 0.05) * 2.5) : 0;
  }
  applySettings() {
    const S = this.settings, q = QUALITY[S.quality] || QUALITY.medium; this.q = q;
    this.maxPR = Math.min(devicePixelRatio, q.pr); this.prScale = 1; this.setPR(this.maxPR);
    this.renderer.shadowMap.enabled = q.shadow > 0; this.sun.castShadow = q.shadow > 0;
    if (q.shadow && this.sun.shadow.mapSize.x !== q.shadow) { this.sun.shadow.mapSize.set(q.shadow, q.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.bloom.enabled = q.bloom && S.bloom; this.ao.enabled = !!q.ao; this.rays.enabled = !!q.rays; this.camera.fov = S.fov; this.camera.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  }
  setPR(pr) { this.pr = pr; this.renderer.setPixelRatio(pr); this.composer && this.composer.setPixelRatio(pr); this.resize(); }
  resize() {
    const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h); this.composer && this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.fx.setScale(h * this.pr, this.camera.fov);
    if (this.lobby) { this.lobby.cam.aspect = w / h; this.lobby.cam.updateProjectionMatrix(); }
  }
  onLockChange(l) {
    const inMatch = this.state === 'bus' || this.state === 'playing' || this.state === 'spectate';
    $('clickCapture').classList.toggle('hidden', l || !inMatch || this.endShown);
    if (inMatch && !l && !this.endShown && !this.invOpen) { this.paused = true; $('pause').classList.remove('hidden'); $('clickCapture').classList.add('hidden'); }
    if (l) { this.paused = false; $('pause').classList.add('hidden'); }
  }

  // ------------------------------------------------------------------ lobby / matchmaking
  setSkin(id) { this.settings.skin = id; this.saveSettings(); this.lobby.setSkin(SKINS.find((s) => s.id === id)); }
  queueMatch() {
    if (this.state !== 'menu') return;
    this.state = 'queue'; this.ui.showMM(true); $('menu').classList.add('hidden');
    const total = this.settings.bots + 1, names = [this.settings.name]; let count = 1, t = 0, cd = 0, phase = 'fill';
    const pool = [...NAMES].sort(() => Math.random() - 0.5);
    this.ui.setMM(1, total, names, 'Searching for players...', 0);
    this.queueTimer = setInterval(() => {
      t += 0.12;
      if (phase === 'fill') {
        count = total; while (names.length < count) names.push(pool[names.length % pool.length] + (names.length > pool.length ? names.length : ''));
        this.ui.setMM(count, total, names, count < total ? 'Searching for players...' : 'Lobby full', 0);
        if (count >= total) { phase = 'cd'; cd = 0.3; t = 0; }
      } else {
        const left = Math.ceil(cd - t); this.ui.setMM(count, total, names, 'Match starting', Math.max(0, left));
        if (t >= cd) { clearInterval(this.queueTimer); this.queueTimer = null; this.beginMatch(); }
      }
    }, 120);
  }
  cancelQueue() { clearInterval(this.queueTimer); this.queueTimer = null; this.ui.showMM(false); $('menu').classList.remove('hidden'); this.state = 'menu'; }

  // ------------------------------------------------------------------ bus / storm objects
  setupBus() {
    const g = new THREE.Group(), cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const c = cv.getContext('2d');
    for (let i = 0; i < 8; i++) { c.fillStyle = ['#19c8ff', '#ffffff', '#ff4fa0', '#ffffff'][i % 4]; c.fillRect(i * 32, 0, 32, 64); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
    const env = new THREE.Mesh(new THREE.CapsuleGeometry(4.6, 12, 10, 28), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1, emissive: 0x112233, emissiveIntensity: 0.3 })); env.rotation.x = Math.PI / 2; env.scale.set(1, 1, 0.95); env.position.y = 5.5; env.castShadow = true; g.add(env);
    const gond = new THREE.Mesh(new RoundedBoxGeometry(5.2, 3.2, 11, 4, 0.8), new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.35, metalness: 0.3 })); gond.position.y = -1.2; gond.castShadow = true; g.add(gond);
    const win = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.8, 9), new THREE.MeshStandardMaterial({ color: 0x113355, emissive: 0x66ccff, emissiveIntensity: 0.96, roughness: 0.2 })); win.position.y = -0.6; g.add(win);
    const strut = new THREE.MeshStandardMaterial({ color: 0x333a44, metalness: 0.8, roughness: 0.4 });
    for (const sx of [-1.8, 1.8]) for (const sz of [-3.5, 3.5]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.4, 6), strut); s.position.set(sx, 1.3, sz); s.rotation.z = sx * -0.12; g.add(s); }
    const fin = new THREE.MeshStandardMaterial({ color: 0xff4fa0, roughness: 0.4, emissive: 0xff4fa0, emissiveIntensity: 0.5 });
    for (const [rx, rz] of [[0, 1], [Math.PI / 2, 1], [Math.PI, 1], [-Math.PI / 2, 1]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.2, 3.2), fin); f.position.set(0, 5.5, -10.5); f.rotation.z = rx; f.position.y = 5.5 + Math.sin(rx) * 0; const pv = new THREE.Group(); pv.position.set(0, 5.5, -10.5); pv.rotation.z = rx; f.position.set(0, 3.3, 0); pv.add(f); g.add(pv); }
    this.busProp = new THREE.Group(); this.busProp.position.set(0, -1.2, -6.3);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 0.1), strut); b.rotation.z = i * 2.094; this.busProp.add(b); }
    g.add(this.busProp);
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 12), new THREE.MeshStandardMaterial({ color: 0x19f0ff, emissive: 0x19f0ff, emissiveIntensity: 2.4 })); glow.position.set(0, -1.2, -6.9); g.add(glow);
    g.visible = false; this.scene.add(g); this.bus = { mesh: g, pos: new V3(), dir: new V3(0, 0, 1), a: new V3(), b: new V3(), active: false, speed: 40, dist: 0, len: 1400 };
  }
  setupStorm() {
    const geo = new THREE.CylinderGeometry(1, 1, 700, 128, 1, true); geo.translate(0, 330, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.NormalBlending, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: `varying vec3 vP; uniform float uTime;
        void main(){ float a=atan(vP.z,vP.x); float b=0.5+0.5*sin(vP.y*0.045-uTime*0.8+a*9.0); float c=0.5+0.5*sin(vP.y*0.11+uTime*1.3+a*23.0);
          float edge=smoothstep(0.0,60.0,vP.y); float top=1.0-smoothstep(520.0,680.0,vP.y);
          vec3 col=mix(vec3(0.28,0.05,0.62),vec3(0.85,0.35,1.0),b*0.7+c*0.3); float al=(0.34+0.28*b+0.15*c)*top; al+=0.5*(1.0-smoothstep(0.0,18.0,vP.y));
          gl_FragColor=vec4(col*(1.0+b*0.8),al);}`,
    });
    this.stormMesh = new THREE.Mesh(geo, mat); this.stormMesh.frustumCulled = false; this.stormMesh.renderOrder = 12; this.stormMesh.visible = false; this.scene.add(this.stormMesh);
    this.nextRing = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 90, 128, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); this.nextRing.geometry.translate(0, 40, 0); this.nextRing.visible = false; this.scene.add(this.nextRing);
  }
  stormPickNext() {
    const s = this.storm, sc = STORM[s.phase]; s.nextR = sc.r;
    const maxOff = Math.max(0, s.r - sc.r) * 0.75, a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * maxOff;
    s.nx = clamp(s.cx + Math.cos(a) * d, -380, 380); s.nz = clamp(s.cz + Math.sin(a) * d, -380, 380);
    s.mode = 'wait'; s.timer = sc.wait; s.fx = s.cx; s.fz = s.cz; s.fr = s.r;
  }
  updateStorm(dt) {
    const s = this.storm; if (!s.active) return;
    s.timer -= dt;
    if (s.mode === 'wait') { if (s.timer <= 0) { s.mode = 'shrink'; s.timer = STORM[s.phase].shrink; s.fx = s.cx; s.fz = s.cz; s.fr = s.r; this.ui.msg('The storm is closing', 'Get to the safe zone', 3000); } }
    else {
      const t = 1 - Math.max(0, s.timer) / STORM[s.phase].shrink; s.cx = lerp(s.fx, s.nx, t); s.cz = lerp(s.fz, s.nz, t); s.r = lerp(s.fr, s.nextR, t);
      if (s.timer <= 0) { s.cx = s.nx; s.cz = s.nz; s.r = s.nextR; if (s.phase < STORM.length - 1) { s.phase++; this.stormPickNext(); } else { s.mode = 'final'; s.timer = 9999; } }
    }
    this.stormMesh.visible = true; this.stormMesh.position.set(s.cx, -20, s.cz); this.stormMesh.scale.set(Math.max(s.r, 0.5), 1, Math.max(s.r, 0.5)); this.stormMesh.material.uniforms.uTime.value = this.time;
    this.nextRing.visible = s.mode === 'wait'; this.nextRing.position.set(s.nx, 0, s.nz); this.nextRing.scale.set(Math.max(s.nextR, 0.5), 1, Math.max(s.nextR, 0.5));
    this.stormTick -= dt;
    if (this.stormTick <= 0) {
      this.stormTick = 1; const dmg = STORM[Math.min(s.phase, STORM.length - 1)].dmg;
      for (const f of this.fighters) if (f.alive && f.state !== 'bus' && f.state !== 'lobby' && s.dist(f.pos.x, f.pos.z) > 0) f.damage(dmg, null, false, 'The Storm');
    }
  }

  // ------------------------------------------------------------------ match
  aliveCount() { let n = 0; for (const f of this.fighters) if (f.alive) n++; return n; }
  beginMatch(opts = {}) {
    this.ui.showMM(false); $('menu').classList.add('hidden'); this.cleanupMatch();
    const S = this.settings, skins = SKINS.filter((s) => s.id !== S.skin);
    this.world.resetVegetation(); this.build.reset();
    // fighters
    const player = new Fighter(this, S.name || 'Player', SKINS.find((s) => s.id === S.skin) || SKINS[0], true); this.player = player; this.fighters = [player];
    const nb = opts.bots ?? S.bots, pool = [...NAMES].sort(() => Math.random() - 0.5);
    for (let i = 0; i < nb; i++) { const b = new Fighter(this, pool[i % pool.length] + (i >= pool.length ? i : ''), pick(skins), false); b.brain = new BotBrain(b, this); this.fighters.push(b); }
    // loot
    for (const s of this.world.lootSpawns) {
      if (Math.random() > 0.3) continue; const y = this.freeSpot(s.x, s.y, s.z); if (y === null) continue;
      this.spawnItem(rollLoot(s.tier), s.x, y, s.z);
    }
    for (const s of this.world.chestSpawns) this.chests.push(new Chest(this, s));
    // bus path
    const bus = this.bus, a0 = Math.random() * Math.PI * 2, a1 = a0 + Math.PI + rr(-0.75, 0.75), R = 800;
    bus.a.set(Math.cos(a0) * R, 340, Math.sin(a0) * R); bus.b.set(Math.cos(a1) * R, 340, Math.sin(a1) * R);
    const d = bus.b.clone().sub(bus.a); d.y = 0; bus.len = d.length(); d.normalize(); const perp = new V3(-d.z, 0, d.x);
    bus.dir.copy(d); bus.dist = 0; bus.active = true; bus.mesh.visible = true; bus.pos.copy(bus.a);
    const busYaw = Math.atan2(d.x, d.z); bus.mesh.rotation.y = busYaw;
    for (const f of this.fighters) {
      f.resetStats(); f.state = 'bus'; f.pos.copy(bus.pos);
      if (f.brain) {
        const poi = pick(POIS), tx = poi.x + rr(-35, 35), tz = poi.z + rr(-35, 35);
        f.brain.dropTarget = { x: tx, z: tz };
        const rel = new V3(tx - bus.a.x, 0, tz - bus.a.z), s0 = rel.dot(d), perpD = Math.abs(rel.dot(perp)), D = rr(150, 420);
        f.brain.jumpAt = clamp(s0 - Math.sqrt(Math.max(0, D * D - perpD * perpD)) + rr(-30, 30), 80, bus.len - 120);
      }
    }
    this.yaw = busYaw; this.pitch = -0.25; this.matchTime = 0; this.endShown = false; this.spec = null; this.buildMode = false; this.stormTick = 1;
    Object.assign(this.storm, { active: false, phase: 0, mode: 'wait', cx: 0, cz: 0, r: 700 }); this.stormMesh.visible = false; this.nextRing.visible = false;
    this.state = 'bus'; this.ui.showHud(true); this.ui.hideEnd(); $('lobby3d')?.classList.add('hidden');
    this.ui.hint(`Press <b>${pretty(this.input.binds.jump)}</b> to jump from the Sky Cruiser`); this.ui.msg('Drop in', 'Choose where to land', 3500);
    $('clickCapture').classList.remove('hidden'); this.paused = true; this.lastSlot = 1;
    if (opts.debug) this.debugDrop(opts);
    this.updateLoot(0, true);
  }
  debugDrop(o) {
    const poi = poiById(o.poi || 'neon'), p = this.player; this.bus.active = false; this.bus.mesh.visible = false;
    for (const f of this.fighters) { f.state = 'ground'; const a = Math.random() * 6.28, d = f === p ? 0 : rr(10, 70); f.pos.set(poi.x + Math.cos(a) * d + (f === p ? (o.dx || 0) : 0), 0, poi.z + Math.sin(a) * d + (f === p ? (o.dz || 18) : 0)); f.pos.y = groundAt(f.pos.x, f.pos.z, 500, 0.4).g + 0.5; f.onGround = false; }
    if (o.gear !== false) { const gear = o.gear || ['ar', 'shotgun', 'sniper', 'rocket', 'smg']; gear.forEach((id, i) => { p.inv[i + 1] = { kind: 'weapon', id, rarity: o.rarity || ['rare', 'epic', 'legendary', 'epic', 'rare'][i % 5], mag: WEAPONS[id].mag }; p.ammo[WEAPONS[id].ammo] = 90; }); p.inv[5] = { kind: 'consumable', id: 'big', count: 2 }; p.sel = 1; p.mats = { wood: 400, stone: 200, metal: 100 }; }
    this.yaw = o.yaw ?? Math.PI; this.pitch = o.pitch ?? -0.1; this.state = 'playing'; this.storm.active = o.storm ?? false; this.ui.hint(''); this.paused = false; $('clickCapture').classList.add('hidden');
    if (this.storm.active) this.stormPickNext();
  }
  cleanupMatch() {
    for (const f of this.fighters) this.scene.remove(f.char.root);
    this.fighters = []; for (const li of this.items) if (li.obj) this.scene.remove(li.obj); this.items = [];
    for (const c of this.chests) c.dispose(); this.chests = []; this.projectiles = []; this.bus.active = false; this.bus.mesh.visible = false;
  }
  leaveMatch() {
    this.input.unlock(); this.cleanupMatch(); this.build.reset(); this.ui.showHud(false); this.ui.hideEnd(); $('pause').classList.add('hidden'); $('clickCapture').classList.add('hidden');
    this.player = null; this.state = 'menu'; this.paused = false; this.endShown = false; $('menu').classList.remove('hidden'); this.stormMesh.visible = false; this.nextRing.visible = false; this.storm.active = false;
    this.ui.hint(''); this.ui.setPrompt(''); $('msg').classList.remove('on');
  }

  // ------------------------------------------------------------------ loop
  loop(now) {
    requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000; this.last = now; dt = Math.min(dt, 0.05);
    this.fpsAcc += dt; this.fpsN++; if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; if (this.settings.fps) $('perf').textContent = Math.round(this.fps) + ' FPS  |  ' + this.pr.toFixed(2) + 'x'; this.dynRes(); }
    if (this.input.pressed('stats')) { this.settings.fps = !this.settings.fps; this.saveSettings(); }
    const inMatch = this.state === 'bus' || this.state === 'playing' || this.state === 'spectate';
    if (inMatch) { if (!this.paused) this.simulate(dt); this.renderPass.scene = this.scene; this.renderPass.camera = this.camera; }
    else if (this.lobby) { this.lobby.update(dt); this.renderPass.scene = this.lobby.scene; this.renderPass.camera = this.lobby.cam; this.world.update(dt, this.lobby.cam.position, null); }
    this.input.endFrame();
    this.updateFX();
    if (this.q.bloom && this.settings.bloom) this.composer.render(dt); else { this.bloom.enabled = false; this.composer.render(dt); }
  }
  dynRes() {
    if (!this.settings.dyn || !(this.state === 'playing' || this.state === 'bus')) return;
    this.dynT++; if (this.dynT < 2) return; this.dynT = 0;
    // quality governor: when resolution scaling is exhausted and the frame rate is still poor, shed effects one at a time
    if (this.fps < 34 && this.pr <= 0.62) { this.govT = (this.govT || 0) + 0.5; if (this.govT > 3) { this.govT = 0; this.govStep = (this.govStep || 0) + 1; const st = this.govStep; if (st === 1) this.ao.enabled = false; else if (st === 2) this.rays.enabled = false; else if (st === 3) this.bloom.enabled = false; else if (st === 4) { this.renderer.shadowMap.enabled = false; this.sun.castShadow = false; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); } if (st <= 4) this.setPR(Math.min(this.maxPR, 0.8)); } } else this.govT = 0;
    if (this.fps < 42 && this.pr > 0.55) this.setPR(Math.max(0.55, this.pr * 0.88)); else if (this.fps > 58 && this.pr < this.maxPR) this.setPR(Math.min(this.maxPR, this.pr * 1.08));
  }

  simulate(dt) {
    this.time += dt; this.matchTime += dt; const p = this.player, I = this.input;
    this.buildSwing = Math.max(0, this.buildSwing - dt * 4);
    this.updateBus(dt);
    this.controlPlayer(dt);
    for (const f of this.fighters) {
      if (f.brain && f.alive) { f.brain.think(dt); const In = f.intent; if (f.state === 'ground') { if (In.fire) f.fire(this.botAim(f)); if (In.use) f.useConsumable(dt); if (f.reloadT <= 0 && f.held() && f.held().kind === 'weapon' && f.held().mag === 0) f.reload(); } if (f.state === 'bus' && f.brain.jumpAt <= this.bus.dist) this.eject(f); }
      if (f.state === 'bus') f.pos.copy(this.bus.pos);
      f.update(dt);
      if (!f.isPlayer && f.char.root.visible) { const dd = (f.pos.x - this.camera.position.x) ** 2 + (f.pos.z - this.camera.position.z) ** 2; f.char.root.visible = dd < this.q.cull * this.q.cull; }
    }
    this.updateProjectiles(dt); this.build.update(dt);
    if (this.storm.active) this.updateStorm(dt);
    this.updateCamera(dt);
    this.playerActions(dt);
    this.lootT -= dt; if (this.lootT <= 0) { this.lootT = 0.25; this.updateLoot(0.25); }
    this.animateLoot(dt);
    for (const c of this.chests) c.update(dt);
    const cp = this.camera.position; this.world.update(dt, cp, this.fx); this.world.updateLampLights(cp.x, cp.y, cp.z, dt); this.fx.update(dt);
    // sun follows camera
    const t = 0.5 * (140 / (this.sun.shadow.mapSize.x || 2048)) * 2, sx = Math.round(cp.x / t) * t, sz = Math.round(cp.z / t) * t; this.sun.target.position.set(sx, cp.y - 5, sz); this.sun.position.set(sx + SUN_DIR.x * 150, cp.y - 5 + SUN_DIR.y * 150, sz + SUN_DIR.z * 150);
    this.hudT -= dt; if (this.hudT <= 0 && p) { this.hudT = 0.066; this.ui.updateHud(dt * 4, this); this.mmT++; if (!this.ui.mapOpen) this.ui.drawMinimap(this); else this.ui.drawFullMap(this); }
    this.playerInStorm = !!p && p.alive && this.storm.active && this.storm.dist(p.pos.x, p.pos.z) > 0 && p.state !== 'bus';
    this.fx.setScale(innerHeight * this.pr, this.camera.fov);
  }

  // ------------------------------------------------------------------ bus
  updateBus(dt) {
    const b = this.bus; if (!b.active) return;
    b.dist += b.speed * dt; b.pos.copy(b.a).addScaledVector(b.dir, b.dist); b.mesh.position.copy(b.pos); b.busBob = (b.busBob || 0) + dt; b.mesh.position.y += Math.sin(b.busBob * 1.3) * 0.5; this.busProp.rotation.z += dt * 18;
    if (Math.random() < dt * 40) this.fx.smoke.emit(b.pos.x - b.dir.x * 11, b.pos.y - 1, b.pos.z - b.dir.z * 11, -b.dir.x * 4 + rr(-1, 1), rr(-0.3, 0.3), -b.dir.z * 4 + rr(-1, 1), 3.5, 2.5, 10, 0.95, 0.97, 1, 0.35, 0, 0.3);
    this.fx.add.emit(b.pos.x - b.dir.x * 7.6, b.pos.y - 1.2, b.pos.z - b.dir.z * 7.6, -b.dir.x * 8, rr(-0.5, 0.5), -b.dir.z * 8, 0.3, 1.2, 0.2, 0.3, 2.4, 4, 0.9);
    const remaining = this.fighters.some((f) => f.state === 'bus');
    if (b.dist >= b.len - 40) { for (const f of this.fighters) if (f.state === 'bus') this.eject(f); }
    if (!remaining || b.dist > b.len + 200) { if (!remaining && b.active && b.dist > 0) { /* keep flying a bit */ } }
    if (b.dist > b.len + 120) { b.active = false; b.mesh.visible = false; }
    if (!this.storm.active && this.state !== 'bus' && b.dist > 300) { this.beginStorm(); }
  }
  beginStorm() { const s = this.storm; if (s.active) return; s.active = true; s.phase = 0; s.cx = 0; s.cz = 0; s.r = 700; this.stormPickNext(); this.ui.msg('Storm forming', 'The first circle will be revealed soon', 3500); }
  eject(f) {
    const b = this.bus; f.state = 'freefall'; f.stateT = 0; f.pos.copy(b.pos); f.pos.y -= 3; f.vel.set(b.dir.x * 10, -4, b.dir.z * 10); f.onGround = false;
    if (f.isPlayer) { this.state = 'playing'; this.ui.hint(''); this.input.endFrame(); f.yaw = this.yaw; this.pitch = Math.min(this.pitch, -0.3); if (!this.storm.active) this.storm.pending = true; }
    if (f.isPlayer && !this.storm.active) this.beginStormLater = true;
  }

  // ------------------------------------------------------------------ player
  isAiming(f) {
    if (!f.isPlayer) return false; const it = f.held();
    return f.alive && f.state === 'ground' && !this.buildMode && this.input.isDown('aim') && it && it.kind === 'weapon' && it.id !== 'pickaxe' && !this.paused && !this.ui.mapOpen;
  }
  controlPlayer(dt) {
    const p = this.player, I = this.input, In = p.intent; if (!p) return;
    const locked = I.locked;
    if (locked && this.state !== 'spectate') {
      const ads = this.isAiming(p) ? (this.scoped ? 0.3 : 0.65) : 1, k = 0.0022 * this.settings.sens * ads;
      this.yaw -= I.dx * k; this.pitch = clamp(this.pitch - I.dy * k, -1.45, 1.45);
    }
    if (this.kick > 0) { this.pitch = clamp(this.pitch + this.kick * dt * 9, -1.45, 1.45); this.kick = Math.max(0, this.kick - dt * 9 * this.kick * 0.9 - dt * 0.02); }
    if (this.state === 'bus') { if (I.pressed('jump') && p.state === 'bus' && !this.ui.mapOpen) this.eject(p); if (I.pressed('map')) this.toggleMap(); return; }
    if (!p.alive) return;
    In.yaw = this.yaw; In.pitch = this.pitch;
    const mapOpen = this.ui.mapOpen;
    In.mx = ((I.isDown('right') ? 1 : 0) - (I.isDown('left') ? 1 : 0)); In.mz = ((I.isDown('forward') ? 1 : 0) - (I.isDown('back') ? 1 : 0));
    In.jump = I.pressed('jump') || (p.state === 'ground' && I.isDown('jump')); In.sprint = I.isDown('sprint'); In.crouch = I.isDown('crouch');
    if (I.pressed('map')) this.toggleMap();
    if (I.pressed('inventory')) this.toggleInv();
    if (p.state === 'ground') {
      for (let i = 1; i <= 6; i++) if (I.pressed('slot' + i)) { p.select(i - 1); this.buildMode = false; if (i > 1) this.lastSlot = i - 1; }
      if (I.wheel) { let s = p.sel; for (let n = 0; n < 6; n++) { s = (s + I.wheel + 6) % 6; if (p.inv[s]) break; } p.select(s); this.buildMode = false; }
      if (I.pressed('build')) { this.buildMode = !this.buildMode; if (!this.buildMode) p.select(p.sel); }
      for (const t of PIECES) if (I.pressed(t === 'stairs' ? 'stairs' : t)) { this.buildMode = true; this.buildType = t; }
      if (I.pressed('material')) { const order = ['wood', 'stone', 'metal']; p.buildMat = order[(order.indexOf(p.buildMat) + 1) % 3]; }
      if (I.pressed('reload')) p.reload();
      if (I.pressed('emote') && Math.hypot(p.vel.x, p.vel.z) < 0.5) p.emoteT = 3.2;
      if (Math.hypot(p.vel.x, p.vel.z) > 1) p.emoteT = 0;
    }
  }
  toggleInv(force) {
    const open = force ?? !this.invOpen; if (open === !!this.invOpen) return; this.invOpen = open;
    this.ui.showInv(open); if (open) { this.input.unlock(); } else { this.input.lock(); }
  }
  dropSlot(p, i) {
    const it = p.inv[i]; if (!it || it.id === 'pickaxe') return; p.inv[i] = null; if (p.sel === i) p.select(0);
    const a = p.yaw, x = p.pos.x + Math.sin(a) * 1.2, z = p.pos.z + Math.cos(a) * 1.2; this.spawnItem({ ...it }, x, groundAt(x, z, p.pos.y + 1, 0.3).g + 0.4, z);
  }
  toggleMap() { this.ui.mapOpen = !this.ui.mapOpen; $('mapWrap').classList.toggle('hidden', !this.ui.mapOpen); }
  playerActions(dt) {
    const p = this.player, I = this.input; if (!p || !p.alive || this.state === 'spectate' || p.state !== 'ground') { this.build.updateGhost(p || { pos: new V3(), yaw: 0, mats: {}, buildMat: 'wood' }, 'wall', false); if (p && p.state !== 'ground') this.ui.setPrompt(''); return; }
    const It = p.held(), fireDown = I.isDown('fire') && !this.ui.mapOpen, firePress = I.pressed('fire') && !this.ui.mapOpen;
    if (this.buildMode) {
      const gp = this.build.updateGhost(p, this.buildType, true);
      this.buildCd = (this.buildCd || 0) - dt;
      if (fireDown && this.buildCd <= 0) { this.buildCd = 0.09; const pc = this.build.place(p, this.buildType); if (pc) { this.buildSwing = 1; } else if (p.mats[p.buildMat] < COST) this.ui.toast('Not enough ' + BMAT[p.buildMat].name); }
    } else {
      this.build.updateGhost(p, 'wall', false);
      if (It && It.kind === 'weapon') {
        const st = It.id === 'pickaxe' ? null : weaponStats(It);
        if (It.id === 'pickaxe') { if (fireDown) p.fire(null); }
        else if ((st.auto && fireDown) || (!st.auto && firePress)) { if (p.cool <= 0 && p.reloadT <= 0 && It.mag > 0) { p.fire(this.aimRay()); this.kick += st.recoil * 2.4; this.fx.shake = Math.max(this.fx.shake, st.rocket ? 0.35 : 0.04 + st.recoil * 2); } else if (It.mag <= 0 && firePress) p.reload(); }
      } else if (It && It.kind === 'consumable') { if (fireDown) p.useConsumable(dt); else p.useT = Math.max(0, p.useT > 0 ? p.useT : 0), (fireDown || (p.useT = 0)); }
    }
    // interaction prompt
    const near = this.nearestInteract(p);
    if (near) {
      const key = pretty(I.binds.interact);
      this.ui.setPrompt(near.chest ? `<b>${key}</b> Open Chest` : `<b>${key}</b> ${near.li.item.kind === 'weapon' ? `<span style="color:${RARITY[near.li.item.rarity].css}">${RARITY[near.li.item.rarity].name} ${itemName(near.li.item)}</span>` : itemName(near.li.item) + (near.li.item.count > 1 ? ' x' + near.li.item.count : '')}`);
      if (I.pressed('interact')) { if (near.chest) p.beginOpen(near.chest); else this.pickupItem(p, near.li); }
    } else this.ui.setPrompt('');
    // auto pick ammo
    for (const li of this.items) if (!li.taken && li.item.kind === 'ammo' && Math.abs(li.x - p.pos.x) < 1.6 && Math.abs(li.z - p.pos.z) < 1.6 && Math.abs(li.y - p.pos.y) < 2.5) this.pickupItem(p, li);
  }
  nearestInteract(p) {
    let best = null, bd = 2.6 * 2.6;
    for (const li of this.items) { if (li.taken) continue; const dx = li.x - p.pos.x, dz = li.z - p.pos.z, dy = li.y - p.pos.y; if (Math.abs(dy) > 2.4) continue; const d = dx * dx + dz * dz; if (d < bd) { bd = d; best = { li }; } }
    for (const c of this.chests) { if (c.opened) continue; const dx = c.x - p.pos.x, dz = c.z - p.pos.z, dy = c.y - p.pos.y; if (Math.abs(dy) > 2.4) continue; const d = dx * dx + dz * dz; if (d < bd + 1) { bd = d; best = { chest: c }; } }
    return best;
  }

  // ------------------------------------------------------------------ camera
  updateCamera(dt) {
    const cam = this.camera, p = this.player; let fov = this.settings.fov;
    this.scoped = false;
    if (this.state === 'bus') {
      const b = this.bus, d = 44, cy = this.yaw, cp = this.pitch, dir = new V3(Math.sin(cy) * Math.cos(cp), Math.sin(cp), Math.cos(cy) * Math.cos(cp));
      const tgt = b.pos.clone(); cam.position.copy(tgt).addScaledVector(dir, -d); cam.lookAt(tgt); this.camDir.copy(dir);
    } else {
      let target = p, fighter = p;
      if (this.state === 'spectate' && this.spec) { target = this.spec; fighter = this.spec; this.yaw = fighter.yaw; this.pitch = fighter.pitch; }
      const cs = this.cs || (this.cs = { dist: 3.2, side: 0.75, up: 0.25, fov });
      let dist = 3.1, side = 0.78, up = 0.3, tf = this.settings.fov;
      const aiming = this.isAiming(p) && target === p;
      if (target.state === 'freefall') { dist = 9; side = 0; up = 1.6; tf += 8; } else if (target.state === 'glide') { dist = 10; side = 0; up = 2.4; tf += 4; }
      else if (aiming) { const it = p.held(), z = WEAPONS[it.id].zoom; dist = 1.8; side = 0.55; up = 0.15; tf = this.settings.fov * z; if (WEAPONS[it.id].scope) { this.scoped = true; } }
      else if (this.buildMode && target === p) { dist = 3.8; side = 0.6; up = 0.8; }
      else if (!target.alive) { dist = 5.5; side = 0; up = 1.2; }
      if (target.crouch) up -= 0.15;
      if (target.sprinting && target.state === 'ground') tf += 5;
      const k = Math.min(1, dt * 12); cs.dist += (dist - cs.dist) * k; cs.side += (side - cs.side) * k; cs.up += (up - cs.up) * k; cs.fov += (tf - cs.fov) * Math.min(1, dt * 9);
      const yaw = this.yaw, pitch = this.pitch, dir = new V3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), right = new V3(-Math.cos(yaw), 0, Math.sin(yaw));
      const head = new V3(target.pos.x, target.pos.y + (target.crouch ? 1.3 : 1.62), target.pos.z);
      if (this.scoped) { cam.position.copy(head).addScaledVector(dir, 0.3); cam.fov = cs.fov; }
      else {
        const want = head.clone().addScaledVector(dir, -cs.dist).addScaledVector(right, cs.side); want.y += cs.up;
        const v = want.clone().sub(head), len = v.length(); v.divideScalar(len);
        const h = raycastStatic(head.x, head.y, head.z, v.x, v.y, v.z, len + 0.2, true);
        const use = h ? Math.max(0.25, h.t - 0.25) : len; cam.position.copy(head).addScaledVector(v, use);
        const gh = heightAt(cam.position.x, cam.position.z) + 0.35; if (cam.position.y < gh) cam.position.y = gh;
      }
      cam.rotation.order = 'YXZ'; cam.rotation.set(pitch, yaw + Math.PI, 0); this.camDir.copy(dir);
      if (cam.fov !== cs.fov) { cam.fov = cs.fov; cam.updateProjectionMatrix(); }
      if (this.player) this.player.char.root.visible = this.player.alive ? !this.scoped && this.player.state !== 'bus' : this.player.deadTimer < 8;
      if (this.fx.shake > 0) { const s = this.fx.shake * 0.12; cam.position.x += rr(-s, s); cam.position.y += rr(-s, s); cam.position.z += rr(-s, s); }
    }
    if (this.state === 'bus' && cam.fov !== this.settings.fov) { cam.fov = this.settings.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
  }
  aimRay() { return { o: this.camera.position.clone(), d: this.camDir.clone() }; }
  botAim(f) { const o = f.eye(), d = new V3(Math.sin(f.yaw) * Math.cos(f.pitch), Math.sin(f.pitch), Math.cos(f.yaw) * Math.cos(f.pitch)); return { o, d }; }
  startSpectate() {
    this.endShown = false; this.ui.hideEnd(); const alive = this.fighters.filter((f) => f.alive); this.spec = this.lastKiller && this.lastKiller.alive ? this.lastKiller : pick(alive); this.state = 'spectate'; this.input.lock();
    this.ui.hint('Spectating <b>' + (this.spec ? this.spec.name : '') + '</b> &nbsp; click to switch');
    this.specClick = () => { const al = this.fighters.filter((f) => f.alive && f !== this.player); if (!al.length) return; this.spec = al[(al.indexOf(this.spec) + 1) % al.length]; this.ui.hint('Spectating <b>' + this.spec.name + '</b> &nbsp; click to switch'); };
    addEventListener('mousedown', this.specHandler = () => { if (this.state === 'spectate' && this.input.locked) this.specClick(); });
  }

  // ------------------------------------------------------------------ combat
  weaponStatsFor(it) { return weaponStats(it); }
  castBullet(owner, o, d, range) {
    let best = { t: range, kind: null, f: null, head: false, obj: null, n: null };
    const sh = raycastStatic(o.x, o.y, o.z, d.x, d.y, d.z, range);
    if (sh) best = { t: sh.t, kind: sh.kind, f: null, head: false, obj: sh.obj, n: new V3(sh.nx, sh.ny, sh.nz) };
    for (const f of this.fighters) {
      if (f === owner || !f.alive || f.state === 'bus' || f.state === 'lobby') continue;
      const dx = f.pos.x - o.x, dz = f.pos.z - o.z; if (dx * dx + dz * dz > (best.t + 2) * (best.t + 2)) continue;
      const h = rayFighter(o.x, o.y, o.z, d.x, d.y, d.z, best.t, f); if (h && h.t < best.t) best = { t: h.t, kind: 'fighter', f, head: h.head, obj: null, n: new V3(-d.x, -d.y, -d.z) };
    }
    return best;
  }
  shoot(f, it, st, aim) {
    const muzzle = f.muzzleWorld(new V3()), o = aim.o, base = aim.d;
    const isP = f.isPlayer, moving = Math.hypot(f.vel.x, f.vel.z) > 1.5, ads = this.isAiming(f);
    let spread = st.spread * DEG * (isP ? (ads ? 0.4 : 1) * (1 + f.recoil * 0.9) * (moving ? 1.35 : 1) * (f.crouch ? 0.7 : 1) : 1.5);
    if (st.rocket) {
      // aim at the world point under the crosshair
      const h = this.castBullet(f, o, base, 600), tp = o.clone().addScaledVector(base, h.t), dir = tp.clone().sub(muzzle).normalize();
      this.projectiles.push({ pos: muzzle.clone(), vel: dir.multiplyScalar(62), owner: f, dmg: st.dmg, splash: st.splash, life: 5 }); this.fx.muzzle(muzzle, dir, 2.2);
      for (let i = 0; i < 10; i++) this.fx.smoke.emit(muzzle.x, muzzle.y, muzzle.z, rr(-2, 2) - dir.x * 3, rr(-1, 2), rr(-2, 2) - dir.z * 3, 1, 0.5, 2.5, 0.8, 0.8, 0.8, 0.5, 0, 1);
      return;
    }
    const wname = st.name, right = new V3(), up = new V3();
    for (let i = 0; i < st.pellets; i++) {
      const a = Math.random() * 6.283, rad = Math.sqrt(Math.random()) * spread;
      right.set(-base.z, 0, base.x).normalize(); up.crossVectors(base, right).normalize();
      const d = base.clone().addScaledVector(right, Math.cos(a) * rad).addScaledVector(up, Math.sin(a) * rad).normalize();
      const h = this.castBullet(f, o, d, st.range), end = o.clone().addScaledVector(d, h.t);
      this.fx.tracer(muzzle, end, st.id === 'sniper' ? 0x9fe8ff : 0xffd27a, st.id === 'sniper' ? 0.07 : 0.035, st.id === 'sniper' ? 0.2 : 0.08);
      if (h.kind === 'fighter') {
        let dmg = st.dmg * (h.head ? (st.id === 'sniper' ? 2.5 : 1.9) : 1); const fall = st.pellets > 1 ? Math.pow(Math.max(0.1, 1 - h.t / st.range), 1.3) : clamp(1.12 - h.t / (st.range * 1.1), 0.5, 1); dmg *= fall;
        h.f.damage(Math.round(dmg), f, h.head, wname); this.fx.impact(end, h.n, 'player');
      } else if (h.kind) {
        if (h.kind === 'box' && h.obj && h.obj.owner && h.obj.owner.isStatic) this.damageStatic(h.obj.owner, st.dmg * 0.6, f); else if (h.kind === 'box' && h.obj && h.obj.owner && h.obj.owner.mesh) this.build.damage(h.obj.owner, st.dmg * st.pellets * 0.7 / Math.max(1, st.pellets) , f);
        if (i < 3 || st.pellets === 1) this.fx.impact(end, h.n, h.kind);
      }
    }
    this.fx.muzzle(muzzle, base, st.id === 'shotgun' ? 1.6 : st.id === 'sniper' ? 1.8 : 1);
  }
  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]; p.life -= dt; const step = p.vel.clone().multiplyScalar(dt), len = step.length(), d = step.clone().divideScalar(len || 1);
      this.fx.add.emit(p.pos.x, p.pos.y, p.pos.z, rr(-0.5, 0.5), rr(-0.5, 0.5), rr(-0.5, 0.5), 0.25, 0.8, 0.1, 4, 1.8, 0.4, 0.9); this.fx.smoke.emit(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, 1.0, 0.5, 1.8, 0.6, 0.6, 0.6, 0.4, 0, 1.5);
      const h = this.castBullet(p.owner, p.pos, d, len + 0.4);
      if (h.kind || p.life <= 0) { const at = h.kind ? p.pos.clone().addScaledVector(d, h.t) : p.pos.clone(); this.explode(at, p.owner, p.dmg, p.splash); this.projectiles.splice(i, 1); } else p.pos.add(step);
    }
  }
  explode(at, owner, dmg, radius) {
    this.fx.explosion(at, radius); this.build.explodeAt(at.x, at.y, at.z, radius, dmg, owner);
    boxes.query(at.x - radius, at.z - radius, at.x + radius, at.z + radius, (b) => { const o = b.owner; if (o && o.isStatic && !o.dead && Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z) < radius) this.damageStatic(o, dmg * 1.5, null); });
    for (const f of this.fighters) {
      if (!f.alive || f.state === 'bus') continue; const d = Math.hypot(f.pos.x - at.x, f.pos.y + 1 - at.y, f.pos.z - at.z); if (d > radius) continue;
      const a = Math.round(dmg * (1 - (d / radius) * 0.75) * (f === owner ? 0.5 : 1)); f.damage(a, owner, false, 'Rocket Launcher');
      const k = (1 - d / radius) * 12; const dx = f.pos.x - at.x, dz = f.pos.z - at.z, dl = Math.hypot(dx, dz) || 1; f.vel.x += dx / dl * k; f.vel.z += dz / dl * k; f.vel.y = Math.max(f.vel.y, k * 0.5); f.onGround = false;
    }
    if (this.player) { const d = at.distanceTo(this.player.pos); this.fx.shake = Math.max(this.fx.shake, clamp(1 - d / 60, 0, 1) * 0.8); }
  }
  pickaxeHit(f) {
    const isP = f.isPlayer; let o, d, range;
    if (isP) { o = this.camera.position.clone(); d = this.camDir.clone(); range = this.camera.position.distanceTo(f.pos) + 3.0; } else { const a = this.botAim(f); o = a.o; d = a.d; range = 3.0; }
    const h = this.castBullet(f, o, d, range), at = o.clone().addScaledVector(d, h.t);
    f.swingHit = true;
    if (!h.kind) return;
    if (h.kind === 'fighter') { h.f.damage(20, f, h.head, 'Pickaxe'); this.fx.impact(at, h.n, 'player'); return; }
    this.fx.impact(at, h.n || new V3(0, 1, 0), h.kind);
    if (h.kind === 'tree') {
      const t = h.obj; t.hp--; const rock = t.kind === 'rock', big = rock && t.r > 2.2, mat = rock ? (big ? 'metal' : 'stone') : 'wood', n = (rock ? 12 : 14) * 5;
      f.mats[mat] = Math.min(999, f.mats[mat] + n); this.fx.debris(at, rock ? [0.5, 0.5, 0.5] : [0.55, 0.38, 0.2], 7, 3);
      if (isP) { this.ui.toast(`+${n} ${BMAT[mat].name}`, 700); this.fx.shake = Math.max(this.fx.shake, 0.06); }
      if (t.hp <= 0) { this.world.killTree(t); this.fx.debris({ x: t.x, y: t.y0 + 2, z: t.z }, rock ? [0.5, 0.5, 0.5] : [0.3, 0.55, 0.25], 22, 6); this.fx.smoke.emit(t.x, t.y0 + 1, t.z, 0, 1, 0, 1, 1, 3, 0.5, 0.45, 0.35, 0.4, 0, 1); }
    } else if (h.kind === 'box' && h.obj && h.obj.owner && h.obj.owner.isStatic) {
      this.damageStatic(h.obj.owner, 55, f, true);
    } else if (h.kind === 'box' && h.obj && h.obj.owner && h.obj.owner.mesh) {
      const pc = h.obj.owner; if (this.build.damage(pc, 70, f)) { f.mats[pc.mat] = Math.min(999, f.mats[pc.mat] + 40); } else if (isP) { f.mats[pc.mat] = Math.min(999, f.mats[pc.mat] + 50); this.ui.toast(`+50 ${BMAT[pc.mat].name}`, 700); }
    }
  }
  damageStatic(o, amt, f, harvest = false) {
    if (!o || o.dead) return; o.hp -= amt; const col = { wood: [0.6, 0.42, 0.25], stone: [0.6, 0.6, 0.62], metal: [0.55, 0.62, 0.7] }[o.mat];
    this.fx.debris({ x: o.x, y: o.y, z: o.z }, col, harvest ? 5 : 3, 2);
    if (harvest && f) { const n = 30; f.mats[o.mat] = Math.min(999, f.mats[o.mat] + n); if (f.isPlayer) { this.ui.toast(`+${n} ${BMAT[o.mat].name}`, 600); this.fx.shake = Math.max(this.fx.shake, 0.05); } }
    if (o.hp <= 0) { o.dead = true; removeBox(o.box); hideRec(o.rec); this.fx.debris({ x: o.x, y: o.y, z: o.z }, col, 20, 5); this.fx.smoke.emit(o.x, o.y, o.z, 0, 1, 0, 1, 1, 3.5, 0.6, 0.6, 0.6, 0.4, 0, 1); if (harvest && f) { f.mats[o.mat] = Math.min(999, f.mats[o.mat] + 70); if (f.isPlayer) this.ui.toast(`+70 ${BMAT[o.mat].name}`, 700); } }
  }
  onDamage(victim, attacker, amount, head) {
    const p = this.player;
    if (attacker === p && victim !== p) {
      this.ui.hitmarker(head, victim.health <= 0);
      const v = new V3(victim.pos.x, victim.pos.y + 2.0, victim.pos.z).project(this.camera);
      if (v.z < 1) this.ui.damageNumber((v.x * 0.5 + 0.5) * innerWidth + rr(-14, 14), (-v.y * 0.5 + 0.5) * innerHeight, Math.round(amount), head);
    }
    if (victim === p) {
      let ang;
      if (attacker && attacker !== p) { const dx = attacker.pos.x - p.pos.x, dz = attacker.pos.z - p.pos.z; ang = angDiff(Math.atan2(dx, dz), this.yaw); }
      this.ui.hurt(ang); this.fx.shake = Math.max(this.fx.shake, 0.18);
    }
  }
  onDeath(victim, attacker, wname) {
    this.dropItems(victim);
    const placement = this.aliveCount() + 1; victim.placement = placement; victim.diedAt = this.matchTime;
    const atk = attacker && attacker !== victim ? attacker : null; if (atk) atk.kills++;
    const nm = (f) => (f === this.player ? `<b class="me">${f.name}</b>` : `<b>${f.name}</b>`);
    this.ui.killfeed(atk ? `${nm(atk)} <i>${wname}</i> ${nm(victim)}` : `${nm(victim)} <i>${wname === 'The Storm' ? 'was caught in the Storm' : 'was eliminated'}</i>`, victim === this.player || atk === this.player);
    for (let i = 0; i < 18; i++) this.fx.add.emit(victim.pos.x, victim.pos.y + 1, victim.pos.z, rr(-4, 4), rr(0, 5), rr(-4, 4), rr(0.4, 0.9), 0.25, 0.04, 3, 3, 3.5, 1, 8, 0.5);
    if (atk === this.player) this.ui.toast(`Eliminated ${victim.name}`, 2200);
    if (victim === this.player) {
      this.lastKiller = atk; this.input.endFrame(); this.buildMode = false; this.build.updateGhost(this.player, 'wall', false);
      setTimeout(() => { if (this.state === 'playing' && !this.player.alive) { this.endShown = true; this.input.unlock(); this.ui.showEnd('dead', { place: placement, by: atk ? atk.name : null, kills: this.player.kills, time: this.matchTime }); } }, 1800);
    }
    const alive = this.fighters.filter((f) => f.alive);
    if (alive.length <= 1 && this.state !== 'ended') this.endMatch(alive[0]);
  }
  endMatch(winner) {
    if (this.ended) return; this.ended = true;
    setTimeout(() => { this.ended = false; }, 500);
    if (winner === this.player) { this.state = 'playing'; this.endShown = true; this.victory = true; setTimeout(() => { this.input.unlock(); this.ui.showEnd('win', { place: 1, kills: this.player.kills, time: this.matchTime }); }, 2800); this.ui.msg('#1 VICTORY', 'Last one standing', 5000); this.confetti = 6; }
    else if (this.state === 'spectate') { this.endShown = true; this.input.unlock(); this.ui.showEnd('over', { place: this.player.placement || 2, kills: this.player.kills, time: this.matchTime }); }
  }

  // ------------------------------------------------------------------ loot
  // returns a y where a standing body fits at (x,z), or null if the spot is buried inside geometry
  freeSpot(x, y, z) {
    let ok = true, top = y;
    boxes.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5, (b) => { if (b.ramp) return; if (x > b.x0 - 0.4 && x < b.x1 + 0.4 && z > b.z0 - 0.4 && z < b.z1 + 0.4 && b.y1 > y + 0.1 && b.y0 < y + 1.8) { if (b.y1 - y < 1.1 && b.y1 - y > 0) top = Math.max(top, b.y1 + 0.05); else ok = false; } });
    if (!ok) return null; let bad = false;
    boxes.query(x - 0.5, z - 0.5, x + 0.5, z + 0.5, (b) => { if (b.ramp) return; if (x > b.x0 - 0.4 && x < b.x1 + 0.4 && z > b.z0 - 0.4 && z < b.z1 + 0.4 && b.y1 > top + 0.1 && b.y0 < top + 1.8) bad = true; });
    return bad ? null : top;
  }
  spawnItem(item, x, y, z) { const li = { item, x, y, z, taken: false, obj: null, ph: Math.random() * 6.28 }; this.items.push(li); return li; }
  dropItems(f) {
    const drop = (item) => { const a = Math.random() * 6.283, r = rr(0.6, 1.8), x = f.pos.x + Math.cos(a) * r, z = f.pos.z + Math.sin(a) * r; this.spawnItem(item, groundAt(x, z, f.pos.y + 1, 0.3).g + 0.05, x, z); };
    const spawn = (item) => { const a = Math.random() * 6.283, r = rr(0.6, 1.8), x = f.pos.x + Math.cos(a) * r, z = f.pos.z + Math.sin(a) * r; this.spawnItem(item, x, groundAt(x, z, f.pos.y + 1, 0.3).g, z); };
    for (const it of f.inv) if (it && it.id !== 'pickaxe') spawn({ ...it });
    for (const k in f.ammo) if (f.ammo[k] >= 6) spawn({ kind: 'ammo', id: k, count: Math.min(f.ammo[k], 40) });
  }
  pickupItem(f, li) {
    if (li.taken) return; const res = f.pickup(li.item);
    if (!res.ok) { if (f.isPlayer) this.ui.toast('Inventory full'); return; }
    if (res.rest) { li.item = res.rest; return; }
    f.grabT = 0.3; li.taken = true; if (li.obj) { this.scene.remove(li.obj); li.obj = null; }
    if (res.swapped && res.swapped.kind === 'weapon' && res.swapped.id !== 'pickaxe') this.spawnItem(res.swapped, f.pos.x + 0.9, f.pos.y, f.pos.z);
    if (f.isPlayer) { this.ui.toast(itemName(li.item)); this.fx.ring(f.pos.x, f.pos.y, f.pos.z, 1.2, 0xffffff, 0.3); }
    const i = this.items.indexOf(li); if (i >= 0 && this.items.length > 400) this.items.splice(i, 1);
  }
  openChest(c, f) {
    if (c.opened) return; c.open(); const tier = Math.min(3, c.tier + 1);
    const w = rollWeapon(tier), list = [w, rollAmmo(w.id), rollConsumable(tier)]; if (Math.random() < 0.5) list.push(rollWeapon(tier));
    list.forEach((it, i) => { const a = (i / list.length) * 6.283 + c.rot, x = c.x + Math.sin(a) * 1.5, z = c.z + Math.cos(a) * 1.5; const gy = groundAt(x, z, c.y + 1.5, 0.3).g; this.spawnItem(it, x, Math.max(gy, c.y - 0.05), z); });
    this.fx.ring(c.x, c.y, c.z, 2.5, 0xffd24a, 0.5); for (let i = 0; i < 24; i++) this.fx.add.emit(c.x, c.y + 0.8, c.z, rr(-3, 3), rr(2, 6), rr(-3, 3), rr(0.5, 1), 0.25, 0.05, 4, 3, 0.8, 1, 8, 0.6);
  }
  findLootFor(f, radius, w) {
    let best = null, bs = radius * radius * 1.5;
    const cur = f.inv.filter((x) => x && x.kind === 'weapon' && x.id !== 'pickaxe'), minR = cur.length ? Math.min(...cur.map((x) => RARITY_ORDER.indexOf(x.rarity))) : -1;
    for (const li of this.items) {
      if (li.taken || (w.bad && w.bad.has(li)) || Math.abs(li.y - f.pos.y) > 4.5) continue; const dx = li.x - f.pos.x, dz = li.z - f.pos.z, d = dx * dx + dz * dz; if (d > radius * radius) continue; const it = li.item; let s = d;
      if (w.needGun) { if (it.kind !== 'weapon') { if (it.kind === 'ammo') continue; s *= 3; } else s *= 0.6; }
      else if (it.kind === 'weapon') { if (cur.length >= 3 && RARITY_ORDER.indexOf(it.rarity) <= minR) continue; if (cur.length >= 3) s *= 1.4; }
      else if (it.kind === 'ammo') { if (!w.ammoLow || !cur.some((x) => WEAPONS[x.id].ammo === it.id)) continue; }
      else if (it.kind === 'consumable') { const c = CONSUMABLES[it.id]; if (!((c.heal && w.hurt) || (c.shield && w.noShield))) continue; }
      if (s < bs) { bs = s; best = { x: li.x, y: li.y, z: li.z, item: li.item }; best.li = li; }
    }
    for (const c of this.chests) { if (c.opened || (w.bad && w.bad.has(c)) || Math.abs(c.y - f.pos.y) > 4.5) continue; const dx = c.x - f.pos.x, dz = c.z - f.pos.z, d = (dx * dx + dz * dz) * (w.needGun ? 0.7 : 0.9); if (d < radius * radius && d < bs) { bs = d; best = { x: c.x, y: c.y, z: c.z, chest: c }; } }
    if (best && best.li) { best.item = best.li.item; }
    return best;
  }
  updateLoot(dt, force) {
    const cp = this.camera.position, show = 85 * 85, hide = 105 * 105;
    for (const li of this.items) {
      if (li.taken) { if (li.obj) { this.scene.remove(li.obj); li.obj = null; } continue; }
      const dx = li.x - cp.x, dz = li.z - cp.z, d = dx * dx + dz * dz;
      if (!li.obj && d < show) { li.obj = makeLootObj(this, li); this.scene.add(li.obj); } else if (li.obj && d > hide) { this.scene.remove(li.obj); li.obj = null; }
    }
    for (const c of this.chests) c.setVisible((c.x - cp.x) ** 2 + (c.z - cp.z) ** 2 < 130 * 130);
  }
  animateLoot(dt) {
    const t = this.time;
    for (const li of this.items) { const o = li.obj; if (!o) continue; o.userData.model.position.y = 0.95 + Math.sin(t * 2 + li.ph) * 0.1; o.userData.model.rotation.y += dt * 1.2; }
    if (this.confetti > 0) { this.confetti -= dt; const p = this.player; for (let i = 0; i < 3; i++) this.fx.confetti({ x: p.pos.x, y: p.pos.y, z: p.pos.z }); }
  }
}

// ======================================================================= helper objects
const $ = (id) => document.getElementById(id);
let beamTex = null, beamMats = {}, ringGeo = null, glowTexRef = null;
function makeLootObj(g, li) {
  const it = li.item, grp = new THREE.Group(); grp.position.set(li.x, li.y, li.z);
  const col = it.kind === 'weapon' ? RARITY[it.rarity].color : it.kind === 'consumable' ? CONSUMABLES[it.id].glow : AMMO[it.id].color;
  const model = itemModel(it); model.scale.setScalar(it.kind === 'weapon' ? (it.id === 'pickaxe' ? 1 : 1.35) : 1.5); if (it.kind === 'weapon') model.rotation.x = 0; const pivot = new THREE.Group(); pivot.add(model); if (it.kind === 'weapon') { model.position.z = -0.1; } grp.add(pivot); grp.userData.model = pivot;
  if (!ringGeo) { ringGeo = new THREE.RingGeometry(0.55, 0.75, 32); ringGeo.rotateX(-Math.PI / 2); }
  const key = 'r' + col; if (!beamMats[key]) beamMats[key] = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const ring = new THREE.Mesh(ringGeo, beamMats[key]); ring.position.y = 0.06; grp.add(ring);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.world.T.glow, color: col, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); glow.scale.set(1.6, 1.6, 1); glow.position.y = 0.95; grp.add(glow);
  const r = it.kind === 'weapon' ? RARITY_ORDER.indexOf(it.rarity) : 0;
  if (r >= 1 || it.kind === 'consumable') {
    if (!beamTex) { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d'); const gr = x.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 128); beamTex = new THREE.CanvasTexture(c); }
    const bk = 'b' + col; if (!beamMats[bk]) beamMats[bk] = new THREE.MeshBasicMaterial({ color: col, map: beamTex, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const h = 3 + r * 2.2, beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, h, 8, 1, true), beamMats[bk]); beam.position.y = h / 2; grp.add(beam);
  }
  return grp;
}

class Chest {
  constructor(g, s) {
    this.g = g; Object.assign(this, { x: s.x, y: s.y, z: s.z, rot: s.rot, tier: s.tier }); this.opened = false; this.t = 0;
    const grp = new THREE.Group(); grp.position.set(s.x, s.y, s.z); grp.rotation.y = s.rot;
    const wood = new THREE.MeshStandardMaterial({ map: g.world.T.woodDark, color: 0xb08050, roughness: 0.6 }), gold = new THREE.MeshStandardMaterial({ color: 0xffc23a, emissive: 0xffa010, emissiveIntensity: 0.96, metalness: 0.9, roughness: 0.25 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.2, 0.62, 0.78, 3, 0.05), wood); body.position.y = 0.31; body.castShadow = true; grp.add(body);
    for (const x of [-0.45, 0.45]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.64, 0.8), gold); b.position.set(x, 0.31, 0); grp.add(b); }
    this.lid = new THREE.Group(); this.lid.position.set(0, 0.62, -0.39);
    const lm = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 1.2, 16, 1, false, 0, Math.PI), wood); lm.rotation.set(0, 0, Math.PI / 2); lm.rotation.order = 'ZYX'; lm.rotation.y = Math.PI / 2; lm.position.z = 0.39; lm.castShadow = true; this.lid.add(lm);
    for (const x of [-0.45, 0.45]) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 16, 1, false, 0, Math.PI), gold); b.rotation.set(0, 0, Math.PI / 2); b.rotation.order = 'ZYX'; b.rotation.y = Math.PI / 2; b.position.set(x, 0, 0.39); this.lid.add(b); }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.06), gold); lock.position.set(0, -0.1, 0.8); this.lid.add(lock);
    grp.add(this.lid);
    const col = 0xffc23a; this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.world.T.glow, color: col, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); this.glow.scale.set(2.2, 2.2, 1); this.glow.position.y = 0.8; grp.add(this.glow);
    if (!beamTex) { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d'); const gr = x.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 128); beamTex = new THREE.CanvasTexture(c); }
    const bk = 'bc'; if (!beamMats[bk]) beamMats[bk] = new THREE.MeshBasicMaterial({ color: 0xffc23a, map: beamTex, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 9, 8, 1, true), beamMats[bk]); this.beam.position.y = 4.5; grp.add(this.beam);
    this.grp = grp; g.scene.add(grp);
  }
  setVisible(v) { this.grp.visible = v; }
  open() { this.opened = true; this.glow.visible = false; this.beam.visible = false; this.t = 0; }
  setCrack(v) { this.crack = v; }
  update(dt) { if (!this.opened && this.crack > 0) { this.lid.rotation.x = -this.crack * 0.35 + Math.sin(this.g.time * 40) * 0.02 * this.crack; } if (this.opened && this.t < 1) { this.t = Math.min(1, this.t + dt * 4); this.lid.rotation.x = -this.t * 1.9; } else if (!this.opened) this.glow.material.opacity = 0.75 + Math.sin(this.g.time * 3 + this.x) * 0.2; }
  dispose() { this.g.scene.remove(this.grp); }
}

// ======================================================================= lobby scene
class Lobby {
  constructor(g) {
    this.g = g; this.scene = new THREE.Scene(); this.rot = -0.4; this.drag = false; this.t = 0;
    const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256; const c = cv.getContext('2d'), gr = c.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#0a1230'); gr.addColorStop(0.55, '#1b2a62'); gr.addColorStop(1, '#3a2f7a'); c.fillStyle = gr; c.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(cv); bg.colorSpace = THREE.SRGBColorSpace; this.scene.background = bg; this.scene.fog = new THREE.Fog(0x1b2a62, 8, 26);
    this.cam = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 100); this.cam.position.set(0.0, 1.35, 6.4); this.cam.lookAt(1.0, 0.95, 0);
    this.scene.add(new THREE.HemisphereLight(0x9cb8ff, 0x3a2a60, 0.9));
    const key = new THREE.SpotLight(0xffffff, 90, 20, 0.5, 0.6, 1.5); key.position.set(2.5, 5, 4); key.target.position.set(1, 1, 0); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); this.scene.add(key, key.target);
    const rim1 = new THREE.PointLight(0x19f0ff, 25, 12, 2); rim1.position.set(-2.5, 2.2, -2.5); const rim2 = new THREE.PointLight(0xff4fa0, 22, 12, 2); rim2.position.set(4, 2, -2); this.scene.add(rim1, rim2); this.rims = [rim1, rim2];
    const plat = new THREE.Group(); plat.position.set(1.7, 0, 0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.1, 0.3, 48), new THREE.MeshStandardMaterial({ color: 0x1a2142, roughness: 0.25, metalness: 0.8 })); base.position.y = -0.15; base.receiveShadow = true; plat.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.045, 10, 64), new THREE.MeshStandardMaterial({ color: 0x19f0ff, emissive: 0x19f0ff, emissiveIntensity: 0.96 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.0; plat.add(ring); this.ring = ring;
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.02, 8, 64), new THREE.MeshStandardMaterial({ color: 0xff4fa0, emissive: 0xff4fa0, emissiveIntensity: 0.84 })); ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.01; plat.add(ring2);
    this.scene.add(plat); this.plat = plat;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: g.world.T.glow, color: 0x4a7aff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.set(14, 9, 1); glow.position.set(2, 2.5, -5); this.scene.add(glow);
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.2 + Math.random() * 0.35), new THREE.MeshStandardMaterial({ color: 0x19f0ff, emissive: [0x19f0ff, 0xff4fa0, 0xb44bff][i % 3], emissiveIntensity: 1.2, roughness: 0.2 })); s.position.set(-3 + Math.random() * 9, 0.5 + Math.random() * 3.5, -4 - Math.random() * 3); s.userData.s = Math.random() * 3; this.scene.add(s); (this.shards = this.shards || []).push(s); }
    const n = 140, pg = new THREE.BufferGeometry(), pp = new Float32Array(n * 3); for (let i = 0; i < n; i++) { pp[i * 3] = rr(-6, 8); pp[i * 3 + 1] = rr(0, 6); pp[i * 3 + 2] = rr(-6, 3); }
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3)); this.dust = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, color: 0xaad8ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })); this.scene.add(this.dust);
    this.setSkin(SKINS.find((s) => s.id === g.settings.skin) || SKINS[0]);
  }
  setSkin(skin) {
    if (this.char) this.scene.remove(this.char.root);
    this.char = buildCharacter(skin); this.char.root.position.set(1.7, 0.0, 0); this.scene.add(this.char.root);
    this.emoteT = 0;
    this.rims[0].color.setHex(skin.trim); this.ring.material.color.setHex(skin.trim); this.ring.material.emissive.setHex(skin.trim);
    this.char.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  }
  update(dt) {
    this.t += dt; const c = this.char;
    c.root.rotation.y += (this.rot - c.root.rotation.y) * Math.min(1, dt * 8); if (!this.drag) this.rot += dt * 0.25;
    animateChar(c, { mode: 'ground', speed: 0, onGround: true, holding: false, weapon: null, aimPitch: 0, swing: 0 }, dt);
    this.ring.material.emissiveIntensity = 1.5 + Math.sin(this.t * 2) * 0.4;
    for (const s of this.shards) { s.rotation.x += dt * 0.5; s.rotation.y += dt * 0.7; s.position.y += Math.sin(this.t + s.userData.s) * dt * 0.1; }
    const p = this.dust.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) + dt * 0.15; if (y > 6) y = 0; p.setY(i, y); } p.needsUpdate = true;
  }
}
