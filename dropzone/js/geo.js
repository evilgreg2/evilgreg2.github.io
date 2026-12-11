// Geometry helpers: world-scaled UV boxes, wedges, gable roofs, and a merge-by-material batch.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const unit = new THREE.BoxGeometry(1, 1, 1);

// Box with UVs scaled to world size so textures never stretch. ts = world metres per texture tile.
export function boxGeo(w, h, d, ts = 4) {
  const g = unit.clone();
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { p.setXYZ(i, p.getX(i) * w, p.getY(i) * h, p.getZ(i) * d); }
  // face order: +x,-x,+y,-y,+z,-z (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / ts, uv.getY(i) * dims[f][1] / ts);
  }
  return g;
}

function tri(pos, nor, uvs, a, b, c, ua, ub, uc) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
  pos.push(...a, ...b, ...c); nor.push(...n, ...n, ...n); uvs.push(...ua, ...ub, ...uc);
}
function quad(P, N, U, a, b, c, d, ts) {
  const w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / ts, h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / ts;
  tri(P, N, U, a, b, c, [0, 0], [w, 0], [w, h]); tri(P, N, U, a, c, d, [0, 0], [w, h], [0, h]);
}
function finish(P, N, U) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}

// Wedge: footprint w (x) by d (z), rising along +x from 0 to h at x = +w/2. Origin at footprint centre, y from 0.
export function wedgeGeo(w, h, d, ts = 4) {
  const P = [], N = [], U = [], x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  const sl = Math.hypot(w, h);
  quad(P, N, U, [x0, 0, z0], [x0, 0, z1], [x1, h, z1], [x1, h, z0], ts);     // slope
  quad(P, N, U, [x1, 0, z0], [x1, h, z0], [x1, h, z1], [x1, 0, z1], ts);     // back (+x)
  // sides
  tri(P, N, U, [x0, 0, z0], [x1, 0, z0], [x1, h, z0], [0, 0], [w / ts, 0], [w / ts, h / ts]);
  tri(P, N, U, [x1, 0, z1], [x0, 0, z1], [x1, h, z1], [w / ts, 0], [0, 0], [w / ts, h / ts]);
  quad(P, N, U, [x1, 0, z0], [x0, 0, z0], [x0, 0, z1], [x1, 0, z1], ts);     // bottom
  return finish(P, N, U);
}

// Gable roof over footprint w x d, ridge along z if ridgeZ else along x. Origin at centre of base. overhang extends eaves.
export function gableGeo(w, d, h, ridgeZ = true, over = 0.5, ts = 3) {
  const P = [], N = [], U = [];
  const W = w + over * 2, D = d + over * 2, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
  if (ridgeZ) {
    quad(P, N, U, [x0, 0, z1], [x0, 0, z0], [0, h, z0], [0, h, z1], ts);
    quad(P, N, U, [x1, 0, z0], [x1, 0, z1], [0, h, z1], [0, h, z0], ts);
    tri(P, N, U, [x0, 0, z0], [x1, 0, z0], [0, h, z0], [0, 0], [W / ts, 0], [W / 2 / ts, h / ts]);
    tri(P, N, U, [x1, 0, z1], [x0, 0, z1], [0, h, z1], [0, 0], [W / ts, 0], [W / 2 / ts, h / ts]);
  } else {
    quad(P, N, U, [x0, 0, z0], [x1, 0, z0], [x1, h, 0], [x0, h, 0], ts);
    quad(P, N, U, [x1, 0, z1], [x0, 0, z1], [x0, h, 0], [x1, h, 0], ts);
    tri(P, N, U, [x0, 0, z1], [x0, 0, z0], [x0, h, 0], [0, 0], [D / ts, 0], [D / 2 / ts, h / ts]);
    tri(P, N, U, [x1, 0, z0], [x1, 0, z1], [x1, h, 0], [0, 0], [D / ts, 0], [D / 2 / ts, h / ts]);
  }
  quad(P, N, U, [x0, 0.01, z0], [x1, 0.01, z0], [x1, 0.01, z1], [x0, 0.01, z1], ts);
  return finish(P, N, U);
}

// Collects transformed geometry per material and merges into one mesh each.
export class Batch {
  constructor() { this.m = new Map(); }
  add(mat, geo, x, y, z, rotY = 0) {
    let e = this.m.get(mat); if (!e) this.m.set(mat, (e = []));
    let g = geo.clone();
    if (g.index) { const n = g.toNonIndexed(); g.dispose(); g = n; }
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z); const rec = { g, mesh: null, start: 0, count: g.attributes.position.count, dead: false }; e.push(rec); return rec;
  }
  box(mat, x0, y0, z0, x1, y1, z1, ts = 4) {
    return this.add(mat, boxGeo(x1 - x0, y1 - y0, z1 - z0, ts), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  build(parent, { cast = true, receive = true } = {}) {
    const out = [];
    for (const [mat, list] of this.m) {
      const merged = mergeGeometries(list.map((r) => r.g), false);
      let off = 0; for (const r of list) { r.start = off; off += r.count; r.g.dispose(); r.g = null; }
      const mesh = new THREE.Mesh(merged, mat); for (const r of list) r.mesh = mesh;
      mesh.castShadow = cast && !mat.transparent; mesh.receiveShadow = receive;
      parent.add(mesh); out.push(mesh);
    }
    this.m.clear(); return out;
  }
}

// hide one box of a merged mesh by collapsing its vertices
export function hideRec(rec) {
  if (!rec || rec.dead || !rec.mesh) return; rec.dead = true;
  const pa = rec.mesh.geometry.attributes.position, a = pa.array;
  for (let i = rec.start * 3, e = (rec.start + rec.count) * 3; i < e; i++) a[i] = 0;
  pa.needsUpdate = true;
}
