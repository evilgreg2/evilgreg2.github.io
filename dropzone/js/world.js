// World: sky, terrain, water, vegetation, materials, POIs, dynamic lamp lights and ambient effects.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeTextures } from './textures.js';
import { heightAt, POIS, roadDist, MAP_R, WATER_Y, slopeAt } from './terrain.js';
import { trees as treeHash, addBox, boxes } from './physics.js';
import { buildPOIs, buildSettlements, planSettlements } from './structures.js';
import { srand, fbm, smoothstep, clamp, lerp, rr } from './util.js';

const tick = () => new Promise((r) => setTimeout(r, 0));
export const SUN_DIR = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 38), THREE.MathUtils.degToRad(150));

export class World {
  constructor(scene, renderer, quality) {
    this.scene = scene; this.renderer = renderer; this.quality = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.lamps = []; this.chestSpawns = []; this.lootSpawns = []; this.torches = []; this.steam = []; this.crystals = [];
    this.treeObjs = []; this.time = 0; this.lampTimer = 0;
  }

  async build(progress = () => {}) {
    const T = (this.T = makeTextures());
    this.makeMaterials(T); progress('Painting the sky', 0.08); await tick();
    this.makeSky(); progress('Raising the island', 0.18); await tick();
    this.makeTerrain(T); progress('Filling the ocean', 0.34); await tick();
    this.makeWater(T); this.makeClouds(T); progress('Planting forests', 0.44); await tick();
    planSettlements(this); this.makeVegetation(); progress('Building towns and landmarks', 0.6); await tick();
    buildPOIs(this); buildSettlements(this); this.rebuildTerrain(T); this.cullVegetation(); this.makeGroundDetail(); progress('Finishing touches', 0.92); await tick();
    this.makeLampLights();
    progress('Ready', 1);
  }

