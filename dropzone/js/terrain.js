// Island height field + points of interest. Pure math, shared by rendering, physics and AI.
import { fbm, smoothstep, lerp, clamp } from './util.js';

export const MAP_R = 560;
export const WATER_Y = -1.2;

export const POIS = [
  { id: 'rustport', name: 'Rustport', x: -40, z: 448, flatR: 62, fall: 55, fixedY: 2.6, pad: [0.8, 0.74, 0.64], tier: 2 },
  { id: 'pinewood', name: 'Pinewood Village', x: -255, z: 95, flatR: 78, fall: 60, pad: [0.5, 0.78, 0.26], tier: 2 },
  { id: 'neon', name: 'Neon Heights', x: 150, z: 120, flatR: 92, fall: 60, pad: [0.58, 0.6, 0.68], tier: 3 },
  { id: 'fort', name: 'Fort Granite', x: -120, z: -245, flatR: 66, fall: 55, bump: { A: 14, R: 110 }, pad: [0.82, 0.76, 0.64], tier: 3 },
  { id: 'quarry', name: 'Dusty Quarry', x: 335, z: -95, flatR: 34, fall: 46, pit: 15, pad: [0.9, 0.6, 0.32], tier: 2 },
  { id: 'frost', name: 'Frostpeak', x: 175, z: -335, flatR: 24, fall: 22, mount: { A: 62, R: 108 }, pad: [0.88, 0.92, 0.96], tier: 3 },
  { id: 'farms', name: 'Sunny Farms', x: -385, z: -140, flatR: 84, fall: 60, pad: [0.82, 0.62, 0.32], tier: 1 },
  { id: 'volt', name: 'Voltage Yard', x: 325, z: 255, flatR: 74, fall: 52, pad: [0.74, 0.7, 0.64], tier: 3 },
  { id: 'grotto', name: 'Glowshard Grotto', x: -310, z: 315, flatR: 52, fall: 48, pad: [0.5, 0.58, 0.8], tier: 2 },
];

function baseH(x, z) {
  const r = Math.hypot(x, z) / MAP_R;
  const warp = (fbm(x * 0.0025 + 7.3, z * 0.0025 + 2.1, 3) - 0.5) * 0.42;
  const d = r + warp;
  const land = 1 - smoothstep(0.62, 1.02, d);
  const big = fbm(x * 0.0045, z * 0.0045, 5);
  const det = fbm(x * 0.02 + 50, z * 0.02 + 50, 3);
  return -14 + land * (21 + (big - 0.45) * 44 * land + (det - 0.5) * 6);
}
function noFlat(x, z) {
  let h = baseH(x, z);
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (p.mount) h += p.mount.A * Math.exp(-Math.pow(d / p.mount.R, 2));
    if (p.bump) h += p.bump.A * Math.exp(-Math.pow(d / p.bump.R, 2));
  }
  return h;
}
for (const p of POIS) {
  const h0 = noFlat(p.x, p.z);
  p.y = p.fixedY !== undefined ? p.fixedY : p.pit ? Math.max(3.5, h0) - p.pit : Math.max(3.5, Math.round(h0 * 4) / 4);
  p.rimY = Math.max(3.5, h0);
}

// flat building pads registered by structures: the ground blends to a fixed height around each footprint
const FLAT_C = 16, flatGrid = new Map();
export function addFlat(x, z, r, y, fall = 8) {
  const zn = { x, z, r, y, fall }, reach = r + fall;
  for (let i = Math.floor((x - reach) / FLAT_C); i <= Math.floor((x + reach) / FLAT_C); i++) for (let j = Math.floor((z - reach) / FLAT_C); j <= Math.floor((z + reach) / FLAT_C); j++) {
    const k = (i + 512) * 1024 + (j + 512); let a = flatGrid.get(k); if (!a) flatGrid.set(k, (a = [])); a.push(zn);
  }
}
export function heightAt(x, z) {
  let h = noFlat(x, z);
  for (const p of POIS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (p.pit) {
      const ring = smoothstep(p.flatR, p.flatR + p.fall, d) * (1 - smoothstep(p.flatR + p.fall + 20, p.flatR + p.fall + 55, d));
      h = lerp(h, Math.round(h / 4) * 4, ring * 0.85);
    }
    if (d < p.flatR + p.fall) h = lerp(h, p.y, 1 - smoothstep(p.flatR, p.flatR + p.fall, d));
  }
  if (flatGrid.size) {
    const za = flatGrid.get((Math.floor(x / FLAT_C) + 512) * 1024 + Math.floor(z / FLAT_C) + 512);
    if (za) for (const q of za) { const d = Math.hypot(x - q.x, z - q.z); if (d < q.r + q.fall) h = lerp(h, q.y, 1 - smoothstep(q.r, q.r + q.fall, d)); }
  }
  return h;
}
export function heightClamped(x, z) { return Math.max(heightAt(x, z), WATER_Y); }
export function slopeAt(x, z) {
  const e = 1.5;
  const dx = heightAt(x + e, z) - heightAt(x - e, z), dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}
export function poiAt(x, z, extra = 0) {
  for (const p of POIS) if (Math.hypot(x - p.x, z - p.z) < p.flatR + extra) return p;
  return null;
}
export const poiById = (id) => POIS.find((p) => p.id === id);

const link = (a, b) => [poiById(a), poiById(b)];
export const ROADS = [
  link('rustport', 'volt'), link('rustport', 'neon'), link('neon', 'pinewood'), link('neon', 'quarry'),
  link('neon', 'volt'), link('pinewood', 'grotto'), link('pinewood', 'farms'), link('pinewood', 'fort'),
  link('fort', 'frost'), link('quarry', 'frost'), link('grotto', 'rustport'),
];
export function roadDist(x, z) {
  let best = 1e9;
  for (const [a, b, k = 1] of ROADS) {
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
    if (d * k < best) best = d * k;
  }
  return best;
}