  // ------------------------------------------------------------ materials
  makeMaterials(T) {
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.02, envMapIntensity: 0.45, ...o });
    const m = (this.mats = {});
    m.wood = std({ map: T.wood }); m.woodDark = std({ map: T.woodDark });
    m.woodBlue = std({ map: T.wood, color: 0x8fb8d8 }); m.woodCream = std({ map: T.wood, color: 0xf2e6c4 });
    m.woodGreen = std({ map: T.wood, color: 0x8fc79a }); m.woodRed = std({ map: T.wood, color: 0xc4574a });
    m.stone = std({ map: T.stone }); m.brick = std({ map: T.brick }); m.concrete = std({ map: T.concrete });
    m.roof = std({ map: T.roof, roughness: 0.75, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }); m.roofDark = std({ map: T.roof, color: 0x8a8a9a, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
    m.metal = std({ map: T.metal, roughness: 0.5, metalness: 0.5 }); m.plate = std({ map: T.plate, roughness: 0.45, metalness: 0.6 });
    m.facade = std({ map: T.facade, emissiveMap: T.facadeEm, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.4, metalness: 0.3 });
    m.glass = new THREE.MeshStandardMaterial({ color: 0x9fd2ff, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.4, depthWrite: false });
    m.trimWhite = std({ map: T.wood, color: 0xfff3e0, roughness: 0.7 });
    m.dark = std({ color: 0x2a2c31, roughness: 0.5, metalness: 0.5 });
    m.asphalt = std({ map: T.concrete, color: 0x3a3c44, roughness: 0.9 }); m.lineY = std({ color: 0xffd23a, emissive: 0xffa800, emissiveIntensity: 0.6 });
    m.snow = std({ color: 0xf4f8ff, roughness: 0.6 }); m.silo = std({ map: T.metal, color: 0xd8dde4, metalness: 0.5, roughness: 0.4 });
    m.hay = std({ map: T.crop, color: 0xd8b060 }); m.fabric = std({ color: 0xc8553c, side: THREE.DoubleSide });
    m.bannerRed = std({ color: 0xb02828, side: THREE.DoubleSide, emissive: 0x300000 });
    const cont = (c) => std({ map: T.container, color: c, roughness: 0.5, metalness: 0.5 });
    m.cRed = cont(0xc23b2e); m.cBlue = cont(0x2e6fc2); m.cOrange = cont(0xe38a22); m.cGreen = cont(0x3a9a52); m.cYellow = cont(0xe0c02a); m.cWhite = cont(0xe8eef2);
    m.cranes = std({ color: 0xe0a21c, roughness: 0.45, metalness: 0.5 });
    m.fire = new THREE.MeshStandardMaterial({ color: 0xff9a30, emissive: 0xff7a10, emissiveIntensity: 1.14 });
    m.neonPink = new THREE.MeshStandardMaterial({ color: 0xff3df0, emissive: 0xff3df0, emissiveIntensity: 1.22 });
    m.neonCyan = new THREE.MeshStandardMaterial({ color: 0x19f0ff, emissive: 0x19f0ff, emissiveIntensity: 1.22 });
    m.neonGreen = new THREE.MeshStandardMaterial({ color: 0x66ff99, emissive: 0x44ff88, emissiveIntensity: 1.14 });
    m.waterGlow = new THREE.MeshStandardMaterial({ color: 0x3aa8e0, emissive: 0x1a78c0, emissiveIntensity: 0.8, roughness: 0.1, metalness: 0.2 });
    m.core = new THREE.MeshStandardMaterial({ color: 0x66ff99, emissive: 0x33ff77, emissiveIntensity: 1.33, roughness: 0.2, transparent: true, opacity: 0.92 });
    m.ore = std({ color: 0x8a7a6a, roughness: 0.95 }); m.dirtPile = std({ color: 0xb06a30, roughness: 1 });
    m.cropMat = std({ map: T.crop.clone(), color: 0xffffff }); m.cropMat.map.needsUpdate = true;
    const lamps = new Map();
    m.lampFor = (c) => { let x = lamps.get(c); if (!x) lamps.set(c, (x = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.22 }))); return x; };
  }
  addDeco(mat, geo, x, y, z, rotY = 0, receive = true) {
    const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.rotation.y = rotY; o.castShadow = true; o.receiveShadow = receive; this.group.add(o); return o;
  }
  addCrystal(x, y, z, h, color, core) {
    const key = 'cry' + color; this.mats[key] = this.mats[key] || new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.91, roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.95 });
    const mat = this.mats[key]; if (!this.crystals.includes(mat)) this.crystals.push(mat);
    const grp = new THREE.Group(); grp.position.set(x, y - 0.3, z); grp.rotation.set(rr(-0.15, 0.15), srand() * 6, rr(-0.15, 0.15));
    for (let i = 0; i < 3; i++) {
      const hh = i === 0 ? h : h * (0.4 + srand() * 0.3), g = new THREE.OctahedronGeometry(1, 0); g.scale(hh * 0.28, hh, hh * 0.28);
      const o = new THREE.Mesh(g, mat); o.position.set(i === 0 ? 0 : (srand() - 0.5) * h * 0.5, hh * 0.9, i === 0 ? 0 : (srand() - 0.5) * h * 0.5); o.rotation.set((srand() - 0.5) * 0.5, 0, (srand() - 0.5) * 0.5); o.castShadow = true; grp.add(o);
    }
    this.group.add(grp);
    addBox(x - h * 0.16, y - 0.3, z - h * 0.16, x + h * 0.16, y + h * 1.2, z + h * 0.16);
    if (h > 2.6) this.lamps.push({ x, y: y + h * 0.6, z, color });
  }

  // ------------------------------------------------------------ sky
  makeSky() {
    const sky = new Sky(); sky.scale.setScalar(6000);
    const u = sky.material.uniforms;
    u.turbidity.value = 1.6; u.rayleigh.value = 2.3; u.mieCoefficient.value = 0.003; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(SUN_DIR);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4800, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sunDir: { value: SUN_DIR.clone() } },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 sunDir; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD); float h = max(d.y, 0.0);
          vec3 hor = vec3(0.50, 0.76, 1.0), mid = vec3(0.13, 0.46, 0.92), top = vec3(0.035, 0.24, 0.78);
          vec3 c = mix(hor, mid, smoothstep(0.0, 0.22, h)); c = mix(c, top, smoothstep(0.18, 0.85, h));
          float sd = max(dot(d, normalize(sunDir)), 0.0);
          c += vec3(1.0, 0.82, 0.5) * (pow(sd, 18.0) * 0.35 + pow(sd, 220.0) * 0.8 + pow(sd, 3000.0) * 6.0);
          c = mix(c, hor * 1.05, smoothstep(0.0, -0.06, d.y));
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    dome.renderOrder = -10; dome.frustumCulled = false; this.scene.add(dome); this.sky = dome;
    const envScene = new THREE.Scene(); const sk2 = new Sky(); sk2.scale.setScalar(6000); Object.keys(u).forEach((k) => { sk2.material.uniforms[k].value = u[k].value; }); envScene.add(sk2);
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(envScene, 0, 0.1, 8000).texture; pm.dispose();
    this.scene.fog = new THREE.FogExp2(0xcfe9ff, 0.00036);
  }

  // ------------------------------------------------------------ terrain
  makeTerrain(T) {
    const S = 1500, N = 300, step = S / N, V = N + 1;
    const hs = new Float32Array(V * V);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) hs[j * V + i] = heightAt(-S / 2 + i * step, -S / 2 + j * step);
    const pos = new Float32Array(V * V * 3), nor = new Float32Array(V * V * 3), col = new Float32Array(V * V * 3), uv = new Float32Array(V * V * 2);
    const c = new THREE.Color(), tmp = new THREE.Color();
    const setC = (r, g, b) => c.setRGB(r, g, b, THREE.SRGBColorSpace);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const x = -S / 2 + i * step, z = -S / 2 + j * step, h = hs[j * V + i], k = j * V + i;
      const hl = hs[j * V + Math.max(0, i - 1)], hr = hs[j * V + Math.min(N, i + 1)], hu = hs[Math.max(0, j - 1) * V + i], hd = hs[Math.min(N, j + 1) * V + i];
      const nx = hl - hr, nz = hu - hd, ny = 2 * step, nl = Math.hypot(nx, ny, nz);
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z; nor[k * 3] = nx / nl; nor[k * 3 + 1] = ny / nl; nor[k * 3 + 2] = nz / nl;
      uv[k * 2] = x / 14; uv[k * 2 + 1] = z / 14;
      const slope = Math.hypot(nx, nz) / ny;
      // base grass
      const n1 = fbm(x * 0.012, z * 0.012, 3), n2 = fbm(x * 0.05 + 9, z * 0.05, 2);
      const n3 = fbm(x * 0.022 + 40, z * 0.022 - 20, 3); let r = lerp(0.34, 0.58, n1) + (n3 - 0.5) * 0.12, g = lerp(0.68, 0.86, n1) - n2 * 0.09 + (n3 - 0.5) * 0.1, b = lerp(0.16, 0.26, n1);
      const dry = smoothstep(0.55, 0.75, fbm(x * 0.006 + 3, z * 0.006 + 8, 3));
      r = lerp(r, 0.78, dry * 0.5); g = lerp(g, 0.8, dry * 0.4); b = lerp(b, 0.3, dry * 0.4);
      // sand
      const sand = 1 - smoothstep(1.2, 3.4, h + n2 * 1.0);
      r = lerp(r, 0.96, sand); g = lerp(g, 0.88, sand); b = lerp(b, 0.64, sand);
      if (h < 0.2) { const w = smoothstep(0.2, -1.4, h); r = lerp(r, 0.55, w); g = lerp(g, 0.82, w); b = lerp(b, 0.74, w); }
      // rock & snow
      const rock = smoothstep(0.62, 1.05, slope); r = lerp(r, 0.62, rock); g = lerp(g, 0.56, rock); b = lerp(b, 0.5, rock);
      const snow = smoothstep(40, 52, h + n2 * 6) * (1 - rock * 0.55); r = lerp(r, 0.95, snow); g = lerp(g, 0.97, snow); b = lerp(b, 1.0, snow);
      // roads and pads
      const rd = roadDist(x, z), road = (1 - smoothstep(2.2, 4.4, rd)) * (h > 0.5 ? 1 : 0) * (1 - snow * 0.3);
      r = lerp(r, 0.86, road * 0.85); g = lerp(g, 0.72, road * 0.85); b = lerp(b, 0.48, road * 0.85);
      for (const p of POIS) {
        const d = Math.hypot(x - p.x, z - p.z), w = 1 - smoothstep(p.flatR * 0.85, p.flatR + p.fall * 0.5, d);
        if (w > 0) { r = lerp(r, p.pad[0], w * 0.92); g = lerp(g, p.pad[1], w * 0.92); b = lerp(b, p.pad[2], w * 0.92); }
      }
      setC(r, g, b); col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = new Uint32Array(N * N * 6); let q = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * V + i, b = a + 1, cc = a + V, d = cc + 1; idx[q++] = a; idx[q++] = cc; idx[q++] = b; idx[q++] = b; idx[q++] = cc; idx[q++] = d; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.MeshStandardMaterial({ map: T.ground, bumpMap: T.groundBump, bumpScale: 1.6, vertexColors: true, roughness: 0.96, metalness: 0, envMapIntensity: 0.35 });
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; this.group.add(mesh); this.terrain = mesh; this.terrainHeights = { hs, N, S };
  }

  // houses flatten the ground under them (addFlat), so rebuild the mesh and re-seat the vegetation on the new surface
  rebuildTerrain(T) {
    if (this.terrain) { this.group.remove(this.terrain); this.terrain.geometry.dispose(); this.terrain.material.dispose(); }
    this.makeTerrain(T);
    const IM = this.IM; let n = 0;
    for (const o of this.treeObjs) {
      const h = heightAt(o.x, o.z), old = o.gy + 0.15, dy = h - old; if (Math.abs(dy) < 0.03) continue;
      o.mat.elements[13] += dy; o.gy += dy; o.y0 += dy; o.y1 += dy; IM[o.type].setMatrixAt(o.i, o.mat); n++;
    }
    for (const im of Object.values(IM)) im.instanceMatrix.needsUpdate = true;
  }
  // grass tufts, wildflowers and pebbles scattered over the meadows (kept off roads, pads and building footprints)
  makeGroundDetail() {
    const mk = (geo, mat, n) => { const im = new THREE.InstancedMesh(geo, mat, n); im.count = 0; im.frustumCulled = false; im.receiveShadow = false; this.group.add(im); return im; };
    const blade = (ang, lean, hgt, wid, c0, c1) => {
      const g = new THREE.BufferGeometry(), ca = Math.cos(ang), sa = Math.sin(ang), px = -sa * wid, pz = ca * wid;
      const p = [-px, 0, -pz, px, 0, pz, ca * lean, hgt, sa * lean], c = [...c0, ...c0, ...c1];
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals();
      for (let i = 0; i < 3; i++) { g.attributes.normal.setXYZ(i, 0, 1, 0); }
      return g;
    };
    const parts = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283 + (i % 2) * 0.4, h = 0.5 + (i % 3) * 0.22; parts.push(blade(a, 0.2 + (i % 2) * 0.12, h, 0.09, [0.2, 0.42, 0.1], [0.62, 0.86, 0.3])); }
    const merge = (list) => { let n = 0; for (const g of list) n += g.attributes.position.count; const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3); let o = 0; for (const g of list) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); C.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; } const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.BufferAttribute(P, 3)); m.setAttribute('normal', new THREE.BufferAttribute(N, 3)); m.setAttribute('color', new THREE.BufferAttribute(C, 3)); return m; };
    const tuftGeo = merge(parts);
    const tuftMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95, envMapIntensity: 0.3 });
    // flower: stem + bloom
    const fl = []; { const st = new THREE.CylinderGeometry(0.015, 0.015, 0.4, 4).toNonIndexed(); st.translate(0, 0.2, 0); const sc = new Float32Array(st.attributes.position.count * 3); for (let i = 0; i < sc.length; i += 3) { sc[i] = 0.2; sc[i + 1] = 0.5; sc[i + 2] = 0.15; } st.setAttribute('color', new THREE.BufferAttribute(sc, 3)); fl.push(st);
      const hd = new THREE.OctahedronGeometry(0.1, 0).toNonIndexed(); hd.translate(0, 0.44, 0); hd.scale(1, 0.6, 1); const hc = new Float32Array(hd.attributes.position.count * 3).fill(1); hd.setAttribute('color', new THREE.BufferAttribute(hc, 3)); fl.push(hd); }
    const flowerGeo = merge(fl.map((g) => { if (!g.attributes.normal) g.computeVertexNormals(); return g; }));
    const peb = new THREE.DodecahedronGeometry(0.22, 0).toNonIndexed(); peb.scale(1, 0.55, 1); peb.setAttribute('color', new THREE.BufferAttribute(new Float32Array(peb.attributes.position.count * 3).fill(0.75), 3));
    const NT = 11000, NF = 2600, NP = 1400;
    const tufts = mk(tuftGeo, tuftMat, NT), flowers = mk(flowerGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), NF), pebs = mk(peb, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: 0x9a9690 }), NP);
    const d = new THREE.Object3D(), col = new THREE.Color();
    const fcols = [0xffe14a, 0xff6a8a, 0xffffff, 0xb07bff, 0xff9a3c, 0x5ac8ff];
    const ok = (x, z, h) => {
      if (h < 1.6 || h > 30) return false; if (roadDist(x, z) < 2.6) return false;
      for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR + 6) return false;
      for (const q of this.occ || []) if (Math.hypot(x - q.x, z - q.z) < q.r) return false;
      return slopeAt(x, z) < 0.7;
    };
    let tries = 0;
    while ((tufts.count < NT || flowers.count < NF || pebs.count < NP) && tries++ < 90000) {
      const a = srand() * 6.283, rr2 = Math.sqrt(srand()) * (MAP_R + 10), x = Math.cos(a) * rr2, z = Math.sin(a) * rr2, h = heightAt(x, z);
      if (!ok(x, z, h)) continue;
      const cl = fbm(x * 0.03 + 5, z * 0.03 - 9, 2), roll = srand();
      if (roll < 0.62 + cl * 0.2 && tufts.count < NT) {
        for (let k = 0; k < 3 && tufts.count < NT; k++) { const xx = x + (srand() - 0.5) * 2.4, zz = z + (srand() - 0.5) * 2.4, hh = heightAt(xx, zz); if (hh < 1.6) continue; d.position.set(xx, hh - 0.03, zz); d.rotation.set(0, srand() * 6.28, 0); d.scale.setScalar(0.8 + srand() * 0.9); d.updateMatrix(); tufts.setMatrixAt(tufts.count, d.matrix); col.setRGB(0.8 + srand() * 0.35, 0.85 + srand() * 0.3, 0.7 + srand() * 0.3); tufts.setColorAt(tufts.count++, col); }
      } else if (roll < 0.9 && flowers.count < NF && cl > 0.45) {
        const c = fcols[Math.floor(srand() * fcols.length)];
        for (let k = 0; k < 4 && flowers.count < NF; k++) { const xx = x + (srand() - 0.5) * 2, zz = z + (srand() - 0.5) * 2, hh = heightAt(xx, zz); d.position.set(xx, hh - 0.02, zz); d.rotation.set(0, srand() * 6.28, 0); d.scale.setScalar(0.9 + srand() * 0.7); d.updateMatrix(); flowers.setMatrixAt(flowers.count, d.matrix); col.setHex(c); flowers.setColorAt(flowers.count++, col); }
      } else if (pebs.count < NP) {
        d.position.set(x, h + 0.02, z); d.rotation.set(srand(), srand() * 6.28, srand() * 0.4); d.scale.setScalar(0.6 + srand() * 1.3); d.updateMatrix(); pebs.setMatrixAt(pebs.count, d.matrix); col.setScalar(0.85 + srand() * 0.3); pebs.setColorAt(pebs.count++, col);
      }
    }
    // dirt-path edge pebbles
    for (const im of [tufts, flowers, pebs]) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    this.detail = [tufts, flowers, pebs];
  }
  makeWater(T) {
    const n = T.waterN; n.repeat.set(260, 260);
    const mat = new THREE.MeshStandardMaterial({ color: 0x27c4dc, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0.86, normalMap: n, normalScale: new THREE.Vector2(0.7, 0.7), envMapIntensity: 1.6 });
    const w = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), mat); w.rotation.x = -Math.PI / 2; w.position.y = WATER_Y; w.receiveShadow = false; this.group.add(w); this.water = w;
  }

  makeClouds(T) {
    this.clouds = [];
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.cloud, color: new THREE.Color(1.7, 1.7, 1.8), transparent: true, opacity: 0.95, depthWrite: false, fog: false }));
      const a = srand() * 6.28, d = 150 + srand() * 1100; s.position.set(Math.cos(a) * d, 300 + srand() * 140, Math.sin(a) * d);
      const k = 180 + srand() * 260; s.scale.set(k, k * 0.42, 1); this.group.add(s); this.clouds.push(s);
    }
  }

  // ------------------------------------------------------------ vegetation
  makeVegetation() {
    const col = (geo, hex) => { const g = geo.index ? geo.toNonIndexed() : geo; const n = g.attributes.position.count, a = new Float32Array(n * 3), c = new THREE.Color(hex); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g; };
    const mv = (g, x, y, z) => { g.translate(x, y, z); return g; };
    // pine
    const paint = (geo, fn) => {
      const g = geo.index ? geo.toNonIndexed() : geo; g.computeVertexNormals(); const pa = g.attributes.position, na = g.attributes.normal, a = new Float32Array(pa.count * 3), c = new THREE.Color();
      for (let i = 0; i < pa.count; i++) { fn(c, pa.getX(i), pa.getY(i), pa.getZ(i), na.getX(i), na.getY(i), na.getZ(i)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
    };
    const jag = (geo, amt, seed) => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + (fbm(p.getX(i) * 1.7 + seed, p.getZ(i) * 1.7 + p.getY(i) * 1.3, 2) - 0.5) * amt; p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } return geo; };
    // pine: trunk + five ragged tiers, dark underside to bright tips
    const pineParts = [paint(mv(new THREE.CylinderGeometry(0.15, 0.3, 2.8, 8, 2), 0, 1.4, 0), (c, x, y) => c.set(0x6a4528).lerp(new THREE.Color(0x8a6038), Math.min(1, y / 3)))];
    [[2.3, 2.6, 2.4], [1.95, 2.5, 3.6], [1.55, 2.4, 4.8], [1.15, 2.2, 5.9], [0.72, 2.0, 6.9]].forEach(([rad, h, y], k) => {
      const g = jag(new THREE.ConeGeometry(rad, h, 14, 3), 0.28, k * 7.1); mv(g, 0, y + h / 2 - 0.2, 0);
      pineParts.push(paint(g, (c, x, yy, z) => { const t = Math.max(0, Math.min(1, (yy - y) / h)); c.set(0x2f8f45).lerp(new THREE.Color(0x6fd05e), t * 0.8 + k * 0.03); c.multiplyScalar(0.82 + fbm(x * 3 + k, z * 3, 2) * 0.35); }));
    });
    const pine = mergeGeometries(pineParts);
    // oak: forked trunk and a canopy of noisy blobs, lighter on top
    const oakParts = [paint(mv(new THREE.CylinderGeometry(0.2, 0.42, 3.4, 8, 2), 0, 1.7, 0), (c, x, y) => c.set(0x73482a).lerp(new THREE.Color(0x92643a), Math.min(1, y / 3.4)))];
    for (const [bx, bz, tilt] of [[0.5, 0.2, 0.6], [-0.5, -0.3, -0.6]]) { const br = new THREE.CylinderGeometry(0.1, 0.2, 1.8, 6); br.translate(0, 0.9, 0); br.rotateZ(tilt * Math.sign(bx)); br.translate(bx * 0.3, 2.9, bz * 0.3); oakParts.push(paint(br, (c) => c.set(0x7a4f2e))); }
    for (const [x, y, z, r2] of [[0, 5.0, 0, 2.4], [1.7, 4.3, 0.7, 1.75], [-1.6, 4.4, -0.8, 1.8], [0.3, 6.3, 0.3, 1.6], [-0.4, 4.0, 1.7, 1.5], [0.9, 5.3, -1.5, 1.4]]) {
      const g = new THREE.IcosahedronGeometry(r2, 2); const q = g.attributes.position; for (let i = 0; i < q.count; i++) { const k = 0.86 + fbm(q.getX(i) * 1.3 + x * 3, q.getZ(i) * 1.3 + q.getY(i) + z, 3) * 0.32; q.setXYZ(i, q.getX(i) * k, q.getY(i) * k * 0.9, q.getZ(i) * k); }
      g.translate(x, y, z); oakParts.push(paint(g, (c, vx, vy, vz, nx, ny) => { c.set(0x4fae34).lerp(new THREE.Color(0xa6ec55), Math.max(0, ny) * 0.7 + (vy - 3.5) * 0.05); c.multiplyScalar(0.85 + fbm(vx * 2.4, vz * 2.4 + vy, 2) * 0.35); }));
    }
    const oak = mergeGeometries(oakParts);
    const palmParts = [];
    for (let i = 0; i < 5; i++) { const g = new THREE.CylinderGeometry(0.17 - i * 0.012, 0.2 - i * 0.012, 1.4, 6); g.rotateZ(0.05 * i); palmParts.push(col(mv(g, Math.sin(i * 0.22) * 0.3 * i * 0.4, 0.7 + i * 1.35, 0), 0x8a6a42)); }
    for (let i = 0; i < 8; i++) { const g = new THREE.BoxGeometry(0.7, 0.05, 3.2); g.translate(0, 0, 1.6); g.rotateX(0.35); g.rotateY((i / 8) * 6.28); palmParts.push(col(mv(g, 0.9, 6.8, 0), i % 2 ? 0x4fc044 : 0x66d556)); }
    const palm = mergeGeometries(palmParts);
    const rg = new THREE.IcosahedronGeometry(1, 3); { const p = rg.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.74 + fbm(x * 1.9 + 3, z * 1.9 + y * 1.6, 3) * 0.6 + Math.abs(fbm(x * 5 + 9, z * 5 + y * 5, 2) - 0.5) * 0.35; p.setXYZ(i, x * k, Math.max(-0.15, y * k * 0.78), z * k); } }
    const rock = paint(rg, (c, x, y, z, nx, ny) => { const f = fbm(x * 4 + 5, z * 4 + y * 3, 3); c.set(0x9a948c).lerp(new THREE.Color(0xc3bcb0), f * 0.8); c.multiplyScalar(0.8 + y * 0.12); if (ny > 0.62 && y > 0.2) c.lerp(new THREE.Color(0x6cc04a), Math.min(0.7, (ny - 0.62) * 2.2)); });
    const mk = (geo, max, rough = 0.9) => { const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, flatShading: false, envMapIntensity: 0.4 }), max); im.castShadow = true; im.receiveShadow = true; im.count = 0; this.group.add(im); return im; };
    const IM = { pine: mk(pine, 5200), oak: mk(oak, 3600), palm: mk(palm, 1100), rock: mk(rock, 900) };
    this.IM = IM; this.instData = { pine: [], oak: [], palm: [], rock: [] };
    const dummy = new THREE.Object3D(), tint = new THREE.Color();
    const place = (kind, x, z, y, s, hFrac, rad, hp, whiten = 0) => {
      const im = IM[kind], i = im.count++; dummy.position.set(x, y - 0.15, z); dummy.rotation.set(0, srand() * 6.28, kind === 'rock' ? srand() * 0.3 : 0);
      if (kind === 'rock') dummy.scale.set(s * (1 + srand() * 0.6), s * (0.8 + srand() * 0.7), s * (1 + srand() * 0.6)); else dummy.scale.setScalar(s);
      dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix);
      tint.setRGB(0.85 + srand() * 0.3, 0.85 + srand() * 0.3, 0.85 + srand() * 0.3); if (whiten) tint.lerp(new THREE.Color(1.8, 1.9, 2.0), whiten); im.setColorAt(i, tint);
      const rk = kind === 'rock', o = { kind: rk ? 'rock' : 'tree', type: kind, i, x, z, gy: y - 0.15, top: rk ? dummy.scale.y * 0.95 : 0, r: rk ? (dummy.scale.x + dummy.scale.z) * 0.5 * 0.95 : rad * s, y0: y - 0.5, y1: y + (kind === 'rock' ? 2.2 * s : 7 * s), alive: true, hp, hp0: hp, mat: dummy.matrix.clone(), x0: x - rad * s, x1: x + rad * s, z0: z - rad * s, z1: z + rad * s };
      if (rk) { o.x0 = x - o.r; o.x1 = x + o.r; o.z0 = z - o.r; o.z1 = z + o.r; }
      treeHash.insert(o); this.treeObjs.push(o); this.instData[kind].push(o);
    };
    const poiBlock = (x, z) => { for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR + p.fall * 0.7) return true; return false; };
    for (let gx = -MAP_R - 40; gx < MAP_R + 40; gx += 6.3) for (let gz = -MAP_R - 40; gz < MAP_R + 40; gz += 6.3) {
      const x = gx + (srand() - 0.5) * 8, z = gz + (srand() - 0.5) * 8, h = heightAt(x, z);
      if (h < 1.3 || poiBlock(x, z) || roadDist(x, z) < 5) continue;
      const dens = fbm(x * 0.012 + 40, z * 0.012 + 11, 4); if (dens < 0.5 - (h < 6 ? 0.04 : 0) || srand() > (dens - 0.4) * 2.2) continue;
      if (slopeAt(x, z) > 0.75) continue;
      const white = smoothstep(34, 48, h);
      if (h > 54) continue;
      if (h < 4.4 && h > 1.3) { if (srand() < 0.75) place('palm', x, z, h, 0.8 + srand() * 0.5, 7, 0.4, 6); }
      else if (h < 20 && srand() < 0.6) place('oak', x, z, h, 0.8 + srand() * 0.6, 6, 0.45, 6, 0);
      else place('pine', x, z, h, 0.8 + srand() * 0.7, 8, 0.4, 6, white);
    }
    for (let k = 0; k < 900; k++) {
      const a = srand() * 6.28, d = Math.sqrt(srand()) * (MAP_R + 20), x = Math.cos(a) * d, z = Math.sin(a) * d, h = heightAt(x, z);
      if (h < -0.2 || poiBlock(x, z) || roadDist(x, z) < 6) continue; if (h < 3 && srand() < 0.5) continue;
      const big = srand() < 0.2 ? 2.4 : 0.9 + srand() * 0.9; place('rock', x, z, h, big, 1, 1.1, big > 2 ? 18 : 10);
    }
    for (const im of Object.values(IM)) { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  }
  // trees and rocks that ended up inside or touching a building, prop or ramp are removed for good
  cullVegetation() {
    let n = 0;
    for (const o of this.treeObjs) {
      if (!o.alive) continue; let hit = false;
      const pad = o.kind === 'rock' ? 0.4 : 1.6, g = o.gy ?? o.y0 + 0.5;
      boxes.query(o.x - o.r - pad, o.z - o.r - pad, o.x + o.r + pad, o.z + o.r + pad, (b) => {
        if (hit || b.y1 < g - 0.3 || b.y0 > g + 9) return;
        const cx = Math.max(b.x0, Math.min(o.x, b.x1)), cz = Math.max(b.z0, Math.min(o.z, b.z1));
        if (Math.hypot(o.x - cx, o.z - cz) < o.r + pad) hit = true;
      });
      if (!hit) for (const q of this.occ || []) if (Math.hypot(o.x - q.x, o.z - q.z) < q.r + o.r) { hit = true; break; }
      if (hit) { this.killTree(o); o.perm = true; treeHash.remove(o); n++; }
    }
    this.culled = n;
  }
  killTree(o) {
    o.alive = false; const im = this.IM[o.type]; const m = new THREE.Matrix4().makeScale(0, 0, 0); im.setMatrixAt(o.i, m); im.instanceMatrix.needsUpdate = true;
  }
  resetVegetation() {
    for (const o of this.treeObjs) { if (o.perm) continue; o.alive = true; o.hp = o.hp0; this.IM[o.type].setMatrixAt(o.i, o.mat); }
    for (const im of Object.values(this.IM)) im.instanceMatrix.needsUpdate = true;
  }

  // ------------------------------------------------------------ dynamic lighting
  makeLampLights() {
    this.lampLights = [];
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffe2a8, 0, 22, 2); this.scene.add(l); this.lampLights.push({ l, t: 0 }); }
  }
  updateLampLights(px, py, pz, dt) {
    this.lampTimer -= dt;
    if (this.lampTimer <= 0) {
      this.lampTimer = 0.25;
      const near = [];
      for (const lp of this.lamps) { const d = (lp.x - px) ** 2 + (lp.y - py) ** 2 + (lp.z - pz) ** 2; if (d < 1600) near.push([d, lp]); }
      near.sort((a, b) => a[0] - b[0]);
      this.lampLights.forEach((o, i) => { const e = near[i]; if (e) { o.target = e[1]; } else o.target = null; });
    }
    for (const o of this.lampLights) {
      if (o.target) { if (o.l.intensity < 0.05) o.l.position.set(o.target.x, o.target.y, o.target.z); o.l.position.lerp(new THREE.Vector3(o.target.x, o.target.y, o.target.z), Math.min(1, dt * 6)); o.l.color.setHex(o.target.color); o.l.intensity += (14 - o.l.intensity) * Math.min(1, dt * 5); }
      else o.l.intensity += (0 - o.l.intensity) * Math.min(1, dt * 5);
    }
  }

  update(dt, camPos, fx) {
    this.time += dt;
    const n = this.T.waterN; n.offset.x += dt * 0.004; n.offset.y += dt * 0.0027;
    if (this.windmill) this.windmill.rotation.z += dt * 0.6;
    if (this.coreMesh) { this.coreMesh.rotation.y += dt * 0.7; this.coreMesh.rotation.x += dt * 0.4; this.mats.core.emissiveIntensity = 3 + Math.sin(this.time * 2.5) * 0.9; }
    for (const c of this.crystals) c.emissiveIntensity = 2.2 + Math.sin(this.time * 1.7 + c.color.r * 9) * 0.6;
    for (const c of this.clouds) { c.position.x += dt * 2.5; if (c.position.x > 1300) c.position.x = -1300; }
    if (fx) {
      for (const s of this.steam) { if (Math.abs(s.x - camPos.x) + Math.abs(s.z - camPos.z) < 420 && Math.random() < dt * 14) fx.smoke.emit(s.x + rr(-3, 3), s.y, s.z + rr(-3, 3), rr(-0.4, 0.4) + 1.2, rr(3, 5), rr(-0.4, 0.4), rr(5, 8), 5, 18, 0.95, 0.96, 0.98, 0.5, -0.1, 0.1); }
      for (const t of this.torches) { const dx = t.x - camPos.x, dz = t.z - camPos.z; if (dx * dx + dz * dz < 6400 && Math.random() < dt * 40) { fx.add.emit(t.x + rr(-0.06, 0.06), t.y, t.z + rr(-0.06, 0.06), rr(-0.2, 0.2), rr(1.2, 2.4), rr(-0.2, 0.2), rr(0.4, 0.7), 0.5, 0.05, 3.2, 1.3, 0.25, 0.9, -0.2, 0.5); if (Math.random() < 0.15) fx.smoke.emit(t.x, t.y + 0.4, t.z, 0.2, 1.4, 0, 1.4, 0.4, 1.6, 0.2, 0.2, 0.2, 0.25, -0.1, 0.5); } }
    }
  }

  // top-down map canvas
  renderMap(px = 512) {
    const c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d'), im = g.createImageData(px, px);
    const R = 620;
    for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
      const x = ((i + 0.5) / px * 2 - 1) * R, z = ((j + 0.5) / px * 2 - 1) * R, h = heightAt(x, z), k = (j * px + i) * 4;
      let r, gg, b;
      if (h < -0.5) { const d = clamp(-h / 14, 0, 1); r = 40 - d * 20; gg = 140 - d * 70; b = 190 - d * 60; }
      else if (h < 2) { r = 222; gg = 205; b = 150; }
      else if (h > 44) { r = 238; gg = 244; b = 250; }
      else { const t = clamp(h / 40, 0, 1); r = 96 + t * 50; gg = 150 - t * 25; b = 70 + t * 40; }
      const rd = roadDist(x, z); if (rd < 3 && h > 1) { r = 190; gg = 160; b = 110; }
      for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR) { r = r * 0.6 + p.pad[0] * 255 * 0.4; gg = gg * 0.6 + p.pad[1] * 255 * 0.4; b = b * 0.6 + p.pad[2] * 255 * 0.4; }
      im.data[k] = r; im.data[k + 1] = gg; im.data[k + 2] = b; im.data[k + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c;
  }
}
